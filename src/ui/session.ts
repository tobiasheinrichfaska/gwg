import { createContext, useContext } from 'react';
import type { Vault } from 'local-vault';
import type { TabLockResult } from '../io/tabLock.ts';

/** What the open app knows about its surroundings: the vault, the lock button, the one-tab-per-app result. */
export interface Session {
  readonly vault: Vault;
  /** Closes the vault and shows the gate again. */
  readonly lock: () => void;
  readonly tabLock: TabLockResult;
}

export const SessionContext = createContext<Session | null>(null);

export function useSession(): Session {
  const s = useContext(SessionContext);
  if (!s) throw new Error('useSession outside the app');
  return s;
}
