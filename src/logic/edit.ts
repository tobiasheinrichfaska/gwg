import {
  EDIT_REASON_MIN_ALNUM,
  GWG_MANDATE_FIELDS,
  ID_STATUS_NEEDS_FIRST_REQUEST,
  ID_STATUS_NEEDS_INACTIVE,
  ID_STATUS_NEEDS_LAST_CHECK,
  ID_STATUS_REGRESSIONS,
  ID_STATUS_TRANSITIONS,
  DUNNING_ID_STATUSES,
  MAX_AUDIT_AFFECTED_SAMPLE,
  MAX_RISK_GROUPS,
  MAX_RISK_GROUP_ID_LENGTH,
  MAX_RISK_GROUP_NAME_LENGTH,
  REVIEW_INTERVAL_MONTHS,
  RISK_GROUP_ID_PATTERN,
  type DunningStage,
  type GwgMandateField,
} from './config.ts';
import { effectiveLegalForms } from './legalforms.ts';
import {
  fail,
  ok,
  type DateKey,
  type IdStatus,
  type Mandate,
  type Reason,
  type RiskClass,
  type RiskGroup,
  type Result,
} from './model.ts';
import {
  MAX_REASON_LENGTH,
  checkMandate,
  effectiveRiskClass,
  mandateDunningStage,
  nextReviewDate,
  retentionDueFrom,
} from './rules.ts';
import {
  appendAuditLog,
  auditRecordOf,
  recordEntry,
  type AppState,
  type AuditLogEntry,
} from './store.ts';
import { daysBetween, isDateKey } from './time.ts';

