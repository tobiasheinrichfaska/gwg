import {
  MAX_CLARIFICATION_KEY_LENGTH,
  MAX_CLARIFICATION_MANDATE_PARTIES,
  MAX_CLARIFICATION_PARTIES,
  MAX_CLARIFICATION_QUESTIONS,
  MAX_CLARIFICATION_RELATIONS,
  MAX_CLARIFICATION_UNSCREENED,
  MAX_FIELD_LENGTH,
  MAX_LEGAL_FORM_QUESTION_EXAMPLES,
  MAX_STATE_PART_CHARS,
  PERSON_ROLE_ALIASES,
} from './config.ts';
import type { ClarificationSource } from './clarification.ts';
import type { ImportResult, ImportSource, LegalFormQuestion, UnscreenedParty } from './import.ts';
import { fail, ok, type DateKey, type PersonRole, type Result } from './model.ts';
import type { PartyIdentity, PartyKey, Relation } from './relations.ts';
import { isDateKey } from './time.ts';

/**
 * The stored relations (round 30, `AppState.clarification`): what an import with a persons file (or worker data) derived, kept so
 * the clarification list still has its relations after the import. Before, the relations were derived again from every import and
 * lost with it. A new import with persons data REPLACES the snapshot as a whole (`applyClarificationSnapshot`); decisions, rules
 * and acknowledgements live in `AppState.decisions`, are NOT part of it and are checked against the new stand by
 * `resolveRelations` (fingerprints, environment).
 */
export type SnapshotSource = 'csv' | 'worker';
export const SNAPSHOT_SOURCES: readonly SnapshotSource[] = ['csv', 'worker'];

export interface ClarificationSnapshot extends ClarificationSource {
  /** Day of the import that made it. */
  importedOn: DateKey;
  source: SnapshotSource;
}

export const SNAPSHOT_VERSION = 1;

/* ---------------------------------------------------------------- helpers */

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const exactKeys = (o: Record<string, unknown>, keys: readonly string[]) =>
  Object.keys(o).length === keys.length && keys.every((k) => Object.hasOwn(o, k));
const onlyKeys = (o: Record<string, unknown>, allowed: readonly string[]) =>
  Object.keys(o).every((k) => allowed.includes(k));
// eslint-disable-next-line no-control-regex
const hasControl = (s: string) => /[\u0000-\u001f\u007f]/.test(s);
const newRecord = <T>(): Record<string, T> => Object.create(null) as Record<string, T>;
const ROLES = Object.keys(PERSON_ROLE_ALIASES) as PersonRole[];
const BIRTH = /^\d{4}(-\d{2}(-\d{2})?)?$/;
const REASON_CODE = /^[a-z][a-z-]{0,59}$/;

const text = (v: unknown, max = MAX_FIELD_LENGTH): v is string =>
  typeof v === 'string' && v.length <= max && !hasControl(v);
const key = (v: unknown): v is string =>
  typeof v === 'string' &&
  v !== '' &&
  v.length <= MAX_CLARIFICATION_KEY_LENGTH &&
  !hasControl(v) &&
  v !== '__proto__';

/* ---------------------------------------------------------------- building */

const sortedRecord = <T>(r: Readonly<Record<string, T>>): Record<string, T> => {
  const out = newRecord<T>();
  for (const k of Object.keys(r).sort()) out[k] = r[k] as T;
  return out;
};

/**
 * The snapshot of an import result (copied, nothing shared with the result). Only the fields the clarification needs. More than
 * a limit of `config.ts` = 'too-large'; a bad day = 'bad-date'. It does NOT judge the content: the strict reader does when the
 * state is saved (`serializeClarification` is read back by `parseClarification` before anything is written).
 */
