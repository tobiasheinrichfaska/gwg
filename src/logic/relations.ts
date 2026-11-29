import {
  MAX_DECISIONS,
  MAX_DEPENDS_ON,
  MAX_FINGERPRINT_LENGTH,
  MAX_IMPORT_CHARS,
  MAX_KIND_LENGTH,
  MAX_KIND_RULES,
  MAX_PERSON_KEY_LENGTH,
  PERSON_ROLE_ALIASES,
  RULE_CAUTION_KINDS,
} from './config.ts';
import { personRoleOf } from './import.ts';
import { fail, ok, type DateKey, type PersonRole, type Reason, type Result } from './model.ts';
import { MAX_REASON_LENGTH } from './rules.ts';
import { normalizeName, type PartialDate } from './sanctions.ts';
import { isDateKey } from './time.ts';

/**
 * Clarification list for relations between persons (UI-free core).
 *
 * The PERSON is the unit, not the mandate: DATEV is centred on the husband, the wife may exist only as a
 * relation. A decision therefore belongs to (person A, person B, relation text) WITHOUT a mandate; the same
 * relation in two mandates is one decision. A relation whose text maps to a core role is always accepted and
 * can never be ignored. Everything else needs a human decision, which goes stale when a person or the text
 * changes (never reused silently, never deleted silently). Nothing here guesses.
 */

/** Stable person identifier: 'datev:<id>' for a worker addressee, else 'name:<surname>|<firstname>|<birth>[|m:<mandate>]'. */
export type PersonKey = string;

export interface PersonIdentity {
  surname: string;
  /** May be empty. */
  firstname: string;
  birth: PartialDate;
}

