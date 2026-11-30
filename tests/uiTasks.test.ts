import {
  DUE_SOON_DAYS,
  DUNNING_STEPS,
  addDays,
  emptyAppState,
  type AppState,
  type Mandate,
  type MergeIssue,
} from '../src/logic/index.ts';
import {
  TASK_KINDS,
  queryTasks,
  quickKindsFor,
  taskList,
  type Task,
  type TaskKind,
} from '../src/ui/viewmodel/taskList.ts';
import { taskDunningLine, taskMainLine } from '../src/ui/taskText.ts';
import { mandate } from './helpers.ts';
import { TODAY, rng, value } from './storeHelpers.ts';

const stateOf = (mandates: Mandate[], issues: MergeIssue[] = []): AppState => ({
  ...emptyAppState(TODAY),
  mandates,
  issues,
});
const tasks = (mandates: Mandate[], today = TODAY, issues: MergeIssue[] = []): Task[] =>
  value(taskList(stateOf(mandates, issues), today)).tasks.filter((t) => t.kind !== 'sanctions');
const kinds = (mandates: Mandate[], today = TODAY): TaskKind[] =>
  tasks(mandates, today).map((t) => t.kind);

/** An active mandate with open identification whose first request was `days` days before TODAY. */
const requested = (days: number, over: Partial<Mandate> = {}): Mandate =>
  mandate({
    idStatus: 'unvollstaendig',
    lastCheckOn: null,
    firstRequestOn: addDays(TODAY, -days),
    ...over,
  });

describe('taskList: dunning ladder (14/28/42, starting proposal from config)', () => {
  it('uses the steps of config.ts', () => {
    expect(DUNNING_STEPS.map((s) => s.day)).toEqual([14, 28, 42]);
  });
  it.each([
    // round 29: open identification before the first step is a task of its own (the audit lists it under 'offen')
    [0, ['incomplete']],
    [13, ['incomplete']],
    [14, ['remind']],
    [27, ['remind']],
    [28, ['warn']],
    [41, ['warn']],
    [42, ['escalate']],
    [200, ['escalate']],
  ])('%i days after the first request: %j', (days, expected) => {
    // risk group set, so no "unclassified" noise
    expect(kinds([requested(days)])).toEqual(expected);
  });
  it('shows only the state: days since the step, since the first request, next step', () => {
    const [t] = tasks([requested(17)]);
    expect(t?.kind).toBe('remind');
    expect(t?.days).toBe(-3);
    expect(t?.sinceFirstRequest).toBe(17);
    expect(t?.nextStage).toEqual({ stage: 'androhung', inDays: 11 });
    expect(taskMainLine(t as Task)).toBe('Stufe Erinnerung seit 3 Tagen');
    expect(taskDunningLine(t as Task)).toBe(
      '17 Tage seit der ersten Anforderung · nächste Stufe (Mahnung) in 11 Tagen',
    );
    const [w] = tasks([requested(31)]);
    expect(taskMainLine(w as Task)).toBe('Stufe Mahnung seit 3 Tagen');
    const [e] = tasks([requested(42)]);
    expect(taskMainLine(e as Task)).toBe('Stufe Eskalation heute erreicht');
    expect(taskDunningLine(e as Task)).toContain('letzte Stufe');
    expect(e?.urgency).toBe('ueberfaellig');
  });
  it('no dunning task for an identified, cancelled, inactive or never requested mandate', () => {
    expect(kinds([requested(50, { idStatus: 'vollstaendig', lastCheckOn: '2026-01-01' })])).toEqual(
      [],
    );
    expect(kinds([requested(50, { active: false, endedOn: '2026-01-01' })])).toEqual([]);
    expect(kinds([mandate({ idStatus: 'leer', lastCheckOn: null })])).toEqual(['id-missing']);
  });
});

describe('taskList: review (overdue / due soon)', () => {
  // group M-01 = normal = 24 months
  const m = (lastCheckOn: string) => mandate({ lastCheckOn });
  it('boundary days: 31 days before nothing, 30 days before due, due day, day after overdue', () => {
    // review date = last check + 24 months; pick last checks so that the review date is TODAY +31/+30/0/-1
    expect(kinds([m('2024-12-30')])).toEqual([]); // review 2026-12-30 = +31
    const soon = tasks([m('2024-12-29')]); // 2026-12-29 = +30
    expect(soon.map((t) => [t.kind, t.urgency, t.days])).toEqual([
      ['review', 'faellig', DUE_SOON_DAYS],
    ]);
    const today = tasks([m('2024-11-29')]);
    expect(today.map((t) => [t.kind, t.urgency, t.days])).toEqual([['review', 'faellig', 0]]);
    expect(taskMainLine(today[0] as Task)).toContain('FÄLLIG heute');
    const late = tasks([m('2024-11-28')]);
    expect(late.map((t) => [t.kind, t.urgency, t.days])).toEqual([['review', 'ueberfaellig', -1]]);
    expect(taskMainLine(late[0] as Task)).toContain('ÜBERFÄLLIG seit 1 Tag');
  });
  it('an inactive mandate has no review task', () => {
    expect(
      kinds([mandate({ active: false, endedOn: '2026-01-01', lastCheckOn: '2020-01-01' })]),
    ).toEqual([]);
  });
});

