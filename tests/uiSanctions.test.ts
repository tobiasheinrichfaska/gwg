// Round 34: the flows and pages of the sanctions comparison (without a browser): reading a list from bytes, storing and loading it through the controller,
// the comparison, decisions and their saving, page markup, German texts. The browser test is tests/e2e/sanctions.mjs.
import { createElement, type ReactElement } from 'react';
import { renderToString } from 'react-dom/server';
import {
  MAX_SANCTION_FILE_BYTES,
  MemoryStore,
  ok,
  sanctionDue,
  sanctionTargetsOf,
  type AppState,
  type Mandate,
  type Result,
} from '../src/logic/index.ts';
import { PageView } from '../src/ui/Pages.tsx';
import { clearSanctionSession, getLastResult, getLoaded } from '../src/ui/sanctionSession.ts';
import { ControllerContext } from '../src/ui/state/context.ts';
import { AppController, type StoreOpening } from '../src/ui/state/controller.ts';
import { BUILT_PAGES, CHECK_UI, NAV_TEXTS, SANCTION_UI, STATUS_UI } from '../src/ui/texts.ts';
import {
  decideFlow,
  listSizeProblem,
  loadStoredListFlow,
  metaOf,
  readListBytes,
  removeListFlow,
  runFlow,
  saveListFlow,
  withdrawFlow,
} from '../src/ui/viewmodel/sanctionFlow.ts';
import { HIT_FILTERS, hitCounts, hitRows, queryHits } from '../src/ui/viewmodel/sanctionHits.ts';
import { PAGES } from '../src/ui/navTree.ts';
import { mandate } from './helpers.ts';
import { TODAY, value } from './storeHelpers.ts';

const html = (e: ReactElement) =>
  renderToString(e)
    .replace(/<!-- -->/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&#x27;/g, "'");
const open = (store: MemoryStore) => (): Promise<Result<StoreOpening>> =>
  Promise.resolve(ok({ store, swept: 0 }));
const st = (c: AppController) => c.getSnapshot().state as AppState;
const bytes = (s: string) => new TextEncoder().encode(s);
const render = (c: AppController, page: string) =>
  html(createElement(ControllerContext.Provider, { value: c }, createElement(PageView, { page })));

const CSV = [
  '#stand;2026-11-28',
  'id;art;name;aliase;geburtsdaten;quelle;programm',
  '1;person;Erika Beispiel;;1970-05-12;Test;TST',
  '2;person;Erika Beispeil;;;;',
  '3;gesellschaft;Muster Holding AG;;;;',
  '4;person;Weit Weg;;;;',
].join('\n');

const MS: Mandate[] = [
  mandate({ id: '10001', name: 'Muster Holding GmbH' }),
  mandate({ id: '10002', name: 'Erika Beispiel', legalForm: 'natuerliche-person' }),
];

async function appWith(mandates = MS) {
  const store = new MemoryStore();
  const c = new AppController(open(store), () => TODAY);
  await c.start();
  value(await c.commit((s) => ({ ...s, mandates })));
  return { c, store };
}

beforeEach(() => clearSanctionSession());

describe('reading a list from bytes', () => {
  it('decodes UTF-8 (with and without BOM), hashes the bytes, reads the right format', async () => {
    const r = await readListBytes(bytes('﻿' + CSV), 'liste.csv', 'auto');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.parsed.entries).toHaveLength(4);
    expect(r.hash).toMatch(/^[0-9a-f]{64}$/);
    const again = await readListBytes(bytes('﻿' + CSV), 'x.csv', 'gwg-csv');
    expect(again.ok && again.hash).toBe(r.hash);
    const other = await readListBytes(bytes(CSV + '\n'), 'x.csv', 'auto');
    expect(other.ok && other.hash).not.toBe(r.hash);
    const meta = metaOf(r.parsed, 'a\u0000b.csv', r.hash, TODAY);
    expect(meta).toMatchObject({
      entryCount: 4,
      rejectedCount: 0,
      listDate: '2026-11-28',
      fileName: 'a b.csv',
    });
  });
  it('refuses bad encodings, wrong formats and too large files before reading', async () => {
    expect(await readListBytes(new Uint8Array([0x80, 0x81, 0x41]), 'x', 'auto')).toMatchObject({
      ok: false,
      problem: 'bad-encoding',
    });
    expect(await readListBytes(bytes('<a/>'), 'x', 'gwg-csv')).toMatchObject({ ok: false });
    expect(await readListBytes(bytes('<!DOCTYPE a><a/>'), 'x', 'auto')).toMatchObject({
      ok: false,
      problem: 'xml-doctype',
    });
    expect(await readListBytes(bytes(''), 'x', 'auto')).toMatchObject({
      ok: false,
      problem: 'empty',
    });
    expect(listSizeProblem(MAX_SANCTION_FILE_BYTES)).toBeNull();
    expect(listSizeProblem(MAX_SANCTION_FILE_BYTES + 1)).toBe('too-large');
  });
});