/*
 * Editing the fields gwg keeps itself (round 27, decision Tobias): risk group, reason, PEP, identification status, first request and
 * last check. PURE functions on `AppState`: nothing is saved here (the caller saves through the one `commit`), nothing reads the
 * clock ("today" is a parameter), nothing is changed in place. Every change needs a reason and writes ONE log entry
 * ('mandate-edit' / 'risk-groups-edit', the whole record canonical in `data.json`, `auditRecordOf` reads it back). A log that is
 * full ('too-large') refuses the whole change: no partial application.
 *
 * The rules (status transitions, which status needs which date, the minimum reason, the group id syntax) are DATA in config.ts and a
 * STARTING PROPOSAL of the firm's process, not law. The tool decides nothing legally: it records, shows the effect and a human signs off.
 */

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
// eslint-disable-next-line no-control-regex
const hasControl = (s: string) => /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(s);
/** Bidi control characters (embeddings, overrides, isolates, marks): they can make a text read differently from what is stored. */
const hasBidiControl = (s: string) => /[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/.test(s);
/** Invisible format characters (category Cf: zero-width space and joiners, soft hyphen, BOM, ...). */
const FORMAT_CHARS = /\p{Cf}/gu;

const GWG_FIELD_SET: ReadonlySet<string> = new Set(GWG_MANDATE_FIELDS);
const ID_STATUSES = Object.keys(ID_STATUS_TRANSITIONS) as IdStatus[];

/** A patch: only the fields gwg keeps itself (`GWG_MANDATE_FIELDS`). `undefined` = "leave as it is". */
export type GwgPatch = Partial<Pick<Mandate, GwgMandateField>>;
export type EditValue = string | boolean | null;

export interface EditChange {
  field: GwgMandateField;
  before: EditValue;
  after: EditValue;
}

export interface Pair<T> {
  before: T;
  after: T;
}

/** What the change does to the deadlines (same rules as the list: the review date only for an ACTIVE mandate). */
export interface EditEffects {
  riskClass: Pair<RiskClass | null>;
  nextReview: Pair<DateKey | null>;
  dunning: Pair<DunningStage>;
}

/**
 * Hints that are highlighted in the result: 'pep-gesetzt'/'pep-entfernt' (a PEP is always 'hoch'), 'pep-ueberschreibt-gruppe' (the
 * group says less than 'hoch' but the PEP flag wins), 'gruppe-gewechselt', 'rueckschritt' (identification status stepped back),
 * 'ohne-gruppe-kein-termin' (active, reviewed, but no risk class: no review date can be computed).
 */
export const EDIT_NOTE_CODES = [
  'pep-gesetzt',
  'pep-entfernt',
  'pep-ueberschreibt-gruppe',
  'gruppe-gewechselt',
  'rueckschritt',
  'ohne-gruppe-kein-termin',
] as const;
export type EditNoteCode = (typeof EDIT_NOTE_CODES)[number];

export interface MandateEdit {
  /** The new state (the SAME object when nothing changed). `generation` is not raised: `saveState` does that. */
  state: AppState;
  /** The log entry that was appended; null when nothing changed (no entry, nothing to save). */
  entry: AuditLogEntry | null;
  changed: boolean;
  /** The mandate after the change (the stored one when nothing changed). */
  mandate: Mandate;
  changes: EditChange[];
  effects: EditEffects;
  notes: EditNoteCode[];
}

/** The record behind a 'mandate-edit' entry (`data.json`, read back with `auditRecordOf`). */
export interface MandateEditRecord {
  mandateId: string;
  reason: string;
  fields: EditChange[];
  effects: EditEffects;
  notes: EditNoteCode[];
}

/* ---------------------------------------------------------------- reason */

/**
 * A reason: text of at least `EDIT_REASON_MIN_ALNUM` letters or digits (a '.' is no reason), at most `MAX_REASON_LENGTH`
 * characters, no control characters and no bidi control characters (U+202A-202E, U+2066-2069, marks: 'bad-edit-reason'). Other
 * invisible format characters (zero-width space/joiner, soft hyphen, BOM: category Cf) are REMOVED before the checks, so they
 * neither count nor get stored. Returns the cleaned, trimmed text; 'bad-edit-reason' otherwise.
 */
export function checkEditReason(reason: unknown): Result<string> {
  if (typeof reason !== 'string' || hasControl(reason) || hasBidiControl(reason))
    return fail('bad-edit-reason');
  const text = reason.replace(FORMAT_CHARS, '').trim();
  if (text.length > MAX_REASON_LENGTH) return fail('bad-edit-reason');
  if ((text.match(/[\p{L}\p{N}]/gu) ?? []).length < EDIT_REASON_MIN_ALNUM)
    return fail('bad-edit-reason');
  return ok(text);
}

/* ---------------------------------------------------------------- status rules */

/**
 * The identification statuses a mandate may be set to from its current one (the table `ID_STATUS_TRANSITIONS`; an ACTIVE mandate
 * is never 'gekuendigt'). Not including the current status itself (staying is no change).
 */
export function allowedIdStatusTargets(m: Pick<Mandate, 'idStatus' | 'active'>): IdStatus[] {
  const targets = ID_STATUS_TRANSITIONS[m.idStatus] ?? [];
  return targets.filter((t) => !m.active || !ID_STATUS_NEEDS_INACTIVE.includes(t));
}

/** Is the change from `from` to `to` a step back (`ID_STATUS_REGRESSIONS`)? */
export function isStatusRegression(from: IdStatus, to: IdStatus): boolean {
  return ID_STATUS_REGRESSIONS.some(([a, b]) => a === from && b === to);
}

/* ---------------------------------------------------------------- effects */

type Snap = { riskClass: RiskClass | null; nextReview: DateKey | null; dunning: DunningStage };

/** Deadlines of a mandate as the list shows them; a record that cannot be computed (invalid dates) gives nulls and 'keine' instead of throwing. */
function snapOf(m: Mandate, groups: readonly RiskGroup[], today: DateKey): Snap {
  try {
    return {
      riskClass: effectiveRiskClass(m, groups),
      nextReview: m.active ? nextReviewDate(m, groups) : null,
      dunning: mandateDunningStage(m, today),
    };
  } catch {
    return { riskClass: null, nextReview: null, dunning: 'keine' };
  }
}

function effectsOf(
  before: Mandate,
  after: Mandate,
  beforeGroups: readonly RiskGroup[],
  afterGroups: readonly RiskGroup[],
  today: DateKey,
): EditEffects {
  const a = snapOf(before, beforeGroups, today);
  const b = snapOf(after, afterGroups, today);
  return {
    riskClass: { before: a.riskClass, after: b.riskClass },
    nextReview: { before: a.nextReview, after: b.nextReview },
    dunning: { before: a.dunning, after: b.dunning },
  };
}

/* ---------------------------------------------------------------- editMandate */

function findMandate(state: AppState, id: unknown): Result<Mandate> {
  if (typeof id !== 'string') return fail('bad-id');
  const matches = state.mandates.filter((m) => m.id === id);
  if (matches.length === 0) return fail('unknown-mandate');
  if (matches.length > 1) return fail('duplicate-id');
  return ok(matches[0] as Mandate);
}

const stateShapeOk = (state: unknown): state is AppState =>
  isRecord(state) &&
  Array.isArray(state.mandates) &&
  Array.isArray(state.logs) &&
  Array.isArray(state.riskGroups);

/**
 * Changes the gwg fields of ONE mandate. `patch` may hold only the fields of `GWG_MANDATE_FIELDS`; a DATEV field (name, legalForm,
 * active, endedOn, id) or any other key refuses with 'field-not-editable' (never silently ignored). Result in this order:
 *  - 'bad-date' (no valid day), 'bad-response' (state or patch of the wrong shape), 'unknown-mandate', 'duplicate-id' (the number is
 *    stored twice: which one is meant is not guessed);
 *  - NOTHING changes (every value equals the stored one): ok, `changed` false, `entry` null, the same state, no reason needed;
 *  - 'bad-edit-reason' (a change needs a reason, see `checkEditReason`), 'bad-status' (unknown status; 'unvollstaendig' and
 *    'eskalation' need `firstRequestOn`, 'vollstaendig' needs `lastCheckOn`), 'bad-transition' (the table `ID_STATUS_TRANSITIONS`, and
 *    'gekuendigt' only for an inactive mandate), then the codes of `checkMandate` against the state's own groups and legal forms
 *    ('unknown-risk-group', 'bad-date', 'bad-risk-reason', ...), 'bad-date' for a changed `lastCheckOn`/`firstRequestOn` after
 *    `today`, 'too-large' (log full: nothing is applied).
 * On success the result carries the new state, the log entry (kind 'mandate-edit': number, reason, every field before/after, effects,
 * notes), the effects on the deadlines and the highlighted notes (PEP, group change, step back). Pure: the stored state is not touched.
 */
export function editMandate(
  state: AppState,
  id: string,
  patch: GwgPatch,
  today: DateKey,
  reason: string,
): Result<MandateEdit> {
  if (!stateShapeOk(state) || !isRecord(patch)) return fail('bad-response');
  if (!isDateKey(today)) return fail('bad-date');
  for (const k of Object.keys(patch)) if (!GWG_FIELD_SET.has(k)) return fail('field-not-editable');
  const found = findMandate(state, id);
  if (!found.ok) return found;
  const m = found.value;

  const next: Mandate = { ...m };
  for (const f of GWG_MANDATE_FIELDS) {
    const v = (patch as Record<string, unknown>)[f];
    if (v !== undefined) (next as unknown as Record<string, unknown>)[f] = v;
  }
  const changes: EditChange[] = GWG_MANDATE_FIELDS.filter((f) => next[f] !== m[f]).map((f) => ({
    field: f,
    before: m[f],
    after: next[f],
  }));
  const forms = effectiveLegalForms(state.legalFormBook);
  if (changes.length === 0) {
    return ok({
      state,
      entry: null,
      changed: false,
      mandate: m,
      changes,
      effects: effectsOf(m, m, state.riskGroups, state.riskGroups, today),
      notes: [],
    });
  }
  const changedFields = new Set<string>(changes.map((c) => c.field));

  const why = checkEditReason(reason);
  if (!why.ok) return why;

  if (changedFields.has('idStatus')) {
    if (!ID_STATUSES.includes(next.idStatus)) return fail('bad-status');
    if (!allowedIdStatusTargets(m).includes(next.idStatus)) return fail('bad-transition');
  }
  const c = checkMandate(next, state.riskGroups, forms);
  if (!c.ok) return c;
  // status needs its dates: only judged when the status or the date itself is touched (an unrelated change on an old record is not blocked)
  const statusTouched = changedFields.has('idStatus');
  if (
    (statusTouched || changedFields.has('firstRequestOn')) &&
    ID_STATUS_NEEDS_FIRST_REQUEST.includes(next.idStatus) &&
    next.firstRequestOn === null
  )
    return fail('bad-status');
  if (ID_STATUS_NEEDS_LAST_CHECK.includes(next.idStatus) && next.lastCheckOn === null)
    return fail('bad-status');
  const lastCheckJudged =
    changedFields.has('lastCheckOn') ||
    (statusTouched && ID_STATUS_NEEDS_LAST_CHECK.includes(next.idStatus));
  const firstRequestJudged =
    changedFields.has('firstRequestOn') ||
    (statusTouched && ID_STATUS_NEEDS_FIRST_REQUEST.includes(next.idStatus));
  if (lastCheckJudged && next.lastCheckOn !== null && next.lastCheckOn > today)
    return fail('bad-date');
  if (firstRequestJudged && next.firstRequestOn !== null && next.firstRequestOn > today)
    return fail('bad-date');

  const effects = effectsOf(m, next, state.riskGroups, state.riskGroups, today);
  const notes: EditNoteCode[] = [];
  if (changedFields.has('isPep')) notes.push(next.isPep ? 'pep-gesetzt' : 'pep-entfernt');
  const group = state.riskGroups.find((g) => g.id === next.riskGroupId);
  if (
    next.isPep &&
    group !== undefined &&
    group.riskClass !== 'hoch' &&
    (changedFields.has('isPep') || changedFields.has('riskGroupId'))
  )
    notes.push('pep-ueberschreibt-gruppe');
  if (changedFields.has('riskGroupId')) notes.push('gruppe-gewechselt');
  if (changedFields.has('idStatus') && isStatusRegression(m.idStatus, next.idStatus))
    notes.push('rueckschritt');
  if (next.active && next.lastCheckOn !== null && effects.riskClass.after === null)
    notes.push('ohne-gruppe-kein-termin');

  const record: MandateEditRecord = {
    mandateId: m.id,
    reason: why.value,
    fields: changes,
    effects,
    notes,
  };
  const entry = recordEntry(today, 'mandate-edit', 'gwg-Felder geändert', record);
  if (!entry.ok) return entry;
  const logs = appendAuditLog(state.logs, entry.value);
  if (!logs.ok) return logs;
  return ok({
    state: {
      ...state,
      mandates: state.mandates.map((x) => (x === m ? next : x)),
      logs: logs.value,
    },
    entry: logs.value[logs.value.length - 1] as AuditLogEntry,
    changed: true,
    mandate: next,
    changes,
    effects,
    notes,
  });
}

/** The placeholder reason of every preview (never saved). */
export const PREVIEW_REASON = 'Vorschau, nicht gespeichert';

/**
 * The effect of a change WITHOUT a reason yet (for a live preview while the form is filled): the same checks and the same result as
 * `editMandate`, with a placeholder reason; the returned state and entry are not to be saved.
 */
export function previewEdit(
  state: AppState,
  id: string,
  patch: GwgPatch,
  today: DateKey,
): Result<MandateEdit> {
  return editMandate(state, id, patch, today, PREVIEW_REASON);
}

/* ---- the thin comfort functions: a patch for `editMandate`, nothing more */

/** Identification completed today: `idStatus` 'vollstaendig' and `lastCheckOn` = today. */
export function markIdentified(
  state: AppState,
  id: string,
  today: DateKey,
  reason: string,
): Result<MandateEdit> {
  return editMandate(state, id, { idStatus: 'vollstaendig', lastCheckOn: today }, today, reason);
}

/**
 * First request for documents sent today: `firstRequestOn` = today when still empty, `idStatus` 'unvollstaendig' when still 'leer'.
 * Refused ('bad-status') for a mandate whose identification is not open any more (not in `DUNNING_ID_STATUSES`: 'vollstaendig',
 * 'gekuendigt'). Nothing to do (both already set) = no change.
 */
export function recordFirstRequest(
  state: AppState,
  id: string,
  today: DateKey,
  reason: string,
): Result<MandateEdit> {
  if (!stateShapeOk(state)) return fail('bad-response');
  const found = findMandate(state, id);
  if (!found.ok) return found;
  const m = found.value;
  if (!DUNNING_ID_STATUSES.includes(m.idStatus)) return fail('bad-status');
  const patch: GwgPatch = {};
  if (m.firstRequestOn === null) patch.firstRequestOn = today;
  if (m.idStatus === 'leer') patch.idStatus = 'unvollstaendig';
  return editMandate(state, id, patch, today, reason);
}

/** Periodic review done today (`lastCheckOn` = today). Only for an identified mandate ('vollstaendig'); otherwise 'bad-status'. */
export function markReviewed(
  state: AppState,
  id: string,
  today: DateKey,
  reason: string,
): Result<MandateEdit> {
  if (!stateShapeOk(state)) return fail('bad-response');
  const found = findMandate(state, id);
  if (!found.ok) return found;
  if (found.value.idStatus !== 'vollstaendig') return fail('bad-status');
  return editMandate(state, id, { lastCheckOn: today }, today, reason);
}

/* ---------------------------------------------------------------- risk groups */

/** Mandate numbers per risk group id (stored order); only groups that are used have an entry. */
export function riskGroupUsage(state: Pick<AppState, 'mandates'>): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const m of state.mandates) {
    if (m.riskGroupId === null) continue;
    const a = out.get(m.riskGroupId);
    if (a) a.push(m.id);
    else out.set(m.riskGroupId, [m.id]);
  }
  return out;
}

