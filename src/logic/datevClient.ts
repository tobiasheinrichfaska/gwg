import { fail, ok, type Reason, type Result } from './model.ts';
import {
  isNaturalType,
  type DatevAddressee,
  type DatevClient,
  type DatevFetch,
  type DatevLegalForm,
  type DatevRelationship,
  type DatevRelationshipType,
  type FetchProblem,
} from './datev.ts';

/**
 * Fetch procedure of docs/uebergabe-datev.md section 4 against the worker interface v1. No global
 * `fetch` in here: the caller injects `fetchFn` (browser fetch in the app, `datevFake` in tests).
 *
 * Error codes (no new `Reason` was added):
 *  - 'bad-status': anything wrong with the transport or the worker: unreachable, 401/403, DATEV "nicht
 *    erreichbar", 5xx, 400/406 on single objects (those are problems, not failures), aborted by the caller.
 *    The detail text of a problem says which and why.
 *  - 'bad-list': the client list or a catalog did not come back as a JSON array.
 *  - 'bad-id': a request was refused by the path guard (never sent) or an unknown client number.
 * A fatal failure returns `fail(...)` and changes nothing; the reason text is sent to `onProgress`
 * (step 'aborted'). Per-object failures never stop the run: they land in `DatevFetch.problems`.
 * The key is only put into the request header; it appears in no URL, problem or progress message.
 */

export interface FetchResponse {
  status: number;
  json(): Promise<unknown>;
}

export interface FetchInit {
  method: 'GET';
  headers: Record<string, string>;
  signal?: AbortSignal;
}

export type FetchFn = (url: string, init: FetchInit) => Promise<FetchResponse>;

export type ProgressStep =
  | 'status'
  | 'catalogs'
  | 'clients'
  | 'addressees'
  | 'relationships'
  | 'persons'
  | 'done'
  | 'aborted';

export interface Progress {
  step: ProgressStep;
  done: number;
  total: number;
  /** Human-readable text (German), set on 'aborted'. */
  message?: string;
}

export interface FetchOptions {
  /** `http://127.0.0.1:<port>` */
  baseUrl: string;
  /** Worker key; sent as `X-Datev-Worker-Key`, never logged or returned. */
  key: string;
  fetchFn: FetchFn;
  onProgress?: (p: Progress) => void;
  signal?: AbortSignal;
  /** Requests in flight at the same time; capped at 4 (the agreed limit). */
  maxParallel?: number;
  /** Wait function for the 406 retries; default `setTimeout`. */
  sleep?: (ms: number) => Promise<void>;
  /** ISO time for `DatevFetch.fetchedAt`; default now. */
  now?: () => string;
}

export const MAX_PARALLEL = 4;
/** Waits before retry 1..3 after a 406 on `expand=*` (ms). */
export const RETRY_WAITS_MS = [2000, 5000, 15000] as const;
export const KEY_HEADER = 'X-Datev-Worker-Key';

/** The only DATEVconnect paths a key may read (section 3). `addressees/{id}` is matched by pattern. */
export const ALLOWED_PATHS: readonly string[] = [
  'master-data/v1/clients',
  'master-data/v1/relationships',
  'master-data/v1/relationship-types',
  'master-data/v1/legal-forms',
  'master-data/v1/country-codes',
];
const ADDRESSEE_PATH = /^master-data\/v1\/addressees\/[A-Za-z0-9_-]+$/;
const BASE_URL = /^http:\/\/(127\.0\.0\.1|localhost):\d{1,5}$/;
const SAFE_ID = /^[A-Za-z0-9_-]+$/;

/** Guard: true only for a path of the positive list (no query part, no traversal). */
export function isAllowedPath(path: string): boolean {
  return ALLOWED_PATHS.includes(path) || ADDRESSEE_PATH.test(path);
}

/** URL of a DATEVconnect path through the worker; fails ('bad-id') for a path outside the list. */
export function datevUrl(baseUrl: string, path: string, query?: string): Result<string> {
  if (!isAllowedPath(path)) return fail('bad-id');
  if (!BASE_URL.test(baseUrl.replace(/\/+$/, ''))) return fail('bad-status');
  return ok(`${baseUrl.replace(/\/+$/, '')}/v1/datev/${path}${query ? `?${query}` : ''}`);
}

