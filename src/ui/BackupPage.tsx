// "System > Sicherung" (round 33): write a backup file (always unencrypted, said clearly), show the last backup, restore a backup after a
// strict read, a readable preview and a double confirmation. Thin: the rules are in src/logic/backup.ts, the actions in
// viewmodel/backupFlow.ts; saving is the one central save.
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BACKUP_WARN_DAYS,
  MAX_BACKUP_BYTES,
  backupWarning,
  daysBetween,
  lastBackup,
  planRestore,
  readBackupFile,
  type BackupRead,
  type FileProblem,
  type Reason,
  type RestorePlan,
} from '../logic/index.ts';
import { downloadText } from '../io/download.ts';
import { editErrorText } from './editText.ts';
import { useApp } from './state/context.ts';
import { useToday } from './state/useToday.ts';
import {
  BACKUP_UI as B,
  FILE_PROBLEM_TEXTS,
  FILE_UI as F,
  formatDateDe,
  formatMegabytes,
} from './texts.ts';
import { applyRestore, readFileText, writeBackup } from './viewmodel/backupFlow.ts';

type Refusal = { problem: FileProblem | 'unreadable'; text: string };

/** The refusal of a file in words (problem codes of `readBackupFile` plus the two size cases of the page). */
function refusalText(problem: FileProblem | 'unreadable'): string {
  return problem === 'unreadable' ? F.readFailed : FILE_PROBLEM_TEXTS.backup[problem];
}

