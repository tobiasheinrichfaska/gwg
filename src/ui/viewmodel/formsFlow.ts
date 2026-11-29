// Actions of "Klären > Rechtsformen" without React: preview of the effect and saving through the one central save. The rules are
// src/logic/formActions.ts; no clock here ("today" comes from the committer).
import {
  applyFormAction,
  fail,
  ok,
  previewFormAction,
  type AppState,
  type DateKey,
  type FormAction,
  type FormOutcome,
  type Reason,
  type Result,
  type SaveInfo,
} from '../../logic/index.ts';
import type { Committer } from './importFlow.ts';

export type FormPreview = { ok: true; outcome: FormOutcome } | { ok: false; reason: Reason };

/** What the action would do, without saving (placeholder reason). */
export function previewForm(state: AppState, action: FormAction, today: DateKey): FormPreview {
  const r = previewFormAction(state, action, today);
  return r.ok ? { ok: true, outcome: r.value } : { ok: false, reason: r.reason };
}

export interface FormSaved {
  info: SaveInfo;
  outcome: FormOutcome;
}

/** Saves an action on the state that is current when its turn in the save queue comes; nothing is saved on a refusal. */
export async function saveForm(
  committer: Committer,
  action: FormAction,
  reason: string,
): Promise<Result<FormSaved>> {
  let outcome: FormOutcome | null = null;
  const r = await committer.commitChecked((cur) => {
    const o = applyFormAction(cur, action, committer.todayKey(), reason);
    if (!o.ok) return o;
    outcome = o.value;
    return ok(o.value.state);
  });
  if (!r.ok) return r;
  return outcome === null ? fail('bad-response') : ok({ info: r.value, outcome });
}