export interface GroupChange {
  id: string;
  kind: 'added' | 'removed' | 'changed';
  before: RiskGroup | null;
  after: RiskGroup | null;
  /** The risk class of the group changed (review dates of its mandates change with it). */
  classChanged: boolean;
}

/** An ACTIVE mandate whose risk class or review date changes with a group edit (PEP mandates stay 'hoch': not listed). */
export interface AffectedMandate {
  id: string;
  groupId: string;
  riskClass: Pair<RiskClass | null>;
  nextReview: Pair<DateKey | null>;
}

export interface GroupInUse {
  groupId: string;
  mandateIds: string[];
}

export interface GroupsEdit {
  state: AppState;
  /** Null when nothing changed. */
  entry: AuditLogEntry | null;
  changed: boolean;
  groups: RiskGroup[];
  changes: GroupChange[];
  /** Whole list (the log entry holds the count and a sample of `MAX_AUDIT_AFFECTED_SAMPLE` numbers). */
  affectedMandates: AffectedMandate[];
}

/** A failed group edit; 'group-in-use' also says which mandates still use the group. */
export type GroupsEditResult =
  { ok: true; value: GroupsEdit } | { ok: false; reason: Reason; inUse?: GroupInUse[] };

/** The record behind a 'risk-groups-edit' entry (`data.json`). */
export interface GroupsEditRecord {
  reason: string;
  groups: {
    id: string;
    kind: GroupChange['kind'];
    before: RiskGroup | null;
    after: RiskGroup | null;
  }[];
  affectedCount: number;
  affectedSample: string[];
}

