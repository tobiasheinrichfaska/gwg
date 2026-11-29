// "Klären > Offene Fälle": the stored findings of the import comparisons (`state.issues`). Thin: rows, counts, filter and search come from
// `viewmodel/issueList.ts`; "as done" is `dismissIssue` (src/logic/merge.ts) through `viewmodel/issueFlow.ts`. Nothing is suppressed: an
// issue that still exists at the next comparison comes back.
import { useEffect, useMemo, useRef, useState } from 'react';
import { MERGE_ISSUE_KINDS, type MergeIssueKind, type Reason } from '../logic/index.ts';
import {
  clarifyDraftCount,
  clearClarifyDrafts,
  getClarifyDraft,
  setClarifyDraft,
} from './clarifyDrafts.ts';
import { editErrorText } from './editText.ts';
import { MandateViews } from './MandateViews.tsx';
import { useApp } from './state/context.ts';
import { useToday } from './state/useToday.ts';
import { ISSUES_ERROR_TEXTS, ISSUES_UI as I, formatDateDe } from './texts.ts';
import { pageCount, pageOf } from './viewmodel/clarifyList.ts';
import { reasonOk } from './viewmodel/clarifyFlow.ts';
import { saveDismiss } from './viewmodel/issueFlow.ts';
import {
  DEFAULT_ISSUE_QUERY,
  issueCounts,
  issueRows,
  queryIssues,
  type IssueQuery,
  type IssueRow,
} from './viewmodel/issueList.ts';

const errorText = (r: Reason): string => ISSUES_ERROR_TEXTS[r] ?? editErrorText(r);
const issueKey = (i: { id: string; kind: string }) => JSON.stringify([i.id, i.kind]);

function DismissPanel({
  row,
  onDone,
  onCancel,
}: {
  row: IssueRow;
  onDone: (generation: number) => void;
  onCancel: () => void;
}) {
  const { controller } = useApp();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  const draftKey = `issue|${issueKey(row)}`;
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
    if (!canSave) return;
    setSaving(true);
    setError(null);
    const r = await saveDismiss(controller, row.id, row.kind, reason);
    setSaving(false);
    if (r.ok) {
      setClarifyDraft(draftKey, '');
      onDone(r.value.info.generation);
    } else setError(r.reason);
  };
  return (
    <section className="rpanel" data-testid="issue-panel" aria-labelledby="issue-panel-title">
      <h3 id="issue-panel-title" ref={heading} tabIndex={-1} data-testid="issue-panel-title">
        {I.dismissTitle}
      </h3>
      <p>{I.dismissText}</p>
      <label>
        {I.reasonInputLabel}
        <input
          type="text"
          value={reason}
          maxLength={500}
          onChange={(e) => setReason(e.target.value)}
          data-testid="issue-reason"
        />
      </label>
      {reason !== '' && !reasonOk(reason) && (
        <p className="muted" data-testid="issue-reason-invalid">
          {I.reasonInvalid}
        </p>
      )}
      <p className="muted">{I.draftNote}</p>
      {error !== null && (
        <p role="alert" className="box box-error" data-testid="issue-error" data-reason={error}>
          <strong>{I.failed}:</strong> {errorText(error)}
        </p>
      )}
      <div>
        <button
          type="button"
          className="btn btn-primary"
          disabled={!canSave}
          onClick={() => void run()}
          data-testid="issue-save"
        >
          {saving ? I.saving : I.save}
        </button>
        <button type="button" className="btn" onClick={onCancel} data-testid="issue-cancel">
          {I.cancel}
        </button>
      </div>
    </section>
  );
}

