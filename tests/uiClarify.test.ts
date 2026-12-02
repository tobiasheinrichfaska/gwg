import {
  MAX_AUDIT_LOG,
  MemoryStore,
  applyClarifyAction,
  auditRecordOf,
  decide,
  emptyAppState,
  loadState,
  ok as okR,
  previewClarifyAction,
  type AppState,
  type ClarifyAction,
  type DocumentStore,
  type Relation,
  type Result,
} from '../src/logic/index.ts';
import { AppController, type StoreOpening } from '../src/ui/state/controller.ts';
import {
  DEFAULT_CLARIFY_QUERY,
  OPEN_REASONS,
  cardOf,
  clarifyView,
  pageCount,
  pageOf,
  partyView,
  queryEntries,
  staleViews,
  type ClarifyView,
} from '../src/ui/viewmodel/clarifyList.ts';
import {
  needsConfirmation,
  previewAction,
  reasonOk,
  saveAction,
} from '../src/ui/viewmodel/clarifyFlow.ts';
import {
  applyToState,
  importSnapshot,
  previewMerge,
  relationsView,
  runImport,
} from '../src/ui/viewmodel/importFlow.ts';
import { holding, person, rel, snapshotWith, stateWith } from './clarifyHelpers.ts';
import { TODAY, value } from './storeHelpers.ts';

const start = async (initial: AppState | null = null, store: DocumentStore = new MemoryStore()) => {
  let day = TODAY;
  const c = new AppController(
    (): Promise<Result<StoreOpening>> => Promise.resolve(okR({ store, swept: 0 })),
    () => day,
  );
  await c.start();
  if (initial) value(await c.commit(initial));
  return {
    c,
    store,
    setDay: (d: string) => (day = d),
    state: () => c.getSnapshot().state!,
  };
};
const view = (s: AppState): ClarifyView => clarifyView(s, TODAY)!;
const R = 'Weil kein Bezug zur Mandantschaft besteht';

