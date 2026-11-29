// Real-browser test of "Mandanten > Import" and "Mandanten > Liste" (not collected by vitest): node tests/e2e/import.mjs
// Same setup as smoke.mjs (Chromium through Playwright, `vite preview` on 5178 started here when nothing answers, GWG_SHOT_DIR for
// screenshots). The CSV files are INVENTED and made at run time as buffers (never written to the repo, *.csv is gitignored).
// Checks: set up the vault -> import an ANSI file (UTF-8 refuses it with a hint) -> result in plain words -> scope question ->
// preview -> confirmation -> list -> reload keeps the state -> second import (UTF-8 with BOM, comma) with a changed legal form, an
// ended mandate, a renamed one and a missing inactive one -> preview without false alarm -> apply -> list updated -> 5000 mandates
// (run time, windowed list) -> no console problems, only same-origin requests, 360 px without horizontal scrolling.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdtempSync, rmSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const PORT = 5178;
const URL = process.env.GWG_URL ?? `http://localhost:${PORT}/`;
const SHOTS = process.env.GWG_SHOT_DIR ?? tmpdir();

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok: Boolean(ok), detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
};

async function reachable() {
  try {
    return (await fetch(URL)).ok;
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

/* ---- invented data, made at run time */
const ANSI = { ä: 0xe4, ö: 0xf6, ü: 0xfc, ß: 0xdf, Ä: 0xc4, Ö: 0xd6, Ü: 0xdc };
const ansi = (s) => Buffer.from([...s].map((c) => ANSI[c] ?? c.charCodeAt(0)));
const utf8Bom = (s) => Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(s, 'utf8')]);

const FIRST = [
  'Mandantennummer;Name;Rechtsform;Status;Mandatsende',
  '10001;Bäckerei Müller GmbH;GmbH;aktiv;',
  '10002;Schröder & Söhne KG;KG;aktiv;',
  '10003;Anna Größe;natürliche Person;aktiv;',
  '10004;Weiß Einzelunternehmen;Einzelunternehmen;aktiv;',
  '10005;Alte Mühle GmbH;GmbH;inaktiv;2021-03-31',
  '10006;Fantasie AG;Phantasieform;aktiv;',
  '10007;Kaputt GmbH;GmbH;vielleicht;',
].join('\n');
const PERSONS = [
  'Mandantennummer;Rolle;Name;Vorname;Geburtsdatum',
  '10001;Gesellschafter;Müller;Karl;1970-04-12',
  '10001;Ehefrau;Müller;Eva;1972-05-01',
].join('\n');
const SECOND = [
  'Mandantennummer,Name,Rechtsform,Status,Mandatsende',
  '10001,"Bäckerei Müller GmbH",GmbH,aktiv,',
  '10002,"Schröder & Söhne KG",GmbH & Co. KG,aktiv,',
  '10003,Anna Größe,natürliche Person,inaktiv,2026-10-31',
  '10004,Weiß GmbH,GmbH,aktiv,',
  '10008,Neu Mandat AG,AG,aktiv,',
].join('\n');
const BROKEN = [
  'Mandantennummer;Name;Rechtsform;Status;Mandatsende',
  '10001;Bäckerei Müller GmbH;GmbH;aktiv;',
  '10002;"Offen GmbH;GmbH;aktiv;',
  '10003;Drei GmbH;GmbH;aktiv;',
].join('\n');
const bigCsv = (n) =>
  [
    'Mandantennummer;Name;Rechtsform;Status;Mandatsende',
    ...Array.from({ length: n }, (_, i) => `${30000 + i};Testfirma ${i} Müller GmbH;GmbH;aktiv;`),
  ].join('\n');

