// Flow of "Pflege > Jahresaudit" without React: the lists for a reference date, what is still missing, closing through the one central save,
// the export. Rules are src/logic/audit.ts and rules.ts; this file only chains them. No clock (the day is a parameter).
import {
  AUDIT_LISTS,
  auditCounts,
  auditExceptions,
  auditReport,
  auditTotal,
  auditsOf,
  checkMandate,
  closeAudit,
  effectiveLegalForms,
  fail,
  inAuditPeriod,
  isDateKey,
  missingReasons,
  nextReviewDate,
  ok,
  type AppState,
  type AuditClose,
  type AuditCounts,
  type AuditExceptions,
  type AuditListKey,
  type AuditReasons,
  type CloseAuditOptions,
  type ClosedAudit,
  type DateKey,
  type Mandate,
  type Reason,
  type Result,
  type SaveInfo,
} from '../../logic/index.ts';
import type { Committer } from './importFlow.ts';

export interface AuditView {
  stichtag: DateKey;
  exceptions: AuditExceptions;
  counts: AuditCounts;
  /** Entries in all five lists. */
  total: number;
  mandateCount: number;
  openIssues: number;
  /** Lists empty AND no open finding AND at least one mandate: the only case the page says "in order". */
  clean: boolean;
  inPeriod: boolean;
  /** The reference date lies before today: the lists use the stand stored TODAY (`closeAudit` needs the tick). */
  pastStichtag: boolean;
}

/** The lists for a reference date (not after today), computed from the stored state. */
export function auditView(state: AppState, stichtag: DateKey, today: DateKey): Result<AuditView> {
  if (!isDateKey(today) || !isDateKey(stichtag) || stichtag > today) return fail('bad-date');
  const exceptions = auditExceptions(
    state.mandates,
    stichtag,
    state.riskGroups,
    effectiveLegalForms(state.legalFormBook),
    today,
  );
  const total = auditTotal(exceptions);
  return ok({
    stichtag,
    exceptions,
    counts: auditCounts(exceptions),
    total,
    mandateCount: state.mandates.length,
    openIssues: state.issues.length,
    clean: total === 0 && state.issues.length === 0 && state.mandates.length > 0,
    inPeriod: inAuditPeriod(today),
    pastStichtag: stichtag < today,
  });
}

/** How many exceptions still lack a reason, and whether "Audit abgeschlossen" can be offered. */
export function closeStatus(
  view: AuditView,
  reasons: AuditReasons,
): { missing: number; canClose: boolean } {
  const missing = missingReasons(view.exceptions, reasons).length;
  return { missing, canClose: view.mandateCount > 0 && missing === 0 };
}

/** Fills every EMPTY reason field of a list with the same text (each stays its own reason in the log). */
export function fillReasons(
  view: AuditView,
  list: AuditListKey,
  text: string,
  reasons: AuditReasons,
): AuditReasons {
  const out: Record<string, string> = { ...reasons };
  for (const m of view.exceptions[list]) {
    const key = `${list}|${m.id}`;
    if (!Object.hasOwn(out, key) || out[key]?.trim() === '') out[key] = text;
  }
  return out;
}

/** Why a mandate stands in the list 'invalid': a code of `checkMandate`, or what the audit rule adds. */
export function invalidWhy(
  state: AppState,
  m: Mandate,
  stichtag: DateKey,
  today: DateKey = stichtag,
): { kind: 'check'; reason: Reason } | { kind: 'future-date' } | { kind: 'no-review-date' } {
  const c = checkMandate(m, state.riskGroups, effectiveLegalForms(state.legalFormBook));
  if (!c.ok) return { kind: 'check', reason: c.reason };
  // dates are judged against TODAY (the day of computing), not against a reference date in the past
  const limit = today > stichtag ? today : stichtag;
  const future = (d: DateKey | null) => d !== null && d > limit;
  if (future(m.lastCheckOn) || future(m.firstRequestOn)) return { kind: 'future-date' };
  return nextReviewDate(m, state.riskGroups) === null
    ? { kind: 'no-review-date' }
    : { kind: 'check', reason: 'bad-status' };
}

export interface SavedAudit {
  info: SaveInfo;
  close: AuditClose;
}

/**
 * Closes the audit and saves, through the one central save. The close is applied to the state that is current when its turn
 * comes; lists that differ from the ones shown answer 'stale-state' and nothing is saved.
 */
export async function saveAudit(
  committer: Committer,
  stichtag: DateKey,
  seen: AuditExceptions,
  reasons: AuditReasons,
  options: CloseAuditOptions = {},
): Promise<Result<SavedAudit>> {
  let close: AuditClose | null = null;
  const r = await committer.commitChecked((cur) => {
    const c = closeAudit(cur, stichtag, seen, reasons, committer.todayKey(), options);
    if (!c.ok) return c;
    close = c.value;
    return ok(c.value.state);
  });
  if (!r.ok) return r;
  return close === null ? fail('bad-response') : ok({ info: r.value, close });
}

/** Earlier audits, newest first. */
export function previousAudits(state: AppState): { audits: ClosedAudit[]; unreadable: number } {
  const r = auditsOf(state.logs);
  return { audits: [...r.audits].reverse(), unreadable: r.unreadable };
}

/** The export of a reference date (JSON text and file name); `computedOn` = today, so a past reference date is marked as such. */
export const exportFor = (state: AppState, stichtag: DateKey, computedOn: DateKey = stichtag) =>
  auditReport(state, stichtag, computedOn);

export { AUDIT_LISTS };
