// View model of "Pflege > Aufgaben" (round 28): who has to be looked at today. Pure functions over the stored state, no React, no clock
// ("today" is a parameter). The rules (dunning stage, review date, retention date, audit exception lists) come from src/logic/; this file
// only turns their answers into tasks, sorts them by urgency, filters and counts them. A task is a REMINDER with a deadline taken from
// the firm's proposal (config.ts), never a legal statement; nothing is sent and nothing is deleted by gwg.
import {
  DUE_SOON_DAYS,
  DUNNING_STEPS,
  addDays,
  auditExceptions,
  checkMandate,
  daysBetween,
  effectiveLegalForms,
  fail,
  isDateKey,
  mandateDunningStage,
  nextReviewDate,
  ok,
  retentionDueFrom,
  retentionHandledKeys,
  retentionKey,
  sanctionDue,
  type SanctionDue,
  type AppState,
  type DateKey,
  type DunningStage,
  type Mandate,
  type MergeIssue,
  type Result,
} from '../../logic/index.ts';
import type { QuickKind } from './editFlow.ts';
import { dueFlagOf } from './mandateList.ts';

/** In the order of severity (also the tie-break of the sort). */
export const TASK_KINDS = [
  'escalate',
  'warn',
  'remind',
  'review',
  'retention',
  'id-missing',
  'incomplete',
  'unclassified',
  'invalid',
  'sanctions',
  'issue',
] as const;
export type TaskKind = (typeof TASK_KINDS)[number];

/** ueberfaellig: the date has passed or the last dunning step is reached; faellig: a step is reached or the date is near; offen: no date. */
export type TaskUrgency = 'ueberfaellig' | 'faellig' | 'offen';

const URGENCY_RANK: Record<TaskUrgency, number> = { ueberfaellig: 0, faellig: 1, offen: 2 };
const KIND_RANK = Object.fromEntries(TASK_KINDS.map((k, i) => [k, i])) as Record<TaskKind, number>;

export interface Task {
  key: string;
  kind: TaskKind;
  urgency: TaskUrgency;
  /** Mandate number. */
  id: string;
  name: string;
  /** Position in `state.mandates` (first one with this number); null when no stored mandate has the number (an issue only). */
  index: number | null;
  /** The date the task hangs on: review date, retention date, day the dunning stage was reached, day an issue began. */
  date: DateKey | null;
  /** `date` minus today in days: below 0 = the date lies in the past. */
  days: number | null;
  /** Dunning only: days since the first request. */
  sinceFirstRequest: number | null;
  /** Dunning only: the next step and in how many days (null at the last step). */
  nextStage: { stage: DunningStage; inDays: number } | null;
  /** 'ohne-anforderung': identification is open but no date of the first request is stored. */
  note: 'ohne-anforderung' | null;
  issue: MergeIssue | null;
  /** Kind 'sanctions' only (round 34): why the comparison is due. */
  sanction: SanctionDue | null;
  searchKey: string;
}

export interface TaskList {
  tasks: Task[];
  counts: Record<TaskKind, number>;
  total: number;
  /** No mandate is stored: an empty list then means "nothing to look at yet", not "all fine". */
  noMandates: boolean;
  openIssues: number;
}

const DUNNING_KIND: Record<string, TaskKind> = {
  erinnerung: 'remind',
  androhung: 'warn',
  eskalation: 'escalate',
};

/** The quick actions of round 27 that fit a kind of task (never a new write path). */
export function quickKindsFor(kind: TaskKind): QuickKind[] {
  switch (kind) {
    case 'id-missing':
      return ['firstRequest', 'identified'];
    case 'incomplete':
    case 'remind':
    case 'warn':
    case 'escalate':
      return ['identified'];
    case 'review':
      return ['reviewed'];
    default:
      return [];
  }
}

const collator = new Intl.Collator('de', { numeric: true, sensitivity: 'base' });

