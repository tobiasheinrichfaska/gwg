import { AUDIT_CHECKLIST_IDS, DEFAULT_RISK_GROUPS } from './config.ts';
import {
  fail,
  ok,
  type AppData,
  type IdStatus,
  type LogEntry,
  type Mandate,
  type Person,
  type PersonRole,
  type Result,
  type RiskClass,
  type RiskGroup,
  type SanctionCheck,
} from './model.ts';
import { checkMandate } from './rules.ts';
import { daysInMonth, isDateKey } from './time.ts';

export const MAX_TEXT_LENGTH = 200;
/** Log texts may be longer than names. */
export const MAX_LOG_TEXT_LENGTH = 2000;

const PERSON_ROLES: readonly PersonRole[] = [
  'wirtschaftlich-berechtigter',
  'gesellschafter',
  'gesetzlicher-vertreter',
  'inhaber',
  'sonstige',
];
const ID_STATUSES: readonly IdStatus[] = [
  'leer',
  'unvollstaendig',
  'vollstaendig',
  'eskalation',
  'gekuendigt',
];
const RISK_CLASSES: readonly RiskClass[] = ['niedrig', 'normal', 'hoch'];
const SANCTION_CLASSES = ['gruen', 'gelb', 'rot'] as const;
const SANCTION_DECISIONS = ['offen', 'ausgeschlossen', 'bestaetigt'] as const;

// eslint-disable-next-line no-control-regex
const CONTROL_RE = /[\u0000-\u001f\u007f]/;
const BIRTH_RE = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/;

export function emptyAppData(): AppData {
  return {
    version: 1,
    mandates: [],
    persons: [],
    groups: DEFAULT_RISK_GROUPS.map((g) => ({ ...g })),
    sanctionChecks: [],
    log: [],
    auditsClosed: {},
  };
}

function cleanText(s: string, max = MAX_TEXT_LENGTH): boolean {
  return s.length <= max && !CONTROL_RE.test(s);
}

function validBirth(b: string): boolean {
  const m = BIRTH_RE.exec(b);
  if (!m) return false;
  const y = Number(m[1]);
  if (y < 1000 || y > 2200) return false;
  if (m[2] === undefined) return true;
  const mo = Number(m[2]);
  if (mo < 1 || mo > 12) return false;
  if (m[3] === undefined) return true;
  const d = Number(m[3]);
  return d >= 1 && d <= daysInMonth(y, mo);
}

export function checkPerson(p: Person): Result<Person> {
  if (p.id.trim() === '' || p.mandateId.trim() === '') return fail('bad-person');
  if (p.lastName.trim() === '' && p.firstName.trim() === '') return fail('bad-person');
  if (!PERSON_ROLES.includes(p.role)) return fail('bad-person');
  if (p.birth !== null && !validBirth(p.birth)) return fail('bad-person');
  for (const t of [p.id, p.mandateId, p.lastName, p.firstName, p.birthPlace, p.nationality]) {
    if (!cleanText(t)) return fail('bad-person');
  }
  return ok(p);
}

// ---- untrusted-input helpers -------------------------------------------------------------------

type Rec = Record<string, unknown>;

/**
 * Plain object (JSON.parse output) whose own keys are exactly `keys`. Extra keys are REJECTED, not
 * stripped: a backup with unknown keys comes from a different/newer version or was tampered with, and
 * silently dropping data on a later save would lose it. This also rejects `__proto__`, `constructor`
 * and `prototype` as keys, since none of them is ever an allowed key.
 */
function exact(v: unknown, keys: readonly string[], optional: readonly string[] = []): Rec | null {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return null;
  const proto = Object.getPrototypeOf(v) as unknown;
  if (proto !== Object.prototype && proto !== null) return null;
  const own = Object.getOwnPropertyNames(v);
  for (const k of keys) if (!Object.prototype.hasOwnProperty.call(v, k)) return null;
  if (own.some((k) => !keys.includes(k) && !optional.includes(k))) return null;
  return v as Rec;
}

