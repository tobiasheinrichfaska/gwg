// "Klären > Prüfziele": who the sanctions screening has to cover, who it cannot cover and who it does not cover any more, and the file that
// prepares the comparison. Thin: lists and origins come from `viewmodel/targetList.ts`, the file from `screeningTargetsReport`
// (src/logic/targets.ts). Paged (20 per page), so 50 000 and more entries stay usable.
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CLARIFY_PAGE_SIZE,
  sanctionStatus,
  sanctionTargetsOf,
  screeningTargetsReport,
  type Reason,
  type TargetFreshness,
} from '../logic/index.ts';
import { downloadText } from '../io/download.ts';
import {
  clarifyDraftCount,
  clearClarifyDrafts,
  getClarifyDraft,
  setClarifyDraft,
} from './clarifyDrafts.ts';
import { editErrorText } from './editText.ts';
import { useApp } from './state/context.ts';
import { useToday } from './state/useToday.ts';
import {
  CLARIFY_UI as C,
  STATUS_UI as ST,
  TARGETS_UI as T,
  formatDateDe,
  showControls as sc,
} from './texts.ts';
import { pageCount, pageOf } from './viewmodel/clarifyList.ts';
import { reasonOk } from './viewmodel/clarifyFlow.ts';
import { saveDropDismiss } from './viewmodel/droppedFlow.ts';
import {
  TARGET_LISTS,
  ignoredReasons,
  queryTargets,
  targetView,
  type TargetList,
  type TargetRow,
  type TargetView,
} from './viewmodel/targetList.ts';
import type { AppState } from '../logic/index.ts';

function DropPanel({
  row,
  onDone,
  onCancel,
}: {
  row: TargetRow;
  onDone: (generation: number) => void;
  onCancel: () => void;
}) {
  const { controller } = useApp();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  const draftKey = `drop|${row.id}`;
  const [reason, setReasonState] = useState(() => getClarifyDraft(draftKey));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<Reason | null>(null);
  const setReason = (t: string) => {
    setReasonState(t);
    setClarifyDraft(draftKey, t);
    setError(null);
  };
  const canSave = reasonOk(reason) && !saving;
  const run = async () => {
    if (!canSave || row.party === null) return;
    setSaving(true);
    setError(null);
    const r = await saveDropDismiss(controller, row.party, reason);
    setSaving(false);
    if (r.ok) {
      setClarifyDraft(draftKey, '');
      onDone(r.value.info.generation);
    } else setError(r.reason);
  };
  return (
    <section className="rpanel" data-testid="drop-panel" aria-labelledby="drop-panel-title">
      <h3 id="drop-panel-title" ref={heading} tabIndex={-1} data-testid="drop-panel-title">
        {T.dropTitle}
      </h3>
      <p data-testid="drop-effect">{T.dropText(sc(row.name))}</p>
      <label>
        {T.dropReasonLabel}
        <input
          type="text"
          value={reason}
          maxLength={500}
          onChange={(e) => setReason(e.target.value)}
          data-testid="drop-reason"
        />
      </label>
      {reason !== '' && !reasonOk(reason) && (
        <p className="muted" data-testid="drop-reason-invalid">
          {T.dropReasonInvalid}
        </p>
      )}
      <p className="muted">{T.dropDraftNote}</p>
      {error !== null && (
        <p role="alert" className="box box-error" data-testid="drop-error" data-reason={error}>
          <strong>{T.dropFailed}:</strong> {editErrorText(error)}
        </p>
      )}
      <div>
        <button
          type="button"
          className="btn btn-primary"
          disabled={!canSave}
          onClick={() => void run()}
          data-testid="drop-save"
        >
          {saving ? T.dropSaving : T.dropSave}
        </button>
        <button type="button" className="btn" onClick={onCancel} data-testid="drop-cancel">
          {T.dropCancel}
        </button>
      </div>
    </section>
  );
}

