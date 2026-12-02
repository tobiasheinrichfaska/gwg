// Final audit of round 34 (2026-11-30), findings reproduced first and fixed: the promise "Keine Treffer" (claimOutcome), circa birth dates, initials in
// names (with the index guarantee), the format note, the confirmed-hit notice, the hit card title, control characters in names, a backup restored without
// the list. EVERYTHING is invented; list files exist only as strings in this file.
import {
  CIRCA_TOLERANCE_YEARS,
  INITIALS_SURNAME_RATIO,
  MemoryStore,
  SANCTION_CONFIRMED_NOTICE,
  SANCTION_FORMAT_WARNING,
  SANCTION_LIST_MAX_AGE_DAYS,
  SANCTION_THRESHOLDS,
  addDays,
  birthRelation,
  buildSanctionIndex,
  candidateNames,
  checkSanctionDecision,
  classifyMatch,
  classifyMatchAny,
  cleanBirth,
  cleanListBirth,
  emptyAppState,
  entryFingerprint,
  entryLine,
  initialsMatch,
  makeBackup,
  nameSimilarity,
  parseEntryLine,
  readBackupFile,
  readSanctionList,
  recordListSaved,
  recordRun,
  restoredState,
  runResultHash,
  sanctionDue,
  sanctionStatus,
  sanctionTargetsOf,
  screenTargets,
  targetFingerprint,
  tokensOf,
  type AppState,
  type ListMeta,
  type RunResult,
  type SanctionEntry,
  type SanctionTarget,
} from '../src/logic/index.ts';
import { CHECK_UI, SANCTION_UI, STATUS_UI, listBirthText, showControls } from '../src/ui/texts.ts';
import { claimOutcome, type ClaimInput } from '../src/ui/viewmodel/sanctionClaim.ts';
import { loadStoredListFlow } from '../src/ui/viewmodel/sanctionFlow.ts';
import { clearSanctionSession } from '../src/ui/sanctionSession.ts';
import { mandate } from './helpers.ts';
import { disturb, randomName, rng, word } from './sanctionHelpers.ts';
import { TODAY, value } from './storeHelpers.ts';

