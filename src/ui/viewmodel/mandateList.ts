// View model of "Mandanten > Liste": pure functions over the stored state, no React and no clock ("today" is a parameter).
// The rules (risk class, review date, dunning, retention, audit exception lists) come from src/logic/; this file only
// arranges their answers for display: rows, filters, search, sorting, the window of rows to draw, the detail of one mandate.
import {
  auditExceptions,
  auditRecordOf,
  checkMandate,
  daysBetween,
  dunningStage,
  effectiveLegalForms,
  effectiveRiskClass,
  nextReviewDate,
  retentionDueFrom,
  type AppState,
  type AuditLogEntry,
  type DateKey,
  type DunningStage,
  type IdStatus,
  type Mandate,
  type MergeIssue,
  type RiskClass,
} from '../../logic/index.ts';

/**
 * A review is flagged 'faellig' this many days before its date (and on the day). A DISPLAY proposal of the list, not a rule of
 * the statute and not part of the audit lists (those only know 'overdue').
 */
export const DUE_SOON_DAYS = 30;

export type MandateStatus = 'aktiv' | 'inaktiv' | 'beendet';
/** keine: nothing to flag; faellig: due today or within `DUE_SOON_DAYS`; ueberfaellig: the date has passed. Only active mandates. */
export type DueFlag = 'keine' | 'faellig' | 'ueberfaellig';
export type ExceptionKey = 'unclassified' | 'unidentified' | 'stalled' | 'overdue' | 'invalid';

export interface MandateRow {
  /** Position in `state.mandates` (the detail looks the mandate up again by it). */
  index: number;
  id: string;
  name: string;
  legalForm: string;
  legalFormLabel: string;
  status: MandateStatus;
  idStatus: IdStatus;
  /** null = not classified ('nicht eingestuft'). */
  riskClass: RiskClass | null;
  isPep: boolean;
  /** The record fails `checkMandate`: no deadlines are computed for it. */
  valid: boolean;
  nextReview: DateKey | null;
  dueFlag: DueFlag;
  /** Days until the review (negative = days overdue); null without a review date or for an inactive mandate. */
  dueInDays: number | null;
  dunning: DunningStage;
  /** First day the records may be deleted (inactive mandates with an end date). */
  retentionFrom: DateKey | null;
  /** `today` is on or after `retentionFrom`. */
  retentionDue: boolean;
  /** The lists of the yearly audit this mandate stands in. */
  exceptions: readonly ExceptionKey[];
  /** Lower case number and name, for the search. */
  searchKey: string;
}

export function statusOf(m: Pick<Mandate, 'active' | 'endedOn'>): MandateStatus {
  if (m.active) return 'aktiv';
  return m.endedOn !== null ? 'beendet' : 'inaktiv';
}

/** The flag of a review date: pure, tested at the border days. */
export function dueFlagOf(
  due: DateKey | null,
  today: DateKey,
): { flag: DueFlag; days: number | null } {
  if (due === null) return { flag: 'keine', days: null };
  const days = daysBetween(today, due);
  if (days < 0) return { flag: 'ueberfaellig', days };
  return { flag: days <= DUE_SOON_DAYS ? 'faellig' : 'keine', days };
}

