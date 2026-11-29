import { LEGAL_FORMS, type AppData } from '../src/logic/index.ts';
import {
  DATEV_IGNORED_ROLES,
  DATEV_LEGAL_FORM_MAP,
  DATEV_ROLE_MAP,
  applyDatevImport,
  mapDatev,
  normDatev,
  previewDatev,
  type DatevFetch,
  type DatevRelationship,
} from '../src/logic/datev.ts';
import { fetchAll, fetchOne } from '../src/logic/datevClient.ts';
import {
  FAKE_BASE,
  createFakeWorker,
  defaultFakeData,
  fakeClient,
  fakeCompany,
  fakePerson,
  fakeRel,
  type FakeData,
} from '../src/logic/datevFake.ts';
import { mandate } from './helpers.ts';

async function fetched(data: FakeData = defaultFakeData()): Promise<DatevFetch> {
  const w = createFakeWorker(data);
  const r = await fetchAll({
    baseUrl: FAKE_BASE,
    key: 'test-key',
    fetchFn: w.fetchFn,
    sleep: () => Promise.resolve(),
  });
  if (!r.ok) throw new Error('fake fetch failed');
  return r.value;
}

function noName(r: DatevRelationship): DatevRelationship {
  const { name: _name, ...rest } = r;
  void _name;
  return rest;
}

const empty = (over: Partial<AppData> = {}): AppData => ({
  version: 1,
  mandates: [],
  persons: [],
  groups: [],
  sanctionChecks: [],
  log: [],
  auditsClosed: {},
  ...over,
});

describe('tables', () => {
  it('map to existing gwg keys only', () => {
    const keys = new Set(LEGAL_FORMS.map((f) => f.key));
    for (const v of Object.values(DATEV_LEGAL_FORM_MAP)) expect(keys.has(v)).toBe(true);
    for (const k of [
      ...Object.keys(DATEV_LEGAL_FORM_MAP),
      ...Object.keys(DATEV_ROLE_MAP),
      ...DATEV_IGNORED_ROLES,
    ]) {
      expect(normDatev(k)).toBe(k);
    }
  });
});

describe('mapDatev mandates', () => {
  it('maps the default data set', async () => {
    const m = mapDatev(await fetched());
    expect(m.mandates.map((x) => [x.id, x.name, x.legalForm, x.active])).toEqual([
      ['10001', 'Beispiel GmbH', 'gmbh', true],
      ['10002', 'Erika Musterfrau', 'natuerliche-person', true],
      ['10003', 'Muster KG', 'kg', true],
    ]);
    const first = m.mandates[0];
    expect(first).toMatchObject({
      idStatus: 'leer',
      riskGroupId: null,
      riskReason: '',
      isPep: false,
      firstRequestOn: null,
      lastCheckOn: null,
      endedOn: null,
    });
    expect(m.problems).toEqual([]);
    expect(m.complete).toBe(true);
  });

  it.each([
    ['GmbH', 'gmbh'],
    ['Kommanditgesellschaft', 'kg'],
    ['e. K.', 'ek'],
    ['UG (haftungsbeschränkt)', 'ug'],
    ['GmbH & Co. KG', 'kg'],
    ['Eingetragener Verein', 'verein'],
    ['eingetragene Gesellschaft bürgerlichen Rechts', 'egbr'],
  ])('legal form %s -> %s', async (name, key) => {
    const d = defaultFakeData();
    d.legalForms = [{ id: 'lf-x', name }];
    d.addressees['a-1'] = fakeCompany('a-1', 'lf-x');
    const m = mapDatev(await fetched(d));
    expect(m.mandates.find((x) => x.id === '10001')?.legalForm).toBe(key);
  });

  it('does not guess an unknown legal form', async () => {
    const d = defaultFakeData();
    d.addressees['a-1'] = fakeCompany('a-1', 'lf-odd');
    const m = mapDatev(await fetched(d));
    expect(m.mandates.map((x) => x.id)).not.toContain('10001');
    expect(m.persons.filter((p) => p.mandateId === '10001')).toEqual([]);
    expect(m.problems).toContainEqual(
      expect.objectContaining({ where: 'client:10001', reason: 'unknown-legal-form' }),
    );
    expect(m.seenIds).toContain('10001');
  });

  it('reports a legal person without legal form id', async () => {
    const d = defaultFakeData();
    d.addressees['a-1'] = fakeCompany('a-1', null);
    const m = mapDatev(await fetched(d));
    expect(m.problems.map((p) => p.reason)).toContain('unknown-legal-form');
  });

  it('reads status and end date together', async () => {
    const d = defaultFakeData();
    d.clients = [
      fakeClient('1', 'Ende', 'a-1', { status: 'inactive', client_to: '2024-06-30T00:00:00' }),
      fakeClient('2', 'Widerspruch', 'a-3', { status: 'active', client_to: '2023-12-31' }),
      fakeClient('3', 'Ohne Ende', 'a-1', { status: 'inactive' }),
      fakeClient('4', 'Kaputt', 'a-3', { client_to: 'gestern' }),
    ];
    const m = mapDatev(await fetched(d));
    const by = Object.fromEntries(m.mandates.map((x) => [x.id, x]));
    expect(by['1']).toMatchObject({ active: false, endedOn: '2024-06-30' });
    expect(by['2']).toMatchObject({ active: false, endedOn: '2023-12-31' });
    expect(by['3']).toMatchObject({ active: false, endedOn: null });
    expect(by['4']).toMatchObject({ active: true, endedOn: null });
    const reasons = m.problems.map((p) => `${p.where}:${p.reason}`);
    expect(reasons).toEqual(
      expect.arrayContaining(['client:2:bad-end', 'client:3:bad-end', 'client:4:bad-date']),
    );
  });

  it('rejects clients without number or name, and duplicates', async () => {
    const d = defaultFakeData();
    d.clients = [
      fakeClient('', 'Ohne Nummer', 'a-1'),
      fakeClient('7', '', 'a-1'),
      fakeClient('8', 'Eins', 'a-3'),
      fakeClient('8', 'Zwei', 'a-3'),
    ];
    const m = mapDatev(await fetched(d));
    expect(m.mandates.map((x) => x.id)).toEqual(['8']);
    expect(m.problems.filter((p) => p.reason === 'bad-id').length).toBe(3);
  });
});