export function snapshotOf(
  result: ClarificationSource | ImportResult,
  source: SnapshotSource,
  importedOn: DateKey,
): Result<ClarificationSnapshot> {
  if (!isDateKey(importedOn)) return fail('bad-date');
  if (!SNAPSHOT_SOURCES.includes(source)) return fail('bad-response');
  if (
    !isRecord(result) ||
    !Array.isArray(result.relations) ||
    !Array.isArray(result.ambiguous) ||
    !Array.isArray(result.unscreened) ||
    !Array.isArray(result.legalFormQuestions) ||
    !isRecord(result.parties) ||
    !isRecord(result.mandateParties) ||
    !isRecord(result.pendingMandateParties)
  )
    return fail('bad-response');
  if (
    Object.keys(result.parties).length > MAX_CLARIFICATION_PARTIES ||
    result.relations.length > MAX_CLARIFICATION_RELATIONS ||
    Object.keys(result.mandateParties).length > MAX_CLARIFICATION_MANDATE_PARTIES ||
    Object.keys(result.pendingMandateParties).length > MAX_CLARIFICATION_MANDATE_PARTIES ||
    result.ambiguous.length > MAX_CLARIFICATION_PARTIES ||
    result.unscreened.length > MAX_CLARIFICATION_UNSCREENED ||
    result.legalFormQuestions.length > MAX_CLARIFICATION_QUESTIONS
  )
    return fail('too-large');
  return ok({
    importedOn,
    source,
    parties: sortedRecord(
      Object.fromEntries(Object.entries(result.parties).map(([k, v]) => [k, copyIdentity(v)])),
    ),
    mandateParties: sortedRecord(result.mandateParties),
    pendingMandateParties: sortedRecord(result.pendingMandateParties),
    relations: result.relations.map((r) => ({ ...r })),
    ambiguous: [...result.ambiguous],
    legalFormQuestions: result.legalFormQuestions.map((q) => ({
      ...q,
      mandateIds: [...q.mandateIds],
    })),
    unscreened: result.unscreened.map((u) => ({ ...u, identity: copyIdentity(u.identity) })),
  });
}

function copyIdentity(p: PartyIdentity): PartyIdentity {
  return { ...p };
}

/** Numbers of a snapshot (for texts and log entries). */
export interface SnapshotCounts {
  relations: number;
  parties: number;
  mandateParties: number;
  unscreened: number;
  questions: number;
}

export function snapshotCounts(s: ClarificationSnapshot | null): SnapshotCounts {
  return s === null
    ? { relations: 0, parties: 0, mandateParties: 0, unscreened: 0, questions: 0 }
    : {
        relations: s.relations.length,
        parties: Object.keys(s.parties).length,
        mandateParties: Object.keys(s.mandateParties).length,
        unscreened: s.unscreened.length,
        questions: s.legalFormQuestions.length,
      };
}

/* ---------------------------------------------------------------- strict reader */

function readIdentity(v: unknown): PartyIdentity | null {
  if (!isRecord(v)) return null;
  if (v.kind === 'gesellschaft') {
    if (!exactKeys(v, ['kind', 'name', 'legalForm', 'registerNumber'])) return null;
    const { name, legalForm, registerNumber } = v;
    if (!text(name)) return null;
    if (legalForm !== null && !text(legalForm, 200)) return null;
    if (registerNumber !== null && !text(registerNumber, 200)) return null;
    return {
      kind: 'gesellschaft',
      name,
      legalForm: legalForm as string | null,
      registerNumber: registerNumber as string | null,
    };
  }
  if (v.kind !== undefined && v.kind !== 'person') return null;
  if (!onlyKeys(v, ['kind', 'surname', 'firstname', 'birth'])) return null;
  const { surname, firstname, birth } = v;
  if (!text(surname) || !text(firstname)) return null;
  if (birth !== null && !(typeof birth === 'string' && BIRTH.test(birth))) return null;
  if (!Object.hasOwn(v, 'surname') || !Object.hasOwn(v, 'firstname') || !Object.hasOwn(v, 'birth'))
    return null;
  return {
    ...(v.kind === 'person' && { kind: 'person' as const }),
    surname,
    firstname,
    birth: birth as string | null,
  };
}

function readParties(v: unknown): Result<Record<PartyKey, PartyIdentity>> {
  if (!isRecord(v)) return fail('bad-response');
  const keys = Object.keys(v);
  if (keys.length > MAX_CLARIFICATION_PARTIES) return fail('too-large');
  const out = newRecord<PartyIdentity>();
  for (const k of keys) {
    if (!key(k)) return fail('bad-response');
    const id = readIdentity(v[k]);
    if (id === null) return fail('bad-response');
    out[k] = id;
  }
  return ok(out);
}