export function BackupPage() {
  const { controller, snapshot } = useApp();
  const state = snapshot.state;
  const today = useToday(controller.todayKey);
  const last = useMemo(() => (state ? lastBackup(state) : null), [state]);
  const warning = backupWarning(last, today);

  const [exporting, setExporting] = useState(false);
  const [exportNote, setExportNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [safetyName, setSafetyName] = useState<string | null>(null);

  const [reading, setReading] = useState(false);
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const [read, setRead] = useState<BackupRead | null>(null);
  const [plan, setPlan] = useState<RestorePlan | null>(null);
  const [tick, setTick] = useState(false);
  const [word, setWord] = useState('');
  const [replacing, setReplacing] = useState(false);
  const [failure, setFailure] = useState<Reason | null>(null);
  const [done, setDone] = useState<{ date: string; generation: number } | null>(null);
  const doneHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (done) doneHeading.current?.focus();
  }, [done]);
  if (!state) return null;

  const writeNow = async (safety: boolean) => {
    setExporting(true);
    setExportNote(null);
    const r = await writeBackup(controller);
    setExporting(false);
    if (!r.ok) {
      setExportNote({ ok: false, text: `${B.exportFailed}: ${editErrorText(r.reason)}` });
      return;
    }
    downloadText(r.value.file.fileName, r.value.file.text);
    // the entry of the backup is part of the stand now: the preview of a waiting restore is computed again from it
    const cur = controller.getSnapshot().state;
    if (read && cur) setPlan(planRestore(cur, read));
    if (safety) setSafetyName(r.value.file.fileName);
    setExportNote(
      r.value.logged.ok
        ? { ok: true, text: B.exported(r.value.file.fileName, r.value.file.checksum.slice(0, 12)) }
        : {
            ok: false,
            text: B.exportedNotLogged(r.value.file.fileName, editErrorText(r.value.logged.reason)),
          },
    );
  };

  const resetPreview = () => {
    setRead(null);
    setPlan(null);
    setTick(false);
    setWord('');
    setFailure(null);
    setRefusal(null);
  };

  const onFile = async (file: File | undefined) => {
    resetPreview();
    setDone(null);
    if (!file) return;
    setReading(true);
    const t = await readFileText(file, 'backup');
    if (!t.ok) {
      setReading(false);
      setRefusal({
        problem: t.problem,
        text:
          t.problem === 'too-large'
            ? F.tooLargeFile(formatMegabytes(t.size), formatMegabytes(MAX_BACKUP_BYTES))
            : F.readFailed,
      });
      return;
    }
    const r = await readBackupFile(t.text);
    setReading(false);
    if (!r.ok) {
      setRefusal({ problem: r.problem, text: refusalText(r.problem) });
      return;
    }
    setRead(r.value);
    setPlan(planRestore(state, r.value));
  };

  const confirmed = tick && word.trim() === B.confirmWord;
  const identical = plan?.diff?.identical === true;
  const doRestore = async () => {
    if (!read || !plan || !confirmed || identical || replacing) return;
    setReplacing(true);
    setFailure(null);
    const r = await applyRestore(controller, read, plan);
    setReplacing(false);
    if (r.ok) {
      setDone({ date: formatDateDe(read.createdOn), generation: r.value.generation });
      resetPreview();
    } else setFailure(r.reason);
  };

  return (
    <article className="page">
      <h1>{B.title}</h1>
      <p>{B.intro}</p>

      <section
        className="box box-warn"
        aria-labelledby="backup-unenc"
        data-testid="backup-unencrypted"
      >
        <h2 id="backup-unenc">{B.unencryptedTitle}</h2>
        <p>{B.unencrypted}</p>
      </section>

      <section aria-labelledby="backup-last-title">
        <h2 id="backup-last-title">{B.lastTitle}</h2>
        <p data-testid="backup-last">
          {last === null
            ? B.lastNever
            : B.lastLine(formatDateDe(last.on), Math.max(0, daysBetween(last.on, today)))}
        </p>
        {last !== null && <p className="muted">{B.lastSource[last.source]}</p>}
        {warning !== null && (
          <p
            role="status"
            className="box box-warn"
            data-testid="backup-warning"
            data-kind={warning.kind}
          >
            {warning.kind === 'never' ? B.warnNever : B.warnOld(warning.days, BACKUP_WARN_DAYS)}
          </p>
        )}
      </section>

      <section aria-labelledby="backup-export-title">
        <h2 id="backup-export-title">{B.exportTitle}</h2>
        <p>{B.exportText}</p>
        <button
          type="button"
          className="btn btn-primary"
          disabled={exporting}
          onClick={() => void writeNow(false)}
          data-testid="backup-export"
        >
          {exporting ? B.exporting : B.exportButton}
        </button>
        <p
          role="status"
          aria-live="polite"
          className={
            exportNote === null ? 'live' : exportNote.ok ? 'live box box-info' : 'live box box-warn'
          }
          data-testid="backup-export-note"
        >
          {exportNote?.text ?? ''}
        </p>
      </section>

      <section aria-labelledby="backup-restore-title">
        <h2 id="backup-restore-title">{B.restoreTitle}</h2>
        <p>{B.restoreText}</p>
        <label>
          {B.fileLabel}
          <input
            type="file"
            accept=".json,application/json"
            onChange={(e) => {
              void onFile(e.target.files?.[0]);
              e.target.value = '';
            }}
            data-testid="restore-file"
          />
        </label>
        <p role="status" aria-live="polite" data-testid="restore-reading" className="live">
          {reading ? F.reading : ''}
        </p>
        {refusal !== null && (
          <section
            role="alert"
            className="box box-error"
            data-testid="restore-refusal"
            data-problem={refusal.problem}
          >
            <p>
              <strong>{F.refused}.</strong> {refusal.text}
            </p>
            <p className="muted">
              {F.unchanged} ({F.codeLabel}: <code>{refusal.problem}</code>)
            </p>
          </section>
        )}
        {done !== null && (
          <section
            className="box box-info"
            aria-labelledby="restore-done-title"
            data-testid="restore-done"
          >
            <h3 id="restore-done-title" ref={doneHeading} tabIndex={-1}>
              {B.doneTitle}
            </h3>
            <p>{B.done(done.date, done.generation)}</p>
          </section>
        )}
        {read !== null && plan !== null && (
          <section
            className="rpanel"
            aria-labelledby="restore-preview-title"
            data-testid="restore-preview"
          >
            <h3 id="restore-preview-title">{B.previewTitle}</h3>
            <p data-testid="restore-preview-file">
              {B.previewFile(formatDateDe(plan.createdOn), plan.checksum.slice(0, 12))}
            </p>
            {plan.currentGeneration !== null && plan.currentSavedOn !== null && (
              <p>{B.previewCurrent(plan.currentGeneration, formatDateDe(plan.currentSavedOn))}</p>
            )}
            {plan.before !== null && (
              <p data-testid="restore-preview-numbers">
                {B.previewNumbers(plan.before.mandates, plan.after.mandates)}
              </p>
            )}
            {plan.diff !== null && (
              <ul className="facts-list" data-testid="restore-diff">
                {Object.entries(B.diffLists).map(([key, label]) => {
                  const d = (
                    plan.diff as unknown as Record<
                      string,
                      { added: number; removed: number; changed: number; same: number }
                    >
                  )[key];
                  if (!d) return null;
                  return (
                    <li key={key} data-list={key}>
                      <strong>{label}:</strong> {B.diffLine(d.added, d.removed, d.changed, d.same)}
                    </li>
                  );
                })}
              </ul>
            )}
            {identical && (
              <p className="box box-info" data-testid="restore-identical">
                {B.identical}
              </p>
            )}
            <section
              className="box box-warn"
              role="alert"
              aria-labelledby="restore-warn-title"
              data-testid="restore-warning"
            >
              <h4 id="restore-warn-title">{B.replaceWarnTitle}</h4>
              <p>{B.replaceWarn}</p>
            </section>
            <section
              className="box box-info"
              aria-labelledby="restore-safety-title"
              data-testid="restore-safety"
            >
              <h4 id="restore-safety-title">{B.safetyTitle}</h4>
              <p>{B.safetyText}</p>
              <button
                type="button"
                className="btn btn-primary"
                disabled={exporting}
                onClick={() => void writeNow(true)}
                data-testid="restore-safety-button"
              >
                {B.safetyButton}
              </button>
              <p className="muted" data-testid="restore-safety-state">
                {safetyName === null ? B.safetyNotDone : B.safetyDone(safetyName)}
              </p>
            </section>
            {!identical && (
              <>
                <label className="radio">
                  <input
                    type="checkbox"
                    checked={tick}
                    onChange={(e) => setTick(e.target.checked)}
                    data-testid="restore-tick"
                  />
                  <span>{B.confirmTick}</span>
                </label>
                <label>
                  {B.confirmWordLabel}
                  <input
                    type="text"
                    value={word}
                    autoComplete="off"
                    autoCapitalize="off"
                    spellCheck={false}
                    onChange={(e) => setWord(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && confirmed) void doRestore();
                    }}
                    data-testid="restore-word"
                  />
                </label>
              </>
            )}
            {failure !== null && (
              <p
                role="alert"
                className="box box-error"
                data-testid="restore-failure"
                data-reason={failure}
              >
                <strong>{B.failed}:</strong>{' '}
                {failure === 'stale-state'
                  ? B.staleText
                  : failure === 'too-large'
                    ? B.tooLargeLog
                    : editErrorText(failure)}{' '}
                {B.failedKept}
              </p>
            )}
            <div>
              <button
                type="button"
                className="btn btn-danger"
                disabled={!confirmed || identical || replacing}
                onClick={() => void doRestore()}
                data-testid="restore-apply"
              >
                {replacing ? B.replacing : B.replaceButton}
              </button>
              <button
                type="button"
                className="btn"
                onClick={resetPreview}
                data-testid="restore-cancel"
              >
                {B.cancel}
              </button>
            </div>
          </section>
        )}
      </section>
    </article>
  );
}