describe('mapDatev persons', () => {
  it('maps roles, partial data and the natural-person owner', async () => {
    const m = mapDatev(await fetched());
    const of = (id: string) =>
      m.persons
        .filter((p) => p.mandateId === id)
        .map((p) => [p.role, p.lastName, p.firstName, p.birth, p.birthPlace, p.nationality]);
    expect(of('10001')).toEqual([
      ['gesellschafter', 'Beispiel', 'Max', '1975-03-14', 'Beispielstadt', 'deutsch'],
      ['gesetzlicher-vertreter', 'Beispiel', 'Max', '1975-03-14', 'Beispielstadt', 'deutsch'],
      ['wirtschaftlich-berechtigter', 'Probe', 'Anna', '1980-11-02', 'Beispielstadt', 'deutsch'],
    ]);
    expect(of('10002')).toEqual([
      ['inhaber', 'Musterfrau', 'Erika', '1975-03-14', 'Beispielstadt', 'deutsch'],
    ]);
    expect(of('10003')).toEqual([
      ['gesellschafter', 'Beispiel', 'Max', '1975-03-14', 'Beispielstadt', 'deutsch'],
    ]);
  });

  it.each([
    ['rt-ges', 'gesellschafter'],
    ['rt-gv', 'gesetzlicher-vertreter'],
    ['rt-wb', 'wirtschaftlich-berechtigter'],
    ['rt-bti', 'inhaber'],
  ])('role type %s -> %s (also by type_id only)', async (typeId, role) => {
    const d = defaultFakeData();
    d.relationships = [noName(fakeRel('r-9', typeId, '', 'a-1', 'p-1'))];
    const m = mapDatev(await fetched(d));
    expect(m.persons.find((p) => p.mandateId === '10001')?.role).toBe(role);
  });

  it('matches roles by abbreviation too', async () => {
    const d = defaultFakeData();
    d.relationships = [{ ...noName(fakeRel('r-9', 'zz', '', 'a-1', 'p-1')), abbreviation: 'WB' }];
    const m = mapDatev(await fetched(d));
    expect(m.persons[0]?.role).toBe('wirtschaftlich-berechtigter');
  });

  it('reports an unknown role, skips an ignored one silently', async () => {
    const d = defaultFakeData();
    d.relationships = [
      fakeRel('r-1', 'rt-xyz', 'Erfundene Sonderrolle', 'a-1', 'p-1'),
      fakeRel('r-2', 'rt-kind', 'Kind', 'a-1', 'p-2'),
    ];
    const m = mapDatev(await fetched(d));
    expect(m.persons.filter((p) => p.mandateId === '10001')).toEqual([]);
    const probs = m.problems.filter((p) => p.where.startsWith('relationship:10001'));
    expect(probs).toHaveLength(1);
    expect(probs[0]).toMatchObject({ reason: 'bad-person' });
  });

  it('reports a legal person in a role, and a bad birth date keeps the person', async () => {
    const d = defaultFakeData();
    d.relationships = [
      fakeRel('r-1', 'rt-ges', 'Gesellschafter', 'a-1', 'a-3', {
        is_addressee_type: 'legal_person',
      }),
      fakeRel('r-2', 'rt-ges', 'Gesellschafter', 'a-1', 'p-1'),
    ];
    d.addressees['p-1'] = fakePerson('p-1', 'Beispiel', 'Max', { date_of_birth: '31.02.1970' });
    const m = mapDatev(await fetched(d));
    expect(m.persons.find((p) => p.mandateId === '10001')).toMatchObject({
      birth: null,
      lastName: 'Beispiel',
    });
    expect(m.problems.map((p) => p.reason)).toEqual(
      expect.arrayContaining(['bad-person', 'bad-date']),
    );
  });

  it('flags persons read without identity data', async () => {
    const w = createFakeWorker(defaultFakeData(), { expand406: { 'p-2': Infinity } });
    const r = await fetchAll({
      baseUrl: FAKE_BASE,
      key: 'test-key',
      fetchFn: w.fetchFn,
      sleep: () => Promise.resolve(),
    });
    if (!r.ok) throw new Error('x');
    const m = mapDatev(r.value);
    const anna = m.persons.find((p) => p.lastName === 'Probe');
    expect(anna).toMatchObject({ birthPlace: '', nationality: '' });
    expect(m.problems).toContainEqual(
      expect.objectContaining({
        reason: 'bad-person',
        detail: expect.stringContaining('unvollständig abgerufen'),
      }),
    );
  });
});