describe('clarifyView', () => {
  it('no snapshot -> null', () => {
    expect(clarifyView(emptyAppState(TODAY), TODAY)).toBeNull();
  });

  it('counts the holding example: core role accepted, three open', () => {
    const h = holding();
    const v = view(stateWith(h.snapshot));
    expect(v.counts).toMatchObject({ relations: 4, parties: 5, open: 3, accepted: 1, targets: 5 });
    expect(v.byReason['unbekannte-rolle']).toBe(3);
    expect(v.groups.map((g) => g.kind).sort()).toEqual(['ehemann', 'prokurist', 'sohn']);
    expect(v.groups.find((g) => g.kind === 'prokurist')!.caution).toBe(true);
    expect(v.groups.find((g) => g.kind === 'ehemann')!.caution).toBe(false);
    expect(v.ageDays).toBe(0);
  });

  it('every open reason shows up with its count and its card', () => {
    const h = holding();
    const lone = person('Ohne', 'Angaben');
    const twin = person('Zwilling', 'Zed');
    const dir = {
      ...rel(h.hans, h.max, 'Gesetzlicher Vertreter'),
      directionUnclear: true as const,
    };
    const self = rel(h.max, h.max, 'Freund');
    const missing = rel('name:fehlt||', h.max, 'Freund');
    const amb = rel(twin, h.max, 'Nachbar');
    const snap = snapshotWith(
      [...h.parties, lone, twin],
      [...h.relations, dir, self, missing, amb, rel(h.paul, h.erika, 'Onkel')],
      { ambiguous: [twin.key] },
    );
    // a stale decision (person renamed), an unconfirmed one and a rule without acknowledgement
    const onkel = snap.relations.at(-1)!;
    const stale = value(
      decide(
        onkel,
        'nicht-relevant',
        undefined,
        TODAY,
        'x',
        snap.parties,
        undefined,
        true,
        snap.relations,
      ),
    );
    const staleDec = { ...stale, fingerprint: stale.fingerprint + 'x' };
    const unconf = value(
      decide(
        h.relations[3]!,
        'nicht-relevant',
        undefined,
        TODAY,
        'x',
        snap.parties,
        undefined,
        true,
        snap.relations,
      ),
    );
    delete (unconf as { confirmed?: boolean }).confirmed;
    const state = stateWith(snap, {
      decisions: {
        decisions: [staleDec, unconf],
        rules: [{ kind: 'sohn', relevance: 'nicht-relevant', decidedOn: TODAY, confirmed: false }],
        acknowledged: [],
        acknowledgeLogs: [],
      },
    });
    const v = view(state);
    expect(v.byReason).toMatchObject({
      'unbekannte-rolle': 1, // Ehemann
      veraltet: 1,
      'umfeld-unbekannt': 1, // Sohn by rule, never acknowledged
      'mehrdeutige-person': 1,
      'richtung-unklar': 1,
      unbestaetigt: 1,
      selbstbeziehung: 1,
      'unbekannte-person': 1,
    });
    expect(v.byReason['umfeld-geaendert']).toBe(0);
    for (const r of OPEN_REASONS.filter((x) => x !== 'umfeld-geaendert')) {
      const e = queryEntries(v, { ...DEFAULT_CLARIFY_QUERY, reason: r });
      expect(e.length).toBe(v.byReason[r]);
      const card = cardOf(v, e[0]!);
      expect(card.entry.reason).toBe(r);
      const anyAction = Object.values(card.actions).some(Boolean);
      // cases the source must fix offer no decision at all
      if (
        ['mehrdeutige-person', 'richtung-unklar', 'selbstbeziehung', 'unbekannte-person'].includes(
          r,
        )
      )
        expect(anyAction).toBe(false);
      else expect(anyAction).toBe(true);
    }
    // the stale decision stands next to its card and in the stale list
    const veraltet = cardOf(
      v,
      queryEntries(v, { ...DEFAULT_CLARIFY_QUERY, reason: 'veraltet' })[0]!,
    );
    expect(veraltet.decision?.kind).toBe('onkel');
    expect(staleViews(v)).toHaveLength(1);
    expect(veraltet.actions.withdraw).toBe(true);
    // unbestaetigt: the card names the caution text
    expect(
      cardOf(v, queryEntries(v, { ...DEFAULT_CLARIFY_QUERY, reason: 'unbestaetigt' })[0]!).caution,
    ).toBe(true);
    // rule hit: acknowledging is offered, deciding too
    const hit = cardOf(
      v,
      queryEntries(v, { ...DEFAULT_CLARIFY_QUERY, reason: 'umfeld-unbekannt' })[0]!,
    );
    expect(hit.actions).toMatchObject({ acknowledge: true, relevant: true, rule: false });
  });

  it('cards name both parties with kind and mandates', () => {
    const h = holding();
    const v = view(stateWith(h.snapshot));
    const e = queryEntries(v, { ...DEFAULT_CLARIFY_QUERY, search: 'ehemann' });
    expect(e).toHaveLength(1);
    const c = cardOf(v, e[0]!);
    expect(c.from).toMatchObject({ name: 'Erika Beispiel', kind: 'person', known: true });
    expect(c.to).toMatchObject({ name: 'Max Beispiel', kind: 'person' });
    // Erika hangs on the mandate over Max (Gesellschafter)
    expect(c.from.mandates).toEqual(['10001']);
    expect(partyView(v, h.mandate.key)).toMatchObject({
      kind: 'gesellschaft',
      mandates: ['10001'],
    });
    expect(partyView(v, 'name:unbekannt').known).toBe(false);
  });

  it('lists: search, list switch, paging', () => {
    const h = holding();
    const many = Array.from({ length: 45 }, (_, i) => person('Name', `V${i}`, '1980'));
    const snap = snapshotWith(
      [...h.parties, ...many],
      [...h.relations, ...many.map((m) => rel(m, h.max, 'Bekannter'))],
    );
    const v = view(stateWith(snap));
    const all = queryEntries(v, DEFAULT_CLARIFY_QUERY);
    expect(all).toHaveLength(48);
    expect(pageCount(all.length)).toBe(3);
    expect(pageOf(all, 0)).toHaveLength(20);
    expect(pageOf(all, 2)).toHaveLength(8);
    expect(pageOf(all, 99)).toHaveLength(8); // clamped
    expect(queryEntries(v, { ...DEFAULT_CLARIFY_QUERY, search: 'v7' })).toHaveLength(1);
    expect(queryEntries(v, { ...DEFAULT_CLARIFY_QUERY, list: 'angenommen' })).toHaveLength(1);
    expect(queryEntries(v, { ...DEFAULT_CLARIFY_QUERY, list: 'entschieden' })).toHaveLength(0);
    expect(view(stateWith(snap)).groups[0]).toMatchObject({ kind: 'bekannter', count: 45 });
  });

  it('100 000 relations: view, first page and search under 3 seconds', () => {
    const h = holding();
    const people = Array.from({ length: 50_000 }, (_, i) => person('Muster', `P${i}`, '1980'));
    const rels: Relation[] = [];
    for (let i = 0; i < 100_000; i++)
      rels.push(
        rel(
          people[i % 50_000]!,
          i % 3 === 0 ? h.mandate : people[(i * 7 + 1) % 50_000]!,
          ['Nachbar', 'Freund', 'Kind', 'Ehemann'][i % 4]!,
        ),
      );
    const state = stateWith(snapshotWith([...h.parties, ...people], rels));
    const t0 = performance.now();
    const v = clarifyView(state, TODAY)!;
    const viewMs = performance.now() - t0;
    const t1 = performance.now();
    const e = queryEntries(v, { ...DEFAULT_CLARIFY_QUERY, search: 'p4999' });
    const cards = pageOf(queryEntries(v, DEFAULT_CLARIFY_QUERY), 0).map((x) => cardOf(v, x));
    const queryMs = performance.now() - t1;
    expect(v.counts.relations).toBe(100_000);
    expect(e.length).toBeGreaterThan(0);
    expect(cards).toHaveLength(20);
    expect(viewMs).toBeLessThan(3000); // resolve + screening of the whole stand, once per change of the state
    expect(queryMs).toBeLessThan(1500);
  }, 30_000);
});

