// "System > Protokoll" (round 33): the audit log as a readable list (newest first, paged, filter, search, details), its fill level, archiving in
// two steps (file first, shortening only after the user confirms the file is stored) and a read-only view of an archive file. Thin: the rules
// are in src/logic/backup.ts (`archivePlan`, `makeArchive`, `applyArchive`), the list in viewmodel/logList.ts.
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  LOG_WARN_FRACTION,
  MAX_AUDIT_ARCHIVE_BYTES,
  archivePlan,
  makeArchive,
  readArchiveFile,
  type ArchiveFile,
  type ArchivePlan,
  type ArchiveRead,
  type AuditLogEntry,
  type Reason,
} from '../logic/index.ts';
import { downloadText } from '../io/download.ts';
import { editErrorText } from './editText.ts';
import { useApp } from './state/context.ts';
import {
  FILE_PROBLEM_TEXTS,
  FILE_UI as F,
  LOG_UI as L,
  formatCount,
  formatDateDe,
  formatMegabytes,
} from './texts.ts';
import { applyArchiveFlow, readFileText } from './viewmodel/backupFlow.ts';
import { pageCount, pageOf } from './viewmodel/clarifyList.ts';
import {
  DEFAULT_LOG_QUERY,
  LOG_PAGE_SIZE,
  entryDetail,
  kindCounts,
  logFill,
  queryLog,
  type LogQuery,
} from './viewmodel/logList.ts';

const labelOf = (k: string): string => L.fieldLabels[k] ?? k;
const kindName = (k: string): string => L.kinds[k] ?? k;

/** The list with filter, search, paging and details; used for the stored log and, read-only, for an archive file. */
export function LogEntries({
  entries,
  prefix,
}: {
  entries: readonly AuditLogEntry[];
  prefix: string;
}) {
  const [query, setQuery] = useState<LogQuery>(DEFAULT_LOG_QUERY);
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState<ReadonlySet<number>>(new Set());
  const counts = useMemo(() => kindCounts(entries), [entries]);
  const kinds = useMemo(
    () => Object.keys(counts).sort((a, b) => kindName(a).localeCompare(kindName(b), 'de')),
    [counts],
  );
  const hits = useMemo(() => queryLog(entries, query, kindName), [entries, query]);
  const pages = pageCount(hits.length, LOG_PAGE_SIZE);
  const p = Math.min(page, pages - 1);
  const visible = pageOf(hits, p, LOG_PAGE_SIZE);
  const change = (next: Partial<LogQuery>) => {
    setQuery({ ...query, ...next });
    setPage(0);
    setOpen(new Set());
  };
  const toggle = (i: number) =>
    setOpen((cur) => {
      const n = new Set(cur);
      if (n.has(i)) n.delete(i);
      else n.add(i);
      return n;
    });
  return (
    <div data-testid={`${prefix}-entries`}>
      <div className="controls stack">
        <label>
          {L.searchLabel}
          <input
            type="search"
            value={query.search}
            onChange={(e) => change({ search: e.target.value })}
            data-testid={`${prefix}-search`}
          />
        </label>
        <label>
          {L.kindLabel}
          <select
            value={query.kind}
            onChange={(e) => change({ kind: e.target.value })}
            data-testid={`${prefix}-kind`}
          >
            <option value="alle">{L.kindAll}</option>
            {kinds.map((k) => (
              <option key={k} value={k}>
                {kindName(k)} ({formatCount(counts[k] ?? 0)})
              </option>
            ))}
          </select>
        </label>
        <label>
          {L.partyLabel}
          <input
            type="search"
            value={query.party}
            onChange={(e) => change({ party: e.target.value })}
            data-testid={`${prefix}-party`}
          />
        </label>
        <p className="muted">{L.partyHint}</p>
      </div>
      <p role="status" data-testid={`${prefix}-count`}>
        {L.count(hits.length, entries.length)}
      </p>
      {hits.length === 0 ? (
        <p data-testid={`${prefix}-empty`}>{entries.length === 0 ? L.empty : L.emptyFiltered}</p>
      ) : (
        <>
          <ul className="rlist" data-testid={`${prefix}-list`}>
            {visible.map((i) => {
              const e = entries[i] as AuditLogEntry;
              const isOpen = open.has(i);
              return (
                <li
                  key={i}
                  className="rcard"
                  data-testid={`${prefix}-row`}
                  data-kind={e.kind}
                  data-index={i}
                >
                  <p className="rcard-title">
                    {formatDateDe(e.at)} · {kindName(e.kind)}
                  </p>
                  <p>{e.text}</p>
                  <button
                    type="button"
                    className="btn"
                    aria-expanded={isOpen}
                    aria-label={`${isOpen ? L.hideDetails : L.showDetails}: ${L.entryLabel(formatDateDe(e.at), kindName(e.kind))}`}
                    onClick={() => toggle(i)}
                    data-testid={`${prefix}-toggle`}
                  >
                    {isOpen ? L.hideDetails : L.showDetails}
                  </button>
                  {isOpen && <EntryDetails entry={e} prefix={prefix} />}
                </li>
              );
            })}
          </ul>
          <nav className="pager" aria-label={L.listTitle}>
            <button
              type="button"
              className="btn"
              disabled={p === 0}
              onClick={() => {
                setPage(p - 1);
                setOpen(new Set());
              }}
              data-testid={`${prefix}-prev`}
            >
              {L.prev}
            </button>
            <span data-testid={`${prefix}-page`}>{L.page(p + 1, pages)}</span>
            <button
              type="button"
              className="btn"
              disabled={p >= pages - 1}
              onClick={() => {
                setPage(p + 1);
                setOpen(new Set());
              }}
              data-testid={`${prefix}-next`}
            >
              {L.next}
            </button>
          </nav>
        </>
      )}
    </div>
  );
}

