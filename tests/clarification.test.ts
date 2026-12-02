import {
  MAX_LEGAL_FORM_QUESTION_EXAMPLES,
  clarificationInput,
  clarify,
  decide,
  emptyLegalFormBook,
  importMandates,
  legalFormSet,
  resolveLegalFormQuestion,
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

/* ------------------------------------------------------------ audit round 18 */

describe('F1: every accepted mandate has a party, an unusable addressee is reported', () => {
  const resp = (): WorkerResponse => ({
    legalForms: [{ id: 'lf', name: 'GmbH' }],
    failures: [],
    clients: [
      { number: '1', name: 'Eins GmbH', status: 'active', legal_person_id: 'a\u0001' },
      { number: '2', name: 'Zwei GmbH', status: 'active', legal_person_id: 'b'.repeat(500) },
      { number: '3', name: 'Drei GmbH', status: 'active', legal_person_id: 'c' },
    ],
    addressees: [
      { id: 'a\u0001', current_legal_form_id: 'lf' },
      { id: 'b'.repeat(500), current_legal_form_id: 'lf' },
      { id: 'c', current_legal_form_id: 'lf' },
    ],
    relationships: [],
  });
  it('names the mandate as its own party, carries the number in `ref`, sets `incomplete`', () => {
    const r = value(mapWorkerResponse(resp()));
    expect(r.mandates.map((m) => m.id)).toEqual(['1', '2', '3']);
    expect(r.mandateParties['1']).toBe('mandat:1');
    expect(r.mandateParties['2']).toBe('mandat:2');
    expect(r.mandateParties['3']).toBe(k('c'));
    expect(r.parties['mandat:1']).toMatchObject({
      kind: 'gesellschaft',
      name: 'Eins GmbH',
      legalForm: 'gmbh',
    });
    expect(r.rejected).toEqual([
      { line: 1, reason: 'bad-id', source: 'worker', ref: '1' },
      { line: 2, reason: 'bad-id', source: 'worker', ref: '2' },
    ]);
    expect(r.incomplete).toBe(true);
    const c = clarify(r);
    expect(c.screening.targets.map((t) => t.key)).toEqual(['mandat:1', 'mandat:2', k('c')].sort());
    expectInvariants(r, c);
  });
  it('a clean answer is not incomplete', () => {
    const d = resp();
    const r = value(
      mapWorkerResponse({ ...d, clients: d.clients.slice(2), addressees: d.addressees.slice(2) }),
    );
    expect(r.incomplete).toBe(false);
  });
});

describe('F2: a core role between like parties is kept open, never accepted, never lost', () => {
  const two = (): WorkerResponse => ({
    legalForms: [{ id: 'lf', name: 'GmbH' }],
    failures: [],
    clients: [
      { number: '1', name: 'Eins GmbH', status: 'active', legal_person_id: 'a' },
      { number: '2', name: 'Zwei GmbH', status: 'active', legal_person_id: 'b' },
    ],
    addressees: [
      { id: 'a', current_legal_form_id: 'lf' },
      { id: 'b', current_legal_form_id: 'lf' },
    ],
    relationships: [{ name: 'Gesellschafter', has_addressee_id: 'b', is_addressee_id: 'a' }],
  });
  it('two client companies: open as richtung-unklar, not rejected, not incomplete', () => {
    const r = value(mapWorkerResponse(two()));
    expect(r.rejected).toEqual([]);
    expect(r.incomplete).toBe(false);
    expect(r.relations).toEqual([
      {
        from: k('b'),
        to: k('a'),
        kind: 'Gesellschafter',
        role: 'gesellschafter',
        directionUnclear: true,
      },
    ]);
    const c = clarify(r);
    expect(c.resolved.accepted).toEqual([]);
    expect(c.resolved.open.map((x) => x.reason)).toEqual(['richtung-unklar']);
    expect(c.screening.targets.map((t) => [t.key, t.openReasons])).toEqual([
      [k('a'), ['richtung-unklar']],
      [k('b'), ['richtung-unklar']],
    ]);
    expectInvariants(r, c);
    // the chain does not tear silently
    const chain = naturalPersonsBehind(k('a'), c.resolved.accepted, r.parties, {
      open: c.resolved.open,
    });
    expect(chain.persons).toEqual([]);
    expect(chain.unclearChecked).toBe(true);
    expect(chain.unclearLinks).toEqual(r.relations);
    // without `open` the field cannot tell: the flag says so
    const blind = naturalPersonsBehind(k('a'), c.resolved.accepted, r.parties);
    expect(blind).toMatchObject({ unclearChecked: false, unclearLinks: [] });
  });
  it('no decision, rule or acknowledgement can accept or hide it', () => {
    const r = value(mapWorkerResponse(two()));
    const rel = r.relations[0] as Relation;
    expect(
      decide(
        rel,
        'nicht-relevant',
        undefined,
        '2026-11-29',
        'x',
        r.parties,
        undefined,
        true,
        r.relations,
      ).ok,
    ).toBe(false);
    const forged = resolveRelations(
      r.relations,
      r.parties,
      [],
      [
        {
          kind: 'gesellschafter',
          relevance: 'nicht-relevant',
          decidedOn: '2026-11-29',
          confirmed: true,
        },
      ],
    );
    expect(forged.open.map((x) => x.reason)).toEqual(['richtung-unklar']);
    expect(forged.accepted).toEqual([]);
    expect(forged.ignored).toEqual([]);
  });
  it('a guardian between two natural persons and two companies without a client', () => {
    const r = value(
      mapWorkerResponse({
        legalForms: [{ id: 'lf', name: 'GmbH' }],
        failures: [],
        clients: [{ number: '1', name: 'Eins GmbH', status: 'active', legal_person_id: 'a' }],
        addressees: [
          { id: 'a', current_legal_form_id: 'lf' },
          { id: 'p', current_surname: 'Muster', firstname: 'Max', date_of_birth: '1980-01-01' },
          { id: 'q', current_surname: 'Muster', firstname: 'Kim', date_of_birth: '2012-01-01' },
          { id: 'x', current_legal_form_id: 'lf', name: 'X GmbH' },
          { id: 'y', current_legal_form_id: 'lf', name: 'Y GmbH' },
        ],
        relationships: [
          {
            name: 'Gesetzlicher Vertreter der Person',
            has_addressee_id: 'p',
            is_addressee_id: 'q',
            has_addressee_type: 'natural_person',
            is_addressee_type: 'natural_person',
          },
          {
            name: 'Gesellschafter',
            has_addressee_id: 'a',
            is_addressee_id: 'p',
            is_addressee_type: 'natural_person',
          },
          { name: 'Gesellschafter', has_addressee_id: 'x', is_addressee_id: 'y' },
          { name: 'Gesellschafter', has_addressee_id: 'x', is_addressee_id: 'a' },
        ],
      }),
    );
    expect(r.rejected).toEqual([]);
    const c = clarify(r);
    // only relations hanging at the mandate component count: x -> a is a holding (x is no client): accepted
    const unclear = c.resolved.open
      .filter((x) => x.reason === 'richtung-unklar')
      .map((x) => x.relation.kind);
    expect(unclear.sort()).toEqual(['Gesellschafter', 'Gesetzlicher Vertreter der Person'].sort());
    expect(c.resolved.accepted.every((x) => x.relation.directionUnclear !== true)).toBe(true);
    expectInvariants(r, c);
    // persons never lists an unclear holder
    expect(r.persons.map((p) => p.surname + p.firstname)).toEqual(['MusterMax']);
  });
});

describe('F3: parties of rejected rows are never silent', () => {
  const mandates = [
    'Mandantennummer;Name;Rechtsform;Status',
    '1;Muster GmbH;GmbH;aktiv',
    '3;Seltsam Fantasia;Fantasia-Gesellschaft;aktiv',
    '4;Doppel A;GmbH;aktiv',
    '4;Doppel B;GmbH;aktiv',
    '5;Zweimal unbekannt;Fantasia-Gesellschaft;aktiv',
    '5;Zweimal unbekannt;Fantasia-Gesellschaft;aktiv',
    '6;Falscher Status;GmbH;vielleicht',
  ].join('\n');
  const persons = [
    'Mandantennummer,Rolle,Name,Vorname,Geburtsdatum',
    '1,,Ohne,Rolle,1970',
    '9,Gesellschafter,Fremd,Frida,',
    '3,Gesellschafter,Seltsam,Sven,05.03.1980',
    '3,Ehefrau,Seltsam,Sabine,',
    '4,Gesellschafter,Doppelt,Dora,',
    '1,Gesellschafter,Gut,Gerda,01.02.1990',
    '1,Gesellschafter,Kontroll\u0001,Karl,',
  ].join('\n');
  it('CSV: rows with an empty role, an unknown mandate or a duplicate mandate are listed with their name', () => {
    const r = value(importMandates(mandates, { personsCsv: persons }));
    const rows = r.unscreened.map((u) => [u.source, u.line, u.reason]);
    expect(rows).toEqual(
      expect.arrayContaining([
        ['persons', 2, 'bad-role'],
        ['persons', 3, 'unknown-mandate'],
        ['persons', 6, 'duplicate-id'],
        ['mandates', 4, 'duplicate-id'],
        ['mandates', 5, 'duplicate-id'],
        ['mandates', 8, 'bad-status'],
      ]),
    );
    expect(r.unscreened.find((u) => u.line === 2 && u.source === 'persons')?.identity).toEqual({
      surname: 'Ohne',
      firstname: 'Rolle',
      birth: '1970',
    });
    // a control character in a name is blanked, the person is still listed
    expect(
      r.unscreened.some((u) => 'surname' in u.identity && u.identity.surname === 'Kontroll'),
    ).toBe(true);
    const c = clarify(r);
    const listed = c.screening.notScreened.filter((n) => n.reason === 'zeile-abgelehnt');
    expect(listed).toHaveLength(r.unscreened.length);
    expect(new Set(listed.map((n) => n.party)).size).toBe(listed.length);
    expect(listed[0]).toMatchObject({
      party: expect.stringMatching(/^zeile:/),
      identity: expect.anything(),
    });
    expectInvariants(r, c);
  });
  it('CSV: a mandate with an unknown legal form is a pending party, its persons hang on it', () => {
    const r = value(importMandates(mandates, { personsCsv: persons }));
    expect(r.mandates.map((m) => m.id)).toEqual(['1']);
    expect(r.pendingMandateParties).toEqual({ '3': 'mandat:3' }); // 5 twice: no pending party, rows listed
    expect(r.parties['mandat:3']).toEqual({
      kind: 'gesellschaft',
      name: 'Seltsam Fantasia',
      legalForm: null,
      registerNumber: null,
    });
    expect(r.relations.filter((x) => x.to === 'mandat:3').map((x) => x.kind)).toEqual([
      'Gesellschafter',
      'Ehefrau',
    ]);
    expect(
      r.unscreened.filter((u) => u.reason === 'unknown-legal-form').map((u) => u.line),
    ).toEqual([6, 7]);
    expect(r.legalFormQuestions.map((q) => q.text)).toContain('fantasia gesellschaft');
    expect(r.persons.every((p) => p.mandateId === '1')).toBe(true);
    const c = clarify(r);
    const t = c.screening.targets.find((x) => x.key === 'mandat:3');
    expect(t).toMatchObject({ kind: 'gesellschaft', name: 'Seltsam Fantasia' });
    expect(
      c.resolved.open.filter((x) => x.relation.to === 'mandat:3').map((x) => x.relation.kind),
    ).toEqual(['Ehefrau']);
    expect(c.resolved.accepted.filter((x) => x.relation.to === 'mandat:3').length).toBe(1);
    expectInvariants(r, c);
  });
  it('CSV: a pending mandate without any person row is still screened (provisional)', () => {
    const r = value(
      importMandates(
        'Mandantennummer;Name;Rechtsform;Status\n3;Allein;Fantasia-Gesellschaft;aktiv',
      ),
    );
    expect(r.mandates).toEqual([]);
    const c = clarify(r);
    expect(c.screening.targets.map((t) => [t.key, t.status])).toEqual([['mandat:3', 'vorlaeufig']]);
    expect(c.onlyIgnored).toEqual([]);
  });
  it('the answer to the question takes the mandate over; a number that now meets an accepted one is a duplicate', () => {
    const csv =
      'Mandantennummer;Name;Rechtsform;Status\n3;Alt;GmbH;aktiv\n3;Neu;Fantasia-Gesellschaft;aktiv\n4;Allein;Fantasia-Gesellschaft;aktiv';
    const before = value(importMandates(csv));
    expect(before.mandates.map((m) => m.id)).toEqual(['3']);
    expect(before.pendingMandateParties).toEqual({ '4': 'mandat:4' }); // 3 meets an accepted one: listed, not pending
    expect(before.unscreened.map((u) => [u.line, u.reason])).toEqual([[3, 'unknown-legal-form']]);
    const book = value(
      resolveLegalFormQuestion(
        emptyLegalFormBook(),
        before.legalFormQuestions[0]!,
        { action: 'zuordnen', formKey: 'gmbh' },
        '2026-11-29',
        'Kanzlei hat entschieden',
      ),
    ).book;
    const after = value(importMandates(csv, { forms: legalFormSet(book) }));
    // the previously accepted mandate 3 is gone with its twin: both are reported, never one silently kept
    expect(after.duplicates).toEqual([{ id: '3', lines: [2, 3] }]);
    expect(after.mandates.map((m) => m.id)).toEqual(['4']);
    expect(after.pendingMandateParties).toEqual({});
    expect(after.unscreened.map((u) => [u.line, u.reason])).toEqual([
      [2, 'duplicate-id'],
      [3, 'duplicate-id'],
    ]);
  });
  it('worker: a client with an unknown legal form is a pending party and its relations are open', () => {
    const resp: WorkerResponse = {
      legalForms: [
        { id: 'lf', name: 'GmbH' },
        { id: 'lx', name: 'Fantasia-Gesellschaft' },
      ],
      failures: [],
      clients: [{ number: '7', name: 'Sieben Fantasia', status: 'active', legal_person_id: 'a' }],
      addressees: [
        { id: 'a', current_legal_form_id: 'lx' },
        { id: 'p', current_surname: 'Muster', firstname: 'Max', date_of_birth: '1980-01-01' },
      ],
      relationships: [
        {
          name: 'Gesellschafter',
          has_addressee_id: 'p',
          is_addressee_id: 'a',
          has_addressee_type: 'natural_person',
        },
      ],
    };
    const r = value(mapWorkerResponse(resp));
    expect(r.mandates).toEqual([]);
    expect(r.pendingMandateParties).toEqual({ '7': k('a') });
    expect(r.parties[k('a')]).toMatchObject({
      kind: 'gesellschaft',
      name: 'Sieben Fantasia',
      legalForm: null,
    });
    expect(r.relations).toHaveLength(1);
    expect(r.legalFormQuestions).toEqual([
      { text: 'fantasia gesellschaft', count: 1, mandateIds: ['7'] },
    ]);
    const c = clarify(r);
    expect(c.screening.targets.map((t) => [t.key, t.status]).sort()).toEqual([
      [k('a'), 'bestaetigt'],
      [k('p'), 'bestaetigt'],
    ]);
    expectInvariants(r, c);
  });
  it('worker: a rejected client and a relationship without a role are listed with their parties', () => {
    const r = value(
      mapWorkerResponse({
        legalForms: [{ id: 'lf', name: 'GmbH' }],
        failures: [],
        clients: [
          { number: '1', name: 'Eins GmbH', status: 'active', legal_person_id: 'a' },
          { number: '2', name: 'Zwei GmbH', status: 'kaputt' as 'active', legal_person_id: 'b' },
        ],
        addressees: [
          { id: 'a', current_legal_form_id: 'lf' },
          { id: 'b', current_legal_form_id: 'lf' },
          { id: 'p', current_surname: 'Muster', firstname: 'Max' },
          { id: 'q', current_surname: 'Beispiel', firstname: 'Eva' },
        ],
        relationships: [
          {
            name: '  ',
            has_addressee_id: 'p',
            is_addressee_id: 'a',
            has_addressee_type: 'natural_person',
          },
          {
            name: 'Gesellschafter',
            has_addressee_id: 'q',
            is_addressee_id: 'b',
            has_addressee_type: 'natural_person',
          },
        ],
      }),
    );
    expect(r.rejected.map((x) => [x.line, x.reason])).toEqual([
      [1, 'bad-role'],
      [2, 'bad-status'],
    ]);
    const who = r.unscreened.map((u) => [
      u.line,
      u.reason,
      'surname' in u.identity ? u.identity.surname : u.identity.name,
    ]);
    expect(who).toEqual(
      expect.arrayContaining([
        [2, 'bad-status', 'Zwei GmbH'],
        [1, 'bad-role', 'Muster'],
        [2, 'unknown-mandate', 'Beispiel'],
      ]),
    );
    expectInvariants(r);
  });
});

/* ------------------------------------------------------------ end-to-end fuzz, audit round 18 */

const usableName = (v: unknown): boolean =>
  // eslint-disable-next-line no-control-regex
  typeof v === 'string' && v.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim() !== '';
const numberText = (v: unknown): string | null =>
  typeof v === 'string' && v.trim() !== ''
    ? v.trim()
    : typeof v === 'number' && Number.isFinite(v)
      ? String(v)
      : null;

/** Invariants of the whole chain: import -> clarify. Nothing thrown, nothing silent, nothing listed twice. */
function expectEndToEnd(r: ImportResult) {
  const c = clarify(r);
  expectInvariants(r, c);
  // every accepted mandate has a party; every pending party is screened (target or listed)
  for (const m of r.mandates) {
    const key = r.mandateParties[m.id];
    expect(key, `mandate ${m.id} without a party`).toBeDefined();
    expect(Object.keys(r.parties)).toContain(key);
  }
  const screened = new Set([
    ...c.screening.targets.map((t) => t.key),
    ...c.screening.notScreened.map((n) => n.party),
  ]);
  for (const key of Object.values(r.pendingMandateParties)) expect(screened.has(key)).toBe(true);
  for (const id of Object.keys(r.pendingMandateParties))
    expect(r.mandates.map((m) => m.id)).not.toContain(id);
  // every party of a rejected row is listed as not screened
  const rows = c.screening.notScreened.filter((n) => n.reason === 'zeile-abgelehnt');
  expect(rows).toHaveLength(r.unscreened.length);
  // a relation whose direction is unclear is open, never accepted, never ignored
  for (const x of c.resolved.accepted) expect(x.relation.directionUnclear).toBeUndefined();
  for (const x of c.resolved.ignored) expect(x.relation.directionUnclear).toBeUndefined();
  for (const x of r.relations)
    if (x.directionUnclear === true)
      expect(c.resolved.open.find((o) => o.relation === x)?.reason).toBe('richtung-unklar');
  // a failed addressee of a client always makes the result incomplete
  if (r.rejected.some((x) => x.source === 'worker' && x.reason === 'bad-id' && x.ref !== undefined))
    expect(r.incomplete).toBe(true);
  for (const m of r.mandates) expect(Object.keys(r.mandateParties)).toContain(m.id);
  return c;
}

function randomWorkerResponse2(seed: number): WorkerResponse {
  const rand = rng(seed * 7919);
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)] as T;
  const chance = (p: number) => rand() < p;
  const ids = ['a0', 'a1', 'a2', 'a3', 'a4', 'a5', 'a\u0001', 'x'.repeat(500)];
  const legalForms: WorkerLegalForm[] = [
    { id: 'lf0', name: 'GmbH' },
    { id: 'lf1', name: 'Fantasia-Gesellschaft' },
    { id: 'lf2', name: 'Einzelunternehmen' },
  ].filter(() => chance(0.9));
  const addressees: WorkerAddressee[] = [];
  for (const id of ids) {
    if (chance(0.08)) continue;
    const a: WorkerAddressee = { id };
    if (chance(0.5)) {
      a.current_surname = pick(['Muster', 'Beispiel', '', 'Kontroll\u0001']);
      a.firstname = pick(['Max', 'Erika', '', null]);
      if (chance(0.5)) a.date_of_birth = pick(['1970-01-02', '2001-13-40', '']);
    }
    if (chance(0.7)) a.current_legal_form_id = pick(['lf0', 'lf1', 'lf2', 'lf9', null]);
    if (chance(0.6)) a.name = pick(['Alpha GmbH', 'Beta AG', '', 'Gam\u0002ma']);
    addressees.push(a);
  }
  const clients: WorkerClient[] = [];
  for (let i = 1 + Math.floor(rand() * 5); i > 0; i--) {
    const c: WorkerClient = {
      number: pick(['1', '2', '3', '4', 5, '']),
      name: pick(['Eins GmbH', 'Zwei', 'Drei AG', 'Vier', '', 'Fuenf\u0003']),
      status: pick(['active', 'active', 'inactive', 'weg'] as const) as WorkerClient['status'],
    };
    const which = pick(['legal', 'legal', 'natural', 'both']);
    if (which === 'legal' || which === 'both') c.legal_person_id = pick(ids);
    if (which === 'natural' || which === 'both') c.natural_person_id = pick(ids);
    clients.push(c);
  }
  const names = [
    'Gesellschafter',
    'Gesetzlicher Vertreter der Person',
    'Kind',
    'Ehemann',
    'Geschäftsführer',
    '',
    'GES',
    'Prokurist',
  ];
  const types = ['natural_person', 'legal_person', undefined];
  const relationships: WorkerRelationship[] = [];
  for (let i = Math.floor(rand() * 10); i > 0; i--) {
    const rr: WorkerRelationship = { has_addressee_id: pick(ids), is_addressee_id: pick(ids) };
    const ht = pick(types);
    const it = pick(types);
    if (ht !== undefined) rr.has_addressee_type = ht;
    if (it !== undefined) rr.is_addressee_type = it;
    if (chance(0.95)) rr.name = pick(names);
    relationships.push(rr);
  }
  return { clients, addressees, relationships, legalForms, failures: [] };
}

