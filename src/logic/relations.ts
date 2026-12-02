import {
  MAX_ACKNOWLEDGE_LOGS,
  MAX_ACKNOWLEDGED,
  MAX_DECISION_FILE_CHARS,
  MAX_DECISIONS,
  MAX_DEPENDS_ON,
  MAX_CHAIN_DEPTH,
  MAX_FINGERPRINT_LENGTH,
  MAX_KIND_LENGTH,
  MAX_KIND_RULES,
  MAX_PERSON_KEY_LENGTH,
  PERSON_ROLE_ALIASES,
  RULE_CAUTION_KINDS,
} from './config.ts';
import { personRoleOf } from './import.ts';
import { fail, ok, type DateKey, type PersonRole, type Reason, type Result } from './model.ts';
import { MAX_REASON_LENGTH } from './rules.ts';
import {
  companyNameSimilarity,
  nameSimilarity,
  normalizeName,
  type PartialDate,
} from './sanctions.ts';
import { isDateKey } from './time.ts';

/**
 * Clarification list for relations between persons (UI-free core).
 *
 * The PERSON is the unit, not the mandate: DATEV is centred on the husband, the wife may exist only as a
 * relation. A decision therefore belongs to (person A, person B, relation text) WITHOUT a mandate; the same
 * relation in two mandates is one decision. A relation whose text maps to a core role is always accepted and
 * can never be ignored. Everything else needs a human decision, which goes stale when a person or the text
 * changes (never reused silently, never deleted silently). Nothing here guesses; in doubt a relation stays OPEN.
 *
 * Parties: a PARTY is a natural person OR a company (a GmbH can be shareholder of another GmbH; a person can be
 * shareholder of a GmbH). Decisions, rules, stale handling and the file format work the same for both kinds; the key
 * space is shared (`PartyKey`). The chain functions at the end (`naturalPersonsBehind`, `screeningTargets`) only make
 * persons and companies FINDABLE; they are no legal determination of the beneficial owner (no percentage thresholds).
 *
 * Callers must validate their lists first: a `null` entry in `relations`, `decisions` or `rules` throws a TypeError.
 */

/** Stable person identifier: 'datev:<id>' for a worker addressee, else 'name:<surname>|<firstname>|<birth>[|m:<mandate>]'. */
export type PersonKey = string;
/** Key of any party (person or company); same format space as `PersonKey`: 'datev:<id>', 'name:...' (person) or 'org:<name>|<legal form>|<register no.>' (company). */
export type PartyKey = PersonKey;

export interface PersonIdentity {
  /** Default 'person'. */
  kind?: 'person';
  surname: string;
  /** May be empty. */
  firstname: string;
  birth: PartialDate;
}

export interface CompanyIdentity {
  kind: 'gesellschaft';
  name: string;
  /** `LegalForm.key`, null = not known. */
  legalForm: string | null;
  /** Commercial register number (court not included), null = not known. */
  registerNumber: string | null;
}

export type PartyIdentity = PersonIdentity | CompanyIdentity;

const isCompany = (p: PartyIdentity): p is CompanyIdentity => p.kind === 'gesellschaft';
const regOf = (r: string | null | undefined): string =>
  normalizeName(String(r ?? '')).replace(/ /g, '');
const formOf = (f: string | null | undefined): string => normalizeName(String(f ?? ''));
const companySegment = (c: {
  name: string;
  legalForm?: string | null;
  registerNumber?: string | null;
}): string =>
  `g:${normalizeName(String(c.name))}|${formOf(c.legalForm)}|${regOf(c.registerNumber)}`;

export interface Relation {
  from: PersonKey;
  to: PersonKey;
  /** DATEV relation text, raw. */
  kind: string;
  /** From `PERSON_ROLE_ALIASES`; null = unknown. */
  role: PersonRole | null;
  /**
   * true = the text is a core role, but the source does not tell which side holds it (two clients that are both
   * companies, two companies without a client, two natural persons: a guardian 'Gesetzlicher Vertreter der Person').
   * `from`/`to` are then the order of the source, NOT a direction. `resolveRelations` never accepts such a relation (not
   * even by core role, not by a decision): it stays open 'richtung-unklar', both parties are screened provisionally and
   * `naturalPersonsBehind` reports it in `unclearLinks`. Absent = the direction is set.
   */
  directionUnclear?: true;
}

export type Relevance = 'relevant' | 'nicht-relevant';

export interface RelevanceDecision {
  from: PersonKey;
  to: PersonKey;
  /** Normalized relation text (`normalizeKind`). */
  kind: string;
  relevance: Relevance;
  /** Mandatory when relevant: the role the relation counts as. */
  asRole?: PersonRole;
  decidedOn: DateKey;
  reason?: string;
  fingerprint: string;
  /** Explicit confirmation of a 'nicht-relevant' decision on a caution text (`isCautionKind`); without it the decision is never applied. */
  confirmed?: boolean;
  /** Persons whose data the decision depends on (default [from, to]; for beneficial-owner chains the path persons). */
  dependsOn: PersonKey[];
  /**
   * Only 'nicht-relevant': environment signature (`contextSignature`, WITHOUT the decided relation itself) of every
   * `dependsOn` party at decision time. Missing (old file, `decide` without `relations`) = environment unknown: the
   * relation is open once ('umfeld-unbekannt'), never used silently. 'relevant' decisions carry none.
   */
  context?: Record<PartyKey, string>;
}

/**
 * User confirmation that a relation hidden by a `KindRule` is still not relevant in exactly this environment of its
 * two parties (`acknowledge`). Valid only while both signatures are unchanged; then the rule applies again.
 */
export interface Acknowledgement {
  from: PersonKey;
  to: PersonKey;
  /** Normalized relation text. */
  kind: string;
  /** Environment signatures of `from` and `to` WITHOUT the relation itself. */
  context: Record<PartyKey, string>;
  decidedOn: DateKey;
  reason: string;
}

export interface KindRule {
  /** Normalized relation text. */
  kind: string;
  relevance: 'nicht-relevant';
  decidedOn: DateKey;
  reason?: string;
  /** Texts on the caution list (`RULE_CAUTION_KINDS`) are only applied when confirmed. */
  confirmed: boolean;
}

/** Why a relation stays open: unknown role text, stale decision, unknown person, ambiguous person key, unconfirmed caution decision, relation of a person to itself; environment of a party changed since the 'not relevant' decision or rule acknowledgement ('umfeld-geaendert') or never recorded ('umfeld-unbekannt'); the source does not tell which side holds a core role ('richtung-unklar', `Relation.directionUnclear`). */
export type OpenReason =
  | 'unbekannte-rolle'
  | 'veraltet'
  | 'unbekannte-person'
  | 'mehrdeutige-person'
  | 'unbestaetigt'
  | 'selbstbeziehung'
  | 'umfeld-geaendert'
  | 'umfeld-unbekannt'
  | 'richtung-unklar';

export interface Resolved {
  accepted: { relation: Relation; role: PersonRole; by: 'rolle' | 'entscheidung' }[];
  ignored: { relation: Relation; by: 'entscheidung' | 'regel'; kind: string }[];
  open: { relation: Relation; reason: OpenReason }[];
  /** Normalized kind -> number of relations hidden by the rule of that kind (rule hits only). Prototype-free object. */
  ruleCounts: Record<string, number>;
  /** Every decision whose persons or fingerprint no longer fit (also 'person-fehlt'); nothing stays unseen. */
  stale: StaleDecision[];
}

export interface StaleDecision {
  decision: RelevanceDecision;
  /**
   * 'person-fehlt': a person is no longer known; 'geaendert': name, birth date or fingerprint format differ;
   * 'umfeld-geaendert' / 'umfeld-unbekannt': ('nicht-relevant' only, and only when `staleDecisions` gets the relations)
   * the environment of a dependsOn party changed / was never recorded.
   */
  why: 'person-fehlt' | 'geaendert' | 'umfeld-geaendert' | 'umfeld-unbekannt';
  /** The dependsOn persons that are missing or changed. */
  persons: PersonKey[];
}

/* ---------------------------------------------------------------- helpers */

const has = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);
const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
// eslint-disable-next-line no-control-regex
const hasControl = (s: string) => /[\u0000-\u001f\u007f]/.test(s);

/** Comparison form of a relation text. */
export const normalizeKind = (kind: string): string => normalizeName(String(kind));

const ROLES = Object.keys(PERSON_ROLE_ALIASES) as PersonRole[];
const isRole = (v: unknown): v is PersonRole =>
  typeof v === 'string' && (ROLES as string[]).includes(v);

// Aliases compared after normalizeName as well (stricter than personRoleOf: 'Geschaeftsfuehrer' counts, too).
const coreIndex = new Map<string, PersonRole | null>();
for (const role of ROLES)
  for (const sp of [role, ...PERSON_ROLE_ALIASES[role]]) {
    const n = normalizeName(sp);
    coreIndex.set(n, coreIndex.has(n) && coreIndex.get(n) !== role ? null : role);
  }

/** Core role a relation text stands for, or null. Ambiguous spellings count as unknown. */
export function coreRoleOf(kind: string): PersonRole | null {
  return personRoleOf(kind) ?? coreIndex.get(normalizeKind(kind)) ?? null;
}

