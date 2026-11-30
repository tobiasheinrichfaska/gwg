import {
  DEFAULT_RISK_GROUPS,
  MAX_AUDIT_ARCHIVE_CHARS,
  MAX_AUDIT_LOG,
  MAX_AUDIT_LOG_CHARS,
  MAX_AUDIT_LOG_DATA_KEYS,
  MAX_AUDIT_LOG_DATA_TEXT,
  MAX_AUDIT_LOG_JSON,
  MAX_AUDIT_LOG_TEXT,
  MAX_BACKUP_CHARS,
  MAX_FIELD_LENGTH,
  MAX_ISSUES,
  MAX_ISSUE_TEXT,
  MERGE_ISSUE_KINDS,
  type MergeIssueKind,
  MAX_RISK_GROUPS,
  MAX_STATE_MANDATES,
  MAX_STATE_PART_CHARS,
  MAX_STORE_KEY_LENGTH,
  REVIEW_INTERVAL_MONTHS,
  STORE_LOCK_NAME,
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
  type FormChange,
  type LegalFormBook,
  type QuestionLog,
  type RemoveResult,
} from './legalforms.ts';
import {
  parseDecisions,
  serializeDecisions,
  type AcknowledgeLog,
  type Acknowledgement,
  type DecisionFile,
  type KindRule,
  type RelevanceDecision,
  type WithdrawLog,
} from './relations.ts';
import {
  parseClarification,
  serializeClarification,
  type ClarificationSnapshot,
} from './snapshot.ts';
import {
  emptySanctions,
  parseSanctions,
  serializeSanctions,
  type SanctionsState,
} from './sanctionState.ts';
import { isDateKey } from './time.ts';

/*
 * Storage layer without any I/O of its own: the logic only knows the interface `DocumentStore`. An adapter (src/io)
 * puts it on `local-vault` blobs. The state is cut into seven parts; a save writes all parts of a NEW generation under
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
  /**
   * OPTIONAL exclusive lock: runs `fn` while no other caller (in this tab or, with Web Locks, in another tab of the same
   * origin) runs a function under the same `name`. `saveState` and `startStore` use it when the store has it. A store
   * without it (or an adapter in a browser without Web Locks) gives NO protection between tabs: one tab per app.
   * Rejections of `fn` pass through; a failure of the lock itself is a `StoreError`.
   */
  withExclusive?<T>(name: string, fn: () => Promise<T>): Promise<T>;
}

/**
 * Exclusive lock inside one process: calls with the same name run one after the other, in the order of the calls; a
 * failing call does not block the next. `MemoryStore` uses it, and an adapter without Web Locks may (it covers one tab
 * only).
 */
export function createSerialLock(): <T>(name: string, fn: () => Promise<T>) => Promise<T> {
  const tails = new Map<string, Promise<void>>();
  return <T>(name: string, fn: () => Promise<T>): Promise<T> => {
    const run = (tails.get(name) ?? Promise.resolve()).then(fn);
    tails.set(
      name,
      run.then(
        () => undefined,
        () => undefined,
      ),
    );
    return run;
  };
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

const isStorageReason = (r: Reason): boolean => r === 'storage-failed' || r === 'storage-full';

const reasonOf = (e: unknown): Reason => (e instanceof StoreError ? e.reason : 'storage-failed');

/** In-memory store for tests (and as a reference for adapters): same key rules as the real one. */
export class MemoryStore implements DocumentStore {
  readonly data = new Map<string, string>();
  private readonly lock = createSerialLock();
  withExclusive<T>(name: string, fn: () => Promise<T>): Promise<T> {
    return this.lock(name, fn);
  }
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

/**
 * An open finding of a merge (`applyMerge`) that stays until a later merge clears it: a mandate number that was invalid after
 * the merge, vanished from a complete import, stored or imported twice, or seen only in a rejected row. One entry per
 * (`id`, `kind`).
 */
export interface MergeIssue {
  /** Mandate number. */
  id: string;
  kind: MergeIssueKind;
  /** Day of the merge that found it first. */
  since: DateKey;
  /** Day of the last merge that found it again. */
  lastSeen: DateKey;
  text: string;
}

export interface AppState {
  mandates: Mandate[];
  decisions: DecisionState;
  legalFormBook: LegalFormBook;
  riskGroups: RiskGroup[];
  logs: AuditLogEntry[];
  /** Open merge findings (part 'issues'; a stored state of an older version has none: loads as an empty list). */
  issues: MergeIssue[];
  /** The stored relations of the last import with persons data (part 'clarification', round 30); null = none yet (also every older stored state). */
  clarification: ClarificationSnapshot | null;
  /** Round 34: the loaded sanctions list (meta only), the decisions on hits and the last run (part 'sanctions'; an older stored state loads with an empty one). */
  sanctions: SanctionsState;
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
  issues: [],
  clarification: null,
  sanctions: emptySanctions(),
  savedOn,
  generation: 0,
});

export const PART_NAMES = [
  'mandates',
  'decisions',
  'legal-forms',
  'risk-groups',
  'logs',
  'issues',
  'clarification',
  'sanctions',
] as const;
export type PartName = (typeof PART_NAMES)[number];
export type StateParts = Record<PartName, string>;
/**
 * Parts of the first storage layout (before 'issues' existed): a stored generation or a backup with exactly these five still
 * loads, with `issues` = [] and `clarification` = null; with six (before 'clarification', round 30) it loads with `clarification` = null.
 * Everything written now has all of `PART_NAMES`; an older reader cannot read it.
 */
export const LEGACY_PART_NAMES = PART_NAMES.filter(
  (n) => n !== 'issues' && n !== 'clarification' && n !== 'sanctions',
);
/** Part counts a stored generation may have (the layouts above are prefixes of `PART_NAMES`). */
const LAYOUT_SIZES: readonly number[] = [
  LEGACY_PART_NAMES.length,
  LEGACY_PART_NAMES.length + 1,
  LEGACY_PART_NAMES.length + 2,
  PART_NAMES.length,
];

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
      if (v.length > (k === 'json' ? MAX_AUDIT_LOG_JSON : MAX_AUDIT_LOG_DATA_TEXT))
        return fail('too-large');
    } else if (typeof v === 'number') {
      if (!Number.isFinite(v)) return fail('bad-response');
    } else if (typeof v !== 'boolean' && v !== null) return fail('bad-response');
    out[k] = v as string | number | boolean | null;
  }
  return ok({ at, kind, text, data: out });
}

