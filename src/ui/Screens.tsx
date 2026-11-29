// Screens that replace the app when it must not work: loading, load error, stale state, external change, second tab.
import { useState, type ReactNode } from 'react';
import type { Reason } from '../logic/index.ts';
import {
  APP_TITLE,
  REASON_ACTIONS,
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
}

/**
 * A stored state that could not be loaded: what is wrong and what to do. Replacing the data is never automatic: first a
 * button that only opens the warning, then a second one that does it.
 */
export function LoadErrorScreen(p: LoadErrorScreenProps) {
  const [stage, setStage] = useState<'ask' | 'confirm'>(p.initialStage ?? 'ask');
  const replaceable = p.canReplace && REPLACEABLE_REASONS.includes(p.reason);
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
