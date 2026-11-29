// Real-browser smoke test (not collected by vitest): node tests/e2e/smoke.mjs
// Uses the preinstalled Chromium through Playwright (not a dependency of the project). It serves the BUILD (dist) with
// `vite preview --port 5178 --strictPort` (started here when nothing answers on the port) and checks: the page loads without
// console errors, the vault sets itself up (no app lock), the app shows, the info page shows the generation, a reload keeps
// the state (IndexedDB), a second tab is told so, 360 px wide has no horizontal scrolling, only same-origin/data/blob
// requests happen, the app lock + "lock now" + unlock work. Screenshots go to GWG_SHOT_DIR (default: the OS temp dir).
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const PORT = 5178;
const URL = process.env.GWG_URL ?? `http://localhost:${PORT}/`;
const SHOTS = process.env.GWG_SHOT_DIR ?? tmpdir();
const PASSWORD = 'ein-langes-test-kennwort-123';

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok: Boolean(ok), detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
};

async function reachable() {
  try {
    const r = await fetch(URL);
    return r.ok;
  } catch {
    return false;
  }
}

let preview;
async function ensureServer() {
  if (await reachable()) return;
  preview = spawn(
    process.execPath,
    ['node_modules/vite/bin/vite.js', 'preview', '--port', String(PORT), '--strictPort'],
    { stdio: 'ignore' },
  );
  for (let i = 0; i < 50; i++) {
    if (await reachable()) return;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('vite preview did not start');
}

const noHScroll = (page) =>
  page.evaluate(() => {
    const de = document.documentElement;
    const sheet = document.querySelector('[data-page-scroll]');
    return {
      doc: de.scrollWidth <= window.innerWidth,
      sheet: sheet ? sheet.scrollWidth <= sheet.clientWidth : true,
      detail:
        `doc ${de.scrollWidth}/${window.innerWidth}` +
        (sheet ? `, sheet ${sheet.scrollWidth}/${sheet.clientWidth}` : ''),
    };
  });

async function openInfo(page) {
  const nav = page.getByRole('dialog', { name: 'Hauptnavigation' });
  await nav.waitFor({ timeout: 15000 });
  if (await page.getByTestId('info-generation').count()) return; // remembered last page
  await page.locator('[aria-label^="System"]').first().click();
  await page.locator('[aria-label^="Einstellungen / Info"]').first().click();
  await page.getByTestId('info-generation').waitFor({ timeout: 10000 });
}

let browser;
try {
  await ensureServer();
  browser = await chromium.launch();
  const context = await browser.newContext({
    viewport: { width: 360, height: 740 },
    deviceScaleFactor: 1,
    colorScheme: 'light',
  });

  const consoleProblems = [];
  const requests = [];
  const watch = (page, label) => {
    page.on('console', (m) => {
      if (m.type() === 'error' || m.type() === 'warning')
        consoleProblems.push(`${label} ${m.type()}: ${m.text()}`);
    });
    page.on('pageerror', (e) => consoleProblems.push(`${label} pageerror: ${e.message}`));
    page.on('requestfailed', (r) =>
      consoleProblems.push(`${label} requestfailed: ${r.url()} ${r.failure()?.errorText}`),
    );
    page.on('request', (r) => requests.push(r.url()));
  };

  // 1. load, vault set up without app lock, app visible
  const page = await context.newPage();
  watch(page, 'tab1');
  await page.goto(URL);
  await page.getByRole('dialog', { name: 'Hauptnavigation' }).waitFor({ timeout: 15000 });
  check('page loads and the navigation shows (vault set up without app lock)', true);
  check(
    'German area names on the wheel',
    (await page.locator('[aria-label^="Mandanten"]').count()) > 0 &&
      (await page.locator('[aria-label^="Klären"]').count()) > 0,
  );

  await page.screenshot({ path: join(SHOTS, 'gwg-wheel-360.png') });

  // 2. info page shows the generation of a never saved store
  await openInfo(page);
  const gen0 = await page.getByTestId('info-generation').innerText();
  check('info page: generation 0 (never saved)', gen0.startsWith('0'), gen0);
  check(
    'info page: version shown',
    (await page.getByTestId('info-version').innerText()).length > 0,
  );
  check(
    'info page: backup notice',
    (await page.getByText('Sicherungen sind nicht verschlüsselt.').count()) > 0,
  );
  check('info page: mandates 0', (await page.getByTestId('info-mandates').innerText()) === '0');
  const widthInfo = await noHScroll(page);
  check(
    '360 px: no horizontal scrolling on the info page',
    widthInfo.doc && widthInfo.sheet,
    widthInfo.detail,
  );

  // touch targets of the app's own buttons
  const small = await page.evaluate(() =>
    [...document.querySelectorAll('.btn')]
      .map((b) => ({ t: b.textContent, r: b.getBoundingClientRect() }))
      .filter((x) => x.r.height < 44 || x.r.width < 44)
      .map((x) => `${x.t} ${Math.round(x.r.width)}x${Math.round(x.r.height)}`),
  );
  check("touch targets >= 44 px for the app's own buttons", small.length === 0, small.join('; '));

  // 3. first save, shown on the page
  await page.getByRole('button', { name: 'Leeren Stand jetzt anlegen' }).click();
  await page.waitForFunction(
    () => document.querySelector('[data-testid="info-generation"]')?.textContent === '1',
    null,
    { timeout: 10000 },
  );
  check('first save: generation 1', true);
  check(
    'empty-store box gone after the save',
    (await page.getByRole('button', { name: 'Leeren Stand jetzt anlegen' }).count()) === 0,
  );
  await page.locator('[data-page-scroll]').evaluate((e) => e.scrollTo(0, 0));
  await page.screenshot({ path: join(SHOTS, 'gwg-info-light-360.png') });

  // 4. reload keeps the state (IndexedDB), the last page is remembered
  await page.reload();
  await page.getByRole('dialog', { name: 'Hauptnavigation' }).waitFor({ timeout: 15000 });
  const remembered = (await page.getByTestId('info-generation').count()) > 0;
  check('reload: last page remembered (startNode)', remembered);
  await openInfo(page);
  const genAfter = await page.getByTestId('info-generation').innerText();
  check('reload: state persisted (generation still 1)', genAfter === '1', genAfter);
  check(
    'reload: saved day shown',
    /^\d{2}\.\d{2}\.\d{4}$/.test(await page.getByTestId('info-saved-on').innerText()),
  );

  // 5. second tab
  const page2 = await context.newPage();
  watch(page2, 'tab2');
  await page2.setViewportSize({ width: 360, height: 740 });
  await page2.goto(URL);
  await page2.getByText('gwg ist schon in einem anderen Tab geöffnet').waitFor({ timeout: 15000 });
  check(
    'second tab: hint instead of the app',
    (await page2.getByRole('dialog', { name: 'Hauptnavigation' }).count()) === 0,
  );
  const w2 = await noHScroll(page2);
  check('360 px: no horizontal scrolling on the second-tab screen', w2.doc, w2.detail);
  await page2.screenshot({ path: join(SHOTS, 'gwg-second-tab-360.png') });
  await page2.close();

  // 6. "lock now" without the app lock says why not
  await page.getByRole('button', { name: 'Jetzt sperren' }).click();
  check(
    'lock now without app lock: explained, not locked',
    (await page.getByText('Es ist keine App-Sperre eingeschaltet').count()) > 0 &&
      (await page.getByTestId('info-generation').count()) > 0,
  );

  // 7. turn the app lock on, lock now, unlock
  await page.getByLabel('Kennwort', { exact: true }).fill(PASSWORD);
  await page.getByLabel('Kennwort wiederholen').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sperre einschalten' }).click();
  await page.getByText('Die Sperre ist an.').first().waitFor({ timeout: 20000 });
  check('app lock turned on (German lock settings)', true);
  await page.getByRole('button', { name: 'Jetzt sperren' }).click();
  await page.getByRole('heading', { name: 'Gesperrt' }).waitFor({ timeout: 15000 });
  check(
    'lock now: the gate asks for the password again, app gone',
    (await page.getByRole('dialog', { name: 'Hauptnavigation' }).count()) === 0,
  );
  const wGate = await noHScroll(page);
  check('360 px: no horizontal scrolling on the lock screen', wGate.doc, wGate.detail);
  await page.screenshot({ path: join(SHOTS, 'gwg-locked-360.png') });
  await page.getByLabel('Kennwort', { exact: true }).fill('falsch-falsch-falsch');
  await page.getByRole('button', { name: 'Entsperren' }).click();
  await page.getByText('Falsches Kennwort.').waitFor({ timeout: 15000 });
  check('wrong password: German message', true);
  await page.getByLabel('Kennwort', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Entsperren' }).click();
  await page.getByRole('dialog', { name: 'Hauptnavigation' }).waitFor({ timeout: 20000 });
  await openInfo(page);
  check(
    'unlock: app back with the stored state (generation 1)',
    (await page.getByTestId('info-generation').innerText()) === '1',
  );

  // 8. dark mode
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.waitForTimeout(300);
  await page.locator('[data-page-scroll]').evaluate((e) => e.scrollTo(0, 0));
  await page.screenshot({ path: join(SHOTS, 'gwg-info-dark-360.png') });
  const dark = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  check('dark mode switches the page colours', dark !== 'rgb(244, 246, 248)', dark);

  // 9. no console problems, only same-origin / data / blob requests
  const origin = new globalThis.URL(URL).origin;
  const foreign = requests.filter(
    (u) => !(u.startsWith('data:') || u.startsWith('blob:') || u.startsWith(origin + '/')),
  );
  check(
    'no external requests (only same origin, data:, blob:)',
    foreign.length === 0,
    `${requests.length} requests${foreign.length ? '; foreign: ' + foreign.join(', ') : ''}`,
  );
  check(
    'no console errors or warnings, no page errors',
    consoleProblems.length === 0,
    consoleProblems.join(' | '),
  );
} catch (e) {
  check('smoke test ran to the end', false, String(e?.stack ?? e));
} finally {
  await browser?.close();
  preview?.kill();
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length === 0 ? 0 : 1);