const compact = (n: string) => n.replace(/ /g, '');
const cautionAll = [...new Set(RULE_CAUTION_KINDS.map(normalizeName).filter((t) => t !== ''))];
// terms up to 3 letters ('gf', 'ubo') only as a whole word, else 'Gfeller' would match
const cautionShort = new Set(cautionAll.filter((t) => t.length <= 3));
const cautionTerms = cautionAll.filter((t) => t.length > 3);
// every core role name and alias; up to 3 letters ('gv', 'ges', 'bti', 'wb') only as a whole word, else as a substring
const coreTerms = [...coreIndex.keys()].filter((t) => t !== '');
const coreShort = new Set(coreTerms.filter((t) => t.length <= 3));
const coreLong = coreTerms.filter((t) => t.length > 3);
/**
 * Role texts that could be a core role or hold influence: a rule or a 'not relevant' decision for them needs a
 * confirmation. True if the normalized text contains a term of `RULE_CAUTION_KINDS` or ANY core role alias
 * (substring, also with the spaces removed; aliases up to 3 letters as a whole word).
 */
export const isCautionKind = (kind: string): boolean => {
  const n = normalizeKind(kind);
  const c = compact(n);
  if (cautionTerms.some((t) => n.includes(t) || c.includes(compact(t)))) return true;
  if (coreLong.some((t) => n.includes(t) || c.includes(compact(t)))) return true;
  return n.split(' ').some((w) => coreShort.has(w) || cautionShort.has(w));
};

/**
 * Stable key of a person. Without a DATEV id and without a birth date the mandate number is added. The key alone
 * does NOT keep two people apart (father and son of the same name and no birth date in one mandate, or two people
 * of the same name and birth year, get the same key): use `buildPersonKeys`, which reports such collisions.
 */
export function personKeyOf(input: {
  datevId?: string | null;
  surname: string;
  firstname?: string;
  birth?: PartialDate;
  mandateId?: string;
}): PersonKey {
  const id = (input.datevId ?? '').trim();
  if (id !== '') return `datev:${id}`;
  const birth = input.birth ?? null;
  const base = `name:${normalizeName(input.surname)}|${normalizeName(input.firstname ?? '')}|${birth ?? ''}`;
  return birth === null ? `${base}|m:${input.mandateId ?? ''}` : base;
}

/**
 * Stable key of a company: 'datev:<id>' if there is an id, else 'org:<name>|<legal form>|<register no.>' (normalized).
 * Without a register number and without an id two records of the same name and legal form share a key:
 * `buildPartyKeys` reports that as ambiguous (never merged).
 */
export function companyKeyOf(input: {
  datevId?: string | null;
  name: string;
  legalForm?: string | null;
  registerNumber?: string | null;
}): PartyKey {
  const id = (input.datevId ?? '').trim();
  if (id !== '') return `datev:${id}`;
  return `org:${companySegment(input).slice(2)}`;
}

/** Per-call memo of the normalization work (relations repeat the same persons and texts many times). */
interface Memo {
  seg: Map<PartyIdentity, string>;
  kind: Map<string, string>;
  /** raw relation text -> core role it stands for ('' = none) */
  core: Map<string, string>;
}
const newMemo = (): Memo => ({ seg: new Map(), kind: new Map(), core: new Map() });
const kindOf = (kind: string, memo?: Memo): string => {
  if (!memo) return normalizeKind(kind);
  let n = memo.kind.get(kind);
  if (n === undefined) memo.kind.set(kind, (n = normalizeKind(kind)));
  return n;
};
const segmentOf = (p: PartyIdentity, memo?: Memo): string => {
  const hit = memo?.seg.get(p);
  if (hit !== undefined) return hit;
  const s = isCompany(p)
    ? companySegment(p)
    : `${normalizeName(String(p.surname))}|${normalizeName(String(p.firstname))}|${p.birth ?? ''}`;
  memo?.seg.set(p, s);
  return s;
};

/** Canonical text of a party's identity (normalized name and birth date, or name, legal form and register number): the sanctions fingerprints (round 34) build on it. */
export const identitySegment = (p: PartyIdentity): string => segmentOf(p);

export interface PersonSource {
  kind?: 'person';
  /** Identifies the source record; entries with the same non-empty id are ONE record (default: each entry is its own record). */
  recordId?: string;
  datevId?: string | null;
  surname: string;
  firstname?: string;
  birth?: PartialDate;
  mandateId?: string;
}

export interface CompanySource {
  kind: 'gesellschaft';
  recordId?: string;
  datevId?: string | null;
  name: string;
  legalForm?: string | null;
  registerNumber?: string | null;
}

export type PartySource = PersonSource | CompanySource;

export interface PartyKeys {
  /** One key per input entry, same order. */
  keys: PartyKey[];
  /** Keys that stand for more than one source record: relations on them stay open ('mehrdeutige-person'), never merged, never ignored. */
  ambiguous: Set<PartyKey>;
}
export type PersonKeys = PartyKeys;

/** Key of a person or company source. */
export function partyKeyOf(p: PartySource): PartyKey {
  return p.kind === 'gesellschaft' ? companyKeyOf(p) : personKeyOf(p);
}

const identityOfSource = (p: PartySource): PartyIdentity =>
  p.kind === 'gesellschaft'
    ? {
        kind: 'gesellschaft',
        name: p.name,
        legalForm: p.legalForm ?? null,
        registerNumber: p.registerNumber ?? null,
      }
    : { surname: p.surname, firstname: p.firstname ?? '', birth: p.birth ?? null };

/**
 * Keys for a list of person and company records plus the collisions: a key shared by several different records is
 * ambiguous unless it is safe to treat them as one party: the same DATEV id with the same identity, a person key with a
 * COMPLETE birth date (YYYY-MM-DD), or a company key with a register number (name, legal form and register number
 * equal). Year-only or missing birth dates, and a company without register number and without id, are never enough
 * to call two records the same party (without a birth date the person key holds the mandate number, so only
 * same-mandate records collide; a company key has no mandate number, so the same company in two source records
 * without register number is ambiguous: complete the register number).
 */
export function buildPartyKeys(parties: readonly PartySource[]): PartyKeys {
  const keys = parties.map((p) => partyKeyOf(p));
  const records = new Map<PartyKey, Set<string>>();
  const idents = new Map<PartyKey, Set<string>>();
  parties.forEach((p, i) => {
    const k = keys[i] as PartyKey;
    const rid = p.recordId !== undefined && p.recordId !== '' ? `r:${p.recordId}` : `i:${i}`;
    const recs = records.get(k) ?? new Set<string>();
    records.set(k, recs.add(rid));
    const ids = idents.get(k) ?? new Set<string>();
    idents.set(k, ids.add(segmentOf(identityOfSource(p))));
  });
  const ambiguous = new Set<PartyKey>();
  for (const [k, recs] of records) {
    if (k.startsWith('datev:')) {
      if ((idents.get(k)?.size ?? 0) > 1) ambiguous.add(k); // same id, different name or birth date
    } else if (k.startsWith('org:')) {
      if (recs.size > 1 && k.endsWith('|')) ambiguous.add(k); // no register number
    } else if (recs.size > 1 && !/\|\d{4}-\d{2}-\d{2}$/.test(k)) ambiguous.add(k);
  }
  return { keys, ambiguous };
}

/** Person-only name of `buildPartyKeys` (kept for existing callers). */
export const buildPersonKeys = (persons: readonly PersonSource[]): PersonKeys =>
  buildPartyKeys(persons);

/** Deterministic fingerprint over the relation text and the identity fields of all `dependsOn` persons (in that order); null if one person is unknown. */
export function fingerprintOf(
  kind: string,
  dependsOn: readonly PersonKey[],
  identities: Readonly<Record<PartyKey, PartyIdentity>>,
  memo?: Memo,
): string | null {
  const segs: string[] = [];
  for (const k of dependsOn) {
    if (!has(identities, k)) return null;
    const p = identities[k];
    if (!p) return null;
    segs.push(segmentOf(p, memo));
  }
  return ['v1', kindOf(kind, memo), ...segs].join(';');
}

const decisionKey = (from: string, to: string, nk: string) => JSON.stringify([from, to, nk]);

/* ---------------------------------------------------------------- environment (Umfeld) of a party */

/**
 * The ENVIRONMENT of a party is every relation that touches it. One entry per distinct relation:
 * [direction ('>' the party is `from`, '<' it is `to`, '=' relation to itself), key of the other party, normalized
 * text, core ROLE name or '' for none]. Duplicates (the same relation in two mandates) count once. Any new, removed
 * or changed relation (other party, text, direction, core role incl. a CHANGE of the role at the same text) changes it.
 */
const entryOf = (dir: '>' | '<' | '=', other: PartyKey, nk: string, role: string): string =>
  JSON.stringify([dir, other, nk, role]);

function hash32(s: string, seed: number): number {
  let h = seed >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 15;
  h = Math.imul(h, 2246822507);
  h ^= h >>> 13;
  h = Math.imul(h, 3266489909);
  h ^= h >>> 16;
  return h >>> 0;
}

interface PartyContext {
  entries: Set<string>;
  h1: number;
  h2: number;
}
/** Precomputed environment of every party of one stand (`buildContextIndex`); opaque, do not modify. */
export type ContextIndex = Map<PartyKey, PartyContext>;

const roleOfRelation = (r: Relation, memo: Memo): string => {
  if (r.role !== null && r.role !== undefined) return String(r.role);
  let c = memo.core.get(r.kind);
  if (c === undefined) memo.core.set(r.kind, (c = coreRoleOf(r.kind) ?? ''));
  return c;
};

/**
 * Environment index of a whole stand: linear in the number of relations. `decide`, `acknowledge` and
 * `acknowledgeMany` build one per call from a relation list; to make MANY calls on the SAME stand pass this index
 * instead (the caller must rebuild it when the stand changes, an index of another stand gives wrong signatures).
 */