/**
 * Replaces the list of risk groups (create, rename, change the class, remove); `newGroups` is the WHOLE new list in the wanted order.
 * Refuses (nothing is applied): 'bad-response' (shape), 'bad-date', 'too-large' (more than `MAX_RISK_GROUPS`, or the log is full),
 * 'bad-risk-group' (a group that is not exactly `{id, name, riskClass}`, an id of a NEW group that does not match
 * `RISK_GROUP_ID_PATTERN` ('X-01'), an empty or too long name, a class that is not in `REVIEW_INTERVAL_MONTHS`), 'duplicate-id',
 * 'bad-edit-reason' (every change needs a reason), 'group-in-use' (a group that mandates still use cannot be removed; `inUse` lists
 * the numbers). A class change of a used group changes the review dates of its mandates: `affectedMandates` lists every ACTIVE
 * mandate of it with the class and the next review date before and after. Nothing changes (same groups) = ok, `changed` false, no
 * entry. A change of the ORDER alone is not a change. The default groups are only a starting proposal and can be edited like any other.
 */
export function editRiskGroups(
  state: AppState,
  newGroups: readonly RiskGroup[],
  today: DateKey,
  reason: string,
): GroupsEditResult {
  if (!stateShapeOk(state) || !Array.isArray(newGroups)) return fail('bad-response');
  if (!isDateKey(today)) return fail('bad-date');
  if (newGroups.length > MAX_RISK_GROUPS) return fail('too-large');
  const old = new Map(state.riskGroups.map((g) => [g.id, g]));
  const seen = new Set<string>();
  const cleaned: RiskGroup[] = [];
  for (const g of newGroups as unknown[]) {
    if (!isRecord(g)) return fail('bad-risk-group');
    const keys = Object.keys(g);
    if (keys.length !== 3 || !['id', 'name', 'riskClass'].every((k) => keys.includes(k)))
      return fail('bad-risk-group');
    const { id, name, riskClass } = g;
    if (
      typeof id !== 'string' ||
      id.trim() === '' ||
      id.length > MAX_RISK_GROUP_ID_LENGTH ||
      hasControl(id)
    )
      return fail('bad-risk-group');
    if (!old.has(id) && !RISK_GROUP_ID_PATTERN.test(id)) return fail('bad-risk-group');
    if (typeof name !== 'string' || hasControl(name)) return fail('bad-risk-group');
    const trimmed = name.trim();
    if (trimmed === '' || trimmed.length > MAX_RISK_GROUP_NAME_LENGTH)
      return fail('bad-risk-group');
    if (typeof riskClass !== 'string' || !Object.hasOwn(REVIEW_INTERVAL_MONTHS, riskClass))
      return fail('bad-risk-group');
    if (seen.has(id)) return fail('duplicate-id');
    seen.add(id);
    cleaned.push({ id, name: trimmed, riskClass: riskClass as RiskClass });
  }

  const changes: GroupChange[] = [];
  for (const g of cleaned) {
    const o = old.get(g.id);
    if (!o) changes.push({ id: g.id, kind: 'added', before: null, after: g, classChanged: false });
    else if (o.name !== g.name || o.riskClass !== g.riskClass)
      changes.push({
        id: g.id,
        kind: 'changed',
        before: o,
        after: g,
        classChanged: o.riskClass !== g.riskClass,
      });
  }
  for (const o of state.riskGroups)
    if (!seen.has(o.id))
      changes.push({ id: o.id, kind: 'removed', before: o, after: null, classChanged: false });
  if (changes.length === 0)
    return ok({
      state,
      entry: null,
      changed: false,
      groups: [...state.riskGroups],
      changes,
      affectedMandates: [],
    });

  const why = checkEditReason(reason);
  if (!why.ok) return why;

  const usage = riskGroupUsage(state);
  const inUse: GroupInUse[] = changes
    .filter((c) => c.kind === 'removed' && usage.has(c.id))
    .map((c) => ({ groupId: c.id, mandateIds: usage.get(c.id) as string[] }));
  if (inUse.length > 0) return { ok: false, reason: 'group-in-use', inUse };

  const forms = effectiveLegalForms(state.legalFormBook);
  for (const m of state.mandates) {
    const c = checkMandate(m, cleaned, forms);
    if (!c.ok) return c;
  }

  const changedClass = new Set(changes.filter((c) => c.classChanged).map((c) => c.id));
  const affected: AffectedMandate[] = [];
  if (changedClass.size > 0)
    for (const m of state.mandates) {
      if (!m.active || m.riskGroupId === null || !changedClass.has(m.riskGroupId)) continue;
      const a = snapOf(m, state.riskGroups, today);
      const b = snapOf(m, cleaned, today);
      if (a.riskClass === b.riskClass && a.nextReview === b.nextReview) continue;
      affected.push({
        id: m.id,
        groupId: m.riskGroupId,
        riskClass: { before: a.riskClass, after: b.riskClass },
        nextReview: { before: a.nextReview, after: b.nextReview },
      });
    }

  const record: GroupsEditRecord = {
    reason: why.value,
    groups: changes.map((c) => ({ id: c.id, kind: c.kind, before: c.before, after: c.after })),
    affectedCount: affected.length,
    affectedSample: affected.slice(0, MAX_AUDIT_AFFECTED_SAMPLE).map((a) => a.id),
  };
  const entry = recordEntry(today, 'risk-groups-edit', 'Risikogruppen geändert', record);
  if (!entry.ok) return entry;
  const logs = appendAuditLog(state.logs, entry.value);
  if (!logs.ok) return logs;
  return ok({
    state: { ...state, riskGroups: cleaned, logs: logs.value },
    entry: logs.value[logs.value.length - 1] as AuditLogEntry,
    changed: true,
    groups: cleaned,
    changes,
    affectedMandates: affected,
  });
}