describe('store, load, run, decide through the controller', () => {
  it('end to end: save the list, run, decide, reload from the store, run again, remove', async () => {
    const { c, store } = await appWith();
    const r = await readListBytes(bytes(CSV), 'liste.csv', 'auto');
    if (!r.ok) throw new Error('read');
    const meta = metaOf(r.parsed, 'liste.csv', r.hash, TODAY);
    const saved = value(await saveListFlow(c, r.parsed, meta));
    expect(saved.leftovers).toBe(0);
    expect(st(c).sanctions.list).toEqual(meta);
    expect(getLoaded()?.hash).toBe(r.hash);
    expect(st(c).logs.at(-1)!.kind).toBe('sanction-list');

    const loaded = getLoaded()!;
    const out = await runFlow(c, st(c), loaded);
    expect(out.result.complete).toBe(true);
    expect(out.recorded).toBe(true);
    expect(st(c).sanctions.lastRun).toMatchObject({
      ranOn: TODAY,
      red: out.result.counts.red,
      yellow: out.result.counts.yellow,
    });
    expect(getLastResult()!.result).toBe(out.result);
    expect(out.result.hits.length).toBeGreaterThan(0);

    // decisions through the one central save
    const hit = out.result.hits[0]!;
    value(
      await decideFlow(c, loaded, hit, {
        decision: 'zurueckgestellt',
        reason: 'Rueckfrage laeuft',
      }),
    );
    expect(st(c).sanctions.decisions).toHaveLength(1);
    const bad = await decideFlow(c, loaded, hit, { decision: 'zurueckgestellt', reason: '' });
    expect(bad).toEqual({ ok: false, reason: 'bad-edit-reason' });
    expect(st(c).sanctions.decisions).toHaveLength(1);
    value(await withdrawFlow(c, st(c).sanctions.decisions[0]!.id, 'zurueckgenommen'));
    expect(st(c).sanctions.decisions).toHaveLength(0);

    // "after a reload": the session is gone, the list comes back from the store
    clearSanctionSession();
    const c2 = new AppController(open(store), () => TODAY);
    await c2.start();
    const back = value(await loadStoredListFlow(store, st(c2)));
    expect(back?.entries).toHaveLength(4);
    expect(getLoaded()?.hash).toBe(r.hash);
    // a state that records another list than the store holds: refused
    clearSanctionSession();
    const wrong = {
      ...st(c2),
      sanctions: { ...st(c2).sanctions, list: { ...st(c2).sanctions.list!, hash: 'f'.repeat(64) } },
    };
    expect(await loadStoredListFlow(store, wrong)).toEqual({ ok: false, reason: 'stale-state' });

    value(await removeListFlow(c2));
    expect(st(c2).sanctions.list).toBeNull();
    expect(getLoaded()).toBeNull();
    expect(st(c2).sanctions.lastRun).not.toBeNull();
  });

  it('an aborted run is shown but not recorded', async () => {
    const { c } = await appWith();
    const r = await readListBytes(bytes(CSV), 'liste.csv', 'auto');
    if (!r.ok) throw new Error('read');
    value(await saveListFlow(c, r.parsed, metaOf(r.parsed, 'l.csv', r.hash, TODAY)));
    const flag = { aborted: true };
    const out = await runFlow(c, st(c), getLoaded()!, { signal: flag });
    expect(out.result.aborted).toBe(true);
    expect(out.recorded).toBe(false);
    expect(st(c).sanctions.lastRun).toBeNull();
  });

  it('a run against a list the state does not record is not recorded (stale-state)', async () => {
    const { c } = await appWith();
    const r = await readListBytes(bytes(CSV), 'liste.csv', 'auto');
    if (!r.ok) throw new Error('read');
    value(await saveListFlow(c, r.parsed, metaOf(r.parsed, 'l.csv', r.hash, TODAY)));
    const loaded = { ...getLoaded()!, meta: { ...getLoaded()!.meta, hash: 'e'.repeat(64) } };
    const out = await runFlow(c, st(c), loaded);
    expect(out.recorded).toBe(false);
    expect(out.recordError).toBe('stale-state');
  });
});

