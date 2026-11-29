// Action of "Klären > Offene Fälle" without React: "as done" through the one central save. The rule is `dismissIssue` in src/logic/merge.ts.
import {
  dismissIssue,
  fail,
  ok,
  type IssueDismissal,
  type MergeIssueKind,
  type Result,
  type SaveInfo,
} from '../../logic/index.ts';
import type { Committer } from './importFlow.ts';

export interface DismissSaved {
  info: SaveInfo;
  dismissal: IssueDismissal;
}

/** Saves the note on the state that is current when its turn comes ('bad-id' when a merge has meanwhile solved the issue). */
export async function saveDismiss(
  committer: Committer,
  number: string,
  kind: MergeIssueKind,
  reason: string,
): Promise<Result<DismissSaved>> {
  let dismissal: IssueDismissal | null = null;
  const r = await committer.commitChecked((cur) => {
    const d = dismissIssue(cur, number, kind, committer.todayKey(), reason);
    if (!d.ok) return d;
    dismissal = d.value;
    return ok(d.value.state);
  });
  if (!r.ok) return r;
  return dismissal === null ? fail('bad-response') : ok({ info: r.value, dismissal });
}