export const buildContextIndex = (relations: readonly Relation[]): ContextIndex =>
  buildIndex(relations, newMemo());

const asIndex = (v: readonly Relation[] | ContextIndex): ContextIndex =>
  v instanceof Map ? v : buildIndex(v, newMemo());
const isStand = (v: unknown): v is readonly Relation[] | ContextIndex =>
  Array.isArray(v) || v instanceof Map;

/** Environment of every party touched by `relations`, built once per call (linear in the number of relations). */
function buildIndex(relations: readonly Relation[], memo: Memo): ContextIndex {
  const index: ContextIndex = new Map();
  const add = (party: PartyKey, entry: string) => {
    let c = index.get(party);
    if (!c) index.set(party, (c = { entries: new Set(), h1: 0, h2: 0 }));
    if (c.entries.has(entry)) return;
    c.entries.add(entry);
    c.h1 = (c.h1 + hash32(entry, 0x811c9dc5)) >>> 0;
    c.h2 = (c.h2 + hash32(entry, 0x1b873593)) >>> 0;
  };
  for (const r of relations) {
    const nk = kindOf(r.kind, memo);
    const role = roleOfRelation(r, memo);
    if (r.from === r.to) add(r.from, entryOf('=', r.to, nk, role));
    else {
      add(r.from, entryOf('>', r.to, nk, role));
      add(r.to, entryOf('<', r.from, nk, role));
    }
  }
  return index;
}

const hex8 = (n: number) => n.toString(16).padStart(8, '0');
/** c2 = current format (role in the entries); c1 = old format (no role), readable but never comparable: 'umfeld-unbekannt'. */
const SIGNATURE = /^c[12]:\d{1,9}:[0-9a-f]{16}$/;
const isOldSignature = (s: unknown): boolean => typeof s === 'string' && s.startsWith('c1:');

/** Signature of a party's environment, optionally without the (non-core) relation `own` that is being decided. */
function signatureIn(
  index: ContextIndex,
  party: PartyKey,
  own?: { from: PartyKey; to: PartyKey; nk: string },
): string {
  const c = index.get(party);
  let count = c?.entries.size ?? 0;
  let h1 = c?.h1 ?? 0;
  let h2 = c?.h2 ?? 0;
  if (c && own && (party === own.from || party === own.to)) {
    const entry =
      own.from === own.to
        ? entryOf('=', own.to, own.nk, '')
        : party === own.from
          ? entryOf('>', own.to, own.nk, '')
          : entryOf('<', own.from, own.nk, '');
    if (c.entries.has(entry)) {
      count -= 1;
      h1 = (h1 - hash32(entry, 0x811c9dc5)) >>> 0;
      h2 = (h2 - hash32(entry, 0x1b873593)) >>> 0;
    }
  }
  return `c2:${count}:${hex8(h1)}${hex8(h2)}`;
}

/**
 * Deterministic environment of a party: the sorted, distinct list of all relations in `allRelations` that touch it
 * (JSON entries [direction, other party key, normalized text, core role 0|1]). Order of the input does not matter.
 */
export function contextOf(party: PartyKey, allRelations: readonly Relation[]): string[] {
  const memo = newMemo();
  const set = buildIndex(allRelations, memo).get(party)?.entries;
  return set ? [...set].sort() : [];
}

/**
 * Short signature of `contextOf(party, ...)` (entry count plus a 64-bit sum of entry hashes; NOT collision-free in
 * theory, about 2^-64 per change). `exclude` removes the relation being decided (same from, to, text), so a decision
 * never reopens itself.
 */
export function contextSignature(
  party: PartyKey,
  allRelations: readonly Relation[],
  exclude?: { from: PartyKey; to: PartyKey; kind: string },
): string {
  const memo = newMemo();
  const index = buildIndex(allRelations, memo);
  return signatureIn(
    index,
    party,
    exclude && { from: exclude.from, to: exclude.to, nk: normalizeKind(exclude.kind) },
  );
}

/** Null-prototype record (a party key like '__proto__' stays an ordinary key). */
const newContext = (): Record<PartyKey, string> => Object.create(null) as Record<PartyKey, string>;

function contextFor(
  index: ContextIndex,
  parties: readonly PartyKey[],
  own: { from: PartyKey; to: PartyKey; nk: string },
): Record<PartyKey, string> {
  const out = newContext();
  for (const p of parties) out[p] = signatureIn(index, p, own);
  return out;
}

/** Decision check against the current environment; null = fine or not applicable ('relevant' decisions are never touched). */
function contextStatus(
  d: RelevanceDecision,
  index: ContextIndex,
): { why: 'umfeld-geaendert' | 'umfeld-unbekannt'; persons: PartyKey[] } | null {
  if (d.relevance !== 'nicht-relevant') return null;
  const ctx = d.context;
  if (!ctx) return { why: 'umfeld-unbekannt', persons: [...d.dependsOn] };
  // missing or old-format (c1, no role) signature: the environment is unknown, never used silently
  const missing = d.dependsOn.filter(
    (k) => !has(ctx, k) || typeof ctx[k] !== 'string' || isOldSignature(ctx[k]),
  );
  if (missing.length > 0) return { why: 'umfeld-unbekannt', persons: missing };
  const own = { from: d.from, to: d.to, nk: d.kind };
  const changed = d.dependsOn.filter((k) => ctx[k] !== signatureIn(index, k, own));
  return changed.length > 0 ? { why: 'umfeld-geaendert', persons: changed } : null;
}

/* ---------------------------------------------------------------- creating records */

function cleanReason(reason: string | undefined): Result<string | undefined> {
  if (reason === undefined) return ok(undefined);
  if (typeof reason !== 'string' || reason.length > MAX_REASON_LENGTH || hasControl(reason))
    return fail('bad-decision');
  return ok(reason);
}

const validKey = (k: unknown): k is string =>
  typeof k === 'string' && k !== '' && k.length <= MAX_PERSON_KEY_LENGTH && !hasControl(k);

/**
 * Creates a validated decision. Relevant needs `asRole`; a relation with a core role cannot be decided (it is always
 * accepted); a relation of a person to itself is refused. 'nicht-relevant' on a caution text (`isCautionKind`)
 * needs `confirmed = true` (else `needs-confirmation`).
 * `relations` (ALL relations of the current stand, or the `buildContextIndex` of it when many decisions are made on
 * the same stand: without it every call rebuilds the index, linear in the stand per call): a 'nicht-relevant' decision stores the environment signature of
 * every `dependsOn` party (without the decided relation itself); it becomes open again when one of them changes.
 * Without `relations` no environment is stored and the relation is open once ('umfeld-unbekannt') at the next run.
 */
export function decide(
  relation: Relation,
  relevance: Relevance,
  asRole: PersonRole | undefined,
  today: DateKey,
  reason: string | undefined,
  identities: Readonly<Record<PartyKey, PartyIdentity>>,
  dependsOn?: readonly PersonKey[],
  confirmed = false,
  relations?: readonly Relation[] | ContextIndex,
): Result<RelevanceDecision> {
  if (!isDateKey(today)) return fail('bad-date');
  if (!isRecord(relation) || !validKey(relation.from) || !validKey(relation.to))
    return fail('bad-decision');
  if (typeof relation.kind !== 'string') return fail('bad-decision');
  const nk = normalizeKind(relation.kind);
  if (nk === '' || nk.length > MAX_KIND_LENGTH) return fail('bad-decision');
  if (relation.from === relation.to) return fail('bad-decision'); // a person is not related to itself
  if (relation.role !== null || coreRoleOf(relation.kind) !== null) return fail('bad-decision');
  if (relevance !== 'relevant' && relevance !== 'nicht-relevant') return fail('bad-decision');
  if (relevance === 'relevant' ? !isRole(asRole) : asRole !== undefined)
    return fail('bad-decision');
  if (typeof confirmed !== 'boolean') return fail('bad-decision');
  if (relations !== undefined && !isStand(relations)) return fail('bad-decision');
  if (relevance === 'nicht-relevant' && isCautionKind(nk) && !confirmed)
    return fail('needs-confirmation');
  const r = cleanReason(reason);
  if (!r.ok) return r;
  const deps = dependsOn === undefined ? [relation.from, relation.to] : [...dependsOn];
  const unique = [...new Set(deps)];
  if (
    unique.length !== deps.length ||
    unique.length > MAX_DEPENDS_ON ||
    !unique.every(validKey) ||
    !unique.includes(relation.from) ||
    !unique.includes(relation.to)
  )
    return fail('bad-decision');
  const fingerprint = fingerprintOf(relation.kind, unique, identities);
  if (fingerprint === null || fingerprint.length > MAX_FINGERPRINT_LENGTH)
    return fail('bad-decision');
  const context =
    relevance === 'nicht-relevant' && relations !== undefined
      ? contextFor(asIndex(relations), unique, {
          from: relation.from,
          to: relation.to,
          nk,
        })
      : undefined;
  return ok({
    from: relation.from,
    to: relation.to,
    kind: nk,
    relevance,
    ...(relevance === 'relevant' && asRole !== undefined && { asRole }),
    decidedOn: today,
    ...(r.value !== undefined && { reason: r.value }),
    fingerprint,
    ...(confirmed && relevance === 'nicht-relevant' && { confirmed: true }),
    dependsOn: unique,
    ...(context !== undefined && { context }),
  });
}

