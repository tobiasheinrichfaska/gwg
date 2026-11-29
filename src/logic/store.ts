import {
  DEFAULT_RISK_GROUPS,
  MAX_AUDIT_LOG,
  MAX_AUDIT_LOG_DATA_KEYS,
  MAX_AUDIT_LOG_TEXT,
  MAX_BACKUP_CHARS,
  MAX_FIELD_LENGTH,
  MAX_RISK_GROUPS,
  MAX_STATE_MANDATES,
  MAX_STATE_PART_CHARS,
  MAX_STORE_KEY_LENGTH,
  REVIEW_INTERVAL_MONTHS,
} from './config.ts';
import {
  fail,
  ok,
  type DateKey,
  type Mandate,
  type Reason,
  type Result,
  type RiskGroup,
} from './model.ts';
import { checkMandate } from './rules.ts';
import {
  effectiveLegalForms,
  emptyLegalFormBook,
  parseLegalFormBook,
  serializeLegalFormBook,
  type LegalFormBook,
} from './legalforms.ts';
import {
  parseDecisions,
  serializeDecisions,
  type AcknowledgeLog,
  type Acknowledgement,
  type DecisionFile,
  type KindRule,
  type RelevanceDecision,
} from './relations.ts';
import { isDateKey } from './time.ts';

/*
 * Storage layer without any I/O of its own: the logic only knows the interface `DocumentStore`. An adapter (src/io)
 * puts it on `local-vault` blobs. The state is cut into five parts; a save writes all parts of a NEW generation under
 * their own keys first and only then the small pointer `state/current`, so a crash or an error at any write leaves the
 * old state readable. Every read goes through the strict parsers; there is no silent partial load.
 *
 * What the checksums are: SHA-256 over the part text. They detect damage (a block cut off, a wrong file), NOT
 * manipulation: whoever can write the store can write matching checksums. Protection against that is the vault's
 * encryption and the device, not this layer.
 */

/* ---------------------------------------------------------------- store interface */

/** Keys are `local-vault` blob names: lower case, digits and `. _ : / -`, first character a letter or digit, at most 200. */
export const isStoreKey = (key: unknown): key is string =>
  typeof key === 'string' &&
  key.length <= MAX_STORE_KEY_LENGTH &&
  /^[a-z0-9][a-z0-9._:/-]*$/.test(key);

/** A prefix for `keys`: the same characters, may be empty. */
export const isStorePrefix = (prefix: unknown): prefix is string =>
  typeof prefix === 'string' &&
  prefix.length <= MAX_STORE_KEY_LENGTH &&
  /^[a-z0-9._:/-]*$/.test(prefix);

/** Asynchronous key to text store. Methods reject with a `StoreError` (never with anything else) when they fail. */
export interface DocumentStore {
  /** The text, null when the key does not exist. */
  get(key: string): Promise<string | null>;
  put(key: string, text: string): Promise<void>;
  /** Deleting a missing key is fine. */
  delete(key: string): Promise<void>;
  /** Sorted keys, optionally only those starting with `prefix`. */
  keys(prefix?: string): Promise<string[]>;
}

/** Failure of a store; `reason` is 'storage-full' (quota) or 'storage-failed' (everything else, also a bad key or a closed vault). */
export class StoreError extends Error {
  readonly reason: 'storage-failed' | 'storage-full';
  constructor(reason: 'storage-failed' | 'storage-full', message: string, cause?: unknown) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = 'StoreError';
    this.reason = reason;
  }
}

const reasonOf = (e: unknown): Reason => (e instanceof StoreError ? e.reason : 'storage-failed');

/** In-memory store for tests (and as a reference for adapters): same key rules as the real one. */
export class MemoryStore implements DocumentStore {
  readonly data = new Map<string, string>();
  get(key: string): Promise<string | null> {
    if (!isStoreKey(key)) return Promise.reject(new StoreError('storage-failed', 'bad key'));
    return Promise.resolve(this.data.get(key) ?? null);
  }
  put(key: string, text: string): Promise<void> {
    if (!isStoreKey(key) || typeof text !== 'string')
      return Promise.reject(new StoreError('storage-failed', 'bad key or text'));
    this.data.set(key, text);
    return Promise.resolve();
  }
  delete(key: string): Promise<void> {
    if (!isStoreKey(key)) return Promise.reject(new StoreError('storage-failed', 'bad key'));
    this.data.delete(key);
    return Promise.resolve();
  }
  keys(prefix = ''): Promise<string[]> {
    if (!isStorePrefix(prefix))
      return Promise.reject(new StoreError('storage-failed', 'bad prefix'));
    return Promise.resolve([...this.data.keys()].filter((k) => k.startsWith(prefix)).sort());
  }
}

