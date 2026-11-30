// "Pflege > Aufgaben": who has to be looked at today. Thin: every task comes from `viewmodel/taskList.ts` (which asks src/logic/);
// a task leads into the mandate and offers the quick action of round 27 that fits it (no new write path). gwg sends nothing.
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  DUE_SOON_DAYS,
  DUNNING_STEPS,
  RETENTION_YEARS,
  REVIEW_INTERVAL_MONTHS,
  effectiveRiskClass,
  type AppState,
  type DateKey,
  type Reason,
} from '../logic/index.ts';
import { QuickActions, SavedView } from './EditPage.tsx';
import { editErrorText } from './editText.ts';
import { MandateViews } from './MandateViews.tsx';
import { Windowed } from './Windowed.tsx';
import { useApp } from './state/context.ts';
import { useToday } from './state/useToday.ts';
import { taskDunningLine, taskMainLine } from './taskText.ts';
import { LIST_UI as L, NAV_TEXTS, TASK_UI as T, EDIT_UI as E } from './texts.ts';
import { reasonOk, saveRetentionHandled, type Saved } from './viewmodel/editFlow.ts';
import {
  DEFAULT_TASK_QUERY,
  TASK_FILTERS,
  TASK_KINDS,
  queryTasks,
  quickKindsFor,
  taskList,
  type Task,
  type TaskFilter,
  type TaskQuery,
} from './viewmodel/taskList.ts';

/** Height of one task card in px (four lines, each cut with an ellipsis). */
export const TASK_ROW_HEIGHT = 152;

const PROPOSAL = T.proposal(
  DUNNING_STEPS.map((s) => s.day).join('/'),
  DUE_SOON_DAYS,
  [REVIEW_INTERVAL_MONTHS.niedrig, REVIEW_INTERVAL_MONTHS.normal, REVIEW_INTERVAL_MONTHS.hoch].join(
    '/',
  ),
);

function statusLine(state: AppState, t: Task): string {
  const m = t.index === null ? null : state.mandates[t.index];
  if (t.kind === 'sanctions') return T.sanctionHint;
  if (!m) return T.noMandateForIssue;
  return T.statusLine(
    L.idStatus[m.idStatus] ?? m.idStatus,
    L.risk(effectiveRiskClass(m, state.riskGroups), m.isPep),
  );
}

function TaskCard({
  t,
  state,
  pos,
  size,
  onOpen,
}: {
  t: Task;
  state: AppState;
  pos: number;
  size: number;
  onOpen: () => void;
}) {
  const kind = T.kinds[t.kind] ?? t.kind;
  return (
    <li
      key={t.key}
      role="listitem"
      aria-posinset={pos}
      aria-setsize={size}
      style={{ height: TASK_ROW_HEIGHT }}
    >
      <button
        type="button"
        className={`mrow${t.urgency === 'ueberfaellig' ? ' mrow-flag' : ''}`}
        data-testid="task-row"
        data-id={t.id}
        data-kind={t.kind}
        data-urgency={t.urgency}
        aria-label={t.kind === 'sanctions' ? kind : T.openRow(kind, t.id, t.name)}
        onClick={onOpen}
      >
        <span className="mrow-title">
          {t.kind === 'sanctions' ? kind : `${kind} · ${t.id} · ${t.name}`}
        </span>
        <span className={t.urgency === 'ueberfaellig' ? 'mrow-strong' : undefined}>
          {taskMainLine(t)}
        </span>
        <span>{taskDunningLine(t) ?? statusLine(state, t)}</span>
        <span>{T.urgency[t.urgency]}</span>
      </button>
    </li>
  );
}

type View =
  | { kind: 'list' }
  | { kind: 'task'; task: Task }
  | { kind: 'mandate'; id: string }
  | { kind: 'saved'; saved: Saved }
  | { kind: 'handled'; id: string; generation: number };

