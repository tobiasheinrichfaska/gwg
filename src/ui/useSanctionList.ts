// Keeps the stored sanctions list loaded for the pages that need it (loading reads the blocks and builds the index in slices; progress is shown).
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { Reason } from '../logic/index.ts';
import { getLoaded, subscribeSession, type LoadedList } from './sanctionSession.ts';
import { useApp } from './state/context.ts';
import { loadStoredListFlow } from './viewmodel/sanctionFlow.ts';

export interface ListLoad {
  loaded: LoadedList | null;
  /** 0..1 while loading, null when idle. */
  progress: number | null;
  error: Reason | null;
  /** The record says a list is stored, but the store holds none (no pointer): not damaged, simply gone (e.g. after a restore on another device). */
  missing: boolean;
  reload: () => void;
}

export function useSanctionList(): ListLoad {
  const { controller, snapshot } = useApp();
  const state = snapshot.state;
  const loaded = useSyncExternalStore(subscribeSession, getLoaded, getLoaded);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<Reason | null>(null);
  const [missing, setMissing] = useState(false);
  const [tick, setTick] = useState(0);
  const running = useRef(false);
  const wantHash = state?.sanctions.list?.hash ?? null;
  useEffect(() => {
    if (
      !state ||
      wantHash === null ||
      (loaded !== null && loaded.hash === wantHash) ||
      running.current
    )
      return;
    const store = controller.documentStore();
    if (store === null) return;
    running.current = true;
    setError(null);
    setMissing(false);
    setProgress(0);
    void loadStoredListFlow(store, state, { onProgress: (f) => setProgress(f) }).then((r) => {
      running.current = false;
      setProgress(null);
      if (!r.ok) setError(r.reason);
      else if (r.value === null) setMissing(true);
    });
  }, [controller, state, wantHash, loaded, tick]);
  return { loaded, progress, error, missing, reload: () => setTick((t) => t + 1) };
}
