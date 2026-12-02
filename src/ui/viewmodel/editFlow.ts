// Flow of the mandate edit form and the quick actions of the detail, without React. The rules (fields, status transitions, reason,
// deadlines) are src/logic/edit.ts; this file only turns form values into a patch, asks the logic for a preview and saves through
// the one central save. No clock here: "today" is a parameter or the container's `todayKey`.
import {
  GWG_MANDATE_FIELDS,
  PREVIEW_REASON,
  allowedIdStatusTargets,
  checkEditReason,
  editMandate,
  fail,
  markIdentified,
  markReviewed,
  markRetentionHandled,
  ok,
  previewEdit,
  recordFirstRequest,
  type AppState,
  type DateKey,
  type GwgPatch,
  type IdStatus,
  type Mandate,
  type MandateEdit,
  type RetentionHandled,
  type Reason,
  type Result,
  type SaveInfo,
} from '../../logic/index.ts';
import type { Committer } from './importFlow.ts';

const sameGwg = (a: Mandate, b: Mandate): boolean => GWG_MANDATE_FIELDS.every((f) => a[f] === b[f]);

/** The values of the edit form as the inputs hold them: '' = none (group, dates). */
export interface EditForm {
  riskGroupId: string;
  riskReason: string;
  isPep: boolean;
  idStatus: IdStatus;
  firstRequestOn: string;
  lastCheckOn: string;
  reason: string;
}

export function formOf(m: Mandate): EditForm {
  return {
    riskGroupId: m.riskGroupId ?? '',
    riskReason: m.riskReason,
    isPep: m.isPep,
    idStatus: m.idStatus,
    firstRequestOn: m.firstRequestOn ?? '',
    lastCheckOn: m.lastCheckOn ?? '',
    reason: '',
  };
}

/** Only the fields that differ from the mandate (an untouched form gives an empty patch). */
export function patchOf(m: Mandate, f: EditForm): GwgPatch {
  const patch: GwgPatch = {};
  const group = f.riskGroupId === '' ? null : f.riskGroupId;
  if (group !== m.riskGroupId) patch.riskGroupId = group;
  if (f.riskReason !== m.riskReason) patch.riskReason = f.riskReason;
  if (f.isPep !== m.isPep) patch.isPep = f.isPep;
  if (f.idStatus !== m.idStatus) patch.idStatus = f.idStatus;
  const first = f.firstRequestOn === '' ? null : f.firstRequestOn;
  if (first !== m.firstRequestOn) patch.firstRequestOn = first;
  const last = f.lastCheckOn === '' ? null : f.lastCheckOn;
  if (last !== m.lastCheckOn) patch.lastCheckOn = last;
  return patch;
}

/** The statuses the select offers: the current one first, then every allowed target (table in config.ts). */
export function statusChoices(m: Pick<Mandate, 'idStatus' | 'active'>): IdStatus[] {
  return [m.idStatus, ...allowedIdStatusTargets(m)];
}

export type EditPreview =
  { kind: 'none' } | { kind: 'error'; reason: Reason } | { kind: 'ok'; edit: MandateEdit };

/** Live preview of the form (no reason needed): nothing changed, a refusal with its code, or the effect. */
export function previewOf(
  state: AppState,
  base: Mandate,
  form: EditForm,
  today: DateKey,
): EditPreview {
  const now = state.mandates.find((x) => x.id === base.id);
  if (!now) return { kind: 'error', reason: 'unknown-mandate' };
  if (!sameGwg(now, base)) return { kind: 'error', reason: 'stale-state' };
  const patch = patchOf(base, form);
  if (Object.keys(patch).length === 0) return { kind: 'none' };
  const r = previewEdit(state, base.id, patch, today);
  if (!r.ok) return { kind: 'error', reason: r.reason };
  return r.value.changed ? { kind: 'ok', edit: r.value } : { kind: 'none' };
}

/** Is the reason usable? (the same rule as the logic). */
export const reasonOk = (reason: string): boolean => checkEditReason(reason).ok;

