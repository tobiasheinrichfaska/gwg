import type {
  DatevAddressee,
  DatevClient,
  DatevLegalForm,
  DatevRelationship,
  DatevRelationshipType,
} from './datev.ts';
import type { FetchFn, FetchInit, FetchResponse } from './datevClient.ts';

/**
 * Test double of the DATEV worker, interface v1 (docs/uebergabe-datev.md section 3), over a small INVENTED
 * data set. It checks the key header, the positive list and the filter syntax, can simulate the failures
 * the fetch procedure must survive, and measures how many requests were in flight at the same time.
 * All names and numbers are made up; never put real DATEV answers in here.
 */

export interface FakeData {
  clients: DatevClient[];
  addressees: Record<string, DatevAddressee>;
  relationships: DatevRelationship[];
  legalForms: DatevLegalForm[];
  relationshipTypes: DatevRelationshipType[];
}

export interface FakeOptions {
  /** Key the fake accepts; default 'test-key'. */
  key?: string;
  /** `/v1/status` says `datev: 'nicht erreichbar'`. */
  datevDown?: boolean;
  /** The worker itself is unreachable: fetchFn rejects (connection refused). */
  unreachable?: boolean;
  /** Every data call answers with this worker error status (401/403/502/504). */
  workerError?: 401 | 403 | 502 | 504;
  /** Addressee id -> number of 406 answers to `expand=*` before it works (Infinity = always). */
  expand406?: Record<string, number>;
  /** Relationship filters answer 400 for these addressee ids ('all' = every filter). */
  filter400?: readonly string[] | 'all';
  /** Delay per request in ms (default 1, so requests overlap); the fake sleeps with setTimeout. */
  latencyMs?: number;
}

export interface FakeStats {
  /** Highest number of requests in flight at one time. */
  maxInFlight: number;
  /** "path?query" of every request in order (no key, no host). */
  requests: string[];
  /** Number of requests per addressee id for `addressees/{id}` (with and without expand). */
  addresseeCalls: Record<string, number>;
}

export interface FakeWorker {
  fetchFn: FetchFn;
  stats: FakeStats;
  options: FakeOptions;
}

const json = (status: number, body: unknown): FetchResponse => ({
  status,
  json: () => Promise.resolve(body),
});

const ALLOWED = [
  'master-data/v1/clients',
  'master-data/v1/relationships',
  'master-data/v1/relationship-types',
  'master-data/v1/legal-forms',
  'master-data/v1/country-codes',
];

export function createFakeWorker(data: FakeData, options: FakeOptions = {}): FakeWorker {
  const stats: FakeStats = { maxInFlight: 0, requests: [], addresseeCalls: {} };
  const remaining406 = new Map(Object.entries(options.expand406 ?? {}));
  let inFlight = 0;

  const handle = (url: URL): FetchResponse => {
    const route = url.pathname;
    if (route === '/v1/status') {
      return json(200, {
        version: 'fake-1',
        datev: options.datevDown ? 'nicht erreichbar' : 'erreichbar',
        pfade: ALLOWED,
      });
    }
    const prefix = '/v1/datev/';
    if (!route.startsWith(prefix))
      return json(404, { fehler: 'unbekannt', text: 'Pfad unbekannt' });
    const path = route.slice(prefix.length);
    const isAddressee = /^master-data\/v1\/addressees\/[A-Za-z0-9_-]+$/.test(path);
    if (!isAddressee && !ALLOWED.includes(path)) {
      return json(403, {
        fehler: 'pfad-nicht-erlaubt',
        text: 'Dieser Pfad ist für den Schlüssel nicht freigegeben.',
      });
    }
    if (options.workerError) {
      const texts: Record<number, [string, string]> = {
        401: ['schluessel', 'Schlüssel fehlt oder ist falsch.'],
        403: ['pfad-nicht-erlaubt', 'Pfad nicht erlaubt.'],
        502: ['datev-nicht-erreichbar', 'DATEVconnect ist nicht erreichbar.'],
        504: ['zeitueberschreitung', 'DATEVconnect antwortet nicht rechtzeitig.'],
      };
      const [fehler, text] = texts[options.workerError] ?? ['fehler', 'Fehler'];
      return json(options.workerError, { fehler, text });
    }
    const q = url.searchParams;
    if (path === 'master-data/v1/clients') {
      // DATEV answers 406 to expand on the client list.
      return q.has('expand') ? json(406, { message: 'not acceptable' }) : json(200, data.clients);
    }
    if (path === 'master-data/v1/relationship-types') return json(200, data.relationshipTypes);
    if (path === 'master-data/v1/legal-forms') return json(200, data.legalForms);
    if (path === 'master-data/v1/country-codes') return json(200, []);
    if (path === 'master-data/v1/relationships') {
      const m = /^(has_addressee_id|is_addressee_id) eq ([A-Za-z0-9_-]+)$/.exec(
        q.get('filter') ?? '',
      );
      if (!m) return json(400, { message: 'bad filter' });
      const [, field, id] = m as unknown as [
        string,
        'has_addressee_id' | 'is_addressee_id',
        string,
      ];
      if (options.filter400 === 'all' || options.filter400?.includes(id)) {
        return json(400, { message: 'bad request' });
      }
      return json(
        200,
        data.relationships.filter((r) => r[field] === id),
      );
    }
    const id = path.slice(path.lastIndexOf('/') + 1);
    stats.addresseeCalls[id] = (stats.addresseeCalls[id] ?? 0) + 1;
    const addr = data.addressees[id];
    if (!addr) return json(404, { message: 'not found' });
    if (q.get('expand') === '*') {
      const left = remaining406.get(id);
      if (left !== undefined && left > 0) {
        remaining406.set(id, left - 1);
        return json(406, { message: 'not acceptable' });
      }
      return json(200, addr);
    }
    // Without expand: the identity-bearing `detail` is missing.
    const { detail: _detail, ...basic } = addr;
    void _detail;
    return json(200, basic);
  };

  const fetchFn: FetchFn = async (url: string, init: FetchInit): Promise<FetchResponse> => {
    if (options.unreachable) throw new TypeError('fetch failed');
    const u = new URL(url);
    stats.requests.push(`${u.pathname}${u.search ? decodeURIComponent(u.search) : ''}`);
    inFlight++;
    stats.maxInFlight = Math.max(stats.maxInFlight, inFlight);
    try {
      await new Promise((r) => setTimeout(r, options.latencyMs ?? 1));
      if (init.headers['X-Datev-Worker-Key'] !== (options.key ?? 'test-key')) {
        return json(401, { fehler: 'schluessel', text: 'Schlüssel fehlt oder ist falsch.' });
      }
      return handle(u);
    } finally {
      inFlight--;
    }
  };
  return { fetchFn, stats, options };
}