const isStr = (v: unknown): v is string => typeof v === 'string';
const isStrOrNull = (v: unknown): v is string | null => v === null || typeof v === 'string';
const isDateOrNull = (v: unknown): v is string | null => v === null || isDateKey(v);

function toMandate(v: unknown): Mandate | null {
  const r = exact(v, [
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
  ]);
  if (!r) return null;
  const { id, name, legalForm, active, idStatus, riskGroupId, riskReason, isPep } = r;
  const { firstRequestOn, lastCheckOn, endedOn } = r;
  if (!isStr(id) || !isStr(name) || !isStr(legalForm) || !isStr(riskReason)) return null;
  if (typeof active !== 'boolean' || typeof isPep !== 'boolean') return null;
  if (!isStr(idStatus) || !ID_STATUSES.includes(idStatus as IdStatus)) return null;
  if (!isStrOrNull(riskGroupId)) return null;
  if (!isDateOrNull(firstRequestOn) || !isDateOrNull(lastCheckOn) || !isDateOrNull(endedOn)) {
    return null;
  }
  if (!cleanText(id) || !cleanText(name) || !cleanText(legalForm)) return null;
  return {
    id,
    name,
    legalForm,
    active,
    idStatus: idStatus as IdStatus,
    riskGroupId,
    riskReason,
    isPep,
    firstRequestOn,
    lastCheckOn,
    endedOn,
  };
}

function toPerson(v: unknown): Person | null {
  const r = exact(v, [
    'id',
    'mandateId',
    'role',
    'lastName',
    'firstName',
    'birth',
    'birthPlace',
    'nationality',
  ]);
  if (!r) return null;
  const { id, mandateId, role, lastName, firstName, birth, birthPlace, nationality } = r;
  if (!isStr(id) || !isStr(mandateId) || !isStr(role) || !isStr(lastName) || !isStr(firstName)) {
    return null;
  }
  if (!isStrOrNull(birth) || !isStr(birthPlace) || !isStr(nationality)) return null;
  return {
    id,
    mandateId,
    role: role as PersonRole,
    lastName,
    firstName,
    birth,
    birthPlace,
    nationality,
  };
}

function toGroup(v: unknown): RiskGroup | null {
  const r = exact(v, ['id', 'name', 'riskClass']);
  if (!r) return null;
  const { id, name, riskClass } = r;
  if (!isStr(id) || !isStr(name) || !isStr(riskClass)) return null;
  if (id.trim() === '' || !cleanText(id) || !cleanText(name)) return null;
  if (!RISK_CLASSES.includes(riskClass as RiskClass)) return null;
  return { id, name, riskClass: riskClass as RiskClass };
}

function toSanctionCheck(v: unknown): SanctionCheck | null {
  const r = exact(v, [
    'personId',
    'checkedOn',
    'listDate',
    'entryId',
    'entryName',
    'similarity',
    'result',
    'decision',
    'reason',
  ]);
  if (!r) return null;
  const { personId, checkedOn, listDate, entryId, entryName, similarity, result, decision } = r;
  const { reason } = r;
  if (!isStr(personId) || !isDateKey(checkedOn) || !isDateOrNull(listDate)) return null;
  if (!isStrOrNull(entryId) || !isStr(entryName) || !isStr(reason)) return null;
  if (typeof similarity !== 'number' || !Number.isFinite(similarity)) return null;
  if (similarity < 0 || similarity > 1) return null;
  if (!SANCTION_CLASSES.includes(result as (typeof SANCTION_CLASSES)[number])) return null;
  if (!SANCTION_DECISIONS.includes(decision as (typeof SANCTION_DECISIONS)[number])) return null;
  if (!cleanText(entryName) || !cleanText(reason, 500)) return null;
  return {
    personId,
    checkedOn,
    listDate,
    entryId,
    entryName,
    similarity,
    result: result as SanctionCheck['result'],
    decision: decision as SanctionCheck['decision'],
    reason,
  };
}

const ISO_TS_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;