describe('taskList: retention (reached / near) is a hint, nothing is deleted', () => {
  // ended 2020-06-30 -> due 2026-01-01 (5 years after the end of the calendar year); ended 2021-06-30 -> 2027-01-01
  const ended = (endedOn: string) => mandate({ active: false, endedOn, idStatus: 'gekuendigt' });
  it('boundary days around the retention date', () => {
    expect(kinds([ended('2021-06-30')], '2026-12-01')).toEqual([]); // +31
    const soon = tasks([ended('2021-06-30')], '2026-12-02'); // +30
    expect(soon.map((t) => [t.kind, t.urgency, t.days])).toEqual([['retention', 'faellig', 30]]);
    expect(taskMainLine(soon[0] as Task)).toContain('Löschfrist naht');
    const day = tasks([ended('2021-06-30')], '2027-01-01');
    expect(day.map((t) => [t.urgency, t.days])).toEqual([['ueberfaellig', 0]]);
    expect(taskMainLine(day[0] as Task)).toContain('heute erreicht');
    const after = tasks([ended('2021-06-30')], '2027-01-02');
    expect(taskMainLine(after[0] as Task)).toContain('seit 1 Tag');
  });
  it('no task without an end date; no quick action', () => {
    expect(kinds([mandate({ active: false, endedOn: null, idStatus: 'gekuendigt' })])).toEqual([]);
    expect(quickKindsFor('retention')).toEqual([]);
  });
});

describe('taskList: other kinds, sorting, filter', () => {
  it('id-missing, unclassified, invalid, issue', () => {
    const a = mandate({ id: 'A', idStatus: 'leer', lastCheckOn: null, riskGroupId: null });
    const b = mandate({ id: 'B', riskGroupId: 'GIBTSNICHT' });
    const open: MergeIssue = {
      id: 'C',
      kind: 'verschwunden',
      since: '2026-11-01',
      lastSeen: '2026-11-01',
      text: 'nicht mehr im Import',
    };
    const list = tasks([a, b], TODAY, [open]);
    expect(list.map((t) => `${t.kind}:${t.id}`).sort()).toEqual(
      ['id-missing:A', 'unclassified:A', 'invalid:B', 'issue:C'].sort(),
    );
    const issue = list.find((t) => t.kind === 'issue');
    expect(issue?.index).toBeNull();
    expect(taskMainLine(issue as Task)).toContain('verschwunden seit');
  });
  it('an open status without a first request date is listed as identification missing', () => {
    const [t] = tasks([mandate({ idStatus: 'unvollstaendig', lastCheckOn: null })]);
    expect(t?.kind).toBe('id-missing');
    expect(t?.note).toBe('ohne-anforderung');
  });
  it('sorts overdue before due before open, then by date, then kind, then number', () => {
    const list = tasks([
      mandate({ id: 'open', idStatus: 'leer', lastCheckOn: null }),
      mandate({ id: 'due', lastCheckOn: '2024-12-29' }),
      mandate({ id: 'late2', lastCheckOn: '2024-11-20' }),
      mandate({ id: 'late1', lastCheckOn: '2024-11-10' }),
      requested(15, { id: 'rem' }),
    ]);
    expect(list.map((t) => t.id)).toEqual(['late1', 'late2', 'rem', 'due', 'open']);
    expect(list.map((t) => t.urgency)).toEqual([
      'ueberfaellig',
      'ueberfaellig',
      'faellig',
      'faellig',
      'offen',
    ]);
  });
  it('is deterministic whatever the stored order', () => {
    const ms = [
      mandate({ id: '3', lastCheckOn: '2024-11-20' }),
      mandate({ id: '1', lastCheckOn: '2024-11-20' }),
      mandate({ id: '2', idStatus: 'leer', lastCheckOn: null }),
    ];
    const a = tasks(ms).map((t) => t.id);
    const b = tasks([...ms].reverse()).map((t) => t.id);
    expect(a).toEqual(b);
  });
  it('counts per kind, filter and search', () => {
    const r = value(
      taskList(
        stateOf([
          mandate({ id: '100', name: 'Alpha', idStatus: 'leer', lastCheckOn: null }),
          mandate({ id: '200', name: 'Beta', idStatus: 'leer', lastCheckOn: null }),
          mandate({ id: '300', name: 'Gamma', lastCheckOn: '2024-11-01' }),
        ]),
        TODAY,
      ),
    );
    expect(r.counts['id-missing']).toBe(2);
    expect(r.counts.review).toBe(1);
    expect(r.counts.sanctions).toBe(1); // round 34: no list loaded
    expect(r.total).toBe(4);
    expect(queryTasks(r.tasks, { filter: 'id-missing', search: '' })).toHaveLength(2);
    expect(queryTasks(r.tasks, { filter: 'alle', search: ' beta ' }).map((t) => t.id)).toEqual([
      '200',
    ]);
    expect(queryTasks(r.tasks, { filter: 'review', search: 'alpha' })).toEqual([]);
  });
  it('flags an empty state and an invalid day; an empty list is not "all fine" for no mandates', () => {
    const r = value(taskList(stateOf([]), TODAY));
    expect(r.noMandates).toBe(true);
    expect(taskList(stateOf([]), '2026-13-40').ok).toBe(false);
  });
  it('quick actions per kind come from round 27 only', () => {
    for (const k of TASK_KINDS)
      for (const q of quickKindsFor(k))
        expect(['identified', 'firstRequest', 'reviewed']).toContain(q);
    expect(quickKindsFor('review')).toEqual(['reviewed']);
    expect(quickKindsFor('id-missing')).toContain('firstRequest');
  });
});