describe('timestamp skipping', () => {
  it('skips unchanged mandates, takes changed ones', async () => {
    const d = defaultFakeData();
    // p-2 changed in March: it is a person of 10001 and 10002 (relationship "Kind", still looked at), not of 10003
    d.addressees['p-2'] = fakePerson('p-2', 'Probe', 'Anna', { timestamp: '2026-03-01T00:00:00' });
    const f = await fetched(d);
    const m = mapDatev(f, { since: '2026-02-01T00:00:00' });
    expect(m.mandates.map((x) => x.id)).toEqual(['10001', '10002']);
    expect(m.skipped).toBe(1);
    expect(m.seenIds).toEqual(['10001', '10002', '10003']);
    const all = mapDatev(f, { since: '2026-01-10T07:00:00' });
    expect(all.skipped).toBe(0);
    expect(all.mandates).toHaveLength(3);
    const none = mapDatev(f, { since: '2026-03-01T00:00:00' });
    expect(none.mandates).toEqual([]);
    expect(none.skipped).toBe(3);
  });

  it('never skips without a timestamp', async () => {
    const d = defaultFakeData();
    d.clients = d.clients.map(({ timestamp: _t, ...c }) => {
      void _t;
      return c;
    });
    const m = mapDatev(await fetched(d), { since: '2099-01-01T00:00:00' });
    expect(m.skipped).toBe(0);
    expect(m.mandates).toHaveLength(3);
  });
});

