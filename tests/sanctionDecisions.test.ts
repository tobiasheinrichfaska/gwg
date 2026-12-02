import {
  AUDIT_LISTS,
  MAX_AUDIT_LOG,
  SANCTION_CONFIRMED_NOTICE,
  SANCTION_LIST_MAX_AGE_DAYS,
  addDays,
  appendAuditLog,
  auditExceptions,
  auditKey,
  auditReport,
  auditRecordOf,
  buildSanctionIndex,
  closeAudit,
  decideHit,
  emptyAppState,
  hitStatus,
  loadState,
  MemoryStore,
  openSanctionCounts,
  recordListRemoved,
  recordListSaved,
  recordRun,
  runResultHash,
  sanctionBlocking,
  sanctionDue,
  sanctionStatus,
  sanctionTargetsOf,
  saveState,
  screenTargets,
  withdrawSanctionDecision,
  exportBackup,
  importBackup,
  diffStates,
  type AppState,
  type ListMeta,
  type RunResult,
  type SanctionEntry,
  type SanctionHit,
} from '../src/logic/index.ts';
import { taskList } from '../src/ui/viewmodel/taskList.ts';
import { mandate } from './helpers.ts';
import { TODAY, value } from './storeHelpers.ts';

const HASH = 'a'.repeat(64);
const HASH2 = 'b'.repeat(64);
const meta = (over: Partial<ListMeta> = {}): ListMeta => ({
  format: 'gwg-csv',
  fileName: 'liste.csv',
  listDate: '2026-11-28',
  importedOn: TODAY,
  entryCount: 3,
  rejectedCount: 0,
  droppedNames: 0,
  droppedBirths: 0,
  hash: HASH,
  ...over,
});
const E = (
  id: string,
  names: string[],
  births: string[] = [],
  kind: SanctionEntry['kind'] = 'person',
): SanctionEntry => ({ id, kind, names, births, source: 'Quelle', program: 'TST' });
const ENTRIES = [
  E('1', ['Muster Holding AG'], [], 'gesellschaft'),
  E('2', ['Beispiel Verwaltungs']),
  E('3', ['Weit Weg Name']),
];
const tick = async () => {};

const base = (
  mandates = [
    mandate({ id: '10001', name: 'Muster Holding GmbH' }),
    mandate({ id: '10002', name: 'Beispiel Verwaltungs GmbH' }),
  ],
): AppState => ({
  ...emptyAppState(TODAY),
  mandates,
});
const withList = (s: AppState, m = meta()): AppState => value(recordListSaved(s, m, TODAY));

async function runOn(
  s: AppState,
  entries = ENTRIES,
  m = meta(),
  today = TODAY,
): Promise<{ state: AppState; run: RunResult; hits: SanctionHit[] }> {
  const index = await buildSanctionIndex(entries, { yieldFn: tick });
  const run = await screenTargets(sanctionTargetsOf(s).targets, index, { yieldFn: tick });
  const state = value(
    recordRun(s, {
      run,
      list: m,
      today,
      notScreened: sanctionTargetsOf(s).notScreened,
      resultHash: await runResultHash(run.hits),
    }),
  );
  return { state, run, hits: run.hits };
}

const LIST = { listDate: '2026-11-28', listHash: HASH };

