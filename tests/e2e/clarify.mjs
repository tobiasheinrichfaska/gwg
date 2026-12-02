// Real-browser test of "Klären > Beziehungen" (round 30, not collected by vitest): node tests/e2e/clarify.mjs
// Same setup as import.mjs/tasks.mjs (Chromium through Playwright, `vite preview` on 5178 started here when nothing answers, GWG_SHOT_DIR
// for screenshots at factor 1). The CSV files are INVENTED and made at run time as buffers (never written to the repo).
// Checks: import a mandates file AND a persons file (preview line "Beziehungen ersetzen") -> the list shows the open relations ->
// a rule for 'Ehemann' (preview, reason required) -> 'Sohn' decided 'nicht relevant' -> the caution text 'Prokurist' needs the
// confirmation -> preview says who is NOT screened any more -> reload keeps everything -> second import (persons file with a new
// relation at Max) -> the decision and the rule hits open again (umfeld-geaendert) -> acknowledge -> withdraw the decision ->
// keyboard and focus -> console clean, only same-origin requests, 360 px without horizontal scrolling, touch targets of 44 px.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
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
const MANDATES = [
  'Mandantennummer;Name;Rechtsform;Status;Mandatsende',
  '10001;Muster Holding GmbH;GmbH;aktiv;',
  '10002;Beispiel Verwaltungs GmbH;GmbH;aktiv;',
].join('\n');
const PERSONS_1 = [
  'Mandantennummer;Rolle;Name;Vorname;Geburtsdatum',
  '10001;Gesellschafter;Beispiel;Max;1970-03-04',
  '10001;Ehemann;Beispiel;Max;1970-03-04',
  '10001;Sohn;Beispiel;Paul;2001-05-05',
  '10001;Prokurist;Muster;Hans;1965-01-01',
  '10002;Gesellschafter;Beispiel;Erika;1972-08-15',
  '10002;Ehemann;Muster;Karl;1960-06-06',
].join('\n');
// the next stand: a NEW relation at Max and mandate 10001 (the environment of Max and of mandate 10001 changes)
const PERSONS_2 = [PERSONS_1, '10001;Freund;Beispiel;Max;1970-03-04'].join('\n');

// round 32: the next stand loses Erika (a shareholder of 10002): she must NOT vanish from the screening
const PERSONS_3 = PERSONS_2.split('\n')
  .filter((l) => !l.includes(';Erika;'))
  .join('\n');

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

async function gotoPage(page, area, name) {
  await page.getByRole('dialog', { name: 'Hauptnavigation' }).waitFor({ timeout: 15000 });
  const neighbour = page.locator(`[aria-label="Zur Seite ${name}"]`);
  if (await neighbour.count()) await neighbour.first().click();
  else {
    const back = page.locator('[aria-label^="Zurück zu"]');
    if (await back.count()) await back.first().click();
    await page.waitForTimeout(900);
    await page.locator(`[aria-label^="${area}"]`).first().click();
    await page.waitForTimeout(900);
    await page.locator(`[aria-label^="${name} ·"]`).first().click();
  }
  await page.waitForTimeout(400);
}

