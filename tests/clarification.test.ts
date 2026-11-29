import {
  MAX_LEGAL_FORM_QUESTION_EXAMPLES,
  clarificationInput,
  clarify,
  decide,
  importMandates,
  mapWorkerResponse,
  naturalPersonsBehind,
  resolveRelations,
  screeningTargets,
  type ImportResult,
  type Relation,
  type Result,
  type WorkerAddressee,
  type WorkerClient,
  type WorkerLegalForm,
  type WorkerRelationship,
  type WorkerResponse,
} from '../src/logic/index.ts';
import { fakeWorker, fetchAll, type FakeData } from './fakeWorker.ts';

const value = <T>(r: Result<T>): T => {
  if (!r.ok) throw new Error(r.reason);
  return r.value;
};
const k = (id: string) => `datev:${id}`;

const rel = (
  name: string,
  has: string,
  is: string,
  hasType: string,
  isType: string,
): WorkerRelationship => ({
  name,
  has_addressee_id: has,
  is_addressee_id: is,
  has_addressee_type: hasType,
  is_addressee_type: isType,
});

/** Invented: Muster Holding GmbH <- Beispiel Verwaltungs GmbH <- Erika Beispiel (+ husband, son, a company of an unknown form). */
const chainData = (): FakeData => ({
  legalForms: [
    { id: 'lf1', name: 'GmbH' },
    { id: 'lf2', name: 'Fantasia-Gesellschaft' },
  ],
  clients: [
    { number: '20001', name: 'Muster Holding GmbH', status: 'active', legal_person_id: 'a1' },
  ],
  addressees: [
    { id: 'a1', current_legal_form_id: 'lf1' },
    { id: 'v1', current_legal_form_id: 'lf1', name: 'Beispiel Verwaltungs GmbH' },
    { id: 'e1', current_surname: 'Beispiel', firstname: 'Erika', date_of_birth: '1970-05-17' },
    { id: 'm1', current_surname: 'Beispiel', firstname: 'Max', date_of_birth: '1968-02-01' },
    { id: 'k1', current_surname: 'Beispiel', firstname: 'Kim', date_of_birth: '2005-09-09' },
    { id: 'f1', current_legal_form_id: 'lf2', name: 'Seltsam Fantasia-Gesellschaft' },
  ],
  relationships: [
    rel('Gesellschafter', 'a1', 'v1', 'legal_person', 'legal_person'),
    rel('Gesellschafter', 'v1', 'e1', 'legal_person', 'natural_person'),
    rel('Ehemann', 'e1', 'm1', 'natural_person', 'natural_person'),
    rel('Sohn', 'k1', 'e1', 'natural_person', 'natural_person'),
    rel('Vermögensverwalter', 'a1', 'f1', 'legal_person', 'legal_person'),
  ],
});

const runChain = async (d: FakeData): Promise<ImportResult> => {
  const resp = await fetchAll(fakeWorker(d), { follow: true });
  if ('error' in resp) throw new Error(resp.error);
  return value(mapWorkerResponse(resp));
};

/** The invariants of the wiring: nothing disappears, nothing is listed twice. */
function expectInvariants(r: ImportResult, c = clarify(r)) {
  const lists = [
    ...c.resolved.accepted.map((x) => x.relation),
    ...c.resolved.ignored.map((x) => x.relation),
    ...c.resolved.open.map((x) => x.relation),
  ];
  expect(lists).toHaveLength(r.relations.length);
  expect(new Set(lists).size).toBe(r.relations.length); // every relation object in exactly one list
  for (const x of r.relations) {
    expect(Object.keys(r.parties)).toContain(x.from);
    expect(Object.keys(r.parties)).toContain(x.to);
  }
  const seen = new Set([
    ...c.screening.targets.map((t) => t.key),
    ...c.screening.notScreened.map((n) => n.party),
  ]);
  expect(seen.size).toBe(c.screening.targets.length + c.screening.notScreened.length); // no party twice
  for (const key of Object.keys(r.parties))
    expect([seen.has(key), c.onlyIgnored.includes(key)].filter(Boolean)).toHaveLength(1);
  for (const key of Object.values(r.mandateParties)) expect(Object.keys(r.parties)).toContain(key);
  for (const a of r.ambiguous) expect(Object.keys(r.parties)).toContain(a);
}