describe('actions through the controller', () => {
  const rel1 = (h: ReturnType<typeof holding>, kind: string) =>
    h.relations.find((r) => r.kind === kind)!;

  it('nicht relevant: saved, reloaded, the relation is ignored, the person is not screened any more', async () => {
    const h = holding();
    const t = await start(stateWith(h.snapshot));
    const ehemann = rel1(h, 'Ehemann');
    const pre = previewAction(
      t.state(),
      view(t.state()),
      { kind: 'nicht-relevant', relation: ehemann, confirmed: false },
      TODAY,
    );
    expect(pre.ok && pre.effect.notScreenedAnymore.map((x) => x.name)).toEqual(['Erika Beispiel']);
    expect(pre.ok && pre.effect.open).toEqual({ before: 3, after: 2 });
    const saved = value(
      await saveAction(t.c, { kind: 'nicht-relevant', relation: ehemann, confirmed: false }, R),
    );
    expect(saved.info.generation).toBeGreaterThan(1);
    // new controller on the same store = reload
    const again = await start(null, t.store);
    const s = again.state();
    expect(s.decisions.decisions).toHaveLength(1);
    expect(s.decisions.decisions[0]).toMatchObject({
      kind: 'ehemann',
      relevance: 'nicht-relevant',
      reason: R,
    });
    const v = view(s);
    expect(v.counts).toMatchObject({ open: 2, ignoredByDecision: 1 });
    expect(v.clarification.onlyIgnored).toEqual([h.erika.key]);
    expect(v.clarification.screening.targets.map((x) => x.key)).not.toContain(h.erika.key);
    // the entry
    const e = s.logs.at(-1)!;
    expect(e.kind).toBe('decision-made');
    const rec = auditRecordOf(e) as {
      ok: true;
      value: { decision: { kind: string }; reason: string };
    };
    expect(rec.value.decision.kind).toBe('ehemann');
    expect(rec.value.reason).toBe(R);
  });

  it('a caution text needs the confirmation; without it nothing is stored', async () => {
    const h = holding();
    const t = await start(stateWith(h.snapshot));
    const prok = rel1(h, 'Prokurist');
    const a: ClarifyAction = { kind: 'nicht-relevant', relation: prok, confirmed: false };
    expect(needsConfirmation(a)).toBe(true);
    expect(
      needsConfirmation({ kind: 'nicht-relevant', relation: rel1(h, 'Sohn'), confirmed: false }),
    ).toBe(false);
    expect(await saveAction(t.c, a, R)).toEqual({ ok: false, reason: 'needs-confirmation' });
    expect(t.state().decisions.decisions).toHaveLength(0);
    expect(t.state().logs).toHaveLength(0);
    value(await saveAction(t.c, { ...a, confirmed: true }, R));
    expect(t.state().decisions.decisions[0]).toMatchObject({ kind: 'prokurist', confirmed: true });
    // a rule on the caution text as well
    expect(await saveAction(t.c, { kind: 'rule', text: 'Prokurist', confirmed: false }, R)).toEqual(
      { ok: false, reason: 'needs-confirmation' },
    );
  });

  it('a reason is required for every action', async () => {
    const h = holding();
    const t = await start(stateWith(h.snapshot));
    const a: ClarifyAction = {
      kind: 'nicht-relevant',
      relation: rel1(h, 'Sohn'),
      confirmed: false,
    };
    for (const bad of ['', '  ', 'ab', '..', 'x‮y', 'a'.repeat(501)]) {
      expect(reasonOk(bad)).toBe(false);
      expect(await saveAction(t.c, a, bad)).toEqual({ ok: false, reason: 'bad-edit-reason' });
    }
    expect(t.state().logs).toHaveLength(0);
  });

  it('relevant needs a role from the list and keeps the persons in the screening', async () => {
    const h = holding();
    const t = await start(stateWith(h.snapshot));
    value(
      await saveAction(
        t.c,
        { kind: 'relevant', relation: rel1(h, 'Prokurist'), asRole: 'gesetzlicher-vertreter' },
        R,
      ),
    );
    const v = view(t.state());
    expect(v.counts).toMatchObject({ open: 2, accepted: 2 });
    const acc = queryEntries(v, { ...DEFAULT_CLARIFY_QUERY, list: 'angenommen' });
    expect(acc.map((x) => x.status).sort()).toEqual(['accepted-decision', 'accepted-role']);
    expect(
      await saveAction(
        t.c,
        { kind: 'relevant', relation: rel1(h, 'Sohn'), asRole: 'koenig' as never },
        R,
      ),
    ).toMatchObject({ ok: false });
    // a core role text cannot be decided
    expect(
      await saveAction(
        t.c,
        { kind: 'relevant', relation: rel1(h, 'Gesellschafter'), asRole: 'gesellschafter' },
        R,
      ),
    ).toEqual({ ok: false, reason: 'bad-decision' });
  });

  it('withdraw: the relation is open again, the entry holds the removed decision', async () => {
    const h = holding();
    const t = await start(stateWith(h.snapshot));
    const a: ClarifyAction = {
      kind: 'nicht-relevant',
      relation: rel1(h, 'Sohn'),
      confirmed: false,
    };
    value(await saveAction(t.c, a, R));
    expect(view(t.state()).counts.open).toBe(2);
    const w = value(
      await saveAction(
        t.c,
        { kind: 'withdraw', relation: { ...rel1(h, 'Sohn'), kind: 'sohn' } },
        'Doch relevant, Rückfrage',
      ),
    );
    expect(w.outcome.entry.kind).toBe('decision-withdrawn');
    expect(t.state().decisions.decisions).toHaveLength(0);
    expect(view(t.state()).counts.open).toBe(3);
    expect(
      await saveAction(t.c, { kind: 'withdraw', relation: rel1(h, 'Sohn') }, 'nochmal'),
    ).toEqual({ ok: false, reason: 'bad-decision' });
    const rec = auditRecordOf(w.outcome.entry) as {
      ok: true;
      value: { reason: string; removed: { kind: string } };
    };
    expect(rec.value).toMatchObject({
      reason: 'Doch relevant, Rückfrage',
      removed: { kind: 'sohn' },
    });
  });

  it('rule: hides all relations of the text, acknowledges them once, collective log stored', async () => {
    const h = holding();
    const kids = [
      person('Beispiel', 'Anna', '2003-01-01'),
      person('Beispiel', 'Ben', '2005-02-02'),
    ];
    const snap = snapshotWith(
      [...h.parties, ...kids],
      [...h.relations, ...kids.map((k) => rel(k, h.max, 'Sohn'))],
      { mandateParties: h.snapshot.mandateParties },
    );
    const t = await start(stateWith(snap));
    const sohn = snap.relations.find((r) => r.kind === 'Sohn')!;
    const pre = value(
      previewClarifyAction(t.state(), { kind: 'rule', text: 'Sohn', confirmed: false }, TODAY),
    );
    expect(pre.effect).toMatchObject({ acknowledged: 3, open: { before: 5, after: 2 } });
    expect(pre.effect.notScreenedAnymore.map((x) => x.name).sort()).toEqual([
      'Anna Beispiel',
      'Ben Beispiel',
      'Paul Beispiel',
    ]);
    const saved = value(await saveAction(t.c, { kind: 'rule', text: 'Sohn', confirmed: false }, R));
    expect(saved.outcome.acknowledged).toBe(3);
    const d = t.state().decisions;
    expect(d.rules).toHaveLength(1);
    expect(d.acknowledged).toHaveLength(3);
    expect(d.acknowledgeLogs).toEqual([{ decidedOn: TODAY, reason: R, count: 3, kinds: ['sohn'] }]);
    const v = view(t.state());
    expect(v.counts).toMatchObject({ ignoredByRule: 3, open: 2 });
    expect(v.clarification.resolved.ruleCounts['sohn']).toBe(3);
    expect(saved.outcome.entry.kind).toBe('rule-made');
    // reload keeps everything
    const again = await start(null, t.store);
    expect(view(again.state()).counts.ignoredByRule).toBe(3);
    // a second rule for the same text is refused, a rule for a core role too
    expect(await saveAction(t.c, { kind: 'rule', text: 'sohn', confirmed: false }, R)).toEqual({
      ok: false,
      reason: 'duplicate-id',
    });
    expect(
      await saveAction(t.c, { kind: 'rule', text: 'Gesellschafter', confirmed: false }, R),
    ).toEqual({ ok: false, reason: 'core-role-rule' });
    expect(sohn.kind).toBe('Sohn');
  });

  it('environment rule: a new relation of a party reopens decision and rule hit; acknowledging closes the hit again', async () => {
    const h = holding();
    const t = await start(stateWith(h.snapshot));
    value(
      await saveAction(
        t.c,
        { kind: 'nicht-relevant', relation: rel1(h, 'Ehemann'), confirmed: false },
        R,
      ),
    );
    value(await saveAction(t.c, { kind: 'rule', text: 'Sohn', confirmed: false }, R));
    expect(view(t.state()).counts.open).toBe(1);
    // the next import brings a new relation at Max (same persons)
    const neffe = person('Beispiel', 'Nils', '2010-01-01');
    const next = snapshotWith([...h.parties, neffe], [...h.relations, rel(neffe, h.max, 'Neffe')], {
      mandateParties: h.snapshot.mandateParties,
    });
    const reopened = value(
      applyToState(
        t.state(),
        previewMerge(
          t.state(),
          {
            mandates: [],
            persons: [],
            rejected: [],
            duplicates: [],
            empty: true,
            incomplete: false,
          } as never,
          'nur-aktive',
        ),
        'befunde',
        TODAY,
      ),
    );
    expect(reopened).toBeTruthy();
    value(await t.c.commitChecked((cur) => okR({ ...cur, clarification: next })));
    const v = view(t.state());
    expect(v.byReason['umfeld-geaendert']).toBe(2); // Ehemann decision (Max changed) and Sohn rule hit
    const hit = queryEntries(v, { ...DEFAULT_CLARIFY_QUERY, reason: 'umfeld-geaendert' }).map((e) =>
      cardOf(v, e),
    );
    const sohnCard = hit.find((c) => c.kindNorm === 'sohn')!;
    expect(sohnCard.actions.acknowledge).toBe(true);
    const ehe = hit.find((c) => c.kindNorm === 'ehemann')!;
    expect(ehe.actions.acknowledge).toBe(false); // a decision is decided again, not acknowledged
    expect(ehe.actions.nichtRelevant).toBe(true);
    value(
      await saveAction(
        t.c,
        { kind: 'acknowledge', relation: sohnCard.entry.relation },
        'Umfeld angesehen, weiter nicht relevant',
      ),
    );
    expect(t.state().logs.at(-1)!.kind).toBe('acknowledged');
    expect(view(t.state()).byReason['umfeld-geaendert']).toBe(1);
    // decide the Ehemann relation again
    value(
      await saveAction(
        t.c,
        { kind: 'nicht-relevant', relation: rel1(h, 'Ehemann'), confirmed: false },
        'Erneut geprüft, kein Bezug',
      ),
    );
    expect(view(t.state()).byReason['umfeld-geaendert']).toBe(0);
    // an acknowledgement without a rule is refused
    expect(
      await saveAction(t.c, { kind: 'acknowledge', relation: rel(neffe, h.max, 'Neffe') }, R),
    ).toEqual({ ok: false, reason: 'bad-decision' });
  });

  it('a renamed person makes the decision stale in the next stand: the relation is open again, the old decision shown', async () => {
    const h = holding();
    const t = await start(stateWith(h.snapshot));
    value(
      await saveAction(
        t.c,
        { kind: 'nicht-relevant', relation: rel1(h, 'Ehemann'), confirmed: false },
        R,
      ),
    );
    const erika2 = person('Beispiel', 'Erika Maria', '1972-08-15');
    const snap2 = snapshotWith(
      [h.mandate, h.max, erika2, h.paul, h.hans],
      [
        rel(h.max, h.mandate, 'Gesellschafter'),
        rel(erika2, h.max, 'Ehemann'),
        rel(h.paul, h.max, 'Sohn'),
        rel(h.hans, h.mandate, 'Prokurist'),
      ],
    );
    value(await t.c.commitChecked((cur) => okR({ ...cur, clarification: snap2 })));
    const v = view(t.state());
    expect(v.byReason.veraltet).toBe(1);
    expect(v.clarification.resolved.stale[0]).toMatchObject({ why: 'person-fehlt' });
    const card = cardOf(v, queryEntries(v, { ...DEFAULT_CLARIFY_QUERY, reason: 'veraltet' })[0]!);
    expect(card.actions).toMatchObject({ nichtRelevant: true, withdraw: false });
    expect(staleViews(v)[0]!.stale.decision.kind).toBe('ehemann');
    // the old decision is removed by an explicit withdrawal
    value(
      await saveAction(
        t.c,
        { kind: 'withdraw', relation: staleViews(v)[0]!.stale.decision },
        'Person umbenannt, neu entscheiden',
      ),
    );
    expect(t.state().decisions.decisions).toHaveLength(0);
  });

  it('a full log refuses without partial application', async () => {
    const h = holding();
    const logs = Array.from({ length: MAX_AUDIT_LOG }, () => ({
      at: TODAY,
      kind: 'import',
      text: 'x',
    }));
    const state = stateWith(h.snapshot, { logs });
    for (const a of [
      { kind: 'nicht-relevant', relation: rel1(h, 'Sohn'), confirmed: false },
      { kind: 'rule', text: 'Sohn', confirmed: false },
    ] as ClarifyAction[])
      expect(applyClarifyAction(state, a, TODAY, R)).toEqual({ ok: false, reason: 'too-large' });
    expect(state.decisions.decisions).toHaveLength(0);
  });

  it('no snapshot: every action answers bad-response', () => {
    const s = emptyAppState(TODAY);
    expect(applyClarifyAction(s, { kind: 'rule', text: 'x', confirmed: false }, TODAY, R)).toEqual({
      ok: false,
      reason: 'bad-response',
    });
  });

  it('a relation that is not stored cannot be decided', async () => {
    const h = holding();
    const t = await start(stateWith(h.snapshot));
    expect(
      await saveAction(
        t.c,
        { kind: 'nicht-relevant', relation: rel(h.max, h.paul, 'Cousin'), confirmed: false },
        R,
      ),
    ).toEqual({ ok: false, reason: 'bad-decision' });
  });
});