/** May the form be saved? Something changes, the preview is fine, the reason is fine, nothing is saving. */
export const canSave = (p: EditPreview, reason: string, saving: boolean): boolean =>
  p.kind === 'ok' && reasonOk(reason) && !saving;

export interface Saved {
  info: SaveInfo;
  edit: MandateEdit;
}

/**
 * Saves a form. The change is applied to the state that is current when its turn in the save queue comes; when the gwg fields of
 * the mandate are no longer what the form was opened with, it answers 'stale-state' and nothing is saved.
 */
export async function saveEdit(
  committer: Committer,
  base: Mandate,
  patch: GwgPatch,
  reason: string,
): Promise<Result<Saved>> {
  let edit: MandateEdit | null = null;
  const r = await committer.commitChecked((cur) => {
    const now = cur.mandates.find((m) => m.id === base.id);
    if (!now) return fail('unknown-mandate');
    if (!sameGwg(now, base)) return fail('stale-state');
    const e = editMandate(cur, base.id, patch, committer.todayKey(), reason);
    if (!e.ok) return e;
    edit = e.value;
    return ok(e.value.state);
  });
  if (!r.ok) return r;
  return edit === null ? fail('bad-response') : ok({ info: r.value, edit });
}

/* ---------------------------------------------------------------- quick actions */

export const QUICK_KINDS = ['identified', 'firstRequest', 'reviewed'] as const;
export type QuickKind = (typeof QUICK_KINDS)[number];

const QUICK_FN: Record<
  QuickKind,
  (s: AppState, id: string, today: DateKey, reason: string) => Result<MandateEdit>
> = { identified: markIdentified, firstRequest: recordFirstRequest, reviewed: markReviewed };

export type QuickState =
  | { kind: QuickKind; available: true; edit: MandateEdit }
  | { kind: QuickKind; available: false; why: 'already' | Reason };

/** What each quick action would do today (preview with a placeholder reason): possible, already done, or refused with a code. */
export function quickStates(state: AppState, id: string, today: DateKey): QuickState[] {
  return QUICK_KINDS.map((kind): QuickState => {
    const r = QUICK_FN[kind](state, id, today, PREVIEW_REASON);
    if (!r.ok) return { kind, available: false, why: r.reason };
    return r.value.changed
      ? { kind, available: true, edit: r.value }
      : { kind, available: false, why: 'already' };
  });
}

/** Saves a quick action (same queue, same stale check as `saveEdit`). */
export async function saveQuick(
  committer: Committer,
  kind: QuickKind,
  base: Mandate,
  reason: string,
): Promise<Result<Saved>> {
  let edit: MandateEdit | null = null;
  const r = await committer.commitChecked((cur) => {
    const now = cur.mandates.find((m) => m.id === base.id);
    if (!now) return fail('unknown-mandate');
    if (!sameGwg(now, base)) return fail('stale-state');
    const e = QUICK_FN[kind](cur, base.id, committer.todayKey(), reason);
    if (!e.ok) return e;
    if (!e.value.changed) return fail('stale-state');
    edit = e.value;
    return ok(e.value.state);
  });
  if (!r.ok) return r;
  return edit === null ? fail('bad-response') : ok({ info: r.value, edit });
}

/* ---------------------------------------------------------------- retention note */

export interface SavedRetention {
  info: SaveInfo;
  handled: RetentionHandled;
}

/**
 * Saves the note 'deleted/checked outside gwg' for a retention task (same queue as every save). gwg deletes nothing; the note is
 * a log entry. A note that already exists answers 'stale-state' (the stand is not what the task was shown with).
 */
export async function saveRetentionHandled(
  committer: Committer,
  id: string,
  reason: string,
): Promise<Result<SavedRetention>> {
  let handled: RetentionHandled | null = null;
  const r = await committer.commitChecked((cur) => {
    const h = markRetentionHandled(cur, id, committer.todayKey(), reason);
    if (!h.ok) return h;
    if (!h.value.changed) return fail('stale-state');
    handled = h.value;
    return ok(h.value.state);
  });
  if (!r.ok) return r;
  return handled === null ? fail('bad-response') : ok({ info: r.value, handled });
}
