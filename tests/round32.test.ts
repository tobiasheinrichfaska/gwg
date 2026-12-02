// Round 32 (browser audit of the clarification screen): parties that fall out of an import stay screening targets until confirmed gone,
// every stored mandate is a target, a mandates-only import updates questions and rejected rows, the affected parties of a form change.
import {
  MAX_AUDIT_LOG,
  applyClarificationSnapshot,
  applyClarifyAction,
  applyFormAction,
  applyMerge,
  auditRecordOf,
  clarifyState,
  dismissDropped,
  effectiveLegalForms,
  emptyAppState,
  importMandates,
  legalFormSet,
  mergeImport,
  parseClarification,
  previewSnapshotReplace,
  screeningTargetsReport,
  serializeClarification,
  snapshotOf,
  type AppState,
  type ClarificationSnapshot,
} from '../src/logic/index.ts';
import {
  applyToState,
  importSnapshotPlan,
  mergeCounts,
  previewMerge,
  relationsView,
  runImport,
} from '../src/ui/viewmodel/importFlow.ts';
import { company, snapshotWith, stateWith } from './clarifyHelpers.ts';
import { TODAY, rng, value } from './storeHelpers.ts';

const R = 'Weil die Person ausgeschieden ist';
const MH = 'Mandantennummer;Name;Rechtsform;Status;Mandatsende';
const PH = 'Mandantennummer;Rolle;Name;Vorname;Geburtsdatum';
const csv = (head: string, ...rows: string[]) => [head, ...rows].join('\n');

/** One import as the import page applies it: merge, then the snapshot (with or without relations), in one state. */
function importStep(
  state: AppState,
  mandates: string,
  persons: string | null,
  today = TODAY,
): AppState {
  const r = value(
    importMandates(mandates, {
      separator: ';',
      ...(persons !== null && { personsCsv: persons }),
      groups: state.riskGroups,
      forms: legalFormSet(state.legalFormBook),
    }),
  );
  const merge = mergeImport(
    state.mandates,
    r,
    state.riskGroups,
    effectiveLegalForms(state.legalFormBook),
    { scope: 'nur-aktive', generation: state.generation },
  );
  const merged = value(applyMerge(state, merge, today));
  const sn = value(snapshotOf(r, 'csv', today));
  return value(applyClarificationSnapshot(merged, sn, today, persons !== null));
}

const names = (s: AppState) => clarifyState(s)!.screening.targets.map((t) => t.name);
const target = (s: AppState, name: string) =>
  clarifyState(s)!.screening.targets.find((t) => t.name === name);

const M2 = csv(MH, '10001;Muster Holding GmbH;GmbH;aktiv;', '10002;Beispiel Bau GmbH;GmbH;aktiv;');
const P_BOTH = csv(
  PH,
  '10001;Gesellschafter;Beispiel;Karl;1960-02-02',
  '10002;Gesellschafter;Muster;Anna;1975-05-05',
);
const P_ANNA = csv(PH, '10002;Gesellschafter;Muster;Anna;1975-05-05');