/** Reason of an acknowledgement: at least 3 letters or digits (a '.' is no reason), at most `MAX_REASON_LENGTH` characters. */
function ackReason(reason: unknown): Result<string> {
  if (typeof reason !== 'string' || hasControl(reason)) return fail('bad-decision');
  if (reason.length > MAX_REASON_LENGTH) return fail('bad-risk-reason');
  if ((reason.match(/[\p{L}\p{N}]/gu) ?? []).length < 3) return fail('bad-decision');
  return ok(reason.trim());
}

/** The rule that hides a relation text and is in force (a caution text only when confirmed); undefined = none. */
function ruleFor(nk: string, rules: readonly KindRule[]): KindRule | undefined {
  const r = rules.find((x) => x.kind === nk && x.relevance === 'nicht-relevant');
  return r && (r.confirmed || !isCautionKind(nk)) ? r : undefined;
}

/**
 * Confirms that a relation hidden by a rule is still not relevant in the CURRENT environment of its two parties.
 * `allRelations` is the whole stand (or its `buildContextIndex`). `rules` must hold a rule in force for the relation
 * text (a caution text only when confirmed): an acknowledgement without a rule would hide the relation the moment a
 * rule is made, so it is refused (`bad-decision`). A core-role relation, a relation to itself, a reason with fewer
 * than 3 letters or digits are refused (`bad-decision`), a reason over `MAX_REASON_LENGTH` characters is
 * `bad-risk-reason`. Store the result with `upsertAcknowledgement` / `mergeAcknowledgements`; it is valid only for
 * exactly this environment, a later change makes the relation open again ('umfeld-geaendert') until acknowledged anew.
 */
export function acknowledge(
  relation: Relation,
  allRelations: readonly Relation[] | ContextIndex,
  today: DateKey,
  reason: string,
  rules: readonly KindRule[],
): Result<Acknowledgement> {
  if (!isStand(allRelations) || !Array.isArray(rules)) return fail('bad-decision');
  const r = ackReason(reason);
  if (!r.ok) return r;
  return acknowledgeWith(relation, asIndex(allRelations), today, r.value, rules);
}

/** `reason` is already validated. */
function acknowledgeWith(
  relation: Relation,
  index: ContextIndex,
  today: DateKey,
  reason: string,
  rules: readonly KindRule[],
): Result<Acknowledgement> {
  if (!isDateKey(today)) return fail('bad-date');
  if (!isRecord(relation) || !validKey(relation.from) || !validKey(relation.to))
    return fail('bad-decision');
  if (typeof relation.kind !== 'string') return fail('bad-decision');
  const nk = normalizeKind(relation.kind);
  if (nk === '' || nk.length > MAX_KIND_LENGTH || relation.from === relation.to)
    return fail('bad-decision');
  if (relation.role !== null || coreRoleOf(relation.kind) !== null) return fail('bad-decision');
  if (ruleFor(nk, rules) === undefined) return fail('bad-decision'); // no rule, nothing to acknowledge
  const context = contextFor(index, [relation.from, relation.to], {
    from: relation.from,
    to: relation.to,
    nk,
  });
  return ok({
    from: relation.from,
    to: relation.to,
    kind: nk,
    context,
    decidedOn: today,
    reason,
  });
}

/** Collective record of a bulk acknowledgement; the caller MUST store it (who confirmed how many relations of which texts, when, why): the decision file can hold it (`acknowledgeLogs`, `appendAcknowledgeLog`), gwg never stores it by itself. */
export interface AcknowledgeLog {
  decidedOn: DateKey;
  reason: string;
  count: number;
  /** Distinct normalized relation texts, sorted. */
  kinds: string[];
}

/**
 * Bulk form of `acknowledge` (first run after the environment rule, or after a rule was added: every rule hit is open
 * until acknowledged once). Acknowledges each of `relations` for the environment given by `allRelations` (stand or
 * index); relations that cannot be acknowledged (core role, relation to itself, bad key, no rule for the text) are
 * returned in `skipped` WITH the reason code. Distinct (from, to, text) only. One pass over `allRelations`. A bad date
 * or a bad reason (same rules as `acknowledge`, too long = `bad-risk-reason`) refuses the whole call. The caller
 * decides WHICH relations (for example the open ones with reason 'umfeld-unbekannt' after the user looked at the list);
 * nothing is acknowledged by itself. `log` is the collective record to store (`count` = acknowledgements made).
 */
export function acknowledgeMany(
  relations: readonly Relation[],
  allRelations: readonly Relation[] | ContextIndex,
  today: DateKey,
  reason: string,
  rules: readonly KindRule[],
): Result<{
  acknowledged: Acknowledgement[];
  skipped: { relation: Relation; reason: Reason }[];
  log: AcknowledgeLog;
}> {
  if (!isStand(allRelations) || !Array.isArray(relations) || !Array.isArray(rules))
    return fail('bad-decision');
  if (!isDateKey(today)) return fail('bad-date');
  const rr = ackReason(reason);
  if (!rr.ok) return rr;
  const index = asIndex(allRelations);
  const acknowledged: Acknowledgement[] = [];
  const skipped: { relation: Relation; reason: Reason }[] = [];
  const seen = new Set<string>();
  for (const r of relations) {
    const a = acknowledgeWith(r, index, today, rr.value, rules);
    if (!a.ok) {
      skipped.push({ relation: r, reason: a.reason });
      continue;
    }
    const key = decisionKey(a.value.from, a.value.to, a.value.kind);
    if (seen.has(key)) continue;
    seen.add(key);
    acknowledged.push(a.value);
  }
  if (acknowledged.length > MAX_ACKNOWLEDGED) return fail('too-large');
  return ok({
    acknowledged,
    skipped,
    log: {
      decidedOn: today,
      reason: rr.value,
      count: acknowledged.length,
      kinds: [...new Set(acknowledged.map((x) => x.kind))].sort(),
    },
  });
}

const logKey = (l: AcknowledgeLog) => JSON.stringify([l.decidedOn, l.reason, l.count, l.kinds]);

function readAcknowledgeLog(v: unknown): Result<AcknowledgeLog> {
  if (!isRecord(v) || !onlyKeys(v, ['decidedOn', 'reason', 'count', 'kinds']))
    return fail('bad-decision');
  const { decidedOn, reason, count, kinds } = v;
  if (!isDateKey(decidedOn)) return fail('bad-date');
  if (typeof reason !== 'string' || reason.trim() === '') return fail('bad-decision');
  const rr = cleanReason(reason);
  if (!rr.ok || rr.value === undefined) return fail('bad-decision');
  if (
    typeof count !== 'number' ||
    !Number.isInteger(count) ||
    count < 0 ||
    count > MAX_ACKNOWLEDGED
  )
    return fail('bad-decision');
  if (!Array.isArray(kinds) || kinds.length > count) return fail('bad-decision');
  for (let i = 0; i < kinds.length; i++) {
    const k: unknown = kinds[i];
    if (typeof k !== 'string' || k === '' || k.length > MAX_KIND_LENGTH)
      return fail('bad-decision');
    if (k !== normalizeKind(k) || coreRoleOf(k) !== null) return fail('bad-decision');
    if (i > 0 && !((kinds[i - 1] as string) < k)) return fail('bad-decision'); // sorted, distinct
  }
  return ok({ decidedOn, reason: rr.value, count, kinds: [...(kinds as string[])] });
}

/**
 * Adds the collective log of `acknowledgeMany` to the stored logs (for the decision file). The log is checked like a
 * file entry (bad = 'bad-decision' / 'bad-date'); an identical log already in the list = 'duplicate-id' (the list is
 * not changed: the same call stored twice); more than `MAX_ACKNOWLEDGE_LOGS` = 'too-large'. Returns a new list.
 */
export function appendAcknowledgeLog(
  logs: readonly AcknowledgeLog[],
  log: AcknowledgeLog,
): Result<AcknowledgeLog[]> {
  if (!Array.isArray(logs)) return fail('bad-decision');
  const r = readAcknowledgeLog(log);
  if (!r.ok) return r;
  const key = logKey(r.value);
  if (logs.some((l) => logKey(l) === key)) return fail('duplicate-id');
  if (logs.length >= MAX_ACKNOWLEDGE_LOGS) return fail('too-large');
  return ok([...logs, r.value]);
}

/**
 * Adds many acknowledgements at once: one entry per (from, to, text), a later one replaces an earlier one (also
 * inside `added`); linear (Map), 50 000 entries well under a second. More than `MAX_ACKNOWLEDGED` = `too-large`.
 */
export function mergeAcknowledgements(
  existing: readonly Acknowledgement[],
  added: readonly Acknowledgement[],
): Result<Acknowledgement[]> {
  const byKey = new Map<string, Acknowledgement>();
  for (const a of existing) byKey.set(decisionKey(a.from, a.to, a.kind), a);
  for (const a of added) byKey.set(decisionKey(a.from, a.to, a.kind), a);
  if (byKey.size > MAX_ACKNOWLEDGED) return fail('too-large');
  return ok([...byKey.values()]);
}

/** Adds an acknowledgement or replaces the one for the same (from, to, text); more than `MAX_ACKNOWLEDGED` = `too-large`. For many at once use `mergeAcknowledgements` (this one is linear PER call). */
export function upsertAcknowledgement(
  list: readonly Acknowledgement[],
  ack: Acknowledgement,
): Result<Acknowledgement[]> {
  return mergeAcknowledgements(list, [ack]);
}

/**
 * Creates a rule "this relation text is not relevant". A text that is a core role is refused (`core-role-rule`);
 * a text on the caution list needs `confirmed` (`needs-confirmation`).
 */