/** Size of one entry as stored (characters of its JSON text). */
const entryChars = (e: AuditLogEntry): number => JSON.stringify(e).length + 1;

/** Characters the log takes in the stored part (sum of the entries as stored): compare with `MAX_AUDIT_LOG_CHARS`. */
export const auditLogChars = (logs: readonly AuditLogEntry[]): number =>
  logs.reduce((n, e) => n + entryChars(e), 0);

/**
 * A new list with the entry appended. A full log (`MAX_AUDIT_LOG` entries or `MAX_AUDIT_LOG_CHARS` characters) refuses with
 * 'too-large': old entries are never dropped. The way out is `rotateAuditLog` (the oldest entries go into an archive the
 * caller exports), then append again. Costs one pass over the log per call.
 */
export function appendAuditLog(
  logs: readonly AuditLogEntry[],
  entry: AuditLogEntry,
): Result<AuditLogEntry[]> {
  const r = checkLogEntry(entry);
  if (!r.ok) return r;
  if (logs.length >= MAX_AUDIT_LOG) return fail('too-large');
  if (auditLogChars(logs) + entryChars(r.value) > MAX_AUDIT_LOG_CHARS) return fail('too-large');
  return ok([...logs, r.value]);
}

/**
 * Like `appendAuditLog` for many entries at once: ONE pass over the log (the size is summed once), so a merge with thousands of
 * entries is linear instead of quadratic. All or nothing: an invalid entry, or a log that would pass `MAX_AUDIT_LOG` entries or
 * `MAX_AUDIT_LOG_CHARS` characters with them, refuses ('too-large' or the entry's code) and nothing is appended.
 */
export function appendAuditLogs(
  logs: readonly AuditLogEntry[],
  entries: readonly AuditLogEntry[],
): Result<AuditLogEntry[]> {
  if (!Array.isArray(entries)) return fail('bad-response');
  const checked: AuditLogEntry[] = [];
  let chars = auditLogChars(logs);
  for (const e of entries) {
    const r = checkLogEntry(e);
    if (!r.ok) return r;
    chars += entryChars(r.value);
    checked.push(r.value);
  }
  if (logs.length + checked.length > MAX_AUDIT_LOG) return fail('too-large');
  if (chars > MAX_AUDIT_LOG_CHARS) return fail('too-large');
  return ok([...logs, ...checked]);
}

/**
 * Splits a log: the newest `keep` entries stay in `logs`, the OLDER ones come back in `archived` (oldest first). Nothing is
 * deleted here: the CALLER must export `archived` (a file with the entries, kept by the downstream process) before it
 * saves the shortened log, otherwise those entries are gone. `keep` is a whole number from 0; a `keep` of the length or
 * more archives nothing. Pure.
 */
