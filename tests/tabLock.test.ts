import { vi } from 'vitest';
import {
  acquireTabLock,
  ensureTabLock,
  resetTabLockForTests,
  TAB_LOCK_NAME,
} from '../src/io/tabLock.ts';

type Cb = (lock: object | null) => unknown;
/** A LockManager double: the first request gets the lock and keeps it, later ones with ifAvailable get null. */
function fakeLocks(opts: { reject?: boolean } = {}) {
  const held = new Set<string>();
  const requests: { name: string; options: unknown }[] = [];
  const locks = {
    request(name: string, options: { ifAvailable?: boolean }, cb: Cb) {
      requests.push({ name, options });
      if (opts.reject) return Promise.reject(new Error('no'));
      if (held.has(name)) return Promise.resolve(cb(null));
      held.add(name);
      return Promise.resolve(cb({ name }));
    },
  };
  return { locks: locks as unknown as LockManager, requests };
}

describe('tab lock', () => {
  beforeEach(resetTabLockForTests);

  it('first tab holds, second is told "taken" (ifAvailable, name gwg-tab)', async () => {
    const { locks, requests } = fakeLocks();
    expect(await acquireTabLock(locks)).toBe('held');
    expect(await acquireTabLock(locks)).toBe('taken');
    expect(requests.every((r) => r.name === TAB_LOCK_NAME && r.name === 'gwg-tab')).toBe(true);
    expect(requests.every((r) => (r.options as { ifAvailable: boolean }).ifAvailable)).toBe(true);
  });

  it('no Web Locks: "unavailable" (the caller warns but does not block)', async () => {
    // The default argument reads the global `navigator.locks`; Node 24 (CI) has it, Node 22 does not:
    // state the environment instead of depending on it.
    vi.stubGlobal('navigator', {});
    try {
      expect(await acquireTabLock()).toBe('unavailable');
      expect(await acquireTabLock(undefined)).toBe('unavailable');
    } finally {
      vi.unstubAllGlobals();
    }
    expect(await acquireTabLock({} as unknown as LockManager)).toBe('unavailable');
  });

  it('a failing lock request is "unavailable", not a crash', async () => {
    expect(await acquireTabLock(fakeLocks({ reject: true }).locks)).toBe('unavailable');
  });

  it('ensureTabLock gives every caller in this tab the same answer (StrictMode asks twice)', async () => {
    const { locks, requests } = fakeLocks();
    const [a, b] = await Promise.all([ensureTabLock(locks), ensureTabLock(locks)]);
    expect([a, b]).toEqual(['held', 'held']);
    expect(await ensureTabLock(locks)).toBe('held');
    expect(requests.length).toBe(1);
  });

  it('a "taken" answer is not kept: checking again asks anew', async () => {
    const { locks } = fakeLocks();
    await acquireTabLock(locks); // another "tab" holds it
    expect(await ensureTabLock(locks)).toBe('taken');
    await Promise.resolve();
    expect(await ensureTabLock(locks)).toBe('taken');
  });
});