describe('decideHit', () => {
  it('records "Falschtreffer" with exclusion and reason, one log entry with both sides as text', async () => {
    const { state, hits } = await runOn(withList(base()));
    expect(hits.length).toBeGreaterThan(0);
    const h = hits[0]!;
    const r = value(
      decideHit(
        state,
        h,
        {
          decision: 'falschtreffer',
          exclusion: 'unternehmen',
          reason: 'andere Branche laut Register',
        },
        LIST,
        TODAY,
      ),
    );
    const d = r.decision;
    expect(d).toMatchObject({
      decision: 'falschtreffer',
      exclusion: 'unternehmen',
      decidedOn: TODAY,
      cls: h.cls,
      listHash: HASH,
    });
    expect(r.state.sanctions.decisions).toHaveLength(1);
    expect(r.state.logs.at(-1)!.kind).toBe('sanction-decision');
    const rec = value(auditRecordOf(r.entry)) as {
      snapshot: { target: { name: string }; entry: { names: string[] } };
    };
    expect(rec.snapshot.target.name).toBe(h.target.name);
    expect(rec.snapshot.entry.names).toContain(h.matchedName);
    expect(hitStatus(r.state, h).status).toBe('falschtreffer');
    // the stored state is untouched (pure)
    expect(state.sanctions.decisions).toHaveLength(0);
  });

  it('refuses in the documented order and writes nothing', async () => {
    const { state, hits } = await runOn(withList(base()));
    const h = hits[0]!;
    const ok = { decision: 'zurueckgestellt' as const, reason: 'Auszug angefordert' };
    const code = (r: ReturnType<typeof decideHit>) => (r.ok ? 'ok' : r.reason);
    expect(code(decideHit(null as unknown as AppState, h, ok, LIST, TODAY))).toBe('bad-response');
    expect(code(decideHit(state, h, ok, LIST, '2026-13-01'))).toBe('bad-date');
    expect(code(decideHit(state, h, { ...ok, decision: 'egal' as never }, LIST, TODAY))).toBe(
      'bad-sanction-decision',
    );
    expect(
      code(decideHit(state, h, { decision: 'falschtreffer', reason: 'Grund hier' }, LIST, TODAY)),
    ).toBe('bad-sanction-decision');
    expect(
      code(
        decideHit(
          state,
          h,
          { decision: 'falschtreffer', exclusion: 'quatsch' as never, reason: 'Grund hier' },
          LIST,
          TODAY,
        ),
      ),
    ).toBe('bad-sanction-decision');
    expect(code(decideHit(state, h, { ...ok, reason: '' }, LIST, TODAY))).toBe('bad-edit-reason');
    expect(code(decideHit(state, h, { ...ok, reason: '!!' }, LIST, TODAY))).toBe('bad-edit-reason');
    expect(code(decideHit(state, h, { ...ok, reason: 'a\u0000b ccc' }, LIST, TODAY))).toBe(
      'bad-edit-reason',
    );
    expect(code(decideHit(state, h, { ...ok, reason: 'x'.repeat(501) }, LIST, TODAY))).toBe(
      'bad-edit-reason',
    );
    expect(code(decideHit(state, h, ok, { listDate: null, listHash: HASH2 }, TODAY))).toBe(
      'stale-state',
    );
    expect(
      code(
        decideHit({ ...state, sanctions: { ...state.sanctions, list: null } }, h, ok, LIST, TODAY),
      ),
    ).toBe('stale-state');
    expect(code(decideHit(state, { ...h, cls: 'grün' as never }, ok, LIST, TODAY))).toBe(
      'bad-sanction-decision',
    );
    expect(state.logs.filter((l) => l.kind === 'sanction-decision')).toHaveLength(0);
  });

  it('a RED hit as false hit needs the second confirmation; yellow and the other decisions do not', async () => {
    const s = withList(
      base([mandate({ id: '1', name: 'Erika Beispiel', legalForm: 'natuerliche-person' })]),
    );
    const index = await buildSanctionIndex([E('9', ['Erika Beispiel'], ['1970-05-12'])], {
      yieldFn: tick,
    });
    const red = (
      await screenTargets(
        [
          {
            key: 'p',
            kind: 'person',
            name: 'Erika Beispiel',
            birth: '1970-05-12',
            fp: 'fp-red',
          } as never,
        ],
        index,
        { yieldFn: tick },
      )
    ).hits[0]!;
    expect(red.cls).toBe('rot');
    const req = {
      decision: 'falschtreffer' as const,
      exclusion: 'geburtsdatum' as const,
      reason: 'anderes Geburtsdatum',
    };
    const noTick = decideHit(s, red, req, LIST, TODAY);
    expect(noTick).toEqual({ ok: false, reason: 'needs-confirmation' });
    expect(decideHit(s, red, { ...req, redConfirmed: false }, LIST, TODAY).ok).toBe(false);
    const withTick = value(decideHit(s, red, { ...req, redConfirmed: true }, LIST, TODAY));
    expect(withTick.decision.redConfirmed).toBe(true);
    expect(
      decideHit(s, red, { decision: 'bestaetigt', reason: 'Identitaet bestaetigt' }, LIST, TODAY)
        .ok,
    ).toBe(true);
    expect(
      decideHit(s, red, { decision: 'zurueckgestellt', reason: 'Rueckfrage offen' }, LIST, TODAY)
        .ok,
    ).toBe(true);
    const yellow = { ...red, cls: 'gelb' as const };
    expect(decideHit(s, yellow, req, LIST, TODAY).ok).toBe(true);
  });

  it('"Treffer bestätigt" and "zurückgestellt" are decisions without an exclusion; the notice is only text', () => {
    expect(SANCTION_CONFIRMED_NOTICE).toMatch(/gwg meldet nichts/);
    expect(SANCTION_CONFIRMED_NOTICE).toMatch(/keine Leistung/);
  });

  it('a new decision for the same party and entry replaces the old one; the log keeps both', async () => {
    const { state, hits } = await runOn(withList(base()));
    const h = hits[0]!;
    const a = value(
      decideHit(state, h, { decision: 'zurueckgestellt', reason: 'erste Runde' }, LIST, TODAY),
    );
    const b = value(
      decideHit(
        a.state,
        h,
        { decision: 'falschtreffer', exclusion: 'sonstiges', reason: 'zweite Runde, sonstiges' },
        LIST,
        TODAY,
      ),
    );
    expect(b.state.sanctions.decisions).toHaveLength(1);
    expect(b.replaced?.decision).toBe('zurueckgestellt');
    expect(b.state.logs.filter((l) => l.kind === 'sanction-decision')).toHaveLength(2);
  });

  it('withdraw: reason required, the hit is open again, the withdrawn decision is in the log', async () => {
    const { state, hits } = await runOn(withList(base()));
    const h = hits[0]!;
    const d = value(
      decideHit(
        state,
        h,
        { decision: 'falschtreffer', exclusion: 'vorname', reason: 'anderer Vorname' },
        LIST,
        TODAY,
      ),
    );
    expect(withdrawSanctionDecision(d.state, d.decision.id, '', TODAY)).toEqual({
      ok: false,
      reason: 'bad-edit-reason',
    });
    expect(withdrawSanctionDecision(d.state, 'unbekannt|x', 'Grund ist da', TODAY)).toEqual({
      ok: false,
      reason: 'bad-id',
    });
    const w = value(withdrawSanctionDecision(d.state, d.decision.id, 'war voreilig', TODAY));
    expect(w.state.sanctions.decisions).toHaveLength(0);
    expect(hitStatus(w.state, h).status).toBe('offen');
    expect(w.state.logs.at(-1)!.kind).toBe('sanction-decision-withdrawn');
    expect((value(auditRecordOf(w.entry)) as { decision: { id: string } }).decision.id).toBe(
      d.decision.id,
    );
  });

  it('a full log refuses with too-large and changes nothing', async () => {
    const { state, hits } = await runOn(withList(base()));
    let logs = state.logs;
    const filler = { at: TODAY, kind: 'x', text: 'y' };
    const many = Array.from({ length: MAX_AUDIT_LOG - logs.length }, () => filler);
    logs = [...logs, ...many];
    const full = { ...state, logs };
    const r = decideHit(
      full,
      hits[0]!,
      { decision: 'zurueckgestellt', reason: 'Auszug angefordert' },
      LIST,
      TODAY,
    );
    expect(r).toEqual({ ok: false, reason: 'too-large' });
    expect(full.sanctions.decisions).toHaveLength(0);
    expect(appendAuditLog(full.logs, filler).ok).toBe(false);
  });
});