function toLogEntry(v: unknown): LogEntry | null {
  const r = exact(v, ['at', 'mandateId', 'kind', 'text']);
  if (!r) return null;
  const { at, mandateId, kind, text } = r;
  if (!isStr(at) || !ISO_TS_RE.test(at) || Number.isNaN(Date.parse(at))) return null;
  if (!isStrOrNull(mandateId) || !isStr(kind) || !isStr(text)) return null;
  if (kind.trim() === '' || !cleanText(kind) || text.length > MAX_LOG_TEXT_LENGTH) return null;
  return { at, mandateId, kind, text };
}

/** Maps every element of `raw` with `fn`; null if raw is no array or any element is invalid. */
function mapAll<T>(raw: unknown, fn: (v: unknown) => T | null): T[] | null {
  if (!Array.isArray(raw)) return null;
  const out: T[] = [];
  for (const item of raw as unknown[]) {
    const v = fn(item);
    if (v === null) return null;
    out.push(v);
  }
  return out;
}

/**
 * Deep validation of untrusted JSON (backup file, vault content). Strict: every object must have exactly
 * the known keys (extra keys are rejected, see `exact`). Returns a fresh object sharing nothing with the
 * input. Any problem yields 'bad-backup'.
 */
export function validateAppData(raw: unknown): Result<AppData> {
  const root = exact(
    raw,
    ['version', 'mandates', 'persons', 'groups', 'sanctionChecks', 'log', 'auditsClosed'],
    ['auditTicks'],
  );
  if (!root || root.version !== 1) return fail('bad-backup');

  const groups = mapAll(root.groups, toGroup);
  const mandates = mapAll(root.mandates, toMandate);
  const persons = mapAll(root.persons, toPerson);
  const sanctionChecks = mapAll(root.sanctionChecks, toSanctionCheck);
  const log = mapAll(root.log, toLogEntry);
  if (!groups || !mandates || !persons || !sanctionChecks || !log) return fail('bad-backup');

  if (new Set(groups.map((g) => g.id)).size !== groups.length) return fail('bad-backup');

  const mandateIds = new Set<string>();
  for (const m of mandates) {
    if (mandateIds.has(m.id) || !checkMandate(m, groups).ok) return fail('bad-backup');
    mandateIds.add(m.id);
  }

  const personIds = new Set<string>();
  for (const p of persons) {
    if (personIds.has(p.id) || !checkPerson(p).ok || !mandateIds.has(p.mandateId)) {
      return fail('bad-backup');
    }
    personIds.add(p.id);
  }

  for (const s of sanctionChecks) if (!personIds.has(s.personId)) return fail('bad-backup');
  for (const l of log)
    if (l.mandateId !== null && !mandateIds.has(l.mandateId)) return fail('bad-backup');

  const closedRaw = root.auditsClosed;
  if (
    typeof closedRaw !== 'object' ||
    closedRaw === null ||
    Array.isArray(closedRaw) ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(closedRaw) as object | null)
  ) {
    return fail('bad-backup');
  }
  const auditsClosed: Record<string, string> = {};
  for (const key of Object.getOwnPropertyNames(closedRaw)) {
    const day = (closedRaw as Rec)[key];
    if (!/^\d{4}$/.test(key) || !isDateKey(day)) return fail('bad-backup');
    auditsClosed[key] = day;
  }

  const out: AppData = { version: 1, mandates, persons, groups, sanctionChecks, log, auditsClosed };
  if (root.auditTicks !== undefined) {
    const raw = root.auditTicks;
    if (
      typeof raw !== 'object' ||
      raw === null ||
      Array.isArray(raw) ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(raw) as object | null)
    ) {
      return fail('bad-backup');
    }
    const ticks: Record<string, string[]> = {};
    for (const key of Object.getOwnPropertyNames(raw)) {
      const ids = (raw as Rec)[key];
      if (!/^\d{4}$/.test(key) || !Array.isArray(ids)) return fail('bad-backup');
      if (!ids.every((i) => typeof i === 'string' && AUDIT_CHECKLIST_IDS.includes(i))) {
        return fail('bad-backup');
      }
      if (new Set(ids).size !== ids.length) return fail('bad-backup');
      ticks[key] = [...(ids as string[])];
    }
    out.auditTicks = ticks;
  }
  return ok(out);
}
