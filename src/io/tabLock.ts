/**
 * One tab per app (CLAUDE.md, storage): a Web Lock `gwg-tab`, taken with `ifAvailable` and held until the tab closes.
 * A second tab gets 'taken'. Without `navigator.locks` the answer is 'unavailable': the caller says so but does not
 * block. This is on top of the store lock `gwg-store` (which only serialises saves) and local-vault's `onExternalChange`.
 */
export const TAB_LOCK_NAME = 'gwg-tab';

export type TabLockResult = 'held' | 'taken' | 'unavailable';

export function acquireTabLock(
  locks: LockManager | undefined = typeof navigator === 'undefined' ? undefined : navigator.locks,
  name: string = TAB_LOCK_NAME,
): Promise<TabLockResult> {
  if (!locks || typeof locks.request !== 'function') return Promise.resolve('unavailable');
  return new Promise<TabLockResult>((resolve) => {
    try {
      locks
        .request(name, { ifAvailable: true }, (lock) => {
          if (lock === null) {
            resolve('taken');
            return undefined;
          }
          resolve('held');
          // never settles: the lock is held until the tab is closed
          return new Promise<void>(() => undefined);
        })
        .catch(() => resolve('unavailable'));
    } catch {
      resolve('unavailable');
    }
  });
}

let shared: Promise<TabLockResult> | undefined;

/**
 * The same answer for every caller in this tab (React StrictMode runs effects twice: the second request must not meet
 * the lock the first one holds). A 'taken' answer is not kept, so "check again" asks anew.
 */
export function ensureTabLock(
  locks?: LockManager,
  name: string = TAB_LOCK_NAME,
): Promise<TabLockResult> {
  if (!shared) {
    const p = acquireTabLock(locks, name);
    shared = p;
    void p.then((r) => {
      if (r === 'taken' && shared === p) shared = undefined;
    });
  }
  return shared;
}

/** For tests: forget the kept answer. */
export function resetTabLockForTests(): void {
  shared = undefined;
}