describe('stale: a decision counts only while party and entry are what they were', () => {
  it('a changed list entry (names or birth dates) or a changed party makes the hit open again; a changed source text does not', async () => {
    const s0 = withList(base([mandate({ id: '10001', name: 'Muster Holding GmbH' })]));
    const { state, hits } = await runOn(s0, [E('1', ['Muster Holding AG'], [], 'gesellschaft')]);
    const h = hits[0]!;
    const d = value(
      decideHit(
        state,
        h,
        { decision: 'falschtreffer', exclusion: 'unternehmen', reason: 'andere Gesellschaft' },
        LIST,
        TODAY,
      ),
    ).state;
    expect(hitStatus(d, h).status).toBe('falschtreffer');
    const again = async (entries: SanctionEntry[], s = d) => {
      const index = await buildSanctionIndex(entries, { yieldFn: tick });
      const run = await screenTargets(sanctionTargetsOf(s).targets, index, { yieldFn: tick });
      return run.hits[0] ? hitStatus(s, run.hits[0]).status : 'nohit';
    };
    expect(await again([E('1', ['Muster Holding AG'], [], 'gesellschaft')])).toBe('falschtreffer');
    expect(
      await again([
        { ...E('1', ['Muster Holding AG'], [], 'gesellschaft'), source: 'andere', program: 'X' },
      ]),
    ).toBe('falschtreffer');
    expect(
      await again([E('1', ['Muster Holding AG', 'Muster Holding Alias'], [], 'gesellschaft')]),
    ).toBe('veraltet');
    expect(await again([E('1', ['Muster Holding AG'], ['1990'], 'gesellschaft')])).toBe('veraltet');
    // the party is renamed (same key, another fingerprint): the old decision is stale
    const renamed = {
      ...d,
      mandates: [mandate({ id: '10001', name: 'Muster Holding Gesellschaft mbH' })],
    };
    expect(await again([E('1', ['Muster Holding AG'], [], 'gesellschaft')], renamed)).toBe(
      'veraltet',
    );
  });
});

