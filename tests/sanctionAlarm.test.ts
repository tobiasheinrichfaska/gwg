// Round 35 (decision Tobias 2026-12-01): containing the alarm flood of the sanctions comparison. Example pairs, the weak-hit flag, a measurement with an
// INVENTED list (no network, no real list in the repository) that pins upper limits of the alarm rate and lower limits of the recall, and the index guarantee
// against the brute force for the new rules. The measurement against the REAL list is the manual script `npm run measure-alarm -- <file>`.
import {
  SANCTION_THRESHOLDS,
  buildSanctionIndex,
  candidateNames,
  companyNameSimilarity,
  isWeakMatch,
  nameSimilarity,
  screenTargets,
  tokensOf,
  type SanctionEntry,
  type SanctionTarget,
} from '../src/logic/index.ts';
import {
  makeCompanies,
  makeDisturbed,
  makeGenericCompanies,
  makePersons,
  makeRealisticList,
  type Party,
} from './alarmData.ts';
import { causeOf, measureAlarm, measureRecall } from './alarmMeasure.ts';
import { disturb, rng } from './sanctionHelpers.ts';
import { hitRows, hitCounts, queryHits } from '../src/ui/viewmodel/sanctionHits.ts';
import { randomState } from './storeHelpers.ts';

const P = SANCTION_THRESHOLDS.possible;
const yellow = (v: number) => v >= P - 1e-9;

