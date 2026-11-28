import { checkPerson, emptyAppData, validateAppData } from '../src/logic/data.ts';
import type { AppData, Person } from '../src/logic/model.ts';
const cp = checkPerson;
import { mandate } from './helpers.ts';

function person(over: Partial<Person> = {}): Person {
  return {
    id: '10001-1',
    mandateId: '10001',
    role: 'gesellschafter',
    lastName: 'Beispiel',
    firstName: 'Erika',
    birth: '1980-05-17',
    birthPlace: 'Musterstadt',
    nationality: 'DE',
    ...over,
  };
}

function filled(): AppData {
  const d = emptyAppData();
  d.mandates.push(mandate());
  d.persons.push(person());
  d.sanctionChecks.push({
    personId: '10001-1',
    checkedOn: '2026-11-01',
    listDate: null,
    entryId: null,
    entryName: '',
    similarity: 0.1,
    result: 'gruen',
    decision: 'offen',
    reason: '',
  });
  d.log.push({ at: '2026-11-28T09:30:00Z', mandateId: '10001', kind: 'status', text: 'x' });
  d.auditsClosed['2025'] = '2026-01-31';
  return d;
}

const clone = (d: unknown): Record<string, unknown> =>
  JSON.parse(JSON.stringify(d)) as Record<string, unknown>;

describe('emptyAppData', () => {
  it('validates and returns independent copies', () => {
    const a = emptyAppData();
    expect(validateAppData(a).ok).toBe(true);
    a.groups[0]!.name = 'changed';
    expect(emptyAppData().groups[0]!.name).not.toBe('changed');
  });
});

describe('checkPerson', () => {
  it('accepts a valid person and partial birth dates', () => {
    expect(checkPerson(person()).ok).toBe(true);
    expect(cp(person({ birth: '1980' })).ok).toBe(true);
    expect(cp(person({ birth: '1980-05' })).ok).toBe(true);
    expect(cp(person({ birth: null })).ok).toBe(true);
    expect(cp(person({ firstName: '' })).ok).toBe(true);
  });

  it.each([
    ['empty id', { id: ' ' }],
    ['empty mandate', { mandateId: '' }],
    ['no names', { lastName: '', firstName: ' ' }],
    ['role', { role: 'boss' as Person['role'] }],
    ['birth format', { birth: '17.05.1980' }],
    ['birth month', { birth: '1980-13' }],
    ['birth day', { birth: '1981-02-29' }],
    ['control char', { lastName: 'A\nB' }],
    ['too long', { birthPlace: 'x'.repeat(201) }],
  ])('rejects %s', (_n, over) => {
    const r = checkPerson(person(over));
    expect(r).toEqual({ ok: false, reason: 'bad-person' });
  });
});