type Call = { kind: 'ok'; body: unknown } | { kind: 'error'; status: number; text: string };

const defaultSleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

function describe(status: number, text: string): string {
  const base =
    status === 0
      ? 'Worker nicht erreichbar'
      : status === 401
        ? 'Schlüssel fehlt oder ist falsch (401)'
        : status === 403
          ? 'Pfad nicht erlaubt (403)'
          : status === 502
            ? 'DATEVconnect nicht erreichbar (502)'
            : status === 504
              ? 'Zeitüberschreitung (504)'
              : status === 400
                ? 'Anfrage abgelehnt (400)'
                : status === 406
                  ? 'DATEV lehnt die Anfrage ab (406)'
                  : `Antwort ${status}`;
  return text === '' ? base : `${base}: ${text.slice(0, 200)}`;
}

class Runner {
  fatal: string | null = null;
  readonly problems: FetchProblem[] = [];
  private readonly max: number;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(readonly opts: FetchOptions) {
    this.max = Math.max(1, Math.min(MAX_PARALLEL, Math.floor(opts.maxParallel ?? MAX_PARALLEL)));
    this.sleep = opts.sleep ?? defaultSleep;
  }

  progress(step: ProgressStep, done: number, total: number, message?: string): void {
    this.opts.onProgress?.(
      message === undefined ? { step, done, total } : { step, done, total, message },
    );
  }

  get stopped(): boolean {
    return this.fatal !== null || this.opts.signal?.aborted === true;
  }

  problem(p: FetchProblem): void {
    this.problems.push(p);
  }

  /** One GET through the worker. 401/403 stop the whole run (key or list wrong: nothing will work). */
  private async raw(url: string): Promise<Call> {
    const init: FetchInit = {
      method: 'GET',
      headers: { [KEY_HEADER]: this.opts.key },
      ...(this.opts.signal ? { signal: this.opts.signal } : {}),
    };
    let status: number;
    let body: unknown;
    try {
      const res = await this.opts.fetchFn(url, init);
      status = res.status;
      try {
        body = await res.json();
      } catch {
        body = undefined;
      }
    } catch {
      return { kind: 'error', status: 0, text: '' };
    }
    const o = body !== null && typeof body === 'object' ? (body as Record<string, unknown>) : null;
    const workerText =
      o && typeof o.fehler === 'string' ? (typeof o.text === 'string' ? o.text : o.fehler) : '';
    if (status === 200 && workerText === '' && body !== undefined) return { kind: 'ok', body };
    if (status === 200)
      return { kind: 'error', status: 502, text: workerText || 'Antwort ohne lesbaren Inhalt' };
    if (status === 401 || status === 403) this.fatal ??= describe(status, workerText);
    return { kind: 'error', status, text: workerText };
  }

  async data(path: string, query?: string): Promise<Call> {
    const url = datevUrl(this.opts.baseUrl, path, query);
    if (!url.ok)
      return { kind: 'error', status: -1, text: 'Pfad nicht auf der Positivliste, nicht gesendet' };
    return this.raw(url.value);
  }

  async status(): Promise<Call> {
    const base = this.opts.baseUrl.replace(/\/+$/, '');
    if (!BASE_URL.test(base))
      return { kind: 'error', status: -1, text: 'Adresse muss http://127.0.0.1:<Port> sein' };
    return this.raw(`${base}/v1/status`);
  }

  /** `addressees/{id}?expand=*` with the 406 retries; plain GET (flagged) when the 406 stays. */
  async addressee(id: string): Promise<{ addr: DatevAddressee; incomplete: boolean } | null> {
    const path = `master-data/v1/addressees/${id}`;
    let r = await this.data(path, 'expand=*');
    for (const wait of RETRY_WAITS_MS) {
      if (r.kind !== 'error' || r.status !== 406 || this.stopped) break;
      await this.sleep(wait);
      r = await this.data(path, 'expand=*');
    }
    const where = `addressee:${id}`;
    if (r.kind === 'error' && r.status === 406) {
      const plain = await this.data(path);
      if (plain.kind === 'ok' && isObject(plain.body)) {
        this.problem({
          where,
          reason: 'bad-status',
          detail: `406 auf expand=* nach 3 Wiederholungen; unvollständig abgerufen (ohne Ausweisdaten)`,
          addresseeId: id,
          incomplete: true,
        });
        return { addr: plain.body as DatevAddressee, incomplete: true };
      }
      r = plain;
    }
    if (r.kind === 'ok' && isObject(r.body))
      return { addr: r.body as DatevAddressee, incomplete: false };
    if (!this.stopped) {
      this.problem({
        where,
        reason: r.kind === 'ok' ? 'bad-list' : 'bad-status',
        detail: r.kind === 'ok' ? 'Antwort ist kein Objekt' : describe(r.status, r.text),
        addresseeId: id,
      });
    }
    return null;
  }