function Row({
  row,
  fresh,
  view,
  state,
  open,
  onOpen,
  onDone,
  onCancel,
}: {
  row: TargetRow;
  fresh: TargetFreshness | undefined;
  view: TargetView;
  state: AppState;
  open: boolean;
  onOpen: () => void;
  onDone: (generation: number) => void;
  onCancel: () => void;
}) {
  const [show, setShow] = useState(false);
  const origin = row.party !== null ? view.origin(row.party) : null;
  return (
    <li className="rcard" data-testid="target-row" data-status={row.status} data-name={row.name}>
      <p className="rcard-title">{sc(row.name)}</p>
      <p className="muted">
        {row.kind === 'gesellschaft' ? T.company : T.person}
        {row.kind === 'person' ? `, ${row.birth ? T.born(row.birth) : T.noBirth}` : ''}
      </p>
      <p>{T.statusLine(T.statuses[row.status] ?? row.status)}</p>
      {fresh !== undefined && (
        <p data-testid="target-sanction" data-state={fresh.status}>
          {ST.label}:{' '}
          {fresh.status === 'geprueft'
            ? ST.geprueft(fresh.ranOn ?? '', fresh.listDate)
            : `${ST[fresh.status]}${fresh.reason ? ` (${ST.reasons[fresh.reason]})` : ''}`}
        </p>
      )}
      {origin !== null && (
        <p className="muted">
          {origin.isMandate ? `${T.originMandate}. ` : ''}
          {origin.mandateCount > 0
            ? T.originMandates(origin.mandates, origin.mandateCount)
            : origin.isMandate
              ? ''
              : T.originNone}
        </p>
      )}
      {row.status === 'vorlaeufig' && row.reasons.length > 0 && (
        <p className="muted">
          {T.openReasons(row.reasons.map((r) => T.extraReasons[r] ?? C.reasons[r] ?? r))}
        </p>
      )}
      {row.dropped !== null && (
        <div data-testid="target-dropped">
          <p className="box box-warn">{T.droppedNote(formatDateDe(row.dropped.since))}</p>
          {row.dropped.relations.length > 0 && (
            <p className="muted">
              {T.droppedBefore(
                row.dropped.relations
                  .map((x) => T.droppedRelation(x.kind, x.other, x.outgoing))
                  .join('; '),
              )}
            </p>
          )}
          {open ? (
            <DropPanel row={row} onDone={onDone} onCancel={onCancel} />
          ) : (
            <button
              type="button"
              className="btn"
              aria-label={T.dropOpenLabel(row.name)}
              onClick={onOpen}
              data-testid="drop-open"
            >
              {T.dropOpen}
            </button>
          )}
        </div>
      )}
      {row.noRelationData && (
        <p className="muted" data-testid="target-no-relation-data">
          {T.noRelationNote}
        </p>
      )}
      {row.onlyEnded && row.status !== 'ignoriert' && (
        <p className="muted" data-testid="target-ended">
          {T.endedNote}
        </p>
      )}
      {row.status === 'nicht-geprueft' && (
        <>
          <p>{T.notScreenedWhy[row.reasons[0] ?? ''] ?? row.reasons[0]}</p>
          {row.row !== null && (
            <p className="muted">{T.rejectedRow(row.row.source, row.row.line, row.row.reason)}</p>
          )}
        </>
      )}
      {row.status === 'ignoriert' && row.reasons.includes('mandat-beendet') && (
        <>
          <p data-testid="target-ended-skipped">{T.endedSkippedNote}</p>
          <p className="muted">{T.endedSkippedExplain}</p>
        </>
      )}
      {row.status === 'ignoriert' && !row.reasons.includes('mandat-beendet') && (
        <>
          <p data-testid="target-ignored-note">{T.ignoredNote}</p>
          <button
            type="button"
            className="btn"
            aria-expanded={show}
            aria-label={`${show ? T.ignoredHide : T.ignoredShow} (${row.name})`}
            onClick={() => setShow(!show)}
            data-testid="target-ignored-toggle"
          >
            {show ? T.ignoredHide : T.ignoredShow}
          </button>
          {show && (
            <div data-testid="target-ignored-detail">
              <ul>
                {ignoredReasons(state, view, row.party ?? '').map((i, n) => (
                  <li key={n}>
                    {T.ignoredLine(T.ignoredBy[i.by] ?? i.by, i.kind, i.other)}
                    {i.decidedOn !== null &&
                      ` (${T.ignoredDecidedOn(formatDateDe(i.decidedOn), i.reason ?? '')})`}
                  </li>
                ))}
              </ul>
              <p className="muted">{T.ignoredWhere}</p>
            </div>
          )}
        </>
      )}
    </li>
  );
}

