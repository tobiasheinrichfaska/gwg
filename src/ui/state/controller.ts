// The state container, free of React: phases, the one central `commit`, a queue so two saves never run in parallel.
// No domain logic here: loading, saving, the generation check and every error code come from `src/logic/store.ts`.
import {
  emptyAppState,
  isRestorableLoadError,
  loadState,
  readPointerGeneration,
  restoredState,
  saveState,
  type BackupRead,
  type AppState,
  type DateKey,
  type DocumentStore,
  type Reason,
  type Result,
  type SaveInfo,
} from '../../logic/index.ts';

/**
 * loading: reading the store. empty: nothing was ever saved (first save uses expectedGeneration 'none').
 * ready: a stored state is loaded. error: loading failed (`loadError`). stale: another tab saved (`stale-state`): this tab
 * never saves again, the user reloads.
 */
export type Phase = 'loading' | 'empty' | 'ready' | 'error' | 'stale';

export interface Snapshot {
  readonly phase: Phase;
  /** Set for 'empty' (the empty state) and 'ready'. */
  readonly state: AppState | null;
  readonly loadError: Reason | null;
  /** The current generation was damaged and the one before it was loaded (shown until acknowledged). */
  readonly recoveredFrom: { generation: number; reason: Reason } | null;
  /** Old generations the last save could not delete (0 = clean). */
  readonly leftovers: number;
  /** Blocks the start swept away after an interrupted write. */
  readonly swept: number;
  /** A save is running or waiting. */
  readonly saving: boolean;
  /** The last save failed (not 'stale-state'): the stored state is unchanged. */
  readonly saveError: Reason | null;
  /** "Replace stored data" is running. */
  readonly replacing: boolean;
  /** "Replace stored data" failed. */
  readonly replaceError: Reason | null;
  /** The store is known (loading reached it): "replace" is possible. */
  readonly canReplace: boolean;
}

export interface StoreOpening {
  readonly store: DocumentStore;
  readonly swept: number;
}

export type Updater = AppState | ((current: AppState) => AppState);

/** A change that can refuse: it sees the CURRENT state when its turn in the queue comes (round 25, used by the import). */
export type CheckedUpdater = (current: AppState) => Result<AppState>;

const INITIAL: Snapshot = {
  phase: 'loading',
  state: null,
  loadError: null,
  recoveredFrom: null,
  leftovers: 0,
  swept: 0,
  saving: false,
  saveError: null,
  replacing: false,
  replaceError: null,
  canReplace: false,
};

export class AppController {
  private snap: Snapshot = INITIAL;
  private readonly listeners = new Set<() => void>();
  private store: DocumentStore | null = null;
  private started: Promise<void> | undefined;
  private tail: Promise<unknown> = Promise.resolve();
  private pending = 0;

  /**
   * `open` opens the store (in the app: `startStore(vault)`); `today` is the one clock of the UI. Both are parameters so
   * the container runs in tests with `MemoryStore`/`FailingStore` and a fixed day.
   */
  constructor(
    private readonly open: () => Promise<Result<StoreOpening>>,
    private readonly today: () => DateKey,
  ) {}

  readonly getSnapshot = (): Snapshot => this.snap;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** The open store (null while loading): the sanctions list lives under its own keys next to the state (round 34). */
  readonly documentStore = (): DocumentStore | null => this.store;

  /** The day the UI uses for every call into the logic. */
  readonly todayKey = (): DateKey => this.today();

  private set(patch: Partial<Snapshot>): void {
    this.snap = { ...this.snap, ...patch };
    for (const l of [...this.listeners]) l();
  }

  /** Opens the store and loads the state. Idempotent (the second call returns the first one's promise). */
  start(): Promise<void> {
    this.started ??= this.load();
    return this.started;
  }

  private async load(): Promise<void> {
    const opened = await this.open();
    if (!opened.ok) {
      this.set({ phase: 'error', loadError: opened.reason });
      return;
    }
    this.store = opened.value.store;
    const loaded = await loadState(this.store);
    if (!loaded.ok) {
      this.set({
        phase: 'error',
        loadError: loaded.reason,
        swept: opened.value.swept,
        canReplace: true,
      });
      return;
    }
    if (loaded.value === null) {
      this.set({
        phase: 'empty',
        state: emptyAppState(this.today()),
        swept: opened.value.swept,
        canReplace: true,
      });
      return;
    }
    this.set({
      phase: 'ready',
      state: loaded.value.state,
      recoveredFrom: loaded.value.recoveredFrom,
      swept: opened.value.swept,
      canReplace: true,
    });
  }

  /**
   * THE way to save: one save after the other (a queue), each with `expectedGeneration` of the generation this container
   * knows ('none' while nothing was ever saved). The next state is a value or a function of the CURRENT state (use the
   * function when several commits may be waiting). Its `savedOn` is set to today and its `generation` is ignored.
   * 'stale-state' ends saving in this tab for good (phase 'stale'): nothing is ever overwritten. Any other failure leaves
   * the container's state as it was and shows `saveError`.
   */
  commit(next: Updater): Promise<Result<SaveInfo>> {
    return this.enqueue(next);
  }