// ---------------------------------------------------------------------------------------------
// Builders for the invented data
// ---------------------------------------------------------------------------------------------

export const FAKE_BASE = 'http://127.0.0.1:5199';

export const fakeClient = (
  number: string,
  name: string,
  addresseeId: string,
  over: Partial<DatevClient> = {},
  natural = false,
): DatevClient => ({
  number,
  name,
  status: 'active',
  client_since: '2015-01-01',
  client_to: null,
  [natural ? 'natural_person_id' : 'legal_person_id']: addresseeId,
  timestamp: '2026-01-10T08:00:00',
  ...over,
});

export const fakeCompany = (
  id: string,
  formId: string | null,
  over: Partial<DatevAddressee> = {},
): DatevAddressee => ({
  id,
  current_legal_form_id: formId,
  timestamp: '2026-01-10T08:00:00',
  ...over,
});

export const fakePerson = (
  id: string,
  surname: string,
  firstname: string,
  over: Partial<DatevAddressee> = {},
): DatevAddressee => ({
  id,
  current_surname: surname,
  firstname,
  date_of_birth: '1975-03-14T00:00:00',
  detail: {
    place_of_birth: 'Beispielstadt',
    nationality: 'deutsch',
    country_of_birth: 'Deutschland',
  },
  timestamp: '2026-01-10T08:00:00',
  ...over,
});

/** `has` is the company side, `is` the person side (the assumed direction; the mapping reads both). */
export const fakeRel = (
  id: string,
  typeId: string,
  name: string,
  company: string,
  person: string,
  over: Partial<DatevRelationship> = {},
): DatevRelationship => ({
  id,
  type_id: typeId,
  name,
  has_addressee_id: company,
  has_addressee_type: 'legal_person',
  is_addressee_id: person,
  is_addressee_type: 'natural_person',
  timestamp: '2026-01-10T08:00:00',
  ...over,
});

export const FAKE_RELATIONSHIP_TYPES: DatevRelationshipType[] = [
  { id: 'rt-ges', name: 'Gesellschafter', abbreviation: 'GES' },
  { id: 'rt-gv', name: 'Gesetzlicher Vertreter des Unternehmens', abbreviation: 'GV' },
  { id: 'rt-wb', name: 'Wirtschaftlich Berechtigter', abbreviation: 'WB' },
  { id: 'rt-bti', name: 'Betriebsinhaber', abbreviation: 'BTI' },
  { id: 'rt-kind', name: 'Kind' },
  { id: 'rt-xyz', name: 'Erfundene Sonderrolle' },
];

export const FAKE_LEGAL_FORMS: DatevLegalForm[] = [
  { id: 'lf-gmbh', name: 'GmbH', abbreviation: 'GmbH' },
  { id: 'lf-kg', name: 'Kommanditgesellschaft', abbreviation: 'KG' },
  { id: 'lf-ek', name: 'e. K.' },
  { id: 'lf-odd', name: 'Erfundene Rechtsform' },
];

/**
 * Default data set: 10001 Beispiel GmbH (two persons, one of them twice in different roles), 10002 a natural
 * person (own owner), 10003 Muster KG (one person shared with 10001). Everything is invented.
 */
export function defaultFakeData(): FakeData {
  return {
    clients: [
      fakeClient('10001', 'Beispiel GmbH', 'a-1'),
      fakeClient('10002', 'Erika Musterfrau', 'a-2', {}, true),
      fakeClient('10003', 'Muster KG', 'a-3'),
    ],
    addressees: {
      'a-1': fakeCompany('a-1', 'lf-gmbh'),
      'a-2': fakePerson('a-2', 'Musterfrau', 'Erika'),
      'a-3': fakeCompany('a-3', 'lf-kg'),
      'p-1': fakePerson('p-1', 'Beispiel', 'Max'),
      'p-2': fakePerson('p-2', 'Probe', 'Anna', { date_of_birth: '1980-11-02T00:00:00' }),
    },
    relationships: [
      fakeRel('r-1', 'rt-ges', 'Gesellschafter', 'a-1', 'p-1'),
      fakeRel('r-2', 'rt-gv', 'Gesetzlicher Vertreter des Unternehmens', 'a-1', 'p-1'),
      fakeRel('r-3', 'rt-wb', 'Wirtschaftlich Berechtigter', 'a-1', 'p-2'),
      fakeRel('r-4', 'rt-ges', 'Gesellschafter', 'a-3', 'p-1'),
      fakeRel('r-5', 'rt-kind', 'Kind', 'a-2', 'p-2', { has_addressee_type: 'natural_person' }),
    ],
    legalForms: FAKE_LEGAL_FORMS,
    relationshipTypes: FAKE_RELATIONSHIP_TYPES,
  };
}
