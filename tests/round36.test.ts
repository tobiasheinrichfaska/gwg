// Round 36 (decision Tobias 2026-12-01): parties that hang ONLY on ended (inactive) mandates are not screened by the firm's rule
// (`SCREEN_ENDED_MANDATES` = false), but never silently: listed as 'mandat-beendet', counted, in the targets file; screened again when a
// mandate is active again; "Keine Treffer" stays possible and names the number; an undecided stored hit keeps its party screened.
// EVERYTHING is invented.
import {
  SCREEN_ENDED_MANDATES,
  applyClarificationSnapshot,
  applyMerge,
  clarifyState,
  effectiveLegalForms,
  emptyAppState,
  importMandates,
  legalFormSet,
  mergeImport,
  openSanctionCounts,
  recordListSaved,
  recordRun,
  runResultHash,
  sanctionDue,
  sanctionStatus,
  sanctionTargetsOf,
  screenTargets,
  buildSanctionIndex,
  screeningTargetsReport,
  snapshotOf,
  type AppState,
  type ListMeta,
  type SanctionRun,
} from '../src/logic/index.ts';
import { CHECK_UI, TARGETS_UI } from '../src/ui/texts.ts';
import { claimOutcome } from '../src/ui/viewmodel/sanctionClaim.ts';
import { targetView } from '../src/ui/viewmodel/targetList.ts';
import { mandate } from './helpers.ts';
import { TODAY, value } from './storeHelpers.ts';

const MH = 'Mandantennummer;Name;Rechtsform;Status;Mandatsende';
const PH = 'Mandantennummer;Rolle;Name;Vorname;Geburtsdatum';
const csv = (head: string, ...rows: string[]) => [head, ...rows].join('\n');

function importStep(state: AppState, mandates: string, persons: string | null): AppState {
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
  const merged = value(applyMerge(state, merge, TODAY));
  const sn = value(snapshotOf(r, 'csv', TODAY));
  return value(applyClarificationSnapshot(merged, sn, TODAY, persons !== null));
}

const M_ENDED = csv(
  MH,
  '10001;Muster Holding GmbH;GmbH;inaktiv;2025-12-31',
  '10002;Beispiel Bau GmbH;GmbH;aktiv;',
);
const M_ACTIVE = csv(
  MH,
  '10001;Muster Holding GmbH;GmbH;aktiv;',
  '10002;Beispiel Bau GmbH;GmbH;aktiv;',
);
const P = csv(
  PH,
  '10001;Gesellschafter;Beispiel;Karl;1960-02-02',
  '10002;Gesellschafter;Muster;Anna;1975-05-05',
  '10001;Gesellschafter;Muster;Anna;1975-05-05',
);
const P_KARL_ONLY_ENDED = csv(
  PH,
  '10001;Gesellschafter;Beispiel;Karl;1960-02-02',
  '10002;Gesellschafter;Muster;Anna;1975-05-05',
);

const names = (s: AppState, o?: { screenEnded?: boolean }) =>
  clarifyState(s, o)!.screening.targets.map((t) => t.name);
const skipped = (s: AppState) =>
  clarifyState(s)!.screening.endedSkipped.map((n) => ({
    key: n.party,
    reason: n.reason,
    name: n.identity && n.identity.kind === 'gesellschaft' ? n.identity.name : n.identity?.surname,
  }));

describe('the constant and the default', () => {
  it('SCREEN_ENDED_MANDATES is false (starting proposal of the firm)', () => {
    expect(SCREEN_ENDED_MANDATES).toBe(false);
  });
});