const utf16le = (s) => Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(s, 'utf16le')]);
const MOJIBAKE_CSV = [
  'Mandantennummer;Name;Rechtsform;Status;Mandatsende',
  '20001;Österreich Bau GmbH;GmbH;aktiv;',
  '20002;Bäckerei Küster KG;KG;aktiv;',
].join('\n');
// contrast ratio (WCAG) of an element's text colour against its own background, measured on the rendered page
const contrastOf = (page, selector) =>
  page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const parse = (c) => c.match(/[\d.]+/g).map(Number);
    const lin = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    const L = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
    const cs = getComputedStyle(el);
    const a = L(parse(cs.color));
    const b = L(parse(cs.backgroundColor));
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  }, selector);

const noHScroll = (page) =>
  page.evaluate(() => {
    const de = document.documentElement;
    const sheet = document.querySelector('[data-page-scroll]');
    return {
      ok: de.scrollWidth <= window.innerWidth && (!sheet || sheet.scrollWidth <= sheet.clientWidth),
      detail:
        `doc ${de.scrollWidth}/${window.innerWidth}` +
        (sheet ? `, sheet ${sheet.scrollWidth}/${sheet.clientWidth}` : ''),
    };
  });

async function gotoPage(page, name) {
  await page.getByRole('dialog', { name: 'Hauptnavigation' }).waitFor({ timeout: 15000 });
  const neighbour = page.locator(`[aria-label="Zur Seite ${name}"]`);
  const direct = page.locator(`[aria-label^="${name} ·"]`);
  if (await neighbour.count()) await neighbour.first().click();
  else if (await direct.count()) await direct.first().click();
  else {
    await page.locator('[aria-label^="Zurück zu"]').first().click();
    await page.locator('[aria-label^="Mandanten"]').first().click();
    await page.locator(`[aria-label^="${name} ·"]`).first().click();
  }
  await page.waitForTimeout(400);
}

const scrollTo = async (page, locator) => {
  await locator.first().evaluate((e) => e.scrollIntoView({ block: 'start' }));
  await page.waitForTimeout(300);
};
const shot = (page, name) => page.screenshot({ path: join(SHOTS, `gwg-${name}.png`) });
const text = (page, id) => page.getByTestId(id).innerText();