export function rotateAuditLog(
  logs: readonly AuditLogEntry[],
  keep: number,
): Result<{ logs: AuditLogEntry[]; archived: AuditLogEntry[] }> {
  if (!Number.isSafeInteger(keep) || keep < 0 || !Array.isArray(logs)) return fail('bad-response');
  const cut = Math.max(0, logs.length - keep);
  return ok({ logs: logs.slice(cut), archived: logs.slice(0, cut) });
}

/* ---- records of the other modules as audit-log entries (the caller calls these and stores the logs with the state) */

/** A record of another module as one entry (kind, short text, the record canonical in `data.json`); 'too-large' above `MAX_AUDIT_LOG_JSON`, never truncated. */
export function recordEntry(
  at: DateKey,
  kind: string,
  text: string,
  record: unknown,
): Result<AuditLogEntry> {
  let json: string;
  try {
    // canonical (sorted keys); DEL is escaped so that the text passes the control-character check and stays valid JSON
    json = stable(record).replace(/\u007f/g, '\\u007f');
  } catch {
    return fail('bad-response');
  }
  if (typeof json !== 'string') return fail('bad-response');
  if (json.length > MAX_AUDIT_LOG_JSON) return fail('too-large');
  return checkLogEntry({ at, kind, text: text.slice(0, 200), data: { json } });
}

/** `FormChange` of `changeCustomForm` as an entry of kind 'form-change' (the whole record in `data.json`, lossless). */
export const logFormChange = (c: FormChange): Result<AuditLogEntry> =>
  recordEntry(c?.changedOn, 'form-change', `Rechtsform ${String(c?.formKey)} geändert`, c);

/** `QuestionLog` of `resolveLegalFormQuestion` as an entry of kind 'form-question'. */
export const logQuestion = (q: QuestionLog): Result<AuditLogEntry> =>
  recordEntry(
    q?.decidedOn,
    'form-question',
    `Rechtsform-Frage ${String(q?.action)}: ${String(q?.formKey)}`,
    q,
  );

/** `WithdrawLog` of `withdrawDecision` as an entry of kind 'decision-withdrawn'. */
export const logWithdraw = (w: WithdrawLog): Result<AuditLogEntry> =>
  recordEntry(w?.decidedOn, 'decision-withdrawn', 'Entscheidung zurückgenommen', w);

/** What `removeCustomForm` hands the caller to store (`removed`, `removedAliases`, `freedSpellings`) as an entry of kind 'form-removed'; `at` = day of the removal. */
export const logFormRemoval = (
  r: Pick<RemoveResult, 'removed' | 'removedAliases' | 'freedSpellings'>,
  at: DateKey,
): Result<AuditLogEntry> =>
  !isRecord(r) ||
  !isRecord(r.removed) ||
  !Array.isArray(r.removedAliases) ||
  !Array.isArray(r.freedSpellings)
    ? fail('bad-response')
    : recordEntry(at, 'form-removed', `Rechtsform ${String(r?.removed?.key)} entfernt`, {
        removed: r?.removed,
        removedAliases: r?.removedAliases,
        freedSpellings: r?.freedSpellings,
      });

/** The record behind an entry made by the `log...` functions above (parsed from `data.json`), `bad-response` for any other entry. */
export function auditRecordOf(entry: AuditLogEntry): Result<unknown> {
  const json = entry?.data?.json;
  return typeof json === 'string' ? parseJson(json, MAX_AUDIT_LOG_JSON) : fail('bad-response');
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
  let chars = 0;
  for (const e of d.entries as unknown[]) {
    const r = checkLogEntry(e);
    if (!r.ok) return r;
    chars += entryChars(r.value);
    if (chars > MAX_AUDIT_LOG_CHARS) return fail('too-large');
    out.push(r.value);
  }
  return ok(out);
}

const ISSUE_KEYS = ['id', 'kind', 'since', 'lastSeen', 'text'] as const;

function checkIssue(g: unknown): Result<MergeIssue> {
  if (!isRecord(g) || !exactKeys(g, ISSUE_KEYS)) return fail('bad-response');
  const { id, kind, since, lastSeen, text } = g;
  if (typeof id !== 'string' || id.trim() === '' || id.length > MAX_FIELD_LENGTH || hasControl(id))
    return fail('bad-id');
  if (typeof kind !== 'string' || !(MERGE_ISSUE_KINDS as readonly string[]).includes(kind))
    return fail('bad-response');
  if (typeof since !== 'string' || !isDateKey(since)) return fail('bad-date');
  if (typeof lastSeen !== 'string' || !isDateKey(lastSeen) || lastSeen < since)
    return fail('bad-date');
  if (typeof text !== 'string' || text.trim() === '' || hasControl(text))
    return fail('bad-response');
  if (text.length > MAX_ISSUE_TEXT) return fail('too-large');
  return ok({ id, kind: kind as MergeIssueKind, since, lastSeen, text });
}

