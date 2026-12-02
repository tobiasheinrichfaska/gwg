// Real-browser test of "Klären > Rechtsformen", "Offene Fälle", "Prüfziele" and the removal of a rule (round 31, not collected by vitest): node tests/e2e/forms.mjs
// Same setup as clarify.mjs/import.mjs (Chromium through Playwright, `vite preview` on 5178 started here when nothing answers,
// GWG_SHOT_DIR for screenshots at factor 1). The CSV files are INVENTED and made at run time as buffers (never written to the repo).
// Checks: import with an unknown legal form -> question -> new form -> new import takes the mandate -> change shows the affected
// mandates BEFORE saving -> removal refused while used -> import that loses a mandate -> open issue -> dismiss (stays away, comes back
// when the next comparison finds it again) -> screening targets: counts, file download (content checked, nothing in the repo) ->
// rule hides a party -> removing the rule opens the relation again -> console clean, only same origin, 360 px without scrolling.
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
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
const MANDATES_1 = [
  'Mandantennummer;Name;Rechtsform;Status;Mandatsende',
  '20001;Muster Holding GmbH;GmbH;aktiv;',
  '20002;Fantasia Beispiel;Fantasia-Gesellschaft;aktiv;',
  '20003;Verschwindend Handels GmbH;GmbH;aktiv;',
].join('\n');
// the next stand: 20003 is gone (the whole client base is declared)
const MANDATES_2 = [
  'Mandantennummer;Name;Rechtsform;Status;Mandatsende',
  '20001;Muster Holding GmbH;GmbH;aktiv;',
  '20002;Fantasia Beispiel;Fantasia-Gesellschaft;aktiv;',
].join('\n');
// round 32: a mandates-only stand with one NEW client and one with an unknown legal form
const MANDATES_3 = [
  MANDATES_2,
  '20004;Zwerg Handel;Zwergen AG;aktiv;',
  '20005;Neu Bau GmbH;GmbH;aktiv;',
].join('\n');
const PERSONS = [
  'Mandantennummer;Rolle;Name;Vorname;Geburtsdatum',
  '20001;Gesellschafter;Beispiel;Max;1970-03-04',
  '20001;Ehemann;Beispiel;Erika;1972-08-15',
  '20001;Sohn;Beispiel;Paul;2001-05-05',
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
    acceptDownloads: true,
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

  const importBoth = async (mandates, scope) => {
    await gotoPage(page, 'Mandanten', 'Import');
    await page.getByRole('heading', { name: 'Mandanten einlesen' }).waitFor({ timeout: 10000 });
    await page.getByTestId('file-mandates').setInputFiles({
      name: 'mandanten.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(mandates, 'utf8'),
    });
    await page.getByTestId('file-persons').setInputFiles({
      name: 'personen.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(PERSONS, 'utf8'),
    });
    await page.getByTestId('import-result').waitFor({ timeout: 5000 });
    await page.getByTestId(scope === 'alle' ? 'scope-all' : 'scope-active').check();
    await page.getByTestId('preview-button').click();
    await page.getByTestId('merge-preview').waitFor({ timeout: 5000 });
    await page.getByTestId('confirm').check();
    await page.getByTestId('apply-button').click();
    await page.getByTestId('import-done').waitFor({ timeout: 15000 });
  };
  const noScroll = async (label) => {
    const w = await noHScroll(page);
    check(`360 px: no horizontal scrolling (${label})`, w.ok, w.detail);
  };
  const formCard = (key) => page.locator(`[data-testid="forms-card"][data-key="${key}"]`);
  const openForms = async () => {
    await gotoPage(page, 'Klären', 'Rechtsformen');
    await page
      .getByRole('heading', { name: 'Rechtsformen verwalten', level: 1 })
      .waitFor({ timeout: 5000 });
  };
  const openIssues = async () => {
    await gotoPage(page, 'Klären', 'Offene Fälle');
    await page.getByRole('heading', { name: 'Offene Fälle', level: 1 }).waitFor({ timeout: 5000 });
  };
  const openTargets = async () => {
    await gotoPage(page, 'Klären', 'Prüfziele');
    await page
      .getByRole('heading', { name: /Prüfziele der Sanktionsprüfung/, level: 1 })
      .waitFor({ timeout: 5000 });
  };
  const openClarify = async () => {
    await gotoPage(page, 'Klären', 'Beziehungen');
    await page
      .getByRole('heading', { name: 'Beziehungen klären', level: 1 })
      .waitFor({ timeout: 5000 });
  };
  const counts = async (id) =>
    Object.fromEntries(
      await page
        .getByTestId(id)
        .locator('li')
        .evaluateAll((l) =>
          l.map((x) => [x.getAttribute('data-kind'), Number(x.textContent.split(': ').pop())]),
        ),
    );

  // ---- 0. empty: no placeholders any more, honest empty texts
  await page.goto(URL);
  await openForms();
  check(
    'before any import: forms page shows no placeholder, says no relations are stored (no questions)',
    (await page.getByTestId('forms-questions-none').count()) === 1 &&
      (await page.getByText('Noch nicht gebaut').count()) === 0,
  );
  check(
    '18 built-in forms listed, no form carries a "proposal, confirmation open" marker (Stille Gesellschaft confirmed)',
    (await page.getByTestId('forms-count').innerText()).includes('18 Rechtsformen') &&
      (await page.getByTestId('forms-proposal').count()) === 0 &&
      (await page.getByText('Bestätigung durch die Kanzlei offen').count()) === 0,
  );
  await openIssues();
  check('no open issues: empty text', (await page.getByTestId('issues-empty').count()) === 1);
  await openTargets();
  check(
    'targets without relations: hint to the persons file',
    /Personen-Datei/.test(await text(page, 'targets-none')),
  );

  // ---- 1. import with an unknown legal form
  await importBoth(MANDATES_1, 'aktive');
  await openForms();
  const q = page.getByTestId('forms-question');
  check(
    'the question of the import is listed: text, count 1, example mandate 20002',
    (await q.count()) === 1 &&
      /fantasia gesellschaft/.test(await q.innerText()) &&
      /20002/.test(await q.innerText()),
    (await q.innerText()).replace(/\n/g, ' | '),
  );
  check(
    'GmbH shows the number of stored mandates (2)',
    /2 Mandate/.test(await formCard('gmbh').getByTestId('forms-card-count').innerText()),
  );
  await scrollTo(page, page.getByTestId('forms-questions'));
  await shot(page, 'forms-question-360');
  await noScroll('forms page with a question');

  // ---- 2. answer: new form
  await q.getByTestId('act-question-new').click();
  await page.getByTestId('forms-panel').waitFor();
  check(
    'opening the panel moves the focus to its heading',
    (await focusedId(page)) === 'forms-panel-title',
  );
  check(
    "the panel says the legal classification is the firm's and gwg checks none of it",
    /liegt bei Ihnen; gwg prüft sie nicht/.test(await text(page, 'forms-responsibility')),
  );
  check(
    'save disabled without name, type and reason',
    await page.getByTestId('forms-save').isDisabled(),
  );
  await page.getByTestId('forms-name').fill('Fantasia-Gesellschaft');
  check(
    'the key is proposed from the name',
    (await page.getByTestId('forms-key').inputValue()) === 'fantasia-gesellschaft',
  );
  await page.getByTestId('forms-checktype').selectOption('C');
  check(
    'choosing the check type shows its consequence in plain words',
    /Gesellschaft/.test(await text(page, 'forms-checktype-help')),
  );
  await page.getByTestId('forms-register').uncheck();
  await page.getByTestId('forms-reason').fill('ab');
  check(
    'a two-letter reason is refused with a text',
    (await page.getByTestId('forms-save').isDisabled()) &&
      (await page.getByTestId('forms-reason-invalid').count()) === 1,
  );
  await page
    .getByTestId('forms-reason')
    .fill('Interne Sonderform der Kanzlei, wie GbR eingeordnet');
  check('with a reason the save is possible', await page.getByTestId('forms-save').isEnabled());
  check(
    'preview says the rejected rows only come in with a new import',
    /erst nach einem neuen Import/.test(await text(page, 'forms-effect')),
  );
  await scrollTo(page, page.getByTestId('forms-panel'));
  await shot(page, 'forms-new-panel-360');
  await noScroll('new form panel');
  await page.getByTestId('forms-save').click();
  await page.getByTestId('forms-saved').waitFor({ timeout: 10000 });
  check(
    'after saving the focus is on the result heading',
    (await focusedId(page)) === 'forms-saved-title',
  );
  check(
    'the result is in the live region and points to the new import',
    /Die neue Rechtsform wurde angelegt/.test(await text(page, 'forms-live')) &&
      /neuen Import/.test(await text(page, 'forms-saved-next-import')),
  );
  check(
    'the question is marked as answered (no second answer offered)',
    (await page.getByTestId('forms-question-answered').count()) === 1 &&
      (await page.getByTestId('act-question-new').count()) === 0,
  );
  check(
    'the new form is in the list with check type C, no register lookup, 0 mandates',
    await (async () => {
      const t = await formCard('fantasia-gesellschaft').innerText();
      return (
        /Prüfart C/.test(t) &&
        /Registerabruf: nein/.test(t) &&
        /0 Mandate/.test(t) &&
        /eigene Form/.test(t)
      );
    })(),
  );

  // ---- 3. new import takes the mandate
  await importBoth(MANDATES_1, 'aktive');
  await openForms();
  check(
    'after the new import the question is gone and the new form has 1 mandate',
    (await page.getByTestId('forms-question').count()) === 0 &&
      /1 Mandat/.test(
        await formCard('fantasia-gesellschaft').getByTestId('forms-card-count').innerText(),
      ),
  );

  // ---- 4. change: affected mandates BEFORE saving
  await formCard('fantasia-gesellschaft').getByTestId('act-change').click();
  await page.getByTestId('forms-panel').waitFor();
  await page.getByTestId('forms-checktype').selectOption('B');
  await page.getByTestId('forms-register').check();
  await page.getByTestId('forms-reason').fill('Doch wie einen eingetragenen Kaufmann prüfen');
  const aff = await text(page, 'forms-affected');
  check(
    'preview lists the affected mandate 20002 with old and new duties BEFORE saving',
    /Betroffene Mandate: 1/.test(aff) &&
      /20002/.test(aff) &&
      /Prüfart C, Registerabruf nein/.test(aff) &&
      /Prüfart B, Registerabruf ja/.test(aff),
    aff.replace(/\n/g, ' | '),
  );
  await scrollTo(page, page.getByTestId('forms-panel'));
  await shot(page, 'forms-change-affected-360');
  await noScroll('change panel with affected mandates');
  await page.getByTestId('forms-save').click();
  await page.getByTestId('forms-saved').waitFor({ timeout: 10000 });
  check(
    'the result says one mandate has to be re-checked',
    /1 Mandat muss neu geprüft werden/.test(await text(page, 'forms-saved-affected')),
  );
  check(
    'removal is refused while a mandate uses the form (no button, reason shown)',
    (await formCard('fantasia-gesellschaft').getByTestId('act-remove').count()) === 0 &&
      /1 Mandat nutzt/.test(
        await formCard('fantasia-gesellschaft').getByTestId('forms-remove-blocked').innerText(),
      ),
  );
  // an unused own form can be created and removed again
  await page.getByTestId('forms-new').click();
  await page.getByTestId('forms-name').fill('Probe Form');
  await page.getByTestId('forms-checktype').selectOption('A');
  await page.getByTestId('forms-reason').fill('Nur zum Ausprobieren der Entfernung');
  await page.getByTestId('forms-save').click();
  await page.getByTestId('forms-saved').waitFor({ timeout: 10000 });
  await formCard('probe-form').getByTestId('act-remove').click();
  await page.getByTestId('forms-reason').fill('Wird nicht gebraucht, nie benutzt');
  await page.getByTestId('forms-save').click();
  await page.getByTestId('forms-saved').waitFor({ timeout: 10000 });
  check('the unused form was removed', (await formCard('probe-form').count()) === 0);
  await page.reload();
  await openForms();
  check(
    'reload keeps the book (check type B, register yes) and drops the removed form',
    await (async () => {
      const t = await formCard('fantasia-gesellschaft').innerText();
      return (
        /Prüfart B/.test(t) &&
        /Registerabruf: ja/.test(t) &&
        (await formCard('probe-form').count()) === 0
      );
    })(),
  );
  // spelling of a built-in form
  await formCard('gmbh').getByTestId('act-alias').click();
  await page.getByTestId('forms-alias').fill('Gesellschaft m.b.H. Muster');
  await page.getByTestId('forms-reason').fill('Schreibweise aus dem alten Export');
  check(
    'alias panel: preview ready, save enabled',
    await page.getByTestId('forms-save').isEnabled(),
  );
  await page.getByTestId('forms-cancel').click();

  // ---- 5. open issues: a mandate vanishes from a complete import
  await importBoth(MANDATES_2, 'alle');
  await openIssues();
  check('header "Offen: 1"', (await text(page, 'issues-open-count')).includes('Offen: 1'));
  const card = page.getByTestId('issue-card');
  const ct = await card.innerText();
  check(
    'the card names the kind, the mandate, explains it and gives advice',
    /Verschwunden/.test(ct) &&
      /Mandat 20003/.test(ct) &&
      /Es bleibt gespeichert/.test(await text(page, 'issue-explain')) &&
      /nächsten vollständigen Import wieder vor/.test(await text(page, 'issue-advice')) &&
      /Seit \d\d\.\d\d\.\d{4} offen/.test(ct),
    ct.replace(/\n/g, ' | ').slice(0, 200),
  );
  await shot(page, 'issues-list-360');
  await noScroll('issues list');
  await card.getByTestId('issue-open-mandate').click();
  await page.getByText('Verschwindend Handels GmbH').first().waitFor({ timeout: 5000 });
  check(
    '"Mandat öffnen" shows the mandate detail',
    (await page.getByTestId('issue-back').count()) === 1,
  );
  await page.getByTestId('issue-back').click();
  await page.getByTestId('issue-dismiss').click();
  check(
    'the panel asks for a reason, focus on its heading',
    (await focusedId(page)) === 'issue-panel-title' &&
      (await page.getByTestId('issue-save').isDisabled()),
  );
  check(
    'the panel says that dismissing suppresses nothing',
    /kommt der Fall wieder/.test(await text(page, 'issue-panel')),
  );
  await page.getByTestId('issue-reason').fill('Mandat wurde beendet, Quelle wird bereinigt');
  await shot(page, 'issues-dismiss-panel-360');
  await page.getByTestId('issue-save').click();
  await page.getByTestId('issue-saved').waitFor({ timeout: 10000 });
  check(
    'saved: focus on the result heading, live region says it will come back',
    (await focusedId(page)) === 'issue-saved-title' &&
      /kommt beim nächsten Abgleich wieder/.test(await text(page, 'issues-live')),
  );
  check(
    'the list is empty now',
    (await page.getByTestId('issues-empty').count()) === 1 &&
      (await text(page, 'issues-open-count')).includes('Offen: 0'),
  );
  await page.reload();
  await openIssues();
  check('after a reload it stays away', (await page.getByTestId('issues-empty').count()) === 1);
  await importBoth(MANDATES_2, 'alle');
  await openIssues();
  check(
    'the next comparison still finds it: the issue is back',
    (await page.getByTestId('issue-card').count()) === 1 &&
      (await text(page, 'issues-open-count')).includes('Offen: 1'),
  );

  // ---- 6. targets
  await openTargets();
  const tc = await counts('targets-counts');
  check(
    'counts: Max and the mandate parties confirmed, Erika and Paul provisional (open relations)',
    tc.bestaetigt >= 3 && tc.vorlaeufig === 2 && tc['nicht-geprueft'] === 0 && tc.ignoriert === 0,
    JSON.stringify(tc),
  );
  const rows = await page.getByTestId('target-row').allInnerTexts();
  check(
    'rows show name, kind, birth date, status and mandate',
    rows.some(
      (r) =>
        /Max Beispiel/.test(r) &&
        /geboren 1970-03-04/.test(r) &&
        /bestätigt/.test(r) &&
        /20001/.test(r),
    ),
    rows[0]?.replace(/\n/g, ' | '),
  );
  await shot(page, 'targets-360');
  await noScroll('targets page');
  check(
    'export warning: unencrypted',
    /UNVERSCHLÜSSELT/.test(await text(page, 'targets-export-warn')),
  );
  const [dl] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('targets-export-button').click(),
  ]);
  check(
    'export file name',
    /^gwg-pruefziele-\d{4}-\d{2}-\d{2}\.gwg\.json$/.test(dl.suggestedFilename()),
    dl.suggestedFilename(),
  );
  const json = JSON.parse(readFileSync(await dl.path(), 'utf8'));
  check(
    'export content: format, notice, counts as on the page, names, birth dates and mandates, no internal keys',
    json.format === 'gwg-screening-targets' &&
      /UNVERSCHLÜSSELTE/.test(json.notice) &&
      json.counts.confirmed === tc.bestaetigt &&
      json.counts.provisional === tc.vorlaeufig &&
      json.targets.some(
        (t) =>
          t.name === 'Max Beispiel' && t.birth === '1970-03-04' && t.mandates.includes('20001'),
      ) &&
      !JSON.stringify(json).includes('p:'),
    JSON.stringify(json.counts),
  );
  check(
    'the page says the file was offered',
    /gwg-pruefziele-/.test(await text(page, 'targets-export-note')),
  );

  // ---- 7. rule hides Erika, then remove the rule
  await openClarify();
  await page
    .getByTestId('clarify-group')
    .and(page.locator('[data-kind="ehemann"]'))
    .getByTestId('group-rule')
    .click();
  await page.getByTestId('clarify-reason').fill('Ehepartner ohne eigene Rolle im Unternehmen');
  await page.getByTestId('clarify-save').click();
  await page.getByTestId('clarify-saved').waitFor({ timeout: 10000 });
  await openTargets();
  const tc2 = await counts('targets-counts');
  check(
    'Erika is now "nur ignoriert" (1), provisional 1',
    tc2.ignoriert === 1 && tc2.vorlaeufig === 1,
    JSON.stringify(tc2),
  );
  await page.getByTestId('targets-list').selectOption('ignoriert');
  check(
    'the ignored party carries the hint "alle Beziehungen als nicht relevant entschieden"',
    /wird nicht geprüft, weil alle Beziehungen als nicht relevant entschieden sind/i.test(
      await text(page, 'target-ignored-note'),
    ),
  );
  await page.getByTestId('target-ignored-toggle').click();
  check(
    'the decision behind it is shown (rule for "Ehemann")',
    /Regel für den Beziehungstext: „Ehemann“/.test(await text(page, 'target-ignored-detail')),
  );
  await shot(page, 'targets-ignored-360');
  await noScroll('targets, ignored list');
  await openClarify();
  const rule = page.getByTestId('clarify-rule');
  check(
    'the rules section lists the rule with its hit count',
    (await rule.count()) === 1 && /„ehemann“: 1 Treffer/.test(await rule.innerText()),
    await rule.innerText(),
  );
  await scrollTo(page, page.getByTestId('clarify-rules'));
  await shot(page, 'clarify-rules-360');
  const openBefore = Number((await text(page, 'clarify-open-count')).replace(/\D/g, ''));
  await rule.getByTestId('rule-remove').click();
  await page.getByTestId('clarify-panel').waitFor();
  await page.getByTestId('clarify-reason').fill('Regel war zu breit angelegt');
  const eff = await text(page, 'clarify-effect');
  check(
    'preview: 1 relation open again, 1 acknowledgement removed, Erika screened again',
    /1 Beziehung wird wieder offen/.test(eff) &&
      /1 Quittungen werden entfernt/.test(eff) &&
      /Erika Beispiel wird wieder geprüft/.test(eff),
    eff.replace(/\n/g, ' | '),
  );
  await scrollTo(page, page.getByTestId('clarify-panel'));
  await shot(page, 'clarify-rule-remove-panel-360');
  await page.getByTestId('clarify-save').click();
  await page.getByTestId('clarify-saved').waitFor({ timeout: 10000 });
  check(
    'the rule is gone, the relation is open again (open count +1)',
    (await page.getByTestId('clarify-rule').count()) === 0 &&
      Number((await text(page, 'clarify-open-count')).replace(/\D/g, '')) === openBefore + 1,
  );
  await openTargets();
  const tc3 = await counts('targets-counts');
  check('Prüfziele: nobody is "nur ignoriert" any more', tc3.ignoriert === 0, JSON.stringify(tc3));

  // ---- 8. round 32: an import WITHOUT a persons file still shows rejected rows, questions and the new client
  const importMandatesOnly = async (mandates) => {
    await gotoPage(page, 'Mandanten', 'Import');
    await page.getByRole('heading', { name: 'Mandanten einlesen' }).waitFor({ timeout: 10000 });
    await page.getByTestId('file-mandates').setInputFiles({
      name: 'mandanten.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(mandates, 'utf8'),
    });
    await page.getByTestId('import-result').waitFor({ timeout: 5000 });
    await page.getByTestId('scope-active').check();
    await page.getByTestId('preview-button').click();
    await page.getByTestId('merge-preview').waitFor({ timeout: 5000 });
    await page.getByTestId('relations-update').waitFor({ timeout: 5000 });
  };
  await importMandatesOnly(MANDATES_3);
  const nn = await text(page, 'new-no-relations');
  check(
    'preview without a persons file: the new mandate has NO relation data (number, name, consequence)',
    /1 neues Mandat hat noch KEINE Beziehungsdaten/.test(nn) &&
      /20005 · Neu Bau GmbH/.test(nn) &&
      /als Mandant geprüft/.test(nn) &&
      /Import mit Personen-Datei/.test(nn),
    nn.replace(/\n/g, ' | '),
  );
  check(
    'the preview counts the rejected number and lists it with the reason',
    (await text(page, 'm-rejectednew')) === '1' &&
      /20004 · abgelehnt: unbekannte Rechtsform/.test(
        await page.getByTestId('grp-rejectednew').textContent(),
      ),
  );
  check(
    'the relations stay (hint says questions and rejected rows are updated)',
    /bleiben unverändert/.test(await text(page, 'relations-keep')) &&
      /Rechtsformen-Fragen, wartende Mandate und abgelehnte Zeilen/.test(
        await text(page, 'relations-keep'),
      ),
  );
  await scrollTo(page, page.getByTestId('relations-update'));
  await shot(page, 'forms-import-without-persons-360');
  await noScroll('import preview without a persons file');
  await page.getByTestId('confirm').check();
  await page.getByTestId('apply-button').click();
  await page.getByTestId('import-done').waitFor({ timeout: 15000 });
  check(
    'saved: the result says questions and rejected rows were updated',
    (await page.getByTestId('done-relations-updated').count()) === 1,
  );
  await openForms();
  const q2 = page.getByTestId('forms-question');
  check(
    'Rechtsformen: the question is visible after a CSV-only import (no misleading "no relations" text)',
    (await q2.count()) === 1 &&
      /zwergen ag/.test(await q2.innerText()) &&
      (await page.getByTestId('forms-questions-none').count()) === 0 &&
      /1 Mandat wartet/.test(await text(page, 'forms-pending')),
    (await q2.innerText()).replace(/\n/g, ' | '),
  );
  await scrollTo(page, page.getByTestId('forms-questions'));
  await shot(page, 'forms-question-after-csv-only-360');
  await openIssues();
  const nr = page.locator('[data-testid="issue-card"][data-id="20004"]');
  check(
    'Offene Fälle: the rejected number is an open case "Nicht gelesen" with the reason',
    (await nr.count()) === 1 &&
      /Nicht gelesen/.test(await nr.innerText()) &&
      /abgelehnt: unbekannte Rechtsform/.test(await nr.innerText()),
    (await nr.innerText()).replace(/\n/g, ' | ').slice(0, 200),
  );
  await openTargets();
  await page.getByTestId('targets-search').fill('Neu Bau');
  const nb = page.locator('[data-testid="target-row"][data-name="Neu Bau GmbH"]');
  check(
    'Prüfziele: the NEW mandate is a confirmed target "ohne Beziehungsdaten", although no relation knows it',
    (await nb.count()) === 1 &&
      (await nb.getAttribute('data-status')) === 'bestaetigt' &&
      /Mandat ohne Beziehungsdaten/.test(await nb.innerText()),
    (await nb.innerText()).replace(/\n/g, ' | '),
  );
  await shot(page, 'targets-new-mandate-360');
  await page.getByTestId('targets-search').fill('Zwerg Handel');
  await page.getByTestId('targets-list').selectOption('vorlaeufig');
  check(
    'Prüfziele: the pending mandate (unknown legal form) is screened provisionally',
    (await page.locator('[data-testid="target-row"][data-name="Zwerg Handel"]').count()) === 1,
  );
  // answer the question, import again: the mandate comes in, the open case and the question are gone
  await openForms();
  await page.getByTestId('forms-question').getByTestId('act-question-new').click();
  await page.getByTestId('forms-name').fill('Zwergen AG');
  await page.getByTestId('forms-checktype').selectOption('C');
  await page.getByTestId('forms-register').uncheck();
  await page.getByTestId('forms-reason').fill('Interne Schreibweise der Kanzlei');
  await page.getByTestId('forms-save').click();
  await page.getByTestId('forms-saved').waitFor({ timeout: 10000 });
  await importMandatesOnly(MANDATES_3);
  await page.getByTestId('confirm').check();
  await page.getByTestId('apply-button').click();
  await page.getByTestId('import-done').waitFor({ timeout: 15000 });
  await openForms();
  check(
    'after answering and importing again: no question, no waiting mandate, the new form has 1 mandate',
    (await page.getByTestId('forms-question').count()) === 0 &&
      (await page.getByTestId('forms-pending').count()) === 0 &&
      /1 Mandat/.test(await formCard('zwergen-ag').getByTestId('forms-card-count').innerText()),
  );
  await openIssues();
  check(
    'the open case "nicht gelesen" cleared itself when the number was read as a valid mandate',
    (await page.locator('[data-testid="issue-card"][data-id="20004"]').count()) === 0,
  );

  // ---- 9. round 36: parties that hang only on an ENDED mandate are not screened, but listed; reactivation brings them back
  const applyMandatesOnly = async (mandates) => {
    await importMandatesOnly(mandates);
    await page.getByTestId('confirm').check();
    await page.getByTestId('apply-button').click();
    await page.getByTestId('import-done').waitFor({ timeout: 15000 });
  };
  const MANDATES_ENDED = MANDATES_3.replace(
    '20001;Muster Holding GmbH;GmbH;aktiv;',
    '20001;Muster Holding GmbH;GmbH;inaktiv;2025-12-31',
  );
  check('the test data really ends mandate 20001', MANDATES_ENDED !== MANDATES_3);
  await applyMandatesOnly(MANDATES_ENDED);
  await openTargets();
  const te = await counts('targets-counts');
  check(
    'Prüfziele: the parties of the ended mandate (Max, Erika, Paul, the mandate) are under "Nicht mehr geprüft"',
    te.ignoriert === 4,
    JSON.stringify(te),
  );
  await page.getByTestId('targets-list').selectOption('ignoriert');
  await page.getByTestId('targets-search').fill('Max Beispiel');
  const mx = page.locator('[data-testid="target-row"][data-name="Max Beispiel"]');
  check(
    'Max Beispiel: listed (not silent) with "Mandat beendet, nach Kanzlei-Regel nicht geprüft"',
    (await mx.count()) === 1 &&
      /Mandat beendet, nach Kanzlei-Regel nicht geprüft/.test(
        await mx.getByTestId('target-ended-skipped').innerText(),
      ),
    (await mx.innerText()).replace(/\n/g, ' | '),
  );
  await shot(page, 'targets-ended-skipped-360');
  await noScroll('targets page, ended parties');
  await page.getByTestId('targets-list').selectOption('bestaetigt');
  await page.getByTestId('targets-search').fill('Max Beispiel');
  check(
    'Max Beispiel is no confirmed target any more',
    (await page.locator('[data-testid="target-row"][data-name="Max Beispiel"]').count()) === 0,
  );
  // reactivation: the next import shows the mandate active again
  await applyMandatesOnly(MANDATES_3);
  await openTargets();
  const tr = await counts('targets-counts');
  check(
    'Prüfziele: nobody is "Nicht mehr geprüft" after the reactivation',
    tr.ignoriert === 0,
    JSON.stringify(tr),
  );
  await page.getByTestId('targets-search').fill('Max Beispiel');
  check(
    'Max Beispiel is a confirmed target again',
    (await page.locator('[data-testid="target-row"][data-name="Max Beispiel"]').count()) === 1,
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
  check('forms test ran to the end', false, String(e?.stack ?? e));
} finally {
  await browser?.close();
  preview?.kill();
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length === 0 ? 0 : 1);