describe('a party only on ended mandates is not screened, but listed', () => {
  const s = importStep(emptyAppState(TODAY), M_ENDED, P_KARL_ONLY_ENDED);

  it('Karl and the ended mandate itself are in endedSkipped with the reason, not in the targets', () => {
    expect(s.mandates.find((m) => m.id === '10001')?.active).toBe(false);
    expect(names(s).sort()).toEqual(['Anna Muster', 'Beispiel Bau GmbH']);
    expect(skipped(s).map((x) => x.reason)).toEqual(['mandat-beendet', 'mandat-beendet']);
    expect(skipped(s).map((x) => x.name)).toEqual(
      expect.arrayContaining(['Beispiel', 'Muster Holding GmbH']),
    );
    // nothing silent: not in onlyIgnored, not in notScreened (that list is "cannot be screened")
    const c = clarifyState(s)!;
    expect(c.onlyIgnored).toEqual([]);
    expect(c.screening.notScreened).toEqual([]);
  });

  it('sanctionTargetsOf counts them apart from "cannot be screened"', () => {
    const t = sanctionTargetsOf(s);
    expect(t.endedNotScreened).toBe(2);
    expect(t.notScreened).toBe(0);
    expect(t.targets.map((x) => x.name).sort()).toEqual(['Anna Muster', 'Beispiel Bau GmbH']);
  });

  it('the targets file and the targets page list them (reason, count)', () => {
    const f = value(screeningTargetsReport(s, TODAY)).data;
    expect(f.counts.endedNotScreened).toBe(2);
    expect(f.counts.notScreened).toBe(0);
    expect(f.counts.targets).toBe(2);
    expect(f.endedNotScreened.every((x) => x.reason === 'mandat-beendet')).toBe(true);
    expect(f.endedNotScreened.map((x) => x.name).sort()).toEqual([
      'Karl Beispiel',
      'Muster Holding GmbH',
    ]);
    const v = targetView(s)!;
    const rows = v.lists.ignoriert.filter((r) => r.reasons.includes('mandat-beendet'));
    expect(rows.map((r) => r.name).sort()).toEqual(['Karl Beispiel', 'Muster Holding GmbH']);
    expect(v.counts.ignoriert).toBe(2);
    expect(TARGETS_UI.endedSkippedNote).toBe('Mandat beendet, nach Kanzlei-Regel nicht geprüft.');
    expect(TARGETS_UI.lists.ignoriert).toBe('Nicht mehr geprüft');
  });

  it('with the constant true (screenEnded: true) the round-32 behaviour is back', () => {
    expect(names(s, { screenEnded: true }).sort()).toEqual([
      'Anna Muster',
      'Beispiel Bau GmbH',
      'Karl Beispiel',
      'Muster Holding GmbH',
    ]);
    expect(clarifyState(s, { screenEnded: true })!.screening.endedSkipped).toEqual([]);
  });
});

describe('a party on an active AND an ended mandate stays screened', () => {
  it('Anna (10001 ended, 10002 active) is a target', () => {
    const s = importStep(emptyAppState(TODAY), M_ENDED, P);
    expect(names(s)).toContain('Anna Muster');
    expect(skipped(s).some((x) => x.name === 'Anna')).toBe(false);
    expect(names(s)).not.toContain('Karl Beispiel');
  });
});

describe('reactivation brings the party back by itself', () => {
  it('a later import that shows the mandate active makes Karl a target again (nothing stored in between)', () => {
    const s1 = importStep(emptyAppState(TODAY), M_ENDED, P);
    expect(names(s1)).not.toContain('Karl Beispiel');
    const s2 = importStep(s1, M_ACTIVE, P);
    expect(s2.mandates.find((m) => m.id === '10001')?.active).toBe(true);
    expect(names(s2)).toEqual(expect.arrayContaining(['Karl Beispiel', 'Muster Holding GmbH']));
    expect(clarifyState(s2)!.screening.endedSkipped).toEqual([]);
  });

  it('an active mandate that is ended later drops out of the screening (Drift: derived, the stored parts do not change)', () => {
    const s1 = importStep(emptyAppState(TODAY), M_ACTIVE, P);
    expect(names(s1)).toContain('Karl Beispiel');
    const s2 = importStep(s1, M_ENDED, P);
    expect(names(s2)).not.toContain('Karl Beispiel');
    // the stored snapshot still holds the party and its relation
    expect(Object.keys(s2.clarification!.parties).length).toBe(
      Object.keys(s1.clarification!.parties).length,
    );
  });
});