describe('clarification wiring (end to end, invented data)', () => {
  it('lists every party, opens the unknown roles and keeps the unknown legal form as a question', async () => {
    const r = await runChain(chainData());
    expect(Object.keys(r.parties).sort()).toEqual(['a1', 'e1', 'f1', 'k1', 'm1', 'v1'].map(k));
    expect(r.parties[k('f1')]).toMatchObject({ kind: 'gesellschaft', legalForm: null });
    expect(r.legalFormQuestions).toEqual([
      { text: 'fantasia gesellschaft', count: 1, mandateIds: ['20001'] },
    ]);

    const c = clarify(r);
    expect(c.resolved.accepted.map((x) => [x.relation.kind, x.by])).toEqual([
      ['Gesellschafter', 'rolle'],
      ['Gesellschafter', 'rolle'],
    ]);
    // sorted: the order of the fetch is not the point
    expect(
      c.resolved.open
        .map((x) => [x.relation.kind, x.reason])
        .sort((p, q) => (p[0]! < q[0]! ? -1 : 1)),
    ).toEqual([
      ['Ehemann', 'unbekannte-rolle'],
      ['Sohn', 'unbekannte-rolle'],
      ['Vermögensverwalter', 'unbekannte-rolle'],
    ]);
    expect(c.resolved.ignored).toEqual([]);

    // every party is screened: confirmed through a core role, provisional through an open relation only
    const status = Object.fromEntries(c.screening.targets.map((t) => [t.key, t.status]));
    expect(status).toEqual({
      [k('a1')]: 'bestaetigt',
      [k('e1')]: 'bestaetigt',
      [k('v1')]: 'bestaetigt',
      [k('f1')]: 'vorlaeufig',
      [k('k1')]: 'vorlaeufig',
      [k('m1')]: 'vorlaeufig',
    });
    expect(c.screening.targets.find((t) => t.key === k('v1'))).toMatchObject({
      kind: 'gesellschaft',
      name: 'Beispiel Verwaltungs GmbH',
    });
    expect(c.screening.notScreened).toEqual([]);
    expect(c.onlyIgnored).toEqual([]);
    expect(c.legalFormQuestions).toBe(r.legalFormQuestions);
    expectInvariants(r, c);

    // the chain from the mandate up to the natural person
    const chain = naturalPersonsBehind(
      r.mandateParties['20001'] as string,
      c.resolved.accepted,
      r.parties,
    );
    expect(chain.persons.map((p) => [p.key, p.path])).toEqual([
      [k('e1'), [k('a1'), k('v1'), k('e1')]],
    ]);
    // `persons` (compatibility) holds nobody: the only natural person is no direct role holder of the mandate
    expect(r.persons).toEqual([]);
  });

  it('hands the input of resolveRelations and screeningTargets over', async () => {
    const r = await runChain(chainData());
    const input = clarificationInput(r);
    expect(input.relations).toBe(r.relations);
    expect(input.identities).toBe(r.parties);
    expect(input.ambiguous).toEqual(new Set(r.ambiguous));
    expect(input.alsoScreen).toEqual([k('a1')]);
    const resolved = resolveRelations(
      input.relations,
      input.identities,
      input.decisions,
      input.rules,
      input.ambiguous,
      input.acknowledged,
    );
    expect(resolved.accepted).toHaveLength(2);
    const targets = screeningTargets(resolved.accepted, resolved.open, input.identities);
    expect(targets.targets).toHaveLength(6);
  });

  it('a decision hides a relation, the party stays visible in onlyIgnored', async () => {
    const r = await runChain(chainData());
    const sohn = r.relations.find((x) => x.kind === 'Sohn') as Relation;
    const d = value(
      decide(
        sohn,
        'nicht-relevant',
        undefined,
        '2026-11-29',
        'Familie',
        r.parties,
        undefined,
        true,
        r.relations,
      ),
    );
    const c = clarify(r, { decisions: [d] });
    expect(c.resolved.ignored.map((x) => x.relation.kind)).toEqual(['Sohn']);
    // Kim is in no other relation: not screened by design, but never silent
    expect(c.onlyIgnored).toEqual([k('k1')]);
    expect(c.screening.targets.map((t) => t.key)).not.toContain(k('k1'));
    expectInvariants(r, c);
  });

  it('screens a mandate that has no relationship at all', () => {
    const r = value(
      mapWorkerResponse({
        legalForms: [{ id: 'lf', name: 'GmbH' }],
        failures: [],
        clients: [{ number: '1', name: 'Allein GmbH', status: 'active', legal_person_id: 'a' }],
        addressees: [{ id: 'a', current_legal_form_id: 'lf' }],
        relationships: [],
      }),
    );
    expect(r.relations).toEqual([]);
    const c = clarify(r);
    expect(c.screening.targets.map((t) => [t.key, t.status])).toEqual([[k('a'), 'bestaetigt']]);
    expectInvariants(r, c);
  });

  it('shows a duplicate mandate number as a duplicate and takes neither mandate nor its relations', () => {
    const d = chainData();
    const resp: WorkerResponse = {
      clients: [
        ...d.clients,
        { number: '20001', name: 'Doppel GmbH', status: 'active', legal_person_id: 'v1' },
      ],
      addressees: d.addressees,
      relationships: d.relationships,
      legalForms: d.legalForms,
      failures: [],
    };
    const r = value(mapWorkerResponse(resp));
    expect(r.duplicates).toEqual([{ id: '20001', lines: [1, 2] }]);
    expect(r.relations).toEqual([]);
    expect(r.parties).toEqual({});
    expectInvariants(r);
  });
});