describe('example pairs of the causes (round 35)', () => {
  it('the flood pairs of the audit are no hit any more', () => {
    expect(yellow(nameSimilarity('Sandra Groß', 'SATRA'))).toBe(false);
    expect(yellow(nameSimilarity('Fatima Sauer', 'FATSA'))).toBe(false);
    expect(yellow(nameSimilarity('Carina Hoffmann', 'Marine'))).toBe(false);
    expect(yellow(companyNameSimilarity('Schäfer Energie Projekt e.K.', 'Energiya'))).toBe(false);
    expect(yellow(companyNameSimilarity('Dietrich Immobilienverwaltung UG', 'UGC'))).toBe(false);
    // two words that each differ by a letter, with no equal word as an anchor
    expect(yellow(nameSimilarity('Jung Bau', 'Aung Aung'))).toBe(false);
    expect(yellow(nameSimilarity('Igor Becker', 'Igor Nikolaevich Bezler'))).toBe(false);
  });

  it('real partial and disturbed names stay hits', () => {
    expect(yellow(nameSimilarity('Putn', 'Wladimir Putin'))).toBe(true);
    expect(yellow(nameSimilarity('Smith', 'John Smyth Jones'))).toBe(true);
    expect(yellow(nameSimilarity('Jan Ali', 'Jon Ali Baba'))).toBe(true);
    expect(yellow(nameSimilarity('Hans Müller', 'Hans Peter Müller'))).toBe(true);
    expect(yellow(nameSimilarity('Hans Mueller', 'Müller Hans Peter'))).toBe(true);
    expect(yellow(nameSimilarity('J. Dupont', 'Jean Dupont'))).toBe(true);
    expect(yellow(nameSimilarity('Dr. Ahmed Al-Hassan', 'Ahmad Alhassan'))).toBe(true);
    expect(yellow(nameSimilarity('Igor Bezlr', 'Igor Nikolaevich Bezler'))).toBe(true); // one typo in a six-letter surname
    expect(yellow(companyNameSimilarity('Alpha Trading GmbH', 'Alpha Trading LLC'))).toBe(true);
    expect(yellow(companyNameSimilarity('Sovcomflot GmbH', 'Sovkomflot'))).toBe(true);
    expect(yellow(nameSimilarity('王小明', '王小民'))).toBe(true);
  });

  it('weak hits: one close short list word, or only generic company words; they stay hits', () => {
    // one list word of at most 6 letters that is close but not equal
    expect(yellow(nameSimilarity('Marie-Luise Huber', 'Marine'))).toBe(true);
    expect(isWeakMatch('person', 'Marie-Luise Huber', 'Marine')).toBe(true);
    expect(isWeakMatch('person', 'Petra Sauer', 'Saber')).toBe(true);
    // equal word: a normal hit (a real mononym of the list)
    expect(isWeakMatch('person', 'Yusuf Ziegler', 'Yusuf')).toBe(false);
    // the party side is the single typo'd word: not weak ('Putn' is the party)
    expect(isWeakMatch('person', 'Putn', 'Wladimir Putin')).toBe(false);
    // a longer list word is not weak
    expect(isWeakMatch('person', 'Christa Sauer', 'Chrisla')).toBe(false);
    // whole name: never weak
    expect(isWeakMatch('person', 'Erika Beispiel', 'Erika Beispeil')).toBe(false);
    // companies: only generic words carry the partial-name match
    expect(
      yellow(
        companyNameSimilarity('International UG', 'Korea International Exhibition Corporation'),
      ),
    ).toBe(true);
    expect(
      isWeakMatch('gesellschaft', 'International UG', 'Korea International Exhibition Corporation'),
    ).toBe(true);
    expect(
      isWeakMatch('gesellschaft', 'Immobilien Holding GmbH', 'Alfa Immobilien Holding Trust'),
    ).toBe(true);
    // a strong common word makes it a normal hit
    expect(isWeakMatch('gesellschaft', 'Zarya Holding GmbH', 'Zarya Holding Trust')).toBe(false);
    expect(isWeakMatch('gesellschaft', 'Alpha Trading GmbH', 'Alpha Trading LLC')).toBe(false);
    // not a hit at all: not weak
    expect(isWeakMatch('gesellschaft', 'Müller Bau GmbH', 'Zarya')).toBe(false);
  });

  it('an entry is weak only when EVERY name of it that reaches the threshold is weak', async () => {
    const entries: SanctionEntry[] = [
      { id: 'A', kind: 'person', names: ['Marine'], births: [], source: '', program: '' },
      {
        id: 'B',
        kind: 'person',
        names: ['Marine', 'Marie Luise Huber'],
        births: [],
        source: '',
        program: '',
      },
    ];
    const index = await buildSanctionIndex(entries, { yieldFn: async () => {} });
    const t: SanctionTarget = {
      key: 't',
      kind: 'person',
      name: 'Marie-Luise Huber',
      birth: null,
      fp: 'f',
    };
    const run = await screenTargets([t], index, { yieldFn: async () => {} });
    const byId = Object.fromEntries(run.hits.map((h) => [h.entry.id, h]));
    expect(byId.A?.weak).toBe(true);
    expect(byId.B?.weak).toBe(false); // the alias 'Marie Luise Huber' is the whole name
    expect(run.complete).toBe(true);
  });
});

describe('the hit list ranks weak hits last, filters them and never hides them', () => {
  it('order, filter and counts', async () => {
    const entries: SanctionEntry[] = [
      { id: 'W', kind: 'person', names: ['Marine'], births: [], source: '', program: '' },
      { id: 'N', kind: 'person', names: ['Yusuf'], births: [], source: '', program: '' },
    ];
    const index = await buildSanctionIndex(entries, { yieldFn: async () => {} });
    const targets: SanctionTarget[] = [
      { key: 'a', kind: 'person', name: 'Marie-Luise Huber', birth: null, fp: 'fa' },
      { key: 'b', kind: 'person', name: 'Yusuf Ziegler', birth: null, fp: 'fb' },
    ];
    const run = await screenTargets(targets, index, { yieldFn: async () => {} });
    expect(run.hits).toHaveLength(2);
    const state = randomState(rng(1), 0);
    const rows = hitRows(state, run.hits);
    expect(rows.map((r) => r.hit.entry.id)).toEqual(['N', 'W']); // normal before weak, though 'W' has the same similarity
    const counts = hitCounts(rows);
    expect(counts.schwach).toBe(1);
    expect(counts.offen).toBe(2); // the weak hit is OPEN: it counts for "Keine Treffer"
    expect(queryHits(rows, 'schwach', '').map((r) => r.hit.entry.id)).toEqual(['W']);
    expect(queryHits(rows, 'offen', '')).toHaveLength(2);
  });
});

