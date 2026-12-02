// "Pflege > Jahresaudit": the exception lists for a reference date, one reason per exception, closing as a proof in the log, the
// reference-date export and the earlier audits. Thin: lists, rules and the entry come from src/logic/audit.ts through
// `viewmodel/auditFlow.ts`; the texts are in texts.ts.
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AUDIT_LISTS,
  auditKey,
  auditReportFileName,
  effectiveRiskClass,
  type AppState,
  type AuditListKey,
  type AuditReasons,
  type DateKey,
  type Mandate,
  type Reason,
} from '../logic/index.ts';
import { downloadText } from '../io/download.ts';
import { editErrorText } from './editText.ts';
import { clearDrafts, draftCount, getDraft, hasDrafts, setDraft } from './drafts.ts';
import { MandateViews } from './MandateViews.tsx';
import { useApp } from './state/context.ts';
import { useToday } from './state/useToday.ts';
import {
  AUDIT_ERROR_TEXTS,
  AUDIT_UI as A,
  LIST_UI as L,
  NAV_TEXTS,
  formatDateDe,
} from './texts.ts';
import {
  auditView,
  closeStatus,
  exportFor,
  fillReasons,
  invalidWhy,
  previousAudits,
  saveAudit,
  type SavedAudit,
} from './viewmodel/auditFlow.ts';

const PAGE_SIZE = 20;

const errorText = (r: Reason): string => AUDIT_ERROR_TEXTS[r] ?? editErrorText(r);

function factsLine(
  state: AppState,
  m: Mandate,
  list: AuditListKey,
  stichtag: DateKey,
  today: DateKey,
): string {
  if (list === 'invalid') {
    const why = invalidWhy(state, m, stichtag, today);
    return why.kind === 'check' ? editErrorText(why.reason) : (A.invalidWhy[why.kind] ?? why.kind);
  }
  const cls = effectiveRiskClass(m, state.riskGroups);
  return A.idLine(
    L.idStatus[m.idStatus] ?? m.idStatus,
    cls === null ? A.noGroup : L.risk(cls, m.isPep),
  );
}

function AuditRow({
  state,
  m,
  list,
  stichtag,
  today,
  reason,
  onReason,
  onOpen,
}: {
  state: AppState;
  m: Mandate;
  list: AuditListKey;
  stichtag: DateKey;
  today: DateKey;
  reason: string;
  onReason: (text: string) => void;
  onOpen: () => void;
}) {
  return (
    <li className="audit-row" data-testid="audit-row" data-id={m.id}>
      <strong>
        {m.id} · {m.name}
      </strong>
      <span className="muted">{factsLine(state, m, list, stichtag, today)}</span>
      <label>
        {A.reasonLabel(m.id)}
        <input
          type="text"
          value={reason}
          maxLength={500}
          placeholder={A.reasonPlaceholder}
          onChange={(e) => onReason(e.target.value)}
          data-testid="audit-reason"
        />
      </label>
      <button type="button" className="btn" onClick={onOpen} data-testid="audit-open">
        {A.openMandate(m.id)}
      </button>
    </li>
  );
}

type View =
  { kind: 'main' } | { kind: 'mandate'; id: string } | { kind: 'closed'; saved: SavedAudit };