/** Like `editRiskGroups` without a reason yet (live preview); the state and entry returned are not to be saved. */
export function previewRiskGroups(
  state: AppState,
  newGroups: readonly RiskGroup[],
  today: DateKey,
): GroupsEditResult {
  return editRiskGroups(state, newGroups, today, PREVIEW_REASON);
}

/* ---------------------------------------------------------------- retention: "deleted outside gwg" note */

/** The record behind a 'retention-handled' entry (`data.json`, read back with `auditRecordOf`). */
export interface RetentionHandledRecord {
  mandateId: string;
  endedOn: DateKey;
  retentionDue: DateKey;
  handledOn: DateKey;
  reason: string;
}

export interface RetentionHandled {
  /** The new state (the SAME object when the note already exists). `generation` is not raised: `saveState` does that. */
  state: AppState;
  /** The log entry appended; null when the note already existed (nothing to save). */
  entry: AuditLogEntry | null;
  changed: boolean;
  record: RetentionHandledRecord;
}

/** Key of one note in `retentionHandledKeys`: mandate number and retention date (both must match, the end date may change). */
export const retentionKey = (id: string, retentionDue: DateKey): string => `${id}|${retentionDue}`;

/**
 * The notes 'deleted/checked outside gwg' found in the log, as a set of `retentionKey`s. One pass over the log; only entries of kind
 * 'retention-handled' are parsed; entries that do not read back as a note are ignored (they hide nothing). Pure.
 */