/** The partial-name rule as it was before round 35 (fuzzy word partner at ratio >= 0.66, any number of words): the reference of "before". */
function legacyHit(party: string, listName: string): boolean {
  if (yellow(nameSimilarity(party, listName))) return true;
  const [ta, tb] = [tokensOf(party), tokensOf(listName)];
  if (ta.length === 0 || tb.length === 0 || ta.length === tb.length) return false;
  const [short, long] = ta.length <= tb.length ? [ta, tb] : [tb, ta];
  if (short.join('').length < 2) return false;
  const ratio = (x: string, y: string) => {
    const m = Math.max(x.length, y.length);
    let prev = Array.from({ length: y.length + 1 }, (_, i) => i);
    for (let i = 1; i <= x.length; i++) {
      const cur = [i];
      for (let j = 1; j <= y.length; j++)
        cur[j] = Math.min(
          (prev[j] as number) + 1,
          (cur[j - 1] as number) + 1,
          (prev[j - 1] as number) + (x[i - 1] === y[j - 1] ? 0 : 1),
        );
      prev = cur;
    }
    return 1 - (prev[y.length] as number) / m;
  };
  return short.every(
    (t) => long.includes(t) || (t.length >= 3 && long.some((u) => ratio(t, u) >= 0.66)),
  );
}

describe('alarm rate and recall with an invented list (regression protection)', () => {
  it('the flood is gone: persons and companies, with the old rule as the reference', async () => {
    const entries = makeRealisticList(1500, 21);
    const persons = makePersons(2000, 11);
    const firms = makeCompanies(1000, 12);
    const generic = makeGenericCompanies(300, 14);
    const names = entries.flatMap((e) => e.names);
    const legacyShare = (parties: Party[]) => {
      let n = 0;
      for (const p of parties) if (names.some((nm) => legacyHit(p.name, nm))) n++;
      return n / parties.length;
    };
    const P1 = await measureAlarm(entries, persons, 3);
    const F1 = await measureAlarm(entries, firms, 3);
    const G1 = await measureAlarm(entries, generic, 3);
    // before: the old rule floods (reference computed here, not remembered)
    expect(legacyShare(persons)).toBeGreaterThan(0.3);
    // after: upper limits (measured 2026-12-01: persons any 16.6 %, normal 6.2 %; firms any 4.8 %, normal 1.3 %; the invented list is harsher than the real EU list,
    // where the same rules gave 7.7 % / 2.5 % and 4.3 % / 1.1 %)
    expect(P1.withYellow / P1.parties).toBeLessThan(0.22);
    expect(P1.withNormalYellow / P1.parties).toBeLessThan(0.09);
    expect(F1.withYellow / F1.parties).toBeLessThan(0.08);
    expect(F1.withNormalYellow / F1.parties).toBeLessThan(0.03);
    expect(P1.withRed + F1.withRed).toBe(0);
    // companies named only with generic words: nearly all of the hits are weak (ranked last), none is hidden
    expect(G1.weakHits / Math.max(1, G1.yellowHits)).toBeGreaterThan(0.7);
    expect(G1.yellowHits).toBeGreaterThan(10);
    // weak hits are part of the yellow hits: nothing disappears from the count
    expect(P1.weakHits).toBeLessThanOrEqual(P1.yellowHits);
    expect(P1.weakHits).toBeGreaterThan(50);
    // the dominating cause is now the weak single-word rule, not the normal flood
    expect(P1.causes[0]?.cause).toMatch(/^SCHWACH teilname-fuzzy\/liste-1wort-kurz/);
  }, 600_000);

  it('real disturbed names are still found (recall)', () => {
    const entries = makeRealisticList(1500, 21);
    const set = makeDisturbed(entries, 3000, 13);
    expect(set).toHaveLength(3000);
    const r = measureRecall(entries, set);
    const rate = (how: string) => (r.by[how]?.[0] ?? 0) / (r.by[how]?.[1] ?? 1);
    // no loss at all for the structural disturbances
    for (const how of [
      'wort-weg',
      'woerter-vertauscht',
      'initiale',
      'titel',
      'rechtsform',
      'gross-klein',
      'teilname-tippfehler',
    ])
      expect(rate(how), how).toBeGreaterThan(0.99);
    // typos: found through the whole-name rule; a typo in a word of four letters or fewer inside a longer party name is the known limit
    expect(rate('tippfehler')).toBeGreaterThan(0.72);
    expect(rate('umlaut')).toBeGreaterThan(0.72);
    expect(rate('zusatzwort-tippfehler')).toBeGreaterThan(0.65);
    expect(r.found / r.total).toBeGreaterThan(0.84);
  }, 120_000);
});

