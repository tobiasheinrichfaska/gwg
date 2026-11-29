import {
  SANCTION_LIST_MAX_AGE_DAYS,
  decideCheck,
  deserializeIndex,
  listAgeDays,
  listIsStale,
  openChecks,
  parseSanctionList,
  screenAll,
  screenPerson,
  serializeIndex,
} from '../src/logic/sanctionList.ts';
import type { SanctionIndex, ScreenHit } from '../src/logic/sanctionList.ts';
import type { Person, SanctionCheck } from '../src/logic/index.ts';

const XML = `<?xml version="1.0"?>
<export generationDate="2026-11-20T10:00:00.000+01:00" xmlns="http://eu.example/fsd">
  <sanctionEntity logicalId="101">
    <subjectType code="person" classificationCode="P"/>
    <nameAlias wholeName="Jürgen Müller" firstName="Jürgen" lastName="Müller"/>
    <nameAlias wholeName="Jurgen Muller"></nameAlias>
    <nameAlias wholeName="Jürgen Müller"/>
    <birthdate birthdate="1970-05-01" year="1970"/>
    <birthdate year="1971"/>
  </sanctionEntity>
  <sanctionEntity logicalId="102">
    <subjectType code="enterprise"/>
    <nameAlias wholeName="Smith &amp; Sons &lt;Trading&gt; &quot;Ltd&quot; &apos;X&apos; &#65;&#x42;"/>
  </sanctionEntity>
  <sanctionEntity logicalId="103">
    <subjectType code="weird"/>
    <nameAlias firstName="Ivan" lastName="Petrov"/>
    <birthdate/>
  </sanctionEntity>
</export>`;

const person = (over: Partial<Person> = {}): Person => ({
  id: 'p1',
  mandateId: '10001',
  role: 'inhaber',
  firstName: 'Jürgen',
  lastName: 'Müller',
  birth: '1970-05-01',
  birthPlace: '',
  nationality: '',
  ...over,
});

const parsed = () => {
  const r = parseSanctionList(XML);
  if (!r.ok) throw new Error('parse');
  return r.value;
};

describe('parseSanctionList', () => {
  it('reads date, types, names, births and decodes entities', () => {
    const idx = parsed();
    expect(idx.listDate).toBe('2026-11-20');
    expect(idx.entries).toHaveLength(3);
    const [a, b, c] = idx.entries;
    expect(a).toEqual({
      id: '101',
      type: 'person',
      names: ['Jürgen Müller', 'Jurgen Muller'],
      births: ['1970-05-01', '1971'],
    });
    expect(b?.type).toBe('unternehmen');
    expect(b?.names).toEqual(['Smith & Sons <Trading> "Ltd" \'X\' AB']);
    expect(b?.births).toEqual([]);
    expect(c?.type).toBe('sonstige');
    expect(c?.names).toEqual(['Ivan Petrov']);
    expect(c?.births).toEqual([]);
  });
  it('handles a missing generation date and a missing birthdate attribute', () => {
    const r = parseSanctionList(
      '<export><sanctionEntity logicalId="1"><nameAlias wholeName="A B"/></sanctionEntity></export>',
    );
    expect(r).toEqual({
      ok: true,
      value: {
        listDate: null,
        entries: [{ id: '1', type: 'sonstige', names: ['A B'], births: [] }],
      },
    });
  });
  it('tolerates a > inside an attribute value and namespace prefixes', () => {
    const r = parseSanctionList(
      '<x:sanctionEntity logicalId="7"><x:nameAlias wholeName="A > B"/></x:sanctionEntity>',
    );
    expect(r.ok && r.value.entries[0]?.names).toEqual(['A > B']);
  });
  it('fails with bad-list for garbage', () => {
    for (const s of ['', 'hello', '<export></export>', '{"a":1}', '<<<>>>']) {
      expect(parseSanctionList(s)).toEqual({ ok: false, reason: 'bad-list' });
    }
  });
  it('is fast on a large input', () => {
    const one =
      '<sanctionEntity logicalId="1"><subjectType code="person"/><nameAlias wholeName="Aaa Bbb"/><birthdate year="1970"/></sanctionEntity>\n';
    const t = Date.now();
    const r = parseSanctionList(
      `<export generationDate="2026-01-01">${one.repeat(100_000)}</export>`,
    );
    expect(r.ok && r.value.entries).toHaveLength(100_000);
    expect(Date.now() - t).toBeLessThan(5000);
  });
});