export function AuditPage() {
  const { controller, snapshot } = useApp();
  const state = snapshot.state;
  const today = useToday(controller.todayKey);
  const [stichtag, setStichtag] = useState<DateKey>(
    () => getDraft().stichtag ?? controller.todayKey(),
  );
  const [reasons, setReasons] = useState<AuditReasons>(() => getDraft().reasons);
  const [pastAck, setPastAck] = useState(() => getDraft().pastAck);
  const [list, setList] = useState<AuditListKey | null>(null);
  const [page, setPage] = useState(0);
  const [view, setView] = useState<View>({ kind: 'main' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<Reason | null>(null);
  const [exportNote, setExportNote] = useState<string | null>(null);
  const [fill, setFill] = useState(() => getDraft().fill);
  const closedHeading = useRef<HTMLHeadingElement>(null);
  const pageHeading = useRef<HTMLHeadingElement>(null);
  /** The mandate whose "öffnen" button started the detail: focus returns to that button. */
  const opener = useRef<string | null>(null);
  // drafts (round 29): kept in a module, not in the state; they survive a change of page, not a reload
  useEffect(() => {
    const d = { reasons, stichtag, fill, pastAck };
    // only something typed is a draft: a bare reference date or tick is not kept across pages
    if (hasDrafts(d)) setDraft(d);
    else clearDrafts();
  }, [reasons, stichtag, fill, pastAck]);
  useEffect(() => {
    if (view.kind !== 'main' || opener.current === null) return;
    const id = opener.current;
    opener.current = null;
    const btn = Array.from(document.querySelectorAll<HTMLElement>('li[data-testid="audit-row"]'))
      .find((li) => li.dataset.id === id)
      ?.querySelector<HTMLElement>('[data-testid="audit-open"]');
    (btn ?? pageHeading.current)?.focus();
  }, [view]);
  useEffect(() => {
    if (view.kind === 'closed') closedHeading.current?.focus();
  }, [view]);

  const av = useMemo(
    () => (state ? auditView(state, stichtag, today) : null),
    [state, stichtag, today],
  );
  const earlier = useMemo(() => (state ? previousAudits(state) : null), [state]);
  if (!state || !earlier) return null;
  const v = av?.ok ? av.value : null;

  if (view.kind === 'mandate') {
    return (
      <article className="page">
        <h1>{A.title}</h1>
        <button
          type="button"
          className="btn"
          onClick={() => setView({ kind: 'main' })}
          data-testid="audit-back"
        >
          {A.back}
        </button>
        <MandateViews
          state={state}
          id={view.id}
          today={today}
          focusHeading
          onBack={() => setView({ kind: 'main' })}
        />
      </article>
    );
  }
  if (view.kind === 'closed') {
    const c = view.saved.close;
    return (
      <article className="page">
        <h1>{A.title}</h1>
        <p role="status" aria-live="polite" data-testid="audit-live" className="live">
          {A.closedText(view.saved.info.generation, formatDateDe(c.stichtag), c.exceptions.length)}
        </p>
        <section data-testid="audit-closed" aria-labelledby="closed-title">
          <h2 id="closed-title" ref={closedHeading} tabIndex={-1} data-testid="audit-closed-title">
            {A.closedTitle}
          </h2>
          <p>
            {A.closedText(
              view.saved.info.generation,
              formatDateDe(c.stichtag),
              c.exceptions.length,
            )}
          </p>
          <p className={c.clean ? 'box box-info' : 'box box-warn'}>
            {c.clean ? A.closedClean : A.closedNotClean(c.openIssues)}
          </p>
          {c.pastStichtag && (
            <p className="box box-warn" data-testid="audit-closed-past">
              {A.pastLine(formatDateDe(c.stichtag), formatDateDe(today))}.{' '}
              {A.pastClosedNote(formatDateDe(today))}
            </p>
          )}
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              setReasons({});
              setFill('');
              setPastAck(false);
              clearDrafts();
              setView({ kind: 'main' });
            }}
            data-testid="audit-closed-back"
          >
            {A.closedBack}
          </button>
        </section>
      </article>
    );
  }

  const status = v ? closeStatus(v, reasons) : null;
  const active: AuditListKey | null =
    list ?? (v ? (AUDIT_LISTS.find((k) => v.counts[k] > 0) ?? AUDIT_LISTS[0]) : null);
  const rows = v && active ? v.exceptions[active] : [];
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const at = Math.min(page, pages - 1);
  const slice = rows.slice(at * PAGE_SIZE, at * PAGE_SIZE + PAGE_SIZE);

  const draftNow = { reasons, stichtag, fill, pastAck };
  const past = v?.pastStichtag ?? false;
  const canClose = !!status?.canClose && (!past || pastAck);
  const close = async () => {
    if (!v || !canClose || saving) return;
    setSaving(true);
    setError(null);
    const r = await saveAudit(controller, stichtag, v.exceptions, reasons, {
      acknowledgePast: past && pastAck,
    });
    setSaving(false);
    if (r.ok) setView({ kind: 'closed', saved: r.value });
    else setError(r.reason);
  };
  const doExport = () => {
    const r = exportFor(state, stichtag, today);
    if (!r.ok) {
      setExportNote(`${A.exportFailed}: ${errorText(r.reason)}`);
      return;
    }
    downloadText(r.value.fileName, r.value.json);
    setExportNote(A.exported(r.value.fileName));
  };

  return (
    <article className="page">
      <h1 ref={pageHeading} tabIndex={-1}>
        {A.title}
      </h1>
      <p>{A.intro}</p>
      {hasDrafts(draftNow) && (
        <p className="box box-warn" data-testid="audit-drafts">
          <strong>{A.draftsNote}</strong> ({A.draftsCount(draftCount(draftNow))}){' '}
          <button
            type="button"
            className="btn"
            onClick={() => {
              setReasons({});
              setFill('');
              setPastAck(false);
              clearDrafts();
            }}
            data-testid="audit-drafts-discard"
          >
            {A.draftsDiscard}
          </button>
        </p>
      )}
      <p className="box box-info" data-testid="audit-period">
        {A.period(v?.inPeriod ?? false)}
      </p>
      <label>
        {A.stichtagLabel}
        <input
          type="date"
          value={stichtag}
          max={today}
          onChange={(e) => {
            setStichtag(e.target.value);
            setPastAck(false);
            setError(null);
            setPage(0);
          }}
          data-testid="audit-stichtag"
        />
      </label>
      <p className="muted">{A.stichtagHint}</p>
      {past && (
        <section className="box box-warn" data-testid="audit-past">
          <h3>{A.pastTitle}</h3>
          <p>{A.pastWarn(formatDateDe(stichtag), formatDateDe(today))}</p>
          <label>
            <input
              type="checkbox"
              checked={pastAck}
              onChange={(e) => setPastAck(e.target.checked)}
              data-testid="audit-past-ack"
            />{' '}
            {A.pastCheckbox}
          </label>
        </section>
      )}
      {!v && (
        <p role="alert" className="box box-error" data-testid="audit-stichtag-bad">
          {A.stichtagBad}
        </p>
      )}
      {v && (
        <>
          <h2>{A.countsTitle}</h2>
          <p>{A.mandates(v.mandateCount)}</p>
          <div role="group" aria-label={A.countsTitle} className="audit-tabs">
            {AUDIT_LISTS.map((k) => (
              <button
                key={k}
                type="button"
                className={`btn${active === k ? ' btn-primary' : ''}`}
                aria-pressed={active === k}
                data-testid={`audit-list-${k}`}
                data-count={v.counts[k]}
                onClick={() => {
                  setList(k);
                  setPage(0);
                }}
              >
                {A.listCount(A.lists[k] ?? k, v.counts[k])}
              </button>
            ))}
          </div>
          <p data-testid="audit-open-issues">{A.openIssues(v.openIssues)}</p>
          {v.mandateCount === 0 ? (
            <section className="box box-warn" data-testid="audit-nomandates">
              <h3>{A.noMandatesTitle}</h3>
              <p>{A.noMandates}</p>
            </section>
          ) : v.clean ? (
            <section className="box box-info" data-testid="audit-clean">
              <h3>{A.cleanTitle}</h3>
              <p>{A.clean}</p>
            </section>
          ) : (
            <section className="box box-warn" data-testid="audit-notclean">
              <h3>{A.notCleanTitle}</h3>
              <p>{A.notClean(v.total, v.openIssues)}</p>
              {v.counts.invalid > 0 && <p data-testid="audit-invalid-warn">{A.invalidWarn}</p>}
              {v.openIssues > 0 && <p>{A.issuesWarn}</p>}
            </section>
          )}

          {active && (
            <section aria-labelledby="list-title">
              <h2 id="list-title">{A.listTitle(A.lists[active] ?? active)}</h2>
              <p className="muted">{A.listHelp[active]}</p>
              {rows.length === 0 ? (
                <p data-testid="audit-list-empty">{A.listEmpty}</p>
              ) : (
                <>
                  <label>
                    {A.fillTitle}
                    <input
                      type="text"
                      value={fill}
                      maxLength={500}
                      onChange={(e) => setFill(e.target.value)}
                      data-testid="audit-fill-text"
                    />
                  </label>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => setReasons(fillReasons(v, active, fill, reasons))}
                    data-testid="audit-fill"
                  >
                    {A.fillButton}
                  </button>
                  <p className="muted">{A.fillHint}</p>
                  <p data-testid="audit-page">
                    {A.page(at * PAGE_SIZE + 1, at * PAGE_SIZE + slice.length, rows.length)}
                  </p>
                  <ul className="audit-rows" data-testid="audit-rows">
                    {slice.map((m) => {
                      const key = auditKey(active, m.id);
                      return (
                        <AuditRow
                          key={`${active}|${m.id}|${rows.indexOf(m)}`}
                          state={state}
                          m={m}
                          list={active}
                          stichtag={stichtag}
                          today={today}
                          reason={Object.hasOwn(reasons, key) ? (reasons[key] as string) : ''}
                          onReason={(text) => {
                            setReasons({ ...reasons, [key]: text });
                            setError(null);
                          }}
                          onOpen={() => {
                            opener.current = m.id;
                            setView({ kind: 'mandate', id: m.id });
                          }}
                        />
                      );
                    })}
                  </ul>
                  <button
                    type="button"
                    className="btn"
                    disabled={at === 0}
                    onClick={() => setPage(at - 1)}
                    data-testid="audit-prev"
                  >
                    {A.prev}
                  </button>
                  <button
                    type="button"
                    className="btn"
                    disabled={at >= pages - 1}
                    onClick={() => setPage(at + 1)}
                    data-testid="audit-next"
                  >
                    {A.next}
                  </button>
                </>
              )}
            </section>
          )}

          <section aria-labelledby="close-title">
            <h2 id="close-title">{A.closeTitle}</h2>
            <p data-testid="audit-close-status">
              {status && v.mandateCount > 0
                ? status.missing > 0
                  ? A.closeMissing(status.missing)
                  : past && !pastAck
                    ? A.pastNeedsBox
                    : A.closeReady
                : A.noMandates}
            </p>
            <p className="muted">{A.closeNote}</p>
            {error !== null && (
              <p
                role="alert"
                className="box box-error"
                data-testid="audit-error"
                data-reason={error}
              >
                <strong>{A.closeFailed}:</strong> {errorText(error)}
              </p>
            )}
            <button
              type="button"
              className="btn btn-primary"
              disabled={!canClose || saving}
              onClick={() => void close()}
              data-testid="audit-close"
            >
              {saving ? A.closing : A.closeButton}
            </button>
          </section>

          <section aria-labelledby="export-title">
            <h2 id="export-title">{A.exportTitle}</h2>
            <p>{A.exportText}</p>
            <p className="box box-warn">{A.exportWarn}</p>
            <button type="button" className="btn" onClick={doExport} data-testid="audit-export">
              {A.exportButton(auditReportFileName(stichtag))}
            </button>
            <p role="status" aria-live="polite" data-testid="audit-export-note">
              {exportNote ?? ''}
            </p>
          </section>
        </>
      )}

      <section aria-labelledby="earlier-title">
        <h2 id="earlier-title">{A.earlierTitle}</h2>
        {earlier.unreadable > 0 && (
          <p className="box box-warn">{A.earlierUnreadable(earlier.unreadable)}</p>
        )}
        {earlier.audits.length === 0 ? (
          <p data-testid="audit-earlier-none">{A.earlierNone}</p>
        ) : (
          <ul data-testid="audit-earlier">
            {earlier.audits.map((a, i) => (
              <li key={`${a.closedOn}|${a.stichtag}|${i}`} data-testid="audit-earlier-item">
                <strong>{A.earlierLine(formatDateDe(a.closedOn), formatDateDe(a.stichtag))}</strong>
                {a.pastStichtag && (
                  <>
                    <br />
                    <span data-testid="audit-earlier-past">
                      {A.earlierPast(formatDateDe(a.stichtag), formatDateDe(a.computedOn))}
                    </span>
                  </>
                )}
                <br />
                {A.earlierNumbers(
                  AUDIT_LISTS.map((k) => `${A.countShort[k]} ${a.counts[k]}`).join(', '),
                )}
                <br />
                {A.earlierReasoned(a.reasonedCount)} · {A.earlierIssues(a.openIssues)} ·{' '}
                {a.mandateCount === 0
                  ? A.earlierNoMandates
                  : a.clean
                    ? A.earlierClean
                    : A.earlierNotClean}
                {!a.complete && (
                  <>
                    <br />
                    {A.earlierIncomplete}
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
      <p className="muted">{NAV_TEXTS.pages.audit}</p>
    </article>
  );
}