/* ---------------------------------------------------------------- state */

export type AuditLogData = Record<string, string | number | boolean | null>;

export interface AuditLogEntry {
  at: DateKey;
  /** Short code such as 'decision' or 'import': lower case, digits, hyphens. */
  kind: string;
  text: string;
  data?: AuditLogData;
}

export type DecisionState = Omit<DecisionFile, 'rejected'>;

export interface AppState {
  mandates: Mandate[];
  decisions: DecisionState;
  legalFormBook: LegalFormBook;
  riskGroups: RiskGroup[];
  logs: AuditLogEntry[];
  /** Day of the last save (the caller says; "today" is always a parameter). */
  savedOn: DateKey;
  /** The generation this state was loaded from (0 = never saved). `saveState` writes the next one. */
  generation: number;
}

export const emptyAppState = (savedOn: DateKey): AppState => ({
  mandates: [],
  decisions: { decisions: [], rules: [], acknowledged: [], acknowledgeLogs: [] },
  legalFormBook: emptyLegalFormBook(),
  riskGroups: DEFAULT_RISK_GROUPS.map((g) => ({ ...g })),
  logs: [],
  savedOn,
  generation: 0,
});

export const PART_NAMES = ['mandates', 'decisions', 'legal-forms', 'risk-groups', 'logs'] as const;
export type PartName = (typeof PART_NAMES)[number];
export type StateParts = Record<PartName, string>;

/* ---------------------------------------------------------------- helpers */

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const onlyKeys = (o: Record<string, unknown>, allowed: readonly string[]) =>
  Object.keys(o).every((k) => allowed.includes(k));
const exactKeys = (o: Record<string, unknown>, keys: readonly string[]) =>
  onlyKeys(o, keys) && keys.every((k) => Object.hasOwn(o, k));
// eslint-disable-next-line no-control-regex
const hasControl = (s: string) => /[\u0000-\u001f\u007f]/.test(s);

function parseJson(text: unknown, max: number): Result<unknown> {
  if (typeof text !== 'string') return fail('bad-response');
  if (text.length > max) return fail('too-large');
  try {
    return ok(JSON.parse(text) as unknown);
  } catch {
    return fail('bad-response');
  }
}

/** SHA-256 of a text as 64 lower-case hex characters (Web Crypto; a missing `crypto.subtle` is a 'storage-failed'). */
export async function sha256Hex(text: string): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new StoreError('storage-failed', 'no Web Crypto available');
  const digest = await subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/* ---------------------------------------------------------------- audit log */

const LOG_KIND = /^[a-z0-9][a-z0-9-]{0,39}$/;
const LOG_DATA_KEY = /^[A-Za-z][A-Za-z0-9_]{0,39}$/;

function checkLogEntry(e: unknown): Result<AuditLogEntry> {
  if (!isRecord(e) || !onlyKeys(e, ['at', 'kind', 'text', 'data'])) return fail('bad-response');
  const { at, kind, text, data } = e;
  if (typeof at !== 'string' || !isDateKey(at)) return fail('bad-date');
  if (typeof kind !== 'string' || !LOG_KIND.test(kind)) return fail('bad-response');
  if (typeof text !== 'string' || text.trim() === '' || hasControl(text))
    return fail('bad-response');
  if (text.length > MAX_AUDIT_LOG_TEXT) return fail('too-large');
  if (data === undefined) return ok({ at, kind, text });
  if (!isRecord(data)) return fail('bad-response');
  const keys = Object.keys(data);
  if (keys.length > MAX_AUDIT_LOG_DATA_KEYS) return fail('too-large');
  const out: AuditLogData = {};
  for (const k of keys) {
    const v = data[k];
    if (!LOG_DATA_KEY.test(k)) return fail('bad-response');
    if (typeof v === 'string') {
      if (hasControl(v)) return fail('bad-response');
      if (v.length > MAX_AUDIT_LOG_TEXT) return fail('too-large');
    } else if (typeof v === 'number') {
      if (!Number.isFinite(v)) return fail('bad-response');
    } else if (typeof v !== 'boolean' && v !== null) return fail('bad-response');
    out[k] = v as string | number | boolean | null;
  }
  return ok({ at, kind, text, data: out });
}

