// What the sanctions pages keep in the memory of the page (not in the stored state): the loaded list with its index and the result of the last
// comparison. Gone with a reload and when the app is locked; the stored state holds only the meta, the decisions and the record of the last run.
import type { ListMeta, RunResult, SanctionEntry, SanctionIndex } from '../logic/index.ts';

export interface LoadedList {
  hash: string;
  meta: ListMeta;
  entries: SanctionEntry[];
  index: SanctionIndex;
}

export interface LastResult {
  result: RunResult;
  listHash: string;
  ranOn: string;
  /** The generation of the state the run was recorded in (null = not recorded). */
  recorded: boolean;
}

let loaded: LoadedList | null = null;
let last: LastResult | null = null;
let listeners = new Set<() => void>();

const emit = () => {
  for (const l of [...listeners]) l();
};

export const getLoaded = (): LoadedList | null => loaded;
export const getLastResult = (): LastResult | null => last;
export const subscribeSession = (l: () => void): (() => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
export function setLoaded(l: LoadedList | null): void {
  loaded = l;
  if (l === null || (last !== null && last.listHash !== l.hash)) last = null;
  emit();
}
export function setLastResult(r: LastResult | null): void {
  last = r;
  emit();
}
/** Locking the app: everything goes. */
export function clearSanctionSession(): void {
  loaded = null;
  last = null;
  emit();
}
export function resetSessionListeners(): void {
  listeners = new Set();
}