function readKeyMap(v: unknown): Result<Record<string, PartyKey>> {
  if (!isRecord(v)) return fail('bad-response');
  const keys = Object.keys(v);
  if (keys.length > MAX_CLARIFICATION_MANDATE_PARTIES) return fail('too-large');
  const out = newRecord<PartyKey>();
  for (const k of keys) {
    if (k === '__proto__' || k === '' || !text(k) || !key(v[k])) return fail('bad-response');
    out[k] = v[k];
  }
  return ok(out);
}

function readRelations(v: unknown): Result<Relation[]> {
  if (!Array.isArray(v)) return fail('bad-response');
  if (v.length > MAX_CLARIFICATION_RELATIONS) return fail('too-large');
  const seen = new Set<string>();
  const out: Relation[] = [];
  for (const raw of v as unknown[]) {
    if (!isRecord(raw) || !onlyKeys(raw, ['from', 'to', 'kind', 'role', 'directionUnclear']))
      return fail('bad-response');
    if (!Object.hasOwn(raw, 'role')) return fail('bad-response');
    const { from, to, kind, role, directionUnclear } = raw;
    if (!key(from) || !key(to)) return fail('bad-response');
    if (typeof kind !== 'string' || kind.trim() === '' || !text(kind)) return fail('bad-response');
    if (role !== null && !(typeof role === 'string' && (ROLES as string[]).includes(role)))
      return fail('bad-response');
    if (directionUnclear !== undefined && directionUnclear !== true) return fail('bad-response');
    const id = JSON.stringify([from, to, kind]);
    if (seen.has(id)) return fail('duplicate-id');
    seen.add(id);
    out.push({
      from,
      to,
      kind,
      role: role as PersonRole | null,
      ...(directionUnclear === true && { directionUnclear: true as const }),
    });
  }
  return ok(out);
}

function readStrings(v: unknown): Result<string[]> {
  if (!Array.isArray(v)) return fail('bad-response');
  if (v.length > MAX_CLARIFICATION_PARTIES) return fail('too-large');
  const seen = new Set<string>();
  for (const k of v as unknown[]) {
    if (!key(k) || seen.has(k))
      return fail(typeof k === 'string' && seen.has(k) ? 'duplicate-id' : 'bad-response');
    seen.add(k);
  }
  return ok([...(v as string[])]);
}

function readQuestions(v: unknown): Result<LegalFormQuestion[]> {
  if (!Array.isArray(v)) return fail('bad-response');
  if (v.length > MAX_CLARIFICATION_QUESTIONS) return fail('too-large');
  const out: LegalFormQuestion[] = [];
  for (const q of v as unknown[]) {
    if (!isRecord(q) || !exactKeys(q, ['text', 'count', 'mandateIds'])) return fail('bad-response');
    const { text: t, count, mandateIds } = q;
    if (!text(t)) return fail('bad-response');
    if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 1)
      return fail('bad-response');
    if (
      !Array.isArray(mandateIds) ||
      mandateIds.length > MAX_LEGAL_FORM_QUESTION_EXAMPLES ||
      !mandateIds.every((m: unknown) => m !== '' && text(m))
    )
      return fail('bad-response');
    out.push({ text: t, count, mandateIds: [...(mandateIds as string[])] });
  }
  return ok(out);
}

function readUnscreened(v: unknown): Result<UnscreenedParty[]> {
  if (!Array.isArray(v)) return fail('bad-response');
  if (v.length > MAX_CLARIFICATION_UNSCREENED) return fail('too-large');
  const out: UnscreenedParty[] = [];
  for (const u of v as unknown[]) {
    if (!isRecord(u) || !exactKeys(u, ['line', 'source', 'reason', 'identity']))
      return fail('bad-response');
    const { line, source, reason, identity } = u;
    if (typeof line !== 'number' || !Number.isSafeInteger(line) || line < 0)
      return fail('bad-response');
    if (source !== 'mandates' && source !== 'persons' && source !== 'worker')
      return fail('bad-response');
    if (typeof reason !== 'string' || !REASON_CODE.test(reason)) return fail('bad-response');
    const id = readIdentity(identity);
    if (id === null) return fail('bad-response');
    out.push({
      line,
      source: source as ImportSource,
      reason: reason as UnscreenedParty['reason'],
      identity: id,
    });
  }
  return ok(out);
}