const tick = async () => {};
const HASH = 'a'.repeat(64);
const HASH2 = 'b'.repeat(64);
const meta = (over: Partial<ListMeta> = {}): ListMeta => ({
  format: 'gwg-csv',
  fileName: 'liste.csv',
  listDate: TODAY,
  importedOn: TODAY,
  entryCount: 1,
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
): SanctionEntry => ({ id, kind, names, births, source: '', program: '' });
const T = (
  key: string,
  name: string,
  birth: string | null = null,
  kind: 'person' | 'gesellschaft' = 'person',
): SanctionTarget => ({ key, kind, name, birth, fp: targetFingerprint({ kind, name, birth }) });

beforeEach(() => clearSanctionSession());

/* ---------------------------------------------------------------- (1) the promise "Keine Treffer" */

describe('claimOutcome: "Keine Treffer, alles verglichen" stands only while it is true', () => {
  const CLEAN = [E('9', ['Zzzz Qqqq'])];
  const base = (): AppState => ({
    ...emptyAppState(TODAY),
    mandates: [
      mandate({ id: '10001', name: 'Muster Holding GmbH' }),
      mandate({ id: '10002', name: 'Beispiel Verwaltungs GmbH' }),
    ],
  });
  async function ranState(
    over: Partial<ListMeta> = {},
    s0 = base(),
  ): Promise<{ state: AppState; run: RunResult; m: ListMeta }> {
    const m = meta(over);
    const s1 = value(recordListSaved(s0, m, TODAY));
    const index = await buildSanctionIndex(CLEAN, { yieldFn: tick });
    const t = sanctionTargetsOf(s1);
    const run = await screenTargets(t.targets, index, { yieldFn: tick });
    const state = value(
      recordRun(s1, {
        run,
        list: m,
        today: TODAY,
        notScreened: t.notScreened,
        resultHash: await runResultHash(run.hits),
      }),
    );
    return { state, run, m };
  }
  const input = (state: AppState, run: RunResult, over: Partial<ClaimInput> = {}): ClaimInput => ({
    state,
    today: TODAY,
    result: run,
    resultListHash: HASH,
    recorded: true,
    loadedHash: HASH,
    ...over,
  });
  const codes = (o: ReturnType<typeof claimOutcome>) => o.blockers.map((b) => b.code);

  it('holds for a recorded, complete run without hits on the unchanged, dated, young list', async () => {
    const { state, run } = await ranState();
    expect(run.hits).toHaveLength(0);
    expect(run.complete).toBe(true);
    expect(claimOutcome(input(state, run))).toEqual({ claim: true, blockers: [] });
  });

  it('a mandate imported after the run takes it away and names the number', async () => {
    const { state, run } = await ranState();
    const s2 = {
      ...state,
      mandates: [
        ...state.mandates,
        mandate({ id: '10003', name: 'Neu GmbH' }),
        mandate({ id: '10004', name: 'Noch Neuer GmbH' }),
      ],
    };
    const o = claimOutcome(input(s2, run));
    expect(o.claim).toBe(false);
    expect(o.blockers).toContainEqual({ code: 'new-or-changed', count: 2 });
    expect(CHECK_UI.claimBlocked('new-or-changed', 2)).toBe(
      '2 Beteiligte seit dem Lauf neu oder geändert: bitte neu abgleichen.',
    );
    expect(CHECK_UI.claimBlocked('new-or-changed', 1)).toContain('1 Beteiligter seit dem Lauf');
  });

  it('a party that changed after the run takes it away', async () => {
    const { state, run } = await ranState();
    const s2 = {
      ...state,
      mandates: [
        mandate({ id: '10001', name: 'Muster Holding Neu GmbH' }),
        ...state.mandates.slice(1),
      ],
    };
    const o = claimOutcome(input(s2, run));
    expect(o.claim).toBe(false);
    expect(o.blockers).toContainEqual({ code: 'new-or-changed', count: 1 });
  });

  it('a list that has become old takes it away (exactly after SANCTION_LIST_MAX_AGE_DAYS); clock + 8 days', async () => {
    const { state, run } = await ranState();
    const edge = addDays(TODAY, SANCTION_LIST_MAX_AGE_DAYS);
    expect(claimOutcome(input(state, run, { today: edge })).claim).toBe(true);
    const o = claimOutcome(input(state, run, { today: addDays(TODAY, 8) }));
    expect(o.claim).toBe(false);
    expect(codes(o)).toContain('list-old');
  });

  it('a list without a date is "Stand unbekannt": no promise', async () => {
    const { state, run } = await ranState({ listDate: null });
    const o = claimOutcome(input(state, run));
    expect(o.claim).toBe(false);
    expect(codes(o)).toEqual(['list-unknown-date']);
  });

  it('list not loaded, replaced after the run, or removed: no promise', async () => {
    const { state, run } = await ranState();
    expect(codes(claimOutcome(input(state, run, { loadedHash: null })))).toEqual([
      'list-not-loaded',
    ]);
    expect(codes(claimOutcome(input(state, run, { loadedHash: HASH2 })))).toContain('list-changed');
    expect(codes(claimOutcome(input(state, run, { resultListHash: HASH2 })))).toContain(
      'list-changed',
    );
    const replaced = value(recordListSaved(state, meta({ hash: HASH2 }), TODAY));
    const o = claimOutcome(input(replaced, run, { loadedHash: HASH2 }));
    expect(o.claim).toBe(false);
    expect(codes(o)).toContain('list-changed');
    const gone = { ...state, sanctions: { ...state.sanctions, list: null } };
    expect(codes(claimOutcome(input(gone, run, { loadedHash: null })))).toContain('list-missing');
  });

  it('a run that was not recorded, an incomplete run, a run with hits, incomparable names and unscreened parties: no promise', async () => {
    const { state, run } = await ranState();
    expect(codes(claimOutcome(input(state, run, { recorded: false })))).toEqual(['not-recorded']);
    expect(codes(claimOutcome(input(state, { ...run, complete: false })))).toContain('incomplete');
    const hit = { ...run, hits: [{} as never] };
    expect(codes(claimOutcome(input(state, hit)))).toContain('hits');
    const bad = { ...run, counts: { ...run.counts, notComparable: 2 } };
    expect(claimOutcome(input(state, bad)).blockers).toContainEqual({
      code: 'not-comparable',
      count: 2,
    });
    expect(claimOutcome(input(state, null as never)).claim).toBe(false);
    expect(codes(claimOutcome(input(state, run, { result: null })))).toContain('no-run');
  });

  it('every blocker has its own German text with the number', () => {
    const all = [
      'no-targets',
      'incomplete',
      'hits',
      'list-missing',
      'list-not-loaded',
      'list-changed',
      'list-unknown-date',
      'list-old',
      'not-recorded',
      'no-run',
      'new-or-changed',
      'not-comparable',
      'not-screened',
    ];
    for (const c of all) expect(CHECK_UI.claimBlocked(c, 3)).not.toBe(c);
  });
});

/* ---------------------------------------------------------------- (2) circa */

describe('circa birth dates of the list', () => {
  it('cleanListBirth reads a leading tilde, the exact reader does not', () => {
    expect(cleanListBirth('~1958')).toBe('~1958');
    expect(cleanListBirth(' ~1958-3 ')).toBe('~1958-03');
    expect(cleanListBirth('~1958-02-30')).toBeNull();
    expect(cleanListBirth('~')).toBeNull();
    expect(cleanListBirth('1958')).toBe('1958');
    expect(cleanBirth('~1958')).toBeNull(); // a PARTY's birth date is never circa
  });

  it('a year difference up to the tolerance does not clear (yellow), beyond it clears (green)', () => {
    expect(CIRCA_TOLERANCE_YEARS).toBe(2);
    const c = (client: string, list: string) => classifyMatch(1, client, list);
    expect(c('1959', '~1958')).toBe('gelb');
    expect(c('1958', '~1958')).toBe('gelb');
    expect(c('1960', '~1958')).toBe('gelb');
    expect(c('1956', '~1958')).toBe('gelb');
    expect(c('1961', '~1958')).toBe('gruen');
    expect(c('1955', '~1958')).toBe('gruen');
    // without circa the year clears as before
    expect(c('1959', '1958')).toBe('gruen');
    // the same full date stays equal, even when circa
    expect(c('1958-05-12', '~1958-05-12')).toBe('rot');
    expect(classifyMatch(0.86, '1958-05-12', '~1958-05-12')).toBe('gelb');
    // below the name threshold nothing changes
    expect(classifyMatch(0.5, '1959', '~1958')).toBe('gruen');
    // several dates: the worst counts
    expect(classifyMatchAny(1, '1959', ['1940', '~1958'])).toBe('gelb');
    expect(classifyMatchAny(1, '1959', ['1940', '~1950'])).toBe('gruen');
  });

  it('birthRelation says "ungefaehr" for circa within the tolerance', () => {
    expect(birthRelation('1959', ['~1958'])).toBe('ungefaehr');
    expect(birthRelation('1958-03-04', ['~1958'])).toBe('jahr-gleich');
    expect(birthRelation('1958-03-04', ['~1958-03-04'])).toBe('gleich');
    expect(birthRelation('1961', ['~1958'])).toBe('abweichend');
    expect(birthRelation('1959', ['1958'])).toBe('abweichend');
    expect(birthRelation('1959', ['1940', '~1960'])).toBe('ungefaehr');
  });

  it('screening: a party born 1959 against an entry "circa 1958" stays yellow, 1962 is green', async () => {
    const index = await buildSanctionIndex([E('1', ['Erika Beispiel'], ['~1958'])], {
      yieldFn: tick,
    });
    const r = await screenTargets(
      [T('a', 'Erika Beispiel', '1959'), T('b', 'Erika Beispiel', '1962')],
      index,
      { yieldFn: tick },
    );
    expect(r.hits.map((h) => `${h.target.key}:${h.cls}:${h.birth}`)).toEqual(['a:gelb:ungefaehr']);
    expect(r.counts.greenNotStored).toBe(1);
  });

  it('the cell matrix with circa (name strong)', async () => {
    const cells: [string | null, string[], string | null][] = [
      ['1970-05-12', ['~1971'], 'gelb'],
      ['1970-05-12', ['~1968'], 'gelb'],
      ['1970-05-12', ['~1973'], null],
      ['1970-05-12', ['~1970-05-12'], 'rot'],
      ['1970-05-12', ['~1970'], 'gelb'],
      ['1970-05-12', ['1971'], null],
      ['1970', ['~1972'], 'gelb'],
      ['1970', ['~1973'], null],
      [null, ['~1958'], 'gelb'],
    ];
    for (const [tb, eb, want] of cells) {
      const index = await buildSanctionIndex([E('1', ['Erika Beispiel'], eb)], { yieldFn: tick });
      const r = await screenTargets([T('t', 'Erika Beispiel', tb)], index, { yieldFn: tick });
      expect(
        r.hits.map((h) => h.cls),
        `${tb} vs ${eb}`,
      ).toEqual(want === null ? [] : [want]);
    }
  });

  it('the own formats and the stored line carry circa; the entry fingerprint changes with it', async () => {
    const csv = [
      'id;art;name;aliase;geburtsdaten;quelle;programm',
      '1;person;Erika Beispiel;;~1958|1970-05-12;;',
      '2;person;Karl Hellmann;;~1958-13;;',
    ].join('\n');
    const r = await readSanctionList(csv, { yieldFn: tick });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.list.entries[0]!.births).toEqual(['~1958', '1970-05-12']);
    expect(r.list.entries[1]!.births).toEqual([]);
    expect(r.list.droppedBirths).toBe(1);
    const line = entryLine(r.list.entries[0]!);
    expect(parseEntryLine(line)).toEqual(r.list.entries[0]);
    expect(parseEntryLine(line.replace('~1958', '~1958-99'))).toBeNull();
    const jl = await readSanctionList(
      '{"id":"1","art":"person","name":"Erika Beispiel","geburtsdaten":["~1958"]}',
      { yieldFn: tick },
    );
    expect(jl.ok && jl.list.entries[0]!.births).toEqual(['~1958']);
    const a = entryFingerprint(E('1', ['Erika Beispiel'], ['1958']));
    const b = entryFingerprint(E('1', ['Erika Beispiel'], ['~1958']));
    expect(a).not.toBe(b);
  });

  it('a stored decision snapshot may carry a circa date (11 characters)', () => {
    const snap = {
      target: { key: 'k', name: 'N N', kind: 'person', birth: null },
      entry: {
        id: '1',
        kind: 'person',
        names: ['N N'],
        namesTotal: 1,
        births: ['~1958-03-04'],
        source: '',
        program: '',
      },
    };
    const d = {
      id: 'k|1',
      targetKey: 'k',
      targetFp: 't1:abc',
      entryId: '1',
      entryFp: 'e1:abc',
      decision: 'zurueckgestellt',
      exclusion: null,
      reason: 'Grund hier',
      decidedOn: TODAY,
      cls: 'gelb',
      redConfirmed: false,
      similarity: 0.9,
      listDate: null,
      listHash: HASH,
      snapshot: snap,
    };
    expect(checkSanctionDecision(d).ok).toBe(true);
    expect(listBirthText('~1958')).toBe('ca. 1958');
    expect(listBirthText('1958')).toBe('1958');
  });
});