/** A new list with the entry appended; a full log (`MAX_AUDIT_LOG`) refuses with 'too-large', old entries are never dropped. */
export function appendAuditLog(
  logs: readonly AuditLogEntry[],
  entry: AuditLogEntry,
): Result<AuditLogEntry[]> {
  const r = checkLogEntry(entry);
  if (!r.ok) return r;
  if (logs.length >= MAX_AUDIT_LOG) return fail('too-large');
  return ok([...logs, r.value]);
}

/* ---------------------------------------------------------------- parts: serialize and parse */

const MANDATE_KEYS = [
  'id',
  'name',
  'legalForm',
  'active',
  'idStatus',
  'riskGroupId',
  'riskReason',
  'isPep',
  'firstRequestOn',
  'lastCheckOn',
  'endedOn',
] as const;

const GROUP_KEYS = ['id', 'name', 'riskClass'] as const;

type ParsedParts = Omit<AppState, 'savedOn' | 'generation'>;

function parseRiskGroups(text: string): Result<RiskGroup[]> {
  const j = parseJson(text, MAX_STATE_PART_CHARS);
  if (!j.ok) return j;
  const d = j.value;
  if (
    !isRecord(d) ||
    !exactKeys(d, ['version', 'groups']) ||
    d.version !== 1 ||
    !Array.isArray(d.groups)
  )
    return fail('bad-response');
  if (d.groups.length > MAX_RISK_GROUPS) return fail('too-large');
  const seen = new Set<string>();
  const out: RiskGroup[] = [];
  for (const g of d.groups as unknown[]) {
    if (!isRecord(g) || !exactKeys(g, GROUP_KEYS)) return fail('bad-response');
    const { id, name, riskClass } = g;
    if (typeof id !== 'string' || id.trim() === '' || id.length > 40 || hasControl(id))
      return fail('bad-id');
    if (typeof name !== 'string' || name.trim() === '' || hasControl(name)) return fail('bad-id');
    if (name.length > MAX_FIELD_LENGTH) return fail('too-large');
    if (typeof riskClass !== 'string' || !Object.hasOwn(REVIEW_INTERVAL_MONTHS, riskClass))
      return fail('bad-response');
    if (seen.has(id)) return fail('duplicate-id');
    seen.add(id);
    out.push({ id, name, riskClass: riskClass as RiskGroup['riskClass'] });
  }
  return ok(out);
}

function parseMandates(
  text: string,
  groups: readonly RiskGroup[],
  book: LegalFormBook,
): Result<Mandate[]> {
  const j = parseJson(text, MAX_STATE_PART_CHARS);
  if (!j.ok) return j;
  const d = j.value;
  if (
    !isRecord(d) ||
    !exactKeys(d, ['version', 'mandates']) ||
    d.version !== 1 ||
    !Array.isArray(d.mandates)
  )
    return fail('bad-response');
  if (d.mandates.length > MAX_STATE_MANDATES) return fail('too-large');
  const forms = effectiveLegalForms(book);
  const seen = new Set<string>();
  const out: Mandate[] = [];
  for (const raw of d.mandates as unknown[]) {
    if (!isRecord(raw) || !exactKeys(raw, MANDATE_KEYS)) return fail('bad-response');
    const m = {
      id: raw.id,
      name: raw.name,
      legalForm: raw.legalForm,
      active: raw.active,
      idStatus: raw.idStatus,
      riskGroupId: raw.riskGroupId,
      riskReason: raw.riskReason,
      isPep: raw.isPep,
      firstRequestOn: raw.firstRequestOn,
      lastCheckOn: raw.lastCheckOn,
      endedOn: raw.endedOn,
    } as Mandate;
    const c = checkMandate(m, groups, forms);
    if (!c.ok) return c;
    if (m.id.length > MAX_FIELD_LENGTH || m.name.length > MAX_FIELD_LENGTH)
      return fail('too-large');
    if (seen.has(m.id)) return fail('duplicate-id');
    seen.add(m.id);
    out.push(m);
  }
  return ok(out);
}