const SNAPSHOT_KEYS = [
  'importedOn',
  'source',
  'parties',
  'mandateParties',
  'pendingMandateParties',
  'relations',
  'ambiguous',
  'legalFormQuestions',
  'unscreened',
] as const;

/**
 * Strict reader of the stored part: exactly {version: 1, snapshot}, snapshot null or exactly the known fields; every list within
 * its limit ('too-large'), every entry in its shape ('bad-response'), no `__proto__`, no repeated relation ('duplicate-id'), no
 * repeated ambiguous key. The party records come back without a prototype.
 */
export function parseClarification(input: unknown): Result<ClarificationSnapshot | null> {
  if (typeof input !== 'string') return fail('bad-response');
  if (input.length > MAX_STATE_PART_CHARS) return fail('too-large');
  let d: unknown;
  try {
    d = JSON.parse(input);
  } catch {
    return fail('bad-response');
  }
  if (!isRecord(d) || !exactKeys(d, ['version', 'snapshot']) || d.version !== SNAPSHOT_VERSION)
    return fail('bad-response');
  if (d.snapshot === null) return ok(null);
  const s = d.snapshot;
  if (!isRecord(s) || !exactKeys(s, SNAPSHOT_KEYS)) return fail('bad-response');
  if (typeof s.importedOn !== 'string' || !isDateKey(s.importedOn)) return fail('bad-date');
  if (s.source !== 'csv' && s.source !== 'worker') return fail('bad-response');
  const parties = readParties(s.parties);
  if (!parties.ok) return parties;
  const mandateParties = readKeyMap(s.mandateParties);
  if (!mandateParties.ok) return mandateParties;
  const pending = readKeyMap(s.pendingMandateParties);
  if (!pending.ok) return pending;
  const relations = readRelations(s.relations);
  if (!relations.ok) return relations;
  const ambiguous = readStrings(s.ambiguous);
  if (!ambiguous.ok) return ambiguous;
  const questions = readQuestions(s.legalFormQuestions);
  if (!questions.ok) return questions;
  const unscreened = readUnscreened(s.unscreened);
  if (!unscreened.ok) return unscreened;
  return ok({
    importedOn: s.importedOn,
    source: s.source,
    parties: parties.value,
    mandateParties: mandateParties.value,
    pendingMandateParties: pending.value,
    relations: relations.value,
    ambiguous: ambiguous.value,
    legalFormQuestions: questions.value,
    unscreened: unscreened.value,
  });
}

/** The part text: deterministic (sorted party keys), only the known fields. `null` = nothing stored yet. */
export function serializeClarification(snapshot: ClarificationSnapshot | null): string {
  if (snapshot === null) return JSON.stringify({ version: SNAPSHOT_VERSION, snapshot: null });
  const identity = (p: PartyIdentity) =>
    p.kind === 'gesellschaft'
      ? { kind: p.kind, name: p.name, legalForm: p.legalForm, registerNumber: p.registerNumber }
      : {
          ...(p.kind === 'person' && { kind: p.kind }),
          surname: p.surname,
          firstname: p.firstname,
          birth: p.birth,
        };
  const parties: Record<string, unknown> = {};
  for (const k of Object.keys(snapshot.parties).sort())
    parties[k] = identity(snapshot.parties[k] as PartyIdentity);
  return JSON.stringify({
    version: SNAPSHOT_VERSION,
    snapshot: {
      importedOn: snapshot.importedOn,
      source: snapshot.source,
      parties,
      mandateParties: sortedRecord(snapshot.mandateParties),
      pendingMandateParties: sortedRecord(snapshot.pendingMandateParties),
      relations: snapshot.relations.map((r) => ({
        from: r.from,
        to: r.to,
        kind: r.kind,
        role: r.role,
        ...(r.directionUnclear === true && { directionUnclear: true }),
      })),
      ambiguous: snapshot.ambiguous,
      legalFormQuestions: snapshot.legalFormQuestions.map((q) => ({
        text: q.text,
        count: q.count,
        mandateIds: q.mandateIds,
      })),
      unscreened: snapshot.unscreened.map((u) => ({
        line: u.line,
        source: u.source,
        reason: u.reason,
        identity: identity(u.identity),
      })),
    },
  });
}