export function makeRule(
  kind: string,
  today: DateKey,
  reason: string | undefined,
  confirmed: boolean,
): Result<KindRule> {
  if (!isDateKey(today)) return fail('bad-date');
  if (typeof kind !== 'string') return fail('bad-decision');
  const nk = normalizeKind(kind);
  if (nk === '' || nk.length > MAX_KIND_LENGTH || typeof confirmed !== 'boolean')
    return fail('bad-decision');
  if (coreRoleOf(kind) !== null) return fail('core-role-rule');
  if (isCautionKind(nk) && !confirmed) return fail('needs-confirmation');
  const r = cleanReason(reason);
  if (!r.ok) return r;
  return ok({
    kind: nk,
    relevance: 'nicht-relevant',
    decidedOn: today,
    ...(r.value !== undefined && { reason: r.value }),
    confirmed,
  });
}

/* ---------------------------------------------------------------- resolving */

/**
 * Sorts every relation into exactly one of accepted / ignored / open (one output entry per input relation).
 * 0. A relation of a person to itself -> open 'selbstbeziehung'; a person whose key is in `ambiguous`
 *    (`buildPersonKeys`) -> open 'mehrdeutige-person'.
 * 1. A core role (relation.role, or the text maps to one) is always accepted.
 * 2. Unknown role: a person missing from `identities` -> open 'unbekannte-person'; then the single decision for
 *    (from, to, text) (only valid with a matching fingerprint, else open 'veraltet'; a 'nicht-relevant' decision on a
 *    caution text without `confirmed` -> open 'unbestaetigt'); a decision of the SAME pair with another text whose own
 *    relation is gone (text changed) -> open 'veraltet'; a stale decision with the same text that shares a person
 *    and has a missing person (person renamed, key changed) -> open 'veraltet'; only then a rule (a caution text
 *    only if confirmed); else open 'unbekannte-rolle'.
 * Without a DATEV id a renamed person cannot be matched to the old decision automatically: the old decision shows
 * up in `stale` and the relation is clarified again. A rule is NEVER applied while a stale 'relevant' decision
 * (whose own relation is gone) carries the same text or shares a person with the relation (also when both persons
 * were renamed at once); a decision for the same text in the opposite direction (pair is unordered) keeps the
 * relation open, too. Such an orphaned decision is removed only by `withdrawDecision` (explicit user action).
 * If a decision key appears twice in the input, the last one counts (the file reader refuses duplicates).
 * A relation with `directionUnclear` is open 'richtung-unklar' before everything else (self relation and ambiguous
 * person keys excepted): never accepted, no decision or rule applies.
 * ENVIRONMENT (Umfeld, `contextOf`): a 'nicht-relevant' decision is only used while the environment of every
 * `dependsOn` party equals the one stored in it (without the decided relation itself); else open
 * 'umfeld-geaendert', without a stored environment (old file) open 'umfeld-unbekannt'; both also appear in `stale`.
 * A rule hit is used only with a matching `Acknowledgement` (`acknowledge`) of exactly the current environment of
 * both parties; none = open 'umfeld-unbekannt', changed = open 'umfeld-geaendert'. 'relevant' decisions and core
 * roles are never touched by the environment. Environments are computed once per call.
 */
export function resolveRelations(
  relations: readonly Relation[],
  identities: Readonly<Record<PartyKey, PartyIdentity>>,
  decisions: readonly RelevanceDecision[],
  rules: readonly KindRule[],
  ambiguous: ReadonlySet<PersonKey> = new Set(),
  acknowledged: readonly Acknowledgement[] = [],
): Resolved {
  const out: Resolved = {
    accepted: [],
    ignored: [],
    open: [],
    ruleCounts: Object.create(null) as Record<string, number>,
    stale: [],
  };
  const memo = newMemo();
  const cautionMemo = new Map<string, boolean>();
  const caution = (nk: string): boolean => {
    let c = cautionMemo.get(nk);
    if (c === undefined) cautionMemo.set(nk, (c = isCautionKind(nk)));
    return c;
  };
  const ctxIndex = buildIndex(relations, memo);
  out.stale = staleDecisions(decisions, identities, memo, ctxIndex);
  const ackByKey = new Map<string, Acknowledgement>();
  for (const a of acknowledged) ackByKey.set(decisionKey(a.from, a.to, a.kind), a);
  const byKey = new Map<string, RelevanceDecision>();
  // pair lookup ignores the direction (unordered pair)
  const pairKey = (a: string, b: string) => JSON.stringify(a < b ? [a, b] : [b, a]);
  const byPair = new Map<string, RelevanceDecision[]>();
  for (const d of decisions) {
    byKey.set(decisionKey(d.from, d.to, d.kind), d);
    const pk = pairKey(d.from, d.to);
    const list = byPair.get(pk);
    if (list) list.push(d);
    else byPair.set(pk, [d]);
  }
  const present = new Set<string>(); // directional: a decision only counts in its own direction
  for (const r of relations) present.add(decisionKey(r.from, r.to, kindOf(r.kind, memo)));
  const staleByKind = new Map<string, RelevanceDecision[]>();
  for (const s of out.stale)
    if (s.why === 'person-fehlt') {
      const list = staleByKind.get(s.decision.kind);
      if (list) list.push(s.decision);
      else staleByKind.set(s.decision.kind, [s.decision]);
    }
  // stale 'relevant' decisions whose own relation is gone: they must never be bypassed by a rule
  const lostRelevant = out.stale
    .map((s) => s.decision)
    .filter((x) => x.relevance === 'relevant' && !present.has(decisionKey(x.from, x.to, x.kind)));
  const byKind = new Map<string, KindRule>();
  for (const r of rules) byKind.set(r.kind, r);

  for (const relation of relations) {
    if (relation.from === relation.to) {
      out.open.push({ relation, reason: 'selbstbeziehung' });
      continue;
    }
    if (ambiguous.has(relation.from) || ambiguous.has(relation.to)) {
      out.open.push({ relation, reason: 'mehrdeutige-person' });
      continue;
    }
    if (relation.directionUnclear === true) {
      // never accepted, never hidden: a core role whose holder is unknown must be looked at by a human
      out.open.push({ relation, reason: 'richtung-unklar' });
      continue;
    }
    const role = relation.role ?? coreRoleOf(relation.kind);
    if (role !== null) {
      out.accepted.push({ relation, role, by: 'rolle' });
      continue;
    }
    if (!has(identities, relation.from) || !has(identities, relation.to)) {
      out.open.push({ relation, reason: 'unbekannte-person' });
      continue;
    }
    const nk = kindOf(relation.kind, memo);
    const d = byKey.get(decisionKey(relation.from, relation.to, nk));
    if (d) {
      const now = fingerprintOf(relation.kind, d.dependsOn, identities, memo);
      if (now === null || now !== d.fingerprint) {
        out.open.push({ relation, reason: 'veraltet' });
      } else if (d.relevance === 'relevant' && d.asRole !== undefined) {
        out.accepted.push({ relation, role: d.asRole, by: 'entscheidung' });
      } else if (d.relevance === 'nicht-relevant') {
        const cs = contextStatus(d, ctxIndex);
        if (caution(nk) && d.confirmed !== true)
          out.open.push({ relation, reason: 'unbestaetigt' });
        else if (cs !== null) out.open.push({ relation, reason: cs.why });
        else out.ignored.push({ relation, by: 'entscheidung', kind: nk });
      } else {
        out.open.push({ relation, reason: 'veraltet' }); // relevant without a role: unusable record
      }
      continue;
    }
    // no decision under this text: a decision of the same pair under a text that no relation carries any more
    const orphan = (byPair.get(pairKey(relation.from, relation.to)) ?? []).some(
      (x) => !present.has(decisionKey(x.from, x.to, x.kind)),
    );
    // a decision for the same text in the OPPOSITE direction is never carried over, nor bypassed by a rule
    const opposite = byKey.has(decisionKey(relation.to, relation.from, nk));
    // a lost 'relevant' decision with the same text or a shared person: clarify again, never hide by rule
    const lost = lostRelevant.some(
      (x) =>
        x.kind === nk ||
        x.from === relation.from ||
        x.from === relation.to ||
        x.to === relation.from ||
        x.to === relation.to,
    );
    // a decision with the same text that lost a person (rename) and shares a person with this relation
    const renamed = (staleByKind.get(nk) ?? []).some(
      (x) =>
        x.from === relation.from ||
        x.from === relation.to ||
        x.to === relation.from ||
        x.to === relation.to,
    );
    if (orphan || renamed || opposite || lost) {
      out.open.push({ relation, reason: 'veraltet' });
      continue;
    }
    const rule = byKind.get(nk);
    if (rule && rule.relevance === 'nicht-relevant' && (rule.confirmed || !caution(nk))) {
      // a rule hit is only used while the user acknowledged exactly this environment of both parties
      const a = ackByKey.get(decisionKey(relation.from, relation.to, nk));
      if (!a) {
        out.open.push({ relation, reason: 'umfeld-unbekannt' });
        continue;
      }
      const own = { from: relation.from, to: relation.to, nk };
      if (
        isRecord(a.context) &&
        (isOldSignature(a.context[relation.from]) || isOldSignature(a.context[relation.to]))
      ) {
        out.open.push({ relation, reason: 'umfeld-unbekannt' }); // old signature format: never used silently
        continue;
      }
      const fits =
        isRecord(a.context) &&
        a.context[relation.from] === signatureIn(ctxIndex, relation.from, own) &&
        a.context[relation.to] === signatureIn(ctxIndex, relation.to, own);
      if (!fits) {
        out.open.push({ relation, reason: 'umfeld-geaendert' });
        continue;
      }
      out.ignored.push({ relation, by: 'regel', kind: nk });
      out.ruleCounts[nk] = (out.ruleCounts[nk] ?? 0) + 1;
      continue;
    }
    out.open.push({ relation, reason: 'unbekannte-rolle' });
  }
  return out;
}

