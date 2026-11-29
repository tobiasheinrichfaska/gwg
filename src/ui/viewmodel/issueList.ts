// View model of "Klären > Offene Fälle" without React: the stored merge findings (`state.issues`) with the name of the mandate, the age,
// counts per kind, filter, search and paging. What an issue IS comes from src/logic/merge.ts; this file only arranges it for display.
import {
  MERGE_ISSUE_KINDS,
  daysBetween,
  type AppState,
  type DateKey,
  type MergeIssueKind,
} from '../../logic/index.ts';

export interface IssueRow {
  id: string;
  kind: MergeIssueKind;
  since: DateKey;
  lastSeen: DateKey;
  text: string;
  /** The mandate is stored (the detail can be opened). */
  mandateName: string | null;
  /** Days since the merge that found it first. */
  ageDays: number;
}

export interface IssueQuery {
  kind: 'alle' | MergeIssueKind;
  search: string;
}

export const DEFAULT_ISSUE_QUERY: IssueQuery = { kind: 'alle', search: '' };

/** Every open issue, oldest first, then by number and kind. */
export function issueRows(state: AppState, today: DateKey): IssueRow[] {
  const names = new Map<string, string>();
  for (const m of state.mandates) if (!names.has(m.id)) names.set(m.id, m.name);
  return state.issues
    .map((i) => ({
      id: i.id,
      kind: i.kind,
      since: i.since,
      lastSeen: i.lastSeen,
      text: i.text,
      mandateName: names.get(i.id) ?? null,
      ageDays: Math.max(0, daysBetween(i.since, today)),
    }))
    .sort(
      (a, b) =>
        (a.since < b.since ? -1 : a.since > b.since ? 1 : 0) ||
        (a.id < b.id ? -1 : a.id > b.id ? 1 : 0) ||
        (a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : 0),
    );
}

export function issueCounts(rows: readonly IssueRow[]): Record<MergeIssueKind, number> {
  const c = Object.fromEntries(MERGE_ISSUE_KINDS.map((k) => [k, 0])) as Record<
    MergeIssueKind,
    number
  >;
  for (const r of rows) c[r.kind]++;
  return c;
}

export function queryIssues(rows: readonly IssueRow[], q: IssueQuery): IssueRow[] {
  const needle = q.search.trim().toLowerCase();
  return rows.filter(
    (r) =>
      (q.kind === 'alle' || r.kind === q.kind) &&
      (needle === '' || `${r.id} ${r.mandateName ?? ''} ${r.text}`.toLowerCase().includes(needle)),
  );
}
