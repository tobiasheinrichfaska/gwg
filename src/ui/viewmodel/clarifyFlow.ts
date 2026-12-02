// Actions of "Klären > Beziehungen" without React: preview of the effect and saving through the one central save. The rules
// (decide, rule, acknowledge, withdraw, reasons, log entries) are src/logic/clarifyActions.ts; no clock here ("today" comes from
// the committer).
import {
  applyClarifyAction,
  checkEditReason,
  fail,
  isCautionKind,
  normalizeKind,
  ok,
  previewClarifyAction,
  type ActionOutcome,
  type AppState,
  type ClarifyAction,
  type ClarifyEffect,
  type DateKey,
  type Reason,
  type Result,
  type SaveInfo,
} from '../../logic/index.ts';
import type { Committer } from './importFlow.ts';
import type { ClarifyView } from './clarifyList.ts';

/** Is the reason usable? (same rule as every other reason in the tool). */
export const reasonOk = (reason: string): boolean => checkEditReason(reason).ok;

/** The text of a rule/decision action that needs the user's explicit confirmation ('nicht relevant' or a rule on a caution text). */
export const needsConfirmation = (action: ClarifyAction): boolean =>
  action.kind === 'rule'
    ? isCautionKind(normalizeKind(action.text))
    : action.kind === 'nicht-relevant'
      ? isCautionKind(normalizeKind(action.relation.kind))
      : false;

export type ActionPreview =
  | { ok: true; effect: ClarifyEffect; removal: ActionOutcome['removal'] }
  | { ok: false; reason: Reason };

/** What the action would do to the stored stand, without saving (placeholder reason). */
export function previewAction(
  state: AppState,
  view: ClarifyView,
  action: ClarifyAction,
  today: DateKey,
): ActionPreview {
  const r = previewClarifyAction(state, action, today, view.clarification);
  return r.ok
    ? { ok: true, effect: r.value.effect, removal: r.value.outcome.removal }
    : { ok: false, reason: r.reason };
}

export interface ActionSaved {
  info: SaveInfo;
  outcome: ActionOutcome;
}

/**
 * Saves an action. It runs on the state that is current when its turn in the save queue comes ('bad-decision' when the relation
 * is no longer decidable there, 'stale-state' is NOT guessed: the logic answers with its own code); nothing is saved on a refusal.
 */
export async function saveAction(
  committer: Committer,
  action: ClarifyAction,
  reason: string,
): Promise<Result<ActionSaved>> {
  let outcome: ActionOutcome | null = null;
  const r = await committer.commitChecked((cur) => {
    const o = applyClarifyAction(cur, action, committer.todayKey(), reason);
    if (!o.ok) return o;
    outcome = o.value;
    return ok(o.value.state);
  });
  if (!r.ok) return r;
  return outcome === null ? fail('bad-response') : ok({ info: r.value, outcome });
}
