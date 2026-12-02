import { createContext, useContext, useSyncExternalStore } from 'react';
import type { AppController, Snapshot } from './controller.ts';

export const ControllerContext = createContext<AppController | null>(null);

/** The container and its current snapshot. Only inside `AppStateProvider`. */
export function useApp(): { controller: AppController; snapshot: Snapshot } {
  const controller = useContext(ControllerContext);
  if (!controller) throw new Error('useApp outside AppStateProvider');
  const snapshot = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot,
  );
  return { controller, snapshot };
}