describe('hit list view model', () => {
  it('orders open before decided, red before yellow; filters and searches', async () => {
    const { c } = await appWith();
    const r = await readListBytes(bytes(CSV), 'liste.csv', 'auto');
    if (!r.ok) throw new Error('read');
    value(await saveListFlow(c, r.parsed, metaOf(r.parsed, 'l.csv', r.hash, TODAY)));
    const out = await runFlow(c, st(c), getLoaded()!);
    let rows = hitRows(st(c), out.result.hits);
    expect(rows.length).toBe(out.result.hits.length);
    expect(rows.every((x) => x.status === 'offen')).toBe(true);
    const first = rows[0]!;
    value(
      await decideFlow(c, getLoaded()!, first.hit, {
        decision: 'falschtreffer',
        exclusion: 'sonstiges',
        reason: 'sonstiger Grund',
        redConfirmed: true,
      }),
    );
    rows = hitRows(st(c), out.result.hits);
    expect(rows.at(-1)!.status).toBe('falschtreffer');
    const counts = hitCounts(rows);
    expect(counts.entschieden).toBe(1);
    expect(counts.offen).toBe(rows.length - 1);
    expect(queryHits(rows, 'entschieden', '')).toHaveLength(1);
    expect(
      queryHits(rows, 'alle', 'muster holding').every((x) =>
        /muster holding/i.test(x.hit.target.name + x.hit.entry.names.join(' ')),
      ),
    ).toBe(true);
    expect(HIT_FILTERS).toContain('offen');
  });
});

describe('pages', () => {
  it('are built, named, and render without a list: the format warning, the stored-list section and the probe', async () => {
    expect(BUILT_PAGES).toContain('sanktionsliste');
    expect(BUILT_PAGES).toContain('abgleich');
    expect(PAGES.sanktionsliste?.name).toBe(NAV_TEXTS.pages.sanktionsliste);
    const { c } = await appWith();
    const list = render(c, 'sanktionsliste');
    expect(list).toContain(SANCTION_UI.formatWarning);
    expect(list).toContain(SANCTION_UI.none);
    expect(list).toContain('data-testid="probe"');
    const check = render(c, 'abgleich');
    expect(check).toContain(CHECK_UI.noListTitle);
    expect(check).toContain(CHECK_UI.formatWarning);
    expect(check).not.toContain('data-testid="check-nohits"');
  });

  it('the targets page shows the sanctions status of every party; the info page the due note', async () => {
    const { c } = await appWith();
    const targets = render(c, 'pruefziele');
    expect(targets).toContain('Sanktionsprüfung');
    expect(targets).toContain(STATUS_UI.reasons['liste-fehlt']);
    expect(sanctionDue(st(c), TODAY).due).toBe(true); // the info page repeats this (browser test)
    expect(sanctionTargetsOf(st(c)).targets).toHaveLength(2);
  });

  it('every German text of the new pages is filled', () => {
    const all = [...Object.values(SANCTION_UI), ...Object.values(CHECK_UI)];
    for (const t of all) {
      if (typeof t === 'string') expect(t.trim().length).toBeGreaterThan(0);
    }
    for (const k of Object.keys(SANCTION_UI.problems))
      expect(SANCTION_UI.problems[k]!.length).toBeGreaterThan(5);
    expect(SANCTION_UI.rejectReasons['no-name']).toBeTruthy();
  });
});