  /** Runs `fn` over `items`, at most `max` at a time; stops taking new items once stopped. */
  async pool<T>(
    items: readonly T[],
    step: ProgressStep,
    fn: (item: T) => Promise<void>,
  ): Promise<void> {
    let next = 0;
    let done = 0;
    this.progress(step, 0, items.length);
    const lane = async (): Promise<void> => {
      while (!this.stopped) {
        const i = next++;
        if (i >= items.length) return;
        await fn(items[i] as T);
        this.progress(step, ++done, items.length);
      }
    };
    await Promise.all(Array.from({ length: Math.min(this.max, items.length) }, lane));
  }
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v);

interface RunOptions extends FetchOptions {
  /** Single refresh: only this client number; the result is flagged `complete: false`. */
  onlyClient?: string;
}

async function run(opts: RunOptions): Promise<Result<DatevFetch>> {
  const rn = new Runner(opts);
  const abort = (reason: Reason, message: string): Result<never> => {
    rn.progress('aborted', 0, 0, message);
    return fail(reason);
  };
  const stopCheck = (): Result<never> | null => {
    if (rn.fatal !== null) return abort('bad-status', rn.fatal);
    if (opts.signal?.aborted) return abort('bad-status', 'Abruf abgebrochen');
    return null;
  };

  // 1. status
  rn.progress('status', 0, 1);
  const st = await rn.status();
  if (st.kind === 'error') {
    return abort(
      'bad-status',
      st.status === 401 ? describe(401, st.text) : describe(st.status, st.text),
    );
  }
  if (!isObject(st.body) || st.body.datev !== 'erreichbar') {
    return abort('bad-status', 'DATEV ist nicht erreichbar; es wurde nichts geändert');
  }
  rn.progress('status', 1, 1);

  // 2. catalogs
  const catalogs: Record<string, unknown[]> = {};
  const wanted = [
    ['relationship-types', true],
    ['legal-forms', false],
    ['country-codes', true],
  ] as const;
  await rn.pool(wanted, 'catalogs', async ([name, optional]) => {
    const r = await rn.data(`master-data/v1/${name}`);
    if (r.kind === 'ok' && Array.isArray(r.body)) {
      catalogs[name] = r.body;
    } else if (!optional && !rn.stopped) {
      rn.fatal ??=
        r.kind === 'ok'
          ? `Katalog ${name} ist keine Liste`
          : `Katalog ${name}: ${describe(r.status, r.text)}`;
    } else if (!rn.stopped) {
      rn.problem({
        where: `catalog:${name}`,
        reason: r.kind === 'ok' ? 'bad-list' : 'bad-status',
        detail: r.kind === 'ok' ? 'keine Liste' : describe(r.status, r.text),
      });
    }
  });
  let stop = stopCheck();
  if (stop) return stop;

  // 3. clients (no expand)
  const cl = await rn.data('master-data/v1/clients');
  stop = stopCheck();
  if (stop) return stop;
  if (cl.kind === 'error')
    return abort('bad-status', `Mandantenliste: ${describe(cl.status, cl.text)}`);
  if (!Array.isArray(cl.body)) return abort('bad-list', 'Mandantenliste ist keine Liste');
  let clients = cl.body.filter(isObject) as DatevClient[];
  if (opts.onlyClient !== undefined) {
    clients = clients.filter((c) => String(c.number ?? '').trim() === opts.onlyClient);
    if (clients.length === 0) return abort('bad-id', `Mandant ${opts.onlyClient} nicht in DATEV`);
  }
  rn.progress('clients', clients.length, clients.length);

  // 4. addressee of each client
  const addressees: Record<string, DatevAddressee> = {};
  const incompleteAddressees: string[] = [];
  const requested = new Set<string>();
  const fetchAddressee = async (id: string): Promise<void> => {
    const r = await rn.addressee(id);
    if (!r) return;
    addressees[id] = r.addr;
    if (r.incomplete) incompleteAddressees.push(id);
  };
  const clientAddressees: string[] = [];
  for (const c of clients) {
    const id = String(c.natural_person_id ?? c.legal_person_id ?? '').trim();
    if (id === '') continue; // reported by the mapping
    if (!SAFE_ID.test(id)) {
      rn.problem({
        where: `client:${String(c.number ?? '?')}`,
        reason: 'bad-id',
        detail: 'addressee id has unexpected characters; not requested',
      });
      continue;
    }
    if (!requested.has(id)) {
      requested.add(id);
      clientAddressees.push(id);
    }
  }
  await rn.pool(clientAddressees, 'addressees', fetchAddressee);
  stop = stopCheck();
  if (stop) return stop;

  // 5. relationships, both filters, for every client addressee
  const rels = new Map<string, DatevRelationship>();
  const personIds: string[] = [];
  const jobs = clientAddressees.flatMap((id) => [
    { id, field: 'has_addressee_id' as const },
    { id, field: 'is_addressee_id' as const },
  ]);
  await rn.pool(jobs, 'relationships', async ({ id, field }) => {
    const r = await rn.data(
      'master-data/v1/relationships',
      `filter=${encodeURIComponent(`${field} eq ${id}`)}`,
    );
    if (r.kind === 'ok' && Array.isArray(r.body)) {
      for (const x of r.body.filter(isObject) as DatevRelationship[]) {
        const key = x.id !== undefined ? String(x.id) : JSON.stringify(x);
        rels.set(key, x);
        const other = field === 'has_addressee_id' ? x.is_addressee_id : x.has_addressee_id;
        const otherType = field === 'has_addressee_id' ? x.is_addressee_type : x.has_addressee_type;
        const oid = String(other ?? '').trim();
        if (
          oid !== '' &&
          SAFE_ID.test(oid) &&
          (otherType === undefined || isNaturalType(otherType)) &&
          !requested.has(oid)
        ) {
          requested.add(oid);
          personIds.push(oid);
        }
      }
    } else if (!rn.stopped) {
      // Never "no relationships": the failed filter is reported with its cause.
      rn.problem({
        where: `relationships:${id}`,
        reason: r.kind === 'ok' ? 'bad-list' : 'bad-status',
        detail: `${field}: ${r.kind === 'ok' ? 'Antwort ist keine Liste' : describe(r.status, r.text)}`,
        addresseeId: id,
      });
    }
  });
  stop = stopCheck();
  if (stop) return stop;

  // 6. connected natural persons, each addressee once
  await rn.pool(personIds, 'persons', fetchAddressee);
  stop = stopCheck();
  if (stop) return stop;

  rn.progress('done', 1, 1);
  return ok({
    fetchedAt: (opts.now ?? ((): string => new Date().toISOString()))(),
    complete: opts.onlyClient === undefined,
    clients,
    addressees,
    relationships: [...rels.values()],
    legalForms: (catalogs['legal-forms'] ?? []).filter(isObject) as DatevLegalForm[],
    relationshipTypes: (catalogs['relationship-types'] ?? []).filter(
      isObject,
    ) as DatevRelationshipType[],
    countryCodes: catalogs['country-codes'] ?? [],
    incompleteAddressees,
    problems: rn.problems,
  });
}

/** Full fetch (sections 4.1-4.6). */
export function fetchAll(opts: FetchOptions): Promise<Result<DatevFetch>> {
  return run(opts);
}

/**
 * Refresh of one mandate ("Aus DATEV aktualisieren"): the same steps, restricted to the client with this
 * number. The client list is still fetched in full (no filter on `clients` is documented). The result has
 * `complete: false`, so other mandates are never flagged missing. Unknown number: fail('bad-id').
 */
export function fetchOne(clientNumber: string, opts: FetchOptions): Promise<Result<DatevFetch>> {
  return run({ ...opts, onlyClient: clientNumber.trim() });
}