export interface WithdrawLog {
  /** Day of the withdrawal. */
  decidedOn: DateKey;
  reason: string;
  /** The decision that was removed, complete. */
  removed: RelevanceDecision;
}

/**
 * Explicit user action: removes ONE decision (also an orphaned one whose relation vanished in DATEV, which would
 * otherwise keep every new relation of the pair open). `target` is a decision or {from, to, kind} (raw text is
 * normalized). Returns the remaining list and a log entry the caller must store; nothing is removed silently.
 * A reason is mandatory. Unknown target: `bad-decision`.
 */
export function withdrawDecision(
  decisions: readonly RelevanceDecision[],
  target: { from: PersonKey; to: PersonKey; kind: string },
  today: DateKey,
  reason: string,
): Result<{ decisions: RelevanceDecision[]; log: WithdrawLog }> {
  if (!isDateKey(today)) return fail('bad-date');
  if (!isRecord(target) || typeof target.kind !== 'string') return fail('bad-decision');
  if (typeof reason !== 'string' || reason.trim() === '') return fail('bad-decision');
  const r = cleanReason(reason);
  if (!r.ok || r.value === undefined) return fail('bad-decision');
  const nk = normalizeKind(target.kind);
  const idx = decisions.findIndex(
    (d) => d.from === target.from && d.to === target.to && d.kind === nk,
  );
  const removed = decisions[idx];
  if (removed === undefined) return fail('bad-decision');
  return ok({
    decisions: decisions.filter((_, i) => i !== idx),
    log: {
      decidedOn: today,
      reason: r.value,
      removed: {
        ...removed,
        dependsOn: [...removed.dependsOn],
        ...(removed.context !== undefined && { context: { ...removed.context } }),
      },
    },
  });
}

/** Decisions whose fingerprint no longer fits (a person changed or is gone), with the reason and the persons concerned. */
export function staleDecisions(
  decisions: readonly RelevanceDecision[],
  identities: Readonly<Record<PartyKey, PartyIdentity>>,
  memo: Memo = newMemo(),
  context?: ContextIndex | readonly Relation[],
): StaleDecision[] {
  const out: StaleDecision[] = [];
  const ctxIndex =
    context === undefined
      ? null
      : Array.isArray(context)
        ? buildIndex(context, memo)
        : (context as ContextIndex);
  for (const decision of decisions) {
    const missing = decision.dependsOn.filter((k) => !has(identities, k));
    if (missing.length > 0) {
      out.push({ decision, why: 'person-fehlt', persons: missing });
      continue;
    }
    const now = fingerprintOf(decision.kind, decision.dependsOn, identities, memo);
    if (now === decision.fingerprint) {
      const cs = ctxIndex === null ? null : contextStatus(decision, ctxIndex);
      if (cs !== null) out.push({ decision, why: cs.why, persons: cs.persons });
      continue;
    }
    const old = decision.fingerprint.split(';').slice(2);
    const changed = decision.dependsOn.filter((k, i) => {
      const p = identities[k];
      return !p || segmentOf(p, memo) !== old[i];
    });
    out.push({
      decision,
      why: 'geaendert',
      persons: changed.length > 0 ? changed : [...decision.dependsOn],
    });
  }
  return out;
}

/* ---------------------------------------------------------------- serialization */

export interface DecisionRejected {
  section: 'decisions' | 'rules' | 'acknowledged' | 'acknowledgeLogs';
  /** 0-based position in the file's list. */
  index: number;
  reason: Reason;
}

export interface DecisionFile {
  decisions: RelevanceDecision[];
  rules: KindRule[];
  /** Rule-hit acknowledgements; empty for an old file without the field. */
  acknowledged: Acknowledgement[];
  /** Collective logs of bulk acknowledgements; empty for a file without the field. */
  acknowledgeLogs: AcknowledgeLog[];
  /** Entries that could not be read; never dropped silently, the caller must show them. */
  rejected: DecisionRejected[];
}

const sortBy = <T>(list: readonly T[], key: (t: T) => string): T[] =>
  [...list].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));

const sortedContext = (c: Readonly<Record<string, string>>): Record<string, string> => {
  const out = newContext();
  for (const k of Object.keys(c).sort()) out[k] = c[k] as string;
  return out;
};

/**
 * Versioned JSON text {version: 1, decisions, rules[, acknowledged][, acknowledgeLogs]}; deterministic order, only the known fields.
 * Format version stays 1: `context` (per 'nicht-relevant' decision) and `acknowledged` and `acknowledgeLogs` are optional additions, so
 * every old file is still valid; a NEW file is not readable by the old strict reader (it rejects unknown fields).
 */
export function serializeDecisions(
  decisions: readonly RelevanceDecision[],
  rules: readonly KindRule[],
  acknowledged: readonly Acknowledgement[] = [],
  acknowledgeLogs: readonly AcknowledgeLog[] = [],
): string {
  const d = sortBy(decisions, (x) => decisionKey(x.from, x.to, x.kind)).map((x) => ({
    from: x.from,
    to: x.to,
    kind: x.kind,
    relevance: x.relevance,
    ...(x.asRole !== undefined && { asRole: x.asRole }),
    decidedOn: x.decidedOn,
    ...(x.reason !== undefined && { reason: x.reason }),
    fingerprint: x.fingerprint,
    ...(x.confirmed === true && { confirmed: true }),
    dependsOn: [...x.dependsOn],
    ...(x.context !== undefined && { context: sortedContext(x.context) }),
  }));
  const r = sortBy(rules, (x) => x.kind).map((x) => ({
    kind: x.kind,
    relevance: x.relevance,
    decidedOn: x.decidedOn,
    ...(x.reason !== undefined && { reason: x.reason }),
    confirmed: x.confirmed,
  }));
  const a = sortBy(acknowledged, (x) => decisionKey(x.from, x.to, x.kind)).map((x) => ({
    from: x.from,
    to: x.to,
    kind: x.kind,
    context: sortedContext(x.context),
    decidedOn: x.decidedOn,
    reason: x.reason,
  }));
  // order of the file's list is the order of storage (chronological), not sorted
  const l = acknowledgeLogs.map((x) => ({
    decidedOn: x.decidedOn,
    reason: x.reason,
    count: x.count,
    kinds: [...x.kinds],
  }));
  return JSON.stringify(
    {
      version: 1,
      decisions: d,
      rules: r,
      ...(a.length > 0 && { acknowledged: a }),
      ...(l.length > 0 && { acknowledgeLogs: l }),
    },
    null,
    2,
  );
}

const onlyKeys = (o: Record<string, unknown>, allowed: readonly string[]) =>
  Object.keys(o).every((k) => allowed.includes(k));

function readReason(o: Record<string, unknown>): Result<string | undefined> {
  if (!has(o, 'reason') || o.reason === undefined) return ok(undefined);
  return typeof o.reason === 'string' ? cleanReason(o.reason) : fail('bad-decision');
}

function readDecision(v: unknown): Result<RelevanceDecision> {
  if (
    !isRecord(v) ||
    !onlyKeys(v, [
      'from',
      'to',
      'kind',
      'relevance',
      'asRole',
      'decidedOn',
      'reason',
      'fingerprint',
      'confirmed',
      'dependsOn',
      'context',
    ])
  )
    return fail('bad-decision');
  const { from, to, kind, relevance, asRole, decidedOn, fingerprint, dependsOn, confirmed } = v;
  if (confirmed !== undefined && typeof confirmed !== 'boolean') return fail('bad-decision');
  if (!validKey(from) || !validKey(to) || from === to) return fail('bad-decision');
  if (typeof kind !== 'string' || kind === '' || kind.length > MAX_KIND_LENGTH)
    return fail('bad-decision');
  if (kind !== normalizeKind(kind) || coreRoleOf(kind) !== null) return fail('bad-decision');
  if (relevance !== 'relevant' && relevance !== 'nicht-relevant') return fail('bad-decision');
  if (relevance === 'relevant' ? !isRole(asRole) : asRole !== undefined)
    return fail('bad-decision');
  if (!isDateKey(decidedOn)) return fail('bad-date');
  if (
    typeof fingerprint !== 'string' ||
    fingerprint === '' ||
    fingerprint.length > MAX_FINGERPRINT_LENGTH ||
    hasControl(fingerprint)
  )
    return fail('bad-decision');
  if (!Array.isArray(dependsOn) || dependsOn.length === 0 || dependsOn.length > MAX_DEPENDS_ON)
    return fail('bad-decision');
  const deps: string[] = [];
  for (const k of dependsOn as unknown[]) {
    if (!validKey(k) || deps.includes(k)) return fail('bad-decision');
    deps.push(k);
  }
  if (!deps.includes(from) || !deps.includes(to)) return fail('bad-decision');
  const r = readReason(v);
  if (!r.ok) return r;
  let context: Record<PartyKey, string> | undefined;
  if (v.context !== undefined) {
    if (relevance !== 'nicht-relevant') return fail('bad-decision');
    const c = readContext(v.context, deps);
    if (c === null) return fail('bad-decision');
    context = c;
  }
  return ok({
    from,
    to,
    kind,
    relevance,
    ...(relevance === 'relevant' && isRole(asRole) && { asRole }),
    decidedOn,
    ...(r.value !== undefined && { reason: r.value }),
    fingerprint,
    ...(confirmed === true && relevance === 'nicht-relevant' && { confirmed: true }),
    dependsOn: deps,
    ...(context !== undefined && { context }),
  });
}