/* ---------------------------------------------------------------- (3) initials */

describe('initials in names', () => {
  const P = SANCTION_THRESHOLDS.possible;
  it('"J. Dupont" and "A. Hammadou" are found against the full first name, both directions, yellow only', async () => {
    expect(INITIALS_SURNAME_RATIO).toBe(0.9);
    expect(nameSimilarity('A. Hammadou', 'Ahmed Hammadou')).toBeGreaterThanOrEqual(P);
    expect(nameSimilarity('Ahmed Hammadou', 'A. Hammadou')).toBeGreaterThanOrEqual(P);
    expect(nameSimilarity('J. Dupont', 'Jean Dupont')).toBeGreaterThanOrEqual(P);
    expect(nameSimilarity('J.-P. Dupont', 'Jean-Pierre Dupont')).toBeGreaterThanOrEqual(P);
    expect(nameSimilarity('Ä. Müller', 'Ägidius Müller')).toBeGreaterThanOrEqual(P);
    expect(nameSimilarity('J. Dupont', 'Jean Pierre Dupont')).toBeGreaterThanOrEqual(P);
    // never above the possible threshold by the initials rule alone, so never red
    expect(nameSimilarity('J. Dupont', 'Jean Dupont')).toBeLessThan(SANCTION_THRESHOLDS.strong);
    const index = await buildSanctionIndex([E('1', ['Jean Dupont'], ['1970-05-12'])], {
      yieldFn: tick,
    });
    const r = await screenTargets([T('t', 'J. Dupont', '1970-05-12')], index, { yieldFn: tick });
    expect(r.hits.map((h) => h.cls)).toEqual(['gelb']);
    expect(r.hits[0]!.birth).toBe('gleich');
  });

  it('does not fire when the letter does not fit, the surname differs or only initials remain', () => {
    expect(nameSimilarity('K. Dupont', 'Jean Dupont')).toBeLessThan(P);
    expect(nameSimilarity('J. Dupond', 'Jean Dupont')).toBeLessThan(P);
    expect(nameSimilarity('J. Dupuis', 'Jean Dupont')).toBeLessThan(P);
    expect(initialsMatch(tokensOf('J. P.'), tokensOf('Jean Pierre'))).toBe(false);
    expect(initialsMatch(tokensOf('J. Dupont'), tokensOf('Jean Dupont'))).toBe(true);
    expect(initialsMatch(tokensOf('Jean Dupont'), tokensOf('Jean Dupont'))).toBe(false);
    // a CJK single character is no initial
    expect(initialsMatch(tokensOf('李 明'), tokensOf('李伟 明'))).toBe(false);
  });

  it('INDEX GUARANTEE: every pair the full comparison puts at 0.85 or more is a candidate, with initials on both sides (>= 2 000 initial cases)', async () => {
    const r = rng(2026);
    const entries: SanctionEntry[] = [];
    const bases: string[][] = [];
    for (let i = 0; i < 260; i++) {
      const n = 2 + Math.floor(r() * 3);
      const w = Array.from({ length: n }, () => word(r) + (r() < 0.5 ? word(r) : ''));
      bases.push(w);
      const names = [w.join(' ')];
      const roll = r();
      if (roll < 0.35) names.push(`${w[0]![0]}. ${w.slice(1).join(' ')}`);
      else if (roll < 0.5) names.push(`${w[0]![0]}. ${w[1]![0]}. ${w.slice(2).join(' ')}`);
      else if (roll < 0.6) names.push(`${w.slice(1).join(' ')}, ${w[0]![0]}.`);
      else if (roll < 0.65) names.push(`${w[0]![0]}.${w.slice(1).join(' ')}`);
      if (r() < 0.1) names.push(randomName(r));
      entries.push({
        id: `L${i}`,
        kind: 'person',
        names: [...new Set(names)],
        births: [],
        source: '',
        program: '',
      });
    }
    // companies with initials in the core name
    for (let i = 0; i < 20; i++) {
      const w = bases[i]!;
      entries.push({
        id: `C${i}`,
        kind: 'gesellschaft',
        names: [`${w[0]![0]}. ${w[1]} GmbH`, `${w[0]} ${w[1]} Holding`],
        births: [],
        source: '',
        program: '',
      });
    }
    const index = await buildSanctionIndex(entries, { yieldFn: tick });
    const targets: { kind: 'person' | 'gesellschaft'; name: string }[] = [];
    for (let i = 0; i < 2600; i++) {
      const w = bases[Math.floor(r() * bases.length)]!;
      const roll = r();
      let name: string;
      if (roll < 0.25) name = `${w[0]![0]}. ${w.slice(1).join(' ')}`;
      else if (roll < 0.35) name = `${w[0]![0]}. ${w[1]![0]}. ${w.slice(2).join(' ')}`;
      else if (roll < 0.45) name = `${w.slice(1).join(' ')} ${w[0]![0]}`;
      else if (roll < 0.55)
        name = `${w[0]!.charAt(0).toLowerCase()} ${disturb(w.slice(1).join(' '), r)}`;
      else if (roll < 0.65) name = `Dr. ${w[0]![0]}. ${w.slice(1).join(' ')}`;
      else if (roll < 0.75) name = `${w[0]![0]}. ${w.slice(1, 2).join(' ')}`;
      else if (roll < 0.85) name = w.join(' ');
      else if (roll < 0.92) name = `${w[0]![0]}. ${w[1]} ${r() < 0.5 ? 'GmbH' : 'Ltd'}`;
      else name = disturb(w.join(' '), r);
      targets.push({ kind: roll >= 0.85 && roll < 0.92 ? 'gesellschaft' : 'person', name });
    }
    let initialsPairs = 0;
    let initialsOnly = 0;
    let missed = 0;
    for (const t of targets) {
      if (Number.isNaN(nameSimilarity(t.name, t.name))) continue;
      const cands = await candidateNames(index, t);
      const tt = tokensOf(t.name);
      for (let n = 0; n < index.names.length; n++) {
        const name = index.names[n] as string;
        const viaInitials = initialsMatch(tt, tokensOf(name));
        if (viaInitials) initialsPairs++;
        const sim =
          t.kind === 'gesellschaft'
            ? (await import('../src/logic/index.ts')).companyNameSimilarity(t.name, name)
            : nameSimilarity(t.name, name);
        if (viaInitials && !(sim >= P)) {
          missed++;
          expect.soft(`${t.name} / ${name}`).toBe('similarity >= 0.85 by the initials rule');
        }
        if (sim >= P) {
          if (!cands.has(n)) {
            missed++;
            expect.soft(`${t.kind}:${t.name} / ${name}`).toBe('found');
          }
          // pairs that reach the threshold ONLY by the initials rule (the whole-name ratio is far below)
          if (viaInitials && nameSimilarity(tt.join(' ') + ' zzzzzz', name) < P) initialsOnly++;
        }
      }
    }
    expect(initialsPairs).toBeGreaterThan(2000);
    expect(initialsOnly).toBeGreaterThan(300);
    expect(missed).toBe(0);
  }, 600_000);

  it('Alarm-Flut: invented German names without initials give exactly the same hits as before the rule; with 6 % initials only a few more', async () => {
    const r = rng(4242);
    const pick = <X>(a: X[]) => a[Math.floor(r() * a.length)] as X;
    const given = [
      'Hans',
      'Peter',
      'Klaus',
      'Jürgen',
      'Thomas',
      'Michael',
      'Andreas',
      'Stefan',
      'Wolfgang',
      'Markus',
      'Martin',
      'Frank',
      'Uwe',
      'Bernd',
      'Dieter',
      'Jens',
      'Sven',
      'Lars',
      'Tobias',
      'Florian',
      'Maria',
      'Anna',
      'Petra',
      'Sabine',
      'Claudia',
      'Monika',
      'Ursula',
      'Karin',
      'Birgit',
      'Susanne',
      'Andrea',
      'Nicole',
      'Julia',
      'Katrin',
      'Heike',
      'Brigitte',
      'Ingrid',
      'Renate',
      'Gisela',
      'Christa',
    ];
    const sur = [
      'Müller',
      'Schmidt',
      'Schneider',
      'Fischer',
      'Weber',
      'Meyer',
      'Wagner',
      'Becker',
      'Schulz',
      'Hoffmann',
      'Schäfer',
      'Koch',
      'Bauer',
      'Richter',
      'Klein',
      'Wolf',
      'Schröder',
      'Neumann',
      'Schwarz',
      'Zimmermann',
      'Braun',
      'Krüger',
      'Hofmann',
      'Hartmann',
      'Lange',
      'Schmitt',
      'Werner',
      'Krause',
      'Meier',
      'Lehmann',
      'Schmid',
      'Schulze',
      'Maier',
      'Köhler',
      'Herrmann',
      'König',
      'Walter',
      'Mayer',
      'Huber',
      'Kaiser',
      'Fuchs',
      'Peters',
      'Lang',
      'Scholz',
      'Möller',
      'Weiß',
      'Jung',
      'Hahn',
      'Schubert',
      'Vogel',
    ];
    const syl = [
      'al',
      'ba',
      'ka',
      'mo',
      'ra',
      'sa',
      'ti',
      'vo',
      'zu',
      'dan',
      'mir',
      'hos',
      'nik',
      'ar',
      'el',
      'or',
      'ush',
      'ben',
      'gar',
      'tal',
    ];
    const w = () => {
      let s = '';
      const n = 2 + Math.floor(r() * 2);
      for (let i = 0; i < n; i++) s += pick(syl);
      return s.charAt(0).toUpperCase() + s.slice(1);
    };
    const entries: SanctionEntry[] = [];
    for (let i = 0; i < 500; i++) {
      const g = w();
      const s = w();
      const names = [`${g} ${s}`];
      if (r() < 0.5) names.push(`${s} ${g}`);
      entries.push(E(`E${i}`, names));
    }
    for (let i = 0; i < 30; i++) entries.push(E(`G${i}`, [`${pick(given)} ${pick(sur)}`]));
    const index = await buildSanctionIndex(entries, { yieldFn: tick });
    const make = (share: number): SanctionTarget[] => {
      const rr = rng(77);
      const p = <X>(a: X[]) => a[Math.floor(rr() * a.length)] as X;
      return Array.from({ length: 2000 }, (_, i) => {
        const g = p(given);
        const s = p(sur);
        return T(`t${i}`, rr() < share ? `${g[0]}. ${s}` : `${g} ${s}`);
      });
    };
    const none = await screenTargets(make(0), index, { yieldFn: tick });
    const some = await screenTargets(make(0.06), index, { yieldFn: tick });
    // the same persons, only 6 % written with an initial
    const noneParties = new Set(none.hits.map((h) => h.target.key)).size;
    const someParties = new Set(some.hits.map((h) => h.target.key)).size;
    expect(none.counts.red + some.counts.red).toBe(0);
    expect(noneParties / 2000).toBeLessThan(0.05);
    expect(someParties - noneParties).toBeLessThan(25);
    expect(some.counts.yellow - none.counts.yellow).toBeLessThan(30);
  }, 120_000);
});