function parseLogs(text: string): Result<AuditLogEntry[]> {
  const j = parseJson(text, MAX_STATE_PART_CHARS);
  if (!j.ok) return j;
  const d = j.value;
  if (
    !isRecord(d) ||
    !exactKeys(d, ['version', 'entries']) ||
    d.version !== 1 ||
    !Array.isArray(d.entries)
  )
    return fail('bad-response');
  if (d.entries.length > MAX_AUDIT_LOG) return fail('too-large');
  const out: AuditLogEntry[] = [];
  for (const e of d.entries as unknown[]) {
    const r = checkLogEntry(e);
    if (!r.ok) return r;
    out.push(r.value);
  }
  return ok(out);
}

/** Reads the five parts strictly; the mandates are checked against the groups and legal forms OF THE SAME state. */
export function parseParts(parts: Readonly<Record<string, unknown>>): Result<ParsedParts> {
  if (!isRecord(parts) || !exactKeys(parts, PART_NAMES)) return fail('bad-response');
  for (const n of PART_NAMES) {
    const t = parts[n];
    if (typeof t !== 'string') return fail('bad-response');
    if (t.length > MAX_STATE_PART_CHARS) return fail('too-large');
  }
  const groups = parseRiskGroups(parts['risk-groups'] as string);
  if (!groups.ok) return groups;
  const bookFile = parseLegalFormBook(parts['legal-forms'] as string);
  if (!bookFile.ok) return bookFile;
  // a rejected entry would make mandates fail or vanish: an unusable part, never a partial load
  if (bookFile.value.rejected.length > 0) return fail('bad-form');
  const mandates = parseMandates(parts.mandates as string, groups.value, bookFile.value.book);
  if (!mandates.ok) return mandates;
  const dec = parseDecisions(parts.decisions as string);
  if (!dec.ok) return dec;
  if (dec.value.rejected.length > 0) return fail('bad-decision');
  const logs = parseLogs(parts.logs as string);
  if (!logs.ok) return logs;
  const { decisions, rules, acknowledged, acknowledgeLogs } = dec.value;
  return ok({
    mandates: mandates.value,
    decisions: { decisions, rules, acknowledged, acknowledgeLogs },
    legalFormBook: bookFile.value.book,
    riskGroups: groups.value,
    logs: logs.value,
  });
}

/**
 * The five part texts of a state. The texts are read back through `parseParts` before they are returned: a state that
 * could not be loaded again is refused here (with the code of the first problem) and never written.
 */
export function serializeParts(state: AppState): Result<StateParts> {
  let parts: StateParts;
  try {
    parts = {
      mandates: JSON.stringify({
        version: 1,
        mandates: state.mandates.map((m) => ({
          id: m.id,
          name: m.name,
          legalForm: m.legalForm,
          active: m.active,
          idStatus: m.idStatus,
          riskGroupId: m.riskGroupId,
          riskReason: m.riskReason,
          isPep: m.isPep,
          firstRequestOn: m.firstRequestOn,
          lastCheckOn: m.lastCheckOn,
          endedOn: m.endedOn,
        })),
      }),
      decisions: serializeDecisions(
        state.decisions.decisions,
        state.decisions.rules,
        state.decisions.acknowledged,
        state.decisions.acknowledgeLogs,
      ),
      'legal-forms': serializeLegalFormBook(state.legalFormBook),
      'risk-groups': JSON.stringify({
        version: 1,
        groups: state.riskGroups.map((g) => ({ id: g.id, name: g.name, riskClass: g.riskClass })),
      }),
      logs: JSON.stringify({
        version: 1,
        entries: state.logs.map((e) => ({
          at: e.at,
          kind: e.kind,
          text: e.text,
          ...(e.data !== undefined && { data: e.data }),
        })),
      }),
    };
  } catch {
    // a null entry or a missing list: the caller handed over something that is not a state
    return fail('bad-response');
  }
  for (const n of PART_NAMES) {
    if (typeof parts[n] !== 'string') return fail('bad-response');
    if (parts[n].length > MAX_STATE_PART_CHARS) return fail('too-large');
  }
  const back = parseParts(parts);
  if (!back.ok) return back;
  return ok(parts);
}