/** One row per stored mandate, in stored order. Linear; 50 000 mandates take well under a second. */
export function mandateRows(state: AppState, today: DateKey): MandateRow[] {
  const forms = effectiveLegalForms(state.legalFormBook);
  const labels = new Map(forms.map((f) => [f.key, f.label]));
  const groups = state.riskGroups;
  const lists = auditExceptions(state.mandates, today, groups, forms);
  const inLists = new Map<Mandate, ExceptionKey[]>();
  for (const key of Object.keys(lists) as ExceptionKey[])
    for (const m of lists[key]) {
      const a = inLists.get(m);
      if (a) a.push(key);
      else inLists.set(m, [key]);
    }
  return state.mandates.map((m, index): MandateRow => {
    const valid = checkMandate(m, groups, forms).ok;
    const status = statusOf(m);
    let nextReview: DateKey | null = null;
    let dunning: DunningStage = 'keine';
    let retentionFrom: DateKey | null = null;
    if (valid) {
      nextReview = status === 'aktiv' ? nextReviewDate(m, groups) : null;
      dunning =
        m.active && m.firstRequestOn !== null ? dunningStage(m.firstRequestOn, today) : 'keine';
      retentionFrom = !m.active ? retentionDueFrom(m.endedOn) : null;
    }
    const due = dueFlagOf(nextReview, today);
    return {
      index,
      id: m.id,
      name: m.name,
      legalForm: m.legalForm,
      legalFormLabel: labels.get(m.legalForm) ?? m.legalForm,
      status,
      idStatus: m.idStatus,
      riskClass: valid ? effectiveRiskClass(m, groups) : null,
      isPep: m.isPep,
      valid,
      nextReview,
      dueFlag: due.flag,
      dueInDays: due.days,
      dunning,
      retentionFrom,
      retentionDue: retentionFrom !== null && retentionFrom <= today,
      exceptions: inLists.get(m) ?? [],
      searchKey: `${m.id}\n${m.name}`.toLowerCase(),
    };
  });
}

/* ---------------------------------------------------------------- filter, search, sort */

export const LIST_FILTERS = [
  'alle',
  'aktiv',
  'ueberfaellig',
  'nicht-eingestuft',
  'nicht-identifiziert',
  'audit-unclassified',
  'audit-unidentified',
  'audit-stalled',
  'audit-overdue',
  'audit-invalid',
] as const;
export type ListFilter = (typeof LIST_FILTERS)[number];

export const LIST_SORTS = ['nummer', 'name', 'pruefung', 'loeschung'] as const;
export type ListSort = (typeof LIST_SORTS)[number];

export interface ListQuery {
  filter: ListFilter;
  /** Part of the number or the name, any case. */
  search: string;
  sort: ListSort;
  descending: boolean;
}

export const DEFAULT_QUERY: ListQuery = {
  filter: 'alle',
  search: '',
  sort: 'nummer',
  descending: false,
};

/** Does a row belong to a filter? `aktiv`-based filters never show inactive mandates. */
export function matchesFilter(r: MandateRow, f: ListFilter): boolean {
  switch (f) {
    case 'alle':
      return true;
    case 'aktiv':
      return r.status === 'aktiv';
    case 'ueberfaellig':
      return r.dueFlag === 'ueberfaellig';
    case 'nicht-eingestuft':
      return r.status === 'aktiv' && r.riskClass === null;
    case 'nicht-identifiziert':
      return r.status === 'aktiv' && r.idStatus !== 'vollstaendig';
    case 'audit-unclassified':
      return r.exceptions.includes('unclassified');
    case 'audit-unidentified':
      return r.exceptions.includes('unidentified');
    case 'audit-stalled':
      return r.exceptions.includes('stalled');
    case 'audit-overdue':
      return r.exceptions.includes('overdue');
    case 'audit-invalid':
      return r.exceptions.includes('invalid');
  }
}

/** How many rows each filter shows (one pass), for the numbers next to the filter names. */
export function filterCounts(rows: readonly MandateRow[]): Record<ListFilter, number> {
  const out = Object.fromEntries(LIST_FILTERS.map((f) => [f, 0])) as Record<ListFilter, number>;
  for (const r of rows) for (const f of LIST_FILTERS) if (matchesFilter(r, f)) out[f] += 1;
  return out;
}

const collator = new Intl.Collator('de', { numeric: true, sensitivity: 'base' });

function compareNullsLast(a: string | null, b: string | null): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return a < b ? -1 : 1;
}