describe('F1: a party that falls out of an import is carried as dropped, not forgotten', () => {
  const s1 = importStep(emptyAppState(TODAY), M2, P_BOTH);
  const s2 = importStep(s1, M2, P_ANNA, '2026-12-02');

  it('before: Karl is a confirmed target', () => {
    expect(target(s1, 'Karl Beispiel')?.status).toBe('bestaetigt');
  });

  it('after replacing: Karl stays a PROVISIONAL target "nicht mehr im Import", the mandate is still active', () => {
    const t = target(s2, 'Karl Beispiel');
    expect(t?.status).toBe('vorlaeufig');
    expect(clarifyState(s2)!.extras.dropped).toContain(t!.key);
    const d = s2.clarification!.dropped;
    expect(d).toHaveLength(1);
    expect(d[0]).toMatchObject({ since: '2026-12-02', mandates: ['10001'] });
    expect(d[0]!.relations).toEqual([
      {
        kind: 'Gesellschafter',
        other: 'Muster Holding GmbH',
        outgoing: true,
        role: 'gesellschafter',
      },
    ]);
    expect(s2.mandates.find((m) => m.id === '10001')?.active).toBe(true);
    // not in notScreened, not in onlyIgnored: it is a target
    expect(clarifyState(s2)!.onlyIgnored).toEqual([]);
    expect(clarifyState(s2)!.screening.notScreened).toEqual([]);
    expect(s2.logs.at(-1)).toMatchObject({ kind: 'relations-replaced' });
    expect(s2.logs.at(-1)!.data).toMatchObject({ dropped: 1, droppedAll: 1 });
  });

  it('the preview names the party, its mandate and its relations, and who is new', () => {
    const r = value(
      importMandates(M2, { separator: ';', personsCsv: P_ANNA, groups: s1.riskGroups }),
    );
    const sn = value(snapshotOf(r, 'csv', TODAY));
    const p = value(previewSnapshotReplace(s1, sn, { today: '2026-12-02' }));
    expect(p.plan.gone.map((g) => g.name)).toEqual(['Karl Beispiel']);
    expect(p.plan.gone[0]).toMatchObject({ kind: 'person', mandates: ['10001'] });
    expect(p.plan.gone[0]!.relations[0]).toMatchObject({ kind: 'Gesellschafter' });
    expect(p.plan.appeared).toEqual([]);
  });

  it('the screening file lists it as not in the import', () => {
    const f = value(screeningTargetsReport(s2, '2026-12-03')).data;
    const k = f.targets.find((t) => t.name === 'Karl Beispiel')!;
    expect(k.notInImportSince).toBe('2026-12-02');
    expect(f.counts.notInImport).toBe(1);
    expect(f.targets.find((t) => t.name === 'Anna Muster')!.notInImportSince).toBeNull();
  });

  it('a decision on a vanished relation stays visible as stale', () => {
    // Karl "Schwager" of Anna was decided not relevant, then Karl left the file: the decision is stale, shown by names in the preview
    const sA = importStep(
      emptyAppState(TODAY),
      M2,
      csv(
        PH,
        '10001;Gesellschafter;Beispiel;Karl;1960-02-02',
        '10001;Schwager;Beispiel;Karl;1960-02-02',
      ),
    );
    const rel = sA.clarification!.relations.find((x) => x.kind === 'Schwager')!;
    const decided = value(
      applyClarifyAction(sA, { kind: 'nicht-relevant', relation: rel, confirmed: true }, TODAY, R),
    ).state;
    const r = value(
      importMandates(M2, { separator: ';', personsCsv: P_ANNA, groups: sA.riskGroups }),
    );
    const p = value(
      previewSnapshotReplace(decided, value(snapshotOf(r, 'csv', TODAY)), { today: TODAY }),
    );
    expect(p.newlyStale.map((x) => x.kind)).toEqual(['schwager']);
    expect(p.newlyStale[0]!.from).toBe('Karl Beispiel');
  });

  it('dismissDropped: reason required, one log entry, removed, second time bad-id', () => {
    const key = s2.clarification!.dropped[0]!.key;
    expect(dismissDropped(s2, key, TODAY, '')).toEqual({ ok: false, reason: 'bad-edit-reason' });
    expect(dismissDropped(s2, key, 'x', R)).toEqual({ ok: false, reason: 'bad-date' });
    const d = value(dismissDropped(s2, key, '2026-12-04', R));
    expect(d.state.clarification!.dropped).toEqual([]);
    expect(d.state.logs).toHaveLength(s2.logs.length + 1);
    expect(d.entry).toMatchObject({ kind: 'party-dropped-dismissed', at: '2026-12-04' });
    const rec = value(auditRecordOf(d.entry)) as { reason: string; dropped: { key: string } };
    expect(rec.reason).toBe(R);
    expect(rec.dropped.key).toBe(key);
    expect(names(d.state)).not.toContain('Karl Beispiel');
    expect(dismissDropped(d.state, key, TODAY, R)).toEqual({ ok: false, reason: 'bad-id' });
    expect(s2.clarification!.dropped).toHaveLength(1); // pure
  });

  it('dismissDropped on a full log: too-large, nothing changes', () => {
    const key = s2.clarification!.dropped[0]!.key;
    const full = {
      ...s2,
      logs: Array.from({ length: MAX_AUDIT_LOG }, () => ({ at: TODAY, kind: 'import', text: 'x' })),
    };
    expect(dismissDropped(full, key, TODAY, R)).toEqual({ ok: false, reason: 'too-large' });
    expect(full.clarification!.dropped).toHaveLength(1);
  });

  it('shown again in a later import: the record is deleted automatically', () => {
    const s3 = importStep(s2, M2, P_BOTH, '2026-12-05');
    expect(s3.clarification!.dropped).toEqual([]);
    expect(target(s3, 'Karl Beispiel')?.status).toBe('bestaetigt');
    expect(s3.logs.at(-1)!.data).toMatchObject({ reappeared: 1 });
  });

  it('a dismissed party that returns is screened as an ordinary party again', () => {
    const key = s2.clarification!.dropped[0]!.key;
    const d = value(dismissDropped(s2, key, TODAY, R)).state;
    const s3 = importStep(d, M2, P_BOTH, '2026-12-05');
    expect(target(s3, 'Karl Beispiel')?.status).toBe('bestaetigt');
  });

  it('a party stays dropped over a mandates-only import', () => {
    const s3 = importStep(s2, M2, null, '2026-12-05');
    expect(s3.clarification!.dropped).toHaveLength(1);
    expect(target(s3, 'Karl Beispiel')?.status).toBe('vorlaeufig');
  });

  it('the stored format: round trip, old snapshots without dropped load, strict reader', () => {
    const text = serializeClarification(s2.clarification);
    expect(value(parseClarification(text))).toEqual(s2.clarification);
    const o = JSON.parse(text) as { snapshot: Record<string, unknown> };
    delete o.snapshot.dropped;
    const old = value(parseClarification(JSON.stringify(o)));
    expect(old!.dropped).toEqual([]);
    const bad = (mut: (d: Record<string, unknown>) => void) => {
      const x = JSON.parse(text) as { snapshot: { dropped: Record<string, unknown>[] } };
      mut(x.snapshot.dropped[0]!);
      return parseClarification(JSON.stringify(x));
    };
    expect(bad((d) => (d.extra = 1)).ok).toBe(false);
    expect(bad((d) => (d.since = '2026-13-45')).ok).toBe(false);
    expect(bad((d) => (d.relations = Array.from({ length: 11 }, () => d.relations))).ok).toBe(
      false,
    );
    expect(bad((d) => (d.key = '')).ok).toBe(false);
    expect(bad((d) => (d.identity = { kind: 'x' })).ok).toBe(false);
    const twice = JSON.parse(text) as { snapshot: { dropped: unknown[] } };
    twice.snapshot.dropped.push(twice.snapshot.dropped[0]);
    expect(parseClarification(JSON.stringify(twice))).toEqual({
      ok: false,
      reason: 'duplicate-id',
    });
    const inParties = JSON.parse(text) as {
      snapshot: { dropped: { key: string; identity: unknown }[]; parties: Record<string, unknown> };
    };
    inParties.snapshot.parties[inParties.snapshot.dropped[0]!.key] =
      inParties.snapshot.dropped[0]!.identity;
    expect(parseClarification(JSON.stringify(inParties))).toEqual({
      ok: false,
      reason: 'duplicate-id',
    });
    const proto = text.replace('"since"', '"__proto__":1,"since"');
    expect(parseClarification(proto).ok).toBe(false);
  });
});

