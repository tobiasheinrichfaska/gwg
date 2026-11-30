// Screens that replace the app when it must not work: loading, load error, stale state, external change, second tab.
import { useState, type ReactNode } from 'react';
import {
  MAX_BACKUP_BYTES,
  isRestorableLoadError,
  readBackupFile,
  type BackupRead,
  type Reason,
} from '../logic/index.ts';
import { readFileText } from './viewmodel/backupFlow.ts';
import {
  APP_TITLE,
  FILE_PROBLEM_TEXTS,
  FILE_UI,
  REASON_ACTIONS,
  RESTORE_SCREEN_UI as R,
  formatDateDe,
  formatMegabytes,
  REASON_TEXTS,
  REPLACEABLE_REASONS,
  SCREEN_TEXTS as S,
} from './texts.ts';

function ScreenFrame({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="gwg screen">
      <p className="app-name">{APP_TITLE}</p>
      <h1>{title}</h1>
      {children}
    </main>
  );
}

export function LoadingScreen() {
  return (
    <ScreenFrame title={APP_TITLE}>
      <p role="status">{S.loading}</p>
    </ScreenFrame>
  );
}

export interface LoadErrorScreenProps {
  readonly reason: Reason;
  readonly canReplace: boolean;
  readonly replacing: boolean;
  readonly replaceError: Reason | null;
  readonly onReload: () => void;
  /** Called only after the second confirmation. */
  readonly onReplace: () => void;
  /** Tests: start in the second stage. */
  readonly initialStage?: 'ask' | 'confirm';
  /**
   * Round 33: restore from a backup file that was read strictly. Called only after the file was accepted and the user confirmed
   * "alte Daten sind dann weg". Without it no restore is offered.
   */
  readonly onRestore?: (read: BackupRead) => void;
  /** Tests: show the restore panel open. */
  readonly initialRestoreOpen?: boolean;
}

/** The restore panel of the load error screen: choose a file, read it strictly, then the warning and the confirmation. */
function RestorePanel({
  replacing,
  onRestore,
  onCancel,
}: {
  replacing: boolean;
  onRestore: (read: BackupRead) => void;
  onCancel: () => void;
}) {
  const [reading, setReading] = useState(false);
  const [read, setRead] = useState<BackupRead | null>(null);
  const [refusal, setRefusal] = useState<{ problem: string; text: string } | null>(null);
  const onFile = async (file: File | undefined) => {
    setRead(null);
    setRefusal(null);
    if (!file) return;
    setReading(true);
    const t = await readFileText(file, 'backup');
    if (!t.ok) {
      setReading(false);
      setRefusal({
        problem: t.problem,
        text:
          t.problem === 'too-large'
            ? FILE_UI.tooLargeFile(formatMegabytes(t.size), formatMegabytes(MAX_BACKUP_BYTES))
            : FILE_UI.readFailed,
      });
      return;
    }
    const r = await readBackupFile(t.text);
    setReading(false);
    if (r.ok) setRead(r.value);
    else setRefusal({ problem: r.problem, text: FILE_PROBLEM_TEXTS.backup[r.problem] });
  };
  return (
    <section aria-labelledby="restore-title" className="box" data-testid="screen-restore">
      <h2 id="restore-title">{R.title}</h2>
      <p>{R.intro}</p>
      <label>
        {R.fileLabel}
        <input
          type="file"
          accept=".json,application/json"
          disabled={replacing}
          onChange={(e) => {
            void onFile(e.target.files?.[0]);
            e.target.value = '';
          }}
          data-testid="screen-restore-file"
        />
      </label>
      <p role="status" aria-live="polite" className="live">
        {reading ? FILE_UI.reading : ''}
      </p>
      {refusal !== null && (
        <section
          role="alert"
          className="box box-error"
          data-testid="screen-restore-refusal"
          data-problem={refusal.problem}
        >
          <p>
            <strong>{FILE_UI.refused}.</strong> {refusal.text}
          </p>
          <p className="muted">
            {FILE_UI.unchanged} ({FILE_UI.codeLabel}: <code>{refusal.problem}</code>)
          </p>
        </section>
      )}
      {read !== null && (
        <section
          role="alertdialog"
          aria-labelledby="restore-warn"
          className="box box-warn"
          data-testid="screen-restore-confirm"
        >
          <p data-testid="screen-restore-summary">
            {R.summary(formatDateDe(read.createdOn), read.counts.mandates)}
          </p>
          <h3 id="restore-warn">{R.warnTitle}</h3>
          <p>{R.warn}</p>
          <button
            type="button"
            className="btn btn-danger"
            disabled={replacing}
            onClick={() => onRestore(read)}
            data-testid="screen-restore-apply"
          >
            {replacing ? R.restoring : R.confirm}
          </button>
        </section>
      )}
      <button type="button" className="btn" onClick={onCancel} disabled={replacing}>
        {R.cancel}
      </button>
    </section>
  );
}