describe('freshness, tasks and the yearly audit', () => {
  it('sanctionStatus: no list, no run, new party, old list, replaced list, fresh', async () => {
    const s0 = base();
    const t = sanctionTargetsOf(s0).targets;
    expect(t).toHaveLength(2);
    const st = (s: AppState, today = TODAY) =>
      [...sanctionStatus(s, t, today).values()].map((f) => `${f.status}:${f.reason}`);
    expect(st(s0)).toEqual(['nicht-geprueft:liste-fehlt', 'nicht-geprueft:liste-fehlt']);
    const s1 = withList(s0);
    expect(st(s1)).toEqual(['nicht-geprueft:kein-lauf', 'nicht-geprueft:kein-lauf']);
    const { state: s2 } = await runOn(s1);
    expect(st(s2)).toEqual(['geprueft:null', 'geprueft:null']);
    const f = [...sanctionStatus(s2, t, TODAY).values()][0]!;
    expect(f).toMatchObject({ ranOn: TODAY, listDate: '2026-11-28' });
    // a new party
    const s3 = { ...s2, mandates: [...s2.mandates, mandate({ id: '10003', name: 'Neu GmbH' })] };
    const t3 = sanctionTargetsOf(s3).targets;
    expect([...sanctionStatus(s3, t3, TODAY).values()].map((x) => x.reason)).toEqual([
      null,
      null,
      'neu-oder-geaendert',
    ]);
    // the list gets old: the list date counts, the limit is SANCTION_LIST_MAX_AGE_DAYS
    const edge = addDays('2026-11-28', SANCTION_LIST_MAX_AGE_DAYS);
    expect(st(s2, edge)[0]).toBe('geprueft:null');
    expect(st(s2, addDays(edge, 1))[0]).toBe('veraltet:liste-alt');
    // another list recorded after the run
    const s4 = value(recordListSaved(s2, meta({ hash: HASH2 }), TODAY));
    expect(st(s4)[0]).toBe('veraltet:andere-liste');
    // a list without a date counts from the day it was loaded
    const noDate = withList(s0, meta({ listDate: null }));
    const { state: s5 } = await runOn(noDate, ENTRIES, meta({ listDate: null }));
    expect(st(s5, addDays(TODAY, SANCTION_LIST_MAX_AGE_DAYS + 1))[0]).toBe('veraltet:liste-alt');
  });

  it('sanctionDue and the task kind "sanctions" in taskList', async () => {
    const s0 = base();
    const due0 = sanctionDue(s0, TODAY);
    expect(due0).toMatchObject({ due: true, listMissing: true, targets: 2 });
    const kinds = (s: AppState, today = TODAY) =>
      value(taskList(s, today))
        .tasks.map((x) => x.kind)
        .filter((k) => k === 'sanctions');
    expect(kinds(s0)).toEqual(['sanctions']);
    // nothing to screen: nothing due
    expect(sanctionDue(emptyAppState(TODAY), TODAY).due).toBe(false);
    expect(kinds(emptyAppState(TODAY))).toEqual([]);
    // a clean fresh run with no hits: nothing due
    const clean = await runOn(withList(s0), [E('3', ['Weit Weg Name'])]);
    expect(clean.hits).toHaveLength(0);
    expect(sanctionDue(clean.state, TODAY).due).toBe(false);
    expect(kinds(clean.state)).toEqual([]);
    // eight days later the list is old
    const later = addDays(TODAY, 8);
    expect(sanctionDue(clean.state, later)).toMatchObject({ due: true, listOld: true });
    expect(kinds(clean.state, later)).toEqual(['sanctions']);
    // open hits keep it due; deciding "falschtreffer" ends it, "zurückgestellt" does not
    const hit = await runOn(withList(s0));
    expect(sanctionDue(hit.state, TODAY)).toMatchObject({ due: true, openHits: hit.hits.length });
    let st = hit.state;
    for (const h of hit.hits)
      st = value(
        decideHit(
          st,
          h,
          {
            decision: 'falschtreffer',
            exclusion: 'unternehmen',
            reason: 'andere Gesellschaft',
            redConfirmed: true,
          },
          LIST,
          TODAY,
        ),
      ).state;
    expect(sanctionDue(st, TODAY).due).toBe(false);
    let st2 = hit.state;
    for (const h of hit.hits)
      st2 = value(
        decideHit(st2, h, { decision: 'zurueckgestellt', reason: 'noch offen' }, LIST, TODAY),
      ).state;
    expect(sanctionDue(st2, TODAY)).toMatchObject({ due: true, deferredHits: hit.hits.length });
  });

  it('open, deferred and confirmed hits make the yearly audit "not clean"; decided false hits do not', async () => {
    const mandates = [mandate({ id: '10001', name: 'Muster Holding GmbH' })];
    const s0 = withList(base(mandates));
    const { state, hits } = await runOn(s0, [E('1', ['Muster Holding AG'], [], 'gesellschaft')]);
    expect(hits).toHaveLength(1);
    const exc = (s: AppState) => auditExceptions(s.mandates, TODAY, s.riskGroups);
    const reasons = (s: AppState) => {
      const e = exc(s);
      const out: Record<string, string> = {};
      for (const l of AUDIT_LISTS)
        for (const m of e[l]) out[auditKey(l, m.id)] = 'bewusst so gelassen';
      return out;
    };
    const cleanOf = (s: AppState) => value(closeAudit(s, TODAY, exc(s), reasons(s), TODAY)).clean;
    expect(sanctionBlocking(state.sanctions)).toBe(1);
    expect(cleanOf(state)).toBe(false);
    const closed = value(closeAudit(state, TODAY, exc(state), reasons(state), TODAY));
    expect(
      (value(auditRecordOf(closed.entries[0]!)) as { openSanctionHits: number }).openSanctionHits,
    ).toBe(1);
    const decide = (s: AppState, req: Parameters<typeof decideHit>[2]) =>
      value(decideHit(s, hits[0]!, req, LIST, TODAY)).state;
    expect(cleanOf(decide(state, { decision: 'zurueckgestellt', reason: 'noch offen' }))).toBe(
      false,
    );
    expect(
      cleanOf(decide(state, { decision: 'bestaetigt', reason: 'Identitaet bestaetigt' })),
    ).toBe(false);
    const fine = decide(state, {
      decision: 'falschtreffer',
      exclusion: 'unternehmen',
      reason: 'andere Gesellschaft',
    });
    expect(sanctionBlocking(fine.sanctions)).toBe(0);
    expect(auditReport(fine, TODAY).ok).toBe(true);
    // the report agrees
    const rep = (s: AppState) =>
      (value(auditReport(s, TODAY)) as unknown as { data: { clean: boolean } }).data.clean;
    expect(rep(state)).toBe(false);
    // a run with more hits than may be stored counts every hit as open
    expect(
      openSanctionCounts({
        ...state.sanctions,
        lastRun: { ...state.sanctions.lastRun!, hits: null },
      }),
    ).toMatchObject({ hitsUnknown: true, open: 1 });
  });

  it('recordRun refuses an incomplete run and a list that is not the recorded one; recordListRemoved keeps decisions and the run', async () => {
    const s = withList(base());
    const index = await buildSanctionIndex(ENTRIES, { yieldFn: tick });
    const flag = { aborted: true };
    const run = await screenTargets(sanctionTargetsOf(s).targets, index, {
      yieldFn: tick,
      signal: flag,
    });
    expect(run.complete).toBe(false);
    const input = { run, list: meta(), today: TODAY, notScreened: 0, resultHash: HASH };
    expect(recordRun(s, input)).toEqual({ ok: false, reason: 'bad-response' });
    const good = await screenTargets(sanctionTargetsOf(s).targets, index, { yieldFn: tick });
    expect(recordRun(s, { ...input, run: good, list: meta({ hash: HASH2 }) })).toEqual({
      ok: false,
      reason: 'stale-state',
    });
    const { state } = await runOn(s);
    const removed = value(recordListRemoved(state, TODAY));
    expect(removed.sanctions.list).toBeNull();
    expect(removed.sanctions.lastRun).not.toBeNull();
    expect(removed.logs.at(-1)!.kind).toBe('sanction-list-removed');
    expect(sanctionDue(removed, TODAY).listMissing).toBe(true);
  });

  it('the stored state round-trips with decisions and the run; a backup carries meta and decisions but no list; older stores load with an empty part', async () => {
    const { state, hits } = await runOn(withList(base()));
    const decided = value(
      decideHit(
        state,
        hits[0]!,
        { decision: 'falschtreffer', exclusion: 'sonstiges', reason: 'Freitext sonstiges' },
        LIST,
        TODAY,
      ),
    ).state;
    const store = new MemoryStore();
    value(await saveState(store, decided, { expectedGeneration: 'none' }));
    const l = value(await loadState(store))!;
    expect(l.state.sanctions).toEqual(decided.sanctions);
    const text = value(await exportBackup(decided));
    const back = value(await importBackup(text));
    expect(back.sanctions).toEqual(decided.sanctions);
    expect(diffStates(decided, back).identical).toBe(true);
    expect(text).not.toContain('Weit Weg Name'); // no list entries in a backup
    expect(Object.keys(JSON.parse(text).parts)).toContain('sanctions');
    // a backup and a stored generation of the seventh layout (no 'sanctions') still load
    const doc = JSON.parse(text);
    delete doc.parts.sanctions;
    const lines = [doc.format, '1', doc.createdOn];
    const { PART_NAMES, sha256Hex } = await import('../src/logic/index.ts');
    for (const n of PART_NAMES)
      if (n in doc.parts)
        lines.push(`${n}:${doc.parts[n].length}:${await sha256Hex(doc.parts[n])}`);
    doc.checksum = await sha256Hex(lines.join('\n'));
    const old = value(await importBackup(JSON.stringify(doc)));
    expect(old.sanctions).toEqual({ list: null, decisions: [], lastRun: null });
    // the diff counts changes of the part
    expect(diffStates(decided, old).sanctions.removed).toBeGreaterThan(0);
  });

  it('the reader refuses a tampered decision: wrong id, red false hit without the confirmation, bad exclusion, duplicate id, long reason', async () => {
    const { state, hits } = await runOn(withList(base()));
    const d = value(
      decideHit(
        state,
        hits[0]!,
        {
          decision: 'falschtreffer',
          exclusion: 'vorname',
          reason: 'anderer Vorname',
          redConfirmed: true,
        },
        LIST,
        TODAY,
      ),
    ).state;
    const { serializeSanctions, parseSanctions } = await import('../src/logic/index.ts');
    const doc = JSON.parse(serializeSanctions(d.sanctions));
    const code = (mut: (x: typeof doc) => void) => {
      const c = structuredClone(doc);
      mut(c);
      const r = parseSanctions(JSON.stringify(c));
      return r.ok ? 'ok' : r.reason;
    };
    expect(code(() => {})).toBe('ok');
    expect(code((c) => (c.decisions[0].id = 'x|y'))).toBe('bad-sanction-decision');
    expect(code((c) => (c.decisions[0].exclusion = 'quatsch'))).toBe('bad-sanction-decision');
    expect(code((c) => (c.decisions[0].exclusion = null))).toBe('bad-sanction-decision');
    expect(code((c) => (c.decisions[0].decision = 'bestaetigt'))).toBe('bad-sanction-decision');
    expect(code((c) => (c.decisions[0].reason = 'x'.repeat(601)))).toBe('bad-sanction-decision');
    expect(code((c) => ((c.decisions[0].cls = 'rot'), (c.decisions[0].redConfirmed = false)))).toBe(
      'bad-sanction-decision',
    );
    expect(code((c) => c.decisions.push(structuredClone(c.decisions[0])))).toBe('duplicate-id');
    expect(code((c) => (c.decisions[0].snapshot.entry.names = Array(30).fill('n')))).toBe(
      'bad-sanction-decision',
    );
    expect(code((c) => (c.decisions[0].similarity = 2))).toBe('bad-sanction-decision');
  });
});