/* ---------------------------------------------------------------- pointer (manifest) */

const POINTER_KEY = 'state/current';
const partKey = (generation: number, name: PartName) => `state/g${generation}/${name}`;
const GEN_KEY = /^state\/g(\d+)\//;
const HEX64 = /^[0-9a-f]{64}$/;

interface PartInfo {
  name: PartName;
  chars: number;
  sha256: string;
}
interface Manifest {
  generation: number;
  savedOn: DateKey;
  parts: PartInfo[];
}
interface Pointer {
  current: Manifest;
  previous: Manifest | null;
}

function parseManifest(m: unknown): Manifest | null {
  if (!isRecord(m) || !exactKeys(m, ['generation', 'savedOn', 'parts'])) return null;
  const { generation, savedOn, parts } = m;
  if (typeof generation !== 'number' || !Number.isSafeInteger(generation) || generation < 1)
    return null;
  if (typeof savedOn !== 'string' || !isDateKey(savedOn)) return null;
  if (!Array.isArray(parts) || parts.length !== PART_NAMES.length) return null;
  const out: PartInfo[] = [];
  for (let i = 0; i < PART_NAMES.length; i++) {
    const p: unknown = parts[i];
    if (!isRecord(p) || !exactKeys(p, ['name', 'chars', 'sha256'])) return null;
    if (p.name !== PART_NAMES[i]) return null;
    if (typeof p.chars !== 'number' || !Number.isSafeInteger(p.chars) || p.chars < 0) return null;
    if (p.chars > MAX_STATE_PART_CHARS) return null;
    if (typeof p.sha256 !== 'string' || !HEX64.test(p.sha256)) return null;
    out.push({ name: PART_NAMES[i] as PartName, chars: p.chars, sha256: p.sha256 });
  }
  return { generation, savedOn, parts: out };
}

function parsePointer(text: string): Result<Pointer> {
  const j = parseJson(text, 1_000_000);
  if (!j.ok) return j;
  const d = j.value;
  if (!isRecord(d) || !exactKeys(d, ['format', 'version', 'current', 'previous']))
    return fail('bad-response');
  if (d.format !== 'gwg-state' || d.version !== 1) return fail('bad-response');
  const current = parseManifest(d.current);
  if (!current) return fail('bad-response');
  let previous: Manifest | null = null;
  if (d.previous !== null) {
    previous = parseManifest(d.previous);
    if (!previous || previous.generation >= current.generation) return fail('bad-response');
  }
  return ok({ current, previous });
}

async function safeGet(store: DocumentStore, key: string): Promise<Result<string | null>> {
  try {
    return ok(await store.get(key));
  } catch (e) {
    return fail(reasonOf(e));
  }
}

async function safeKeys(store: DocumentStore, prefix: string): Promise<Result<string[]>> {
  try {
    return ok(await store.keys(prefix));
  } catch (e) {
    return fail(reasonOf(e));
  }
}

const generationsOf = (keys: readonly string[]): number[] =>
  keys.flatMap((k) => {
    const m = GEN_KEY.exec(k);
    return m ? [Number(m[1])] : [];
  });

/* ---------------------------------------------------------------- load */

export interface LoadedState {
  state: AppState;
  /** Set when the current generation was unusable and the one before it was loaded instead: shown to the user, never silent. */
  recoveredFrom: { generation: number; reason: Reason } | null;
}

async function loadGeneration(store: DocumentStore, manifest: Manifest): Promise<Result<AppState>> {
  const texts: Record<string, string> = {};
  for (const info of manifest.parts) {
    const r = await safeGet(store, partKey(manifest.generation, info.name));
    if (!r.ok) return r;
    if (r.value === null) return fail('bad-response');
    if (r.value.length !== info.chars) return fail('bad-checksum');
    let sum: string;
    try {
      sum = await sha256Hex(r.value);
    } catch (e) {
      return fail(reasonOf(e));
    }
    if (sum !== info.sha256) return fail('bad-checksum');
    texts[info.name] = r.value;
  }
  const parsed = parseParts(texts);
  if (!parsed.ok) return parsed;
  return ok({ ...parsed.value, savedOn: manifest.savedOn, generation: manifest.generation });
}