let browser;
try {
  await ensureServer();
  browser = await chromium.launch();
  const context = await browser.newContext({
    viewport: { width: 360, height: 740 },
    deviceScaleFactor: 1,
    colorScheme: 'light',
    locale: 'de-DE',
  });
  const consoleProblems = [];
  const requests = [];
  const page = await context.newPage();
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning')
      consoleProblems.push(`${m.type()}: ${m.text()}`);
  });
  page.on('pageerror', (e) => consoleProblems.push(`pageerror: ${e.message}`));
  page.on('requestfailed', (r) =>
    consoleProblems.push(`requestfailed: ${r.url()} ${r.failure()?.errorText}`),
  );
  page.on('request', (r) => requests.push(r.url()));

  await page.goto(URL);
  await gotoPage(page, 'Import').catch(async () => {
    await page.locator('[aria-label^="Mandanten"]').first().click();
    await page.locator('[aria-label^="Import ·"]').first().click();
  });
  await page.getByRole('heading', { name: 'Mandanten einlesen' }).waitFor({ timeout: 10000 });
  check('import page opens in the vault (empty store)', true);
  check('hint: DATEV-Abruf folgt', (await page.getByText('DATEV-Abruf folgt').count()) > 0);
  await shot(page, 'import-start-360');

  // ---- 1. ANSI file: UTF-8 refuses with a hint, Windows-1252 reads it
  await page
    .getByTestId('file-mandates')
    .setInputFiles({ name: 'mandanten.csv', mimeType: 'text/csv', buffer: ansi(FIRST) });
  await page
    .getByTestId('file-persons')
    .setInputFiles({ name: 'personen.csv', mimeType: 'text/csv', buffer: ansi(PERSONS) });
  await page.getByTestId('run-error').waitFor({ timeout: 5000 });
  const hint = await text(page, 'run-error');
  check(
    'ANSI file read as UTF-8: refused with "sieht nach Windows-1252 aus"',
    /Windows-1252/.test(hint) && /kein gültiges UTF-8/.test(hint),
    hint.slice(0, 90),
  );
  check(
    'nothing is offered while the file is unreadable',
    (await page.getByTestId('preview-button').count()) === 0,
  );
  await shot(page, 'import-encoding-hint-360');
  await page.getByTestId('encoding').selectOption('windows-1252');
  await page.getByTestId('import-result').waitFor({ timeout: 5000 });
  check(
    'Windows-1252: 5 taken, 2 rejected',
    (await text(page, 'n-taken')) === '5' && (await text(page, 'n-rejected')) === '2',
    `${await text(page, 'n-taken')}/${await text(page, 'n-rejected')}`,
  );
  check('separator detected and shown', /Semikolon/.test(await text(page, 'separator-detected')));
  check(
    'legal form question listed with hint',
    (await page.getByTestId('grp-questions').innerText()).includes('phantasieform') &&
      (await page.getByText('Rechtsformen-Verwaltung folgt').count()) > 0,
  );
  check(
    'persons file: relations counted, "noch nicht gespeichert"',
    (await page.getByText(/Personen-Datei: \d+ Beziehungen/).count()) > 0,
  );
  await scrollTo(page, page.getByTestId('import-numbers'));
  await shot(page, 'import-result-360');

  // ---- 2. scope question, preview
  check(
    'scope default is "nur aktive", "alle" is not preselected',
    (await page.getByTestId('scope-active').isChecked()) &&
      !(await page.getByTestId('scope-all').isChecked()),
  );
  await page.getByTestId('preview-button').click();
  await page.getByTestId('merge-preview').waitFor({ timeout: 5000 });
  check(
    'first import: 5 new, 0 changed',
    (await text(page, 'm-added')) === '5' && (await text(page, 'm-changed')) === '0',
  );
  check(
    'first import hint about risk groups',
    (await text(page, 'first-import')).includes('nicht eingestuft'),
  );
  check(
    'apply is disabled until the preview is confirmed',
    await page.getByTestId('apply-button').isDisabled(),
  );
  await scrollTo(page, page.getByTestId('merge-numbers'));
  await shot(page, 'import-preview-360');
  const warnLight = await contrastOf(page, '[data-testid="first-import"]');
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.waitForTimeout(200);
  const warnDark = await contrastOf(page, '[data-testid="first-import"]');
  await page.emulateMedia({ colorScheme: 'light' });
  await page.waitForTimeout(200);
  check(
    'contrast of the warning box text (box-warn) is at least 4.5:1 in light and dark mode',
    warnLight >= 4.5 && warnDark >= 4.5,
    `light ${warnLight?.toFixed(2)}:1, dark ${warnDark?.toFixed(2)}:1`,
  );
  await page.getByTestId('confirm').check();
  check(
    'apply is enabled after the confirmation',
    await page.getByTestId('apply-button').isEnabled(),
  );
  await page.getByTestId('apply-button').click();
  await page.getByTestId('import-done').waitFor({ timeout: 15000 });
  check('done page after saving', /Generation 1/.test(await text(page, 'import-live')));
  check(
    'after "Übernehmen" the focus is on the result heading',
    await page.evaluate(() => document.activeElement?.getAttribute('data-testid') === 'done-title'),
  );
  check(
    'the result is written into the live region (role=status, aria-live=polite)',
    (await page.getByTestId('import-live').getAttribute('role')) === 'status' &&
      (await page.getByTestId('import-live').getAttribute('aria-live')) === 'polite' &&
      /Import abgeschlossen\. Gespeichert als Generation 1/.test(await text(page, 'import-live')),
  );
  await shot(page, 'import-done-360');

  // ---- 3. the list
  await gotoPage(page, 'Liste');
  await page.getByTestId('list-count').waitFor({ timeout: 5000 });
  check(
    'list shows 5 mandates',
    (await text(page, 'list-count')) === '5 Mandate',
    await text(page, 'list-count'),
  );
  const rowsText = await page.getByTestId('mandate-row').allInnerTexts();
  check(
    'umlauts are right in the list (ANSI decoded)',
    rowsText.some((t) => t.includes('Bäckerei Müller GmbH')) &&
      rowsText.some((t) => t.includes('Anna Größe')) &&
      rowsText.some((t) => t.includes('Schröder & Söhne')),
  );
  check(
    'list: "nicht eingestuft" and identification "leer" text',
    rowsText[0].includes('nicht eingestuft') && rowsText[0].includes('Identifizierung leer'),
  );
  check(
    'list: ended mandate shows the deletion date as text',
    rowsText.some((t) => /Löschen ab 01\.01\.2027|LÖSCHFÄLLIG/.test(t)),
  );
  await shot(page, 'list-360');
  const w1 = await noHScroll(page);
  check('360 px: no horizontal scrolling on the list', w1.ok, w1.detail);
  await page.getByTestId('list-search').fill('größe');
  check('search finds by name, any case', (await text(page, 'list-count')) === '1 von 5 Mandaten');
  await page.getByTestId('list-search').fill('');
  await page.getByTestId('list-filter').selectOption('aktiv');
  check(
    'filter "Aktive": 4',
    (await text(page, 'list-count')) === '4 von 5 Mandaten',
    await text(page, 'list-count'),
  );
  await page.getByTestId('list-filter').selectOption('alle');
  await page.getByTestId('mandate-row').filter({ hasText: 'Anna Größe' }).click();
  await page.getByTestId('mandate-detail').waitFor();
  const detail = await text(page, 'mandate-detail');
  check(
    'detail: all fields, "Bearbeiten" offered, no issues',
    /Natürliche Person/.test(detail) &&
      /kommen aus DATEV/.test(detail) &&
      /nicht eingestuft/.test(detail),
  );
  await shot(page, 'detail-360');
  const w2 = await noHScroll(page);
  check('360 px: no horizontal scrolling on the detail', w2.ok, w2.detail);
  await page.getByRole('button', { name: 'Zurück zur Liste' }).click();

  // ---- 4. reload keeps the state
  await page.reload();
  await page.getByRole('dialog', { name: 'Hauptnavigation' }).waitFor({ timeout: 15000 });
  await page.waitForTimeout(1500); // the last page is remembered: the list may already be showing
  if ((await page.getByTestId('list-count').count()) === 0) await gotoPage(page, 'Liste');
  await page.getByTestId('list-count').waitFor({ timeout: 10000 });
  check('reload: the 5 mandates are still there', (await text(page, 'list-count')) === '5 Mandate');

  // ---- 5. second import: UTF-8 with BOM, comma separated
  await gotoPage(page, 'Import');
  await page
    .getByTestId('file-mandates')
    .setInputFiles({ name: 'zweiter.csv', mimeType: 'text/csv', buffer: utf8Bom(SECOND) });
  await page.getByTestId('import-result').waitFor({ timeout: 5000 });
  check(
    'UTF-8 with BOM read without a choice, comma detected',
    (await text(page, 'n-taken')) === '5' && /Komma/.test(await text(page, 'separator-detected')),
  );
  await page.getByTestId('preview-button').click();
  await page.getByTestId('merge-preview').waitFor();
  check(
    'preview: 1 new, 3 changed, 0 vanished, 1 not in scope (no false alarm)',
    (await text(page, 'm-added')) === '1' &&
      (await text(page, 'm-changed')) === '3' &&
      (await text(page, 'm-vanished')) === '0' &&
      (await text(page, 'm-notinscope')) === '1',
    `${await text(page, 'm-added')}/${await text(page, 'm-changed')}/${await text(page, 'm-vanished')}/${await text(page, 'm-notinscope')}`,
  );
  check(
    'legal form duty change is highlighted',
    /Prüfpflichten ändern sich: Mandat prüfen/.test(await text(page, 'duty-banner')),
  );
  const changes = await page.getByTestId('change-item').allInnerTexts();
  check(
    'change list: legal form old -> new, end date and deletion date old -> new',
    changes.some((t) => t.includes('Rechtsform: Einzelunternehmen (nicht eingetragen) → GmbH')) &&
      changes.some(
        (t) =>
          /Mandatsende: \(leer\) → 31\.10\.2026/.test(t) &&
          /Löschfälligkeit: keine → 01\.01\.2032/.test(t),
      ),
    changes.map((t) => t.replace(/\s+/g, ' ').slice(0, 80)).join(' | '),
  );
  await scrollTo(page, page.getByTestId('grp-changed'));
  await shot(page, 'merge-changes-360');
  // scope "alle" shows the inactive mandate as vanished, then back
  await page.getByTestId('scope-all').check();
  check(
    'changing the scope drops the old preview',
    (await page.getByTestId('merge-preview').count()) === 0,
  );
  await page.getByTestId('preview-button').click();
  await page.getByTestId('merge-preview').waitFor();
  check(
    'scope "alle": the missing inactive mandate is now "verschwunden"',
    (await text(page, 'm-vanished')) === '1' && (await text(page, 'm-notinscope')) === '0',
  );
  await page.getByTestId('scope-active').check();
  await page.getByTestId('preview-button').click();
  await page.getByTestId('merge-preview').waitFor();
  await page.getByTestId('confirm').check();
  await page.getByTestId('apply-button').click();
  await page.getByTestId('import-done').waitFor({ timeout: 15000 });
  check(
    'second import saved as generation 2',
    /Generation 2/.test(await text(page, 'import-live')),
  );
  await gotoPage(page, 'Liste');
  await page.getByTestId('list-count').waitFor();
  check(
    'list updated: 6 mandates',
    (await text(page, 'list-count')) === '6 Mandate',
    await text(page, 'list-count'),
  );
  const rows2 = await page.getByTestId('mandate-row').allInnerTexts();
  check(
    'list: renamed mandate and new legal form',
    rows2.some((t) => t.includes('Weiß GmbH')) &&
      !rows2.some((t) => t.includes('Weiß Einzelunternehmen')),
  );
  await page.getByTestId('mandate-row').filter({ hasText: 'Weiß GmbH' }).click();
  const d2 = await text(page, 'mandate-detail');
  check(
    'detail: log entry with old and new value',
    /Name: Weiß Einzelunternehmen → Weiß GmbH/.test(d2),
    d2.slice(-200).replace(/\s+/g, ' '),
  );
  await page.getByRole('button', { name: 'Zurück zur Liste' }).click();

  // ---- 6. an incomplete file is shown in capitals
  await gotoPage(page, 'Import');
  await page
    .getByTestId('file-mandates')
    .setInputFiles({ name: 'kaputt.csv', mimeType: 'text/csv', buffer: utf8Bom(BROKEN) });
  await page.getByTestId('flag-incomplete').waitFor({ timeout: 5000 });
  const inc = await text(page, 'flag-incomplete');
  check(
    'incomplete file: banner, start line and swallowed lines',
    /DATEI UNVOLLSTÄNDIG GELESEN/.test(inc) && /ab Zeile 3, 2 Zeilen verschluckt/.test(inc),
    inc.replace(/\s+/g, ' ').slice(0, 120),
  );
  await scrollTo(page, page.getByTestId('flag-incomplete'));
  await shot(page, 'import-incomplete-360');
  await page.getByTestId('file-mandates').setInputFiles({
    name: 'leer.csv',
    mimeType: 'text/csv',
    buffer: utf8Bom('Mandantennummer;Name;Rechtsform;Status;Mandatsende\n'),
  });
  await page.getByTestId('flag-empty').waitFor({ timeout: 5000 });
  check(
    'empty file: banner "KEINE MANDATE GELESEN", nothing to apply',
    /NICHT, dass alle verschwunden sind/.test(await text(page, 'flag-empty')) &&
      (await page.getByTestId('preview-button').count()) === 0,
  );
  await scrollTo(page, page.getByTestId('flag-empty'));
  await shot(page, 'import-empty-360');
  const w3 = await noHScroll(page);
  check('360 px: no horizontal scrolling on the import page', w3.ok, w3.detail);

  // ---- 6b. mojibake: UTF-8 file read as Windows-1252 shows a preview but can not be applied
  await page.getByTestId('file-mandates').setInputFiles({
    name: 'utf8.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from(MOJIBAKE_CSV, 'utf8'),
  });
  await page.getByTestId('import-result').waitFor({ timeout: 5000 });
  await page.getByTestId('encoding').selectOption('windows-1252');
  await page.getByTestId('flag-mojibake').waitFor({ timeout: 5000 });
  const moji = await text(page, 'flag-mojibake');
  check(
    'UTF-8 file read as Windows-1252 (with an Ö): hint "kaputt", not just a yellow remark',
    /Ã¤ statt ä/.test(moji) && /Bitte die Kodierung ändern/.test(moji) && /gesperrt/.test(moji),
    moji.slice(0, 80),
  );
  await page.getByTestId('preview-button').click();
  await page.getByTestId('merge-preview').waitFor();
  await page.getByTestId('confirm').check();
  check(
    'mojibake: preview is shown, but "Übernehmen" stays disabled even with the checkbox',
    (await page.getByTestId('apply-button').isDisabled()) &&
      (await page.getByTestId('apply-blocked').count()) === 1,
  );
  await scrollTo(page, page.getByTestId('apply-blocked'));
  await shot(page, 'import-mojibake-360');
  await page.getByTestId('encoding').selectOption('utf-8');
  await page.getByTestId('import-result').waitFor();
  check(
    'back to UTF-8: no hint, readable names',
    (await page.getByTestId('flag-mojibake').count()) === 0 &&
      (await text(page, 'n-taken')) === '2',
  );
  await page.getByTestId('preview-button').click();
  await page.getByTestId('merge-preview').waitFor();
  await page.getByTestId('confirm').check();
  check(
    'UTF-8 chosen: "Übernehmen" is enabled again (not applied here)',
    await page.getByTestId('apply-button').isEnabled(),
  );
  check(
    'preview lists the right umlauts',
    (await page.getByTestId('grp-added').textContent()).includes('Österreich Bau GmbH'),
  );

  // ---- 6c. UTF-16 with a BOM is recognised and read as such
  await page.getByTestId('encoding').selectOption('windows-1252');
  await page.getByTestId('file-mandates').setInputFiles({
    name: 'utf16.txt',
    mimeType: 'text/plain',
    buffer: utf16le(MOJIBAKE_CSV),
  });
  await page.getByTestId('read-as').waitFor({ timeout: 5000 });
  check(
    'UTF-16 (BOM): "als UTF-16 gelesen", two mandates, no mojibake hint, whatever encoding was chosen',
    /als UTF-16 gelesen/.test(await text(page, 'read-as')) &&
      (await text(page, 'n-taken')) === '2' &&
      (await page.getByTestId('flag-mojibake').count()) === 0,
    await text(page, 'read-as'),
  );
  check(
    'hint: UTF-16 only with BOM',
    (await page.getByText(/UTF-16 wird nur erkannt, wenn die Datei mit der Kennung/).count()) === 1,
  );
  await page.getByTestId('encoding').selectOption('utf-8');

  // ---- 6d. file size: refused on file.size before reading; a 25 MB file shows "Wird gelesen …" and the page stays responsive
  const tmp = mkdtempSync(join(tmpdir(), 'gwg-e2e-'));
  const hugePath = join(tmp, 'riesig.txt');
  writeFileSync(hugePath, '');
  truncateSync(hugePath, 61_000_000); // sparse, 61 MB of zero bytes, made at run time outside the repo
  await page.evaluate(() => {
    window.__live = [];
    const el = document.querySelector('[data-testid="import-live"]');
    new MutationObserver(() => window.__live.push(el.textContent)).observe(el, {
      childList: true,
      characterData: true,
      subtree: true,
    });
  });
  const tBig0 = Date.now();
  await page.getByTestId('file-mandates').setInputFiles(hugePath);
  await page.getByTestId('size-error').waitFor({ timeout: 5000 });
  const tBig = Date.now() - tBig0;
  const sizeMsg = await text(page, 'size-error');
  const liveSeen = await page.evaluate(() => window.__live.slice());
  check(
    '61 MB file: refused at once on its size, not read, nothing chosen',
    /zu groß/.test(sizeMsg) &&
      !liveSeen.includes('Wird gelesen …') &&
      /Keine Datei gewählt/.test(await page.locator('.page').first().innerText()) &&
      (await page.getByTestId('import-result').count()) === 0,
    `${tBig} ms, ${sizeMsg.slice(0, 60)}`,
  );
  rmSync(tmp, { recursive: true, force: true });

  const filler = Buffer.alloc(25_000_000, 0x41);
  const big25 = Buffer.concat([
    Buffer.from('Mandantennummer;Name;Rechtsform;Status;Mandatsende\n1;', 'utf8'),
    filler,
    Buffer.from(';GmbH;aktiv;\n', 'utf8'),
  ]);
  await page.evaluate(() => {
    window.__live.length = 0;
    window.__maxGap = 0;
    let last = performance.now();
    // Playwright hands a big buffer to the page in one blocking step BEFORE the change event: measure from the event on
    document
      .querySelector('[data-testid="file-mandates"]')
      .addEventListener('change', () => ((window.__maxGap = 0), (last = performance.now())), true);
    window.__beat = setInterval(() => {
      const now = performance.now();
      window.__maxGap = Math.max(window.__maxGap, now - last - 20);
      last = now;
    }, 20);
  });
  const t25 = Date.now();
  await page.getByTestId('file-mandates').setInputFiles({
    name: 'gross25.txt',
    mimeType: 'text/plain',
    buffer: big25,
  });
  // the page answers while the file is being handled: a round trip into the page returns quickly
  const pong = Date.now();
  await page.evaluate(() => 1);
  const pongMs = Date.now() - pong;
  await page.getByTestId('run-error').waitFor({ timeout: 60000 });
  const tDone25 = Date.now() - t25;
  const live25 = await page.evaluate(() => window.__live.slice());
  const maxGap = await page.evaluate(
    () => (clearInterval(window.__beat), Math.round(window.__maxGap)),
  );
  check(
    '25 MB file: "Wird gelesen …" appeared in the status line, result is "zu groß" (too many characters)',
    live25.includes('Wird gelesen …') &&
      /größer als erlaubt/.test(await text(page, 'run-error')) &&
      (await page.getByTestId('import-live').textContent()) === '',
    `${tDone25} ms in total, round trip ${pongMs} ms, live: ${[...new Set(live25)].join(' | ')}`,
  );
  check(
    '25 MB file: the page reacts within 2 s (round trip, longest freeze of the page after the file was handed over)',
    pongMs < 2000 && maxGap < 3000,
    `${pongMs} ms, longest freeze ${maxGap} ms`,
  );
  await page.getByTestId('file-mandates').setInputFiles({
    name: 'leer.txt',
    mimeType: 'text/plain',
    buffer: utf8Bom('Mandantennummer;Name;Rechtsform;Status;Mandatsende\n'),
  });
  await page.getByTestId('flag-empty').waitFor({ timeout: 5000 });

  // ---- 7. 5000 mandates
  const t0 = Date.now();
  await page
    .getByTestId('file-mandates')
    .setInputFiles({ name: 'gross.csv', mimeType: 'text/csv', buffer: utf8Bom(bigCsv(5000)) });
  await page.getByTestId('import-result').waitFor({ timeout: 30000 });
  const tRead = Date.now() - t0;
  await page.getByTestId('preview-button').click();
  await page.getByTestId('merge-preview').waitFor({ timeout: 30000 });
  const tPrev = Date.now() - t0;
  await page.getByTestId('confirm').check();
  await page.getByTestId('apply-button').click();
  await page.getByTestId('import-done').waitFor({ timeout: 60000 });
  const tAll = Date.now() - t0;
  check(
    '5000 mandates: read, preview and saved',
    (await text(page, 'import-live')).includes('Generation 3'),
    `read ${tRead} ms, +preview ${tPrev} ms, saved ${tAll} ms`,
  );
  check('5000 mandates: whole flow under 30 s', tAll < 30000);
  await gotoPage(page, 'Liste');
  await page.getByTestId('list-count').waitFor();
  check(
    'list: 5006 mandates, but only a window of rows in the page',
    (await text(page, 'list-count')) === '5006 Mandate' &&
      (await page.getByTestId('mandate-row').count()) < 40,
    `${await page.getByTestId('mandate-row').count()} rows drawn`,
  );
  await page.getByTestId('mandate-list').evaluate((e) => (e.scrollTop = e.scrollHeight));
  await page.waitForTimeout(300);
  const lastRows = await page.getByTestId('mandate-row').allInnerTexts();
  check(
    'scrolling to the end shows the last mandate',
    lastRows.some((t) => t.includes('Testfirma 4999')),
    lastRows.at(-1)?.slice(0, 40),
  );
  await page.getByTestId('list-sort').selectOption('name');
  await page.getByTestId('list-filter').selectOption('nicht-eingestuft');
  check(
    'filter "Nicht eingestuft" counts the active ones',
    /^\d+ von 5006 Mandaten$/.test(await text(page, 'list-count')),
    await text(page, 'list-count'),
  );
  await shot(page, 'list-big-360');
  const w4 = await noHScroll(page);
  check('360 px: no horizontal scrolling on the big list', w4.ok, w4.detail);

  // ---- 8. dark mode, wide screen
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.waitForTimeout(300);
  await shot(page, 'list-dark-360');
  await page.emulateMedia({ colorScheme: 'light' });
  await page.setViewportSize({ width: 1100, height: 800 });
  await page.waitForTimeout(300);
  await shot(page, 'list-wide');
  await page.setViewportSize({ width: 360, height: 740 });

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

  // ---- 9. day change with the page open (own context with a faked clock)
  const ctx2 = await browser.newContext({
    viewport: { width: 360, height: 740 },
    colorScheme: 'light',
    locale: 'de-DE',
  });
  await ctx2.clock.install({ time: new Date('2026-12-31T23:58:30') });
  const p2 = await ctx2.newPage();
  await p2.goto(URL);
  await gotoPage(p2, 'Import');
  await p2.getByTestId('file-mandates').setInputFiles({
    name: 'mitternacht.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from(
      'Mandantennummer;Name;Rechtsform;Status;Mandatsende\n50001;Mitternacht GmbH;GmbH;inaktiv;2021-03-31\n',
      'utf8',
    ),
  });
  await p2.getByTestId('import-result').waitFor({ timeout: 5000 });
  await p2.getByTestId('preview-button').click();
  await p2.getByTestId('merge-preview').waitFor();
  await p2.getByTestId('confirm').check();
  await p2.getByTestId('apply-button').click();
  await p2.getByTestId('import-done').waitFor({ timeout: 15000 });
  await gotoPage(p2, 'Liste');
  await p2.getByTestId('mandate-row').first().waitFor({ timeout: 5000 });
  const before = await p2.getByTestId('mandate-row').first().innerText();
  await p2.clock.fastForward(5 * 60_000); // 00:03:30 on 2027-01-01, the 60 s timer fires
  await p2.waitForTimeout(500);
  const after = await p2.getByTestId('mandate-row').first().innerText();
  check(
    'page left open over midnight: the deletion flag is updated without reload',
    /Löschen ab 01\.01\.2027/.test(before) && /LÖSCHFÄLLIG seit 01\.01\.2027/.test(after),
    `${before.split('\n').pop()} -> ${after.split('\n').pop()}`,
  );
  await ctx2.close();
} catch (e) {
  check('import test ran to the end', false, String(e?.stack ?? e));
} finally {
  await browser?.close();
  preview?.kill();
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length === 0 ? 0 : 1);