export function TargetsPage() {
  const { controller, snapshot } = useApp();
  const state = snapshot.state;
  const today = useToday(controller.todayKey);
  const view = useMemo(() => (state ? targetView(state) : null), [state]);
  const freshness = useMemo(
    () => (state ? sanctionStatus(state, sanctionTargetsOf(state).targets, today) : null),
    [state, today],
  );
  const [list, setList] = useState<TargetList>('bestaetigt');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [panel, setPanel] = useState<string | null>(null);
  const [savedDrop, setSavedDrop] = useState<{ name: string; generation: number } | null>(null);
  const noteRef = useRef<HTMLParagraphElement>(null);
  if (!state) return null;
  if (view === null)
    return (
      <article className="page">
        <h1>{T.title}</h1>
        <section className="box box-info" data-testid="targets-none">
          <h2>{T.noSnapshotTitle}</h2>
          <p>{T.noSnapshot}</p>
        </section>
      </article>
    );
  const rows = queryTargets(view, list, search);
  const pages = pageCount(rows.length, CLARIFY_PAGE_SIZE);
  const p = Math.min(page, pages - 1);
  const visible = pageOf(rows, p, CLARIFY_PAGE_SIZE);
  const doExport = () => {
    const r = screeningTargetsReport(state, today);
    if (!r.ok) {
      setNote({ ok: false, text: `${T.exportFailed}: ${editErrorText(r.reason)}` });
      return;
    }
    downloadText(r.value.fileName, r.value.json);
    setNote({ ok: true, text: T.exported(r.value.fileName) });
  };
  return (
    <article className="page">
      <h1>{T.title}</h1>
      <p>{T.intro}</p>
      <p className="muted" data-testid="targets-stand">
        {T.standLine(
          formatDateDe(view.snapshot.importedOn),
          C.sources[view.snapshot.source] ?? view.snapshot.source,
        )}
      </p>
      <p role="status" aria-live="polite" data-testid="targets-drop-live" className="live">
        {savedDrop ? T.dropSaved(savedDrop.name, savedDrop.generation) : ''}
      </p>
      {clarifyDraftCount() > 0 && panel === null && (
        <p className="box box-info">
          {T.dropDraftNote}{' '}
          <button type="button" className="btn" onClick={() => clearClarifyDrafts()}>
            Entwürfe verwerfen
          </button>
        </p>
      )}
      <h2>{T.countsTitle}</h2>
      <ul className="facts-list" data-testid="targets-counts">
        {TARGET_LISTS.map((k) => (
          <li key={k} data-kind={k}>
            {T.lists[k]}: {view.counts[k]}
          </li>
        ))}
      </ul>

      <section aria-labelledby="targets-export-title" data-testid="targets-export">
        <h2 id="targets-export-title">{T.exportTitle}</h2>
        <p>{T.exportText}</p>
        <p className="box box-warn" data-testid="targets-export-warn">
          {T.exportWarn}
        </p>
        <button
          type="button"
          className="btn btn-primary"
          onClick={doExport}
          data-testid="targets-export-button"
        >
          {T.exportButton}
        </button>
        <p
          ref={noteRef}
          role="status"
          aria-live="polite"
          data-testid="targets-export-note"
          className={note && !note.ok ? 'box box-error' : 'live'}
        >
          {note?.text ?? ''}
        </p>
      </section>

      <div className="controls">
        <label>
          {T.searchLabel}
          <input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(0);
            }}
            data-testid="targets-search"
          />
        </label>
        <label>
          {T.listLabel}
          <select
            value={list}
            onChange={(e) => {
              setList(e.target.value as TargetList);
              setPage(0);
            }}
            data-testid="targets-list"
          >
            {TARGET_LISTS.map((k) => (
              <option key={k} value={k}>
                {T.lists[k]} ({view.counts[k]})
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="muted">{T.listHelp[list]}</p>
      <p role="status" data-testid="targets-count">
        {T.count(rows.length, view.counts[list])}
      </p>
      {rows.length === 0 ? (
        <p data-testid="targets-empty">{T.empty}</p>
      ) : (
        <>
          <ul className="rlist" data-testid="targets-rows">
            {visible.map((r) => (
              <Row
                key={`${r.status}|${r.id}`}
                row={r}
                fresh={r.party !== null ? freshness?.get(r.party) : undefined}
                view={view}
                state={state}
                open={panel === r.id}
                onOpen={() => {
                  setSavedDrop(null);
                  setPanel(r.id);
                }}
                onDone={(generation) => {
                  setPanel(null);
                  setSavedDrop({ name: r.name, generation });
                }}
                onCancel={() => setPanel(null)}
              />
            ))}
          </ul>
          <nav className="pager" aria-label={T.title}>
            <button
              type="button"
              className="btn"
              disabled={p === 0}
              onClick={() => setPage(p - 1)}
              data-testid="targets-prev"
            >
              {T.prev}
            </button>
            <span data-testid="targets-page">{T.page(p + 1, pages)}</span>
            <button
              type="button"
              className="btn"
              disabled={p >= pages - 1}
              onClick={() => setPage(p + 1)}
              data-testid="targets-next"
            >
              {T.next}
            </button>
          </nav>
        </>
      )}
    </article>
  );
}