describe('F2: every stored mandate is a screening target', () => {
  it('a NEW mandate of a mandates-only import is a target, marked "ohne Beziehungsdaten"; relations stay', () => {
    const s1 = importStep(emptyAppState(TODAY), M2, P_BOTH);
    const M3 = csv(M2, '10003;Neu Bau GmbH;GmbH;aktiv;');
    const s2 = importStep(s1, M3, null, '2026-12-02');
    expect(s2.mandates.map((m) => m.id)).toContain('10003');
    const t = target(s2, 'Neu Bau GmbH');
    expect(t?.status).toBe('bestaetigt');
    expect(clarifyState(s2)!.extras.noRelationData).toContain(t!.key);
    expect(s2.clarification!.relations).toEqual(s1.clarification!.relations);
    expect(target(s2, 'Karl Beispiel')?.status).toBe('bestaetigt');
    const f = value(screeningTargetsReport(s2, '2026-12-03')).data;
    expect(f.targets.find((x) => x.name === 'Neu Bau GmbH')).toMatchObject({
      mandateWithoutRelationData: true,
      isMandate: true,
      mandates: ['10003'],
    });
  });

  it('the preview of such an import says the new mandate has no relation data (names in the list)', () => {
    const s1 = importStep(emptyAppState(TODAY), M2, P_BOTH);
    const M3 = csv(M2, '10003;Neu Bau GmbH;GmbH;aktiv;');
    const r = value(importMandates(M3, { separator: ';', groups: s1.riskGroups }));
    const merge = mergeImport(s1.mandates, r, s1.riskGroups, undefined, {
      scope: 'nur-aktive',
      generation: s1.generation,
    });
    expect(merge.added.map((m) => m.id)).toEqual(['10003']);
    const p = value(
      previewSnapshotReplace(s1, value(snapshotOf(r, 'csv', TODAY)), {
        withRelations: false,
        mandates: merge.mandates,
      }),
    );
    expect(p.plan.gone).toEqual([]);
    expect(p.after.relations).toBe(p.before!.relations);
  });

  it('without any snapshot (older state) the stored mandates are still targets', () => {
    const base = emptyAppState(TODAY);
    const s: AppState = {
      ...base,
      mandates: [
        {
          id: '1',
          name: 'Alt GmbH',
          legalForm: 'gmbh',
          active: true,
          idStatus: 'leer',
          riskGroupId: null,
          riskReason: '',
          isPep: false,
          firstRequestOn: null,
          lastCheckOn: null,
          endedOn: null,
        },
      ],
    };
    expect(names(s)).toEqual(['Alt GmbH']);
  });

  it('round-32 behaviour (screenEnded: true, i.e. SCREEN_ENDED_MANDATES = true, round 36): parties of ENDED mandates stay screened and are marked; a party on active and ended mandates is not "only ended"', () => {
    const Mend = csv(
      MH,
      '10001;Muster Holding GmbH;GmbH;inaktiv;2025-12-31',
      '10002;Beispiel Bau GmbH;GmbH;aktiv;',
    );
    const s = importStep(emptyAppState(TODAY), Mend, P_BOTH);
    expect(s.mandates.find((m) => m.id === '10001')?.active).toBe(false);
    // round 36: since then the default is "not screened" (tests/round36.test.ts); this pins that the constant set to true restores the old behaviour
    const old = (st: AppState, n: string) =>
      clarifyState(st, { screenEnded: true })!.screening.targets.find((t) => t.name === n);
    expect(old(s, 'Karl Beispiel')?.status).toBe('bestaetigt');
    expect(old(s, 'Muster Holding GmbH')?.status).toBe('bestaetigt');
    expect(target(s, 'Karl Beispiel')).toBeUndefined();
    expect(target(s, 'Muster Holding GmbH')).toBeUndefined();
    const f = value(screeningTargetsReport(s, '2026-12-03')).data;
    const flag = (n: string) => f.targets.find((x) => x.name === n)!.onlyEndedMandates;
    expect(f.endedNotScreened.map((x) => x.name).sort()).toEqual([
      'Karl Beispiel',
      'Muster Holding GmbH',
    ]);
    expect(flag('Anna Muster')).toBe(false);
    expect(flag('Beispiel Bau GmbH')).toBe(false);
    // Anna is on a second, ended mandate as well: still active somewhere, so not "only ended"
    const s2 = importStep(
      emptyAppState(TODAY),
      Mend,
      csv(
        PH,
        '10001;Gesellschafter;Muster;Anna;1975-05-05',
        '10002;Gesellschafter;Muster;Anna;1975-05-05',
      ),
    );
    const f2 = value(screeningTargetsReport(s2, '2026-12-03')).data;
    expect(f2.targets.find((x) => x.name === 'Anna Muster')!.onlyEndedMandates).toBe(false);
    expect(f2.endedNotScreened.map((x) => x.name)).toEqual(['Muster Holding GmbH']);
  });
});