/**
 * Reads the stored state. `ok(null)` = nothing stored yet (start with `emptyAppState`). Every part is checked against
 * the pointer's checksum and the strict parsers; a damaged current generation falls back to the previous one and says
 * so in `recoveredFrom`. If neither is usable the code of the current one comes back: no partial state, ever.
 * A missing pointer is only "nothing stored" when at most generation 1 left parts behind (a first save that never
 * finished); newer parts without a pointer are 'bad-response' (the pointer was lost, the data may still be there).
 * The returned state carries the stored pointer's generation: pass it as `expectedGeneration` when saving.
 */
export async function loadState(store: DocumentStore): Promise<Result<LoadedState | null>> {
  const p = await safeGet(store, POINTER_KEY);
  if (!p.ok) return p;
  if (p.value === null) {
    const keys = await safeKeys(store, 'state/');
    if (!keys.ok) return keys;
    return Math.max(0, ...generationsOf(keys.value)) <= 1 ? ok(null) : fail('bad-response');
  }
  const pointer = parsePointer(p.value);
  if (!pointer.ok) return pointer;
  const cur = await loadGeneration(store, pointer.value.current);
  if (cur.ok) return ok({ state: cur.value, recoveredFrom: null });
  const prev = pointer.value.previous;
  if (prev) {
    const r = await loadGeneration(store, prev);
    if (r.ok) {
      return ok({
        state: { ...r.value, generation: pointer.value.current.generation },
        recoveredFrom: { generation: pointer.value.current.generation, reason: cur.reason },
      });
    }
  }
  return cur;
}

/* ---------------------------------------------------------------- save */

export interface SaveOptions {
  /** The generation the caller based its state on (0 = nothing stored). Another value = 'stale-state', nothing written. */
  expectedGeneration?: number;
  /** Pass `true` when the state came from a `loadState` with `recoveredFrom`: the broken generation is then not kept as the fallback. */
  recovered?: boolean;
  /** Replace a pointer that cannot be read (the old data is then gone for good). Never set by default. */
  replaceBroken?: boolean;
}

export interface SaveInfo {
  /** The generation written; the new state's `generation`. */
  generation: number;
  /** Keys of old generations that could not be deleted (the save itself succeeded); the next save tries again. */
  leftovers: number;
}

/**
 * Writes the state as the next generation: all parts first under `state/g<n>/<part>`, then the pointer, then the old
 * generations beyond the previous one are deleted. An error at any write leaves the old state readable (the failed
 * generation's parts are overwritten or removed by the next save). `expectedGeneration` catches a second tab that saved
 * meanwhile; the check and the write are two steps (the store has no atomic compare), so it narrows the window but
 * cannot close it: one tab per app. Codes: 'stale-state', 'storage-full', 'storage-failed', 'bad-response' (pointer
 * unreadable, no `replaceBroken`), and every code of `serializeParts` for a state that could not be loaded again.
 */
export async function saveState(
  store: DocumentStore,
  state: AppState,
  options: SaveOptions = {},
): Promise<Result<SaveInfo>> {
  if (!isRecord(state) || typeof state.savedOn !== 'string' || !isDateKey(state.savedOn))
    return fail('bad-date');
  const parts = serializeParts(state);
  if (!parts.ok) return parts;

  const p = await safeGet(store, POINTER_KEY);
  if (!p.ok) return p;
  let pointer: Pointer | null = null;
  let storedGeneration = 0;
  let base: number;
  const all = await safeKeys(store, 'state/');
  if (!all.ok) return all;
  const found = generationsOf(all.value);
  if (p.value !== null) {
    const parsed = parsePointer(p.value);
    if (parsed.ok) {
      pointer = parsed.value;
      storedGeneration = pointer.current.generation;
      base = storedGeneration;
    } else if (options.replaceBroken === true) {
      base = Math.max(0, ...found);
    } else return parsed;
  } else {
    // no pointer: only the leftovers of a first save that never finished are tolerated (see loadState)
    const top = Math.max(0, ...found);
    if (top > 1 && options.replaceBroken !== true) return fail('bad-response');
    base = top;
  }
  if (options.expectedGeneration !== undefined && options.expectedGeneration !== storedGeneration)
    return fail('stale-state');

  const generation = base + 1;
  const infos: PartInfo[] = [];
  try {
    for (const name of PART_NAMES) {
      const text = parts.value[name];
      infos.push({ name, chars: text.length, sha256: await sha256Hex(text) });
    }
    for (const name of PART_NAMES) await store.put(partKey(generation, name), parts.value[name]);
    const previous = pointer
      ? options.recovered === true
        ? pointer.previous
        : pointer.current
      : null;
    const next: Pointer = {
      current: { generation, savedOn: state.savedOn, parts: infos },
      previous,
    };
    await store.put(POINTER_KEY, JSON.stringify({ format: 'gwg-state', version: 1, ...next }));
    // from here the new generation is the state: failures below only leave garbage behind
    let leftovers = 0;
    const keep = new Set([generation, ...(previous ? [previous.generation] : [])]);
    let stale: string[] = [];
    try {
      stale = (await store.keys('state/g')).filter((k) => {
        const m = GEN_KEY.exec(k);
        return m !== null && !keep.has(Number(m[1]));
      });
    } catch {
      leftovers = 1;
    }
    for (const k of stale) {
      try {
        await store.delete(k);
      } catch {
        leftovers++;
      }
    }
    return ok({ generation, leftovers });
  } catch (e) {
    return fail(reasonOf(e));
  }
}