/* ---------------------------------------------------------------- (4) the EU list in the real schema */

describe('EU list: invented mini fixture in the real schema', () => {
  const XML = `<?xml version="1.0" encoding="UTF-8"?>
<export xmlns="http://eu.europa.ec/fpi/fsd/export" generationDate="2026-11-27T10:15:00.000+01:00" globalFileId="invented-1">
  <sanctionEntity designationDetails="" unitedNationId="" logicalId="9001" euReferenceNumber="EU.9001.11">
    <remark>invented</remark>
    <regulation regulationType="regulation" organisationType="commission" publicationDate="2026-01-01" entryIntoForceDate="2026-01-02" numberTitle="2026/1 (OJ L 1)" programme="TST" logicalId="1">
      <publicationUrl>https://example.invalid/2026/1</publicationUrl>
    </regulation>
    <subjectType code="person" classificationCode="P"/>
    <nameAlias firstName="Anna" middleName="Maria" lastName="Muster" wholeName="Anna Maria Muster" function="" gender="F" title="" nameLanguage="" strong="true" regulationLanguage="en" logicalId="11"/>
    <nameAlias firstName="" middleName="" lastName="" wholeName="A. M. Mustermann" strong="false" logicalId="12"/>
    <nameAlias firstName="Anja" middleName="" lastName="Muster" wholeName="" strong="false" logicalId="13"/>
    <birthdate circa="true" calendarType="GREGORIAN" city="" zipCode="" birthdate="" dayOfMonth="" monthOfYear="" year="1958" region="" place="" countryIso2Code="XX" logicalId="21"/>
    <birthdate circa="false" calendarType="GREGORIAN" birthdate="1960-02-03" dayOfMonth="3" monthOfYear="2" year="1960" logicalId="22"/>
    <birthdate circa="true" birthdate="1961-04-05" dayOfMonth="5" monthOfYear="4" year="1961" logicalId="23"/>
  </sanctionEntity>
  <sanctionEntity logicalId="9002" euReferenceNumber="EU.9002.22">
    <regulation programme="TST2" numberTitle="2026/2 (OJ L 2)" logicalId="2"/>
    <subjectType code="enterprise" classificationCode="E"/>
    <nameAlias wholeName="Beispiel Handels AG" strong="true" logicalId="31"/>
    <nameAlias wholeName="Example Trading Ltd" strong="false" logicalId="32"/>
  </sanctionEntity>
  <sanctionEntity logicalId="9003" euReferenceNumber="EU.9003.33">
    <regulation programme="TST" numberTitle="2026/1 (OJ L 1)" logicalId="1"/>
    <subjectType code="person" classificationCode="P"/>
    <nameAlias firstName="Karl" middleName="" lastName="Hellmann" wholeName="" strong="true" logicalId="41"/>
  </sanctionEntity>
</export>`;

  it('reads namespace, attributes, several aliases with strong, circa births and composes a missing wholeName', async () => {
    const r = await readSanctionList(XML, { yieldFn: tick });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const l = r.list;
    expect(l.format).toBe('eu-xml');
    expect(l.listDate).toBe('2026-11-27');
    expect(l.rejectedCount).toBe(0);
    expect(l.entries).toHaveLength(3);
    expect(l.kinds).toEqual({ person: 2, gesellschaft: 1, unbekannt: 0 });
    const [a, b, c] = l.entries;
    expect(a!.id).toBe('9001');
    expect(a!.names).toEqual(['Anna Maria Muster', 'A. M. Mustermann', 'Anja Muster']);
    expect(a!.births).toEqual(['~1958', '1960-02-03', '~1961-04-05']);
    expect(a!.program).toBe('TST');
    expect(a!.source).toBe('2026/1 (OJ L 1)');
    expect(b!.kind).toBe('gesellschaft');
    expect(b!.names).toEqual(['Beispiel Handels AG', 'Example Trading Ltd']);
    expect(c!.names).toEqual(['Karl Hellmann']); // composed from firstName and lastName
  });

  it('a party 1959 against the circa 1958 entry is yellow, against "1960-02-03" (exact, other year) it is cleared only by the circa tolerance rule', async () => {
    const r = await readSanctionList(XML, { yieldFn: tick });
    if (!r.ok) throw new Error('read');
    const index = await buildSanctionIndex(r.list.entries, { yieldFn: tick });
    const run = await screenTargets(
      [T('p', 'Anna Maria Muster', '1959'), T('q', 'Anna Maria Muster', '1975')],
      index,
      { yieldFn: tick },
    );
    expect(run.hits.map((h) => `${h.target.key}:${h.cls}`)).toEqual(['p:gelb']);
    // initials against the alias "A. M. Mustermann"
    const run2 = await screenTargets([T('i', 'A. Muster', null)], index, { yieldFn: tick });
    expect(run2.hits.map((h) => h.entry.id)).toContain('9001');
  });

  it('a changed format is refused, never read wrongly', async () => {
    const wrong = XML.replaceAll('sanctionEntity', 'entity');
    const r = await readSanctionList(wrong, { yieldFn: tick });
    expect(r.ok).toBe(false);
  });
});