describe('F3: a mandates-only import still shows rejected rows and legal form questions', () => {
  const MQ = csv(M2, '10004;Zwerg Handel;Zwergen AG;aktiv;');

  it('the question, the pending party and an open issue exist after a CSV-only import', () => {
    const s0 = importStep(emptyAppState(TODAY), M2, P_BOTH);
    const r = value(importMandates(MQ, { separator: ';', groups: s0.riskGroups }));
    const merge = mergeImport(s0.mandates, r, s0.riskGroups, undefined, {
      scope: 'nur-aktive',
      generation: s0.generation,
    });
    expect(merge.rejectedNew.map((x) => x.id)).toEqual(['10004']);
    expect(merge.rejectedNew[0]!.text).toMatch(/abgelehnt: unbekannte Rechtsform/);
    const merged = value(applyMerge(s0, merge, TODAY));
    expect(merged.issues).toEqual([
      expect.objectContaining({ id: '10004', kind: 'nicht-gelesen' }),
    ]);
    const s1 = value(
      applyClarificationSnapshot(merged, value(snapshotOf(r, 'csv', TODAY)), TODAY, false),
    );
    expect(s1.clarification!.legalFormQuestions.map((q) => q.text)).toEqual(['zwergen ag']);
    expect(Object.keys(s1.clarification!.pendingMandateParties)).toEqual(['10004']);
    expect(target(s1, 'Zwerg Handel')?.status).toBe('vorlaeufig');
    expect(s1.logs.at(-1)).toMatchObject({ kind: 'relations-updated' });
    expect(s1.clarification!.relations).toEqual(s0.clarification!.relations);
    expect(s1.mandates.map((m) => m.id)).not.toContain('10004');
  });

  it('answering the question and importing again takes the mandate and clears the issue and the pending party', () => {
    const s1 = importStep(importStep(emptyAppState(TODAY), M2, P_BOTH), MQ, null);
    expect(s1.issues.map((i) => i.id)).toEqual(['10004']);
    const answered = value(
      applyFormAction(
        s1,
        {
          kind: 'question-new',
          text: 'zwergen ag',
          form: { key: 'zwergen-ag', label: 'Zwergen AG', checkType: 'C', registerLookup: true },
        },
        TODAY,
        R,
      ),
    ).state;
    const s2 = importStep(answered, MQ, null, '2026-12-02');
    expect(s2.mandates.map((m) => m.id)).toContain('10004');
    expect(s2.issues).toEqual([]);
    expect(s2.clarification!.legalFormQuestions).toEqual([]);
    expect(s2.clarification!.pendingMandateParties).toEqual({});
    expect(target(s2, 'Zwerg Handel')?.status).toBe('bestaetigt');
    expect(s2.clarification!.dropped).toEqual([]);
  });

  it('a pending party whose row is gone from the file is dropped, not forgotten', () => {
    const s1 = importStep(importStep(emptyAppState(TODAY), M2, P_BOTH), MQ, null);
    const s2 = importStep(s1, M2, null, '2026-12-02');
    expect(s2.clarification!.pendingMandateParties).toEqual({});
    expect(s2.clarification!.dropped.map((d) => d.identity)).toEqual([
      expect.objectContaining({ name: 'Zwerg Handel' }),
    ]);
    expect(target(s2, 'Zwerg Handel')?.status).toBe('vorlaeufig');
  });

  it('without any snapshot the mandates-only import creates one with empty relations', () => {
    const s = importStep(emptyAppState(TODAY), MQ, null);
    expect(s.clarification).not.toBeNull();
    expect(s.clarification!.relations).toEqual([]);
    expect(s.clarification!.legalFormQuestions).toHaveLength(1);
  });
});