/** "Löschung/Prüfung erledigt vermerken": only a note in the log, gwg deletes nothing. Offered once the retention date is reached. */
function RetentionAction({ task, onSaved }: { task: Task; onSaved: (generation: number) => void }) {
  const { controller } = useApp();
  const [reason, setReason] = useState<string>(T.retentionReasonDefault);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<Reason | null>(null);
  const reached = (task.days ?? 1) <= 0;
  const run = async () => {
    if (!reasonOk(reason) || saving) return;
    setSaving(true);
    setError(null);
    const r = await saveRetentionHandled(controller, task.id, reason);
    setSaving(false);
    if (r.ok) onSaved(r.value.info.generation);
    else setError(r.reason);
  };
  return (
    <section aria-labelledby="retention-action-title" data-testid="retention-action">
      <h3 id="retention-action-title">{T.retentionActionTitle}</h3>
      <p className="box box-warn" data-testid="retention-action-warn">
        {T.retentionActionWarn}
      </p>
      {!reached ? (
        <p className="muted" data-testid="retention-not-yet">
          {T.retentionNotYet}
        </p>
      ) : (
        <>
          <label>
            {T.retentionReasonLabel}
            <input
              type="text"
              value={reason}
              maxLength={500}
              onChange={(e) => {
                setReason(e.target.value);
                setError(null);
              }}
              data-testid="retention-reason"
            />
          </label>
          {error !== null && (
            <p
              role="alert"
              className="box box-error"
              data-testid="retention-error"
              data-reason={error}
            >
              <strong>{T.retentionFailed}:</strong> {editErrorText(error)}
            </p>
          )}
          <button
            type="button"
            className="btn btn-primary"
            disabled={!reasonOk(reason) || saving}
            onClick={() => void run()}
            data-testid="retention-confirm"
          >
            {saving ? T.retentionSaving : T.retentionConfirm}
          </button>
        </>
      )}
    </section>
  );
}