describe('validateAppData', () => {
  it('accepts filled data and returns a fresh object', () => {
    const input = filled();
    const r = validateAppData(clone(input));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value).toEqual(input);
    const raw = clone(input);
    const r2 = validateAppData(raw);
    if (!r2.ok) throw new Error('unexpected');
    expect(r2.value.mandates[0]).not.toBe((raw.mandates as unknown[])[0]);
    expect(r2.value.groups).not.toBe(raw.groups);
  });

  it.each([null, undefined, 1, 'x', [], [1], true])('rejects non-object %j', (v) => {
    expect(validateAppData(v)).toEqual({ ok: false, reason: 'bad-backup' });
  });

  it('rejects wrong version, missing and extra top-level keys', () => {
    const base = clone(filled());
    expect(validateAppData({ ...base, version: 2 }).ok).toBe(false);
    expect(validateAppData({ ...base, version: '1' }).ok).toBe(false);
    for (const k of Object.keys(base)) {
      const c = { ...base };
      Reflect.deleteProperty(c, k);
      expect(validateAppData(c).ok).toBe(false);
    }
    expect(validateAppData({ ...base, extra: 1 }).ok).toBe(false);
  });

  it('rejects wrong container types', () => {
    const base = clone(filled());
    for (const k of ['mandates', 'persons', 'groups', 'sanctionChecks', 'log']) {
      expect(validateAppData({ ...base, [k]: {} }).ok).toBe(false);
      expect(validateAppData({ ...base, [k]: [null] }).ok).toBe(false);
    }
    expect(validateAppData({ ...base, auditsClosed: [] }).ok).toBe(false);
    expect(validateAppData({ ...base, auditsClosed: null }).ok).toBe(false);
  });

  it('rejects extra or missing keys and bad types in records', () => {
    const mk = (f: (d: Record<string, unknown[]>) => void): boolean => {
      const d = clone(filled()) as Record<string, unknown[]>;
      f(d);
      return validateAppData(d).ok;
    };
    const first = (d: Record<string, unknown[]>, k: string): Record<string, unknown> =>
      d[k]![0] as Record<string, unknown>;
    expect(mk(() => {})).toBe(true);
    expect(mk((d) => (first(d, 'mandates').extra = 1))).toBe(false);
    expect(mk((d) => delete first(d, 'mandates').name)).toBe(false);
    expect(mk((d) => (first(d, 'mandates').active = 'yes'))).toBe(false);
    expect(mk((d) => (first(d, 'mandates').idStatus = 'foo'))).toBe(false);
    expect(mk((d) => (first(d, 'mandates').lastCheckOn = '2026-02-30'))).toBe(false);
    expect(mk((d) => (first(d, 'mandates').legalForm = 'nope'))).toBe(false);
    expect(mk((d) => (first(d, 'mandates').riskGroupId = 'X-99'))).toBe(false);
    expect(mk((d) => (first(d, 'persons').birth = 'abc'))).toBe(false);
    expect(mk((d) => (first(d, 'persons').role = 'x'))).toBe(false);
    expect(mk((d) => (first(d, 'persons').extra = 1))).toBe(false);
    expect(mk((d) => (first(d, 'sanctionChecks').similarity = 2))).toBe(false);
    expect(mk((d) => (first(d, 'sanctionChecks').similarity = null))).toBe(false);
    expect(mk((d) => (first(d, 'sanctionChecks').result = 'blau'))).toBe(false);
    expect(mk((d) => (first(d, 'sanctionChecks').decision = 'x'))).toBe(false);
    expect(mk((d) => (first(d, 'sanctionChecks').personId = 'ghost'))).toBe(false);
    expect(mk((d) => (first(d, 'log').at = 'yesterday'))).toBe(false);
    expect(mk((d) => (first(d, 'log').mandateId = 'ghost'))).toBe(false);
    expect(mk((d) => (first(d, 'log').text = 5))).toBe(false);
    expect(mk((d) => (first(d, 'groups').riskClass = 'extreme'))).toBe(false);
  });

  it('rejects duplicate ids and orphan persons', () => {
    const dupM = filled();
    dupM.mandates.push(mandate());
    expect(validateAppData(clone(dupM)).ok).toBe(false);

    const dupP = filled();
    dupP.persons.push(person());
    expect(validateAppData(clone(dupP)).ok).toBe(false);

    const orphan = filled();
    orphan.persons.push(person({ id: '99-1', mandateId: '99' }));
    expect(validateAppData(clone(orphan)).ok).toBe(false);

    const dupG = filled();
    dupG.groups.push({ ...dupG.groups[0]! });
    expect(validateAppData(clone(dupG)).ok).toBe(false);
  });

  it('applies checkMandate with the data own groups', () => {
    const d = filled();
    d.groups = [{ id: 'X-01', name: 'Own', riskClass: 'hoch' }];
    expect(validateAppData(clone(d)).ok).toBe(false); // M-01 is gone
    d.mandates[0]!.riskGroupId = 'X-01';
    expect(validateAppData(clone(d)).ok).toBe(true);
    d.mandates[0]!.endedOn = '2026-05-01'; // still active
    expect(validateAppData(clone(d)).ok).toBe(false);
  });

  it('validates auditsClosed keys and values', () => {
    const bad = (a: unknown): boolean => {
      const d = clone(filled());
      d.auditsClosed = a;
      return validateAppData(d).ok;
    };
    expect(bad({ '2025': '2026-01-31' })).toBe(true);
    expect(bad({ '25': '2026-01-31' })).toBe(false);
    expect(bad({ abcd: '2026-01-31' })).toBe(false);
    expect(bad({ '2025': '2026-13-01' })).toBe(false);
    expect(bad({ '2025': 5 })).toBe(false);
  });

  it('rejects prototype keys at every level', () => {
    const polluted = (text: string): boolean => {
      const raw: unknown = JSON.parse(text);
      return validateAppData(raw).ok;
    };
    const base = JSON.stringify(filled());
    expect(polluted(base)).toBe(true);
    expect(polluted(base.replace('{"version":1,', '{"__proto__":{"x":1},"version":1,'))).toBe(
      false,
    );
    expect(
      polluted(base.replace('"auditsClosed":{', '"auditsClosed":{"__proto__":"2026-01-01",')),
    ).toBe(false);
    expect(polluted(base.replace('"personId"', '"constructor":{},"personId"'))).toBe(false);
    expect(polluted(base.replace('"role"', '"__proto__":{"admin":true},"role"'))).toBe(false);
    expect(({} as Record<string, unknown>).x).toBeUndefined();
  });
});

describe('auditTicks', () => {
  it('is optional, validated and copied', () => {
    const d = emptyAppData();
    d.auditTicks = { '2026': ['regelwerk', 'export'] };
    const r = validateAppData(JSON.parse(JSON.stringify(d)));
    expect(r.ok && r.value.auditTicks).toEqual({ '2026': ['regelwerk', 'export'] });
    expect(validateAppData({ ...emptyAppData(), auditTicks: { '2026': ['nope'] } }).ok).toBe(false);
    expect(validateAppData({ ...emptyAppData(), auditTicks: { '26': [] } }).ok).toBe(false);
    expect(
      validateAppData({ ...emptyAppData(), auditTicks: { '2026': ['export', 'export'] } }).ok,
    ).toBe(false);
    expect(validateAppData({ ...emptyAppData(), auditTicks: [] }).ok).toBe(false);
  });
});