/* ---------------------------------------------------------------- (4,5) texts */

describe('texts', () => {
  it('the format note tells the true thing; the old sentence is gone everywhere', () => {
    expect(SANCTION_FORMAT_WARNING).toBe(
      'Das Format wurde am 2026-11-30 gegen die echte EU-Liste (Stand 2026-11-27: 6303 Einträge, 31 260 Aliase) gelesen: ohne Ablehnung; dieses Tool wurde damit nicht rechtlich abgenommen; Probelauf mit einer bekannten Person bleibt Pflicht, bei Formatänderungen der EU kann das Lesen scheitern (dann wird die Datei abgelehnt, nie still falsch gelesen).',
    );
    expect(SANCTION_UI.formatWarning).toBe(SANCTION_FORMAT_WARNING);
    expect(CHECK_UI.formatWarning).toBe(SANCTION_FORMAT_WARNING);
    expect(SANCTION_UI.formatWarningTitle).not.toMatch(/nicht an der echten/);
  });

  it('the confirmed-hit notice is cautious and the stored-run text has no grammar slip', () => {
    expect(SANCTION_CONFIRMED_NOTICE).toMatch(/^Mögliche Folgen \(keine Rechtsberatung\): /);
    expect(SANCTION_CONFIRMED_NOTICE).toContain(
      'Die Beurteilung und Meldung liegen bei der verantwortlichen Person; gwg meldet nichts',
    );
    expect(CHECK_UI.confirmedNotice).toBe(SANCTION_CONFIRMED_NOTICE);
    expect(CHECK_UI.lastRun(TODAY, null, 0, 1, 1)).not.toContain('unbekanntem');
    expect(CHECK_UI.lastRun(TODAY, null, 0, 1, 1)).toContain('(Stand unbekannt)');
    expect(STATUS_UI.geprueft(TODAY, null)).not.toContain('unbekanntem');
  });

  it('the hit card names the list entry by its id and the compared name', () => {
    expect(CHECK_UI.entryTitle('1234')).toBe('Listeneintrag 1234');
    expect(CHECK_UI.matchedOn('Erika Beispiel')).toBe('Treffer auf: Erika Beispiel');
    expect(CHECK_UI.otherAliases(3)).toContain('3');
  });

  it('control and bidirectional characters are shown as visible markers; the compared names stay unchanged', () => {
    const name = 'Erika Beis‮piel';
    expect(showControls(name)).toBe('Erika Beis⟦U+202E⟧piel');
    expect(showControls('a​b⁦c‏d­e﻿f\u0085g')).toBe(
      'a⟦U+200B⟧b⟦U+2066⟧c⟦U+200F⟧d⟦U+00AD⟧e⟦U+FEFF⟧f⟦U+0085⟧g',
    );
    expect(showControls('Ärzte Müller-Lüdenscheidt')).toBe('Ärzte Müller-Lüdenscheidt');
    expect(showControls('王小明 محمد Иван')).toBe('王小明 محمد Иван');
    expect(nameSimilarity(name, 'Erika Beispiel')).toBe(1); // comparison data is not touched
  });
});