function EntryDetails({ entry, prefix }: { entry: AuditLogEntry; prefix: string }) {
  const d = useMemo(() => entryDetail(entry, labelOf), [entry]);
  return (
    <div className="rpanel" data-testid={`${prefix}-details`}>
      {d.reason !== null && (
        <p data-testid={`${prefix}-reason`}>
          <strong>{L.reasonLabel}:</strong> {d.reason}
        </p>
      )}
      {d.unreadable && <p className="box box-warn">{L.detailsUnreadable}</p>}
      {d.lines.length === 0 && !d.unreadable ? (
        <p className="muted">{L.detailsNone}</p>
      ) : (
        <dl className="facts">
          {d.lines.map((l, i) => (
            <div key={i}>
              <dt>{l.label}</dt>
              <dd>{l.value}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

interface Step1 {
  plan: ArchivePlan;
  file: ArchiveFile;
}

export function LogPage() {
  const { controller, snapshot } = useApp();
  const state = snapshot.state;
  const logs = state?.logs;
  const fill = useMemo(() => (logs ? logFill(logs) : null), [logs]);

  const [keepText, setKeepText] = useState('500');
  const [step1, setStep1] = useState<Step1 | null>(null);
  const [step1Note, setStep1Note] = useState<{ ok: boolean; text: string } | null>(null);
  const [stored, setStored] = useState(false);
  const [working, setWorking] = useState(false);
  const [failure, setFailure] = useState<Reason | null>(null);
  const [archived, setArchived] = useState<{ count: number; generation: number } | null>(null);
  const archivedHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (archived) archivedHeading.current?.focus();
  }, [archived]);

  const [reading, setReading] = useState(false);
  const [view, setView] = useState<ArchiveRead | null>(null);
  const [viewRefusal, setViewRefusal] = useState<{ problem: string; text: string } | null>(null);

  const keep = /^\d+$/.test(keepText.trim()) ? Number(keepText.trim()) : null;
  const planResult = useMemo(
    () => (logs && keep !== null ? archivePlan({ logs }, keep) : null),
    [logs, keep],
  );
  if (!state || !fill || !logs) return null;
  const plan = planResult !== null && planResult.ok ? planResult.value : null;
  const step1Valid = step1 !== null && keep !== null && step1.plan.keep === keep;
  const percent = Math.floor(fill.share * 100);

  const makeFile = async () => {
    if (!plan || plan.archiveCount === 0) return;
    setFailure(null);
    setArchived(null);
    setStored(false);
    const f = await makeArchive(plan, controller.todayKey());
    if (!f.ok) {
      setStep1(null);
      setStep1Note({ ok: false, text: `${L.step1Failed}: ${editErrorText(f.reason)}` });
      return;
    }
    downloadText(f.value.fileName, f.value.text);
    setStep1({ plan, file: f.value });
    setStep1Note({
      ok: true,
      text: L.step1Done(f.value.fileName, f.value.count, f.value.checksum.slice(0, 12)),
    });
  };

  const shorten = async () => {
    if (!step1 || !step1Valid || !stored || working) return;
    setWorking(true);
    setFailure(null);
    const r = await applyArchiveFlow(controller, step1.plan, step1.file);
    setWorking(false);
    if (r.ok) {
      setArchived({ count: step1.file.count, generation: r.value.generation });
      setStep1(null);
      setStep1Note(null);
      setStored(false);
    } else setFailure(r.reason);
  };

  const onArchiveFile = async (file: File | undefined) => {
    setView(null);
    setViewRefusal(null);
    if (!file) return;
    setReading(true);
    const t = await readFileText(file, 'archive');
    if (!t.ok) {
      setReading(false);
      setViewRefusal({
        problem: t.problem,
        text:
          t.problem === 'too-large'
            ? F.tooLargeFile(formatMegabytes(t.size), formatMegabytes(MAX_AUDIT_ARCHIVE_BYTES))
            : F.readFailed,
      });
      return;
    }
    const r = await readArchiveFile(t.text);
    setReading(false);
    if (!r.ok) setViewRefusal({ problem: r.problem, text: FILE_PROBLEM_TEXTS.archive[r.problem] });
    else setView(r.value);
  };

  return (
    <article className="page">
      <h1>{L.title}</h1>
      <p>{L.intro}</p>

      <section aria-labelledby="log-fill-title">
        <h2 id="log-fill-title">{L.fillTitle}</h2>
        <p data-testid="log-fill">
          {L.fill(
            fill.count,
            fill.maxCount,
            formatMegabytes(fill.chars),
            formatMegabytes(fill.maxChars),
          )}
        </p>
        {fill.warn && (
          <p role="status" className="box box-warn" data-testid="log-fill-warning">
            {L.fillWarn(percent)} {L.fillWarnLimit(Math.round(LOG_WARN_FRACTION * 100))}
          </p>
        )}
      </section>

      <section aria-labelledby="log-list-title">
        <h2 id="log-list-title">{L.listTitle}</h2>
        <LogEntries entries={logs} prefix="log" />
      </section>

      <section aria-labelledby="log-archive-title">
        <h2 id="log-archive-title">{L.archiveTitle}</h2>
        <p>{L.archiveIntro}</p>
        <p className="box box-warn" data-testid="log-archive-warning">
          {L.archiveWarn}
        </p>
        <label>
          {L.keepLabel}
          <input
            type="text"
            inputMode="numeric"
            value={keepText}
            onChange={(e) => setKeepText(e.target.value)}
            data-testid="archive-keep"
          />
        </label>
        {keep === null && (
          <p className="muted" role="alert" data-testid="archive-keep-invalid">
            {L.keepInvalid}
          </p>
        )}
        {plan !== null && (
          <div data-testid="archive-plan">
            {plan.archiveCount === 0 ? (
              <p>{L.planNothing}</p>
            ) : (
              <p>
                {L.plan(
                  plan.archiveCount,
                  plan.keepCount,
                  formatDateDe(plan.from ?? ''),
                  formatDateDe(plan.to ?? ''),
                )}
              </p>
            )}
            {plan.moved > 0 && <p className="muted">{L.planMoved(plan.moved)}</p>}
            {plan.lastBackupOn !== null && (
              <p className="muted">{L.planBackup(formatDateDe(plan.lastBackupOn))}</p>
            )}
          </div>
        )}
        <h3>{L.step1Title}</h3>
        <button
          type="button"
          className="btn btn-primary"
          disabled={plan === null || plan.archiveCount === 0}
          onClick={() => void makeFile()}
          data-testid="archive-step1"
        >
          {L.step1Button}
        </button>
        <p
          role="status"
          aria-live="polite"
          className={
            step1Note === null ? 'live' : step1Note.ok ? 'live box box-info' : 'live box box-error'
          }
          data-testid="archive-step1-note"
        >
          {step1Note?.text ?? ''}
        </p>
        <h3>{L.step2Title}</h3>
        <p>{L.step2Text}</p>
        {!step1Valid ? (
          <p className="muted" data-testid="archive-step2-needs">
            {L.step2Needs}
          </p>
        ) : (
          <>
            <label className="radio">
              <input
                type="checkbox"
                checked={stored}
                onChange={(e) => setStored(e.target.checked)}
                data-testid="archive-stored"
              />
              <span>{L.step2Tick}</span>
            </label>
            <button
              type="button"
              className="btn btn-danger"
              disabled={!stored || working}
              onClick={() => void shorten()}
              data-testid="archive-step2"
            >
              {working ? L.step2Working : L.step2Button}
            </button>
          </>
        )}
        {failure !== null && (
          <p
            role="alert"
            className="box box-error"
            data-testid="archive-failure"
            data-reason={failure}
          >
            <strong>{L.archiveFailed}:</strong>{' '}
            {failure === 'stale-state' ? L.archiveStale : editErrorText(failure)}
          </p>
        )}
        {archived !== null && (
          <section
            className="box box-info"
            aria-labelledby="archived-title"
            data-testid="archive-done"
          >
            <h3 id="archived-title" ref={archivedHeading} tabIndex={-1}>
              {L.archivedTitle}
            </h3>
            <p>{L.archived(archived.count, archived.generation)}</p>
          </section>
        )}
      </section>

      <section aria-labelledby="log-view-title">
        <h2 id="log-view-title">{L.viewTitle}</h2>
        <p>{L.viewText}</p>
        <label>
          {L.viewFileLabel}
          <input
            type="file"
            accept=".json,application/json"
            onChange={(e) => {
              void onArchiveFile(e.target.files?.[0]);
              e.target.value = '';
            }}
            data-testid="archive-view-file"
          />
        </label>
        <p role="status" aria-live="polite" className="live" data-testid="archive-reading">
          {reading ? F.reading : ''}
        </p>
        {viewRefusal !== null && (
          <section
            role="alert"
            className="box box-error"
            data-testid="archive-view-refusal"
            data-problem={viewRefusal.problem}
          >
            <p>
              <strong>{F.refused}.</strong> {viewRefusal.text}
            </p>
            <p className="muted">
              {F.unchanged} ({F.codeLabel}: <code>{viewRefusal.problem}</code>)
            </p>
          </section>
        )}
        {view !== null && (
          <section
            className="rpanel"
            data-testid="archive-view"
            aria-labelledby="archive-view-heading"
          >
            <h3 id="archive-view-heading">
              {L.viewHeading(formatDateDe(view.createdOn), view.entries.length)}
            </h3>
            <LogEntries entries={view.entries} prefix="av" />
            <button
              type="button"
              className="btn"
              onClick={() => setView(null)}
              data-testid="archive-view-close"
            >
              {L.viewClose}
            </button>
          </section>
        )}
      </section>
    </article>
  );
}
