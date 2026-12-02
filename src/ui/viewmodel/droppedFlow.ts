// Action of "Klären > Prüfziele" without React: "Als ausgeschieden bestätigen" through the one central save. The rule is `dismissDropped` in
// src/logic/dropped.ts (reason required, one log entry, 'too-large' without partial application).
import {
  dismissDropped,
  fail,
  ok,
  type DroppedDismissal,
  type PartyKey,
  type Result,
  type SaveInfo,
} from '../../logic/index.ts';
import type { Committer } from './importFlow.ts';

export interface DropSaved {
  info: SaveInfo;
  dismissal: DroppedDismissal;
}

/** Saves the confirmation on the state that is current when its turn comes ('bad-id' when an import has meanwhile shown the party again). */
export async function saveDropDismiss(
  committer: Committer,
  party: PartyKey,
  reason: string,
): Promise<Result<DropSaved>> {
  let dismissal: DroppedDismissal | null = null;
  const r = await committer.commitChecked((cur) => {
    const d = dismissDropped(cur, party, committer.todayKey(), reason);
    if (!d.ok) return d;
    dismissal = d.value;
    return ok(d.value.state);
  });
  if (!r.ok) return r;
  return dismissal === null ? fail('bad-response') : ok({ info: r.value, dismissal });
}
