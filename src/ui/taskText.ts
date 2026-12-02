// Texts of a task (kept apart from the components): the line that says what is due, and the second line of a dunning task.
import { LIST_UI as L, TASK_UI as T, formatDateDe } from './texts.ts';
import type { Task } from './viewmodel/taskList.ts';

const stage = (s: string) => T.stageNames[s] ?? s;

/** The line that says what is due. Dunning shows ONLY the state ("Stufe Mahnung seit 3 Tagen"): nothing is sent by gwg. */
export function taskMainLine(t: Task): string {
  const days = t.days ?? 0;
  switch (t.kind) {
    case 'remind':
      return T.stageLine(stage('erinnerung'), -days);
    case 'warn':
      return T.stageLine(stage('androhung'), -days);
    case 'escalate':
      return T.stageLine(stage('eskalation'), -days);
    case 'review': {
      const d = formatDateDe(t.date ?? '');
      return days < 0
        ? T.reviewOverdue(d, -days)
        : days === 0
          ? T.reviewToday(d)
          : T.reviewSoon(d, days);
    }
    case 'retention': {
      const d = formatDateDe(t.date ?? '');
      return days <= 0 ? T.retentionReached(d, -days) : T.retentionSoon(d, days);
    }
    case 'id-missing':
      return t.note === 'ohne-anforderung' ? T.idMissingNoRequest : T.idMissing;
    case 'incomplete':
      return T.incomplete;
    case 'unclassified':
      return T.unclassified;
    case 'invalid':
      return T.invalid;
    case 'sanctions':
      return t.sanction ? T.sanctionLine(t.sanction) : '';
    case 'issue':
      return t.issue
        ? T.issue(
            L.issueKinds[t.issue.kind] ?? t.issue.kind,
            formatDateDe(t.issue.since),
            t.issue.text,
          )
        : '';
  }
}

/** Dunning: days since the first request and the next step; null for every other kind. */
export function taskDunningLine(t: Task): string | null {
  if (t.sinceFirstRequest === null) return null;
  const next = t.nextStage
    ? T.nextStage(stage(t.nextStage.stage), t.nextStage.inDays)
    : T.lastStage;
  return `${T.sinceFirst(t.sinceFirstRequest)} · ${next}`;
}