export interface Relation {
  from: PersonKey;
  to: PersonKey;
  /** DATEV relation text, raw. */
  kind: string;
  /** From `PERSON_ROLE_ALIASES`; null = unknown. */
  role: PersonRole | null;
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
  /** Persons whose data the decision depends on (default [from, to]; for beneficial-owner chains the path persons). */
  dependsOn: PersonKey[];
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

export interface Resolved {
  accepted: { relation: Relation; role: PersonRole; by: 'rolle' | 'entscheidung' }[];
  ignored: { relation: Relation; by: 'entscheidung' | 'regel'; kind: string }[];
  open: { relation: Relation; reason: 'unbekannte-rolle' | 'veraltet' | 'unbekannte-person' }[];
  /** Normalized kind -> number of relations hidden by the rule of that kind (rule hits only). */
  ruleCounts: Record<string, number>;
}

export interface StaleDecision {
  decision: RelevanceDecision;
  /** 'person-fehlt': a person is no longer known; 'geaendert': name, birth date or fingerprint format differ. */
  why: 'person-fehlt' | 'geaendert';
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

const cautionTerms = RULE_CAUTION_KINDS.map(normalizeName).filter((t) => t !== '');
/** Role texts on the caution list: a rule for them needs a confirmation. */
export const isCautionKind = (kind: string): boolean => {
  const n = normalizeKind(kind);
  return cautionTerms.some((t) => n.includes(t));
};

/** Stable key of a person. Without a DATEV id and without a birth date the mandate number is added: two people are never merged. */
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

const segmentOf = (p: PersonIdentity): string =>
  `${normalizeName(String(p.surname))}|${normalizeName(String(p.firstname))}|${p.birth ?? ''}`;

/** Deterministic fingerprint over the relation text and the identity fields of all `dependsOn` persons (in that order); null if one person is unknown. */
export function fingerprintOf(
  kind: string,
  dependsOn: readonly PersonKey[],
  identities: Readonly<Record<PersonKey, PersonIdentity>>,
): string | null {
  const segs: string[] = [];
  for (const k of dependsOn) {
    if (!has(identities, k)) return null;
    const p = identities[k];
    if (!p) return null;
    segs.push(segmentOf(p));
  }
  return ['v1', normalizeKind(kind), ...segs].join(';');
}

const decisionKey = (from: string, to: string, nk: string) => JSON.stringify([from, to, nk]);

/* ---------------------------------------------------------------- creating records */

function cleanReason(reason: string | undefined): Result<string | undefined> {
  if (reason === undefined) return ok(undefined);
  if (typeof reason !== 'string' || reason.length > MAX_REASON_LENGTH || hasControl(reason))
    return fail('bad-decision');
  return ok(reason);
}

const validKey = (k: unknown): k is string =>
  typeof k === 'string' && k !== '' && k.length <= MAX_PERSON_KEY_LENGTH && !hasControl(k);

/** Creates a validated decision. Relevant needs `asRole`; a relation with a core role cannot be decided (it is always accepted). */
export function decide(
  relation: Relation,
  relevance: Relevance,
  asRole: PersonRole | undefined,
  today: DateKey,
  reason: string | undefined,
  identities: Readonly<Record<PersonKey, PersonIdentity>>,
  dependsOn?: readonly PersonKey[],
): Result<RelevanceDecision> {
  if (!isDateKey(today)) return fail('bad-date');
  if (!isRecord(relation) || !validKey(relation.from) || !validKey(relation.to))
    return fail('bad-decision');
  if (typeof relation.kind !== 'string') return fail('bad-decision');
  const nk = normalizeKind(relation.kind);
  if (nk === '' || nk.length > MAX_KIND_LENGTH) return fail('bad-decision');
  if (relation.role !== null || coreRoleOf(relation.kind) !== null) return fail('bad-decision');
  if (relevance !== 'relevant' && relevance !== 'nicht-relevant') return fail('bad-decision');
  if (relevance === 'relevant' ? !isRole(asRole) : asRole !== undefined)
    return fail('bad-decision');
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
  return ok({
    from: relation.from,
    to: relation.to,
    kind: nk,
    relevance,
    ...(relevance === 'relevant' && asRole !== undefined && { asRole }),
    decidedOn: today,
    ...(r.value !== undefined && { reason: r.value }),
    fingerprint,
    dependsOn: unique,
  });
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
 * 1. A core role (relation.role, or the text maps to one) is always accepted.
 * 2. Unknown role: a person missing from `identities` -> open 'unbekannte-person'; then the single decision
 *    (only valid with a matching fingerprint, else open 'veraltet'); then a rule (a caution text only if
 *    confirmed); else open 'unbekannte-rolle'.
 * If a decision key appears twice in the input, the last one counts (the file reader refuses duplicates).
 */
export function resolveRelations(
  relations: readonly Relation[],
  identities: Readonly<Record<PersonKey, PersonIdentity>>,
  decisions: readonly RelevanceDecision[],
  rules: readonly KindRule[],
): Resolved {
  const out: Resolved = { accepted: [], ignored: [], open: [], ruleCounts: {} };
  const byKey = new Map<string, RelevanceDecision>();
  for (const d of decisions) byKey.set(decisionKey(d.from, d.to, d.kind), d);
  const byKind = new Map<string, KindRule>();
  for (const r of rules) byKind.set(r.kind, r);

  for (const relation of relations) {
    const role = relation.role ?? coreRoleOf(relation.kind);
    if (role !== null) {
      out.accepted.push({ relation, role, by: 'rolle' });
      continue;
    }
    if (!has(identities, relation.from) || !has(identities, relation.to)) {
      out.open.push({ relation, reason: 'unbekannte-person' });
      continue;
    }
    const nk = normalizeKind(relation.kind);
    const d = byKey.get(decisionKey(relation.from, relation.to, nk));
    if (d) {
      const now = fingerprintOf(relation.kind, d.dependsOn, identities);
      if (now === null || now !== d.fingerprint) {
        out.open.push({ relation, reason: 'veraltet' });
      } else if (d.relevance === 'relevant' && d.asRole !== undefined) {
        out.accepted.push({ relation, role: d.asRole, by: 'entscheidung' });
      } else if (d.relevance === 'nicht-relevant') {
        out.ignored.push({ relation, by: 'entscheidung', kind: nk });
      } else {
        out.open.push({ relation, reason: 'veraltet' }); // relevant without a role: unusable record
      }
      continue;
    }
    const rule = byKind.get(nk);
    if (rule && rule.relevance === 'nicht-relevant' && (rule.confirmed || !isCautionKind(nk))) {
      out.ignored.push({ relation, by: 'regel', kind: nk });
      out.ruleCounts[nk] = (out.ruleCounts[nk] ?? 0) + 1;
      continue;
    }
    out.open.push({ relation, reason: 'unbekannte-rolle' });
  }
  return out;
}

/** Decisions whose fingerprint no longer fits (a person changed or is gone), with the reason and the persons concerned. */
export function staleDecisions(
  decisions: readonly RelevanceDecision[],
  identities: Readonly<Record<PersonKey, PersonIdentity>>,
): StaleDecision[] {
  const out: StaleDecision[] = [];
  for (const decision of decisions) {
    const missing = decision.dependsOn.filter((k) => !has(identities, k));
    if (missing.length > 0) {
      out.push({ decision, why: 'person-fehlt', persons: missing });
      continue;
    }
    const now = fingerprintOf(decision.kind, decision.dependsOn, identities);
    if (now === decision.fingerprint) continue;
    const old = decision.fingerprint.split(';').slice(2);
    const changed = decision.dependsOn.filter((k, i) => {
      const p = identities[k];
      return !p || segmentOf(p) !== old[i];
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
  section: 'decisions' | 'rules';
  /** 0-based position in the file's list. */
  index: number;
  reason: Reason;
}

export interface DecisionFile {
  decisions: RelevanceDecision[];
  rules: KindRule[];
  /** Entries that could not be read; never dropped silently, the caller must show them. */
  rejected: DecisionRejected[];
}

const sortBy = <T>(list: readonly T[], key: (t: T) => string): T[] =>
  [...list].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));

/** Versioned JSON text {version: 1, decisions, rules}; deterministic order, only the known fields. */
export function serializeDecisions(
  decisions: readonly RelevanceDecision[],
  rules: readonly KindRule[],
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
    dependsOn: [...x.dependsOn],
  }));
  const r = sortBy(rules, (x) => x.kind).map((x) => ({
    kind: x.kind,
    relevance: x.relevance,
    decidedOn: x.decidedOn,
    ...(x.reason !== undefined && { reason: x.reason }),
    confirmed: x.confirmed,
  }));
  return JSON.stringify({ version: 1, decisions: d, rules: r }, null, 2);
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
      'dependsOn',
    ])
  )
    return fail('bad-decision');
  const { from, to, kind, relevance, asRole, decidedOn, fingerprint, dependsOn } = v;
  if (!validKey(from) || !validKey(to)) return fail('bad-decision');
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
  return ok({
    from,
    to,
    kind,
    relevance,
    ...(relevance === 'relevant' && isRole(asRole) && { asRole }),
    decidedOn,
    ...(r.value !== undefined && { reason: r.value }),
    fingerprint,
    dependsOn: deps,
  });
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
    if (input.length > MAX_IMPORT_CHARS) return fail('too-large');
    try {
      data = JSON.parse(input);
    } catch {
      return fail('bad-response');
    }
  }
  if (!isRecord(data) || !onlyKeys(data, ['version', 'decisions', 'rules']))
    return fail('bad-response');
  if (data.version !== 1 || !Array.isArray(data.decisions) || !Array.isArray(data.rules))
    return fail('bad-response');
  if (data.decisions.length > MAX_DECISIONS || data.rules.length > MAX_KIND_RULES)
    return fail('too-large');
  const out: DecisionFile = { decisions: [], rules: [], rejected: [] };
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
  return ok(out);
}