/** Environment record: exactly one valid signature per expected party, nothing else; null if not. */
function readContext(v: unknown, parties: readonly string[]): Record<PartyKey, string> | null {
  if (!isRecord(v)) return null;
  const keys = Object.keys(v);
  if (keys.length !== parties.length || !parties.every((k) => has(v, k))) return null;
  const out = newContext();
  for (const k of parties) {
    const sig = v[k];
    if (typeof sig !== 'string' || !SIGNATURE.test(sig)) return null;
    out[k] = sig;
  }
  return out;
}

function readAcknowledgement(v: unknown): Result<Acknowledgement> {
  if (!isRecord(v) || !onlyKeys(v, ['from', 'to', 'kind', 'context', 'decidedOn', 'reason']))
    return fail('bad-decision');
  const { from, to, kind, context, decidedOn, reason } = v;
  if (!validKey(from) || !validKey(to) || from === to) return fail('bad-decision');
  if (typeof kind !== 'string' || kind === '' || kind.length > MAX_KIND_LENGTH)
    return fail('bad-decision');
  if (kind !== normalizeKind(kind) || coreRoleOf(kind) !== null) return fail('bad-decision');
  if (!isDateKey(decidedOn)) return fail('bad-date');
  if (typeof reason !== 'string' || reason.trim() === '') return fail('bad-decision');
  const rr = cleanReason(reason);
  if (!rr.ok || rr.value === undefined) return fail('bad-decision');
  const c = readContext(context, [from, to]);
  if (c === null) return fail('bad-decision');
  return ok({ from, to, kind, context: c, decidedOn, reason: rr.value });
}

function readRule(v: unknown): Result<KindRule> {
  if (!isRecord(v) || !onlyKeys(v, ['kind', 'relevance', 'decidedOn', 'reason', 'confirmed']))
    return fail('bad-decision');
  const { kind, relevance, decidedOn, confirmed } = v;
  if (typeof kind !== 'string' || kind === '' || kind.length > MAX_KIND_LENGTH)
    return fail('bad-decision');
  if (kind !== normalizeKind(kind)) return fail('bad-decision');
  if (coreRoleOf(kind) !== null) return fail('core-role-rule');
  if (relevance !== 'nicht-relevant' || typeof confirmed !== 'boolean') return fail('bad-decision');
  if (!isDateKey(decidedOn)) return fail('bad-date');
  const r = readReason(v);
  if (!r.ok) return r;
  return ok({
    kind,
    relevance,
    decidedOn,
    ...(r.value !== undefined && { reason: r.value }),
    confirmed,
  });
}

/**
 * Strict reader of the decision file (a JSON text or the parsed object). The file as a whole must be an object
 * with `version` 1 and the two lists, within the limits (else 'bad-response' / 'too-large'). A single
 * unreadable or duplicate entry goes to `rejected`, the others are kept.
 */
export function parseDecisions(input: unknown): Result<DecisionFile> {
  let data = input;
  if (typeof input === 'string') {
    if (input.length > MAX_DECISION_FILE_CHARS) return fail('too-large');
    try {
      data = JSON.parse(input);
    } catch {
      return fail('bad-response');
    }
  }
  if (
    !isRecord(data) ||
    !onlyKeys(data, ['version', 'decisions', 'rules', 'acknowledged', 'acknowledgeLogs'])
  )
    return fail('bad-response');
  if (data.version !== 1 || !Array.isArray(data.decisions) || !Array.isArray(data.rules))
    return fail('bad-response');
  if (data.acknowledged !== undefined && !Array.isArray(data.acknowledged))
    return fail('bad-response');
  if (data.acknowledgeLogs !== undefined && !Array.isArray(data.acknowledgeLogs))
    return fail('bad-response');
  const acks: unknown[] = Array.isArray(data.acknowledged) ? data.acknowledged : [];
  const logs: unknown[] = Array.isArray(data.acknowledgeLogs) ? data.acknowledgeLogs : [];
  if (
    data.decisions.length > MAX_DECISIONS ||
    data.rules.length > MAX_KIND_RULES ||
    acks.length > MAX_ACKNOWLEDGED ||
    logs.length > MAX_ACKNOWLEDGE_LOGS
  )
    return fail('too-large');
  const out: DecisionFile = {
    decisions: [],
    rules: [],
    acknowledged: [],
    acknowledgeLogs: [],
    rejected: [],
  };
  const seenD = new Set<string>();
  (data.decisions as unknown[]).forEach((v, index) => {
    const r = readDecision(v);
    if (!r.ok) return void out.rejected.push({ section: 'decisions', index, reason: r.reason });
    const key = decisionKey(r.value.from, r.value.to, r.value.kind);
    if (seenD.has(key))
      return void out.rejected.push({ section: 'decisions', index, reason: 'duplicate-id' });
    seenD.add(key);
    out.decisions.push(r.value);
  });
  const seenR = new Set<string>();
  (data.rules as unknown[]).forEach((v, index) => {
    const r = readRule(v);
    if (!r.ok) return void out.rejected.push({ section: 'rules', index, reason: r.reason });
    if (seenR.has(r.value.kind))
      return void out.rejected.push({ section: 'rules', index, reason: 'duplicate-id' });
    seenR.add(r.value.kind);
    out.rules.push(r.value);
  });
  const seenA = new Set<string>();
  acks.forEach((v, index) => {
    const r = readAcknowledgement(v);
    if (!r.ok) return void out.rejected.push({ section: 'acknowledged', index, reason: r.reason });
    const key = decisionKey(r.value.from, r.value.to, r.value.kind);
    if (seenA.has(key))
      return void out.rejected.push({ section: 'acknowledged', index, reason: 'duplicate-id' });
    seenA.add(key);
    out.acknowledged.push(r.value);
  });
  const seenL = new Set<string>();
  logs.forEach((v, index) => {
    const r = readAcknowledgeLog(v);
    if (!r.ok)
      return void out.rejected.push({ section: 'acknowledgeLogs', index, reason: r.reason });
    const key = logKey(r.value);
    if (seenL.has(key))
      return void out.rejected.push({ section: 'acknowledgeLogs', index, reason: 'duplicate-id' });
    seenL.add(key);
    out.acknowledgeLogs.push(r.value);
  });
  return ok(out);
}

/* ---------------------------------------------------------------- chains of companies */

const CHAIN_ROLES: readonly PersonRole[] = ['gesellschafter', 'betriebsinhaber'];

export type AcceptedRelation = Resolved['accepted'][number];
export type OpenRelation = Resolved['open'][number];

export interface PersonBehind {
  key: PartyKey;
  identity: PersonIdentity;
  /** From the start party up to this person; usable as `dependsOn` of a decision. */
  path: PartyKey[];
}

export interface ChainResult {
  /** Natural persons found, one entry each (shortest path), sorted by key. */
  persons: PersonBehind[];
  /** Paths that hit `maxDepth` and were NOT followed further (never cut silently: the caller must show them). */
  truncated: PartyKey[][];
  /** Paths that run back into themselves (A holds B holds A); the repeated party is the last entry. */
  cycles: PartyKey[][];
  /** Parties without an entry in `identities`; their holders are not followed. */
  unknown: PartyKey[];
  /**
   * Parties that point at the start with a chain role in the OPPOSITE direction (`relation.from` = start, role
   * 'gesellschafter'/'betriebsinhaber': the start would hold a role at them). Not empty = suspicion of a wrong
   * direction assumption (never silent: an empty `persons` next to a not empty `reverseHints` is NOT "no owner"); it
   * also appears for a real holding (the start owns another company), then it is only a hint. Sorted, distinct.
   */
  reverseHints: PartyKey[];
  /**
   * Open relations with `directionUnclear` that touch a party the search reached (start, companies on the way, persons
   * found): the source does not say who holds whom there, so the chain was NOT followed through them and may be
   * incomplete. Only filled when `options.open` is given (`unclearChecked`); an empty list without it is NOT a statement.
   * Sorted, distinct.
   */
  unclearLinks: Relation[];
  /** true = `options.open` was given, so an empty `unclearLinks` really means "none". */
  unclearChecked: boolean;
}

const normDepth = (d: unknown): number =>
  typeof d === 'number' && Number.isFinite(d) && d >= 0 ? Math.floor(d) : 0;

/**
 * Finds the natural persons behind a company by following ACCEPTED relations with the role 'gesellschafter' or
 * 'betriebsinhaber' upwards. Direction convention: `relation.from` HOLDS the role in `relation.to` (from is
 * shareholder of to). Breadth first, one shortest path per person; a party is visited once; a loop is reported in
 * `cycles`, more than `maxDepth` (default `MAX_CHAIN_DEPTH`; an invalid value counts as 0) steps in `truncated`.
 * NOT a legal determination of the beneficial owner (no percentage thresholds, no control by other means): it only
 * makes persons findable. A start party that is a person returns itself.
 */
