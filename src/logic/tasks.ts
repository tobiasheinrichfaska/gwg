import { DUNNING_STEPS } from './config.ts';
import { isOpenSanction } from './auditReport.ts';
import type { AppData, DateKey, Mandate } from './model.ts';
import { dunningStage, nextReviewDate, retentionDueFrom } from './rules.ts';
import { addDays, daysBetween } from './time.ts';

export type TaskKind =
  | 'ueberfaellig'
  | 'bald-faellig'
  | 'mahnen'
  | 'eskalieren'
  | 'kuendigen'
  | 'loeschen'
  | 'klassifizieren'
  | 'sanktion-klaeren';

export interface Task {
  kind: TaskKind;
  mandateId: string;
  dueOn: DateKey | null;
  /** German, short; suggests ("prüfen", "erwägen"), never decides. */
  text: string;
  severity: 1 | 2 | 3;
}

const plural = (n: number) => (n === 1 ? '1 Tag' : `${n} Tagen`);

function dunningTask(m: Mandate, today: DateKey): Task | null {
  if (m.idStatus !== 'unvollstaendig' && m.idStatus !== 'leer') return null;
  const stage = dunningStage(m.firstRequestOn, today);
  if (stage === 'keine' || m.firstRequestOn === null) return null;
  const step = DUNNING_STEPS.find((s) => s.stage === stage);
  const dueOn = addDays(m.firstRequestOn, step?.day ?? 0);
  if (stage === 'eskalation') {
    return {
      kind: 'eskalieren',
      mandateId: m.id,
      dueOn,
      severity: 3,
      text: 'Unterlagen fehlen trotz Mahnstufen: Eskalation prüfen',
    };
  }
  return {
    kind: 'mahnen',
    mandateId: m.id,
    dueOn,
    severity: stage === 'androhung' ? 2 : 1,
    text:
      stage === 'androhung'
        ? 'Unterlagen fehlen: Androhung prüfen'
        : 'Unterlagen fehlen: Erinnerung prüfen',
  };
}

/** Open work as of `today`, most urgent first. Only suggests; a human decides every step. */
export function buildTasks(data: AppData, today: DateKey, horizonDays = 30): Task[] {
  const tasks: Task[] = [];
  const horizon = addDays(today, horizonDays);

  for (const m of data.mandates) {
    if (!m.active) {
      const due = retentionDueFrom(m.endedOn);
      if (due !== null && due <= horizon) {
        const late = due <= today;
        tasks.push({
          kind: 'loeschen',
          mandateId: m.id,
          dueOn: due,
          severity: late ? 2 : 1,
          text: late
            ? 'Aufbewahrungsfrist abgelaufen: Löschung prüfen'
            : `Aufbewahrungsfrist endet in ${plural(daysBetween(today, due))}`,
        });
      }
      continue;
    }

    if (m.idStatus === 'vollstaendig') {
      const due = nextReviewDate(m, data.groups);
      if (due !== null) {
        if (due < today) {
          tasks.push({
            kind: 'ueberfaellig',
            mandateId: m.id,
            dueOn: due,
            severity: 2,
            text: `Prüfung überfällig seit ${plural(daysBetween(due, today))}`,
          });
        } else if (due <= horizon) {
          tasks.push({
            kind: 'bald-faellig',
            mandateId: m.id,
            dueOn: due,
            severity: 1,
            text:
              due === today
                ? 'Prüfung heute fällig'
                : `Prüfung fällig in ${plural(daysBetween(today, due))}`,
          });
        }
      }
    }

    const dun = dunningTask(m, today);
    if (dun) tasks.push(dun);

    if (m.idStatus === 'eskalation') {
      tasks.push({
        kind: 'kuendigen',
        mandateId: m.id,
        dueOn: null,
        severity: 3,
        text: 'Kündigung der Geschäftsbeziehung erwägen',
      });
    }

    if (m.riskGroupId === null) {
      tasks.push({
        kind: 'klassifizieren',
        mandateId: m.id,
        dueOn: null,
        severity: 2,
        text: 'Risikogruppe zuordnen',
      });
    }
  }

  // Open yellow/red screening results: one task per active mandate, worst result decides severity.
  const mandateOfPerson = new Map(data.persons.map((p) => [p.id, p.mandateId]));
  const open = new Map<string, { red: boolean; n: number }>();
  for (const c of data.sanctionChecks.filter(isOpenSanction)) {
    const mid = mandateOfPerson.get(c.personId);
    if (mid === undefined) continue;
    const cur = open.get(mid) ?? { red: false, n: 0 };
    open.set(mid, { red: cur.red || c.result === 'rot', n: cur.n + 1 });
  }
  for (const [mid, { red, n }] of open) {
    if (!data.mandates.some((m) => m.id === mid && m.active)) continue;
    tasks.push({
      kind: 'sanktion-klaeren',
      mandateId: mid,
      dueOn: null,
      severity: red ? 3 : 2,
      text: `Sanktionstreffer prüfen (${n} offen${red ? ', davon rot' : ''})`,
    });
  }

  return tasks.sort(
    (a, b) =>
      b.severity - a.severity ||
      (a.dueOn ?? '9999-12-31').localeCompare(b.dueOn ?? '9999-12-31') ||
      a.mandateId.localeCompare(b.mandateId),
  );
}