describe('an undecided stored hit keeps the party screened until it is decided', () => {
  const base = importStep(emptyAppState(TODAY), M_ENDED, P_KARL_ONLY_ENDED);
  const karlKey = clarifyState(base, { screenEnded: true })!.screening.targets.find(
    (t) => t.name === 'Karl Beispiel',
  )!.key;
  const run = (over: Partial<SanctionRun>): SanctionRun => ({
    ranOn: TODAY,
    listHash: 'a'.repeat(64),
    listDate: TODAY,
    targets: 4,
    pairs: 1,
    scored: 1,
    red: 0,
    yellow: 1,
    greenNotStored: 0,
    notComparable: 0,
    notScreened: 0,
    resultHash: 'c'.repeat(64),
    screened: [],
    hits: [{ key: karlKey, fp: 'fp:1', entryId: '77', entryFp: 'fe:1', cls: 'gelb' }],
    ...over,
  });
  const withRun = (r: SanctionRun, decisions: AppState['sanctions']['decisions'] = []) => ({
    ...base,
    sanctions: { list: null, decisions, lastRun: r },
  });
  const decision = (kind: 'falschtreffer' | 'zurueckgestellt' | 'bestaetigt') =>
    ({
      id: `${karlKey}|77`,
      targetKey: karlKey,
      targetFp: 'fp:1',
      entryId: '77',
      entryFp: 'fe:1',
      decision: kind,
      exclusion: null,
      reason: 'x',
      decidedOn: TODAY,
      cls: 'gelb',
      redConfirmed: false,
      similarity: 0.9,
      listDate: null,
      listHash: 'a'.repeat(64),
      snapshot: {} as never,
    }) as AppState['sanctions']['decisions'][number];

  it('open hit: Karl stays a target, marked as kept; the open counter keeps counting him', () => {
    const s = withRun(run({}));
    expect(names(s)).toContain('Karl Beispiel');
    expect(clarifyState(s)!.extras.endedKept).toEqual([karlKey]);
    expect(openSanctionCounts(s.sanctions).open).toBe(1);
    // the other ended party (the mandate) has no hit: still skipped
    expect(skipped(s)).toHaveLength(1);
  });

  it('deferred hit: still kept; a final decision (false hit, confirmed): Karl is skipped, the counters stay as the decision says', () => {
    expect(names(withRun(run({}), [decision('zurueckgestellt')]))).toContain('Karl Beispiel');
    const fh = withRun(run({}), [decision('falschtreffer')]);
    expect(names(fh)).not.toContain('Karl Beispiel');
    expect(openSanctionCounts(fh.sanctions)).toMatchObject({ open: 0, deferred: 0, confirmed: 0 });
    const bc = withRun(run({}), [decision('bestaetigt')]);
    expect(names(bc)).not.toContain('Karl Beispiel');
    expect(openSanctionCounts(bc.sanctions).confirmed).toBe(1);
  });

  it('a run whose hit keys were not stored: nobody is dropped (unknown = screen everybody)', () => {
    const s = withRun(run({ hits: null }));
    expect(names(s)).toEqual(expect.arrayContaining(['Karl Beispiel', 'Muster Holding GmbH']));
    expect(clarifyState(s)!.screening.endedSkipped).toEqual([]);
  });

  it('a stale decision (party changed) does not count as decided: Karl stays screened', () => {
    const d = { ...decision('falschtreffer'), targetFp: 'fp:other' };
    expect(names(withRun(run({}), [d]))).toContain('Karl Beispiel');
  });
});

