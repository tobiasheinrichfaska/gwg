// "Mandanten > Liste": the stored mandates with deadlines, filters, search, sorting and a read-only detail. No rules here:
// every value comes from the view model (`viewmodel/mandateList.ts`), which asks src/logic/.
import { useEffect, useMemo, useRef, useState } from 'react';
import { MandateViews } from './MandateViews.tsx';
import { reviewLine } from './listText.ts';
import { useApp } from './state/context.ts';
import { useToday } from './state/useToday.ts';
import { LIST_UI as L, NAV_TEXTS, formatDateDe } from './texts.ts';
import {
  DEFAULT_QUERY,
  LIST_FILTERS,
  LIST_SORTS,
  filterCounts,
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

type View = { kind: 'list' } | { kind: 'mandate'; id: string };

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
  if (view.kind === 'mandate') {
    return (
      <article className="page">
        <h1>{NAV_TEXTS.pages.liste}</h1>
        <MandateViews
          state={state}
          id={view.id}
          today={today}
          onBack={() => setView({ kind: 'list' })}
        />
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
              onOpen={(r) => setView({ kind: 'mandate', id: r.id })}
            />
          )}
        </>
      )}
    </article>
  );
}
