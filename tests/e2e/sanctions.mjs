// Real-browser test of the sanctions comparison (round 34, not collected by vitest): node tests/e2e/sanctions.mjs
// Same setup as clarify.mjs (Chromium through Playwright, `vite preview` on 5178 started here when nothing answers, GWG_SHOT_DIR for screenshots at
// factor 1). EVERYTHING is invented and made at run time as buffers: mandates and persons CSV, the sanctions lists (EU XML structure and the own
// CSV format, a third one with 20 000 entries). Nothing is written to the repository.
// Checks: import mandates and persons -> list page (format warning, EU XML read, result, sample/probe, save) -> comparison with progress ->
// hit cards (red, yellow; green by birth year is not stored) -> decisions with a mandatory reason (red needs the second confirmation) ->
// reload keeps decisions, meta and the loaded list -> second list with one changed entry: only that hit is open again -> 20 000 entries: no
// task of the interface thread longer than 100 ms while reading, indexing, saving and comparing -> clock + 8 days: task "Sanktionsabgleich
// fällig" -> console clean, only same-origin requests, 360 px without horizontal scrolling.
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
const PERSONS = [
  'Mandantennummer;Rolle;Name;Vorname;Geburtsdatum',
  '10001;Gesellschafter;Hellmann;Karl;1960-01-01',
  '10002;Gesellschafter;Beispiel;Erika;1970-05-12',
  '10002;Gesellschafter;Tannenbaum;Zora;1999-01-01',
].join('\n');

// EU structure (FSF schema as known): the red hit (same name, same full birth date), a typo (yellow), the same name with another birth year
// (green by date: not stored), a company (yellow), and names that have nothing to do with anybody.
const XML = `<?xml version="1.0" encoding="UTF-8"?>
<export generationDate="2026-11-27T10:00:00.000+01:00" globalFileId="invented">
  <sanctionEntity logicalId="1001" euReferenceNumber="EU.1.1">
    <regulation programme="TST" numberTitle="Test 1/2026"/>
    <subjectType code="person" classificationCode="P"/>
    <nameAlias wholeName="Erika Beispiel" strong="true"/>
    <birthdate birthdate="1970-05-12" year="1970" monthOfYear="5" dayOfMonth="12"/>
  </sanctionEntity>
  <sanctionEntity logicalId="1002">
    <regulation programme="TST" numberTitle="Test 1/2026"/>
    <subjectType code="person" classificationCode="P"/>
    <nameAlias wholeName="Erika Beispeil" strong="true"/>
  </sanctionEntity>
  <sanctionEntity logicalId="1003">
    <subjectType code="person" classificationCode="P"/>
    <nameAlias wholeName="Erika Beis\u202Epiel" strong="true"/>
    <birthdate birthdate="1981-01-01" year="1981"/>
  </sanctionEntity>
  <sanctionEntity logicalId="1004">
    <regulation programme="TST" numberTitle="Test 2/2026"/>
    <subjectType code="enterprise" classificationCode="E"/>
    <nameAlias wholeName="Muster Holding AG" strong="true"/>
  </sanctionEntity>
  <sanctionEntity logicalId="1005"><subjectType code="person"/><nameAlias wholeName="Wladimir Kowalski" strong="true"/></sanctionEntity>
  <sanctionEntity logicalId="1006"><subjectType code="person"/><nameAlias wholeName="Hassan Al Tamimi" strong="true"/><nameAlias wholeName="Hasan Altamimi"/></sanctionEntity>
</export>`;

// the second list: the own CSV format, entry 1001 gets an alias (changed), the others stay as they are
const CSV2 = [
  '#stand;2026-11-28',
  'id;art;name;aliase;geburtsdaten;quelle;programm',
  '1001;person;Erika Beispiel;E. Beispiel;1970-05-12;Test 1/2026;TST',
  '1002;person;Erika Beispeil;;;Test 1/2026;TST',
  '1003;person;Erika Beispiel;;1981;;',
  '1004;gesellschaft;Muster Holding AG;;;Test 2/2026;TST',
  '1005;person;Wladimir Kowalski;;;;',
].join('\n');