export function retentionHandledKeys(logs: readonly AuditLogEntry[]): Set<string> {
  const keys = new Set<string>();
  if (!Array.isArray(logs)) return keys;
  for (const e of logs) {
    if (e?.kind !== 'retention-handled') continue;
    const r = auditRecordOf(e);
    if (!r.ok || !isRecord(r.value)) continue;
    const { mandateId, retentionDue, endedOn } = r.value;
    if (
      typeof mandateId === 'string' &&
      isDateKey(retentionDue) &&
      isDateKey(endedOn) &&
      retentionDueFrom(endedOn) === retentionDue
    )
      keys.add(retentionKey(mandateId, retentionDue));
  }
  return keys;
}

/**
 * Notes that the retention period of an INACTIVE mandate has been dealt with OUTSIDE gwg (data checked and deleted in DATEV and the
 * file storage). gwg deletes nothing and does not remove the mandate: this only writes the log entry 'retention-handled' (number,
 * end date, retention date, day, reason; canonical in `data.json`). The task list then hides the 'Löschfrist' task for exactly this
 * number and this retention date; when an import changes the end date, the task comes back. Results in this order: 'bad-response'
 * (shape), 'bad-date' (today), 'bad-id'/'unknown-mandate'/'duplicate-id', 'bad-end' (the mandate is active or has no valid end
 * date), 'retention-not-reached' (retention date after `today`: nothing to note yet), 'bad-edit-reason' (`checkEditReason`),
 * 'too-large' (log full: nothing applied). A note that already exists for this number and date changes nothing (`changed` false).
 */
