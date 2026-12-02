// Real-browser test of the task list and the yearly audit (round 28, not collected by vitest): node tests/e2e/tasks.mjs
// Same setup as edit.mjs (Chromium through Playwright, `vite preview` on 5178 started here when nothing answers, GWG_SHOT_DIR for
// screenshots). The CSV is INVENTED and made at run time as a buffer (never written to the repo); the downloaded audit file is only
// read from Playwright's temp folder, never put into the repo.
// Checks: import -> "Pflege > Aufgaben" -> quick action "Erste Anforderung heute" from a task -> edit a mandate -> the BROWSER CLOCK is
// moved forward (steps of at most 20 days): Erinnern -> Mahnen -> Eskalieren, review due/overdue, retention reached -> "Prüfung erledigt"
// makes the task disappear -> "Pflege > Jahresaudit": lists, reasons, closing, download of the reference-date file, earlier audit after
// reload -> console without problems, only same-origin requests, 360 px without horizontal scrolling.
// Round 29 adds: the retention note (task disappears, comes back after a changed end date), drafts of audit reasons survive a change of
// page (and warn before a reload), focus after "Mandat öffnen"/"Zurück", a reference date in the past (tick box, "gerechnet am"),
// a step back to "leer" drops the review task.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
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
    acceptDownloads: true,
  });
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
  const taskRow = (id, kind) =>
    page.getByTestId('task-row').and(page.locator(`[data-id="${id}"][data-kind="${kind}"]`));
  const importCsv = async (csv) => {
    await gotoPage(page, 'Mandanten', 'Import');
    await page.getByRole('heading', { name: 'Mandanten einlesen' }).waitFor({ timeout: 10000 });
    await page.getByTestId('file-mandates').setInputFiles({
      name: 'mandanten.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(csv, 'utf8'),
    });
    await page.getByTestId('import-result').waitFor({ timeout: 5000 });
    await page.getByTestId('preview-button').click();
    await page.getByTestId('merge-preview').waitFor({ timeout: 5000 });
    await page.getByTestId('confirm').check();
    await page.getByTestId('apply-button').click();
    await page.getByTestId('import-done').waitFor({ timeout: 15000 });
  };
  const activeInfo = () =>
    page.evaluate(() => ({
      testid: document.activeElement?.getAttribute('data-testid') ?? null,
      row: document.activeElement?.closest('li')?.getAttribute('data-id') ?? null,
      tag: document.activeElement?.tagName ?? null,
    }));
  const openTasks = async () => {
    await gotoPage(page, 'Pflege', 'Aufgaben');
    await page.getByRole('heading', { name: 'Aufgaben', level: 1 }).waitFor({ timeout: 5000 });
    await page.getByTestId('task-counts').waitFor({ timeout: 5000 });
  };
  const counts = async () =>
    Object.fromEntries(
      await page
        .getByTestId('task-counts')
        .locator('li')
        .evaluateAll((l) =>
          l.map((x) => [x.getAttribute('data-kind'), Number(x.textContent.split(': ').pop())]),
        ),
    );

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

  // ---- 1. the task list on day 0
  await openTasks();
  const intro = await page.locator('article.page').innerText();
  check(
    'the page says gwg sends nothing and marks the numbers as a starting proposal',
    /gwg versendet nichts/.test(intro) &&
      /Startvorschlag der Kanzlei, keine gesetzliche Vorgabe/.test(intro) &&
      /14\/28\/42/.test(intro) &&
      /36\/24\/12/.test(intro),
  );
  let c = await counts();
  check(
    'day 0: three missing identifications, three not classified and (round 34) "Sanktionsabgleich fällig" because no list is loaded, nothing else',
    c['id-missing'] === 3 &&
      c.unclassified === 3 &&
      c.sanctions === 1 &&
      Object.entries(c).every(
        ([k, n]) => k === 'id-missing' || k === 'unclassified' || k === 'sanctions' || n === 0,
      ),
    JSON.stringify(c),
  );
  check('task count says 7 Aufgaben', (await text(page, 'task-count')) === '7 Aufgaben');
  await shot(page, 'tasks-day0-360');
  const w0 = await noHScroll(page);
  check('360 px: no horizontal scrolling on the task list', w0.ok, w0.detail);

  // ---- 2. a task leads into the panel with the fitting quick action
  await taskRow('40001', 'id-missing').click();
  await page.getByTestId('task-panel').waitFor();
  check(
    'the task panel takes the focus and offers only the fitting quick actions',
    (await focusedId(page)) === 'task-title' &&
      (await page.getByTestId('quick-actions').locator('button[data-testid^="quick-"]').count()) >=
        2 &&
      (await page.getByTestId('quick-reviewed').count()) === 0,
  );
  await page.getByTestId('quick-firstRequest').click();
  await page.getByTestId('quick-firstRequest-panel').waitFor();
  await scrollTo(page, page.getByTestId('task-panel'));
  await shot(page, 'task-panel-360');
  await page.getByTestId('quick-confirm').click();
  await page.getByTestId('edit-done').waitFor({ timeout: 10000 });
  await page.getByTestId('edit-continue').click();
  await page.getByTestId('task-counts').waitFor();
  c = await counts();
  check(
    'after "Erste Anforderung heute" 40001 is no longer missing (2 left), the log has it',
    c['id-missing'] === 2 && (await taskRow('40001', 'id-missing').count()) === 0,
    JSON.stringify(c),
  );

  // ---- 3. edit 40002: group, identified, last check -> review date 15.01.2027
  await gotoPage(page, 'Mandanten', 'Liste');
  await page.getByTestId('list-count').waitFor({ timeout: 5000 });
  await rowOf(page, '40002').click();
  await page.getByTestId('edit-open').click();
  await page.getByTestId('mandate-edit').waitFor();
  await page.getByTestId('edit-group').selectOption('M-01');
  await page.getByTestId('edit-status').selectOption('vollstaendig');
  await page.getByTestId('edit-last-check').fill('2025-01-15');
  await page.getByTestId('edit-reason').fill('Ausweis am Schalter geprüft');
  await page.getByTestId('edit-save').click();
  await page.getByTestId('edit-done').waitFor({ timeout: 10000 });
  await openTasks();
  c = await counts();
  check(
    '40002 is classified and identified: its tasks are gone (id-missing 1, unclassified 2)',
    c['id-missing'] === 1 && c.unclassified === 2 && c.review === 0,
    JSON.stringify(c),
  );

  // ---- 4. the clock moves: Erinnern -> (review due) -> Mahnen -> Eskalieren, retention
  await jump('2026-12-14T10:00:00');
  await openTasks();
  const remind = await taskRow('40001', 'remind').innerText();
  check(
    'clock 14.12.2026 (15 days after the first request): "Erinnern", "Stufe Erinnerung seit 1 Tag"',
    /Erinnern/.test(remind) && /Stufe Erinnerung seit 1 Tag/.test(remind),
    remind.replace(/\n/g, ' | '),
  );
  check(
    'clock 14.12.2026: the ended mandate (retention date 01.01.2027, 18 days away) has a retention task',
    (await taskRow('40004', 'retention').count()) === 1,
  );
  const ret = await taskRow('40004', 'retention').innerText();
  check(
    'retention near: "Löschfrist naht" with the date',
    /Löschfrist naht: ab 01\.01\.2027, in 18 Tagen/.test(ret),
    ret.replace(/\n/g, ' | '),
  );
  await jump('2026-12-20T10:00:00');
  await openTasks();
  const rev = await taskRow('40002', 'review').innerText();
  check(
    'clock 20.12.2026: 40002 review "FÄLLIG in 26 Tagen"',
    /FÄLLIG in 26 Tagen/.test(rev),
    rev.replace(/\n/g, ' | '),
  );
  await jump('2027-01-01T10:00:00');
  await openTasks();
  const warn = await taskRow('40001', 'warn').innerText();
  check(
    'clock 01.01.2027 (33 days): "Mahnen", "Stufe Mahnung seit 5 Tagen"',
    /Mahnen/.test(warn) && /Stufe Mahnung seit 5 Tagen/.test(warn),
    warn.replace(/\n/g, ' | '),
  );
  check(
    'the Mahnen task says nothing is sent (panel text)',
    await (async () => {
      await taskRow('40001', 'warn').click();
      await page.getByTestId('task-panel').waitFor();
      const t = await text(page, 'task-panel');
      await page.getByTestId('task-back').click();
      await page.getByTestId('task-counts').waitFor();
      return /gwg versendet nichts/.test(t) && !/versendet\s+(wurde|worden)/.test(t);
    })(),
  );
  const ret2 = await taskRow('40004', 'retention').innerText();
  check(
    'retention reached today: "Löschfrist heute erreicht"',
    /Löschfrist heute erreicht/.test(ret2),
    ret2.replace(/\n/g, ' | '),
  );
  await taskRow('40004', 'retention').click();
  await page.getByTestId('task-panel').waitFor();
  check(
    'retention panel: "Prüfen und löschen" is a human step, gwg never deletes, no quick action',
    /löscht nie selbst/.test(await text(page, 'task-retention-note')) &&
      (await page.getByTestId('quick-actions').count()) === 0,
  );
  await page.getByTestId('task-back').click();
  await jump('2027-01-12T10:00:00');
  await openTasks();
  const esc = await taskRow('40001', 'escalate').innerText();
  check(
    'clock 12.01.2027 (44 days): "Eskalieren", "Stufe Eskalation seit 2 Tagen", last step',
    /Eskalieren/.test(esc) && /Stufe Eskalation seit 2 Tagen/.test(esc) && /letzte Stufe/.test(esc),
    esc.replace(/\n/g, ' | '),
  );
  await jump('2027-01-16T10:00:00');
  await openTasks();
  const over = await taskRow('40002', 'review').innerText();
  check(
    'clock 16.01.2027: 40002 review "ÜBERFÄLLIG seit 1 Tag"',
    /ÜBERFÄLLIG seit 1 Tag/.test(over),
    over.replace(/\n/g, ' | '),
  );
  const urg = await page
    .getByTestId('task-row')
    .evaluateAll((r) => r.map((x) => x.getAttribute('data-urgency')));
  const rank = { ueberfaellig: 0, faellig: 1, offen: 2 };
  check(
    'sorted by urgency: overdue first, then due, then open',
    urg.every((u, i) => i === 0 || rank[urg[i - 1]] <= rank[u]) && urg[0] === 'ueberfaellig',
    urg.join(','),
  );
  await scrollTo(page, page.getByTestId('task-count'));
  await shot(page, 'tasks-late-360');
  const w1 = await noHScroll(page);
  check('360 px: no horizontal scrolling with several tasks', w1.ok, w1.detail);
  // filter and search
  await page.getByTestId('task-filter').selectOption('review');
  check(
    'filter "Periodische Prüfung": one task',
    (await text(page, 'task-count')) === '1 von 8 Aufgaben' ||
      /^1 /.test(await text(page, 'task-count')),
    await text(page, 'task-count'),
  );
  await page.getByTestId('task-filter').selectOption('alle');
  await page.getByTestId('task-search').fill('anna');
  check(
    'search "anna" finds only the mandate 40003',
    (await page
      .getByTestId('task-row')
      .evaluateAll((r) => r.every((x) => x.getAttribute('data-id') === '40003'))) &&
      (await page.getByTestId('task-row').count()) > 0,
  );
  await page.getByTestId('task-search').fill('');

  // ---- 5. quick action "Prüfung erledigt" from the review task
  await taskRow('40002', 'review').click();
  await page.getByTestId('quick-reviewed').click();
  await page.getByTestId('quick-reviewed-panel').waitFor();
  await page.getByTestId('quick-confirm').click();
  await page.getByTestId('edit-done').waitFor({ timeout: 10000 });
  await page.getByTestId('edit-continue').click();
  await page.getByTestId('task-counts').waitFor();
  check(
    '"Prüfung erledigt": the review task of 40002 is gone',
    (await taskRow('40002', 'review').count()) === 0 && (await counts()).review === 0,
  );

  // ---- 5b. retention: the note "Löschung/Prüfung erledigt vermerken" (gwg deletes nothing)
  check(
    'task page names the retention rule as a firm rule, not as law',
    /Löschfrist: 5 Jahre nach Ende des Beendigungsjahres \(Regel der Kanzlei, rechtlich geprüft; weitere Aufbewahrungspflichten bleiben Sache der Kanzlei\)/.test(
      await text(page, 'task-retention-rule'),
    ),
    await text(page, 'task-retention-rule'),
  );
  check(
    'the retention card marks its date as a firm rule',
    /Löschfrist erreicht seit 15 Tagen \(01\.01\.2027; Regel der Kanzlei\)/.test(
      await taskRow('40004', 'retention').innerText(),
    ),
    (await taskRow('40004', 'retention').innerText()).replace(/\n/g, ' | '),
  );
  await taskRow('40004', 'retention').click();
  await page.getByTestId('task-panel').waitFor();
  const retPanel = await text(page, 'task-panel');
  check(
    'retention panel: no misleading "Bearbeiten" hint, the note action says gwg deletes nothing',
    !/Bearbeiten/.test(retPanel) &&
      (await text(page, 'retention-action-warn')) ===
        'gwg löscht nichts; dieser Vermerk hält fest, dass Sie die Daten außerhalb des Tools geprüft und gelöscht haben.',
    retPanel.replace(/\n/g, ' | '),
  );
  await scrollTo(page, page.getByTestId('retention-action'));
  await shot(page, 'retention-action-360');
  await page.getByTestId('retention-reason').fill('ab');
  check(
    'the note needs a reason (2 characters: disabled)',
    await page.getByTestId('retention-confirm').isDisabled(),
  );
  await page.getByTestId('retention-reason').fill('Daten in DATEV und Ablage gelöscht');
  await page.getByTestId('retention-confirm').click();
  await page.getByTestId('retention-done').waitFor({ timeout: 10000 });
  check(
    'saved: focus on the heading, live region says it, the mandate stays in gwg',
    (await focusedId(page)) === 'retention-done-title' &&
      /Das Mandat bleibt in gwg bestehen|das Mandat bleibt in gwg bestehen/.test(
        await text(page, 'edit-live'),
      ),
    await text(page, 'edit-live'),
  );
  await page.getByRole('button', { name: 'Zurück zur Aufgabenliste' }).click();
  await page.getByTestId('task-counts').waitFor();
  check(
    'with the note the retention task is gone',
    (await taskRow('40004', 'retention').count()) === 0 && (await counts()).retention === 0,
    JSON.stringify(await counts()),
  );
  // an import that changes the end date WITHIN the same year keeps the same retention date: still hidden
  const csvEnd = (end) =>
    CSV.replace(
      '40004;Alte Firma GmbH;GmbH;inaktiv;2021-03-31',
      `40004;Alte Firma GmbH;GmbH;inaktiv;${end}`,
    );
  await importCsv(csvEnd('2021-09-30'));
  await openTasks();
  check(
    'end date moved inside the same year (same retention date): the task stays hidden',
    (await taskRow('40004', 'retention').count()) === 0,
  );
  // an import that moves the end date to another year changes the retention date: the task comes back
  await importCsv(csvEnd('2020-12-31'));
  await openTasks();
  const back = await taskRow('40004', 'retention')
    .innerText()
    .catch(() => '');
  check(
    'end date moved to another year (retention date 01.01.2026): the task is back',
    /Löschfrist erreicht seit \d+ Tagen \(01\.01\.2026; Regel der Kanzlei\)/.test(back),
    back.replace(/\n/g, ' | '),
  );

  // ---- 6. yearly audit
  await gotoPage(page, 'Pflege', 'Jahresaudit');
  await page.getByRole('heading', { name: 'Jahresaudit', level: 1 }).waitFor({ timeout: 5000 });
  const ap = await text(page, 'audit-period');
  check(
    'the period is a proposal, not enforced (16.01. is outside 1.-30. November)',
    /Startvorschlag/.test(ap) &&
      /außerhalb/.test(ap) &&
      /erzwingt es nicht|erzwingt ihn nicht|erzwingt/.test(ap),
    ap,
  );
  check(
    'stichtag defaults to today and cannot be after today',
    (await page.getByTestId('audit-stichtag').inputValue()) === '2027-01-16' &&
      (await page.getByTestId('audit-stichtag').getAttribute('max')) === '2027-01-16',
  );
  const lc = async (k) =>
    Number(await page.getByTestId(`audit-list-${k}`).getAttribute('data-count'));
  check(
    'lists: 2 without group (40001, 40003), 1 empty identification (40003), 1 open identification (40001), no overdue (reviewed), no invalid',
    (await lc('unclassified')) === 2 &&
      (await lc('unidentified')) === 1 &&
      (await lc('stalled')) === 1 &&
      (await lc('overdue')) === 0 &&
      (await lc('invalid')) === 0,
  );
  check(
    'not "in order": a clear warning, no "Keine Ausnahmen" box',
    (await page.getByTestId('audit-notclean').count()) === 1 &&
      (await page.getByTestId('audit-clean').count()) === 0,
  );
  check(
    'closing is disabled and says how many reasons are missing (4)',
    (await page.getByTestId('audit-close').isDisabled()) &&
      /Es fehlen noch 4 Begründungen/.test(await text(page, 'audit-close-status')),
    await text(page, 'audit-close-status'),
  );
  await scrollTo(page, page.getByTestId('audit-open-issues'));
  await shot(page, 'audit-open-360');
  const w2 = await noHScroll(page);
  check('360 px: no horizontal scrolling on the audit page', w2.ok, w2.detail);
  // reasons: one list at a time
  await page.getByTestId('audit-list-unclassified').click();
  check('the list shows its two mandates', (await page.getByTestId('audit-row').count()) === 2);
  await page.getByTestId('audit-row').first().getByTestId('audit-reason').fill('ab');
  check(
    'a reason of 2 characters does not count (still 4 missing)',
    /Es fehlen noch 4/.test(await text(page, 'audit-close-status')),
  );
  await page
    .getByTestId('audit-row')
    .first()
    .getByTestId('audit-reason')
    .fill('Einstufung nach Risikoanalyse folgt');
  check(
    'one real reason: 3 missing',
    /Es fehlen noch 3/.test(await text(page, 'audit-close-status')),
  );
  // drafts survive a change of page (not a reload) and say so; a warning is armed while a draft exists
  const unloadBlocked = () =>
    page.evaluate(() => {
      const e = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(e);
      return e.defaultPrevented;
    });
  check(
    'a draft shows "Entwurf: geht beim Neuladen verloren" and arms the beforeunload warning',
    /Entwurf: geht beim Neuladen verloren/.test(await text(page, 'audit-drafts')) &&
      (await unloadBlocked()),
    await text(page, 'audit-drafts'),
  );
  await gotoPage(page, 'Pflege', 'Aufgaben');
  await page.getByTestId('task-counts').waitFor({ timeout: 5000 });
  check('the warning stays armed on another page', await unloadBlocked());
  await gotoPage(page, 'Pflege', 'Jahresaudit');
  await page.getByTestId('audit-drafts').waitFor({ timeout: 5000 });
  await page.getByTestId('audit-list-unclassified').click();
  check(
    'after a change of page the reason is still there and the draft hint is shown',
    (await page.getByTestId('audit-row').first().getByTestId('audit-reason').inputValue()) ===
      'Einstufung nach Risikoanalyse folgt' &&
      (await page.getByTestId('audit-drafts').count()) === 1,
  );
  await page.getByTestId('audit-drafts-discard').click();
  check(
    '"Entwürfe verwerfen" empties the reasons, hides the hint and removes the warning',
    (await page.getByTestId('audit-row').first().getByTestId('audit-reason').inputValue()) === '' &&
      (await page.getByTestId('audit-drafts').count()) === 0 &&
      !(await unloadBlocked()),
  );
  await page
    .getByTestId('audit-row')
    .first()
    .getByTestId('audit-reason')
    .fill('Einstufung nach Risikoanalyse folgt');
  // jump into a mandate and back: the reasons stay, the focus goes to the heading and back to the button
  await page.getByTestId('audit-row').first().getByTestId('audit-open').click();
  await page.getByTestId('mandate-detail').waitFor();
  check(
    'after "Mandat öffnen" the focus is on the heading of the mandate (not on BODY)',
    (await activeInfo()).testid === 'mandate-detail-title',
    JSON.stringify(await activeInfo()),
  );
  const openedId = await page
    .getByTestId('audit-row')
    .first()
    .getAttribute('data-id')
    .catch(() => null);
  await page.getByTestId('audit-back').click();
  const f1 = await activeInfo();
  check(
    'after "Zurück zum Jahresaudit" the focus is back on the button that opened the mandate',
    f1.testid === 'audit-open' && f1.tag === 'BUTTON' && f1.row !== null,
    JSON.stringify(f1),
  );
  // the other way back: the detail's own "Zurück" button
  await page.getByTestId('audit-list-unclassified').click();
  await page.getByTestId('audit-row').first().getByTestId('audit-open').click();
  await page.getByTestId('mandate-detail').waitFor();
  await page
    .getByTestId('mandate-detail')
    .getByRole('button', { name: 'Zurück zur Liste' })
    .click();
  const f2 = await activeInfo();
  check(
    "after the detail's own back button the focus is on the opening button too",
    f2.testid === 'audit-open' && f2.row === f1.row,
    JSON.stringify(f2),
  );
  void openedId;
  await page.getByTestId('audit-list-unclassified').click();
  check(
    'after the jump into a mandate and back the reason is still there',
    (await page.getByTestId('audit-row').first().getByTestId('audit-reason').inputValue()) ===
      'Einstufung nach Risikoanalyse folgt',
  );
  await page.getByTestId('audit-fill-text').fill('Gruppe wird nachgetragen');
  await page.getByTestId('audit-fill').click();
  const vals = await page.getByTestId('audit-reason').evaluateAll((e) => e.map((x) => x.value));
  check(
    '"in leere Felder" fills only the empty one',
    vals[0] === 'Einstufung nach Risikoanalyse folgt' && vals[1] === 'Gruppe wird nachgetragen',
    vals.join(' | '),
  );
  await page.getByTestId('audit-list-unidentified').click();
  await page
    .getByTestId('audit-row')
    .first()
    .getByTestId('audit-reason')
    .fill('Mandant reagiert nicht, Mahnleiter läuft');
  await page.getByTestId('audit-list-stalled').click();
  await page
    .getByTestId('audit-row')
    .first()
    .getByTestId('audit-reason')
    .fill('Unterlagen angefordert, Eskalation offen');
  check(
    'all reasons given: closing is enabled',
    await page.getByTestId('audit-close').isEnabled(),
    await text(page, 'audit-close-status'),
  );
  await scrollTo(page, page.getByTestId('audit-close'));
  await shot(page, 'audit-ready-360');

  // the export before closing
  const [dl0] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('audit-export').click(),
  ]);
  check(
    'export file name',
    dl0.suggestedFilename() === 'gwg-audit-2027-01-16.gwg.json',
    dl0.suggestedFilename(),
  );
  const json0 = JSON.parse(readFileSync(await dl0.path(), 'utf8'));
  check(
    'export content: format, notice (unencrypted), counts, lists with numbers, no closed audit yet',
    json0.format === 'gwg-audit-report' &&
      /UNVERSCHLÜSSELT/.test(json0.notice) &&
      json0.counts.unclassified === 2 &&
      json0.lists.stalled[0].id === '40001' &&
      json0.closedAudits.length === 0 &&
      json0.clean === false &&
      json0.mandateCount === 4,
  );

  await page.getByTestId('audit-close').click();
  await page.getByTestId('audit-closed').waitFor({ timeout: 10000 });
  check(
    'closed: focus on the heading, live region says it (Ausnahmen begründet: 4), not "alles in Ordnung"',
    (await focusedId(page)) === 'audit-closed-title' &&
      /Ausnahmen begründet: 4/.test(await text(page, 'audit-live')) &&
      /nicht „alles in Ordnung“/.test(await text(page, 'audit-closed')),
    await text(page, 'audit-live'),
  );
  await shot(page, 'audit-closed-360');
  await page.getByTestId('audit-closed-back').click();
  check(
    'the earlier audit is listed with date, numbers and the count of reasoned exceptions',
    await (async () => {
      const t = await text(page, 'audit-earlier');
      return (
        /Audit vom 16\.01\.2027 \(Stichtag 16\.01\.2027\)/.test(t) &&
        /Ausnahmen begründet: 4/.test(t) &&
        /ohne Gruppe 2/.test(t)
      );
    })(),
  );
  const [dl1] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('audit-export').click(),
  ]);
  const json1 = JSON.parse(readFileSync(await dl1.path(), 'utf8'));
  check(
    'export after closing contains the closed audit with every exception and its reason',
    json1.closedAudits.length === 1 &&
      json1.closedAudits[0].exceptionCount === 4 &&
      json1.closedAudits[0].exceptions.some(
        (e) => e.list === 'stalled' && e.id === '40001' && /Eskalation offen/.test(e.reason),
      ) &&
      json1.closedAudits[0].fingerprint === json1.fingerprint,
  );
  check(
    'the page says the export was offered',
    /gwg-audit-2027-01-16\.gwg\.json/.test(await text(page, 'audit-export-note')),
  );

  // reload: the earlier audit is still there; a second run is a second entry
  await page.reload();
  await page.getByRole('dialog', { name: 'Hauptnavigation' }).waitFor({ timeout: 15000 });
  await page.waitForTimeout(1500);
  if ((await page.getByTestId('audit-earlier').count()) === 0)
    await gotoPage(page, 'Pflege', 'Jahresaudit');
  await page.getByTestId('audit-earlier').waitFor({ timeout: 10000 });
  check(
    'after reload the earlier audit is still visible',
    (await page.getByTestId('audit-earlier-item').count()) === 1,
  );
  await page.getByTestId('audit-list-unclassified').click();
  check(
    'after reload the reasons are empty again (they are only kept until the audit is closed)',
    (await page.getByTestId('audit-reason').first().inputValue()) === '',
  );

  // ---- 7. a reference date in the past: the proof says it used today's stand
  if ((await page.getByTestId('audit-stichtag').count()) === 0)
    await gotoPage(page, 'Pflege', 'Jahresaudit');
  await page.getByTestId('audit-stichtag').waitFor({ timeout: 10000 });
  check(
    'after the reload the stichtag is today again (no stale draft date)',
    (await page.getByTestId('audit-stichtag').inputValue()) === '2027-01-16',
  );
  check(
    'with today as reference date there is no past-date warning',
    (await page.getByTestId('audit-past').count()) === 0,
  );
  await page.getByTestId('audit-stichtag').fill('2026-12-01');
  await page.getByTestId('audit-past').waitFor({ timeout: 5000 });
  const pastBox = await text(page, 'audit-past');
  check(
    'past reference date: a warning names both dates and the stored stand of today, the tick box is empty',
    /Stichtag liegt in der Vergangenheit/.test(pastBox) &&
      /01\.12\.2026/.test(pastBox) &&
      /16\.01\.2027/.test(pastBox) &&
      /heute gespeicherten Stand/.test(pastBox) &&
      !(await page.getByTestId('audit-past-ack').isChecked()),
    pastBox.replace(/\n/g, ' | '),
  );
  await scrollTo(page, page.getByTestId('audit-past'));
  await shot(page, 'audit-past-360');
  check(
    '40002 (last check 16.01.2027, after the stichtag but before today) is an orderly record: invalid 0, overdue 0',
    (await lc('invalid')) === 0 && (await lc('overdue')) === 0,
    `invalid ${await lc('invalid')}, overdue ${await lc('overdue')}`,
  );
  for (const k of ['unclassified', 'unidentified', 'stalled']) {
    await page.getByTestId(`audit-list-${k}`).click();
    await page.getByTestId('audit-fill-text').fill('Stand zum Stichtag nicht rekonstruierbar');
    await page.getByTestId('audit-fill').click();
  }
  check(
    'all reasons given, but the box is empty: closing stays disabled and says why',
    (await page.getByTestId('audit-close').isDisabled()) &&
      /Kontrollkästchen/.test(await text(page, 'audit-close-status')),
    await text(page, 'audit-close-status'),
  );
  await page.getByTestId('audit-past-ack').check();
  check(
    'with the box ticked closing is enabled',
    await page.getByTestId('audit-close').isEnabled(),
  );
  await page.getByTestId('audit-stichtag').fill('2026-12-02');
  check(
    'another reference date clears the tick again',
    !(await page.getByTestId('audit-past-ack').isChecked()) &&
      (await page.getByTestId('audit-close').isDisabled()),
  );
  await page.getByTestId('audit-stichtag').fill('2026-12-01');
  await page.getByTestId('audit-past-ack').check();
  await page.getByTestId('audit-close').click();
  await page.getByTestId('audit-closed').waitFor({ timeout: 10000 });
  const closedPast = await text(page, 'audit-closed-past');
  check(
    'closed: "Stichtag 01.12.2026, gerechnet am 16.01.2027" and the note about the stand of today',
    /Stichtag 01\.12\.2026, gerechnet am 16\.01\.2027/.test(closedPast) &&
      /nicht mit dem Stand am Stichtag/.test(closedPast),
    closedPast,
  );
  await page.getByTestId('audit-closed-back').click();
  const earlierPast = await text(page, 'audit-earlier-past');
  check(
    'the list of earlier audits shows it too, the first (older) audit does not',
    /Stichtag 01\.12\.2026, gerechnet am 16\.01\.2027 \(Stand von heute, nicht vom Stichtag\)/.test(
      earlierPast,
    ) && (await page.getByTestId('audit-earlier-past').count()) === 1,
    earlierPast,
  );
  await page.getByTestId('audit-stichtag').fill('2026-12-01');
  const [dl2] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('audit-export').click(),
  ]);
  const json2 = JSON.parse(readFileSync(await dl2.path(), 'utf8'));
  check(
    'the export of the past date carries computedOn, pastStichtag and the note; the closed audit too',
    json2.stichtag === '2026-12-01' &&
      json2.computedOn === '2027-01-16' &&
      json2.pastStichtag === true &&
      /nicht mit dem Stand am Stichtag/.test(json2.stichtagNote) &&
      json2.closedAudits.length === 1 &&
      json2.closedAudits[0].pastStichtag === true &&
      json2.closedAudits[0].computedOn === '2027-01-16',
  );

  // ---- 8. a step back to "leer" removes the review task; the audit lists the mandate only as "leer"
  await jump('2029-02-01T10:00:00');
  await openTasks();
  check(
    '01.02.2029: 40002 has an overdue review task (review date 16.01.2029)',
    (await taskRow('40002', 'review').count()) === 1 &&
      (await taskRow('40002', 'review').getAttribute('data-urgency')) === 'ueberfaellig',
  );
  await gotoPage(page, 'Mandanten', 'Liste');
  await page.getByTestId('list-count').waitFor({ timeout: 5000 });
  await rowOf(page, '40002').click();
  await page.getByTestId('edit-open').click();
  await page.getByTestId('mandate-edit').waitFor();
  await page.getByTestId('edit-status').selectOption('leer');
  await page.getByTestId('edit-reason').fill('Ausweis ungültig geworden, neu identifizieren');
  await page.getByTestId('edit-save').click();
  await page.getByTestId('edit-done').waitFor({ timeout: 10000 });
  await openTasks();
  check(
    'after the step back to "leer" the review task is gone and "Identifizierung fehlt" stands in its place',
    (await taskRow('40002', 'review').count()) === 0 &&
      (await taskRow('40002', 'id-missing').count()) === 1,
    JSON.stringify(await counts()),
  );
  await gotoPage(page, 'Pflege', 'Jahresaudit');
  await page.getByTestId('audit-stichtag').waitFor({ timeout: 5000 });
  check(
    'the audit agrees: nothing overdue, 40002 only under "Identifizierung leer"',
    (await lc('overdue')) === 0 && (await lc('unidentified')) === 2,
    `overdue ${await lc('overdue')}, leer ${await lc('unidentified')}`,
  );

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
  check('tasks test ran to the end', false, String(e?.stack ?? e));
} finally {
  await browser?.close();
  preview?.kill();
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length === 0 ? 0 : 1);
