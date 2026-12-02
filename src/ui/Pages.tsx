import { useMemo, useState } from 'react';
import {
  BACKUP_WARN_DAYS,
  backupWarning,
  daysBetween,
  lastBackup,
  sanctionDue,
} from '../logic/index.ts';
import { LockSettings } from 'local-vault';
import { version } from '../../package.json';
import { RiskGroupsPage } from './GroupsPage.tsx';
import { AuditPage } from './AuditPage.tsx';
import { ClarifyPage } from './ClarifyPage.tsx';
import { FormsPage } from './FormsPage.tsx';
import { IssuesPage } from './IssuesPage.tsx';
import { TargetsPage } from './TargetsPage.tsx';
import { BackupPage } from './BackupPage.tsx';
import { LogPage } from './LogPage.tsx';
import { ImportPage } from './ImportPage.tsx';
import { MandateListPage } from './ListPage.tsx';
import { TasksPage } from './TasksPage.tsx';
import { CheckPage } from './CheckPage.tsx';
import { SanctionListPage } from './SanctionListPage.tsx';
import { useApp } from './state/context.ts';
import { useSession } from './session.ts';
import { useToday } from './state/useToday.ts';
import {
  BACKUP_UI as B,
  INFO_UI as I,
  STATUS_UI as ST,
  TASK_UI as TK,
  NAV_TEXTS,
  PLACEHOLDER_TEXTS,
  PLACEHOLDER_UI as P,
  VAULT_TEXTS_DE,
  formatDateDe,
  type PlaceholderPageId,
} from './texts.ts';

function PlaceholderPage({ id }: { id: PlaceholderPageId }) {
  const text = PLACEHOLDER_TEXTS[id];
  if (text === undefined) return null;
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
  const today = useToday(controller.todayKey);
  const last = useMemo(() => (state ? lastBackup(state) : null), [state]);
  const warning = backupWarning(last, today);
  const sanction = useMemo(() => (state ? sanctionDue(state, today) : null), [state, today]);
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
          <dt>{I.lastBackup}</dt>
          <dd data-testid="info-last-backup">
            {last === null
              ? I.lastBackupNever
              : I.lastBackupOn(formatDateDe(last.on), Math.max(0, daysBetween(last.on, today)))}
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

      {warning !== null && (
        <p
          role="status"
          className="box box-warn"
          data-testid="info-backup-warning"
          data-kind={warning.kind}
        >
          {warning.kind === 'never' ? B.warnNever : B.warnOld(warning.days, BACKUP_WARN_DAYS)}
        </p>
      )}

      {sanction !== null && (
        <p
          role="status"
          className={sanction.due ? 'box box-warn' : 'muted'}
          data-testid="info-sanctions"
          data-due={sanction.due ? 'yes' : 'no'}
        >
          {sanction.due ? ST.infoDue(TK.sanctionLine(sanction)) : ST.infoOk}
        </p>
      )}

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
  if (page === 'sanktionsliste') return <SanctionListPage />;
  if (page === 'abgleich') return <CheckPage />;
  if (page === 'sicherung') return <BackupPage />;
  if (page === 'protokoll') return <LogPage />;
  if (page === 'risikogruppen') return <RiskGroupsPage />;
  if (page in PLACEHOLDER_TEXTS) return <PlaceholderPage id={page as PlaceholderPageId} />;
  return null;
}