describe('CSV into the clarification list', () => {
  const mandates = [
    'Mandantennummer;Name;Rechtsform;Status',
    '1;Muster GmbH;GmbH;aktiv',
    '2;Beispiel Erika;Natürliche Person;aktiv',
    '3;Seltsam;Fantasia-Gesellschaft;aktiv',
    '4;Auch seltsam;Fantasia-Gesellschaft;aktiv',
    '5;Leer;;aktiv',
  ].join('\n');
  const persons = [
    'Mandantennummer,Rolle,Name,Vorname,Geburtsdatum',
    '1,Gesellschafter,Beispiel,Erika,05.03.1980',
    '1,Geschäftsführer,Beispiel,Erika,05.03.1980',
    '1,Ehefrau,Beispiel,Erika,05.03.1980',
    '1,Kind,Klein,Kim,2010',
    '2,Kind,Klein,Kim,2010',
    '1,,Ohne,Rolle,',
  ].join('\n');

  it('turns unknown roles into relations, keeps an empty role rejected', () => {
    const r = value(importMandates(mandates, { personsCsv: persons }));
    expect(r.rejected.filter((x) => x.source === 'persons')).toEqual([
      { line: 7, reason: 'bad-role', source: 'persons' },
    ]);
    expect(r.persons.map((p) => p.role)).toEqual(['gesellschafter', 'gesetzlicher-vertreter']);
    expect(r.relations.map((x) => [x.kind, x.role])).toEqual([
      ['Gesellschafter', 'gesellschafter'],
      ['Geschäftsführer', 'gesetzlicher-vertreter'],
      ['Ehefrau', null],
      ['Kind', null],
      ['Kind', null],
    ]);
    const c = clarify(r);
    expect(c.resolved.open.map((x) => x.reason)).toEqual(
      expect.arrayContaining(['unbekannte-rolle', 'mehrdeutige-person']),
    );
    expectInvariants(r, c);
  });

  it('a person with only a birth year in two mandates is ambiguous, never merged', () => {
    const r = value(importMandates(mandates, { personsCsv: persons }));
    const kim = Object.keys(r.parties).find((key) =>
      key.startsWith('name:klein|kim|2010'),
    ) as string;
    expect(r.ambiguous).toEqual([kim]);
    const c = clarify(r);
    const kimRels = c.resolved.open.filter((x) => x.relation.from === kim);
    expect(kimRels.map((x) => x.reason)).toEqual(['mehrdeutige-person', 'mehrdeutige-person']);
  });

  it('a complete birth date is one person across mandates', () => {
    const p = [
      'Mandantennummer,Rolle,Name,Vorname,Geburtsdatum',
      '1,Kind,Klein,Kim,01.02.2010',
      '2,Kind,Klein,Kim,01.02.2010',
    ].join('\n');
    const r = value(importMandates(mandates, { personsCsv: p }));
    expect(r.ambiguous).toEqual([]);
    expect(Object.keys(r.parties).filter((x) => x.startsWith('name:'))).toHaveLength(1);
  });

  it('counts unknown legal forms: one text, exact count, bounded examples', () => {
    const r = value(importMandates(mandates));
    expect(r.legalFormQuestions).toEqual([
      { text: 'fantasia gesellschaft', count: 2, mandateIds: ['3', '4'] },
      { text: '', count: 1, mandateIds: ['5'] },
    ]);
    expect(r.mandates.map((m) => m.id)).toEqual(['1', '2']);
    const many = ['Mandantennummer;Name;Rechtsform;Status'];
    for (let i = 0; i < 50; i++) many.push(`${i + 1};X;Seltsam;aktiv`);
    const q = value(importMandates(many.join('\n'))).legalFormQuestions;
    expect(q).toHaveLength(1);
    expect(q[0]?.count).toBe(50);
    expect(q[0]?.mandateIds).toHaveLength(MAX_LEGAL_FORM_QUESTION_EXAMPLES);
  });

  it('a mandate is a company, or a person for a natural person (simplification)', () => {
    const r = value(importMandates(mandates));
    expect(r.parties['mandat:1']).toMatchObject({
      kind: 'gesellschaft',
      name: 'Muster GmbH',
      legalForm: 'gmbh',
    });
    expect(r.parties['mandat:2']).toEqual({
      surname: 'Beispiel Erika',
      firstname: '',
      birth: null,
    });
  });
});