/* ---------------------------------------------------------------- (8) backup restored without the list */

describe('a backup restored without the list', () => {
  it('forgets the record of the list: freshness says "Liste fehlt", the claim and the due task follow; the stored list is simply missing, not damaged', async () => {
    const s0: AppState = {
      ...emptyAppState(TODAY),
      mandates: [mandate({ id: '10001', name: 'Muster Holding GmbH' })],
    };
    const m = meta();
    const s1 = value(recordListSaved(s0, m, TODAY));
    const index = await buildSanctionIndex([E('9', ['Zzzz Qqqq'])], { yieldFn: tick });
    const t = sanctionTargetsOf(s1);
    const run = await screenTargets(t.targets, index, { yieldFn: tick });
    const s2 = value(
      recordRun(s1, {
        run,
        list: m,
        today: TODAY,
        notScreened: 0,
        resultHash: await runResultHash(run.hits),
      }),
    );
    expect([...sanctionStatus(s2, t.targets, TODAY).values()][0]!.status).toBe('geprueft');
    // the backup file: holds the record, not the list
    const file = value(await makeBackup(s2, TODAY));
    const read = await readBackupFile(file.text);
    if (!read.ok) throw new Error('read');
    expect(read.value.state.sanctions.list).toEqual(m);
    // the restore on a fresh vault
    const restored = value(restoredState(null, read.value, TODAY));
    expect(restored.sanctions.list).toBeNull();
    expect(restored.sanctions.lastRun).toEqual(s2.sanctions.lastRun);
    const st = sanctionStatus(restored, sanctionTargetsOf(restored).targets, TODAY);
    const f = [...st.values()][0]!;
    expect(f).toMatchObject({ status: 'nicht-geprueft', reason: 'liste-fehlt' });
    expect(STATUS_UI.reasons['liste-fehlt']).toMatch(/^Liste fehlt/);
    const due = sanctionDue(restored, TODAY);
    expect(due.due).toBe(true);
    expect(due.listMissing).toBe(true);
    expect(restored.logs.at(-1)!.kind).toBe('backup-restored');
    expect(JSON.stringify(restored.logs.at(-1)!)).toContain('sanctionListForgotten');
    const o = claimOutcome({
      state: restored,
      today: TODAY,
      result: run,
      resultListHash: HASH,
      recorded: true,
      loadedHash: null,
    });
    expect(o.claim).toBe(false);
    expect(o.blockers.map((b) => b.code)).toContain('list-missing');
    // no pointer in the store: "simply missing" (null), not an error code of a damaged list
    expect(await loadStoredListFlow(new MemoryStore(), s2)).toEqual({ ok: true, value: null });
    expect(SANCTION_UI.listMissing).toBe(
      'Es ist keine Sanktionsliste gespeichert: bitte neu laden.',
    );
    expect(SANCTION_UI.listMissing).not.toMatch(/beschädigt|unlesbar/);
    // loading the same file again (same checksum) makes the earlier run count again
    const again = value(recordListSaved(restored, m, TODAY));
    expect(
      [...sanctionStatus(again, sanctionTargetsOf(again).targets, TODAY).values()][0]!.status,
    ).toBe('geprueft');
  });
});