/* ---------------------------------------------------------------- backup file */

export const BACKUP_FORMAT = 'gwg-backup';
export const BACKUP_NOTICE =
  'UNVERSCHLUESSELTE Sicherung mit Mandantendaten. Das Tool verschluesselt diese Datei nicht; Ablage, Zugriff und Loeschung sind Aufgabe des nachgelagerten Prozesses.';

async function backupChecksum(createdOn: DateKey, parts: StateParts): Promise<string> {
  const lines = [BACKUP_FORMAT, '1', createdOn];
  for (const n of PART_NAMES) lines.push(`${n}:${parts[n].length}:${await sha256Hex(parts[n])}`);
  return sha256Hex(lines.join('\n'));
}

/** `gwg-backup-<date>.gwg.json`; `*.gwg.json` is blocked in .gitignore so a backup never lands in the repository. */
export function backupFileName(createdOn: DateKey): Result<string> {
  return isDateKey(createdOn) ? ok(`gwg-backup-${createdOn}.gwg.json`) : fail('bad-date');
}

/**
 * One JSON document {format, version, createdOn, notice, parts, checksum}: the five part texts as strings plus a SHA-256
 * over their lengths and hashes. UNENCRYPTED by decision; the checksum detects damage, not manipulation. The state is
 * validated first (as for a save): a state that could not be read back is refused. Never throws.
 */
export async function exportBackup(state: AppState): Promise<Result<string>> {
  if (!isRecord(state) || typeof state.savedOn !== 'string' || !isDateKey(state.savedOn))
    return fail('bad-date');
  const parts = serializeParts(state);
  if (!parts.ok) return parts;
  let checksum: string;
  try {
    checksum = await backupChecksum(state.savedOn, parts.value);
  } catch (e) {
    return fail(reasonOf(e));
  }
  const text = JSON.stringify(
    {
      format: BACKUP_FORMAT,
      version: 1,
      createdOn: state.savedOn,
      notice: BACKUP_NOTICE,
      parts: parts.value,
      checksum,
    },
    null,
    1,
  );
  return ok(text);
}

/**
 * Strict reader of a backup: size ('too-large'), JSON, exactly the known keys at both levels (so `__proto__` and any
 * other extra key is 'bad-response'), version 1, date, checksum ('bad-checksum'), then every part through the strict
 * parsers. Replaces NOTHING: the result is a state with generation 0 and `savedOn` = the backup's date; compare it with
 * `diffStates` and apply it with `saveState`.
 */
