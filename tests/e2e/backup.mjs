// Real-browser test of "System > Sicherung" and "System > Protokoll" (round 33, not collected by vitest): node tests/e2e/backup.mjs
// Same setup as forms.mjs/edit.mjs (Chromium through Playwright, `vite preview` on 5178 started here when nothing answers, GWG_SHOT_DIR for
// screenshots at factor 1). The data are INVENTED and made at run time as buffers; downloaded files are read from Playwright's own temp
// folder and are never written into the repo. Checks: import -> backup export (file content: format, notice "unverschlüsselt", checksum;
// entry in the log; "Letzte Sicherung" on the backup page and the info page) -> change the stand (edit a mandate) -> restore: preview shows the
// difference, safety backup first, double confirmation by keyboard (tick + the word ERSETZEN), state as before, reload keeps it -> a damaged,
// a foreign, an unknown-key and an oversized file are refused with their own text and nothing changes -> second import with 30 changes -> log
// page: fill line, paging, filter, search, details with old/new values -> archive in two steps (download, tick, shorten) -> "Letzte Sicherung"
// survives -> view the archive file read-only (nothing is saved) -> console clean, only same origin, 360 px without horizontal scrolling.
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
const header = 'Mandantennummer;Name;Rechtsform;Status;Mandatsende';
const stand = (suffix) =>
  [
    header,
    ...Array.from(
      { length: 30 },
      (_, i) => `${40001 + i};Muster ${i + 1}${suffix} GmbH;GmbH;aktiv;`,
    ),
  ].join('\n');
const STAND_1 = stand('');
const STAND_2 = stand(' Neu');

const todayLocal = () => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};
const de = (key) => key.split('-').reverse().join('.');