/**
 * A stored state that could not be loaded: what is wrong and what to do. Replacing the data is never automatic: first a
 * button that only opens the warning, then a second one that does it.
 */
export function LoadErrorScreen(p: LoadErrorScreenProps) {
  const [stage, setStage] = useState<'ask' | 'confirm'>(p.initialStage ?? 'ask');
  const replaceable = p.canReplace && REPLACEABLE_REASONS.includes(p.reason);
  const restorable = p.canReplace && p.onRestore !== undefined && isRestorableLoadError(p.reason);
  const [restoreOpen, setRestoreOpen] = useState(p.initialRestoreOpen ?? false);
  return (
    <ScreenFrame title={S.loadErrorTitle}>
      <section role="alert" className="box box-error">
        <p>
          <strong>{REASON_TEXTS[p.reason]}</strong>
        </p>
        <p>{S.noOverwrite}</p>
        <p className="muted">
          {S.codeLabel}: <code>{p.reason}</code>
        </p>
      </section>
      <section>
        <h2>{S.actionLabel}</h2>
        <p>{REASON_ACTIONS[p.reason]}</p>
        <button type="button" className="btn btn-primary" onClick={p.onReload}>
          {S.retry}
        </button>
      </section>
      {restorable && !restoreOpen && (
        <section>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setRestoreOpen(true)}
            data-testid="screen-restore-start"
          >
            {R.start}
          </button>
        </section>
      )}
      {restorable && restoreOpen && p.onRestore && (
        <RestorePanel
          replacing={p.replacing}
          onRestore={p.onRestore}
          onCancel={() => setRestoreOpen(false)}
        />
      )}
      {replaceable && stage === 'ask' && (
        <section>
          <button type="button" className="btn" onClick={() => setStage('confirm')}>
            {S.replaceStart}
          </button>
        </section>
      )}
      {replaceable && stage === 'confirm' && (
        <section role="alertdialog" aria-labelledby="replace-title" className="box box-warn">
          <h2 id="replace-title">{S.replaceTitle}</h2>
          <p>{S.replaceWarning}</p>
          <button
            type="button"
            className="btn"
            onClick={() => setStage('ask')}
            disabled={p.replacing}
          >
            {S.replaceCancel}
          </button>
          <button
            type="button"
            className="btn btn-danger"
            onClick={p.onReplace}
            disabled={p.replacing}
          >
            {p.replacing ? S.replacing : S.replaceConfirm}
          </button>
        </section>
      )}
      {p.replaceError !== null && (
        <p role="alert" className="box box-error">
          <strong>{S.replaceFailed}:</strong> {REASON_TEXTS[p.replaceError]} ({S.codeLabel}:{' '}
          <code>{p.replaceError}</code>) {S.replaceFailedHint}
        </p>
      )}
    </ScreenFrame>
  );
}

export function StaleScreen({ onReload }: { onReload: () => void }) {
  return (
    <ScreenFrame title={S.staleTitle}>
      <section role="alert" className="box box-warn">
        <p>{S.staleText}</p>
      </section>
      <button type="button" className="btn btn-primary" onClick={onReload}>
        {S.staleReload}
      </button>
    </ScreenFrame>
  );
}

export function ExternalChangeScreen({
  kind,
  onReload,
  onLock,
}: {
  kind: 'startAnew' | 'keys';
  onReload: () => void;
  onLock: () => void;
}) {
  return (
    <ScreenFrame title={S.externalTitle}>
      <section role="alert" className="box box-warn">
        <p>{kind === 'startAnew' ? S.externalStartAnew : S.externalKeys}</p>
      </section>
      <button type="button" className="btn btn-primary" onClick={onReload}>
        {S.externalReload}
      </button>
      {kind === 'keys' && (
        <button type="button" className="btn" onClick={onLock}>
          {S.externalLock}
        </button>
      )}
    </ScreenFrame>
  );
}

export function TabTakenScreen({ onRetry }: { onRetry: () => void }) {
  return (
    <ScreenFrame title={S.tabTakenTitle}>
      <section role="alert" className="box box-warn">
        <p>{S.tabTakenText}</p>
      </section>
      <button type="button" className="btn btn-primary" onClick={onRetry}>
        {S.tabTakenRetry}
      </button>
    </ScreenFrame>
  );
}

export function TabCheckingScreen() {
  return (
    <ScreenFrame title={APP_TITLE}>
      <p role="status">{S.tabChecking}</p>
    </ScreenFrame>
  );
}