describe('affectedMandates of a form change also names parties and pending mandates', () => {
  it('lists companies of the snapshot with the form and the questions the form answers (separately)', () => {
    const own = company('Zwerg Beteiligung', 'zwergen-ag');
    const mand = company('Mandant GmbH');
    let s: AppState = stateWith(
      snapshotWith([own, mand], [], {
        mandateParties: Object.assign(Object.create(null) as Record<string, string>, {
          '1': mand.key,
        }),
        legalFormQuestions: [{ text: 'zwerg ag', count: 3, mandateIds: ['7', '8'] }],
      }),
    );
    s = value(
      applyFormAction(
        s,
        {
          kind: 'create',
          form: { key: 'zwergen-ag', label: 'Zwergen AG', checkType: 'C', registerLookup: false },
        },
        TODAY,
        R,
      ),
    ).state;
    s = value(
      applyFormAction(s, { kind: 'alias', formKey: 'zwergen-ag', alias: 'Zwerg AG' }, TODAY, R),
    ).state;
    const o = value(
      applyFormAction(
        s,
        { kind: 'change', key: 'zwergen-ag', patch: { registerLookup: true } },
        TODAY,
        R,
      ),
    );
    expect(o.affectedParties.map((p) => p.name)).toEqual(['Zwerg Beteiligung']);
    expect(o.affectedPending.map((q) => q.text)).toEqual(['zwerg ag']);
    expect(o.affectedMandates).toEqual([]);
    // a label-only change affects nobody
    const l = value(
      applyFormAction(
        s,
        { kind: 'change', key: 'zwergen-ag', patch: { label: 'Zwerg AG neu' } },
        TODAY,
        R,
      ),
    );
    expect(l.affectedParties).toEqual([]);
    expect(l.affectedPending).toEqual([]);
  });
});

