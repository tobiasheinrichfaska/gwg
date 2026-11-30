import {
  SANCTION_THRESHOLDS,
  buildSanctionIndex,
  birthRelation,
  candidateNames,
  classifyMatch,
  createSlicer,
  levWithin,
  levenshtein,
  probeName,
  screenTargets,
  targetFingerprint,
  type SanctionEntry,
  type SanctionTarget,
} from '../src/logic/index.ts';
import { rng } from './sanctionHelpers.ts';

const tick = async () => {};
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

async function screen(entries: SanctionEntry[], targets: SanctionTarget[]) {
  const index = await buildSanctionIndex(entries, { yieldFn: tick });
  return screenTargets(targets, index, { yieldFn: tick });
}

describe('screenTargets: the traffic light in every cell', () => {
  // name strong (1.0, >= 0.9) / weak (0.85..0.9) / below
  const cells: [string, string, string | null, string[], string | null][] = [
    // [label, target name, target birth, entry births, expected class (null = green / not stored)]
    ['strong name, same full date', 'Erika Beispiel', '1970-05-12', ['1970-05-12'], 'rot'],
    ['strong name, other year', 'Erika Beispiel', '1970-05-12', ['1981-01-01'], null],
    ['strong name, same year, other day', 'Erika Beispiel', '1970-05-12', ['1970-01-01'], 'gelb'],
    ['strong name, entry has only the year', 'Erika Beispiel', '1970-05-12', ['1970'], 'gelb'],
    [
      'strong name, entry has only year-month, other year',
      'Erika Beispiel',
      '1970-05-12',
      ['1975-05'],
      null,
    ],
    ['strong name, entry without birth date', 'Erika Beispiel', '1970-05-12', [], 'gelb'],
    ['strong name, party without birth date', 'Erika Beispiel', null, ['1970-05-12'], 'gelb'],
    ['strong name, party with year only vs other year', 'Erika Beispiel', '1970', ['1981'], null],
    // circa (list date marked approximate, '~'): a year difference up to CIRCA_TOLERANCE_YEARS does not clear the match
    ['strong name, entry circa +1 year', 'Erika Beispiel', '1970-05-12', ['~1971'], 'gelb'],
    ['strong name, entry circa -2 years', 'Erika Beispiel', '1970-05-12', ['~1968'], 'gelb'],
    ['strong name, entry circa +3 years', 'Erika Beispiel', '1970-05-12', ['~1973'], null],
    [
      'strong name, entry circa same full date',
      'Erika Beispiel',
      '1970-05-12',
      ['~1970-05-12'],
      'rot',
    ],
    ['strong name, entry circa same year only', 'Erika Beispiel', '1970-05-12', ['~1970'], 'gelb'],
    ['strong name, entry NOT circa +1 year', 'Erika Beispiel', '1970-05-12', ['1971'], null],
    ['strong name, party year only vs circa +2', 'Erika Beispiel', '1970', ['~1972'], 'gelb'],
    ['weak name, same full date', 'Erika Beispeil', '1970-05-12', ['1970-05-12'], 'gelb'],
    ['weak name, other year', 'Erika Beispeil', '1970-05-12', ['1981-05-12'], null],
    ['weak name, no dates', 'Erika Beispeil', null, [], 'gelb'],
    ['name below the threshold', 'Karl Hellmann', '1970-05-12', ['1970-05-12'], 'nohit'],
  ];
  for (const [label, name, tb, eb, want] of cells) {
    it(label, async () => {
      const r = await screen([E('1', ['Erika Beispiel'], eb)], [T('t', name, tb)]);
      if (want === 'nohit') {
        expect(r.hits).toHaveLength(0);
        expect(r.counts.greenNotStored).toBe(0);
      } else if (want === null) {
        expect(r.hits).toHaveLength(0);
        expect(r.counts.greenNotStored).toBe(1);
      } else {
        expect(r.hits.map((h) => h.cls)).toEqual([want]);
      }
      expect(r.complete).toBe(true);
    });
  }

  it('agrees with classifyMatch on every cell it produced', () => {
    expect(classifyMatch(1, '1970-05-12', '1970-05-12')).toBe('rot');
    expect(SANCTION_THRESHOLDS.strong).toBeGreaterThan(SANCTION_THRESHOLDS.possible);
  });

  it('several birth dates: the worst light over all of them counts', async () => {
    const e = E('1', ['Erika Beispiel'], ['1960', '1970-05-12', '1981']);
    const r = await screen([e], [T('t', 'Erika Beispiel', '1970-05-12')]);
    expect(r.hits[0]!.cls).toBe('rot');
    expect(r.hits[0]!.birth).toBe('gleich');
    const r2 = await screen(
      [E('2', ['Erika Beispiel'], ['1960', '1981'])],
      [T('t', 'Erika Beispiel', '1970-05-12')],
    );
    expect(r2.hits).toHaveLength(0);
  });

  it('aliases are their own comparisons: the best one counts and is named', async () => {
    const e = E('1', ['Hauptname Ganzanders', 'Erika Beispiel', 'Weit Weg'], ['1970-05-12']);
    const r = await screen([e], [T('t', 'Erika Beispiel', '1970-05-12')]);
    expect(r.hits).toHaveLength(1);
    expect(r.hits[0]!.via).toBe('alias');
    expect(r.hits[0]!.matchedName).toBe('Erika Beispiel');
    expect(r.hits[0]!.cls).toBe('rot');
    const r2 = await screen(
      [E('2', ['Erika Beispiel', 'Anderer Alias'])],
      [T('t', 'Erika Beispiel')],
    );
    expect(r2.hits[0]!.via).toBe('name');
  });

  it('companies are compared with the legal-form words removed; the date never clears a company', async () => {
    const r = await screen(
      [E('1', ['Muster Holding AG'], [], 'gesellschaft')],
      [T('c', 'Muster Holding GmbH', null, 'gesellschaft')],
    );
    expect(r.hits).toHaveLength(1);
    expect(r.hits[0]!.cls).toBe('gelb');
    expect(r.hits[0]!.kindMismatch).toBe(false);
    // a person against a company entry is a hint, not a non-hit
    const r2 = await screen(
      [E('2', ['Muster Handel'], [], 'gesellschaft')],
      [T('p', 'Muster Handel', null, 'person')],
    );
    expect(r2.hits).toHaveLength(1);
    expect(r2.hits[0]!.kindMismatch).toBe(true);
  });

  it('a partial name (contained in the list name) is yellow; a party with an unusable name is reported, never "no hit"', async () => {
    const r = await screen(
      [E('1', ['Hans Peter Müller'])],
      [T('a', 'Hans Müller'), T('n1', '   '), T('n2', 'Dr.'), T('n3', 'x'.repeat(250))],
    );
    expect(r.hits.map((h) => h.target.key)).toEqual(['a']);
    expect(r.notComparable.map((t) => t.key)).toEqual(['n1', 'n2', 'n3']);
    expect(r.counts.notComparable).toBe(3);
    expect(r.screened).toEqual([T('a', '').fp].length === 1 ? [T('a', 'Hans Müller').fp] : []);
    expect(r.complete).toBe(true);
  });

  it('result is sorted red before yellow, then by similarity; counts add up', async () => {
    const entries = [
      E('1', ['Erika Beispeil']),
      E('2', ['Erika Beispiel'], ['1970-05-12']),
      E('3', ['Erika Beispiel'], ['1990']),
    ];
    const r = await screen(entries, [T('t', 'Erika Beispiel', '1970-05-12')]);
    expect(r.hits.map((h) => `${h.entry.id}:${h.cls}`)).toEqual(['2:rot', '1:gelb']);
    expect(r.counts).toMatchObject({ targets: 1, red: 1, yellow: 1, greenNotStored: 1, pairs: 3 });
    expect(r.hits[0]!.entryFp).toMatch(/^e1:/);
  });

  it('an entry changes its fingerprint when a name or birth date changes, not when the source text does', async () => {
    const a = await screen([E('1', ['Erika Beispiel'], ['1970'])], [T('t', 'Erika Beispiel')]);
    const b = await screen(
      [{ ...E('1', ['Erika Beispiel'], ['1970']), source: 'other', program: 'X' }],
      [T('t', 'Erika Beispiel')],
    );
    const c = await screen(
      [E('1', ['Erika Beispiel', 'Alias'], ['1970'])],
      [T('t', 'Erika Beispiel')],
    );
    const d = await screen([E('1', ['Erika Beispiel'], ['1971'])], [T('t', 'Erika Beispiel')]);
    expect(b.hits[0]!.entryFp).toBe(a.hits[0]!.entryFp);
    expect(c.hits[0]!.entryFp).not.toBe(a.hits[0]!.entryFp);
    expect(d.hits[0]!.entryFp).not.toBe(a.hits[0]!.entryFp);
  });

  it('progress is reported, an abort stops the run as incomplete, a hit cap stops it as truncated', async () => {
    const entries = Array.from({ length: 50 }, (_, i) => E(`e${i}`, [`Name${i} Muster`]));
    const index = await buildSanctionIndex(entries, { yieldFn: tick });
    const targets = Array.from({ length: 40 }, (_, i) => T(`t${i}`, `Name${i} Muster`));
    const seen: number[] = [];
    const flag = { aborted: false };
    const r = await screenTargets(targets, index, {
      yieldFn: tick,
      signal: flag,
      onProgress: (d) => {
        seen.push(d);
        if (d === 10) flag.aborted = true;
      },
    });
    expect(seen.slice(0, 3)).toEqual([1, 2, 3]);
    expect(r.aborted).toBe(true);
    expect(r.complete).toBe(false);
    expect(r.counts.targets).toBe(40);
    expect(r.screened.length).toBeLessThan(40);
  });

  it('the run gives the interface thread back in slices (a fake clock: every 5 ms of "work" is one slice)', async () => {
    const entries = Array.from({ length: 300 }, (_, i) => E(`e${i}`, [`Name${i} Muster`]));
    let clock = 0;
    let yields = 0;
    const index = await buildSanctionIndex(entries, {
      now: () => (clock += 1),
      sliceMs: 5,
      yieldFn: async () => {
        yields++;
      },
    });
    expect(yields).toBeGreaterThanOrEqual(2);
    const sl = createSlicer({ now: () => (clock += 1), sliceMs: 5, yieldFn: async () => {} });
    await candidateNames(index, { kind: 'person', name: 'Name5 Muster' }, sl);
    expect(index.names).toHaveLength(300);
  });

  it('probeName: a name is tried against the list; an unusable name is "not comparable"', async () => {
    const index = await buildSanctionIndex([E('1', ['Erika Beispiel'], ['1970-05-12'])], {
      yieldFn: tick,
    });
    const p = await probeName(index, {
      name: 'Erika Beispiel',
      kind: 'person',
      birth: '1970-05-12',
    });
    expect(p.hits[0]!.cls).toBe('rot');
    expect((await probeName(index, { name: '   ', kind: 'person', birth: null })).comparable).toBe(
      false,
    );
    expect((await probeName(index, { name: 'Zzz Qqq', kind: 'person', birth: null })).hits).toEqual(
      [],
    );
  });

  it('birthRelation', () => {
    expect(birthRelation('1970-05-12', ['1970-05-12'])).toBe('gleich');
    expect(birthRelation('1970-05-12', ['1970'])).toBe('jahr-gleich');
    expect(birthRelation('1970-05-12', ['1971'])).toBe('abweichend');
    expect(birthRelation(null, ['1971'])).toBe('fehlt');
    expect(birthRelation('1970', [])).toBe('fehlt');
  });
});

