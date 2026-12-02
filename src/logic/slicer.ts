import { SANCTION_SLICE_MS } from './config.ts';

/*
 * Cooperative time slicing (round 34): long work (reading a list, building the index, the comparison) calls `due()` in its loops and,
 * when it says true, `await yieldNow()`. No Web Worker: the work runs on the interface thread, but in slices of about `SANCTION_SLICE_MS`,
 * with the thread handed back in between (`setTimeout` 0 / the host's own scheduler). No clock of its own beyond `now`, which tests replace.
 */

/** Thrown inside sliced work when the caller aborted; the public functions catch it and answer `aborted`. */
export class Aborted extends Error {
  constructor() {
    super('aborted');
    this.name = 'Aborted';
  }
}

export interface AbortFlag {
  aborted: boolean;
}

export interface SliceOptions {
  /** Hands the thread back. Default: a macrotask (`setTimeout` 0), so rendering and input run in between. */
  yieldFn?: () => Promise<void>;
  /** Milliseconds per slice (default `SANCTION_SLICE_MS`). */
  sliceMs?: number;
  /** Clock in milliseconds (default `performance.now`). */
  now?: () => number;
  /** Checked at every `due()`: work stops with `Aborted`. */
  signal?: AbortFlag;
  /** Called after each hand-back with a 0..1 hint of the caller's own choosing is NOT used here; progress is reported by the work itself. */
}

export interface Slicer {
  /** True when the slice is used up (or the abort flag is set): the caller then awaits `yieldNow()`. Cheap. */
  due(): boolean;
  /** Hands the thread back, starts a new slice, and throws `Aborted` when the flag is set. */
  yieldNow(): Promise<void>;
  /** `if (due()) await yieldNow()` in one call. */
  tick(): Promise<void>;
  /** Number of hand-backs so far (tests). */
  readonly yields: number;
  /** The longest stretch (ms) between two hand-backs so far. */
  readonly longest: number;
}

const defaultYield = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
const defaultNow = (): number =>
  typeof performance !== 'undefined' ? performance.now() : Date.now();

export function createSlicer(options: SliceOptions = {}): Slicer {
  const now = options.now ?? defaultNow;
  const sliceMs = options.sliceMs ?? SANCTION_SLICE_MS;
  const yieldFn = options.yieldFn ?? defaultYield;
  const signal = options.signal;
  let start = now();
  const s = {
    yields: 0,
    longest: 0,
    due(): boolean {
      if (signal?.aborted === true) return true;
      return now() - start >= sliceMs;
    },
    async yieldNow(): Promise<void> {
      s.longest = Math.max(s.longest, now() - start);
      s.yields++;
      await yieldFn();
      start = now();
      if (signal?.aborted === true) throw new Aborted();
    },
    async tick(): Promise<void> {
      if (s.due()) await s.yieldNow();
    },
  };
  return s;
}
