// "Mandanten > Liste": the stored mandates with deadlines, filters, search, sorting and a read-only detail. No rules here:
// every value comes from the view model (`viewmodel/mandateList.ts`), which asks src/logic/.
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  effectiveLegalForms,
  type AppState,
  type DateKey,
  type DatevMandateField,
  type EditChange,
  type LegalForm,
  type MergeValue,
  type RiskGroup,
} from '../logic/index.ts';
import { ChangeLines, EditMandateView, QuickActions, SavedView } from './EditPage.tsx';
import { useApp } from './state/context.ts';
import { useToday } from './state/useToday.ts';
import { EDIT_UI as E, IMPORT_UI as I, LIST_UI as L, NAV_TEXTS, formatDateDe } from './texts.ts';
import type { Saved } from './viewmodel/editFlow.ts';
import { fieldValueText } from './viewmodel/importFlow.ts';
import {
  DEFAULT_QUERY,
  LIST_FILTERS,
  LIST_SORTS,
  filterCounts,
  mandateDetail,
  mandateRows,
  queryRows,
  windowRange,
  type ListFilter,
  type ListQuery,
  type ListSort,
  type MandateRow,
} from './viewmodel/mandateList.ts';

/** Height of one row in px: every row has the same lines (each cut with an ellipsis, never wrapped), so the window can be computed. */
export const ROW_HEIGHT = 152;

function dueText(r: MandateRow): string | null {
  if (r.dueFlag === 'keine' || r.dueInDays === null) return null;
  if (r.dueFlag === 'ueberfaellig') return L.dueOverdue(r.dueInDays);
  return r.dueInDays === 0 ? L.dueToday : L.dueSoon(r.dueInDays);
}

function reviewLine(r: MandateRow): string {
  if (!r.valid) return L.invalidRecord;
  if (r.status !== 'aktiv') return L.noReview;
  const flag = dueText(r);
  if (r.nextReview === null) return L.noReview;
  return flag
    ? `${L.reviewDate(formatDateDe(r.nextReview))}: ${flag}`
    : L.reviewDate(formatDateDe(r.nextReview));
}

function lastLine(r: MandateRow): string {
  const parts: string[] = [];
  if (r.dunning !== 'keine') parts.push(L.dunningLabel(L.dunning[r.dunning] ?? r.dunning));
  if (r.retentionFrom !== null)
    parts.push(L.retention(formatDateDe(r.retentionFrom), r.retentionDue));
  return parts.length > 0 ? parts.join(' · ') : L.none;
}

function RowCard({
  r,
  onOpen,
  pos,
  size,
}: {
  r: MandateRow;
  onOpen: () => void;
  pos: number;
  size: number;
}) {
  const flagged = r.dueFlag !== 'keine' || r.retentionDue;
  return (
    <li role="listitem" aria-posinset={pos} aria-setsize={size} style={{ height: ROW_HEIGHT }}>
      <button
        type="button"
        className={`mrow${flagged ? ' mrow-flag' : ''}`}
        data-testid="mandate-row"
        data-id={r.id}
        aria-label={L.openRow(r.id, r.name)}
        onClick={onOpen}
      >
        <span className="mrow-title">
          {r.id} · {r.name}
        </span>
        <span>
          {r.legalFormLabel} · {L.status[r.status]}
        </span>
        <span>{L.risk(r.riskClass, r.isPep)}</span>
        <span>{L.idStatus[r.idStatus]}</span>
        <span className={r.dueFlag === 'ueberfaellig' ? 'mrow-strong' : undefined}>
          {reviewLine(r)}
        </span>
        <span className={r.retentionDue ? 'mrow-strong' : undefined}>{lastLine(r)}</span>
      </button>
    </li>
  );
}

function WindowedList({
  rows,
  onOpen,
}: {
  rows: readonly MandateRow[];
  onOpen: (r: MandateRow) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [height, setHeight] = useState(520);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setHeight(el.clientHeight || 520);
    measure();
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    ro?.observe(el);
    return () => ro?.disconnect();
  }, []);
  const w = windowRange({
    total: rows.length,
    rowHeight: ROW_HEIGHT,
    scrollTop,
    viewportHeight: height,
  });
  return (
    <div
      ref={box}
      className="mlist"
      data-testid="mandate-list"
      tabIndex={0}
      aria-label={NAV_TEXTS.pages.liste}
      onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
    >
      <ul
        role="list"
        style={{ height: w.totalHeight, paddingTop: w.padTop }}
        className="mlist-inner"
      >
        {rows.slice(w.start, w.end).map((r, i) => (
          <RowCard
            key={r.index}
            r={r}
            pos={w.start + i + 1}
            size={rows.length}
            onOpen={() => onOpen(r)}
          />
        ))}
      </ul>
    </div>
  );
}