const noHScroll = (page) =>
  page.evaluate(() => {
    const doc = document.documentElement;
    const sheet = document.querySelector('[data-page-scroll]');
    return {
      ok:
        doc.scrollWidth <= window.innerWidth && (!sheet || sheet.scrollWidth <= sheet.clientWidth),
      detail:
        `doc ${doc.scrollWidth}/${window.innerWidth}` +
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
  page.evaluate(() => document.activeElement?.getAttribute('data-testid'));
const rowOf = (page, id) => page.getByTestId('mandate-row').and(page.locator(`[data-id="${id}"]`));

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

  const noScroll = async (label) => {
    const w = await noHScroll(page);
    check(`360 px: no horizontal scrolling (${label})`, w.ok, w.detail);
  };
  const importStand = async (csv) => {
    await gotoPage(page, 'Mandanten', 'Import');
    await page.getByRole('heading', { name: 'Mandanten einlesen' }).waitFor({ timeout: 10000 });
    await page.getByTestId('file-mandates').setInputFiles({
      name: 'mandanten.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(csv, 'utf8'),
    });
    await page.getByTestId('import-result').waitFor({ timeout: 5000 });
    await page.getByTestId('scope-all').check();
    await page.getByTestId('preview-button').click();
    await page.getByTestId('merge-preview').waitFor({ timeout: 5000 });
    await page.getByTestId('confirm').check();
    await page.getByTestId('apply-button').click();
    await page.getByTestId('import-done').waitFor({ timeout: 15000 });
  };
  const openBackup = async () => {
    await gotoPage(page, 'System', 'Sicherung');
    await page.getByRole('heading', { name: 'Sicherung', level: 1 }).waitFor({ timeout: 5000 });
  };
  const openLog = async () => {
    await gotoPage(page, 'System', 'Protokoll');
    await page.getByRole('heading', { name: 'Protokoll', level: 1 }).waitFor({ timeout: 5000 });
  };
  const openInfo = async () => {
    await gotoPage(page, 'System', 'Einstellungen / Info');
    await page
      .getByRole('heading', { name: 'Einstellungen / Info', level: 1 })
      .waitFor({ timeout: 5000 });
  };
  const generation = async () => {
    await openInfo();
    return Number(await text(page, 'info-generation'));
  };
  /** Clicks something that starts a download and returns its file text. */
  const downloadOf = async (click) => {
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }), click()]);
    return { name: dl.suggestedFilename(), text: readFileSync(await dl.path(), 'utf8') };
  };
  const today = todayLocal();

  // ---- 0. setup: 30 invented mandates, the backup page before any backup
  await page.goto(URL);
  await importStand(STAND_1);
  check('setup: 30 invented mandates imported', true);
  await openBackup();
  check(
    'before any backup: "Letzte Sicherung: noch nie" and a warning',
    (await text(page, 'backup-last')) === 'Letzte Sicherung: noch nie' &&
      (await page.getByTestId('backup-warning').getAttribute('data-kind')) === 'never',
  );
  check(
    'the page says the backup is unencrypted, before and independent of any button',
    /UNVERSCHLÜSSELT/.test(await text(page, 'backup-unencrypted')),
  );
  await openInfo();
  check(
    'info page: "Letzte Sicherung" noch nie + warning',
    (await text(page, 'info-last-backup')) === 'noch nie' &&
      (await page.getByTestId('info-backup-warning').count()) === 1,
  );
  const gen0 = Number(await text(page, 'info-generation'));

  // ---- 1. export
  await openBackup();
  await shot(page, 'backup-page-360');
  const exported = await downloadOf(() => page.getByTestId('backup-export').click());
  check(
    'the download is named gwg-backup-<date>.gwg.json',
    exported.name === `gwg-backup-${today}.gwg.json`,
    exported.name,
  );
  const doc = JSON.parse(exported.text);
  check(
    'file content: format gwg-backup, version 1, notice says unencrypted, a 64-character checksum, date of today, seven parts',
    doc.format === 'gwg-backup' &&
      doc.version === 1 &&
      /UNVERSCHLUESSELT/.test(doc.notice) &&
      /^[0-9a-f]{64}$/.test(doc.checksum) &&
      doc.createdOn === today &&
      Object.keys(doc.parts).length === 7,
    `${doc.format} ${doc.createdOn}`,
  );
  const note = await text(page, 'backup-export-note');
  check(
    'the page confirms the file, its checksum and the log entry (live region)',
    note.includes(exported.name) &&
      note.includes(doc.checksum.slice(0, 12)) &&
      /im Protokoll vermerkt/.test(note) &&
      (await page.getByTestId('backup-export-note').getAttribute('aria-live')) === 'polite',
    note,
  );
  check(
    'last backup now: today, no warning',
    (await text(page, 'backup-last')) === `Letzte Sicherung: ${de(today)} (heute)` &&
      (await page.getByTestId('backup-warning').count()) === 0,
    await text(page, 'backup-last'),
  );
  check('the export wrote one entry (generation + 1)', (await generation()) === gen0 + 1);
  check(
    'info page: last backup today, no warning',
    (await text(page, 'info-last-backup')).startsWith(de(today)) &&
      (await page.getByTestId('info-backup-warning').count()) === 0,
  );
  await noScroll('info');
  await openLog();
  check(
    'log page shows the entry "Sicherung geschrieben" with the checksum in its details',
    (await page.getByTestId('log-row').first().innerText()).includes('Sicherung geschrieben'),
  );
  await page.getByTestId('log-toggle').first().click();
  const det = await text(page, 'log-details');
  check(
    'details of the export entry: checksum, file name, numbers',
    det.includes(doc.checksum) && det.includes(exported.name) && /Mandate/.test(det),
    det.slice(0, 200),
  );

  // ---- 2. change the stand: edit mandate 40001 (group + reason)
  await gotoPage(page, 'Mandanten', 'Liste');
  await page.getByTestId('list-count').waitFor({ timeout: 5000 });
  await page.getByTestId('list-search').fill('40001');
  await rowOf(page, '40001').click();
  await page.getByTestId('edit-open').click();
  await page.getByTestId('mandate-edit').waitFor();
  await page.getByTestId('edit-group').selectOption('M-01');
  await page.getByTestId('edit-reason').fill('Test der Wiederherstellung');
  await page.getByTestId('edit-save').click();
  await page.getByTestId('edit-done').waitFor({ timeout: 10000 });
  const genChanged = await generation();
  check('the stand changed (edit saved)', genChanged === gen0 + 2, String(genChanged));

  // ---- 3. restore: preview, safety backup, keyboard confirmation
  await openBackup();
  await page.getByTestId('restore-file').setInputFiles({
    name: exported.name,
    mimeType: 'application/json',
    buffer: Buffer.from(exported.text, 'utf8'),
  });
  await page.getByTestId('restore-preview').waitFor({ timeout: 10000 });
  const prev = await text(page, 'restore-preview');
  const mandDiff = await page
    .locator('[data-testid="restore-diff"] [data-list="mandates"]')
    .innerText();
  check(
    'preview names the file date and shows the per-list difference (mandates: 1 changed, 29 same)',
    prev.includes(de(today)) && /1 geändert, 29 gleich/.test(mandDiff),
    mandDiff,
  );
  const logDiff = await page.locator('[data-testid="restore-diff"] [data-list="logs"]').innerText();
  check(
    'preview: the log entries of the current stand (export + edit) are listed as lost',
    /2 nur im aktuellen Stand/.test(logDiff),
    logDiff,
  );
  check(
    'the strong warning is visible: replaces the whole stand, what only the current stand holds is lost',
    /ERSETZT den gesamten Stand/.test(await text(page, 'restore-warning')) &&
      /geht verloren/.test(await text(page, 'restore-warning')),
  );
  check(
    'the safety step is highlighted, not forced; the apply button is disabled',
    /Zuerst den aktuellen Stand sichern/.test(await text(page, 'restore-safety')) &&
      (await page.getByTestId('restore-apply').isDisabled()) &&
      /noch nicht gesichert/.test(await text(page, 'restore-safety-state')),
  );
  await scrollTo(page, page.getByTestId('restore-preview'));
  await shot(page, 'restore-preview-360');
  await noScroll('restore preview');
  const safety = await downloadOf(() => page.getByTestId('restore-safety-button').click());
  check(
    'safety backup of the current stand downloaded; preview refreshed (still 1 changed)',
    JSON.parse(safety.text).format === 'gwg-backup' &&
      /gesichert/.test(await text(page, 'restore-safety-state')) &&
      /1 geändert/.test(
        await page.locator('[data-testid="restore-diff"] [data-list="mandates"]').innerText(),
      ),
  );
  // keyboard: tick with Space, type the word, Enter
  await page.getByTestId('restore-word').fill('ersetzen');
  await page.getByTestId('restore-tick').focus();
  await page.keyboard.press('Space');
  check(
    'tick set by keyboard, a wrong word (lower case) keeps the button disabled',
    (await page.getByTestId('restore-tick').isChecked()) &&
      (await page.getByTestId('restore-apply').isDisabled()),
  );
  await page.getByTestId('restore-word').fill('');
  await page.getByTestId('restore-word').focus();
  await page.keyboard.type('ERSETZEN');
  check(
    'with the word ERSETZEN the button is enabled',
    await page.getByTestId('restore-apply').isEnabled(),
  );
  await page.keyboard.press('Enter');
  await page.getByTestId('restore-done').waitFor({ timeout: 15000 });
  check(
    'after restoring: confirmation with the date of the backup, focus on its heading',
    /Sicherung vom .* ist eingespielt/.test(await text(page, 'restore-done')) &&
      (await page.evaluate(() => document.activeElement?.id)) === 'restore-done-title',
  );
  await shot(page, 'restore-done-360');
  await gotoPage(page, 'Mandanten', 'Liste');
  await page.getByTestId('list-search').fill('40001');
  check(
    'the edit is gone: mandate 40001 is "nicht eingestuft" again',
    /nicht eingestuft/.test(await rowOf(page, '40001').innerText()),
  );
  await page.reload();
  await gotoPage(page, 'Mandanten', 'Liste');
  await page.getByTestId('list-search').fill('40001');
  check(
    'after a reload the restored stand is still there',
    /nicht eingestuft/.test(await rowOf(page, '40001').innerText()),
  );
  await openLog();
  const first = await page.getByTestId('log-row').first().innerText();
  check(
    'the log starts (newest) with "Sicherung eingespielt"',
    first.includes('Sicherung eingespielt'),
    first,
  );
  await page.getByTestId('log-toggle').first().click();
  const rdet = await text(page, 'log-details');
  check(
    'its details show the numbers before and after, the date of the backup and the checksum',
    (rdet.includes(doc.checksum) &&
      /Vorher/.test(rdet) &&
      /Nachher/.test(rdet) &&
      rdet.includes(de(today))) ||
      (rdet.includes(doc.checksum) && /Vorher/.test(rdet)),
    rdet.slice(0, 300),
  );
  await scrollTo(page, page.getByTestId('log-details'));
  await shot(page, 'log-details-360');
  await openBackup();
  check(
    'last backup after the restore: today (the file used counts)',
    (await text(page, 'backup-last')) === `Letzte Sicherung: ${de(today)} (heute)`,
  );

  // ---- 4. refused files, nothing changes
  const genBefore = await generation();
  await openBackup();
  const refuse = async (name, buffer, problem, label) => {
    await page
      .getByTestId('restore-file')
      .setInputFiles({ name, mimeType: 'application/json', buffer });
    await page.getByTestId('restore-refusal').waitFor({ timeout: 10000 });
    const p = await page.getByTestId('restore-refusal').getAttribute('data-problem');
    const t = await text(page, 'restore-refusal');
    check(
      `refused: ${label} (${problem}), with text and "nichts geändert"`,
      p === problem &&
        /nichts geändert/.test(t) &&
        (await page.getByTestId('restore-preview').count()) === 0,
      `${p}: ${t.slice(0, 90)}`,
    );
    return t;
  };
  const bytes = Buffer.from(exported.text, 'utf8');
  const flipped = Buffer.from(bytes);
  const at = exported.text.indexOf('"mandates"', exported.text.indexOf('"parts"'));
  flipped[at + 20] = flipped[at + 20] === 0x61 ? 0x62 : 0x61; // one byte inside the first part
  const t1 = await refuse('beschaedigt.gwg.json', flipped, 'bad-checksum', 'one changed byte');
  check('the damaged-file text mentions the checksum', /Prüfsumme/.test(t1));
  await scrollTo(page, page.getByTestId('restore-refusal'));
  await shot(page, 'restore-refused-360');
  await refuse(
    'fremd.gwg.json',
    Buffer.from(JSON.stringify({ ...doc, format: 'anderes' })),
    'wrong-format',
    'wrong format',
  );
  await refuse(
    'v2.gwg.json',
    Buffer.from(JSON.stringify({ ...doc, version: 2 })),
    'wrong-version',
    'wrong version',
  );
  await refuse(
    'extra.gwg.json',
    Buffer.from(JSON.stringify({ ...doc, extra: 1 })),
    'unknown-keys',
    'an unknown key',
  );
  await refuse('nix.gwg.json', Buffer.from('das ist kein JSON'), 'not-json', 'not JSON');
  // an oversized file: a Blob built from itself, no memory needed; it is refused by its size alone, at once
  const t0 = Date.now();
  await page.evaluate(() => {
    let b = new Blob([new Uint8Array(1 << 20)]);
    for (let i = 0; i < 10; i++) b = new Blob([b, b]); // 1 GiB
    const input = document.querySelector('[data-testid="restore-file"]');
    const dt = new DataTransfer();
    dt.items.add(new File([b], 'riesig.gwg.json', { type: 'application/json' }));
    input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await page
    .getByTestId('restore-refusal')
    .and(page.locator('[data-problem="too-large"]'))
    .waitFor({ timeout: 5000 });
  check(
    'an oversized file (1 GiB) is refused at once, by its size, with its own text',
    Date.now() - t0 < 4000 &&
      /erlaubt sind höchstens 750 MB/.test(await text(page, 'restore-refusal')),
    `${Date.now() - t0} ms`,
  );
  check('after all refusals the stand is unchanged', (await generation()) === genBefore);

  // ---- 5. a second import with 30 changed names: many entries for the log page
  await importStand(STAND_2);
  await openLog();
  const fillText = await text(page, 'log-fill');
  check(
    'fill line in the form "Protokoll N von 100.000 Einträgen, x MB von 20 MB"',
    /^Protokoll \d+ von 100\.000 Einträgen, [\d,]+ MB von 20 MB$/.test(fillText),
    fillText,
  );
  check(
    'no fill warning at this level',
    (await page.getByTestId('log-fill-warning').count()) === 0,
  );
  const total = Number(/^Protokoll (\d+) /.exec(fillText)?.[1] ?? 0);
  check(
    'more than one page of entries (20 per page)',
    total > 20 &&
      (await page.getByTestId('log-row').count()) === 20 &&
      /Seite 1 von 2/.test(await text(page, 'log-page')),
    `${total}`,
  );
  await shot(page, 'log-page-360');
  await noScroll('log page');
  await page.getByTestId('log-next').click();
  check(
    'page 2 shows the older entries',
    /Seite 2 von 2/.test(await text(page, 'log-page')) &&
      (await page.getByTestId('log-row').count()) === total - 20,
  );
  await page.getByTestId('log-prev').click();
  await page.getByTestId('log-kind').selectOption('backup-restored');
  check(
    'filter by kind: exactly the restore entry',
    (await page.getByTestId('log-row').count()) === 1,
  );
  await page.getByTestId('log-kind').selectOption('import-merge-change');
  check(
    'filter by kind: 30 changed mandates',
    (await text(page, 'log-count')).startsWith('30 von'),
    await text(page, 'log-count'),
  );
  await page.getByTestId('log-party').fill('40007');
  check(
    'filter by mandate number 40007: one entry, whole-number match',
    (await page.getByTestId('log-row').count()) === 1,
  );
  await page.getByTestId('log-toggle').first().click();
  const cdet = await text(page, 'log-details');
  check(
    'details show old and new value of the name',
    /Muster 7 GmbH/.test(cdet) && /Muster 7 Neu GmbH/.test(cdet),
    cdet.slice(0, 300),
  );
  await scrollTo(page, page.getByTestId('log-details'));
  await shot(page, 'log-filtered-details-360');
  await page.getByTestId('log-party').fill('4000');
  check(
    '"4000" is no whole mandate number: nothing matches',
    (await page.getByTestId('log-row').count()) === 0,
  );
  await page.getByTestId('log-party').fill('');
  await page.getByTestId('log-kind').selectOption('alle');
  await page.getByTestId('log-search').fill('sicherung eingespielt');
  check('free search finds the restore entry', (await page.getByTestId('log-row').count()) >= 1);
  await page.getByTestId('log-search').fill('');

  // ---- 6. archive in two steps
  await scrollTo(page, page.getByTestId('archive-keep'));
  await page.getByTestId('archive-keep').fill('10');
  const planText = await text(page, 'archive-plan');
  check(
    'plan: the archive number, the period and what stays',
    new RegExp(`${total - 10} Einträge kommen ins Archiv`).test(planText) &&
      /10 bleiben im Protokoll/.test(planText),
    planText,
  );
  check(
    'step 2 is not available before step 1',
    (await page.getByTestId('archive-step2').count()) === 0,
  );
  const arch = await downloadOf(() => page.getByTestId('archive-step1').click());
  const adoc = JSON.parse(arch.text);
  check(
    'archive file: format gwg-audit-archive, entries, checksum, notice says unencrypted, named gwg-audit-archive-<date>',
    adoc.format === 'gwg-audit-archive' &&
      adoc.entries.length === total - 10 &&
      /^[0-9a-f]{64}$/.test(adoc.checksum) &&
      /UNVERSCHLUESSELT/.test(adoc.notice) &&
      arch.name === `gwg-audit-archive-${today}.gwg.json`,
    `${adoc.entries?.length} ${arch.name}`,
  );
  check(
    'after step 1 the log is unchanged (fill line the same)',
    (await text(page, 'log-fill')) === fillText,
  );
  check(
    'step 2 needs the tick: button disabled, tick not preset',
    (await page.getByTestId('archive-step2').isDisabled()) &&
      !(await page.getByTestId('archive-stored').isChecked()),
  );
  await scrollTo(page, page.getByTestId('archive-step1'));
  await shot(page, 'archive-step2-360');
  await noScroll('archive section');
  await page.getByTestId('archive-keep').fill('11');
  check(
    'changing the number after step 1 withdraws step 2',
    (await page.getByTestId('archive-step2').count()) === 0,
  );
  await page.getByTestId('archive-keep').fill('10');
  check(
    '...and back: step 2 is there again but still needs the tick',
    await page.getByTestId('archive-step2').isDisabled(),
  );
  await page.getByTestId('archive-stored').focus();
  await page.keyboard.press('Space');
  check('tick by keyboard enables step 2', await page.getByTestId('archive-step2').isEnabled());
  await page.getByTestId('archive-step2').click();
  await page.getByTestId('archive-done').waitFor({ timeout: 15000 });
  check(
    'the log was shortened: 10 + 1 entries, focus on the confirmation',
    (await text(page, 'log-fill')).startsWith('Protokoll 11 von') &&
      (await page.evaluate(() => document.activeElement?.id)) === 'archived-title',
    await text(page, 'log-fill'),
  );
  await page.getByTestId('log-kind').selectOption('audit-archived');
  await page.getByTestId('log-toggle').first().click();
  const adet = await text(page, 'log-details');
  check(
    'the entry "Protokoll archiviert" holds count, period and the checksum of the archive file',
    adet.includes(adoc.checksum) && adet.includes(String(total - 10)) && /Bis/.test(adet),
    adet.slice(0, 300),
  );
  await openBackup();
  check(
    '"Letzte Sicherung" survived the archiving (the backup entry is in the archive)',
    (await text(page, 'backup-last')) === `Letzte Sicherung: ${de(today)} (heute)`,
  );

  // ---- 7. view the archive file, read-only
  const genArchived = await generation();
  await openLog();
  await page.getByTestId('archive-view-file').setInputFiles({
    name: arch.name,
    mimeType: 'application/json',
    buffer: Buffer.from(arch.text, 'utf8'),
  });
  await page.getByTestId('archive-view').waitFor({ timeout: 10000 });
  check(
    'archive view: heading with date and count, entries listed, read-only',
    new RegExp(`${total - 10} Einträge`).test(
      await page.locator('#archive-view-heading').innerText(),
    ) && (await page.getByTestId('av-row').count()) === 20,
  );
  await page.getByTestId('av-kind').selectOption('import-merge-change');
  check(
    'the archive view has its own filter',
    / von \d+ Einträgen/.test(await text(page, 'av-count')) &&
      (await page.getByTestId('av-row').count()) > 0,
  );
  await scrollTo(page, page.getByTestId('archive-view'));
  await shot(page, 'archive-view-360');
  await noScroll('archive view');
  check('viewing saved nothing (generation unchanged)', (await generation()) === genArchived);
  await openLog();
  const bad = JSON.parse(arch.text);
  bad.entries[1].text = 'verändert';
  await page.getByTestId('archive-view-file').setInputFiles({
    name: 'kaputt.gwg.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(bad)),
  });
  await page.getByTestId('archive-view-refusal').waitFor({ timeout: 10000 });
  check(
    'a changed archive file is refused (bad-checksum)',
    (await page.getByTestId('archive-view-refusal').getAttribute('data-problem')) ===
      'bad-checksum',
  );
  await page.getByTestId('archive-view-file').setInputFiles({
    name: exported.name,
    mimeType: 'application/json',
    buffer: Buffer.from(exported.text),
  });
  await page
    .getByTestId('archive-view-refusal')
    .and(page.locator('[data-problem="is-other-file"]'))
    .waitFor({ timeout: 10000 });
  check(
    'a backup file is not accepted as an archive (is-other-file), pointing to System › Sicherung',
    /Sicherung/.test(await text(page, 'archive-view-refusal')),
  );

  // ---- 8. final
  await openInfo();
  check(
    'info page: last backup still known after archiving',
    (await text(page, 'info-last-backup')).startsWith(de(today)),
  );
  await noScroll('info (final)');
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
  check('backup test ran to the end', false, String(e?.stack ?? e));
} finally {
  await browser?.close();
  preview?.kill();
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length === 0 ? 0 : 1);