describe('taskList: size and fuzz', () => {
  it('50 000 mandates in under 3 seconds', () => {
    const rnd = rng(7);
    const ms: Mandate[] = [];
    for (let i = 0; i < 50_000; i++) {
      const r = rnd();
      ms.push(
        mandate({
          id: String(100000 + i),
          name: `Muster ${i}`,
          idStatus: r < 0.2 ? 'leer' : r < 0.4 ? 'unvollstaendig' : 'vollstaendig',
          firstRequestOn: r < 0.4 ? addDays(TODAY, -Math.floor(rnd() * 60)) : null,
          lastCheckOn: r < 0.2 ? null : addDays(TODAY, -Math.floor(rnd() * 900)),
          riskGroupId: rnd() < 0.1 ? null : 'M-01',
          active: rnd() < 0.9,
          endedOn: null,
        }),
      );
    }
    const t0 = Date.now();
    const r = taskList(stateOf(ms), TODAY);
    const ms1 = Date.now() - t0;
    expect(r.ok).toBe(true);
    expect(ms1).toBeLessThan(3000);
  });
  it('3000 random states: never throws, sorted, counts add up', () => {
    const rnd = rng(11);
    const pick = <T>(a: readonly T[]): T => a[Math.floor(rnd() * a.length)] as T;
    for (let i = 0; i < 3000; i++) {
      const n = Math.floor(rnd() * 6);
      const ms: Mandate[] = [];
      for (let j = 0; j < n; j++) {
        const active = rnd() < 0.7;
        ms.push(
          mandate({
            id: `m${j}`,
            active,
            idStatus: pick(['leer', 'unvollstaendig', 'vollstaendig', 'eskalation', 'gekuendigt']),
            riskGroupId: pick([null, 'M-01', 'N-01', 'H-01', 'X-99']),
            isPep: rnd() < 0.2,
            firstRequestOn: rnd() < 0.5 ? addDays(TODAY, Math.floor(rnd() * 120) - 60) : null,
            lastCheckOn: rnd() < 0.6 ? addDays(TODAY, Math.floor(rnd() * 1500) - 700) : null,
            endedOn: active ? null : rnd() < 0.7 ? addDays(TODAY, -Math.floor(rnd() * 3000)) : null,
          }),
        );
      }
      const r = value(taskList(stateOf(ms), TODAY));
      expect(Object.values(r.counts).reduce((a, b) => a + b, 0)).toBe(r.tasks.length);
      const rank = { ueberfaellig: 0, faellig: 1, offen: 2 };
      for (let k = 1; k < r.tasks.length; k++)
        expect(rank[(r.tasks[k - 1] as Task).urgency]).toBeLessThanOrEqual(
          rank[(r.tasks[k] as Task).urgency],
        );
    }
  });
});