// the third list: 20 000 invented entries and the five of the test
function bigCsv() {
  let seed = 12345;
  const rnd = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const cons = 'bcdfghjklmnprstvwz';
  const vow = 'aeiou';
  const word = () => {
    const n = 4 + Math.floor(rnd() * 6);
    let s = '';
    for (let i = 0; i < n; i++)
      s +=
        i % 2 === 0 ? cons[Math.floor(rnd() * cons.length)] : vow[Math.floor(rnd() * vow.length)];
    return s[0].toUpperCase() + s.slice(1);
  };
  const lines = CSV2.split('\n');
  // round 35: one short list word that is only CLOSE to a word of a party ('Zorra' ~ 'Zora'): a WEAK hit
  lines.push('W1;person;Zorra;;;;');
  for (let i = 0; i < 20000; i++)
    lines.push(
      `B${i};${rnd() < 0.5 ? 'person' : 'gesellschaft'};${word()} ${word()};${rnd() < 0.2 ? `${word()} ${word()}` : ''};${rnd() < 0.5 ? 1940 + Math.floor(rnd() * 60) : ''};;`,
    );
  return lines.join('\n');
}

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

  const importFiles = async (mandatesCsv, personsCsv) => {
    await gotoPage(page, 'Mandanten', 'Import');
    await page.getByRole('heading', { name: 'Mandanten einlesen' }).waitFor({ timeout: 10000 });
    await page.getByTestId('file-mandates').setInputFiles({
      name: 'mandanten.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(mandatesCsv, 'utf8'),
    });
    if (personsCsv !== null)
      await page.getByTestId('file-persons').setInputFiles({
        name: 'personen.csv',
        mimeType: 'text/csv',
        buffer: Buffer.from(personsCsv, 'utf8'),
      });
    await page.getByTestId('import-result').waitFor({ timeout: 5000 });
    await page.getByTestId('preview-button').click();
    await page.getByTestId('merge-preview').waitFor({ timeout: 5000 });
    await page.getByTestId('confirm').check();
    await page.getByTestId('apply-button').click();
    await page.getByTestId('import-done').waitFor({ timeout: 15000 });
  };
  const importBoth = () => importFiles(MANDATES, PERSONS);
  const openList = async () => {
    await gotoPage(page, 'Prüfung', 'Sanktionsliste');
    await page
      .getByRole('heading', { name: 'Sanktionsliste', level: 1 })
      .waitFor({ timeout: 5000 });
  };
  const openCheck = async () => {
    await gotoPage(page, 'Prüfung', 'Abgleich');
    await page
      .getByRole('heading', { name: 'Sanktionsabgleich', level: 1 })
      .waitFor({ timeout: 5000 });
  };
  const loadFile = async (name, mime, content) => {
    await page
      .getByTestId('list-file')
      .setInputFiles({ name, mimeType: mime, buffer: Buffer.from(content, 'utf8') });
    await page.getByTestId('list-result').waitFor({ timeout: 60000 });
    await page.waitForFunction(
      () => !document.querySelector('[data-testid="probe-preparing"]'),
      null,
      { timeout: 60000 },
    );
  };
  const saveList = async () => {
    await page.getByTestId('list-save').click();
    await page.waitForFunction(
      () =>
        /gespeichert/.test(document.querySelector('[data-testid="list-note"]')?.textContent ?? ''),
      null,
      { timeout: 60000 },
    );
  };
  const runCheck = async () => {
    await page.waitForFunction(
      () =>
        document.querySelector('[data-testid="check-run"]') &&
        !document.querySelector('[data-testid="check-run"]').disabled,
      null,
      { timeout: 60000 },
    );
    await page.getByTestId('check-run').click();
    await page.waitForFunction(() => document.querySelector('[data-testid="check-result"]'), null, {
      timeout: 120000,
    });
    await page.waitForFunction(
      () =>
        document.querySelector('[data-testid="check-run"]') &&
        !document.querySelector('[data-testid="check-run"]').disabled,
      null,
      { timeout: 120000 },
    );
  };
  const cards = () => page.getByTestId('hit-card');
  const cardOf = (target, entry) =>
    page.locator(`[data-testid="hit-card"][data-target="${target}"][data-entry="${entry}"]`);

  // long tasks of the interface thread (>= 50 ms are reported by the browser)
  await page.addInitScript(() => {
    window.__long = [];
    try {
      new PerformanceObserver((l) => {
        for (const e of l.getEntries()) window.__long.push(Math.round(e.duration));
      }).observe({ type: 'longtask', buffered: true });
    } catch {
      window.__longUnsupported = true;
    }
  });

  await page.goto(URL);
  await importBoth();

  // ---- 1. list page: warning, EU XML, result, probe, save
  await openList();
  check(
    'the page tells what was checked against the real list and that a trial run stays mandatory',
    /gegen die echte EU-Liste \(Stand 2026-11-27: 6303 Einträge, 31 260 Aliase\) gelesen/.test(
      await text(page, 'list-format-warning'),
    ) &&
      /Probelauf mit einer bekannten Person bleibt Pflicht/.test(
        await text(page, 'list-format-warning'),
      ) &&
      !/Schema-Wissen/.test(await text(page, 'list-format-warning')),
  );
  check(
    'before loading: "keine Liste gespeichert"',
    (await page.getByTestId('list-none').count()) === 1,
  );
  await loadFile('liste.xml', 'application/xml', XML);
  const entriesLine = await text(page, 'res-entries');
  check(
    'EU XML: 6 entries read, 0 rejected, date 27.11.2026',
    /6 Einträge gelesen/.test(entriesLine) &&
      /0 Einträge abgelehnt/.test(await text(page, 'res-rejected')) &&
      /27\.11\.2026/.test(await text(page, 'res-date')),
    `${entriesLine} | ${await text(page, 'res-date')}`,
  );
  check(
    'the result carries the warning again',
    /gegen die echte EU-Liste/.test(await text(page, 'list-result-warning')),
  );
  await page.getByTestId('probe-name').fill('Erika Beispiel');
  await page.getByTestId('probe-run').click();
  await page.getByTestId('probe-hit').first().waitFor({ timeout: 10000 });
  const probeHits = await page.getByTestId('probe-hit').allInnerTexts();
  check(
    'probe "Erika Beispiel" finds the entries 1001, 1002 and 1003',
    ['1001', '1002', '1003'].every((id) =>
      probeHits.some((t) => t.includes(`Listeneintrag ${id}`)),
    ),
    probeHits.join(' || ').slice(0, 200),
  );
  check(
    'a bidirectional control character in a list name is shown as a visible marker, not rendered',
    probeHits.some((t) => t.includes('Listeneintrag 1003') && t.includes('⟦U+202E⟧')) &&
      !probeHits.some((t) => t.includes('\u202E')),
    probeHits.join(' || ').slice(0, 300),
  );
  await page.getByTestId('probe-name').fill('Zzzz Qqqq');
  await page.getByTestId('probe-run').click();
  await page.waitForFunction(
    () =>
      /Kein Treffer/.test(
        document.querySelector('[data-testid="probe-result"]')?.textContent ?? '',
      ),
    null,
    { timeout: 10000 },
  );
  check('probe of an unrelated name: "Kein Treffer"', true);
  await scrollTo(page, page.getByTestId('list-result'));
  await shot(page, 'sanctions-list-result-360');
  await saveList();
  check(
    'saved: the stored list shows 6 entries, date 27.11.2026',
    /6 Einträge/.test(await text(page, 'list-stored-line')) &&
      /27\.11\.2026/.test(await text(page, 'list-stored-line')),
    await text(page, 'list-stored-line'),
  );
  await scrollTo(page, page.getByTestId('list-stored'));
  await shot(page, 'sanctions-list-saved-360');

  // ---- 2. comparison
  await openCheck();
  await runCheck();
  const counts1 = await text(page, 'check-counts');
  check(
    'comparison: 1 red, 2 yellow, 1 green not stored',
    /1 rot, 2 gelb/.test(counts1) && /1 Paare/.test(counts1),
    counts1,
  );
  check('the run is recorded', (await page.getByTestId('check-recorded').count()) === 1);
  check(
    'three open hit cards, red first',
    (await cards().count()) === 3 && (await cards().first().getAttribute('data-cls')) === 'rot',
  );
  check(
    'the green hit (same name, birth year 1981) is not shown',
    (await cardOf('Erika Beispiel', '1003').count()) === 0,
  );
  check(
    '"Keine Treffer" is not claimed when there are hits',
    (await page.getByTestId('check-nohits').count()) === 0,
  );
  await scrollTo(page, page.getByTestId('check-result'));
  await shot(page, 'sanctions-check-result-360');
  await scrollTo(page, cards().first());
  await shot(page, 'sanctions-hit-card-360');
  const hs = await noHScroll(page);
  check('360 px: no horizontal scrolling on the comparison page', hs.ok, hs.detail);
  const sides = await cards()
    .first()
    .evaluate((c) => {
      const s = [...c.querySelectorAll('.side')].map((e) => e.getBoundingClientRect());
      return { n: s.length, stacked: s.length === 2 && s[1].top >= s[0].bottom - 1 };
    });
  check(
    '360 px: the party and the list entry are stacked, each labelled',
    sides.n === 2 && sides.stacked,
    JSON.stringify(sides),
  );
  const targetsOk = await cards()
    .first()
    .evaluate((c) =>
      [...c.querySelectorAll('.btn')].every((b) => b.getBoundingClientRect().height >= 43.5),
    );
  check('touch targets of the actions are at least 44 px', targetsOk);

  // ---- 3. decisions
  const red = cardOf('Erika Beispiel', '1001');
  await red.getByTestId('hit-falschtreffer').click();
  await page.getByTestId('decision-panel').waitFor();
  check(
    'the decision panel takes the focus',
    (await page.evaluate(() => document.activeElement?.getAttribute('data-testid'))) ===
      'decision-title',
  );
  await page.getByTestId('decision-exclusion').selectOption('geburtsdatum');
  await page.getByTestId('decision-reason').fill('Rueckfrage beim Mandanten: anderes Geburtsdatum');
  check(
    'red as false hit: saving is blocked without the second confirmation',
    await page.getByTestId('decision-save').isDisabled(),
  );
  await scrollTo(page, page.getByTestId('decision-panel'));
  await shot(page, 'sanctions-decision-red-360');
  await page.getByTestId('decision-red').check();
  check(
    'with the tick the save button is enabled',
    await page.getByTestId('decision-save').isEnabled(),
  );
  await page.getByTestId('decision-save').click();
  await page.waitForFunction(
    () =>
      /Falschtreffer.*gespeichert/.test(
        document.querySelector('[data-testid="hits-live"]')?.textContent ?? '',
      ),
    null,
    { timeout: 10000 },
  );
  check(
    'the red hit is decided and leaves the open list (2 open left)',
    (await cards().count()) === 2,
  );
  // the yellow typo: false hit needs no second tick
  const typo = cardOf('Erika Beispiel', '1002');
  await typo.getByTestId('hit-falschtreffer').click();
  await page.getByTestId('decision-exclusion').selectOption('vorname');
  await page.getByTestId('decision-reason').fill('anderer Vorname laut Ausweis');
  check(
    'yellow as false hit needs no second confirmation',
    (await page.getByTestId('decision-red').count()) === 0 &&
      (await page.getByTestId('decision-save').isEnabled()),
  );
  await page.getByTestId('decision-save').click();
  await page.waitForFunction(
    () => document.querySelectorAll('[data-testid="hit-card"]').length === 1,
    null,
    { timeout: 10000 },
  );
  // the company: defer, with a reason
  const comp = cardOf('Muster Holding GmbH', '1004');
  await comp.getByTestId('hit-zurueckgestellt').click();
  check(
    'a reason is mandatory (button disabled while empty)',
    await page.getByTestId('decision-save').isDisabled(),
  );
  await page.getByTestId('decision-reason').fill('Handelsregisterauszug angefordert');
  await page.getByTestId('decision-save').click();
  await page.waitForFunction(
    () =>
      /zurückgestellt/.test(
        document.querySelector('[data-testid="hit-card"]')?.getAttribute('data-status') ?? '',
      ) ||
      document.querySelector('[data-testid="hit-card"]')?.getAttribute('data-status') ===
        'zurueckgestellt',
    null,
    { timeout: 10000 },
  );
  check(
    'the deferred hit stays on the open list',
    (await cards().count()) === 1 &&
      (await cards().first().getAttribute('data-status')) === 'zurueckgestellt',
  );
  await page.getByTestId('hits-filter').selectOption('entschieden');
  check('two decided hits in the list "Entschiedene"', (await cards().count()) === 2);
  await scrollTo(page, page.getByTestId('hits-count'));
  await shot(page, 'sanctions-decided-360');

  // ---- 4. reload keeps decisions, meta and the loaded list
  await page.reload();
  await openCheck();
  check(
    'after the reload the list is still stored and loads again',
    /6 Einträge/.test(await text(page, 'check-stand')),
    await text(page, 'check-stand'),
  );
  check(
    'the last run is remembered with its counts',
    /1 rot, 2 gelb, davon 1 offen/.test(await text(page, 'check-lastrun')),
    await text(page, 'check-lastrun'),
  );
  await runCheck();
  await page.getByTestId('hits-filter').selectOption('entschieden');
  check(
    'decisions survived the reload: the red hit is still a false hit',
    (await cardOf('Erika Beispiel', '1001').getAttribute('data-status')) === 'falschtreffer',
  );

  // ---- 5. a second list with one changed entry: only that hit is open again
  await openList();
  check(
    'the stored list is still shown after the reload',
    /6 Einträge/.test(await text(page, 'list-stored-line')),
  );
  await loadFile('liste2.csv', 'text/csv', CSV2);
  check(
    'own CSV format: 5 entries read, date 28.11.2026',
    /5 Einträge gelesen/.test(await text(page, 'res-entries')) &&
      /28\.11\.2026/.test(await text(page, 'res-date')),
  );
  await saveList();
  await openCheck();
  await runCheck();
  await page.getByTestId('hits-filter').selectOption('alle');
  const st = async (t, e) => cardOf(t, e).getAttribute('data-status');
  check(
    'only the changed entry is open again (stale decision), the others keep theirs',
    (await st('Erika Beispiel', '1001')) === 'veraltet' &&
      (await st('Erika Beispiel', '1002')) === 'falschtreffer' &&
      (await st('Muster Holding GmbH', '1004')) === 'zurueckgestellt',
    `${await st('Erika Beispiel', '1001')} ${await st('Erika Beispiel', '1002')} ${await st('Muster Holding GmbH', '1004')}`,
  );
  check(
    'the stale card says why',
    /geändert/.test(await cardOf('Erika Beispiel', '1001').innerText()),
  );
  await scrollTo(page, cardOf('Erika Beispiel', '1001'));
  await shot(page, 'sanctions-stale-360');
  // withdraw the false-hit decision of the typo
  await cardOf('Erika Beispiel', '1002').getByTestId('hit-withdraw').click();
  await page.getByTestId('withdraw-reason').fill('Entscheidung war voreilig');
  await page.getByTestId('withdraw-save').click();
  await page.waitForFunction(
    () =>
      /zurückgenommen/.test(document.querySelector('[data-testid="hits-live"]')?.textContent ?? ''),
    null,
    { timeout: 10000 },
  );
  check(
    'a withdrawn decision makes the hit open again',
    (await st('Erika Beispiel', '1002')) === 'offen',
  );
  // confirm the company hit: the notice, no action
  await cardOf('Muster Holding GmbH', '1004').getByTestId('hit-bestaetigt').click();
  check(
    '"Treffer bestätigt" shows the notice (block, report by the responsible person)',
    /gwg meldet nichts/.test(await text(page, 'confirmed-notice')),
  );
  await page
    .getByTestId('decision-reason')
    .fill('Identitaet bestaetigt, Meldung durch die verantwortliche Person');
  await page.getByTestId('decision-save').click();
  await page.waitForFunction(
    () =>
      /Treffer bestätigt.*gespeichert/.test(
        document.querySelector('[data-testid="hits-live"]')?.textContent ?? '',
      ),
    null,
    { timeout: 10000 },
  );
  check(
    'the confirmed hit repeats the notice on its card',
    /gwg meldet nichts/.test(await cardOf('Muster Holding GmbH', '1004').innerText()),
  );

  // ---- 6. 20 000 entries: nothing blocks the interface thread for more than 100 ms
  await page.evaluate(() => {
    window.__long.length = 0;
  });
  await openList();
  await loadFile('gross.csv', 'text/csv', bigCsv());
  await saveList();
  await openCheck();
  await runCheck();
  const big = await text(page, 'check-counts');
  const long = await page.evaluate(() => ({
    list: window.__long,
    unsupported: Boolean(window.__longUnsupported),
  }));
  check(
    '20 000 entries: the comparison ran (counts shown)',
    /5 Beteiligte|\d+ Beteiligte gegen die Liste verglichen/.test(big),
    big.slice(0, 120),
  );
  check(
    '20 000 entries: no task of the interface thread longer than 100 ms while reading, indexing, saving and comparing',
    !long.unsupported && Math.max(0, ...long.list) <= 100,
    `longest ${Math.max(0, ...long.list)} ms, ${long.list.length} tasks of 50 ms or more: ${long.list.join(',')}`,
  );
  await shot(page, 'sanctions-big-run-360');
  // round 35: the weak hit is a card of its own, ranked behind the normal ones, filterable, and still open
  const weakCard = page.locator('[data-testid="hit-card"][data-entry="W1"]');
  await weakCard.first().waitFor({ timeout: 10000 });
  const order = await page.evaluate(() =>
    [...document.querySelectorAll('[data-testid="hit-card"]')].map((c) => [
      c.getAttribute('data-entry'),
      c.getAttribute('data-weak'),
      c.getAttribute('data-status'),
    ]),
  );
  const firstWeak = order.findIndex((o) => o[1] === 'ja');
  check(
    'a weak hit (Zorra ~ Zora) is shown with its badge, is open, and stands behind every normal hit',
    firstWeak >= 0 &&
      order[firstWeak][0] === 'W1' &&
      order[firstWeak][2] === 'offen' &&
      order.slice(firstWeak).every((o) => o[1] === 'ja' || o[2] !== 'offen') &&
      (await weakCard.first().getByTestId('hit-weak').count()) === 1 &&
      /SCHWACHER TREFFER/.test(await weakCard.first().innerText()),
    JSON.stringify(order).slice(0, 200),
  );
  await page.getByTestId('hits-filter').selectOption('schwach');
  await page.waitForTimeout(300);
  const weakOnly = await page.evaluate(() =>
    [...document.querySelectorAll('[data-testid="hit-card"]')].map((c) =>
      c.getAttribute('data-weak'),
    ),
  );
  check(
    'the filter "Schwache Treffer" shows only weak hits, and the count line names them',
    weakOnly.length >= 1 &&
      weakOnly.every((w) => w === 'ja') &&
      /schwach(er|e) Treffer/.test(await text(page, 'hits-count')),
    `${weakOnly.length} cards; ${await text(page, 'hits-count')}`,
  );
  await page.getByTestId('hits-filter').selectOption('offen');

  // ---- 7. targets page, info page and tasks with the clock moved
  await gotoPage(page, 'Klären', 'Prüfziele');
  await page
    .getByRole('heading', { name: /Prüfziele der Sanktionsprüfung/, level: 1 })
    .waitFor({ timeout: 5000 });
  const tstat = await page.getByTestId('target-sanction').first().innerText();
  check(
    'the targets page shows "geprüft am ... gegen Liste vom ..." per party',
    /geprüft am 29\.11\.2026 gegen Liste vom 28\.11\.2026/.test(tstat),
    tstat,
  );
  await shot(page, 'sanctions-targets-360');
  await page.clock.fastForward(8 * 86_400_000);
  await page.waitForTimeout(800);
  await page.reload();
  await gotoPage(page, 'Pflege', 'Aufgaben');
  await page.getByRole('heading', { name: 'Aufgaben', level: 1 }).waitFor({ timeout: 5000 });
  const row = page.locator('[data-testid="task-row"][data-kind="sanctions"]');
  await row.waitFor({ timeout: 10000 });
  const rowText = await row.innerText();
  check(
    'clock + 8 days: the task "Sanktionsabgleich fällig" says the list is too old',
    /Sanktionsabgleich fällig/.test(rowText) && /älter als die Frist/.test(rowText),
    rowText.replace(/\n/g, ' | '),
  );
  await shot(page, 'sanctions-task-360');
  await gotoPage(page, 'System', 'Einstellungen / Info');
  check(
    'the info page repeats it',
    /Sanktionsabgleich fällig/.test(await text(page, 'info-sanctions')),
  );
  await gotoPage(page, 'Klären', 'Prüfziele');
  await page
    .getByRole('heading', { name: /Prüfziele der Sanktionsprüfung/, level: 1 })
    .waitFor({ timeout: 5000 });
  check(
    'the targets page now says "veraltet" (list older than the deadline)',
    /veraltet/.test(await page.getByTestId('target-sanction').first().innerText()),
  );
  const hs2 = await noHScroll(page);
  check('360 px: no horizontal scrolling on the targets page', hs2.ok, hs2.detail);

  // ---- 8. the promise "Keine Treffer": only while it is true (a list without hits, then a new mandate, then the clock)
  const CLEAN = [
    '#stand;2026-12-06',
    'id;art;name;aliase;geburtsdaten;quelle;programm',
    '7001;person;Zzzz Qqqq;;;;',
    '7002;person;Xxxx Yyyy;;~1958;;',
  ].join('\n');
  await openList();
  await loadFile('sauber.csv', 'text/csv', CLEAN);
  await saveList();
  await openCheck();
  await runCheck();
  const claimBox = () => page.getByTestId('check-nohits');
  check(
    'a complete run without hits on a young list: the promise stands (green box)',
    (await claimBox().getAttribute('data-claim')) === 'full' &&
      /Keine Treffer, der Lauf war vollständig, die Liste ist vorhanden und alle Beteiligten wurden verglichen/.test(
        await claimBox().innerText(),
      ),
    await claimBox().innerText(),
  );
  await shot(page, 'sanctions-claim-full-360');
  await importFiles(MANDATES + '\n10003;Nachzügler Handels GmbH;GmbH;aktiv;', null);
  await openCheck();
  await page.getByTestId('check-nohits').waitFor({ timeout: 10000 });
  const stale = await claimBox().innerText();
  check(
    'after importing a NEW mandate the promise is gone and a yellow box names the reason with the number',
    (await claimBox().getAttribute('data-claim')) === 'limited' &&
      /1 Beteiligter seit dem Lauf neu oder geändert: bitte neu abgleichen/.test(stale) &&
      !/alle Beteiligten wurden verglichen/.test(stale) &&
      /box-warn/.test((await claimBox().getAttribute('class')) ?? '') &&
      /\d+ Beteiligte zu prüfen/.test(await text(page, 'check-targets')),
    stale.replace(/\n/g, ' | '),
  );
  await shot(page, 'sanctions-claim-new-party-360');
  await runCheck();
  check(
    'running the comparison again brings the promise back',
    (await claimBox().getAttribute('data-claim')) === 'full',
  );
  await page.clock.fastForward(8 * 86_400_000);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.waitForFunction(
    () =>
      document.querySelector('[data-testid="check-nohits"]')?.getAttribute('data-claim') ===
      'limited',
    null,
    { timeout: 10000 },
  );
  check(
    'clock + 8 days: the promise is gone, the reason says the list is too old',
    (await page.locator('[data-testid="check-claim-reasons"] [data-reason="list-old"]').count()) ===
      1,
    (await claimBox().innerText()).replace(/\n/g, ' | '),
  );
  await shot(page, 'sanctions-claim-old-360');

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
  check('sanctions test ran to the end', false, String(e?.stack ?? e));
} finally {
  await browser?.close();
  preview?.kill();
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length === 0 ? 0 : 1);