describe('"Keine Treffer" with ended-mandate parties not screened', () => {
  const meta: ListMeta = {
    format: 'gwg-csv',
    fileName: 'liste.csv',
    listDate: TODAY,
    importedOn: TODAY,
    entryCount: 1,
    rejectedCount: 0,
    droppedNames: 0,
    droppedBirths: 0,
    hash: 'a'.repeat(64),
  };
  async function ran(mandates: ReturnType<typeof mandate>[]) {
    const s0 = { ...emptyAppState(TODAY), mandates };
    const s1 = value(recordListSaved(s0, meta, TODAY));
    const index = await buildSanctionIndex(
      [{ id: '9', kind: 'person', names: ['Zzzz Qqqq'], births: [], source: '', program: '' }],
      { yieldFn: async () => {} },
    );
    const t = sanctionTargetsOf(s1);
    const result = await screenTargets(t.targets, index, { yieldFn: async () => {} });
    const state = value(
      recordRun(s1, {
        run: result,
        list: meta,
        today: TODAY,
        notScreened: t.notScreened,
        resultHash: await runResultHash(result.hits),
      }),
    );
    return { state, result };
  }
  const input = (state: AppState, result: Awaited<ReturnType<typeof ran>>['result']) => ({
    state,
    today: TODAY,
    result,
    resultListHash: meta.hash,
    recorded: true,
    loadedHash: meta.hash,
  });
  const active = mandate({ id: '10002', name: 'Beispiel Bau GmbH' });
  const ended = mandate({
    id: '10001',
    name: 'Muster Holding GmbH',
    active: false,
    endedOn: '2025-12-31',
  });

  it('the claim stands, nobody of the ended mandate is counted as unscreened, the number is named', async () => {
    const { state, result } = await ran([ended, active]);
    const o = claimOutcome(input(state, result));
    expect(o).toEqual({ claim: true, blockers: [] });
    const t = sanctionTargetsOf(state);
    expect(t.endedNotScreened).toBe(1);
    expect(t.notScreened).toBe(0);
    expect(CHECK_UI.endedSkipped(1)).toBe(
      '1 Beteiligter beendeter Mandate nicht geprüft (Regel der Kanzlei, siehe „Klären › Prüfziele“, Liste „Nicht mehr geprüft“).',
    );
    expect(CHECK_UI.endedSkipped(3)).toContain('3 Beteiligte beendeter Mandate nicht geprüft');
  });

  it('freshness, due task and run record ignore the skipped party', async () => {
    const { state } = await ran([ended, active]);
    const t = sanctionTargetsOf(state);
    const st = sanctionStatus(state, t.targets, TODAY);
    expect([...st.values()].every((f) => f.status === 'geprueft')).toBe(true);
    const due = sanctionDue(state, TODAY);
    expect(due.unscreened).toBe(0);
    expect(due.due).toBe(false);
    expect(state.sanctions.lastRun!.notScreened).toBe(0);
  });

  it('a mandate that ends AFTER the run: the claim stays, the party is just no target any more; an active mandate added after the run breaks it', async () => {
    const { state, result } = await ran([
      mandate({ id: '10001', name: 'Muster Holding GmbH' }),
      active,
    ]);
    expect(claimOutcome(input(state, result)).claim).toBe(true);
    const s2 = { ...state, mandates: [ended, active] };
    expect(claimOutcome(input(s2, result)).claim).toBe(true);
    expect(sanctionTargetsOf(s2).endedNotScreened).toBe(1);
    // reactivation after the run: the party was screened in that run (same fingerprint), so the promise still stands
    const s3 = { ...s2, mandates: [mandate({ id: '10001', name: 'Muster Holding GmbH' }), active] };
    expect(claimOutcome(input(s3, result)).claim).toBe(true);
    const s4 = {
      ...s2,
      mandates: [ended, active, mandate({ id: '10003', name: 'Neu GmbH' })],
    };
    expect(claimOutcome(input(s4, result)).blockers).toContainEqual({
      code: 'new-or-changed',
      count: 1,
    });
  });
});