/* ------------------------------------------------------------------------------------ fuzz */

describe('fuzz: no party of any import silently disappears from the screening', () => {
  const SURNAMES = ['Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon'];
  const FIRST = ['Karl', 'Anna', 'Max'];
  const KINDS = ['Gesellschafter', 'Geschäftsführer', 'Ehemann', 'Prokurist', 'Nachbar'];
  const FORMS = ['GmbH', 'KG', 'Einzelunternehmen', 'Zwergen AG'];

  it('3000 sequences of mandate/persons files in random order, with and without persons file', () => {
    const rnd = rng(32);
    const seen = { dropped: 0, dismissed: 0, pending: 0, reappeared: 0, ignoredOnly: 0 };
    const pick = <T>(a: readonly T[]): T => a[Math.floor(rnd() * a.length)] as T;
    for (let seq = 0; seq < 3000; seq++) {
      let state = emptyAppState(TODAY);
      const everSeen = new Map<string, string>(); // party key -> name
      const dismissed = new Set<string>();
      const steps = 2 + Math.floor(rnd() * 4);
      for (let step = 0; step < steps; step++) {
        const nM = 1 + Math.floor(rnd() * 5);
        const ids = Array.from({ length: nM }, () => String(1 + Math.floor(rnd() * 7)));
        const uniq = [...new Set(ids)];
        const mrows = uniq.map(
          (id) =>
            `${id};Firma ${id} ${pick(['GmbH', 'KG'])};${pick(FORMS)};${rnd() < 0.8 ? 'aktiv' : 'inaktiv'};${rnd() < 0.2 ? '2024-01-31' : ''}`,
        );
        const withPersons = rnd() < 0.6;
        const prows: string[] = [];
        if (withPersons) {
          const nP = Math.floor(rnd() * 6);
          for (let i = 0; i < nP; i++)
            prows.push(
              `${pick(uniq)};${pick(KINDS)};${pick(SURNAMES)};${pick(FIRST)};19${60 + Math.floor(rnd() * 30)}-01-01`,
            );
        }
        const mcsv = csv(MH, ...mrows);
        const r = value(
          importMandates(mcsv, {
            separator: ';',
            ...(withPersons && { personsCsv: csv(PH, ...prows) }),
            groups: state.riskGroups,
            forms: legalFormSet(state.legalFormBook),
          }),
        );
        if (r.empty) continue;
        const merge = mergeImport(
          state.mandates,
          r,
          state.riskGroups,
          effectiveLegalForms(state.legalFormBook),
          { scope: rnd() < 0.5 ? 'nur-aktive' : 'vollstaendig', generation: state.generation },
        );
        const merged = applyMerge(state, merge, TODAY);
        if (!merged.ok) continue; // e.g. an invalid reactivation: nothing applied, nothing recorded
        state = value(
          applyClarificationSnapshot(
            merged.value,
            value(snapshotOf(r, 'csv', TODAY)),
            TODAY,
            withPersons,
          ),
        );
        for (const [k, id] of Object.entries(r.parties)) {
          everSeen.set(k, id.kind === 'gesellschaft' ? id.name : `${id.firstname} ${id.surname}`);
          dismissed.delete(k); // shown again: an ordinary party
        }
        // sometimes answer a legal form question so that a pending mandate can come in next time
        if (rnd() < 0.2 && state.clarification!.legalFormQuestions.length > 0) {
          const q = state.clarification!.legalFormQuestions[0]!;
          const a = applyFormAction(
            state,
            { kind: 'question-assign', text: q.text, formKey: 'gmbh' },
            TODAY,
            R,
          );
          if (a.ok) state = a.value.state;
        }
        // sometimes decide a relation "not relevant"
        if (rnd() < 0.2 && state.clarification!.relations.length > 0) {
          const rel = pick(state.clarification!.relations);
          const a = applyClarifyAction(
            state,
            { kind: 'nicht-relevant', relation: rel, confirmed: true },
            TODAY,
            R,
          );
          if (a.ok) state = a.value.state;
        }
        // sometimes confirm that a dropped party has left
        if (rnd() < 0.3 && state.clarification!.dropped.length > 0) {
          const d = pick(state.clarification!.dropped);
          const a = dismissDropped(state, d.key, TODAY, R);
          if (a.ok) {
            state = a.value.state;
            dismissed.add(d.key);
            seen.dismissed++;
          }
        }
        const c = clarifyState(state)!;
        seen.dropped += state.clarification!.dropped.length > 0 ? 1 : 0;
        seen.pending += Object.keys(state.clarification!.pendingMandateParties).length > 0 ? 1 : 0;
        seen.ignoredOnly += c.onlyIgnored.length > 0 ? 1 : 0;
        seen.reappeared += (state.logs.at(-1)?.data as { reappeared?: number } | undefined)
          ?.reappeared
          ? 1
          : 0;
        const covered = new Set<string>([
          ...c.screening.targets.map((t) => t.key),
          ...c.screening.notScreened.map((n) => n.party),
          // round 36: parties of ended mandates are not screened, but listed (never silent)
          ...c.screening.endedSkipped.map((n) => n.party),
          ...c.onlyIgnored,
          ...dismissed,
        ]);
        for (const [k, name] of everSeen)
          if (!covered.has(k)) {
            throw new Error(
              `seq ${seq} step ${step}: party ${k} (${name}) vanished from the screening ${JSON.stringify({ withPersons, mcsv, prows })}`,
            );
          }
        // a dropped record never shares its key with a current party, and the stored state stays readable
        const snap = state.clarification as ClarificationSnapshot;
        for (const d of snap.dropped) expect(Object.hasOwn(snap.parties, d.key)).toBe(false);
        const back = parseClarification(serializeClarification(snap));
        expect(back.ok).toBe(true);
      }
    }
    // the fuzz must really reach the interesting cases
    expect(seen.dropped).toBeGreaterThan(300);
    expect(seen.dismissed).toBeGreaterThan(50);
    expect(seen.pending).toBeGreaterThan(50);
    expect(seen.ignoredOnly).toBeGreaterThan(50);
    expect(seen.reappeared).toBeGreaterThan(50);
  }, 120_000);
});