describe('index guarantee for the new scorer: the candidates contain every pair at or above the threshold', () => {
  it('5000+ random and disturbed parties against the brute force, every part counted', async () => {
    const entries = makeRealisticList(420, 5);
    const index = await buildSanctionIndex(entries, { yieldFn: async () => {} });
    const r = rng(77);
    const targets: Party[] = [];
    const names = entries.flatMap((e) => e.names);
    for (const d of makeDisturbed(entries, 2300, 9)) targets.push({ kind: d.kind, name: d.name });
    for (const p of makePersons(900, 3)) targets.push(p);
    for (const p of makeCompanies(500, 4)) targets.push(p);
    for (const p of makeGenericCompanies(200, 6)) targets.push(p);
    for (let i = 0; i < 1100; i++) {
      const base = names[Math.floor(r() * names.length)] as string;
      targets.push({ kind: r() < 0.4 ? 'gesellschaft' : 'person', name: disturb(base, r) });
    }
    for (const w of ['Li', 'Wu', 'Ana', 'Bo Li', 'Ali', 'Xu', 'Jo Ka', 'Omar', 'Marie', 'Yusuf'])
      for (let k = 0; k < 20; k++)
        targets.push({ kind: k % 2 === 0 ? 'person' : 'gesellschaft', name: w });
    expect(targets.length).toBeGreaterThanOrEqual(5000);
    const seen: Record<string, number> = {};
    let missed = 0;
    let hits = 0;
    let compared = 0;
    for (const t of targets) {
      if (Number.isNaN(nameSimilarity(t.name, t.name))) continue;
      const cands = await candidateNames(index, t);
      for (let n = 0; n < index.names.length; n++) {
        const nm = index.names[n] as string;
        const sim =
          t.kind === 'gesellschaft'
            ? companyNameSimilarity(t.name, nm)
            : nameSimilarity(t.name, nm);
        compared++;
        if (!yellow(sim)) continue;
        hits++;
        const cause = causeOf(t.kind, t.name, nm)
          .cause.replace(/\/.*$/, '')
          .replace(/^firmenkern$/, 'firmenkern');
        seen[cause] = (seen[cause] ?? 0) + 1;
        if (isWeakMatch(t.kind, t.name, nm)) seen.schwach = (seen.schwach ?? 0) + 1;
        if (!cands.has(n)) {
          missed++;
          expect.soft(`${t.kind}:${t.name} / ${nm}`).toBe('found');
        }
      }
    }
    // every part of the rule really occurs in the data (the count is the evidence that the test tests something)
    expect(hits).toBeGreaterThan(1500);
    expect(seen.gesamtname ?? 0).toBeGreaterThan(200);
    expect(seen['teilname-fuzzy'] ?? 0).toBeGreaterThan(30);
    expect(seen['teilname-exact'] ?? 0).toBeGreaterThan(100);
    expect(seen.initialen ?? 0).toBeGreaterThan(20);
    expect(seen.schwach ?? 0).toBeGreaterThan(30);
    expect(compared).toBeGreaterThan(1_000_000);
    expect(missed).toBe(0);
  }, 900_000);
});