const fl = (k: string) => L.fields[k] ?? k;
const yesNo = (b: boolean) => (b ? L.yes : L.no);
const date = (d: DateKey | null) => (d === null ? L.none : formatDateDe(d));

function Detail({
  state,
  id,
  today,
  onBack,
  onEdit,
  onSaved,
}: {
  state: AppState;
  id: string;
  today: DateKey;
  onBack: () => void;
  onEdit: () => void;
  onSaved: (s: Saved) => void;
}) {
  const d = useMemo(() => mandateDetail(state, id, today), [state, id, today]);
  const forms = useMemo(() => effectiveLegalForms(state.legalFormBook), [state.legalFormBook]);
  if (!d)
    return (
      <>
        <button type="button" className="btn" onClick={onBack}>
          {L.back}
        </button>
        <p>{L.none}</p>
      </>
    );
  const m = d.mandate;
  const r = d.row;
  const group = state.riskGroups.find((g) => g.id === m.riskGroupId);
  const rows: [string, string][] = [
    [fl('id'), m.id],
    [fl('name'), m.name],
    [fl('legalForm'), forms.find((f) => f.key === m.legalForm)?.label ?? m.legalForm],
    [fl('status'), L.status[r.status] ?? r.status],
    [fl('active'), yesNo(m.active)],
    [fl('idStatus'), L.idStatus[m.idStatus] ?? m.idStatus],
    [
      fl('riskGroup'),
      m.riskGroupId === null
        ? L.notClassified
        : `${m.riskGroupId}${group ? ` – ${group.name}` : ''}`,
    ],
    [fl('riskClass'), r.riskClass ?? L.notClassified],
    [fl('riskReason'), m.riskReason === '' ? L.none : m.riskReason],
    [fl('isPep'), yesNo(m.isPep)],
    [fl('firstRequestOn'), date(m.firstRequestOn)],
    [fl('lastCheckOn'), date(m.lastCheckOn)],
    [fl('endedOn'), date(m.endedOn)],
  ];
  return (
    <section data-testid="mandate-detail">
      <button type="button" className="btn" onClick={onBack}>
        {L.back}
      </button>
      <h2>{L.detailTitle(m.id)}</h2>
      {d.duplicate && <p className="box box-warn">{L.detailDuplicate}</p>}
      <p className="box box-info">{L.editHint}</p>
      <button type="button" className="btn btn-primary" onClick={onEdit} data-testid="edit-open">
        {E.button}
      </button>
      <QuickActions state={state} mandate={m} today={today} onSaved={onSaved} />
      <dl className="facts">
        {rows.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      <h3>{L.deadlinesTitle}</h3>
      <dl className="facts">
        <div>
          <dt>{L.nextReview}</dt>
          <dd>{reviewLine(r)}</dd>
        </div>
        <div>
          <dt>{L.dunningStage}</dt>
          <dd>{L.dunning[r.dunning] ?? r.dunning}</dd>
        </div>
        <div>
          <dt>{L.retentionFrom}</dt>
          <dd>
            {r.retentionFrom === null
              ? L.none
              : L.retention(formatDateDe(r.retentionFrom), r.retentionDue)}
          </dd>
        </div>
      </dl>
      <h3>{L.auditTitle}</h3>
      <p>
        {r.exceptions.length === 0
          ? L.auditNone
          : r.exceptions.map((e) => L.auditLists[e] ?? e).join(', ')}
      </p>
      <h3>{L.issuesTitle}</h3>
      {d.issues.length === 0 ? (
        <p>{L.issuesNone}</p>
      ) : (
        <ul>
          {d.issues.map((i) => (
            <li key={`${i.id}/${i.kind}`}>
              {L.issueLine(L.issueKinds[i.kind] ?? i.kind, formatDateDe(i.since), i.text)}
            </li>
          ))}
        </ul>
      )}
      <h3>{L.logTitle}</h3>
      {d.log.length === 0 ? (
        <p>{L.logNone}</p>
      ) : (
        <ul>
          {d.log.map((e, i) => (
            <li key={i}>
              {formatDateDe(e.at)}: {e.text}
              {e.kind === 'mandate-edit'
                ? editLogFields(e.record, state.riskGroups)
                : logFields(e.record, forms)}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function editLogFields(record: unknown, groups: readonly RiskGroup[]) {
  const r = record as { fields?: EditChange[]; reason?: unknown } | null;
  if (!r || !Array.isArray(r.fields)) return null;
  return (
    <>
      <ChangeLines changes={r.fields} groups={groups} />
      {typeof r.reason === 'string' && <p>{E.logReason(r.reason)}</p>}
    </>
  );
}

function logFields(record: unknown, forms: readonly LegalForm[]) {
  const fields = (
    record as {
      fields?: { field: DatevMandateField; before: MergeValue; after: MergeValue }[];
    } | null
  )?.fields;
  if (!Array.isArray(fields)) return null;
  const show = (field: DatevMandateField, v: MergeValue) =>
    fieldValueText(
      field,
      v,
      forms,
      { active: I.valueActive, inactive: I.valueInactive },
      formatDateDe,
    ) ?? I.valueNone;
  return (
    <ul>
      {fields.map((f) => (
        <li key={f.field}>
          {L.logChange(
            I.fieldLabels[f.field] ?? f.field,
            show(f.field, f.before),
            show(f.field, f.after),
          )}
        </li>
      ))}
    </ul>
  );
}

type View =
  | { kind: 'list' }
  | { kind: 'detail'; id: string }
  | { kind: 'edit'; id: string }
  | { kind: 'saved'; id: string; saved: Saved };

export function MandateListPage() {
  const { controller, snapshot } = useApp();
  const state = snapshot.state;
  const today = useToday(controller.todayKey);
  const [query, setQuery] = useState<ListQuery>(DEFAULT_QUERY);
  const [view, setView] = useState<View>({ kind: 'list' });
  const rows = useMemo(() => (state ? mandateRows(state, today) : []), [state, today]);
  const counts = useMemo(() => filterCounts(rows), [rows]);
  const shown = useMemo(() => queryRows(rows, query), [rows, query]);
  if (!state) return null;
  // one live region that is always there: the result of a save is read out from here (the heading of the result gets the focus)
  const live = (
    <p role="status" aria-live="polite" data-testid="edit-live" className="live">
      {view.kind === 'saved' ? `${E.savedTitle}. ${E.savedText(view.saved.info.generation)}` : ''}
    </p>
  );
  if (view.kind !== 'list') {
    const toDetail = () => setView({ kind: 'detail', id: view.id });
    const toSaved = (saved: Saved) => setView({ kind: 'saved', id: view.id, saved });
    return (
      <article className="page">
        <h1>{NAV_TEXTS.pages.liste}</h1>
        {live}
        {view.kind === 'detail' && (
          <Detail
            state={state}
            id={view.id}
            today={today}
            onBack={() => setView({ kind: 'list' })}
            onEdit={() => setView({ kind: 'edit', id: view.id })}
            onSaved={toSaved}
          />
        )}
        {view.kind === 'edit' && (
          <EditMandateView
            state={state}
            id={view.id}
            today={today}
            onCancel={toDetail}
            onSaved={toSaved}
          />
        )}
        {view.kind === 'saved' && (
          <SavedView saved={view.saved} groups={state.riskGroups} onContinue={toDetail} />
        )}
      </article>
    );
  }
  return (
    <article className="page">
      <h1>{L.title}</h1>
      <p data-testid="list-issues" className={state.issues.length > 0 ? 'box box-warn' : 'muted'}>
        {L.issuesHint(state.issues.length)}
      </p>
      {rows.length === 0 ? (
        <section className="box box-info">
          <h2>{L.emptyTitle}</h2>
          <p>{L.emptyText}</p>
        </section>
      ) : (
        <>
          <div className="controls">
            <label>
              {L.searchLabel}
              <input
                type="search"
                value={query.search}
                onChange={(e) => setQuery({ ...query, search: e.target.value })}
                data-testid="list-search"
              />
            </label>
            <label>
              {L.filterLabel}
              <select
                value={query.filter}
                onChange={(e) => setQuery({ ...query, filter: e.target.value as ListFilter })}
                data-testid="list-filter"
              >
                {LIST_FILTERS.map((f) => (
                  <option key={f} value={f}>
                    {L.filters[f]} ({counts[f]})
                  </option>
                ))}
              </select>
            </label>
            <label>
              {L.sortLabel}
              <select
                value={query.sort}
                onChange={(e) => setQuery({ ...query, sort: e.target.value as ListSort })}
                data-testid="list-sort"
              >
                {LIST_SORTS.map((s) => (
                  <option key={s} value={s}>
                    {L.sorts[s]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <select
                aria-label={L.sortLabel}
                value={query.descending ? 'ab' : 'auf'}
                onChange={(e) => setQuery({ ...query, descending: e.target.value === 'ab' })}
                data-testid="list-direction"
              >
                <option value="auf">{L.directionAsc}</option>
                <option value="ab">{L.directionDesc}</option>
              </select>
            </label>
          </div>
          <p role="status" data-testid="list-count">
            {L.count(shown.length, rows.length)}
          </p>
          {shown.length === 0 ? (
            <p>{L.noMatch}</p>
          ) : (
            <WindowedList
              key={`${query.filter}|${query.search}|${query.sort}|${query.descending}`}
              rows={shown}
              onOpen={(r) => setView({ kind: 'detail', id: r.id })}
            />
          )}
        </>
      )}
    </article>
  );
}