describe('import flow (view model) of round 32', () => {
  const enc = (s: string) => new TextEncoder().encode(s);
  const run = (state: AppState, m: string, p: string | null) => {
    const r = runImport(
      {
        mandates: enc(m),
        persons: p === null ? null : enc(p),
        encoding: 'utf-8',
        separator: 'auto',
      },
      state,
    );
    if (!r.ok) throw new Error(JSON.stringify(r.error));
    return r.value;
  };

  it('a persons file: replace view names who leaves; applyToState stores the dropped party in one step', () => {
    const s1 = importStep(emptyAppState(TODAY), M2, P_BOTH);
    const rn = run(s1, M2, P_ANNA);
    const merge = previewMerge(s1, rn.result, 'nur-aktive');
    const v = relationsView(s1, rn, '2026-12-02', merge);
    expect(v.kind).toBe('replace');
    if (v.kind !== 'replace') return;
    expect(v.preview.plan.gone.map((g) => g.name)).toEqual(['Karl Beispiel']);
    const plan = value(importSnapshotPlan(rn, '2026-12-02'));
    expect(plan.withRelations).toBe(true);
    const next = value(
      applyToState(s1, merge, 'uebernehmen', '2026-12-02', plan.snapshot, plan.withRelations),
    );
    expect(next.clarification!.dropped.map((d) => d.identity)).toEqual([
      expect.objectContaining({ surname: 'Beispiel', firstname: 'Karl' }),
    ]);
  });

  it('no persons file: update view lists the new mandates without relation data and the rejected number', () => {
    const s1 = importStep(emptyAppState(TODAY), M2, P_BOTH);
    const rn = run(
      s1,
      csv(M2, '10003;Neu Bau GmbH;GmbH;aktiv;', '10004;Zwerg;Zwergen AG;aktiv;'),
      null,
    );
    const merge = previewMerge(s1, rn.result, 'nur-aktive');
    expect(mergeCounts(merge)).toMatchObject({ added: 1, rejectedNew: 1 });
    const v = relationsView(s1, rn, TODAY, merge);
    expect(v.kind).toBe('update');
    if (v.kind !== 'update') return;
    expect(v.newMandates).toEqual([{ id: '10003', name: 'Neu Bau GmbH' }]);
    expect(v.preview.plan.gone).toEqual([]);
    // 'befunde' mode records the rejected number as an issue and never touches the snapshot
    const f = value(applyToState(s1, merge, 'befunde', TODAY));
    expect(f.issues.map((i) => i.id)).toEqual(['10004']);
    expect(f.clarification).toBe(s1.clarification);
  });
});