/* ------------------------------------------------------------ fuzz */

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomResponse(seed: number): WorkerResponse {
  const rand = rng(seed);
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)] as T;
  const chance = (p: number) => rand() < p;
  const ids = ['a0', 'a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7'];
  const legalForms: WorkerLegalForm[] = [
    { id: 'lf0', name: 'GmbH' },
    { id: 'lf1', name: 'Fantasia-Gesellschaft' },
    { id: 'lf2', name: 'Einzelunternehmen' },
    { id: 'lf3', name: 'UG (haftungsbeschränkt)' },
  ].filter(() => chance(0.9));
  const addressees: WorkerAddressee[] = [];
  for (const id of ids) {
    if (chance(0.1)) continue; // not fetched
    const a: WorkerAddressee = { id };
    if (chance(0.5)) {
      a.current_surname = pick([
        'Muster',
        'Beispiel',
        'Klein',
        'Muster',
        'Beispiel',
        '',
        'Kontroll\u0001',
      ]);
      a.firstname = pick(['Max', 'Erika', '', null]);
      if (chance(0.7)) a.date_of_birth = pick(['1970-01-02', '2001-13-40', '1980-05-05', '']);
    }
    if (chance(0.5)) a.current_legal_form_id = pick(['lf0', 'lf1', 'lf2', 'lf3', 'lf9', null]);
    if (chance(0.5)) a.name = pick(['Alpha GmbH', 'Beta AG', 'Delta KG', 'Alpha GmbH', '', null]);
    if (chance(0.3))
      a.detail = {
        registration_number: pick(['HRB 1', 7, null, '']),
        registered_company_name: pick(['Gamma KG', null]),
      };
    addressees.push(a);
    if (chance(0.05)) addressees.push({ ...a, current_surname: 'Doppelt' }); // repeated id
  }
  const clients: WorkerClient[] = [];
  for (let i = chance(0.05) ? 0 : 1 + Math.floor(rand() * 4); i > 0; i--) {
    const c: WorkerClient = {
      number: pick(['1', '2', '3', '4', '5', '6', 7, '']),
      name: pick(['Eins GmbH', 'Zwei', 'Drei AG', 'Vier', 'Fuenf', 'Sechs KG', '', 'Drei\u0002']),
      status: pick([
        'active',
        'active',
        'active',
        'inactive',
        'weg',
      ] as const) as WorkerClient['status'],
    };
    const which = pick(['legal', 'legal', 'natural', 'natural', 'both', 'none']);
    if (which === 'legal' || which === 'both') c.legal_person_id = pick(ids);
    if (which === 'natural' || which === 'both') c.natural_person_id = pick(ids);
    if (chance(0.2)) c.client_to = pick(['2021-12-31', '2021-12-31T00:00:00', '']);
    clients.push(c);
  }
  const names = [
    'Gesellschafter',
    'GES',
    'Kind',
    'Ehemann',
    'Prokurist',
    '',
    '   ',
    'Geschäftsführer',
    'Gesetzlicher Vertreter des Unternehmens',
    'Sohn',
  ];
  const types = ['natural_person', 'legal_person', 'natural_person', undefined, 'x'];
  const relationships: WorkerRelationship[] = [];
  for (let i = Math.floor(rand() * 10); i > 0; i--) {
    const r: WorkerRelationship = {
      has_addressee_id: pick([...ids, ...ids, 'zz', 7]),
      is_addressee_id: pick([...ids, ...ids, 'zz']),
    };
    const ht = pick(types);
    const isT = pick(types);
    if (ht !== undefined) r.has_addressee_type = ht;
    if (isT !== undefined) r.is_addressee_type = isT;
    if (chance(0.9)) r.name = pick(names);
    if (chance(0.3)) r.abbreviation = pick(['GES', 'GV', 'WB', 'xx', '']);
    relationships.push(r);
    if (chance(0.2)) relationships.push({ ...r }); // the same relationship fetched from both sides
  }
  const failures = chance(0.1) ? [{ ref: 'addressee a0', status: 406 }] : [];
  return { clients, addressees, relationships, legalForms, failures };
}