function compareTasks(a: Task, b: Task): number {
  const u = URGENCY_RANK[a.urgency] - URGENCY_RANK[b.urgency];
  if (u !== 0) return u;
  if (a.date !== b.date) {
    if (a.date === null) return 1;
    if (b.date === null) return -1;
    return a.date < b.date ? -1 : 1;
  }
  return (
    KIND_RANK[a.kind] - KIND_RANK[b.kind] ||
    collator.compare(a.id, b.id) ||
    (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)
  );
}

/**
 * All tasks of a stored state for a day, most urgent first (overdue before due before open, then the date, then the kind, then the
 * number). A mandate can have several tasks (e.g. identification missing AND not classified). 'bad-date' for an invalid `today`.
 * Linear; 50 000 mandates take well under a second. Rules:
 *  - escalate/warn/remind: only an ACTIVE mandate with open identification and a first request date (`mandateDunningStage`), the
 *    stage reached today (steps in `DUNNING_STEPS`, a starting proposal);
 *  - review: active AND identification 'vollstaendig' (the audit rule: an unidentified mandate has no review, it is identified
 *    first), review date computable, overdue or within `DUE_SOON_DAYS`;
 *  - retention: not active, end date set, the retention date reached or within `DUE_SOON_DAYS` (gwg never deletes: a human checks);
 *    hidden when the log holds a note 'retention-handled' for exactly this number and this retention date (`markRetentionHandled`);
 *  - id-missing: active, identification 'leer' (or open without a first request date);
 *  - incomplete: active, identification 'unvollstaendig'/'eskalation' with a first request date but no dunning stage reached yet
 *    (the audit lists it under 'offen'; list and audit must not drift apart);
 *  - unclassified: active without a risk group;
 *  - invalid: a record that fails `checkMandate` or lies in the audit list 'invalid' (no deadlines are computed for it);
 *  - issue: every open finding of `state.issues`.
 */
