// One tab per app: the second tab shows a notice instead of working. Not available (no Web Locks): a hint, no blocking.
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { ensureTabLock, type TabLockResult } from '../io/tabLock.ts';
import { TabCheckingScreen, TabTakenScreen } from './Screens.tsx';

/** After a reload the old page may release its lock a moment after the new one asks: ask again a few times first. */
const RETRY_MS = 250;
const RETRIES = 3;
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

async function acquireWithRetry(): Promise<TabLockResult> {
  let result = await ensureTabLock();
  for (let i = 0; i < RETRIES && result === 'taken'; i++) {
    await wait(RETRY_MS);
    result = await ensureTabLock();
  }
  return result;
}

export function TabGuard({ children }: { children: (tabLock: TabLockResult) => ReactNode }) {
  const [result, setResult] = useState<TabLockResult | undefined>();
  const check = useCallback(() => {
    setResult(undefined);
    void acquireWithRetry().then(setResult);
  }, []);
  useEffect(() => {
    let gone = false;
    void acquireWithRetry().then((r) => {
      if (!gone) setResult(r);
    });
    return () => {
      gone = true;
    };
  }, []);
  if (result === undefined) return <TabCheckingScreen />;
  if (result === 'taken') return <TabTakenScreen onRetry={check} />;
  return <>{children(result)}</>;
}