export async function importBackup(text: string): Promise<Result<AppState>> {
  const j = parseJson(text, MAX_BACKUP_CHARS);
  if (!j.ok) return j;
  const d = j.value;
  if (
    !isRecord(d) ||
    !exactKeys(d, ['format', 'version', 'createdOn', 'notice', 'parts', 'checksum'])
  )
    return fail('bad-response');
  if (d.format !== BACKUP_FORMAT || d.version !== 1) return fail('bad-response');
  if (typeof d.createdOn !== 'string' || !isDateKey(d.createdOn)) return fail('bad-date');
  if (typeof d.notice !== 'string' || d.notice.length > 2000) return fail('bad-response');
  if (typeof d.checksum !== 'string' || !HEX64.test(d.checksum)) return fail('bad-checksum');
  if (!isRecord(d.parts) || !exactKeys(d.parts, PART_NAMES)) return fail('bad-response');
  for (const n of PART_NAMES) {
    const t = d.parts[n];
    if (typeof t !== 'string') return fail('bad-response');
    if (t.length > MAX_STATE_PART_CHARS) return fail('too-large');
  }
  const parts = d.parts as StateParts;
  let sum: string;
  try {
    sum = await backupChecksum(d.createdOn, parts);
  } catch (e) {
    return fail(reasonOf(e));
  }
  if (sum !== d.checksum) return fail('bad-checksum');
  const parsed = parseParts(parts);
  if (!parsed.ok) return parsed;
  return ok({ ...parsed.value, savedOn: d.createdOn, generation: 0 });
}

/* ---------------------------------------------------------------- comparison */

export interface ListDiff {
  added: number;
  removed: number;
  changed: number;
  same: number;
}

export interface StateDiff {
  mandates: ListDiff;
  decisions: ListDiff;
  rules: ListDiff;
  acknowledged: ListDiff;
  acknowledgeLogs: ListDiff;
  /** Own legal forms. */
  forms: ListDiff;
  /** Added spellings. */
  aliasAdditions: ListDiff;
  riskGroups: ListDiff;
  logs: ListDiff;
  /** Nothing differs in any list (`savedOn` and `generation` do not count). */
  identical: boolean;
}

const stable = (v: unknown): string =>
  JSON.stringify(v, (_k, val: unknown) =>
    isRecord(val)
      ? Object.fromEntries(
          Object.keys(val)
            .sort()
            .map((k) => [k, val[k]]),
        )
      : val,
  );

function diffList<T>(a: readonly T[], b: readonly T[], keyOf: (t: T) => string): ListDiff {
  const left = new Map(a.map((t) => [keyOf(t), stable(t)]));
  const right = new Map(b.map((t) => [keyOf(t), stable(t)]));
  const out: ListDiff = { added: 0, removed: 0, changed: 0, same: 0 };
  for (const [k, v] of right) {
    const o = left.get(k);
    if (o === undefined) out.added++;
    else if (o === v) out.same++;
    else out.changed++;
  }
  for (const k of left.keys()) if (!right.has(k)) out.removed++;
  return out;
}

/**
 * What applying `imported` over `current` would change, as numbers per list (added = only in `imported`, removed = only
 * in `current`, changed = same key, other content). Lists without a natural key (collective logs, audit log) count
 * whole entries: a changed entry is one removed and one added. Pure; applying is the caller's `saveState`.
 */
export function diffStates(current: AppState, imported: AppState): StateDiff {
  const dk = (x: { from: string; to: string; kind: string }) =>
    JSON.stringify([x.from, x.to, x.kind]);
  const whole = (x: unknown) => stable(x);
  const d = {
    mandates: diffList(current.mandates, imported.mandates, (m) => m.id),
    decisions: diffList<RelevanceDecision>(
      current.decisions.decisions,
      imported.decisions.decisions,
      dk,
    ),
    rules: diffList<KindRule>(current.decisions.rules, imported.decisions.rules, (r) => r.kind),
    acknowledged: diffList<Acknowledgement>(
      current.decisions.acknowledged,
      imported.decisions.acknowledged,
      dk,
    ),
    acknowledgeLogs: diffList<AcknowledgeLog>(
      current.decisions.acknowledgeLogs,
      imported.decisions.acknowledgeLogs,
      whole,
    ),
    forms: diffList(current.legalFormBook.forms, imported.legalFormBook.forms, (f) => f.key),
    aliasAdditions: diffList(
      current.legalFormBook.aliasAdditions,
      imported.legalFormBook.aliasAdditions,
      (a) => JSON.stringify([a.formKey, a.alias]),
    ),
    riskGroups: diffList(current.riskGroups, imported.riskGroups, (g) => g.id),
    logs: diffList(current.logs, imported.logs, whole),
  };
  const identical = Object.values(d).every((l) => l.added + l.removed + l.changed === 0);
  return { ...d, identical };
}
