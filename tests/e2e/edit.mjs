// Real-browser test of editing the gwg fields (round 27, not collected by vitest): node tests/e2e/edit.mjs
// Same setup as import.mjs (Chromium through Playwright, `vite preview` on 5178 started here when nothing answers, GWG_SHOT_DIR for
// screenshots). The CSV is INVENTED and made at run time as a buffer (never written to the repo).
// Checks: import invented mandates -> detail -> "Bearbeiten": set a group, identified, PEP -> the preview shows the review date ->
// save -> the list shows class and review date -> the BROWSER CLOCK is moved forward: 'FÄLLIG' and 'ÜBERFÄLLIG' appear in the list
// (the real test of the deadline flags) -> quick actions -> reload keeps the state -> "Pflege > Risikogruppen": a class change shows
// the affected mandates, a used group cannot be removed, a new group -> console without problems, only same-origin requests,
// 360 px without horizontal scrolling.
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
const CSV = [
  'Mandantennummer;Name;Rechtsform;Status;Mandatsende',
  '40001;Bäckerei Test GmbH;GmbH;aktiv;',
  '40002;Muster Bau GmbH;GmbH;aktiv;',
  '40003;Anna Beispiel;natürliche Person;aktiv;',
  '40004;Alte Firma GmbH;GmbH;inaktiv;2021-03-31',
].join('\n');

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