describe('fuzz: random worker answers keep the invariants', () => {
  it('3000 cases: every relation in one list, every party a target or listed, nothing thrown', () => {
    let withRelations = 0;
    let withQuestions = 0;
    for (let seed = 1; seed <= 3000; seed++) {
      const resp = randomResponse(seed);
      const res = mapWorkerResponse(resp);
      if (!res.ok) continue;
      const r = res.value;
      if (r.relations.length > 0) withRelations++;
      if (r.legalFormQuestions.length > 0) withQuestions++;
      try {
        expectInvariants(r);
        expect(r.relations.length).toBeLessThanOrEqual(resp.relationships.length);
        const keys = r.relations.map((x) => JSON.stringify([x.from, x.to, x.kind.toLowerCase()]));
        expect(new Set(keys).size).toBe(keys.length);
        for (const q of r.legalFormQuestions) {
          expect(q.count).toBeGreaterThan(0);
          expect(q.mandateIds.length).toBeLessThanOrEqual(MAX_LEGAL_FORM_QUESTION_EXAMPLES);
        }
        // a mandate row rejected for its legal form is never lost: it is counted in a question
        const unknownForm = r.rejected.filter((x) => x.reason === 'unknown-legal-form').length;
        expect(r.legalFormQuestions.reduce((n, q) => n + q.count, 0)).toBeGreaterThanOrEqual(
          unknownForm,
        );
        const ids = new Set(r.mandates.map((m) => m.id));
        for (const p of r.persons) expect(ids.has(p.mandateId)).toBe(true);
        for (const id of Object.keys(r.mandateParties)) expect(ids.has(id)).toBe(true);
        for (const m of r.mandates) expect(Object.keys(r.mandateParties)).toContain(m.id);
      } catch (e) {
        throw new Error(`seed ${seed}: ${(e as Error).message}`, { cause: e });
      }
    }
    // the generator must actually reach the interesting paths
    expect(withRelations).toBeGreaterThan(100);
    expect(withQuestions).toBeGreaterThan(50);
  });
});