export function IssuesPage() {
  const { controller, snapshot } = useApp();
  const state = snapshot.state;
  const today = useToday(controller.todayKey);
  const rows = useMemo(() => (state ? issueRows(state, today) : []), [state, today]);
  const counts = useMemo(() => issueCounts(rows), [rows]);
  const [query, setQuery] = useState<IssueQuery>(DEFAULT_ISSUE_QUERY);
  const [page, setPage] = useState(0);
  const [panel, setPanel] = useState<string | null>(null);
  const [mandate, setMandate] = useState<string | null>(null);
  const [saved, setSaved] = useState<{
    id: string;
    kind: MergeIssueKind;
    generation: number;
  } | null>(null);
  const savedHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (saved) savedHeading.current?.focus();
  }, [saved]);
  if (!state) return null;

  if (mandate !== null)
    return (
      <article className="page">
        <button
          type="button"
          className="btn"
          onClick={() => setMandate(null)}
          data-testid="issue-back"
        >
          {I.back}
        </button>
        <MandateViews
          state={state}
          id={mandate}
          today={today}
          onBack={() => setMandate(null)}
          focusHeading
        />
      </article>
    );

  const shown = queryIssues(rows, query);
  const pages = pageCount(shown.length);
  const p = Math.min(page, pages - 1);
  const visible = pageOf(shown, p);
  return (
    <article className="page">
      <h1>{I.title}</h1>
      <p role="status" aria-live="polite" data-testid="issues-live" className="live">
        {saved ? I.savedText(saved.generation, saved.id, I.kinds[saved.kind] ?? saved.kind) : ''}
      </p>
      <p className="clarify-open" data-testid="issues-open-count">
        <strong>{I.openHeader(rows.length)}</strong>
      </p>
      <p>{I.intro}</p>
      {saved && (
        <section
          className="box box-info"
          data-testid="issue-saved"
          aria-labelledby="issue-saved-title"
        >
          <h2
            id="issue-saved-title"
            ref={savedHeading}
            tabIndex={-1}
            data-testid="issue-saved-title"
          >
            {I.savedTitle}
          </h2>
          <p>{I.savedText(saved.generation, saved.id, I.kinds[saved.kind] ?? saved.kind)}</p>
          <button type="button" className="btn" onClick={() => setSaved(null)}>
            {I.dismissAgain}
          </button>
        </section>
      )}
      {clarifyDraftCount() > 0 && panel === null && (
        <p className="box box-info">
          {I.draftNote}{' '}
          <button type="button" className="btn" onClick={() => clearClarifyDrafts()}>
            Entwürfe verwerfen
          </button>
        </p>
      )}
      <h2>{I.countsTitle}</h2>
      <ul className="facts-list" data-testid="issues-counts">
        {MERGE_ISSUE_KINDS.map((k) => (
          <li key={k} data-kind={k}>
            {I.kinds[k]}: {counts[k]}
          </li>
        ))}
      </ul>
      <div className="controls">
        <label>
          {I.searchLabel}
          <input
            type="search"
            value={query.search}
            onChange={(e) => {
              setQuery({ ...query, search: e.target.value });
              setPage(0);
            }}
            data-testid="issues-search"
          />
        </label>
        <label>
          {I.kindLabel}
          <select
            value={query.kind}
            onChange={(e) => {
              setQuery({ ...query, kind: e.target.value as IssueQuery['kind'] });
              setPage(0);
              setPanel(null);
            }}
            data-testid="issues-kind"
          >
            <option value="alle">{I.kindAll}</option>
            {MERGE_ISSUE_KINDS.map((k) => (
              <option key={k} value={k}>
                {I.kinds[k]} ({counts[k]})
              </option>
            ))}
          </select>
        </label>
      </div>
      <p role="status" data-testid="issues-count">
        {I.count(shown.length, rows.length)}
      </p>
      {shown.length === 0 ? (
        <p data-testid="issues-empty">{rows.length === 0 ? I.empty : I.emptyFiltered}</p>
      ) : (
        <>
          <ul className="rlist" data-testid="issues-cards">
            {visible.map((r) => {
              const owner = issueKey(r);
              return (
                <li
                  key={owner}
                  className="rcard"
                  data-testid="issue-card"
                  data-id={r.id}
                  data-kind={r.kind}
                  data-status="open"
                >
                  <p className="rcard-title">
                    {I.kinds[r.kind]} · {I.mandateLine(r.id, r.mandateName)}
                  </p>
                  <p data-testid="issue-explain">{I.explain[r.kind]}</p>
                  <p className="muted" data-testid="issue-advice">
                    {I.advice[r.kind]}
                  </p>
                  <p className="muted">
                    {I.since(formatDateDe(r.since), formatDateDe(r.lastSeen), r.ageDays)}
                  </p>
                  <p className="muted">{r.text}</p>
                  {panel === owner ? (
                    <DismissPanel
                      key={owner}
                      row={r}
                      onDone={(generation) => {
                        setPanel(null);
                        setSaved({ id: r.id, kind: r.kind, generation });
                      }}
                      onCancel={() => setPanel(null)}
                    />
                  ) : (
                    <div className="ractions">
                      {r.mandateName !== null ? (
                        <button
                          type="button"
                          className="btn"
                          aria-label={I.openMandateLabel(r.id)}
                          onClick={() => setMandate(r.id)}
                          data-testid="issue-open-mandate"
                        >
                          {I.openMandate}
                        </button>
                      ) : (
                        <span className="muted">{I.notStored}</span>
                      )}
                      <button
                        type="button"
                        className="btn"
                        aria-label={I.dismissLabel(I.kinds[r.kind] ?? r.kind, r.id)}
                        onClick={() => {
                          setSaved(null);
                          setPanel(owner);
                        }}
                        data-testid="issue-dismiss"
                      >
                        {I.dismiss}
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          <nav className="pager" aria-label={I.title}>
            <button
              type="button"
              className="btn"
              disabled={p === 0}
              onClick={() => {
                setPage(p - 1);
                setPanel(null);
              }}
              data-testid="issues-prev"
            >
              {I.prev}
            </button>
            <span data-testid="issues-page">{I.page(p + 1, pages)}</span>
            <button
              type="button"
              className="btn"
              disabled={p >= pages - 1}
              onClick={() => {
                setPage(p + 1);
                setPanel(null);
              }}
              data-testid="issues-next"
            >
              {I.next}
            </button>
          </nav>
        </>
      )}
    </article>
  );
}