function TaskPanel({
  state,
  task,
  today,
  onBack,
  onOpenMandate,
  onSaved,
  onHandled,
}: {
  state: AppState;
  task: Task;
  today: DateKey;
  onBack: () => void;
  onOpenMandate: () => void;
  onSaved: (s: Saved) => void;
  onHandled: (generation: number) => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  const m = task.index === null ? null : (state.mandates[task.index] ?? null);
  const quick = quickKindsFor(task.kind);
  const dunning = taskDunningLine(task);
  return (
    <section data-testid="task-panel" aria-labelledby="task-title">
      <button type="button" className="btn" onClick={onBack} data-testid="task-back">
        {T.back}
      </button>
      <h2 id="task-title" ref={heading} tabIndex={-1} data-testid="task-title">
        {task.kind === 'sanctions'
          ? (T.kinds.sanctions ?? '')
          : T.taskTitle(T.kinds[task.kind] ?? task.kind, task.id)}
      </h2>
      {task.kind !== 'sanctions' && <p>{task.name}</p>}
      <p data-testid="task-main">{taskMainLine(task)}</p>
      {dunning && <p>{dunning}</p>}
      <p className="muted">{statusLine(state, task)}</p>
      {(task.kind === 'remind' || task.kind === 'warn' || task.kind === 'escalate') && (
        <p className="box box-info">{T.noSend}</p>
      )}
      {task.kind === 'retention' && (
        <p className="box box-warn" data-testid="task-retention-note">
          {T.retentionHuman}
        </p>
      )}
      {m && (
        <button
          type="button"
          className="btn btn-primary"
          onClick={onOpenMandate}
          data-testid="task-open-mandate"
        >
          {T.openMandate}
        </button>
      )}
      {m && quick.length > 0 && (
        <>
          <h3>{T.quickTitle}</h3>
          <p className="muted">{T.nothingSent}</p>
          <QuickActions state={state} mandate={m} today={today} onSaved={onSaved} only={quick} />
        </>
      )}
      {m && task.kind === 'retention' && <RetentionAction task={task} onSaved={onHandled} />}
      {m && quick.length === 0 && task.kind !== 'retention' && <p className="muted">{T.noQuick}</p>}
      {task.kind === 'sanctions' && <p className="muted">{T.sanctionHint}</p>}
    </section>
  );
}

function HandledView({
  id,
  generation,
  onContinue,
}: {
  id: string;
  generation: number;
  onContinue: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  return (
    <>
      <p role="status" aria-live="polite" data-testid="edit-live" className="live">
        {`${T.retentionSavedTitle}. ${T.retentionSaved(generation, id)}`}
      </p>
      <section data-testid="retention-done" aria-labelledby="handled-title">
        <h2 id="handled-title" ref={heading} tabIndex={-1} data-testid="retention-done-title">
          {T.retentionSavedTitle}
        </h2>
        <p>{T.retentionSaved(generation, id)}</p>
        <button type="button" className="btn btn-primary" onClick={onContinue}>
          {T.savedBack}
        </button>
      </section>
    </>
  );
}

export function TasksPage() {
  const { controller, snapshot } = useApp();
  const state = snapshot.state;
  const today = useToday(controller.todayKey);
  const [query, setQuery] = useState<TaskQuery>(DEFAULT_TASK_QUERY);
  const [view, setView] = useState<View>({ kind: 'list' });
  const result = useMemo(() => (state ? taskList(state, today) : null), [state, today]);
  const all = result?.ok ? result.value : null;
  const shown = useMemo(() => (all ? queryTasks(all.tasks, query) : []), [all, query]);
  if (!state || !all) return null;
  const toList = () => setView({ kind: 'list' });

  if (view.kind !== 'list') {
    return (
      <article className="page">
        <h1>{T.title}</h1>
        {view.kind === 'task' && (
          <>
            <p role="status" aria-live="polite" data-testid="edit-live" className="live" />
            <TaskPanel
              state={state}
              task={view.task}
              today={today}
              onBack={toList}
              onOpenMandate={() => setView({ kind: 'mandate', id: view.task.id })}
              onSaved={(saved) => setView({ kind: 'saved', saved })}
              onHandled={(generation) => setView({ kind: 'handled', id: view.task.id, generation })}
            />
          </>
        )}
        {view.kind === 'mandate' && (
          <MandateViews state={state} id={view.id} today={today} onBack={toList} focusHeading />
        )}
        {view.kind === 'handled' && (
          <HandledView id={view.id} generation={view.generation} onContinue={toList} />
        )}
        {view.kind === 'saved' && (
          <>
            <p role="status" aria-live="polite" data-testid="edit-live" className="live">
              {`${E.savedTitle}. ${E.savedText(view.saved.info.generation)}`}
            </p>
            <SavedView saved={view.saved} groups={state.riskGroups} onContinue={toList} />
          </>
        )}
      </article>
    );
  }

  return (
    <article className="page">
      <h1>{T.title}</h1>
      <p>{T.intro}</p>
      <p className="box box-info">{T.noSend}</p>
      <p className="muted" data-testid="task-proposal">
        {PROPOSAL}
      </p>
      <p className="muted" data-testid="task-retention-rule">
        {T.retentionRule(RETENTION_YEARS)}
      </p>
      {all.noMandates ? (
        <section className="box box-info">
          <h2>{T.noMandatesTitle}</h2>
          <p>{T.noMandates}</p>
        </section>
      ) : (
        <>
          <h2>{T.countsTitle}</h2>
          <ul data-testid="task-counts" className="facts-list">
            {TASK_KINDS.map((k) => (
              <li key={k} data-kind={k}>
                {T.kinds[k]}: {all.counts[k]}
              </li>
            ))}
          </ul>
          {all.total === 0 ? (
            <section className="box box-info" data-testid="task-empty">
              <h2>{T.emptyTitle}</h2>
              <p>{T.empty}</p>
            </section>
          ) : (
            <>
              <div className="controls">
                <label>
                  {T.searchLabel}
                  <input
                    type="search"
                    value={query.search}
                    onChange={(e) => setQuery({ ...query, search: e.target.value })}
                    data-testid="task-search"
                  />
                </label>
                <label>
                  {T.filterLabel}
                  <select
                    value={query.filter}
                    onChange={(e) => setQuery({ ...query, filter: e.target.value as TaskFilter })}
                    data-testid="task-filter"
                  >
                    {TASK_FILTERS.map((f) => (
                      <option key={f} value={f}>
                        {f === 'alle' ? T.all : T.kinds[f]} (
                        {f === 'alle' ? all.total : all.counts[f]})
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <p role="status" data-testid="task-count">
                {T.count(shown.length, all.total)}
              </p>
              {shown.length === 0 ? (
                <p>{T.noMatch}</p>
              ) : (
                <Windowed
                  key={`${query.filter}|${query.search}`}
                  items={shown}
                  rowHeight={TASK_ROW_HEIGHT}
                  label={NAV_TEXTS.pages.aufgaben}
                  testId="task-list"
                  renderRow={(t, pos) => (
                    <TaskCard
                      key={t.key}
                      t={t}
                      state={state}
                      pos={pos}
                      size={shown.length}
                      onOpen={() => setView({ kind: 'task', task: t })}
                    />
                  )}
                />
              )}
            </>
          )}
        </>
      )}
    </article>
  );
}