function parseIssues(text: string): Result<MergeIssue[]> {
  const j = parseJson(text, MAX_STATE_PART_CHARS);
  if (!j.ok) return j;
  const d = j.value;
  if (
    !isRecord(d) ||
    !exactKeys(d, ['version', 'issues']) ||
    d.version !== 1 ||
    !Array.isArray(d.issues)
  )
    return fail('bad-response');
  if (d.issues.length > MAX_ISSUES) return fail('too-large');
  const seen = new Set<string>();
  const out: MergeIssue[] = [];
  for (const raw of d.issues as unknown[]) {
    const r = checkIssue(raw);
    if (!r.ok) return r;
    const key = JSON.stringify([r.value.id, r.value.kind]);
    if (seen.has(key)) return fail('duplicate-id');
    seen.add(key);
    out.push(r.value);
  }
  return ok(out);
}

/** Reads the parts strictly (the five of the first layout, or all six: a missing 'issues' part is an empty list); the mandates are checked against the groups and legal forms OF THE SAME state. */
export function parseParts(parts: Readonly<Record<string, unknown>>): Result<ParsedParts> {
  if (
    !isRecord(parts) ||
    !onlyKeys(parts, PART_NAMES) ||
    !LEGACY_PART_NAMES.every((n) => Object.hasOwn(parts, n))
  )
    return fail('bad-response');
  if (Object.hasOwn(parts, 'clarification') && !Object.hasOwn(parts, 'issues'))
    return fail('bad-response');
  if (Object.hasOwn(parts, 'sanctions') && !Object.hasOwn(parts, 'clarification'))
    return fail('bad-response');
  for (const n of PART_NAMES) {
    if (!Object.hasOwn(parts, n)) continue; // only 'issues' / 'clarification' of an older layout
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
  let issues: MergeIssue[] = [];
  if (Object.hasOwn(parts, 'issues')) {
    const r = parseIssues(parts.issues as string);
    if (!r.ok) return r;
    issues = r.value;
  }
  let clarification: ClarificationSnapshot | null = null;
  if (Object.hasOwn(parts, 'clarification')) {
    const r = parseClarification(parts.clarification);
    if (!r.ok) return r;
    clarification = r.value;
  }
  let sanctions: SanctionsState = emptySanctions();
  if (Object.hasOwn(parts, 'sanctions')) {
    const r = parseSanctions(parts.sanctions);
    if (!r.ok) return r;
    sanctions = r.value;
  }
  const { decisions, rules, acknowledged, acknowledgeLogs } = dec.value;
  return ok({
    mandates: mandates.value,
    decisions: { decisions, rules, acknowledged, acknowledgeLogs },
    legalFormBook: bookFile.value.book,
    riskGroups: groups.value,
    logs: logs.value,
    issues,
    clarification,
    sanctions,
  });
}

/**
 * The seven part texts of a state. The texts are read back through `parseParts` before they are returned: a state that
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
      issues: JSON.stringify({
        version: 1,
        issues: state.issues.map((i) => ({
          id: i.id,
          kind: i.kind,
          since: i.since,
          lastSeen: i.lastSeen,
          text: i.text,
        })),
      }),
      clarification: serializeClarification(state.clarification),
      sanctions: serializeSanctions(state.sanctions ?? emptySanctions()),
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
/**
 * Marker of the FIRST save (audit round 23): written BEFORE the first part of a first save with the text 'pending' and
 * set to 'committed' after the pointer exists. 'pending' without a pointer = the leftovers are of a first save that never
 * committed (nothing was ever confirmed: an empty store that needs cleaning). 'committed' without a pointer = the pointer was
 * lost (suspected data loss: 'bad-response'). No marker = a store of an older version (see `loadState`).
 */
const MARKER_KEY = 'state/started';
const MARKER_PENDING = 'pending';
const MARKER_COMMITTED = 'committed';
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
  // the first layout had five parts (no 'issues'): still readable
  if (!Array.isArray(parts) || !LAYOUT_SIZES.includes(parts.length)) return null;
  const out: PartInfo[] = [];
  for (let i = 0; i < parts.length; i++) {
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
 * the pointer's checksum and the strict parsers; a current generation with damaged CONTENT (checksum, missing or invalid
 * part) falls back to the previous one and says so in `recoveredFrom`; a failing read ('storage-failed', 'storage-full')
 * is returned as that error and never leads to a fallback. If neither is usable the code of the current one comes back: no partial state, ever.
 * A missing pointer is "nothing stored" only when no generation was ever confirmed: the marker `state/started` says
 * 'pending' (a first save began and never committed; any number of failed first attempts), or, for a store of an older
 * version without a marker, at most generation 1 left parts behind. A marker 'committed' without a pointer, or
 * newer parts without a marker, are 'bad-response' (the pointer was lost, the data may still be there).
 * The returned state carries the stored pointer's generation: pass it as `expectedGeneration` when saving.
 */
export async function loadState(store: DocumentStore): Promise<Result<LoadedState | null>> {
  const p = await safeGet(store, POINTER_KEY);
  if (!p.ok) return p;
  if (p.value === null) {
    const mk = await safeGet(store, MARKER_KEY);
    if (!mk.ok) return mk;
    if (mk.value === MARKER_PENDING) return ok(null); // leftovers of a first save that never committed
    if (mk.value !== null) return fail('bad-response'); // 'committed' (pointer lost) or an unknown marker
    const keys = await safeKeys(store, 'state/');
    if (!keys.ok) return keys;
    // no marker (store of an older version): only leftovers of generation 1 are tolerated
    return Math.max(0, ...generationsOf(keys.value)) <= 1 ? ok(null) : fail('bad-response');
  }
  const pointer = parsePointer(p.value);
  if (!pointer.ok) return pointer;
  const cur = await loadGeneration(store, pointer.value.current);
  if (cur.ok) return ok({ state: cur.value, recoveredFrom: null });
  // a failing READ says nothing about the content: no fallback (an app that then saved would throw the good generation away)
  if (isStorageReason(cur.reason)) return cur;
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

/**
 * The generation of a READABLE pointer, `null` when there is no pointer or it cannot be parsed. The restore on the load error
 * screen needs it: `replaceDamaged` takes it as `expectedGeneration`, `null` means `replaceBroken` with 'none'. A failing read is
 * the error. It judges nothing about the parts.
 */
export async function readPointerGeneration(store: DocumentStore): Promise<Result<number | null>> {
  const p = await safeGet(store, POINTER_KEY);
  if (!p.ok) return p;
  if (p.value === null) return ok(null);
  const pointer = parsePointer(p.value);
  return ok(pointer.ok ? pointer.value.current.generation : null);
}

/* ---------------------------------------------------------------- save */

export interface SaveOptions {
  /**
   * REQUIRED: the generation the caller based its state on (`state.generation` of what `loadState` returned), or 'none' for
   * the very first save into an EMPTY store (same as 0). Another value, a missing or an invalid one (a JS caller that
   * forgets it) = 'stale-state', nothing written: there is no "last writer wins" any more.
   */
  expectedGeneration: number | 'none';
  /**
   * Advisory only, kept for callers: `saveState` does NOT rely on it. It reads and checks the stored current generation
   * itself and keeps the good one as the fallback (a forgotten flag after a recovery, or a flag set after a one-time read
   * error, can no longer throw a good generation away).
   */
  recovered?: boolean;
  /** Replace a pointer that cannot be read (the old data is then gone for good). Never set by default. */
  replaceBroken?: boolean;
  /**
   * Round 33: replace a READABLE pointer whose current generation has a CONTENT error (damaged or missing part, bad checksum, part
   * that does not parse) by a new generation with a higher number. Only together with `expectedGeneration` = the generation that
   * was read. A current generation that loads fine is refused ('stale-state': nothing is damaged, use the normal save); a failing
   * READ is the error, never a replacement. A good previous generation is kept as the fallback; a damaged one is deleted after the
   * new pointer is written, never before (a failure at any write leaves the old, damaged state in place). Never automatic: the UI
   * offers it only on the load error screen, after a double confirmation, together with a backup that was read strictly.
   */
  replaceDamaged?: boolean;
}

export interface SaveInfo {
  /** The generation written; the new state's `generation`. */
  generation: number;
  /** Keys of old generations that could not be deleted (the save itself succeeded); the next save tries again. */
  leftovers: number;
}

/**
 * Writes the state as the next generation: all parts first under `state/g<n>/<part>`, then the pointer, then old
 * generations are deleted. An error at any write leaves the old state readable (the failed generation's parts are
 * overwritten by the next save).
 *
 * Concurrency: the whole save runs under `store.withExclusive(STORE_LOCK_NAME, ...)` when the store has it (Web Lock in
 * the vault adapter, a queue in `MemoryStore`): then two saves never interleave, the second one sees the first one's
 * pointer and answers 'stale-state' when its `expectedGeneration` is behind. The pointer is also read again directly before
 * it is written and must be unchanged, the generation number only ever grows (stored current + 1), and the clean-up deletes
 * only generations BELOW its own, never the previous one, never a newer one. WITHOUT a lock (store without
 * `withExclusive`, or a browser without Web Locks) two tabs can still collide in the window between the last check and
 * the pointer write and lose a state: ONE TAB PER APP. The stored current generation is read and verified before it
 * becomes the fallback: a good one is kept as `previous`; a content-damaged one is replaced by the stored previous (if
 * that is good); a failing read is an error ('storage-failed'/'storage-full'), nothing is written.
 * Codes: 'stale-state' (also a missing or invalid `expectedGeneration`), 'storage-full', 'storage-failed', 'bad-response' (pointer
 * unreadable or lost, no `replaceBroken`), and every code of `serializeParts` for a state that could not be loaded again.
 *
 * First saves (audit round 23): without any pointer the leftovers of earlier failed first saves were NEVER confirmed. A first
 * save removes them (a failing delete is an error, nothing is written), writes the marker `state/started` ('pending') before the
 * first part, starts again at generation 1 and sets the marker to 'committed' after the pointer. So two failed first saves in a
 * row leave an empty store that `loadState` reads as `null` and the next save completes. A lost pointer is told apart by that
 * marker ('committed' = was confirmed = 'bad-response'). Limit: a store written before the marker existed has none, and there
 * a lost pointer with generation 1 only is still read as empty (as before); and if setting 'committed' fails (`leftovers`) a
 * later pointer loss before the next save looks like a failed first save.
 */
export async function saveState(
  store: DocumentStore,
  state: AppState,
  options: SaveOptions,
): Promise<Result<SaveInfo>> {
  if (!isRecord(state) || typeof state.savedOn !== 'string' || !isDateKey(state.savedOn))
    return fail('bad-date');
  const parts = serializeParts(state);
  if (!parts.ok) return parts;
  // a missing or invalid declaration never means "overwrite whatever is stored"
  const eg = options?.expectedGeneration;
  if (eg !== 'none' && !(typeof eg === 'number' && Number.isSafeInteger(eg) && eg >= 0))
    return fail('stale-state');
  if (typeof store.withExclusive !== 'function')
    return saveLocked(store, state, parts.value, options);
  try {
    return await store.withExclusive(STORE_LOCK_NAME, () =>
      saveLocked(store, state, parts.value, options),
    );
  } catch (e) {
    return fail(reasonOf(e));
  }
}

async function saveLocked(
  store: DocumentStore,
  state: AppState,
  parts: StateParts,
  options: SaveOptions,
): Promise<Result<SaveInfo>> {
  const p = await safeGet(store, POINTER_KEY);
  if (!p.ok) return p;
  let pointer: Pointer | null = null;
  let storedGeneration = 0;
  let base: number;
  /** A first save without any confirmed generation: leftovers are removed and the numbering starts at 1. */
  let fresh = false;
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
    // no pointer: only leftovers of a first save that was never confirmed are tolerated (see loadState)
    const mk = await safeGet(store, MARKER_KEY);
    if (!mk.ok) return mk;
    const top = Math.max(0, ...found);
    const unconfirmed = mk.value === MARKER_PENDING || (mk.value === null && top <= 1);
    if (unconfirmed) {
      fresh = true;
      base = 0;
    } else if (options.replaceBroken === true) base = top;
    else return fail('bad-response');
  }
  const eg = options.expectedGeneration === 'none' ? 0 : options.expectedGeneration;
  if (eg !== storedGeneration) return fail('stale-state');

  // which stored generation becomes the fallback: decided by reading, not by what the caller says
  let previous: Manifest | null = null;
  if (pointer && options.replaceDamaged === true) {
    const cur = await loadGeneration(store, pointer.current);
    if (cur.ok) return fail('stale-state'); // nothing is damaged: this is not what the caller read
    if (isStorageReason(cur.reason)) return cur;
    if (pointer.previous) {
      const prev = await loadGeneration(store, pointer.previous);
      if (prev.ok) previous = pointer.previous;
      else if (isStorageReason(prev.reason)) return prev;
    }
    // no good fallback: the damaged generations stay until the new pointer is written, then they are deleted
  } else if (pointer) {
    const cur = await loadGeneration(store, pointer.current);
    if (cur.ok) previous = pointer.current;
    else if (isStorageReason(cur.reason)) return cur;
    else if (pointer.previous) {
      const prev = await loadGeneration(store, pointer.previous);
      if (prev.ok) previous = pointer.previous;
      else if (isStorageReason(prev.reason)) return prev;
      else previous = pointer.current; // neither is good: keep what there is, delete nothing readable
    } else previous = pointer.current;
  }

  const generation = base + 1;
  const infos: PartInfo[] = [];
  try {
    if (fresh) {
      // never confirmed leftovers (failed first saves) are removed; the marker goes first, before any part
      for (const k of all.value.filter((x) => GEN_KEY.test(x))) await store.delete(k);
      await store.put(MARKER_KEY, MARKER_PENDING);
    }
    for (const name of PART_NAMES) {
      const text = parts[name];
      infos.push({ name, chars: text.length, sha256: await sha256Hex(text) });
    }
    for (const name of PART_NAMES) await store.put(partKey(generation, name), parts[name]);
    // directly before the pointer: still the pointer we based everything on?
    const again = await store.get(POINTER_KEY);
    if (again !== p.value) return fail('stale-state');
    const next: Pointer = {
      current: { generation, savedOn: state.savedOn, parts: infos },
      previous,
    };
    await store.put(POINTER_KEY, JSON.stringify({ format: 'gwg-state', version: 1, ...next }));
    // from here the new generation is the state: failures below only leave garbage behind
    let leftovers = 0;
    try {
      if ((await store.get(MARKER_KEY)) !== MARKER_COMMITTED)
        await store.put(MARKER_KEY, MARKER_COMMITTED);
    } catch {
      leftovers++; // a later save sets it again
    }
    const keepPrevious = previous ? previous.generation : -1;
    let stale: string[] = [];
    try {
      stale = (await store.keys('state/g')).filter((k) => {
        const m = GEN_KEY.exec(k);
        if (m === null) return false;
        const g = Number(m[1]);
        return g < generation && g !== keepPrevious;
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
  // a backup of the first layout has no 'issues' line (its checksum covered five parts)
  for (const n of PART_NAMES)
    if (Object.hasOwn(parts, n)) lines.push(`${n}:${parts[n].length}:${await sha256Hex(parts[n])}`);
  return sha256Hex(lines.join('\n'));
}

/** `gwg-backup-<date>.gwg.json`; `*.gwg.json` is blocked in .gitignore so a backup never lands in the repository. */
export function backupFileName(createdOn: DateKey): Result<string> {
  return isDateKey(createdOn) ? ok(`gwg-backup-${createdOn}.gwg.json`) : fail('bad-date');
}

/**
 * One JSON document {format, version, createdOn, notice, parts, checksum}: the seven part texts as strings plus a SHA-256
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
  if (
    !isRecord(d.parts) ||
    !onlyKeys(d.parts, PART_NAMES) ||
    !LEGACY_PART_NAMES.every((n) => Object.hasOwn(d.parts as object, n))
  )
    return fail('bad-response');
  for (const n of PART_NAMES) {
    if (!Object.hasOwn(d.parts, n)) continue;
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

/* ---------------------------------------------------------------- audit archive file */

export const AUDIT_ARCHIVE_FORMAT = 'gwg-audit-archive';
export const AUDIT_ARCHIVE_NOTICE =
  'UNVERSCHLUESSELTES Archiv alter Pruefprotokoll-Eintraege (kann Mandantennummern und Namen enthalten). Das Tool verschluesselt diese Datei nicht; Ablage, Zugriff und Loeschung sind Aufgabe des nachgelagerten Prozesses.';

async function archiveChecksum(createdOn: string, entriesText: string): Promise<string> {
  return sha256Hex(
    [
      AUDIT_ARCHIVE_FORMAT,
      '1',
      createdOn,
      `${entriesText.length}:${await sha256Hex(entriesText)}`,
    ].join('\n'),
  );
}

/** `gwg-audit-archive-<date>.gwg.json`; `*.gwg.json` is blocked in .gitignore. */
export function auditArchiveFileName(createdOn: DateKey): Result<string> {
  return isDateKey(createdOn) ? ok(`gwg-audit-archive-${createdOn}.gwg.json`) : fail('bad-date');
}

/**
 * The `archived` entries of `rotateAuditLog` as one file text {format, version, createdOn, notice, entries, checksum} (SHA-256
 * over the entries text; detects damage, not manipulation). UNENCRYPTED by decision (Tobias), like the backup. Every entry is
 * checked like on appending; more than `MAX_AUDIT_LOG` entries or `MAX_AUDIT_LOG_CHARS` characters is 'too-large'. The CALLER
 * must put this file away BEFORE it saves the rotated state: after that save the archived entries exist nowhere else. Never throws.
 */
export async function exportAuditArchive(
  archived: readonly AuditLogEntry[],
  createdOn: DateKey,
): Promise<Result<string>> {
  if (!isDateKey(createdOn)) return fail('bad-date');
  if (!Array.isArray(archived)) return fail('bad-response');
  const checked = appendAuditLogs([], archived);
  if (!checked.ok) return checked;
  try {
    const entriesText = JSON.stringify(checked.value);
    const checksum = await archiveChecksum(createdOn, entriesText);
    const text = `{"format":${JSON.stringify(AUDIT_ARCHIVE_FORMAT)},"version":1,"createdOn":${JSON.stringify(createdOn)},"notice":${JSON.stringify(AUDIT_ARCHIVE_NOTICE)},"entries":${entriesText},"checksum":"${checksum}"}`;
    return text.length > MAX_AUDIT_ARCHIVE_CHARS ? fail('too-large') : ok(text);
  } catch (e) {
    return fail(reasonOf(e));
  }
}

/**
 * Strict reader of an audit archive: size ('too-large'), JSON, exactly the known keys (`__proto__` and any extra key is
 * 'bad-response'), version 1, date, checksum ('bad-checksum'), every entry through the entry check. Changes nothing: the entries
 * can be shown or appended again with `appendAuditLogs` (if the log has room).
 */
export async function importAuditArchive(
  text: string,
): Promise<Result<{ createdOn: DateKey; entries: AuditLogEntry[] }>> {
  if (typeof text === 'string' && text.length > MAX_AUDIT_ARCHIVE_CHARS) return fail('too-large');
  const j = parseJson(text, MAX_AUDIT_ARCHIVE_CHARS);
  if (!j.ok) return j;
  const d = j.value;
  if (
    !isRecord(d) ||
    !exactKeys(d, ['format', 'version', 'createdOn', 'notice', 'entries', 'checksum'])
  )
    return fail('bad-response');
  if (d.format !== AUDIT_ARCHIVE_FORMAT || d.version !== 1) return fail('bad-response');
  if (typeof d.createdOn !== 'string' || !isDateKey(d.createdOn)) return fail('bad-date');
  if (typeof d.notice !== 'string' || d.notice.length > 2000) return fail('bad-response');
  if (typeof d.checksum !== 'string' || !HEX64.test(d.checksum)) return fail('bad-checksum');
  if (!Array.isArray(d.entries)) return fail('bad-response');
  if (d.entries.length > MAX_AUDIT_LOG) return fail('too-large');
  let sum: string;
  try {
    sum = await archiveChecksum(d.createdOn, JSON.stringify(d.entries));
  } catch (e) {
    return fail(reasonOf(e));
  }
  if (sum !== d.checksum) return fail('bad-checksum');
  const entries: AuditLogEntry[] = [];
  let chars = 0;
  for (const e of d.entries as unknown[]) {
    const r = checkLogEntry(e);
    if (!r.ok) return r;
    chars += entryChars(r.value);
    if (chars > MAX_AUDIT_LOG_CHARS) return fail('too-large');
    entries.push(r.value);
  }
  return ok({ createdOn: d.createdOn, entries });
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
  /** Open merge findings (key: number and kind). */
  issues: ListDiff;
  /** Stored relations (round 30): relations, parties and the snapshot's own day and source. */
  clarification: ListDiff;
  /** Round 34: the list record, the decisions on hits and the last run. */
  sanctions: ListDiff;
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

const clarificationItems = (s: AppState): { key: string; value: unknown }[] => {
  const c = s.clarification;
  if (c === null) return [];
  return [
    { key: 'meta', value: [c.importedOn, c.source] },
    ...Object.keys(c.parties).map((k) => ({ key: `p:${k}`, value: c.parties[k] })),
    ...c.relations.map((r) => ({ key: `r:${JSON.stringify([r.from, r.to, r.kind])}`, value: r })),
    ...Object.keys(c.mandateParties).map((k) => ({ key: `m:${k}`, value: c.mandateParties[k] })),
    ...Object.keys(c.pendingMandateParties).map((k) => ({
      key: `w:${k}`,
      value: c.pendingMandateParties[k],
    })),
    ...c.ambiguous.map((k) => ({ key: `a:${k}`, value: k })),
    ...c.legalFormQuestions.map((q) => ({ key: `q:${q.text}`, value: q })),
    ...c.unscreened.map((u, i) => ({ key: `u:${i}`, value: u })),
    ...c.dropped.map((d) => ({ key: `d:${d.key}`, value: d })),
  ];
};

const sanctionItems = (s: AppState): { key: string; value: unknown }[] => {
  const c = s.sanctions ?? emptySanctions();
  return [
    ...(c.list ? [{ key: 'list', value: c.list }] : []),
    ...c.decisions.map((d) => ({ key: `d:${d.id}`, value: d })),
    ...(c.lastRun ? [{ key: 'run', value: c.lastRun }] : []),
  ];
};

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
    issues: diffList(current.issues, imported.issues, (i) => JSON.stringify([i.id, i.kind])),
    clarification: diffList(
      clarificationItems(current),
      clarificationItems(imported),
      (i) => i.key,
    ),
    sanctions: diffList(sanctionItems(current), sanctionItems(imported), (i) => i.key),
  };
  const identical = Object.values(d).every((l) => l.added + l.removed + l.changed === 0);
  return { ...d, identical };
}