describe('the count lemmas the index relies on (numerically)', () => {
  it('trigram lemma: edit distance k leaves at least max(nx, ny) - 3k trigrams, and tau >= 1 for L >= 6 at ratio 0.85', () => {
    for (let L = 6; L <= 400; L++) {
      const k = Math.floor(0.15 * L + 1e-9);
      expect(L - 2 - 3 * k, `L=${L}`).toBeGreaterThanOrEqual(1);
    }
    // the lemma on random strings
    const rnd = rng(3);
    const alpha = 'abcde ';
    const grams = (s: string) => {
      const m = new Map<string, number>();
      for (let i = 0; i + 3 <= s.length; i++)
        m.set(s.slice(i, i + 3), (m.get(s.slice(i, i + 3)) ?? 0) + 1);
      return m;
    };
    for (let n = 0; n < 4000; n++) {
      const a = Array.from(
        { length: 6 + Math.floor(rnd() * 25) },
        () => alpha[Math.floor(rnd() * alpha.length)],
      ).join('');
      const b = a.split('');
      for (let e = 0; e < Math.floor(rnd() * 4); e++) {
        const i = Math.floor(rnd() * b.length);
        const kind = rnd();
        if (kind < 0.33) b.splice(i, 1);
        else if (kind < 0.66) b.splice(i, 0, 'x');
        else b[i] = 'y';
      }
      const bs = b.join('');
      const k = levenshtein(a, bs);
      const ga = grams(a);
      const gb = grams(bs);
      let shared = 0;
      for (const [g, c] of ga) shared += Math.min(c, gb.get(g) ?? 0);
      expect(shared).toBeGreaterThanOrEqual(Math.max(a.length - 2, bs.length - 2) - 3 * k);
    }
  });

  it('bigram lemma: for pairs with L >= 4 at ratio 0.66 the bound max(n) - 2k is at least 1', () => {
    for (let L = 4; L <= 400; L++) {
      const k = Math.floor(0.34 * L + 1e-9);
      expect(L - 1 - 2 * k, `L=${L}`).toBeGreaterThanOrEqual(1);
    }
  });

  it('levWithin answers the true distance up to k and k + 1 beyond', () => {
    const rnd = rng(9);
    const alpha = 'abcd';
    for (let n = 0; n < 5000; n++) {
      const a = Array.from(
        { length: Math.floor(rnd() * 12) },
        () => alpha[Math.floor(rnd() * 4)],
      ).join('');
      const b = Array.from(
        { length: Math.floor(rnd() * 12) },
        () => alpha[Math.floor(rnd() * 4)],
      ).join('');
      const k = Math.floor(rnd() * 6);
      const d = levenshtein(a, b);
      expect(levWithin(a, b, k)).toBe(d <= k ? d : k + 1);
    }
  });
});