describe('serialization', () => {
  it('round-trips', () => {
    const idx = parsed();
    const back = deserializeIndex(serializeIndex(idx));
    expect(back).toEqual({ ok: true, value: idx });
  });
  it('rejects garbage', () => {
    for (const s of [
      '',
      'nope',
      'null',
      '[]',
      '{}',
      '{"v":2,"d":null,"e":[]}',
      '{"v":1,"d":"x","e":[]}',
      '{"v":1,"d":null,"e":[["1","alien",[],[]]]}',
      '{"v":1,"d":null,"e":[["1","person",[1],[]]]}',
      '{"v":1,"d":null,"e":[["1","person",[],["19"]]]}',
      '{"v":1,"d":null,"e":[5]}',
    ]) {
      expect(deserializeIndex(s)).toEqual({ ok: false, reason: 'bad-list' });
    }
  });
});

describe('screenPerson', () => {
  const idx = parsed();
  it('is red for the same name (umlaut variants, word order) with the exact birth date', () => {
    for (const [f, l] of [
      ['Jürgen', 'Müller'],
      ['Juergen', 'Mueller'],
      ['Müller', 'Jürgen'],
    ]) {
      const hits = screenPerson(person({ firstName: f ?? '', lastName: l ?? '' }), idx);
      expect(hits[0]?.entryId).toBe('101');
      expect(hits[0]?.result).toBe('rot');
      expect(hits[0]?.similarity).toBe(1);
    }
  });
  it('is yellow when the birth date is unknown or only the year matches', () => {
    expect(screenPerson(person({ birth: null }), idx)[0]?.result).toBe('gelb');
    expect(screenPerson(person({ birth: '1971-02-02' }), idx)[0]?.result).toBe('gelb');
  });
  it('a clearly different birth year clears the hit', () => {
    expect(screenPerson(person({ birth: '1980-01-01' }), idx)).toEqual([]);
  });
  it('takes the most severe class over several births', () => {
    expect(screenPerson(person({ birth: '1970-05-01' }), idx)[0]?.result).toBe('rot');
  });
  it('treats an entry without births as unknown (yellow)', () => {
    const hits = screenPerson(
      person({ firstName: 'Ivan', lastName: 'Petrov', birth: '1990-01-01' }),
      idx,
    );
    expect(hits).toHaveLength(1);
    expect(hits[0]?.result).toBe('gelb');
  });
  it('is green for different names and for empty names', () => {
    expect(screenPerson(person({ firstName: 'Anna', lastName: 'Schmidt' }), idx)).toEqual([]);
    expect(screenPerson(person({ firstName: '', lastName: '' }), idx)).toEqual([]);
  });
  it('sorts worst first', () => {
    const two: SanctionIndex = {
      listDate: null,
      entries: [
        { id: 'a', type: 'person', names: ['Hans Meier'], births: [] },
        { id: 'b', type: 'person', names: ['Hans Meier'], births: ['1970-05-01'] },
      ],
    };
    const hits = screenPerson(person({ firstName: 'Hans', lastName: 'Meier' }), two);
    expect(hits.map((h: ScreenHit) => [h.entryId, h.result])).toEqual([
      ['b', 'rot'],
      ['a', 'gelb'],
    ]);
  });
});

function rng(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}
const syll = [
  'an',
  'ka',
  'ov',
  'mi',
  'el',
  'sch',
  'mu',
  'ller',
  'ha',
  'ns',
  'ra',
  'li',
  'ber',
  'ta',
  'iv',
  'ng',
  'zo',
  'ei',
];
function name(r: () => number): string {
  const word = () =>
    Array.from({ length: 1 + Math.floor(r() * 3) }, () => syll[Math.floor(r() * syll.length)]).join(
      '',
    );
  return `${word()} ${word()}`;
}
function mutate(n: string, r: () => number): string {
  const chars = [...n];
  const k = Math.floor(r() * 3);
  for (let i = 0; i < k && chars.length > 2; i++) {
    const pos = Math.floor(r() * chars.length);
    const op = Math.floor(r() * 3);
    if (op === 0) chars.splice(pos, 1);
    else if (op === 1) chars.splice(pos, 0, 'abcdefghij'[Math.floor(r() * 10)]!);
    else chars[pos] = 'xyz'[Math.floor(r() * 3)]!;
  }
  return chars.join('');
}

