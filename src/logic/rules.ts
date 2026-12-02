import {
  DEFAULT_RISK_GROUPS,
  DUNNING_ID_STATUSES,
  DUNNING_STEPS,
  LEGAL_FORMS,
  RETENTION_YEARS,
  REVIEW_INTERVAL_MONTHS,
  type DunningStage,
} from './config.ts';
import {
  fail,
  ok,
  type CheckType,
  type DateKey,
  type IdStatus,
  type Mandate,
  type Result,
  type RiskClass,
  type LegalForm,
  type RiskGroup,
} from './model.ts';
import { checkTypeOfWith } from './legalforms.ts';
import { addMonths, daysBetween, isDateKey } from './time.ts';

export const MAX_REASON_LENGTH = 500;

const ID_STATUSES: readonly IdStatus[] = [
  'leer',
  'unvollstaendig',
  'vollstaendig',
  'eskalation',
  'gekuendigt',
];

/**
 * Check type of a BUILT-IN legal form only; an own form (`legalforms.ts`) is unknown here and gives null. With own forms
 * use `checkTypeOfWith(effectiveLegalForms(book), key)`.
 */
export function checkTypeOf(legalForm: string): CheckType | null {
  return LEGAL_FORMS.find((f) => f.key === legalForm)?.checkType ?? null;
}

/**
 * Register lookup of a BUILT-IN legal form only. An UNKNOWN key (an own form, a typo) answers `true`: fail closed, when
 * in doubt the register is looked up. With own forms use `needsRegisterLookupWith(effectiveLegalForms(book), key)`.
 */
export function needsRegisterLookup(legalForm: string): boolean {
  return LEGAL_FORMS.find((f) => f.key === legalForm)?.registerLookup ?? true;
}

/** A politically exposed person is always high risk, whatever the group says. */
export function effectiveRiskClass(
  m: Mandate,
  groups: readonly RiskGroup[] = DEFAULT_RISK_GROUPS,
): RiskClass | null {
  if (m.isPep) return 'hoch';
  return groups.find((g) => g.id === m.riskGroupId)?.riskClass ?? null;
}

/** Next periodic review; null when the mandate was never reviewed or has no risk class. */
export function nextReviewDate(
  m: Mandate,
  groups: readonly RiskGroup[] = DEFAULT_RISK_GROUPS,
): DateKey | null {
  const cls = effectiveRiskClass(m, groups);
  if (!cls || !m.lastCheckOn) return null;
  if (!Object.hasOwn(REVIEW_INTERVAL_MONTHS, cls)) return null;
  const due = addMonths(m.lastCheckOn, REVIEW_INTERVAL_MONTHS[cls]);
  return isDateKey(due) ? due : null;
}

/** Dunning stage reached `today`, counted from the first request; the highest reached step wins. */
export function dunningStage(firstRequestOn: DateKey | null, today: DateKey): DunningStage {
  if (!firstRequestOn) return 'keine';
  const elapsed = daysBetween(firstRequestOn, today);
  let stage: DunningStage = 'keine';
  for (const step of DUNNING_STEPS) if (elapsed >= step.day) stage = step.stage;
  return stage;
}

/**
 * Dunning stage of a MANDATE (round 27): only an ACTIVE mandate whose identification is still open (`DUNNING_ID_STATUSES`: leer,
 * unvollstaendig, eskalation) is reminded. An identified ('vollstaendig') or cancelled ('gekuendigt') mandate has nothing left
 * to remind, even though `firstRequestOn` stays as a record. Throws like `dunningStage` for an invalid date.
 */
export function mandateDunningStage(
  m: Pick<Mandate, 'active' | 'idStatus' | 'firstRequestOn'>,
  today: DateKey,
): DunningStage {
  if (!m.active || !DUNNING_ID_STATUSES.includes(m.idStatus)) return 'keine';
  return dunningStage(m.firstRequestOn, today);
}

/** First day the records may (must) be deleted: 5 years after the END OF THE CALENDAR YEAR of the end. */
export function retentionDueFrom(endedOn: DateKey | null): DateKey | null {
  if (!endedOn || !isDateKey(endedOn)) return null;
  const due = `${Number(endedOn.slice(0, 4)) + RETENTION_YEARS + 1}-01-01`;
  return isDateKey(due) ? due : null;
}