export function taskList(state: AppState, today: DateKey): Result<TaskList> {
  if (!isDateKey(today)) return fail('bad-date');
  const forms = effectiveLegalForms(state.legalFormBook);
  const groups = state.riskGroups;
  const lists = auditExceptions(state.mandates, today, groups, forms);
  const auditInvalid = new Set<Mandate>(lists.invalid);
  const handled = retentionHandledKeys(state.logs);
  const tasks: Task[] = [];
  const firstIndex = new Map<string, number>();

  const base = (m: Mandate, index: number, kind: TaskKind, urgency: TaskUrgency): Task => ({
    key: `${kind}|${index}`,
    kind,
    urgency,
    id: m.id,
    name: m.name,
    index,
    date: null,
    days: null,
    sinceFirstRequest: null,
    nextStage: null,
    note: null,
    issue: null,
    sanction: null,
    searchKey: `${m.id}\n${m.name}`.toLowerCase(),
  });

  state.mandates.forEach((m, index) => {
    if (!firstIndex.has(m.id)) firstIndex.set(m.id, index);
    const inactive = m.active === false;
    if (!checkMandate(m, groups, forms).ok || (!inactive && auditInvalid.has(m))) {
      tasks.push(base(m, index, 'invalid', 'offen'));
      return;
    }
    if (inactive) {
      const due = retentionDueFrom(m.endedOn);
      if (due === null) return;
      const days = daysBetween(today, due);
      if (days > DUE_SOON_DAYS || handled.has(retentionKey(m.id, due))) return;
      tasks.push({
        ...base(m, index, 'retention', days <= 0 ? 'ueberfaellig' : 'faellig'),
        date: due,
        days,
      });
      return;
    }
    // dunning ladder
    const stage = mandateDunningStage(m, today);
    let dunned = false;
    if (stage !== 'keine' && m.firstRequestOn !== null) {
      const step = DUNNING_STEPS.find((s) => s.stage === stage);
      const elapsed = daysBetween(m.firstRequestOn, today);
      const next = DUNNING_STEPS.find((s) => s.day > elapsed);
      if (step) {
        dunned = true;
        const kind = DUNNING_KIND[stage] as TaskKind;
        const date = addDays(m.firstRequestOn, step.day);
        tasks.push({
          ...base(m, index, kind, kind === 'escalate' ? 'ueberfaellig' : 'faellig'),
          date,
          days: daysBetween(today, date),
          sinceFirstRequest: elapsed,
          nextStage: next ? { stage: next.stage, inDays: next.day - elapsed } : null,
        });
      }
    }
    // identification missing
    if (m.idStatus === 'leer') {
      tasks.push({ ...base(m, index, 'id-missing', 'offen'), date: null });
    } else if (
      (m.idStatus === 'unvollstaendig' || m.idStatus === 'eskalation') &&
      m.firstRequestOn === null
    ) {
      tasks.push({ ...base(m, index, 'id-missing', 'offen'), note: 'ohne-anforderung' });
    } else if (
      (m.idStatus === 'unvollstaendig' || m.idStatus === 'eskalation') &&
      !dunned &&
      m.firstRequestOn !== null
    ) {
      const elapsed = daysBetween(m.firstRequestOn, today);
      const next = DUNNING_STEPS.find((st) => st.day > elapsed);
      tasks.push({
        ...base(m, index, 'incomplete', 'offen'),
        date: m.firstRequestOn,
        days: daysBetween(today, m.firstRequestOn),
        sinceFirstRequest: elapsed,
        nextStage: next ? { stage: next.stage, inDays: next.day - elapsed } : null,
      });
    }
    // periodic review
    const review = m.idStatus === 'vollstaendig' ? nextReviewDate(m, groups) : null;
    const flag = dueFlagOf(review, today);
    if (review !== null && flag.flag !== 'keine')
      tasks.push({
        ...base(m, index, 'review', flag.flag === 'ueberfaellig' ? 'ueberfaellig' : 'faellig'),
        date: review,
        days: flag.days,
      });
    if (m.riskGroupId === null) tasks.push(base(m, index, 'unclassified', 'offen'));
  });

  state.issues.forEach((issue, i) => {
    const index = firstIndex.get(issue.id) ?? null;
    const m = index === null ? null : (state.mandates[index] as Mandate);
    tasks.push({
      key: `issue|${i}`,
      kind: 'issue',
      urgency: 'offen',
      id: issue.id,
      name: m?.name ?? '',
      index,
      date: issue.since,
      days: isDateKey(issue.since) ? daysBetween(today, issue.since) : null,
      sinceFirstRequest: null,
      nextStage: null,
      note: null,
      issue,
      sanction: null,
      searchKey: `${issue.id}\n${m?.name ?? ''}`.toLowerCase(),
    });
  });

  // round 34: the sanctions comparison is due (list missing or old, parties without a valid check, open hits)
  const sanction = sanctionDue(state, today);
  if (sanction.due)
    tasks.push({
      key: 'sanctions|0',
      kind: 'sanctions',
      urgency:
        sanction.openHits > 0 || sanction.listMissing || sanction.listOld ? 'faellig' : 'offen',
      id: '',
      name: 'Sanktionsabgleich',
      index: null,
      date: null,
      days: null,
      sinceFirstRequest: null,
      nextStage: null,
      note: null,
      issue: null,
      sanction,
      searchKey: 'sanktionsabgleich sanktionen',
    });

  tasks.sort(compareTasks);
  const counts = Object.fromEntries(TASK_KINDS.map((k) => [k, 0])) as Record<TaskKind, number>;
  for (const t of tasks) counts[t.kind] += 1;
  return ok({
    tasks,
    counts,
    total: tasks.length,
    noMandates: state.mandates.length === 0,
    openIssues: state.issues.length,
  });
}

export const TASK_FILTERS = ['alle', ...TASK_KINDS] as const;
export type TaskFilter = (typeof TASK_FILTERS)[number];

export interface TaskQuery {
  filter: TaskFilter;
  search: string;
}

export const DEFAULT_TASK_QUERY: TaskQuery = { filter: 'alle', search: '' };

/** Filter by kind and search in number and name; the order of the list is kept. */
export function queryTasks(tasks: readonly Task[], q: TaskQuery): Task[] {
  const needle = q.search.trim().toLowerCase();
  return tasks.filter(
    (t) =>
      (q.filter === 'alle' || t.kind === q.filter) &&
      (needle === '' || t.searchKey.includes(needle)),
  );
}