/** Opens a page of the navigation by its name (a neighbour button, a direct button, or through its area). */
async function gotoPage(page, area, name) {
  await page.getByRole('dialog', { name: 'Hauptnavigation' }).waitFor({ timeout: 15000 });
  const neighbour = page.locator(`[aria-label="Zur Seite ${name}"]`);
  if (await neighbour.count()) await neighbour.first().click();
  else {
    // not in the same area: one level up, the area, then the page
    const back = page.locator('[aria-label^="Zurück zu"]');
    if (await back.count()) await back.first().click();
    await page.waitForTimeout(900); // the wheel turns: wait until the next level is settled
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
const rowOf = (page, id) => page.getByTestId('mandate-row').and(page.locator(`[data-id="${id}"]`));
const focusedId = (page) =>
  page.evaluate(() => document.activeElement?.getAttribute('data-testid'));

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
  // the browser clock: 2026-11-29 10:00 local time, running; moved forward later
  await context.clock.install({ time: new Date('2026-11-29T10:00:00') });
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

  // ---- 0. import four invented mandates
  await page.goto(URL);
  await gotoPage(page, 'Mandanten', 'Import');
  await page.getByRole('heading', { name: 'Mandanten einlesen' }).waitFor({ timeout: 10000 });
  await page.getByTestId('file-mandates').setInputFiles({
    name: 'mandanten.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(CSV, 'utf8'),
  });
  await page.getByTestId('import-result').waitFor({ timeout: 5000 });
  await page.getByTestId('preview-button').click();
  await page.getByTestId('merge-preview').waitFor({ timeout: 5000 });
  await page.getByTestId('confirm').check();
  await page.getByTestId('apply-button').click();
  await page.getByTestId('import-done').waitFor({ timeout: 15000 });
  check('setup: four invented mandates imported', true);

  await gotoPage(page, 'Mandanten', 'Liste');
  await page.getByTestId('list-count').waitFor({ timeout: 5000 });
  check(
    'list shows 4 mandates, none classified yet',
    (await text(page, 'list-count')) === '4 Mandate' &&
      /nicht eingestuft/.test(await rowOf(page, '40001').innerText()),
  );

  // ---- 1. edit form of 40001: group, identified, last check -> preview with the review date
  await rowOf(page, '40001').click();
  await page.getByTestId('mandate-detail').waitFor();
  check(
    'detail has "Bearbeiten" and the three quick actions',
    (await page.getByTestId('edit-open').count()) === 1 &&
      (await page.getByTestId('quick-actions').locator('button').count()) === 3,
  );
  const detail0 = await text(page, 'mandate-detail');
  check(
    'detail: no more "Bearbeiten folgt", says what DATEV owns',
    !/Bearbeiten folgt/.test(detail0) && /kommen aus DATEV/.test(detail0),
  );
  check(
    'quick action "Periodische Prüfung" is not possible for an unidentified mandate, with the reason',
    (await page.getByTestId('quick-reviewed').isDisabled()) &&
      /Jetzt nicht möglich/.test(await text(page, 'quick-reviewed-why')),
  );
  await page.getByTestId('edit-open').click();
  await page.getByTestId('mandate-edit').waitFor();
  check(
    'after opening the form the focus is on its heading',
    (await focusedId(page)) === 'edit-title',
  );
  check('save is disabled while nothing changed', await page.getByTestId('edit-save').isDisabled());
  check(
    'the status select offers only the allowed steps from "leer"',
    JSON.stringify(
      await page
        .getByTestId('edit-status')
        .locator('option')
        .evaluateAll((o) => o.map((x) => x.value)),
    ) === JSON.stringify(['leer', 'unvollstaendig', 'vollstaendig']),
  );
  await page.getByTestId('edit-group').selectOption('M-01');
  await page.getByTestId('edit-status').selectOption('vollstaendig');
  check(
    'identified without a last-check date: the preview refuses (bad-status) and says why',
    (await page.getByTestId('edit-preview-error').getAttribute('data-reason')) === 'bad-status',
  );
  await page.getByTestId('edit-last-check').fill('2025-03-01');
  await page.getByTestId('edit-preview').locator('[data-testid="edit-effects"]').waitFor();
  check(
    'live preview: class normal, next review 01.03.2027 (24 months)',
    (await text(page, 'effect-class')).includes('nicht eingestuft → normal') &&
      (await text(page, 'effect-review')).includes('01.03.2027'),
    `${await text(page, 'effect-class')} | ${await text(page, 'effect-review')}`,
  );
  check(
    'save is disabled without a reason, with a hint',
    (await page.getByTestId('edit-save').isDisabled()) &&
      (await page.getByTestId('edit-reason-missing').count()) === 1,
  );
  await page.getByTestId('edit-reason').fill('ab');
  check('a reason of 2 characters is not enough', await page.getByTestId('edit-save').isDisabled());
  await scrollTo(page, page.getByTestId('edit-title'));
  await shot(page, 'edit-form-360');
  await scrollTo(page, page.getByTestId('edit-preview'));
  await shot(page, 'edit-preview-360');
  const w1 = await noHScroll(page);
  check('360 px: no horizontal scrolling in the edit form', w1.ok, w1.detail);
  await page.getByTestId('edit-reason').fill('Ausweis am Schalter geprüft');
  check('save is enabled with a reason', await page.getByTestId('edit-save').isEnabled());
  await page.getByTestId('edit-save').click();
  await page.getByTestId('edit-done').waitFor({ timeout: 10000 });
  check(
    'after saving the focus is on the result heading',
    (await focusedId(page)) === 'edit-done-title',
  );
  check(
    'the result is written into the live region (role=status, aria-live=polite)',
    (await page.getByTestId('edit-live').getAttribute('role')) === 'status' &&
      (await page.getByTestId('edit-live').getAttribute('aria-live')) === 'polite' &&
      /Änderung gespeichert \(Generation 2\)/.test(await text(page, 'edit-live')),
  );
  check(
    'the result shows the changes and the effect',
    /Risikogruppe: – → M-01/.test(await text(page, 'edit-done')) ||
      /Risikogruppe: leer → M-01/.test(await text(page, 'edit-done')),
  );
  await scrollTo(page, page.getByTestId('edit-done'));
  await shot(page, 'edit-saved-360');
  await page.getByTestId('edit-continue').click();
  await page.getByTestId('mandate-detail').waitFor();
  const detail1 = await text(page, 'mandate-detail');
  check(
    'detail: new values, the review date and the log entry with its reason',
    /M-01/.test(detail1) &&
      /01\.03\.2027/.test(detail1) &&
      /identifiziert/.test(detail1) &&
      /gwg-Felder geändert/.test(detail1) &&
      /Begründung: Ausweis am Schalter geprüft/.test(detail1),
  );
  await shot(page, 'detail-edited-360');

  // ---- 2. 40002: low group + PEP -> the PEP wins ('hoch'), 12 months
  await page.getByRole('button', { name: 'Zurück zur Liste' }).click();
  await rowOf(page, '40002').click();
  await page.getByTestId('edit-open').click();
  await page.getByTestId('mandate-edit').waitFor();
  await page.getByTestId('edit-group').selectOption('N-01');
  await page.getByTestId('edit-pep').check();
  await page.getByTestId('edit-status').selectOption('vollstaendig');
  await page.getByTestId('edit-last-check').fill('2026-06-01');
  await page.getByTestId('edit-notes').waitFor();
  const notes = await text(page, 'edit-notes');
  check(
    'PEP: the preview highlights that a PEP is always "hoch"',
    /PEP gesetzt/.test(notes) && /PEP-Kennzeichnung gilt vor ihr/.test(notes),
    notes.slice(0, 120),
  );
  check(
    'PEP with a low group: class hoch, review 01.06.2027 (12 months)',
    (await text(page, 'effect-class')).includes('→ hoch') &&
      (await text(page, 'effect-review')).includes('01.06.2027'),
  );
  await scrollTo(page, page.getByTestId('edit-notes'));
  await shot(page, 'edit-pep-360');
  await page.getByTestId('edit-reason').fill('Hinweis aus öffentlicher Quelle');
  await page.getByTestId('edit-save').click();
  await page.getByTestId('edit-done').waitFor({ timeout: 10000 });
  await page.getByTestId('edit-continue').click();
  await page.getByRole('button', { name: 'Zurück zur Liste' }).click();

  // ---- 3. 40003: quick action "identified today", then a group
  await rowOf(page, '40003').click();
  await page.getByTestId('quick-identified').click();
  await page.getByTestId('quick-identified-panel').waitFor();
  const prefilled = await page.getByTestId('quick-reason').inputValue();
  check(
    'quick action: the reason is pre-filled and can be changed',
    prefilled.length > 10,
    prefilled,
  );
  check(
    'quick action: a note says that without a group there is no review date',
    /keinen Prüftermin/.test(await text(page, 'quick-identified-panel')),
  );
  await scrollTo(page, page.getByTestId('quick-actions'));
  await shot(page, 'quick-panel-360');
  await page.getByTestId('quick-reason').fill('');
  check(
    'quick action: confirm is disabled without a reason',
    await page.getByTestId('quick-confirm').isDisabled(),
  );
  await page.getByTestId('quick-reason').fill(prefilled);
  await page.getByTestId('quick-confirm').click();
  await page.getByTestId('edit-done').waitFor({ timeout: 10000 });
  check(
    'quick action saved (Generation 4)',
    /Generation 4/.test(await text(page, 'edit-live')),
    await text(page, 'edit-live'),
  );
  await page.getByTestId('edit-continue').click();
  const d3 = await text(page, 'mandate-detail');
  check(
    'after "identified today": 29.11.2026 is the last check, "identifiziert"',
    /29\.11\.2026/.test(d3) && /identifiziert/.test(d3),
  );
  check(
    'the quick action "identified" is now "schon erledigt"',
    /Schon erledigt/.test(await text(page, 'quick-identified-why')),
  );
  await page.getByTestId('edit-open').click();
  await page.getByTestId('edit-group').selectOption('N-01');
  await page.getByTestId('edit-reason').fill('Einstufung nach Risikoanalyse');
  check(
    'group N-01 (niedrig): next review 29.11.2029 (36 months)',
    (await text(page, 'effect-review')).includes('29.11.2029'),
  );
  await page.getByTestId('edit-save').click();
  await page.getByTestId('edit-done').waitFor({ timeout: 10000 });
  await page.getByTestId('edit-continue').click();
  await page.getByRole('button', { name: 'Zurück zur Liste' }).click();

  // ---- 4. the list shows class and review date
  const r1 = await rowOf(page, '40001').innerText();
  const r2 = await rowOf(page, '40002').innerText();
  const r3 = await rowOf(page, '40003').innerText();
  check(
    'list: 40001 normal, review 01.03.2027, identified, no flag',
    /Risiko: normal/.test(r1) &&
      /Prüftermin 01\.03\.2027/.test(r1) &&
      /identifiziert/.test(r1) &&
      !/FÄLLIG/.test(r1),
    r1.replace(/\n/g, ' | '),
  );
  check(
    'list: 40002 hoch (PEP), review 01.06.2027',
    /Risiko: hoch \(PEP\)/.test(r2) && /Prüftermin 01\.06\.2027/.test(r2),
    r2.replace(/\n/g, ' | '),
  );
  check(
    'list: 40003 niedrig, review 29.11.2029',
    /Risiko: niedrig/.test(r3) && /Prüftermin 29\.11\.2029/.test(r3),
    r3.replace(/\n/g, ' | '),
  );
  await page.getByTestId('list-filter').selectOption('nicht-eingestuft');
  check(
    'filter "Nicht eingestuft": none of the active mandates',
    (await text(page, 'list-count')) === '0 von 4 Mandaten',
    await text(page, 'list-count'),
  );
  await page.getByTestId('list-filter').selectOption('alle');
  await shot(page, 'list-classified-360');

  // ---- 5. the browser clock moves forward: the deadline flags appear (the real test of the flags)
  // Playwright's fastForward fails above about 24 days at once (32-bit): go in steps of 20 days; each step fires the page's day check
  const jump = async (iso) => {
    const target = new Date(iso).getTime();
    for (;;) {
      const now = await page.evaluate(() => Date.now());
      const left = target - now;
      if (left <= 0) break;
      await page.clock.fastForward(Math.min(left, 20 * 86_400_000));
      await page.waitForTimeout(150);
    }
    await page.waitForTimeout(600);
  };
  await jump('2027-02-15T10:00:00');
  const f1 = await rowOf(page, '40001').innerText();
  check(
    'clock 15.02.2027: 40001 is "FÄLLIG in 14 Tagen"',
    /FÄLLIG in 14 Tagen/.test(f1),
    f1.replace(/\n/g, ' | '),
  );
  check(
    'clock 15.02.2027: nobody is overdue yet',
    /Überfällig \(0\)/.test(await page.getByTestId('list-filter').innerText()),
  );
  await shot(page, 'list-due-360');
  await jump('2027-03-02T10:00:00');
  const f2 = await rowOf(page, '40001').innerText();
  check(
    'clock 02.03.2027: 40001 is "ÜBERFÄLLIG seit 1 Tag"',
    /ÜBERFÄLLIG seit 1 Tag/.test(f2),
    f2.replace(/\n/g, ' | '),
  );
  check(
    'clock 02.03.2027: filter "Überfällig" counts 1',
    /Überfällig \(1\)/.test(await page.getByTestId('list-filter').innerText()),
  );
  await page.getByTestId('list-filter').selectOption('audit-overdue');
  check(
    'audit list "Prüfung überfällig" shows exactly 40001',
    (await text(page, 'list-count')) === '1 von 4 Mandaten' &&
      (await rowOf(page, '40001').count()) === 1,
  );
  await shot(page, 'list-overdue-360');
  await page.getByTestId('list-filter').selectOption('alle');
  await jump('2027-05-20T10:00:00');
  check(
    'clock 20.05.2027: the PEP mandate 40002 (12 months) is "FÄLLIG in 12 Tagen"',
    /FÄLLIG in 12 Tagen/.test(await rowOf(page, '40002').innerText()),
  );
  // the periodic review: quick action resets the date
  await rowOf(page, '40001').click();
  await page.getByTestId('quick-reviewed').click();
  await page.getByTestId('quick-reviewed-panel').waitFor();
  check(
    'quick action "Periodische Prüfung" shows the new review date (24 months from today)',
    /01\.03\.2027 → 20\.05\.2029/.test(await text(page, 'quick-reviewed-panel')),
    (await text(page, 'quick-reviewed-panel')).replace(/\n/g, ' | ').slice(0, 200),
  );
  await page.getByTestId('quick-confirm').click();
  await page.getByTestId('edit-done').waitFor({ timeout: 10000 });
  await page.getByTestId('edit-continue').click();
  await page.getByRole('button', { name: 'Zurück zur Liste' }).click();
  check(
    'after the review the overdue flag is gone',
    !/ÜBERFÄLLIG/.test(await rowOf(page, '40001').innerText()),
  );

  // ---- 6. reload keeps the state
  await page.reload();
  await page.getByRole('dialog', { name: 'Hauptnavigation' }).waitFor({ timeout: 15000 });
  await page.waitForTimeout(1500);
  if ((await page.getByTestId('list-count').count()) === 0)
    await gotoPage(page, 'Mandanten', 'Liste');
  await page.getByTestId('list-count').waitFor({ timeout: 10000 });
  const rr2 = await rowOf(page, '40002').innerText();
  const rr3 = await rowOf(page, '40003').innerText();
  check(
    'reload: classes and review dates are still there',
    /hoch \(PEP\)/.test(rr2) &&
      /01\.06\.2027/.test(rr2) &&
      /niedrig/.test(rr3) &&
      /29\.11\.2029/.test(rr3),
    `${rr2.replace(/\n/g, ' | ')} // ${rr3.replace(/\n/g, ' | ')}`,
  );

  // ---- 7. Pflege > Risikogruppen
  await gotoPage(page, 'Pflege', 'Risikogruppen');
  await page.getByRole('heading', { name: 'Risikogruppen', level: 1 }).waitFor({ timeout: 5000 });
  check(
    'groups page: 10 start groups',
    (await text(page, 'groups-count')) === '10 Gruppen',
    await text(page, 'groups-count'),
  );
  const m01 = page.getByTestId('group-row').and(page.locator('[data-id="M-01"]'));
  check(
    'M-01 is used by 1 mandate; "Entfernen" is disabled with the numbers named',
    /1 Mandat/.test(await m01.innerText()) &&
      (await m01.getByTestId('group-remove').isDisabled()) &&
      /40001/.test(await m01.getByTestId('group-remove-blocked').innerText()),
  );
  await shot(page, 'groups-360');
  const w2 = await noHScroll(page);
  check('360 px: no horizontal scrolling on the groups page', w2.ok, w2.detail);
  await m01.getByTestId('group-edit').click();
  await page.getByTestId('group-form').waitFor();
  check('the group form takes the focus', (await focusedId(page)) === 'group-form-title');
  await page.getByTestId('group-class').selectOption('hoch');
  await page.getByTestId('group-affected').waitFor();
  const aff = await text(page, 'group-affected');
  check(
    'class change of a used group: the affected mandate is listed with old and new review date',
    /Betroffene Mandate: 1/.test(aff) &&
      /40001/.test(aff) &&
      /20\.05\.2029 → 20\.05\.2028/.test(aff),
    aff.replace(/\n/g, ' | ').slice(0, 220),
  );
  check('class change: a warning box', /verschiebt Prüftermine/.test(aff));
  check('save is disabled without a reason', await page.getByTestId('group-save').isDisabled());
  await scrollTo(page, page.getByTestId('group-preview'));
  await shot(page, 'groups-affected-360');
  const w3 = await noHScroll(page);
  check('360 px: no horizontal scrolling in the group form', w3.ok, w3.detail);
  await page.getByTestId('group-reason').fill('Risikoanalyse 2026: Handwerk wird höher eingestuft');
  await page.getByTestId('group-save').click();
  await page.getByTestId('groups-done').waitFor({ timeout: 10000 });
  check(
    'after saving the focus is on the result and the live region says it',
    (await focusedId(page)) === 'groups-done-title' &&
      /Risikogruppen gespeichert/.test(await text(page, 'groups-live')),
  );
  // a new group: a wrong id is refused in the preview, a good one is saved
  await page.getByTestId('group-new').click();
  await page.getByTestId('group-id').fill('x1');
  await page.getByTestId('group-name').fill('Kunsthandel');
  await page.getByTestId('group-class').selectOption('hoch');
  check(
    'new group with a wrong id: preview error, no save',
    (await page.getByTestId('group-preview-error').getAttribute('data-reason')) ===
      'bad-risk-group' && (await page.getByTestId('group-reason').inputValue()) === '',
  );
  await page.getByTestId('group-id').fill('X-01');
  await page.getByTestId('group-reason').fill('Neue Gruppe für Kunsthandel');
  await page.getByTestId('group-save').click();
  await page.getByTestId('groups-done').waitFor({ timeout: 10000 });
  await page.getByTestId('group-new').waitFor();
  check('groups page: now 11 groups', (await text(page, 'groups-count')) === '11 Gruppen');
  // an unused group can be removed
  const h05 = page.getByTestId('group-row').and(page.locator('[data-id="H-05"]'));
  await h05.getByTestId('group-remove').click();
  await page.getByTestId('group-reason').fill('Gruppe wird nicht gebraucht');
  await page.getByTestId('group-save').click();
  await page.getByTestId('groups-done').waitFor({ timeout: 10000 });
  check(
    'groups page: H-05 removed, 10 groups',
    (await text(page, 'groups-count')) === '10 Gruppen' && (await h05.count()) === 0,
  );

  // the list sees the new class
  await gotoPage(page, 'Mandanten', 'Liste');
  await page.getByTestId('list-count').waitFor({ timeout: 5000 });
  const rc = await rowOf(page, '40001').innerText();
  check(
    'list: 40001 is now "hoch" (group M-01 re-classed) and its review date moved',
    /Risiko: hoch/.test(rc) && /Prüftermin 20\.05\.2028/.test(rc),
    rc.replace(/\n/g, ' | '),
  );
  await rowOf(page, '40001').click();
  const dl = await text(page, 'mandate-detail');
  check(
    'detail: the log shows the edits of this mandate (identification and review)',
    (dl.match(/gwg-Felder geändert/g) ?? []).length >= 2,
  );
  const w4 = await noHScroll(page);
  check('360 px: no horizontal scrolling on the detail with log', w4.ok, w4.detail);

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
  check('edit test ran to the end', false, String(e?.stack ?? e));
} finally {
  await browser?.close();
  preview?.kill();
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length === 0 ? 0 : 1);