/** `forms`: legal forms to check against (default `LEGAL_FORMS`; with own forms pass `effectiveLegalForms(book)`). */
export function checkMandate(
  m: Mandate,
  groups: readonly RiskGroup[] = DEFAULT_RISK_GROUPS,
  forms: readonly LegalForm[] = LEGAL_FORMS,
): Result<Mandate> {
  if (typeof m.id !== 'string' || typeof m.name !== 'string') return fail('bad-id');
  if (m.id.trim() === '' || m.name.trim() === '') return fail('bad-id');
  if (typeof m.riskReason !== 'string') return fail('bad-risk-reason');
  if (checkTypeOfWith(forms, m.legalForm) === null) return fail('unknown-legal-form');
  if (m.riskGroupId !== null) {
    // Broken group configuration (missing, duplicate id, invalid risk class) fails closed.
    const matches = groups.filter((g) => g.id === m.riskGroupId);
    const cls = matches[0]?.riskClass;
    if (matches.length !== 1 || cls === undefined || !Object.hasOwn(REVIEW_INTERVAL_MONTHS, cls)) {
      return fail('unknown-risk-group');
    }
  }
  for (const d of [m.firstRequestOn, m.lastCheckOn, m.endedOn]) {
    if (d !== null && !isDateKey(d)) return fail('bad-date');
  }
  // eslint-disable-next-line no-control-regex
  if (m.riskReason.length > MAX_REASON_LENGTH || /[\u0000-\u001f]/.test(m.riskReason)) {
    return fail('bad-risk-reason');
  }
  if (typeof m.active !== 'boolean' || typeof m.isPep !== 'boolean') return fail('bad-status');
  if (!ID_STATUSES.includes(m.idStatus)) return fail('bad-status');
  if (m.idStatus === 'vollstaendig' && m.lastCheckOn === null) return fail('bad-status');
  if (m.idStatus === 'gekuendigt' && m.active) return fail('bad-status');
  if (m.endedOn !== null && m.active) return fail('bad-end');
  return ok(m);
}

export interface AuditExceptions {
  /** Active, no risk group. */
  unclassified: Mandate[];
  /** Active, identification empty. */
  unidentified: Mandate[];
  /** Active, identification incomplete. */
  stalled: Mandate[];
  /** Active, identified, periodic review overdue `today`. */
  overdue: Mandate[];
  /**
   * Active, but the record itself fails `checkMandate` (unknown group, bad status, …), has `lastCheckOn` or
   * `firstRequestOn` after `today` (data error), or is classified and identified but has no computable next review date
   * (e.g. `lastCheckOn` ≥ 2199): never silently clean.
   */
  invalid: Mandate[];
}

/**
 * The five exception lists (incl. invalid) of the yearly audit; all must be empty before it can be closed. `today` is the
 * reference date the deadlines are measured against. `computedOn` is the day the list is really computed (default `today`):
 * dates after the LATER of both days are typos and make a record 'invalid'; a date between the reference date and `computedOn`
 * is an ordinary record (a past reference date must not turn orderly mandates invalid).
 */
export function auditExceptions(
  mandates: readonly Mandate[],
  today: DateKey,
  groups: readonly RiskGroup[] = DEFAULT_RISK_GROUPS,
  forms: readonly LegalForm[] = LEGAL_FORMS,
  computedOn: DateKey = today,
): AuditExceptions {
  const limit = isDateKey(computedOn) && computedOn > today ? computedOn : today;
  // Fail closed: only an explicit `false` is exempt; undefined/null/0/'false' are looked at and land in `invalid`.
  const valid: Mandate[] = [];
  const invalid: Mandate[] = [];
  for (const m of mandates) {
    if (m.active === false) continue;
    if (!checkMandate(m, groups, forms).ok) {
      invalid.push(m);
      continue;
    }
    // Dates after `today` are typos (e.g. 2052 for 2025); `checkMandate` has no `today` and accepts them.
    const future = (d: DateKey | null) => d !== null && d > limit;
    const noReviewDate =
      m.idStatus === 'vollstaendig' && m.riskGroupId !== null && nextReviewDate(m, groups) === null;
    (future(m.lastCheckOn) || future(m.firstRequestOn) || noReviewDate ? invalid : valid).push(m);
  }
  return {
    invalid,
    unclassified: valid.filter((m) => m.riskGroupId === null),
    unidentified: valid.filter((m) => m.idStatus === 'leer'),
    stalled: valid.filter((m) => m.idStatus === 'unvollstaendig' || m.idStatus === 'eskalation'),
    overdue: valid.filter((m) => {
      if (m.idStatus !== 'vollstaendig') return false;
      const due = nextReviewDate(m, groups);
      return due !== null && daysBetween(due, today) > 0;
    }),
  };
}

export function auditIsClean(e: AuditExceptions): boolean {
  return Object.values(e).every((list) => list.length === 0);
}