export function markRetentionHandled(
  state: AppState,
  id: string,
  today: DateKey,
  reason: string,
): Result<RetentionHandled> {
  if (!stateShapeOk(state)) return fail('bad-response');
  if (!isDateKey(today)) return fail('bad-date');
  const found = findMandate(state, id);
  if (!found.ok) return found;
  const m = found.value;
  const due = m.active === false ? retentionDueFrom(m.endedOn) : null;
  if (due === null || m.endedOn === null) return fail('bad-end');
  if (daysBetween(today, due) > 0) return fail('retention-not-reached');
  const why = checkEditReason(reason);
  if (!why.ok) return why;
  const record: RetentionHandledRecord = {
    mandateId: m.id,
    endedOn: m.endedOn,
    retentionDue: due,
    handledOn: today,
    reason: why.value,
  };
  if (retentionHandledKeys(state.logs).has(retentionKey(m.id, due)))
    return ok({ state, entry: null, changed: false, record });
  const entry = recordEntry(
    today,
    'retention-handled',
    `Löschung außerhalb von gwg vermerkt: Mandat ${m.id}, Löschfrist ab ${due}`,
    record,
  );
  if (!entry.ok) return entry;
  const logs = appendAuditLog(state.logs, entry.value);
  if (!logs.ok) return logs;
  return ok({
    state: { ...state, logs: logs.value },
    entry: logs.value[logs.value.length - 1] as AuditLogEntry,
    changed: true,
    record,
  });
}
