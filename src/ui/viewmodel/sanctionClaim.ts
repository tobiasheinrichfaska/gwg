// "Keine Treffer" is a PROMISE ("the run was complete, the list is there and every party was compared"). This file decides, as a pure function, whether the
// promise may stand NOW, not only when the run finished: a party that was added or changed after the run, a list that was replaced or has become old,
// a list without a date, a party that cannot be compared or screened, or a run that was not recorded all take it away, and the page then names the
// concrete reason with its number instead.
import {
  listIsOld,
  sanctionStatus,
  sanctionTargetsOf,
  type AppState,
  type DateKey,
  type RunResult,
} from '../../logic/index.ts';

export type ClaimBlockerCode =
  | 'no-targets'
  | 'incomplete'
  | 'hits'
  | 'list-missing'
  | 'list-not-loaded'
  | 'list-changed'
  | 'list-unknown-date'
  | 'list-old'
  | 'not-recorded'
  | 'no-run'
  | 'new-or-changed'
  | 'not-comparable'
  | 'not-screened';

export interface ClaimBlocker {
  code: ClaimBlockerCode;
  /** The number the text names (parties, or 1 for a fact about the list or the run). */
  count: number;
}

export interface ClaimInput {
  state: AppState;
  today: DateKey;
  /** The result of the run shown on the page (memory of the page). */
  result: RunResult | null;
  /** Hash of the list the shown result was made with, and whether that run was recorded in the state. */
  resultListHash: string | null;
  recorded: boolean;
  /** Hash of the list loaded in memory (null = not loaded). */
  loadedHash: string | null;
}

export interface ClaimOutcome {
  claim: boolean;
  blockers: ClaimBlocker[];
}

/**
 * The claim "Keine Treffer: vollständig, Liste vorhanden, alle verglichen" holds only when ALL of these are true: a complete run without hits that is
 * recorded as the last run of the state; the list is stored, loaded and unchanged since the run (hash), has a date of its own and is not older than
 * `SANCTION_LIST_MAX_AGE_DAYS`; EVERY current party is 'geprüft' by `sanctionStatus` (none new, none changed, none outdated); no party with an
 * incomparable name and none that could not be made a screening target.
 */
export function claimOutcome(i: ClaimInput): ClaimOutcome {
  const b: ClaimBlocker[] = [];
  const add = (code: ClaimBlockerCode, count = 1) => {
    if (count > 0 && !b.some((x) => x.code === code)) b.push({ code, count });
  };
  const s = i.state.sanctions;
  const t = sanctionTargetsOf(i.state);
  if (i.result === null) add('no-run');
  else {
    if (!i.result.complete) add('incomplete');
    if (i.result.hits.length > 0) add('hits', i.result.hits.length);
    add('not-comparable', i.result.counts.notComparable);
  }
  add('not-screened', t.notScreened);
  if (t.targets.length === 0) add('no-targets');
  if (s.list === null) add('list-missing');
  else {
    if (i.loadedHash === null) add('list-not-loaded');
    if (
      (i.loadedHash !== null && i.loadedHash !== s.list.hash) ||
      (i.resultListHash !== null && i.resultListHash !== s.list.hash) ||
      (s.lastRun !== null && s.lastRun.listHash !== s.list.hash)
    )
      add('list-changed');
    if (s.list.listDate === null) add('list-unknown-date');
  }
  if (i.result !== null && i.result.complete && (!i.recorded || s.lastRun === null))
    add('not-recorded');
  if (s.list !== null) {
    const status = sanctionStatus(i.state, t.targets, i.today);
    let fresh = 0;
    let noRun = false;
    let otherList = false;
    for (const f of status.values()) {
      if (f.status === 'geprueft') continue;
      if (f.reason === 'neu-oder-geaendert') fresh++;
      else if (f.reason === 'kein-lauf') noRun = true;
      else if (f.reason === 'andere-liste') otherList = true;
    }
    add('new-or-changed', fresh);
    if (noRun) add('no-run');
    if (otherList) add('list-changed');
    if (listIsOld(s.list, i.today)) add('list-old');
  }
  // 'hits' alone does not make the page show a box (hit cards do); every other blocker does
  return { claim: b.length === 0, blockers: b };
}
