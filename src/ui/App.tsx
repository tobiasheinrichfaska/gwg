// UI shell: tab guard -> vault gate -> state container -> navigation. No domain logic here; everything comes from
// src/logic/ (rules, store) and src/io/ (vault store, tab lock).
import { useCallback, useEffect, useMemo, useState } from 'react';
import { VaultGate } from 'local-vault';
import { WheelNav } from 'rad-navi';
import { startStore } from '../io/vaultStore.ts';
import { clearClarifyDrafts } from './clarifyDrafts.ts';
import { clearDrafts } from './drafts.ts';
import { clearSanctionSession } from './sanctionSession.ts';
import type { TabLockResult } from '../io/tabLock.ts';
import { readLastPage, writeLastPage } from './lastPage.ts';
import { NAV_TREE, PAGES } from './navTree.ts';
import { Notices } from './Notices.tsx';
import { PageView } from './Pages.tsx';
import { ExternalChangeScreen, LoadErrorScreen, LoadingScreen, StaleScreen } from './Screens.tsx';
import { SessionContext, type Session } from './session.ts';
import { AppStateProvider } from './state/AppStateProvider.tsx';
import { useApp } from './state/context.ts';
import { TabGuard } from './TabGuard.tsx';
import { LOCK_ACTION_LABEL, NOTICE_TEXTS, VAULT_TEXTS_DE, WHEEL_TEXTS_DE } from './texts.ts';
import { vault } from './vault.ts';

const reloadPage = () => location.reload();

/** The state container decides which screen shows. */
function Shell({ tabLock, onLock }: { tabLock: TabLockResult; onLock: () => void }) {
  const { controller, snapshot } = useApp();
  const startNode = useMemo(() => readLastPage(), []);
  const pageFor = useCallback((page: string) => <PageView page={page} />, []);
  const extraAction = useMemo(() => ({ label: LOCK_ACTION_LABEL, onActivate: onLock }), [onLock]);

  if (snapshot.phase === 'loading') return <LoadingScreen />;
  if (snapshot.phase === 'error' && snapshot.loadError !== null) {
    return (
      <LoadErrorScreen
        reason={snapshot.loadError}
        canReplace={snapshot.canReplace}
        replacing={snapshot.replacing}
        replaceError={snapshot.replaceError}
        onReload={reloadPage}
        onReplace={() => void controller.replaceBroken(true)}
        onRestore={(read) => void controller.restoreFromBackup(read, true)}
      />
    );
  }
  if (snapshot.phase === 'stale') return <StaleScreen onReload={reloadPage} />;
  return (
    <>
      <Notices
        snapshot={snapshot}
        tabLockUnavailable={tabLock === 'unavailable'}
        onDismissSaveError={() => controller.dismissSaveError()}
        onDismissRecovered={() => controller.dismissRecovered()}
        onDismissLeftovers={() => controller.dismissLeftovers()}
      />
      <WheelNav
        tree={NAV_TREE}
        pages={PAGES}
        pageFor={pageFor}
        startNode={startNode}
        onOpenChange={writeLastPage}
        status={snapshot.saving ? NOTICE_TEXTS.saving : undefined}
        extraAction={extraAction}
        texts={WHEEL_TEXTS_DE}
      />
    </>
  );
}

/** Inside the open vault: watches for changes by another tab, then runs the state container. */
function OpenApp({ tabLock, onLock }: { tabLock: TabLockResult; onLock: () => void }) {
  const [external, setExternal] = useState<'startAnew' | 'keys' | null>(null);
  useEffect(() => vault.onExternalChange((c) => setExternal(c.kind)), []);
  const session = useMemo<Session>(() => ({ vault, lock: onLock, tabLock }), [onLock, tabLock]);
  if (external !== null)
    return <ExternalChangeScreen kind={external} onReload={reloadPage} onLock={onLock} />;
  return (
    <SessionContext.Provider value={session}>
      <AppStateProvider openStore={() => startStore(vault)}>
        <Shell tabLock={tabLock} onLock={onLock} />
      </AppStateProvider>
    </SessionContext.Provider>
  );
}

export function App() {
  // "Lock now": close the vault (keys and data leave memory), then the gate starts again under a new key.
  const [gate, setGate] = useState(0);
  const lock = useCallback(() => {
    clearDrafts();
    clearClarifyDrafts();
    clearSanctionSession();
    void vault.close().then(() => setGate((g) => g + 1));
  }, []);
  return (
    <TabGuard>
      {(tabLock) => (
        <div className="gwg-gate">
          <VaultGate key={gate} vault={vault} texts={VAULT_TEXTS_DE}>
            <OpenApp tabLock={tabLock} onLock={lock} />
          </VaultGate>
        </div>
      )}
    </TabGuard>
  );
}