export function naturalPersonsBehind(
  start: PartyKey,
  accepted: readonly AcceptedRelation[],
  identities: Readonly<Record<PartyKey, PartyIdentity>>,
  options: { maxDepth?: number; open?: readonly OpenRelation[] } = {},
): ChainResult {
  const maxDepth = options.maxDepth === undefined ? MAX_CHAIN_DEPTH : normDepth(options.maxDepth);
  const holders = new Map<PartyKey, PartyKey[]>();
  for (const a of accepted) {
    if (!CHAIN_ROLES.includes(a.role)) continue;
    const list = holders.get(a.relation.to);
    if (list) list.push(a.relation.from);
    else holders.set(a.relation.to, [a.relation.from]);
  }
  const out: ChainResult = {
    persons: [],
    truncated: [],
    cycles: [],
    unknown: [],
    reverseHints: [],
    unclearLinks: [],
    unclearChecked: options.open !== undefined,
  };
  const unclear = (visitedParties: ReadonlySet<PartyKey>): Relation[] => {
    const seenLinks = new Map<string, Relation>();
    for (const o of options.open ?? [])
      if (
        o.relation.directionUnclear === true &&
        (visitedParties.has(o.relation.from) || visitedParties.has(o.relation.to))
      )
        seenLinks.set(
          JSON.stringify([o.relation.from, o.relation.to, o.relation.kind]),
          o.relation,
        );
    return [...seenLinks].sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0)).map(([, r]) => r);
  };
  out.reverseHints = [
    ...new Set(
      accepted
        .filter(
          (a) =>
            CHAIN_ROLES.includes(a.role) && a.relation.from === start && a.relation.to !== start,
        )
        .map((a) => a.relation.to),
    ),
  ].sort();
  const identityOf = (k: PartyKey): PartyIdentity | null =>
    has(identities, k) ? (identities[k] ?? null) : null;
  const first = identityOf(start);
  if (first === null) {
    out.unknown.push(start);
    out.unclearLinks = unclear(new Set([start]));
    return out;
  }
  if (!isCompany(first)) {
    out.persons.push({ key: start, identity: first, path: [start] });
    out.reverseHints = []; // a person is its own result, no direction question
    out.unclearLinks = unclear(new Set([start]));
    return out;
  }
  const visited = new Set<PartyKey>([start]);
  let level: PartyKey[][] = [[start]];
  while (level.length > 0) {
    const next: PartyKey[][] = [];
    for (const path of level) {
      const at = path[path.length - 1] as PartyKey;
      const list = [...new Set(holders.get(at) ?? [])].sort();
      for (const h of list) {
        if (path.includes(h)) {
          out.cycles.push([...path, h]);
          continue;
        }
        if (visited.has(h)) continue; // reached on a shorter or equal path already
        if (path.length > maxDepth) {
          out.truncated.push([...path, h]);
          continue;
        }
        visited.add(h);
        const id = identityOf(h);
        if (id === null) out.unknown.push(h);
        else if (isCompany(id)) next.push([...path, h]);
        else out.persons.push({ key: h, identity: id, path: [...path, h] });
      }
    }
    level = next;
  }
  out.persons.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  out.unclearLinks = unclear(visited);
  return out;
}

export interface ScreeningTarget {
  key: PartyKey;
  /** Which similarity to use: person = `nameSimilarity`, gesellschaft = `companyNameSimilarity`. */
  kind: 'person' | 'gesellschaft';
  /** Person: 'firstname surname'; company: its name. */
  name: string;
  /** Company: always null (the date never clears a company automatically). */
  birth: PartialDate;
  /**
   * 'bestaetigt': the party is part of at least one ACCEPTED relation. 'vorlaeufig': known only through OPEN relations
   * (clarification pending); screen it all the same, it may turn out to be relevant.
   */
  status: 'bestaetigt' | 'vorlaeufig';
  /** Reasons of the open relations the party is part of (empty when only accepted); sorted, distinct. */
  openReasons: OpenReason[];
  /** Paths from this party along accepted AND open relations (from -> to) to every party that holds nothing further (the mandate side); at least [key]. */
  paths: PartyKey[][];
  /** A path longer than `maxDepth` was not followed. */
  truncated: boolean;
}

/**
 * The similarity that fits the target: a company is compared with `companyNameSimilarity`, a person with
 * `nameSimilarity` (the form words of a company must not count, the words of a person must). Callers use THIS
 * function instead of choosing by hand. Same NaN contract as both (never compare with `>=`/`<`, only through
 * `classifyMatch`/`classifyMatchAny`).
 */
export function similarityFor(target: ScreeningTarget, listName: string): number {
  return target.kind === 'gesellschaft'
    ? companyNameSimilarity(target.name, listName)
    : nameSimilarity(target.name, listName);
}

export interface NotScreened {
  party: PartyKey;
  /**
   * 'keine-identitaet': no entry in `identities`, so there is no name to check. 'zeile-abgelehnt': the party comes from a
   * source row the import rejected (`ImportResult.unscreened`); `clarify` adds these, `screeningTargets` never does.
   */
  reason: 'keine-identitaet' | 'zeile-abgelehnt' | 'mandat-beendet';
  /** 'zeile-abgelehnt' only: line and source of the rejected row, the reason it was rejected, and the name found in it. */
  line?: number;
  source?: string;
  rowReason?: string;
  identity?: PartyIdentity;
}

export interface ScreeningTargets {
  targets: ScreeningTarget[];
  /** Parties that could NOT be screened (no identity); never silent, the caller must show them. */
  notScreened: NotScreened[];
}

/**
 * Every party that takes part in an accepted OR an open relation, persons AND companies, for the sanctions screening
 * (the lists contain companies, too; screen persons with `nameSimilarity`, companies with `companyNameSimilarity`).
 * Open relations (`Resolved.open`: unknown role, stale, ambiguous person, relation to itself, environment ...) count
 * on purpose, marked 'vorlaeufig': when in doubt screen too much, never too little. Only a party that occurs
 * EXCLUSIVELY in ignored relations (decided / ruled not relevant) is not screened, because the caller does not pass
 * those. No duplicates; sorted by key. A party without identity is in `notScreened`. Match a company with
 * `classifyMatch(similarity, null, listBirth)`: without a birth date the result is never green by date, so a name at
 * or above the possible threshold is yellow at least. A party key that is `ambiguous` stands for several records but has
 * one identity: only that one is screened, the open relation tells the caller to clarify the rest. An open relation
 * with `directionUnclear` counts like any other open one (both parties 'vorlaeufig', reason 'richtung-unklar').
 * `options.provisionalParties`: parties screened although no relation touches them and no mandate is accepted for them
 * yet (`ImportResult.pendingMandateParties`), marked 'vorlaeufig' unless a relation confirms them.
 * `options.alsoParties`: further parties that are screened although no relation touches them (a mandate without any
 * relationship; the clarification input passes every party of the import), marked 'bestaetigt'.
 */
export function screeningTargets(
  accepted: readonly AcceptedRelation[],
  open: readonly OpenRelation[],
  identities: Readonly<Record<PartyKey, PartyIdentity>>,
  options: {
    maxDepth?: number;
    alsoParties?: readonly PartyKey[];
    provisionalParties?: readonly PartyKey[];
  } = {},
): ScreeningTargets {
  const maxDepth = options.maxDepth === undefined ? MAX_CHAIN_DEPTH : normDepth(options.maxDepth);
  const up = new Map<PartyKey, PartyKey[]>(); // from -> its `to` parties
  const all = new Set<PartyKey>();
  const confirmed = new Set<PartyKey>();
  const reasons = new Map<PartyKey, Set<OpenReason>>();
  const edge = (r: Relation) => {
    all.add(r.from);
    all.add(r.to);
    const list = up.get(r.from);
    if (list) list.push(r.to);
    else up.set(r.from, [r.to]);
  };
  for (const a of accepted) {
    edge(a.relation);
    confirmed.add(a.relation.from);
    confirmed.add(a.relation.to);
  }
  for (const o of open) {
    edge(o.relation);
    for (const k of [o.relation.from, o.relation.to]) {
      const set = reasons.get(k) ?? new Set<OpenReason>();
      reasons.set(k, set.add(o.reason));
    }
  }
  // parties that hang on no relation (a mandate without any relationship) are screened, too
  for (const k of options.alsoParties ?? []) {
    all.add(k);
    confirmed.add(k);
  }
  // known only as a pending mandate (its legal form is not classified yet): screened, but provisional
  for (const k of options.provisionalParties ?? []) all.add(k);
  const out: ScreeningTargets = { targets: [], notScreened: [] };
  for (const key of [...all].sort()) {
    const id = has(identities, key) ? identities[key] : undefined;
    if (!id) {
      out.notScreened.push({ party: key, reason: 'keine-identitaet' });
      continue;
    }
    const paths: PartyKey[][] = [];
    let truncated = false;
    const seen = new Set<PartyKey>([key]);
    let level: PartyKey[][] = [[key]];
    while (level.length > 0) {
      const next: PartyKey[][] = [];
      for (const path of level) {
        const at = path[path.length - 1] as PartyKey;
        const targets = [...new Set(up.get(at) ?? [])].sort().filter((t) => !seen.has(t));
        if (!up.has(at) && path.length > 1) paths.push(path);
        for (const t of targets) {
          if (path.length > maxDepth) {
            truncated = true;
            continue;
          }
          seen.add(t);
          next.push([...path, t]);
        }
      }
      level = next;
    }
    const common = {
      key,
      status: confirmed.has(key) ? ('bestaetigt' as const) : ('vorlaeufig' as const),
      openReasons: [...(reasons.get(key) ?? [])].sort(),
      paths: paths.length ? paths : [[key]],
      truncated,
    };
    out.targets.push(
      isCompany(id)
        ? { ...common, kind: 'gesellschaft', name: id.name, birth: null }
        : {
            ...common,
            kind: 'person',
            name: `${id.firstname} ${id.surname}`.trim(),
            birth: id.birth ?? null,
          },
    );
  }
  return out;
}
