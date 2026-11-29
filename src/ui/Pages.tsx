import { useState } from 'react';
import { LockSettings } from 'local-vault';
import { version } from '../../package.json';
import { RiskGroupsPage } from './GroupsPage.tsx';
import { AuditPage } from './AuditPage.tsx';
import { ClarifyPage } from './ClarifyPage.tsx';
import { FormsPage } from './FormsPage.tsx';
import { IssuesPage } from './IssuesPage.tsx';
import { TargetsPage } from './TargetsPage.tsx';
import { ImportPage } from './ImportPage.tsx';
import { MandateListPage } from './ListPage.tsx';
import { TasksPage } from './TasksPage.tsx';
import { useApp } from './state/context.ts';
import { useSession } from './session.ts';
import {
  INFO_UI as I,
  NAV_TEXTS,
  PLACEHOLDER_TEXTS,
  PLACEHOLDER_UI as P,
  VAULT_TEXTS_DE,
  formatDateDe,
  type PlaceholderPageId,
} from './texts.ts';

function PlaceholderPage({ id }: { id: PlaceholderPageId }) {
  const text = PLACEHOLDER_TEXTS[id];
  return (
    <article className="page">
      <h1>{NAV_TEXTS.pages[id]}</h1>
      <p className="badge">{P.status}</p>
      <h2>{P.whatLabel}</h2>
      <p>{text.what}</p>
      <h2>{P.leadsToLabel}</h2>
      <p>{text.leadsTo}</p>
      <p className="muted">{P.note}</p>
    </article>
  );
}

// LockSettings has its own "lock now" button, which locks by reloading the page: named apart from the button above it
const LOCK_SETTINGS_TEXTS = { ...VAULT_TEXTS_DE, lockNowButton: 'Sperren mit Neuladen' };

function InfoPage() {
  const { controller, snapshot: s } = useApp();
  const session = useSession();
  const state = s.state;
  const [needsLock, setNeedsLock] = useState(false);
  return (
    <article className="page">
      <h1>{I.title}</h1>
      <p>{I.intro}</p>
      <dl className="facts">
        <div>
          <dt>{I.version}</dt>
          <dd data-testid="info-version">{version}</dd>
        </div>
        <div>
          <dt>{I.generation}</dt>
          <dd data-testid="info-generation">
            {state === null || state.generation === 0
              ? `0 (${I.generationNever})`
              : String(state.generation)}
          </dd>
        </div>
        <div>
          <dt>{I.savedOn}</dt>
          <dd data-testid="info-saved-on">
            {state === null || state.generation === 0
              ? I.savedOnNever
              : formatDateDe(state.savedOn)}
          </dd>
        </div>
        <div>
          <dt>{I.mandates}</dt>
          <dd data-testid="info-mandates">
            {state === null ? '–' : String(state.mandates.length)}
          </dd>
        </div>
        <div>
          <dt>{I.swept}</dt>
          <dd>{String(s.swept)}</dd>
        </div>
        <div>
          <dt>{I.tabLock}</dt>
          <dd>{session.tabLock === 'held' ? I.tabLockHeld : I.tabLockUnavailable}</dd>
        </div>
      </dl>

      <section className="box box-info" aria-labelledby="backup-notice">
        <h2 id="backup-notice">{I.backupNotice}</h2>
        <p>{I.backupNoticeDetail}</p>
      </section>

      {s.phase === 'empty' && (
        <section className="box" aria-labelledby="empty-title">
          <h2 id="empty-title">{I.emptyTitle}</h2>
          <p>{I.emptyText}</p>
          <button
            type="button"
            className="btn btn-primary"
            disabled={s.saving}
            onClick={() => void controller.commit((cur) => cur)}
          >
            {I.createButton}
          </button>
        </section>
      )}

      <section aria-labelledby="lock-title">
        <h2 id="lock-title">{I.lockTitle}</h2>
        <button
          type="button"
          className="btn"
          onClick={() => {
            // asked at the click (LockSettings below can turn the lock on without re-rendering this page)
            if (session.vault.isLockOn()) session.lock();
            else setNeedsLock(true);
          }}
        >
          {I.lockButton}
        </button>
        <p className="muted" role={needsLock ? 'alert' : undefined}>
          {needsLock ? I.lockNeedsLock : I.lockHint}
        </p>
        <LockSettings vault={session.vault} texts={LOCK_SETTINGS_TEXTS} />
      </section>
    </article>
  );
}

/** The page behind a page id of the navigation. */
export function PageView({ page }: { page: string }) {
  if (page === 'info') return <InfoPage />;
  if (page === 'liste') return <MandateListPage />;
  if (page === 'import') return <ImportPage />;
  if (page === 'aufgaben') return <TasksPage />;
  if (page === 'audit') return <AuditPage />;
  if (page === 'beziehungen') return <ClarifyPage />;
  if (page === 'rechtsformen') return <FormsPage />;
  if (page === 'offene') return <IssuesPage />;
  if (page === 'pruefziele') return <TargetsPage />;
  if (page === 'risikogruppen') return <RiskGroupsPage />;
  if (page in PLACEHOLDER_TEXTS) return <PlaceholderPage id={page as PlaceholderPageId} />;
  return null;
}