describe('preview and apply', () => {
  it('shows new mandates, then nothing on a second run', async () => {
    const f = await fetched();
    const p1 = previewDatev(empty(), mapDatev(f));
    expect(p1.newMandates).toHaveLength(3);
    expect(p1.newPersons).toHaveLength(5);
    const data = applyDatevImport(empty(), p1, '2026-11-28T10:00:00Z');
    expect(data.log.at(-1)?.text).toMatch(/^DATEV import/);
    const p2 = previewDatev(data, mapDatev(f));
    expect(p2.newMandates).toEqual([]);
    expect(p2.changedMandates).toEqual([]);
    expect(p2.unchanged).toBe(3);
    expect(p2.newPersons).toEqual([]);
    expect(p2.changedPersons).toEqual([]);
    expect(p2.missing).toEqual([]);
  });

  it('keeps tool-maintained fields of stored mandates', async () => {
    const stored = mandate({
      id: '10001',
      name: 'Alter Name',
      idStatus: 'vollstaendig',
      lastCheckOn: '2026-01-15',
      riskGroupId: 'M-01',
      isPep: true,
    });
    const p = previewDatev(empty({ mandates: [stored] }), mapDatev(await fetched()));
    const ch = p.changedMandates.find((c) => c.before.id === '10001');
    expect(ch?.fields).toEqual(['name']);
    expect(ch?.after).toMatchObject({
      name: 'Beispiel GmbH',
      idStatus: 'vollstaendig',
      lastCheckOn: '2026-01-15',
      riskGroupId: 'M-01',
      isPep: true,
    });
  });

  it('marks vanished mandates as missing, never deletes, marks once, notes the return', async () => {
    const gone = mandate({ id: '99999', name: 'Verschwunden GmbH' });
    const start = empty({ mandates: [gone] });
    const p = previewDatev(start, mapDatev(await fetched()));
    expect(p.missing.map((m) => m.id)).toEqual(['99999']);
    const once = applyDatevImport(start, p, '2026-11-28T10:00:00Z');
    expect(once.mandates.map((m) => m.id)).toContain('99999');
    expect(once.log.filter((l) => l.kind === 'datev-missing')).toHaveLength(1);
    const again = applyDatevImport(
      once,
      previewDatev(once, mapDatev(await fetched())),
      '2026-11-29T10:00:00Z',
    );
    expect(again.log.filter((l) => l.kind === 'datev-missing')).toHaveLength(1);

    const d = defaultFakeData();
    d.clients.push(fakeClient('99999', 'Verschwunden GmbH', 'a-3'));
    const back = previewDatev(again, mapDatev(await fetched(d)));
    expect(back.reappeared.map((m) => m.id)).toEqual(['99999']);
    expect(applyDatevImport(again, back, '2026-12-01T10:00:00Z').log.at(-1)?.kind).toBe(
      'datev-back',
    );
  });

  it('does not call skipped, failed or unmapped mandates missing', async () => {
    const d = defaultFakeData();
    d.addressees['a-1'] = fakeCompany('a-1', 'lf-odd');
    const stored = empty({
      mandates: [
        mandate({ id: '10001' }),
        mandate({ id: '10003', name: 'Muster KG', legalForm: 'kg' }),
      ],
    });
    const p = previewDatev(stored, mapDatev(await fetched(d), { since: '2026-02-01T00:00:00' }));
    expect(p.missing).toEqual([]);
  });

  it('a single refresh never flags other mandates missing', async () => {
    const w = createFakeWorker(defaultFakeData());
    const r = await fetchOne('10003', { baseUrl: FAKE_BASE, key: 'test-key', fetchFn: w.fetchFn });
    if (!r.ok) throw new Error('x');
    const stored = empty({
      mandates: [
        mandate({ id: '10001' }),
        mandate({ id: '10003', name: 'Muster KG', legalForm: 'kg' }),
      ],
    });
    const p = previewDatev(stored, mapDatev(r.value));
    expect(p.missing).toEqual([]);
    expect(p.unchanged).toBe(1);
  });

  it('does not flag persons missing when the relationship fetch failed', async () => {
    const w = createFakeWorker(defaultFakeData(), { filter400: ['a-1'] });
    const r = await fetchAll({ baseUrl: FAKE_BASE, key: 'test-key', fetchFn: w.fetchFn });
    if (!r.ok) throw new Error('x');
    const stored = empty({
      mandates: [mandate({ id: '10001' })],
      persons: [
        {
          id: '10001-1',
          mandateId: '10001',
          role: 'gesellschafter',
          lastName: 'Beispiel',
          firstName: 'Max',
          birth: null,
          birthPlace: '',
          nationality: '',
        },
      ],
    });
    const mapped = mapDatev(r.value);
    expect(mapped.incompleteIds).toContain('10001');
    expect(previewDatev(stored, mapped).missingPersons).toEqual([]);
  });
});