/** Every client row of a worker answer is an accepted mandate with a party, a pending party or listed. */
function expectClientsCovered(resp: WorkerResponse, r: ImportResult) {
  resp.clients.forEach((c, i) => {
    const line = i + 1;
    const num = numberText(c.number);
    const accepted = num !== null && r.mandates.some((m) => m.id === num);
    if (accepted) return expect(r.mandateParties[num as string]).toBeDefined();
    if (!usableName(c.name)) return;
    const covered =
      (num !== null && r.pendingMandateParties[num] !== undefined) ||
      r.unscreened.some((u) => u.source === 'worker' && u.line === line);
    expect(
      covered,
      `client line ${line} (${String(c.number)}) is neither accepted, pending nor listed`,
    ).toBe(true);
  });
}

describe('end-to-end fuzz (audit round 18)', () => {
  it('5000 random worker answers: every party is a target, listed or ignored; every relation once; no throw', () => {
    let unclear = 0;
    let pending = 0;
    let listed = 0;
    let fallback = 0;
    for (let seed = 1; seed <= 5000; seed++) {
      const resp = randomWorkerResponse2(seed);
      try {
        const res = mapWorkerResponse(resp);
        if (!res.ok) continue;
        const r = res.value;
        expectEndToEnd(r);
        expectClientsCovered(resp, r);
        if (r.relations.some((x) => x.directionUnclear)) unclear++;
        if (Object.keys(r.pendingMandateParties).length > 0) pending++;
        if (r.unscreened.length > 0) listed++;
        if (Object.values(r.mandateParties).some((x) => x.startsWith('mandat:'))) fallback++;
      } catch (e) {
        throw new Error(`seed ${seed}: ${(e as Error).message}`, { cause: e });
      }
    }
    // the generator really reaches the interesting paths
    expect(unclear).toBeGreaterThan(50);
    expect(pending).toBeGreaterThan(100);
    expect(listed).toBeGreaterThan(500);
    expect(fallback).toBeGreaterThan(50);
  }, 120_000);

  it('5000 random CSV pairs: the same invariants, rows of rejected lines are listed', () => {
    let pendingSeen = 0;
    let listedRows = 0;
    for (let seed = 1; seed <= 5000; seed++) {
      const rand = rng(seed * 104729);
      const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)] as T;
      const mrows: string[][] = [];
      for (let i = Math.floor(rand() * 6); i > 0; i--)
        mrows.push([
          pick(['1', '2', '3', '4', '5', '3', '']),
          pick(['Alpha GmbH', 'Beta', 'Gamma AG', '', 'Del\u0001ta']),
          pick(['GmbH', 'Fantasia-Gesellschaft', 'Einzelunternehmen', '', 'AG', 'Xyz']),
          pick(['aktiv', 'aktiv', 'inaktiv', 'weg']),
        ]);
      const prows: string[][] = [];
      for (let i = Math.floor(rand() * 8); i > 0; i--)
        prows.push([
          pick(['1', '2', '3', '4', '5', '7', '']),
          pick(['Gesellschafter', 'Kind', '', 'Geschäftsführer', 'Ehemann', 'GES']),
          pick(['Muster', 'Beispiel', '', 'Kon\u0001troll']),
          pick(['Max', 'Erika', '', 'Kim']),
          pick(['', '1980', '05.03.1980', 'xx']),
        ]);
      const mcsv = [
        'Mandantennummer;Name;Rechtsform;Status',
        ...mrows.map((x) => x.join(';')),
      ].join('\n');
      const pcsv = [
        'Mandantennummer,Rolle,Name,Vorname,Geburtsdatum',
        ...prows.map((x) => x.join(',')),
      ].join('\n');
      try {
        const res = importMandates(mcsv, { personsCsv: pcsv });
        if (!res.ok) continue;
        const r = res.value;
        expectEndToEnd(r);
        // person rows: a rejected line with a usable name is listed (the row's own fields are known here)
        prows.forEach((row, i) => {
          const line = i + 2;
          const rej = r.rejected.find((x) => x.source === 'persons' && x.line === line);
          if (rej && (row[2] !== '' || row[3] !== '')) {
            expect(
              r.unscreened.some((u) => u.source === 'persons' && u.line === line),
              `person line ${line} rejected as ${rej.reason} but not listed`,
            ).toBe(true);
            listedRows++;
          }
        });
        // mandate rows: accepted, pending, duplicate-listed or listed
        mrows.forEach((row, i) => {
          const line = i + 2;
          const accepted =
            r.mandates.some((m) => m.id === row[0]) && !r.duplicates.some((d) => d.id === row[0]);
          if (accepted || row[1] === '') return;
          const covered =
            r.pendingMandateParties[row[0] as string] !== undefined ||
            r.unscreened.some((u) => u.source === 'mandates' && u.line === line);
          expect(covered, `mandate line ${line} is neither accepted, pending nor listed`).toBe(
            true,
          );
        });
        if (Object.keys(r.pendingMandateParties).length > 0) pendingSeen++;
      } catch (e) {
        throw new Error(`seed ${seed}: ${(e as Error).message}`, { cause: e });
      }
    }
    expect(pendingSeen).toBeGreaterThan(300);
    expect(listedRows).toBeGreaterThan(2000);
  }, 120_000);
});