const scrollTo = async (page, locator) => {
  await locator.first().evaluate((e) => e.scrollIntoView({ block: 'start' }));
  await page.waitForTimeout(250);
};
const shot = (page, name) => page.screenshot({ path: join(SHOTS, `gwg-${name}.png`) });
const text = (page, id) => page.getByTestId(id).innerText();
const focusedId = (page) =>
  page.evaluate(() => document.activeElement?.getAttribute('data-testid') ?? null);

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

  const importBoth = async (persons, label) => {
    await gotoPage(page, 'Mandanten', 'Import');
    await page.getByRole('heading', { name: 'Mandanten einlesen' }).waitFor({ timeout: 10000 });
    await page.getByTestId('file-mandates').setInputFiles({
      name: 'mandanten.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(MANDATES, 'utf8'),
    });
    await page.getByTestId('file-persons').setInputFiles({
      name: 'personen.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(persons, 'utf8'),
    });
    await page.getByTestId('import-result').waitFor({ timeout: 5000 });
    await page.getByTestId('preview-button').click();
    await page.getByTestId('merge-preview').waitFor({ timeout: 5000 });
    await page.getByTestId('relations-replace').waitFor({ timeout: 5000 });
    const line = await text(page, 'relations-replace');
    await scrollTo(page, page.getByTestId('relations-replace'));
    await shot(page, `clarify-${label}-import-preview-360`);
    return line;
  };
  const apply = async () => {
    await page.getByTestId('confirm').check();
    await page.getByTestId('apply-button').click();
    await page.getByTestId('import-done').waitFor({ timeout: 15000 });
  };
  const openClarify = async () => {
    await gotoPage(page, 'Klären', 'Beziehungen');
    await page
      .getByRole('heading', { name: 'Beziehungen klären', level: 1 })
      .waitFor({ timeout: 5000 });
  };
  const counts = async () =>
    Object.fromEntries(
      await page
        .getByTestId('clarify-counts')
        .locator('li')
        .evaluateAll((l) =>
          l.map((x) => [x.getAttribute('data-kind'), Number(x.textContent.split(': ').pop())]),
        ),
    );
  const openCount = async () => Number((await text(page, 'clarify-open-count')).replace(/\D/g, ''));
  const cardOf = (kind) =>
    page
      .getByTestId('clarify-card')
      .filter({ has: page.locator(`[data-testid="card-kind"]:text-is("${kind}")`) });

  // ---- 0. empty page before any import
  await page.goto(URL);
  await openClarify();
  check(
    'before any import the page says no relations are stored',
    (await page.getByTestId('clarify-none').count()) === 1 &&
      /Personen-Datei/.test(await text(page, 'clarify-none')),
  );

  // ---- 1. import mandates AND persons: preview line
  const line1 = await importBoth(PERSONS_1, '1');
  check(
    'preview line "Beziehungen ersetzen: 6 Beziehungen, 7 Beteiligte (vorher: keine gespeichert)"',
    /Beziehungen ersetzen: 6 Beziehungen, 7 Beteiligte \(vorher: keine gespeichert\)/.test(line1),
    line1.slice(0, 120),
  );
  check('preview says how many stay open', /Danach offen: 4/.test(line1), line1.slice(-160));
  await apply();
  check(
    'done page says the relations were replaced',
    (await page.getByTestId('done-relations').count()) === 1,
  );

  // ---- 2. the list shows the open relations
  await openClarify();
  check('header "Offen: 4"', (await text(page, 'clarify-open-count')).includes('Offen: 4'));
  check(
    'the page warns: "nicht relevant" ends the screening, can be withdrawn at any time',
    /beendet die Sanktionsprüfung/.test(await text(page, 'clarify-warn')) &&
      /jederzeit zurückgenommen/.test(await text(page, 'clarify-warn')),
  );
  check(
    'four open relations (Ehemann twice, Sohn, Prokurist), the core roles are accepted',
    (await page.getByTestId('clarify-card').count()) === 4 && (await counts()).accepted === 2,
    JSON.stringify(await counts()),
  );
  const groups = await page
    .getByTestId('clarify-group')
    .evaluateAll((g) => g.map((x) => [x.getAttribute('data-kind'), x.textContent]));
  check(
    'groups by relation text: Ehemann 2, Sohn 1, Prokurist 1 (caution text marked)',
    groups.length === 3 &&
      groups.some(([k, t]) => k === 'ehemann' && /2 Beziehungen/.test(t)) &&
      groups.some(([k, t]) => k === 'prokurist' && /Vorsicht-Text/.test(t)),
    JSON.stringify(groups.map(([k]) => k)),
  );
  const card = cardOf('Ehemann').first();
  const cardText = await card.innerText();
  check(
    'a card names both parties, kind, mandate and the reason in words',
    /Max Beispiel/.test(cardText) &&
      /Person/.test(cardText) &&
      /Mandat 10001/.test(cardText) &&
      /noch nicht entschieden/.test(cardText),
    cardText.slice(0, 160).replace(/\n/g, ' | '),
  );
  await shot(page, 'clarify-list-360');
  const w1 = await noHScroll(page);
  check('360 px: no horizontal scrolling on the list', w1.ok, w1.detail);
  const heights = await page
    .getByTestId('act-not-relevant')
    .evaluateAll((b) => b.map((x) => x.getBoundingClientRect().height));
  check(
    'touch targets of the action buttons are at least 44 px',
    heights.length > 0 && heights.every((h) => h >= 43.5),
    heights.join(','),
  );

  // ---- 3. rule for 'Ehemann'
  await page
    .getByTestId('clarify-group')
    .and(page.locator('[data-kind="ehemann"]'))
    .getByTestId('group-rule')
    .click();
  await page.getByTestId('clarify-panel').waitFor();
  check(
    'opening the panel moves the focus to its heading',
    (await focusedId(page)) === 'clarify-panel-title',
  );
  check('save is disabled without a reason', await page.getByTestId('clarify-save').isDisabled());
  await page.getByTestId('clarify-reason').fill('ab');
  check(
    'a two-letter reason is not enough (text says so)',
    (await page.getByTestId('clarify-save').isDisabled()) &&
      (await page.getByTestId('clarify-reason-invalid').count()) === 1,
  );
  await page.getByTestId('clarify-reason').fill('Ehepartner ohne eigene Rolle im Unternehmen');
  const eff1 = await text(page, 'clarify-effect');
  check(
    'preview: 2 hits are acknowledged, "Karl Muster wird nicht mehr geprüft", Max stays screened',
    /2 Regeltreffer werden quittiert/.test(eff1) &&
      /Person Karl Muster wird nicht mehr geprüft/.test(eff1) &&
      !/Max Beispiel wird nicht mehr/.test(eff1),
    eff1.replace(/\n/g, ' | '),
  );
  await scrollTo(page, page.getByTestId('clarify-panel'));
  await shot(page, 'clarify-rule-panel-360');
  await page.getByTestId('clarify-save').click();
  await page.getByTestId('clarify-saved').waitFor({ timeout: 10000 });
  check(
    'after saving the focus is on the result heading',
    (await focusedId(page)) === 'clarify-saved-title',
  );
  check(
    'the result is in the live region',
    (await page.getByTestId('clarify-live').getAttribute('role')) === 'status' &&
      /Regel gespeichert/.test(await text(page, 'clarify-live')),
  );
  check(
    'open: 2, hidden by rule: 2',
    (await openCount()) === 2 && (await counts()).ignoredByRule === 2,
    JSON.stringify(await counts()),
  );
  check(
    'Karl is listed under "Nicht mehr geprüft"',
    (await text(page, 'clarify-only-ignored')).includes('Karl Muster'),
  );

  // ---- 4. 'Sohn' decided not relevant
  await cardOf('Sohn').getByTestId('act-not-relevant').click();
  await page.getByTestId('clarify-reason').fill('Volljähriger Sohn, keine Rolle im Unternehmen');
  const eff2 = await text(page, 'clarify-effect');
  check(
    'preview names Paul Beispiel as no longer screened',
    /Person Paul Beispiel wird nicht mehr geprüft/.test(eff2),
    eff2.replace(/\n/g, ' | '),
  );
  check(
    'a non-caution text needs no confirmation box',
    (await page.getByTestId('clarify-confirm').count()) === 0,
  );
  await page.getByTestId('clarify-save').click();
  await page.getByTestId('clarify-saved').waitFor({ timeout: 10000 });
  check('open: 1 (only Prokurist)', (await openCount()) === 1);

  // ---- 5. caution text 'Prokurist'
  await cardOf('Prokurist').getByTestId('act-not-relevant').click();
  await page.getByTestId('clarify-panel').waitFor();
  await page
    .getByTestId('clarify-reason')
    .fill('Prokura ist nur intern, geprüft mit Handelsregister');
  check(
    'caution text: save stays blocked without the confirmation, explanation shown',
    (await page.getByTestId('clarify-save').isDisabled()) &&
      /Gesperrt/.test(await text(page, 'clarify-confirm-needed')),
  );
  await shot(page, 'clarify-caution-blocked-360');
  await page.getByTestId('clarify-confirm').check();
  check(
    'with the confirmation the save is possible',
    await page.getByTestId('clarify-save').isEnabled(),
  );
  const eff3 = await text(page, 'clarify-effect');
  check(
    'preview names Hans Muster as no longer screened',
    /Hans Muster wird nicht mehr geprüft/.test(eff3),
    eff3.replace(/\n/g, ' | '),
  );
  await scrollTo(page, page.getByTestId('clarify-panel'));
  await shot(page, 'clarify-not-screened-preview-360');
  await page.getByTestId('clarify-save').click();
  await page.getByTestId('clarify-saved').waitFor({ timeout: 10000 });
  check(
    'open: 0, nothing open message',
    (await openCount()) === 0 && (await page.getByTestId('clarify-empty').count()) === 1,
  );
  const c3 = await counts();
  check(
    'numbers: 2 hidden by rule, 2 decided, 3 not screened any more (Karl, Paul, Hans)',
    c3.ignoredByRule === 2 && c3.ignoredByDecision === 2 && c3.onlyIgnored === 3,
    JSON.stringify(c3),
  );
  await shot(page, 'clarify-all-done-360');

  // ---- 6. reload keeps everything
  await page.reload();
  await openClarify();
  const c4 = await counts();
  check(
    'after a reload everything is still there',
    (await openCount()) === 0 &&
      c4.ignoredByRule === 2 &&
      c4.ignoredByDecision === 2 &&
      c4.onlyIgnored === 3,
    JSON.stringify(c4),
  );
  await page.getByTestId('clarify-list').selectOption('entschieden');
  check(
    'the list "Entschieden" shows the two decisions with reason',
    (await page.getByTestId('clarify-card').count()) === 2 &&
      /Volljähriger Sohn/.test(await text(page, 'clarify-cards')),
  );

  // ---- 7. second import: a new relation at Max
  const line2 = await importBoth(PERSONS_2, '2');
  check(
    'second preview: 7 relations (before: 6), open count announced',
    /Beziehungen ersetzen: 7 Beziehungen, 7 Beteiligte \(vorher: 6 Beziehungen, 7 Beteiligte\)/.test(
      line2,
    ) && /Danach offen: 4 \(vorher 0\)/.test(line2),
    line2.replace(/\n/g, ' | ').slice(0, 260),
  );
  await apply();
  await openClarify();
  check(
    'header "Offen: 4" after the new relation',
    (await openCount()) === 4,
    String(await openCount()),
  );
  const reasons = await page.getByTestId('clarify-reasons').locator('li').allInnerTexts();
  check(
    'reasons: 3 × umfeld-geaendert (decisions Sohn and Prokurist, rule hit Ehemann of Max), 1 × unbekannt (Freund)',
    reasons.some((t) => /Umfeld geändert.*: 3/.test(t)) &&
      reasons.some((t) => /Unbekannter Beziehungstext.*: 1/.test(t)),
    reasons.join(' | '),
  );
  await scrollTo(page, page.getByTestId('clarify-reasons'));
  await shot(page, 'clarify-reopened-360');
  await page.getByTestId('clarify-reason-filter').selectOption('umfeld-geaendert');
  const sohn = cardOf('Sohn');
  check(
    'the reopened decision stands on its card (old decision with reason and day)',
    /nicht relevant vom/.test(await sohn.getByTestId('card-decision').innerText()) &&
      /Volljähriger Sohn/.test(await sohn.innerText()),
    (await sohn.innerText()).replace(/\n/g, ' | ').slice(0, 200),
  );
  check(
    'a decision is decided again, a rule hit is acknowledged',
    (await sohn.getByTestId('act-acknowledge').count()) === 0 &&
      (await cardOf('Ehemann').first().getByTestId('act-acknowledge').count()) === 1,
  );

  // ---- 8. acknowledge one rule hit
  await cardOf('Ehemann').first().getByTestId('act-acknowledge').click();
  await page.getByTestId('clarify-reason').fill('Umfeld angesehen, weiterhin ohne Bezug');
  await page.getByTestId('clarify-save').click();
  await page.getByTestId('clarify-saved').waitFor({ timeout: 10000 });
  check(
    'after acknowledging, one hit less is open',
    (await openCount()) === 3,
    String(await openCount()),
  );

  // ---- 9. withdraw the Sohn decision (keyboard)
  const sohn2 = cardOf('Sohn');
  await sohn2.getByTestId('act-withdraw').focus();
  await page.keyboard.press('Enter');
  await page.getByTestId('clarify-panel').waitFor();
  check(
    'the keyboard opens the panel, focus on its heading',
    (await focusedId(page)) === 'clarify-panel-title',
  );
  await page.keyboard.press('Tab');
  check('Tab moves on to the reason field', (await focusedId(page)) === 'clarify-reason');
  await page.keyboard.type('Rückfrage beim Mandanten, Sohn wird doch Prokurist');
  await page.getByTestId('clarify-save').click();
  await page.getByTestId('clarify-saved').waitFor({ timeout: 10000 });
  await page.getByTestId('clarify-reason-filter').selectOption('alle');
  const sohn3 = cardOf('Sohn');
  check(
    'withdrawn: the card shows no decision and is open as "unbekannter Beziehungstext"',
    (await sohn3.getByTestId('card-decision').count()) === 0 &&
      /noch nicht entschieden/.test(await sohn3.innerText()) &&
      (await sohn3.getByTestId('act-withdraw').count()) === 0,
  );
  const c5 = await counts();
  check(
    'numbers: no decision in force (Prokurist reopened, Sohn withdrawn), 3 open, 2 rule hits hidden, 1 stale decision (Prokurist)',
    c5.ignoredByDecision === 0 &&
      c5.open === 3 &&
      c5.ignoredByRule === 2 &&
      c5.staleDecisions === 1,
    JSON.stringify(c5),
  );
  await scrollTo(page, page.getByTestId('clarify-cards'));
  await shot(page, 'clarify-withdrawn-360');
  const w2 = await noHScroll(page);
  check('360 px: no horizontal scrolling after the actions', w2.ok, w2.detail);

  // ---- 10. contrast of the warning box
  const contrast = await page.evaluate(() => {
    const el = document.querySelector('[data-testid="clarify-warn"]');
    const parse = (c) => c.match(/[\d.]+/g).map(Number);
    const lin = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    const L = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
    const cs = getComputedStyle(el);
    const a = L(parse(cs.color));
    const b = L(parse(cs.backgroundColor));
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  });
  check('contrast of the warning text is at least 4.5:1', contrast >= 4.5, contrast.toFixed(2));

  // ---- 11. round 32: a party falls out of the import (Erika, shareholder of 10002) -> named in the preview, stays a target
  const openTargets = async () => {
    await gotoPage(page, 'Klären', 'Prüfziele');
    await page
      .getByRole('heading', { name: /Prüfziele der Sanktionsprüfung/, level: 1 })
      .waitFor({ timeout: 5000 });
  };
  await importBoth(PERSONS_3, '3');
  const gone = page.getByTestId('relations-gone');
  const goneText = await gone.innerText();
  check(
    'the preview NAMES the party that is no longer in the import, with mandate and former relation',
    (await page.getByTestId('gone-party').count()) === 1 &&
      /Nicht mehr im Import: 1/.test(goneText) &&
      /Erika Beispiel/.test(goneText) &&
      /Mandat 10002/.test(goneText) &&
      /Gesellschafter bei/.test(goneText),
    goneText.replace(/\n/g, ' | '),
  );
  check(
    'the preview warns that they stay screened until confirmed gone',
    /weiter geprüft, bis Sie bestätigen, dass sie ausgeschieden sind/.test(goneText),
  );
  await scrollTo(page, gone);
  await shot(page, 'clarify-3-gone-in-preview-360');
  const w3 = await noHScroll(page);
  check('360 px: no horizontal scrolling (preview with a party that leaves)', w3.ok, w3.detail);
  await apply();
  await openTargets();
  await page.getByTestId('targets-list').selectOption('vorlaeufig');
  const erika = page.locator('[data-testid="target-row"][data-name="Erika Beispiel"]');
  check(
    'Prüfziele: Erika is still a target, provisional, "nicht mehr im Import" with her former relation',
    (await erika.count()) === 1 &&
      /nicht mehr im Import/.test(await erika.innerText()) &&
      /Gesellschafter bei Beispiel Verwaltungs GmbH/.test(await erika.innerText()),
    (await erika.innerText()).replace(/\n/g, ' | '),
  );
  await scrollTo(page, erika);
  await shot(page, 'targets-dropped-360');
  const w4 = await noHScroll(page);
  check('360 px: no horizontal scrolling (targets with a dropped party)', w4.ok, w4.detail);
  await page.reload();
  await openTargets();
  await page.getByTestId('targets-list').selectOption('vorlaeufig');
  check('after a reload she is still there (stored)', (await erika.count()) === 1);
  await erika.getByTestId('drop-open').click();
  check(
    'confirming opens a panel with the focus on its heading, save disabled without a reason',
    (await focusedId(page)) === 'drop-panel-title' &&
      (await page.getByTestId('drop-save').isDisabled()),
  );
  check(
    'the panel says what happens ("wird danach nicht mehr geprüft")',
    /Erika Beispiel wird danach nicht mehr geprüft/.test(await text(page, 'drop-effect')),
  );
  await page.getByTestId('drop-reason').fill('ab');
  check(
    'a two-letter reason is refused with a text',
    (await page.getByTestId('drop-save').isDisabled()) &&
      (await page.getByTestId('drop-reason-invalid').count()) === 1,
  );
  await page.getByTestId('drop-reason').fill('Erika ist laut Handelsregister ausgeschieden');
  await scrollTo(page, page.getByTestId('drop-panel'));
  await shot(page, 'targets-drop-panel-360');
  await page.getByTestId('drop-save').click();
  await page
    .getByTestId('targets-drop-live')
    .filter({ hasText: 'nicht mehr geprüft' })
    .waitFor({ timeout: 10000 });
  check(
    'saved: the live region says she is no longer screened, the row is gone',
    (await erika.count()) === 0 &&
      /Erika Beispiel wird nicht mehr geprüft/.test(await text(page, 'targets-drop-live')),
  );
  await page.reload();
  await openTargets();
  await page.getByTestId('targets-list').selectOption('vorlaeufig');
  check('after a reload she stays away', (await erika.count()) === 0);
  // she appears in the next import again: an ordinary, confirmed party
  await importBoth(PERSONS_2, '4');
  check(
    'the next import names her as new',
    (await page.getByTestId('relations-appeared').count()) === 1 &&
      /Erika Beispiel/.test(await page.getByTestId('relations-appeared').textContent()),
  );
  await apply();
  await openTargets();
  await page.getByTestId('targets-list').selectOption('bestaetigt');
  check(
    'shown again: Erika is a confirmed target and no "nicht mehr im Import" row exists',
    (await page.locator('[data-testid="target-row"][data-name="Erika Beispiel"]').count()) === 1 &&
      (await page.getByTestId('target-dropped').count()) === 0,
  );

  const origin = new globalThis.URL(URL).origin;
  const foreign = requests.filter(
    (u) => !(u.startsWith('data:') || u.startsWith('blob:') || u.startsWith(origin + '/')),
  );
  check(
    'no external requests (only same origin, data:, blob:)',
    foreign.length === 0,
    foreign.join(', '),
  );
  check(
    'no console errors or warnings, no page errors',
    consoleProblems.length === 0,
    consoleProblems.join(' | '),
  );
} catch (e) {
  check('clarify test ran to the end', false, String(e?.stack ?? e));
} finally {
  await browser?.close();
  preview?.kill();
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length === 0 ? 0 : 1);