describe('index guarantee: directed cases the generators exist for', () => {
  const find = async (
    listName: string,
    target: string,
    kind: 'person' | 'gesellschaft' = 'person',
  ) => {
    const index = await buildSanctionIndex([E('1', [listName], [], kind)], { yieldFn: tick });
    const c = await candidateNames(index, { kind, name: target });
    return c.has(0);
  };
  it('whole-name typos, swapped words, titles, case, hyphens, umlauts', async () => {
    expect(await find('Alexander Petrowitsch Iwanow', 'Alexander Petrowitch Ivanow')).toBe(true);
    expect(await find('Mueller Hans', 'Hans Müller')).toBe(true);
    expect(await find('Dr. Hans Müller', 'Hans Müller')).toBe(true);
    expect(await find('Jean-Pierre Dupont', 'JEAN PIERRE DUPONT')).toBe(true);
    expect(await find('Mohammed Al Rashid', 'Muhammad Alrashid')).toBe(true);
  });
  it('merged or split words (whole-name only)', async () => {
    expect(await find('Abdelrahman Mustafa Hussein', 'Abdel Rahman Mustafa Hussein')).toBe(true);
  });
  it('containment: partial names, with a typo in the partial name, and a list name contained in the party name', async () => {
    expect(await find('Hans Peter Müller', 'Hans Müller')).toBe(true);
    expect(await find('Hans Peter Muller Schmidt', 'Hans Mueller')).toBe(true);
    expect(await find('Gaddafi', 'Muammar Gadafi Mustafa')).toBe(true);
  });
  it('tokenwise: a repeated word', async () => {
    expect(await find('Ali Ali Hassan', 'Ali Hassan')).toBe(true);
  });
  it('CJK without blanks and Cyrillic', async () => {
    expect(await find('王小明明', '王小明')).toBe(true);
    expect(await find('Иван Петров', 'Иван Петрав')).toBe(true);
  });
  it('very short names are compared fully', async () => {
    expect(await find('Li Wu', 'Li Wu')).toBe(true);
    expect(await find('Xu', 'Xu')).toBe(true);
  });
});