  /**
   * Like `commit`, but the change can refuse: `next(current)` runs when its turn comes, on the then current state. A refusal is
   * returned as it is (nothing is saved, the phase and `saveError` stay as they were: it is not a storage failure, so a merge
   * computed from an older state answers 'stale-state' here without switching the whole tab to the stale screen).
   */
  commitChecked(next: CheckedUpdater): Promise<Result<SaveInfo>> {
    return this.enqueue(next, true);
  }

  private enqueue(next: Updater | CheckedUpdater, checked = false): Promise<Result<SaveInfo>> {
    this.pending++;
    this.set({ saving: true });
    const job = this.tail.then(() => this.runCommit(next, checked));
    this.tail = job.then(
      () => undefined,
      () => undefined,
    );
    return job.finally(() => {
      this.pending--;
      if (this.pending === 0) this.set({ saving: false });
    });
  }

  private async runCommit(
    next: Updater | CheckedUpdater,
    checked: boolean,
  ): Promise<Result<SaveInfo>> {
    const { phase, state } = this.snap;
    if (phase === 'stale') return { ok: false, reason: 'stale-state' };
    if ((phase !== 'ready' && phase !== 'empty') || state === null || this.store === null)
      return { ok: false, reason: 'storage-failed' };
    let candidate: AppState;
    if (checked) {
      const c = (next as CheckedUpdater)(state);
      if (!c.ok) return c;
      candidate = c.value;
    } else
      candidate = typeof next === 'function' ? (next as (c: AppState) => AppState)(state) : next;
    const toSave: AppState = { ...candidate, savedOn: this.today() };
    const r = await saveState(this.store, toSave, {
      expectedGeneration: phase === 'empty' ? 'none' : state.generation,
    });
    if (r.ok) {
      this.set({
        phase: 'ready',
        state: { ...toSave, generation: r.value.generation },
        leftovers: r.value.leftovers,
        saveError: null,
      });
    } else if (r.reason === 'stale-state') {
      this.set({ phase: 'stale', saveError: null });
    } else {
      this.set({ saveError: r.reason });
    }
    return r;
  }

  dismissSaveError(): void {
    this.set({ saveError: null });
  }

  dismissRecovered(): void {
    this.set({ recoveredFrom: null });
  }

  dismissLeftovers(): void {
    this.set({ leftovers: 0 });
  }

  /**
   * Replaces a stored state that cannot be loaded by an EMPTY one (`replaceBroken`): the old data is gone afterwards. Never
   * automatic: it needs `confirmed === true` (the UI asks twice) and the phase 'error' with a known store. It can fail
   * ('stale-state' when the pointer is readable but a part is damaged: `replaceBroken` only replaces a lost or unreadable pointer).
   */
  async replaceBroken(confirmed: boolean): Promise<Result<SaveInfo>> {
    if (
      confirmed !== true ||
      this.snap.phase !== 'error' ||
      this.store === null ||
      this.snap.replacing
    )
      return { ok: false, reason: 'storage-failed' };
    this.set({ replacing: true, replaceError: null });
    const fresh = emptyAppState(this.today());
    const r = await saveState(this.store, fresh, {
      expectedGeneration: 'none',
      replaceBroken: true,
    });
    if (r.ok) {
      this.set({
        phase: 'ready',
        state: { ...fresh, generation: r.value.generation },
        loadError: null,
        recoveredFrom: null,
        leftovers: r.value.leftovers,
        replacing: false,
      });
    } else {
      this.set({ replacing: false, replaceError: r.reason });
    }
    return r;
  }

  /**
   * Restore from the load error screen (round 33): puts the stand of a backup file that was read strictly in place of a stored stand
   * that cannot be loaded. The old data is gone afterwards. Never automatic: it needs `confirmed === true` (the UI asks twice), the
   * phase 'error' with a known store and a content error (`isRestorableLoadError`). A readable pointer is replaced through
   * `replaceDamaged` (with the generation that was read), a lost or unreadable one through `replaceBroken`. The restored stand
   * carries the entry 'backup-restored' (the numbers before are unknown: the stand did not load). Any failure leaves the stored
   * data as it was (a failing write leaves the damaged state in place).
   */
  async restoreFromBackup(read: BackupRead, confirmed: boolean): Promise<Result<SaveInfo>> {
    const { loadError } = this.snap;
    if (
      confirmed !== true ||
      this.snap.phase !== 'error' ||
      this.store === null ||
      this.snap.replacing ||
      loadError === null ||
      !isRestorableLoadError(loadError)
    )
      return { ok: false, reason: 'storage-failed' };
    this.set({ replacing: true, replaceError: null });
    const fail = (reason: Reason): Result<SaveInfo> => {
      this.set({ replacing: false, replaceError: reason });
      return { ok: false, reason };
    };
    const restored = restoredState(null, read, this.today(), loadError);
    if (!restored.ok) return fail(restored.reason);
    const g = await readPointerGeneration(this.store);
    if (!g.ok) return fail(g.reason);
    const r = await saveState(
      this.store,
      restored.value,
      g.value === null
        ? { expectedGeneration: 'none', replaceBroken: true }
        : { expectedGeneration: g.value, replaceDamaged: true },
    );
    if (!r.ok) return fail(r.reason);
    this.set({
      phase: 'ready',
      state: { ...restored.value, generation: r.value.generation },
      loadError: null,
      recoveredFrom: null,
      leftovers: r.value.leftovers,
      replacing: false,
    });
    return r;
  }
}