/** Filter, search and sort. A missing date always sorts last, in both directions. The number breaks every tie. */
export function queryRows(rows: readonly MandateRow[], q: ListQuery): MandateRow[] {
  const needle = q.search.trim().toLowerCase();
  const out = rows.filter(
    (r) => matchesFilter(r, q.filter) && (needle === '' || r.searchKey.includes(needle)),
  );
  const sign = q.descending ? -1 : 1;
  const byNumber = (a: MandateRow, b: MandateRow) =>
    collator.compare(a.id, b.id) || a.index - b.index;
  const dated = (key: 'nextReview' | 'retentionFrom') => (a: MandateRow, b: MandateRow) => {
    const x = a[key];
    const y = b[key];
    if (x === null || y === null) return compareNullsLast(x, y) || byNumber(a, b);
    return sign * compareNullsLast(x, y) || byNumber(a, b);
  };
  const cmp =
    q.sort === 'nummer'
      ? (a: MandateRow, b: MandateRow) => sign * byNumber(a, b)
      : q.sort === 'name'
        ? (a: MandateRow, b: MandateRow) =>
            sign * collator.compare(a.name, b.name) || byNumber(a, b)
        : q.sort === 'pruefung'
          ? dated('nextReview')
          : dated('retentionFrom');
  return out.sort(cmp);
}

/* ---------------------------------------------------------------- windowing */

export interface WindowRange {
  /** First row to draw. */
  start: number;
  /** One past the last row to draw. */
  end: number;
  /** Height of the empty space above the drawn rows. */
  padTop: number;
  /** Height of the whole list. */
  totalHeight: number;
}

/**
 * The slice of a long list to draw for a scroll position: the rows in view plus `overscan` rows on each side. Total over
 * any input (negative or NaN values count as 0; a scroll position beyond the end shows the last rows).
 */
export function windowRange(p: {
  total: number;
  rowHeight: number;
  scrollTop: number;
  viewportHeight: number;
  overscan?: number;
}): WindowRange {
  const num = (n: number) => (Number.isFinite(n) && n > 0 ? n : 0);
  const total = Math.floor(num(p.total));
  const rowHeight = num(p.rowHeight) || 1;
  const overscan = Math.floor(num(p.overscan ?? 4));
  const totalHeight = total * rowHeight;
  if (total === 0) return { start: 0, end: 0, padTop: 0, totalHeight: 0 };
  const top = Math.min(num(p.scrollTop), Math.max(0, totalHeight - num(p.viewportHeight)));
  const first = Math.floor(top / rowHeight);
  const last = Math.ceil((top + num(p.viewportHeight)) / rowHeight);
  const start = Math.max(0, first - overscan);
  const end = Math.min(total, Math.max(last, first + 1) + overscan);
  return { start, end, padTop: start * rowHeight, totalHeight };
}

/* ---------------------------------------------------------------- detail */

export interface DetailLogEntry {
  at: DateKey;
  kind: string;
  text: string;
  /** The record of the entry (`auditRecordOf`), null when it has none. */
  record: unknown;
}

export interface MandateDetail {
  mandate: Mandate;
  row: MandateRow;
  /** The number stands more than once in the stored stand: the first one is shown. */
  duplicate: boolean;
  issues: MergeIssue[];
  log: DetailLogEntry[];
}

function recordMentions(entry: AuditLogEntry, id: string): unknown {
  const json = entry.data?.json;
  if (typeof json !== 'string' || !json.includes(JSON.stringify(id))) return undefined;
  const r = auditRecordOf(entry);
  if (!r.ok) return undefined;
  const rec = r.value;
  return typeof rec === 'object' &&
    rec !== null &&
    (rec as { mandateId?: unknown }).mandateId === id
    ? rec
    : undefined;
}

/** What the read-only detail shows for a mandate number; null when no stored mandate has it. Log: newest last, as stored. */
export function mandateDetail(state: AppState, id: string, today: DateKey): MandateDetail | null {
  const matches = state.mandates.filter((m) => m.id === id);
  const mandate = matches[0];
  if (!mandate) return null;
  const row = mandateRows({ ...state, mandates: [mandate] }, today)[0];
  if (!row) return null;
  const log: DetailLogEntry[] = [];
  for (const e of state.logs) {
    if (!e.kind.startsWith('import-merge-')) continue;
    const rec = recordMentions(e, id);
    if (rec !== undefined) log.push({ at: e.at, kind: e.kind, text: e.text, record: rec });
  }
  return {
    mandate,
    row,
    duplicate: matches.length > 1,
    issues: state.issues.filter((i) => i.id === id),
    log,
  };
}