describe('import with a persons file replaces the stored relations atomically', () => {
  const MANDATES =
    'Mandantennummer;Name;Rechtsform;Status;Mandatsende\n10001;Muster Holding GmbH;GmbH;aktiv;\n';
  const PERSONS = (...rows: string[]) =>
    ['Mandantennummer;Rolle;Name;Vorname;Geburtsdatum', ...rows].join('\n');
  const enc = (s: string) => new TextEncoder().encode(s);
  const runOf = (state: AppState, persons: string | null) => {
    const r = runImport(
      {
        mandates: enc(MANDATES),
        persons: persons === null ? null : enc(persons),
        encoding: 'utf-8',
        separator: 'auto',
      },
      state,
    );
    if (!r.ok) throw new Error(JSON.stringify(r.error));
    return r.value;
  };

  it('snapshot from CSV, merge and snapshot in one saved state, log entry, kept without a persons file', async () => {
    const t = await start(emptyAppState(TODAY));
    const run = runOf(
      t.state(),
      PERSONS(
        '10001;Gesellschafter;Beispiel;Max;1970-03-04',
        '10001;Ehemann;Beispiel;Erika;1972-08-15',
        '10001;Prokurist;Muster;Hans;1965-01-01',
      ),
    );
    expect(run.result.relations).toHaveLength(3);
    const rv = relationsView(t.state(), run, TODAY);
    expect(rv).toMatchObject({
      kind: 'replace',
      preview: { before: null, after: { relations: 3, open: 2 } },
    });
    const sn = value(importSnapshot(run, TODAY));
    const merge = previewMerge(t.state(), run.result, 'nur-aktive');
    const { applyImport } = await import('../src/ui/viewmodel/importFlow.ts');
    value(await applyImport(t.c, merge, 'uebernehmen', sn));
    const s = t.state();
    expect(s.mandates).toHaveLength(1);
    expect(s.clarification!.relations).toHaveLength(3);
    expect(s.logs.map((e) => e.kind)).toEqual(['import-merge', 'relations-replaced']);
    expect(view(s).counts).toMatchObject({ open: 2, accepted: 1 });
    // decide, then an import WITHOUT persons file: the relations stay, the decision stays
    value(
      await saveAction(
        t.c,
        {
          kind: 'nicht-relevant',
          relation: s.clarification!.relations.find((r) => r.kind === 'Ehemann')!,
          confirmed: false,
        },
        R,
      ),
    );
    const run2 = runOf(t.state(), null);
    // round 32: without a persons file the relations stay, the questions and rejected rows are updated
    expect(relationsView(t.state(), run2, TODAY)).toMatchObject({ kind: 'update' });
    expect(value(importSnapshot(run2, TODAY))).toBeNull();
    value(await applyImportOf(t, run2));
    expect(t.state().clarification!.relations).toHaveLength(3);
    expect(t.state().decisions.decisions).toHaveLength(1);
    // with a persons file again: replaced, the decision is checked against the new stand (Erika renamed -> stale)
    const run3 = runOf(
      t.state(),
      PERSONS(
        '10001;Gesellschafter;Beispiel;Max;1970-03-04',
        '10001;Ehemann;Beispiel;Erika Maria;1972-08-15',
      ),
    );
    const rv3 = relationsView(t.state(), run3, TODAY);
    expect(rv3).toMatchObject({
      kind: 'replace',
      preview: { before: { relations: 3 }, after: { relations: 2, stale: 1 } },
    });
    value(await applyImportOf(t, run3, true));
    expect(view(t.state()).counts.staleDecisions).toBe(1);
    expect(view(t.state()).byReason.veraltet).toBe(1);
  });

  async function applyImportOf(
    t: Awaited<ReturnType<typeof start>>,
    run: ReturnType<typeof runOf>,
    withSnapshot = false,
  ) {
    const { applyImport } = await import('../src/ui/viewmodel/importFlow.ts');
    const merge = previewMerge(t.state(), run.result, 'nur-aktive');
    return applyImport(
      t.c,
      merge,
      'uebernehmen',
      withSnapshot ? value(importSnapshot(run, TODAY)) : null,
    );
  }

  it('a full log refuses: mandates AND snapshot stay as they were', async () => {
    const logs = Array.from({ length: MAX_AUDIT_LOG - 1 }, () => ({
      at: TODAY,
      kind: 'import',
      text: 'x',
    }));
    const t = await start({ ...emptyAppState(TODAY), logs });
    const run = runOf(t.state(), PERSONS('10001;Ehemann;Beispiel;Erika;1972-08-15'));
    const before = t.state();
    const { applyImport } = await import('../src/ui/viewmodel/importFlow.ts');
    const r = await applyImport(
      t.c,
      previewMerge(before, run.result, 'nur-aktive'),
      'uebernehmen',
      value(importSnapshot(run, TODAY)),
    );
    expect(r).toEqual({ ok: false, reason: 'too-large' });
    expect(t.state().mandates).toHaveLength(0);
    expect(t.state().clarification).toBeNull();
    const l = value(await loadState(t.store));
    expect(l!.state.mandates).toHaveLength(0);
  });

  it('a stale preview saves nothing (mandates and relations)', async () => {
    const t = await start(emptyAppState(TODAY));
    const run = runOf(t.state(), PERSONS('10001;Ehemann;Beispiel;Erika;1972-08-15'));
    const merge = previewMerge(t.state(), run.result, 'nur-aktive');
    value(
      await t.c.commit((cur) => ({
        ...cur,
        mandates: [{ ...run.result.mandates[0]!, id: '99999' }],
      })),
    );
    const { applyImport } = await import('../src/ui/viewmodel/importFlow.ts');
    expect(await applyImport(t.c, merge, 'uebernehmen', value(importSnapshot(run, TODAY)))).toEqual(
      { ok: false, reason: 'stale-state' },
    );
    expect(t.state().clarification).toBeNull();
  });
});
