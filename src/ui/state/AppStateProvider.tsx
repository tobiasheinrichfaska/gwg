import { useEffect, useState, type ReactNode } from 'react';
import type { DateKey, Result } from '../../logic/index.ts';
import { AppController, type StoreOpening } from './controller.ts';
import { ControllerContext } from './context.ts';
import { todayKey } from './today.ts';

export interface AppStateProviderProps {
  /** Opens the store once the vault is open (in the app: `startStore(vault)`). */
  readonly openStore: () => Promise<Result<StoreOpening>>;
  /** Tests only; the app uses the browser date. */
  readonly today?: () => DateKey;
  readonly children: ReactNode;
}

/** Creates the container once, starts loading, and hands it to the tree. */
export function AppStateProvider({ openStore, today, children }: AppStateProviderProps) {
  const [controller] = useState(() => new AppController(openStore, today ?? todayKey));
  useEffect(() => {
    void controller.start();
  }, [controller]);
  return <ControllerContext.Provider value={controller}>{children}</ControllerContext.Provider>;
}
