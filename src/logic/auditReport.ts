import {
  DISCREPANCY_RECHECK_DAYS,
  DUNNING_STEPS,
  LEGAL_FORMS,
  RETENTION_YEARS,
  REVIEW_INTERVAL_MONTHS,
  SANCTION_THRESHOLDS,
} from './config.ts';
import type { AppData, DateKey, RiskClass, SanctionCheck } from './model.ts';
import { auditExceptions, auditIsClean, effectiveRiskClass, nextReviewDate } from './rules.ts';

export const AUDIT_HEADER: readonly string[] = [
  'Mandantennummer',
  'Name',
  'Rechtsform',
  'Risikoklasse',
  'Risikogruppe',
  'Status',
  'LetztePruefung',
  'NaechstePruefung',
  'Ausnahmen',
];

/** A yellow/red screening result nobody has decided yet. */
export function isOpenSanction(c: SanctionCheck): boolean {
  return c.result !== 'gruen' && c.decision === 'offen';
}

/** Exception list keys per mandate id (only mandates that are in at least one list). */
function exceptionKeys(data: AppData, today: DateKey): Map<string, string[]> {
  const e = auditExceptions(data.mandates, today, data.groups);
  const map = new Map<string, string[]>();
  for (const key of ['unclassified', 'unidentified', 'stalled', 'overdue'] as const) {
    for (const m of e[key]) map.set(m.id, [...(map.get(m.id) ?? []), key]);
  }
  return map;
}

/** Year-end snapshot: header row, then one row per active mandate. Plain arrays for the CSV writer. */
export function auditReportRows(data: AppData, today: DateKey): string[][] {
  const keys = exceptionKeys(data, today);
  const rows: string[][] = [[...AUDIT_HEADER]];
  for (const m of data.mandates.filter((x) => x.active)) {
    rows.push([
      m.id,
      m.name,
      LEGAL_FORMS.find((f) => f.key === m.legalForm)?.label ?? m.legalForm,
      effectiveRiskClass(m, data.groups) ?? '',
      m.riskGroupId ?? '',
      m.idStatus,
      m.lastCheckOn ?? '',
      nextReviewDate(m, data.groups) ?? '',
      (keys.get(m.id) ?? []).join(', '),
    ]);
  }
  return rows;
}

export interface AuditSummary {
  today: DateKey;
  activeMandates: number;
  unclassified: number;
  unidentified: number;
  stalled: number;
  overdue: number;
  openSanctionChecks: number;
  clean: boolean;
  /** The proposal values in force, so the report documents which numbers were used. */
  config: {
    reviewIntervalMonths: Record<RiskClass, number>;
    dunningSteps: { day: number; stage: string }[];
    retentionYears: number;
    discrepancyRecheckDays: number;
    sanctionThresholds: { possible: number; strong: number };
  };
}

export function auditSummary(data: AppData, today: DateKey): AuditSummary {
  const e = auditExceptions(data.mandates, today, data.groups);
  const openSanctionChecks = data.sanctionChecks.filter(isOpenSanction).length;
  return {
    today,
    activeMandates: data.mandates.filter((m) => m.active).length,
    unclassified: e.unclassified.length,
    unidentified: e.unidentified.length,
    stalled: e.stalled.length,
    overdue: e.overdue.length,
    openSanctionChecks,
    clean: auditIsClean(e) && openSanctionChecks === 0,
    config: {
      reviewIntervalMonths: { ...REVIEW_INTERVAL_MONTHS },
      dunningSteps: DUNNING_STEPS.map((s) => ({ day: s.day, stage: s.stage })),
      retentionYears: RETENTION_YEARS,
      discrepancyRecheckDays: DISCREPANCY_RECHECK_DAYS,
      sanctionThresholds: { ...SANCTION_THRESHOLDS },
    },
  };
}