describe('pre-filter', () => {
  it('never drops a pair that reaches the possible threshold', () => {
    const r = rng(42);
    const entries = Array.from({ length: 600 }, (_, i) => {
      const base = name(r);
      return { id: String(i), type: 'person' as const, names: [base, mutate(base, r)], births: [] };
    });
    const index: SanctionIndex = { listDate: null, entries };
    let hitsTotal = 0;
    for (let i = 0; i < 150; i++) {
      const src = entries[Math.floor(r() * entries.length)]!.names[0]!;
      const parts = mutate(src, r).split(' ');
      const p = person({
        firstName: parts[0] ?? '',
        lastName: parts.slice(1).join(' '),
        birth: null,
      });
      const a = screenPerson(p, index);
      const b = screenPerson(p, index, { prefilter: false });
      expect(a).toEqual(b);
      hitsTotal += a.length;
    }
    expect(hitsTotal).toBeGreaterThan(50);
  });
  it('keeps 1000 persons x 20k entries within a few seconds', () => {
    const r = rng(7);
    const entries = Array.from({ length: 20_000 }, (_, i) => ({
      id: String(i),
      type: 'person' as const,
      names: [name(r)],
      births: ['1960'],
    }));
    const index: SanctionIndex = { listDate: '2026-11-20', entries };
    const persons = Array.from({ length: 1000 }, (_, i) => {
      const [f = '', l = ''] = name(r).split(' ');
      return person({ id: `p${i}`, firstName: f, lastName: l, birth: null });
    });
    const t = Date.now();
    const checks = screenAll(persons, index, '2026-11-28');
    expect(Date.now() - t).toBeLessThan(15000);
    expect(checks.length).toBeGreaterThanOrEqual(1000);
  });
});

describe('screenAll and decisions', () => {
  const idx = parsed();
  const today = '2026-11-28';
  const checks = screenAll(
    [
      person(),
      person({ id: 'p2', firstName: 'Anna', lastName: 'Schmidt' }),
      person({ id: 'p3', birth: null }),
    ],
    idx,
    today,
  );
  it('makes one check per hit and one green check without hit', () => {
    expect(checks.map((c: SanctionCheck) => [c.personId, c.result, c.decision])).toEqual([
      ['p1', 'rot', 'offen'],
      ['p2', 'gruen', 'ausgeschlossen'],
      ['p3', 'gelb', 'offen'],
    ]);
    expect(checks[1]).toMatchObject({
      entryId: null,
      reason: 'kein Treffer',
      checkedOn: today,
      listDate: '2026-11-20',
    });
    expect(checks[0]).toMatchObject({ entryId: '101', reason: '' });
  });
  it('openChecks returns undecided yellow/red only', () => {
    expect(openChecks(checks).map((c: SanctionCheck) => c.personId)).toEqual(['p1', 'p3']);
    const done = decideCheck(checks[2]!, 'ausgeschlossen', 'andere Person, Geburtsort abweichend');
    expect(
      done.ok && openChecks([checks[0]!, done.value]).map((c: SanctionCheck) => c.personId),
    ).toEqual(['p1']);
  });
  it('requires a reason to exclude a yellow or red check', () => {
    for (const c of [checks[0]!, checks[2]!]) {
      expect(decideCheck(c, 'ausgeschlossen', '')).toEqual({
        ok: false,
        reason: 'bad-risk-reason',
      });
      expect(decideCheck(c, 'ausgeschlossen', '   ')).toEqual({
        ok: false,
        reason: 'bad-risk-reason',
      });
    }
    const r = decideCheck(checks[0]!, 'ausgeschlossen', '  anderer Geburtsort ');
    expect(r.ok && r.value).toMatchObject({
      decision: 'ausgeschlossen',
      reason: 'anderer Geburtsort',
    });
  });
  it('rejects too long reasons and control characters', () => {
    expect(decideCheck(checks[0]!, 'ausgeschlossen', 'x'.repeat(501))).toEqual({
      ok: false,
      reason: 'bad-risk-reason',
    });
    expect(decideCheck(checks[0]!, 'ausgeschlossen', 'x'.repeat(500)).ok).toBe(true);
    expect(decideCheck(checks[0]!, 'bestaetigt', 'a\nb')).toEqual({
      ok: false,
      reason: 'bad-risk-reason',
    });
  });
  it('can confirm without a reason, but never set offen', () => {
    expect(decideCheck(checks[0]!, 'bestaetigt', '').ok).toBe(true);
    expect(decideCheck(checks[0]!, 'offen', 'x')).toEqual({ ok: false, reason: 'bad-status' });
  });
});

describe('list age', () => {
  const idx = parsed();
  it('computes age and staleness', () => {
    expect(SANCTION_LIST_MAX_AGE_DAYS).toBe(7);
    expect(listAgeDays(idx, '2026-11-28')).toBe(8);
    expect(listIsStale(idx, '2026-11-27')).toBe(false);
    expect(listIsStale(idx, '2026-11-28')).toBe(true);
    expect(listIsStale(idx, '2026-11-28', 10)).toBe(false);
  });
  it('counts an undated list as stale', () => {
    const none: SanctionIndex = { listDate: null, entries: [] };
    expect(listAgeDays(none, '2026-11-28')).toBeNull();
    expect(listIsStale(none, '2026-11-28')).toBe(true);
  });
});
