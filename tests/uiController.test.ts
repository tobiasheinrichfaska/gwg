import { AppController, type Snapshot, type StoreOpening } from '../src/ui/state/controller.ts';
import { todayKey } from '../src/ui/state/today.ts';
import {
  MemoryStore,
  StoreError,
  fail,
  ok,
  type DocumentStore,
  type Result,
} from '../src/logic/index.ts';
import {
  FailingStore,
  TODAY,
  randomMandate,
  randomState,
  rng,
  saveNow,
  value,
} from './storeHelpers.ts';

const open =
  (store: DocumentStore, swept = 0) =>
  (): Promise<Result<StoreOpening>> =>
    Promise.resolve(ok({ store, swept }));

const make = (store: DocumentStore) => new AppController(open(store), () => TODAY);

async function started(store: DocumentStore): Promise<AppController> {
  const c = make(store);
  await c.start();
  return c;
}

const mandateState = (n: number) => randomState(rng(n), 3);

describe('todayKey', () => {
  it('is the local date as a DateKey (the one place that decides "today")', () => {
    expect(todayKey(new Date(2026, 10, 29, 23, 59, 59))).toBe('2026-11-29');
    expect(todayKey(new Date(2026, 0, 5, 0, 0, 0))).toBe('2026-01-05');
  });
});

describe('AppController: loading phases', () => {
  it('starts in "loading", an empty store gives "empty" with the empty state (generation 0)', async () => {
    const c = make(new MemoryStore());
    expect(c.getSnapshot().phase).toBe('loading');
    await c.start();
    const s = c.getSnapshot();
    expect(s.phase).toBe('empty');
    expect(s.state?.generation).toBe(0);
    expect(s.state?.savedOn).toBe(TODAY);
    expect(s.state?.mandates).toEqual([]);
  });

  it('a stored state gives "ready" with its generation', async () => {
    const store = new MemoryStore();
    const st = mandateState(1);
    value(await saveNow(store, st));
    const c = await started(store);
    expect(c.getSnapshot().phase).toBe('ready');
    expect(c.getSnapshot().state?.generation).toBe(1);
    expect(c.getSnapshot().state?.mandates.length).toBe(st.mandates.length);
  });

  it('start is idempotent (React StrictMode runs effects twice)', async () => {
    const store = new FailingStore();
    const c = make(store);
    await Promise.all([c.start(), c.start()]);
    expect(c.getSnapshot().phase).toBe('empty');
  });

  it('notifies subscribers', async () => {
    const c = make(new MemoryStore());
    let calls = 0;
    const off = c.subscribe(() => calls++);
    await c.start();
    expect(calls).toBeGreaterThan(0);
    off();
    const before = calls;
    await c.commit((s) => s);
    expect(calls).toBe(before);
  });

  it('the store cannot be opened: phase "error" with the code, no replace offered', async () => {
    const c = new AppController(
      () => Promise.resolve(fail('storage-failed')),
      () => TODAY,
    );
    await c.start();
    const s = c.getSnapshot();
    expect(s.phase).toBe('error');
    expect(s.loadError).toBe('storage-failed');
    expect(s.canReplace).toBe(false);
    expect((await c.replaceBroken(true)).ok).toBe(false);
  });

  it('a failing read is "error" storage-failed, never a recovery', async () => {
    const store = new MemoryStore();
    value(await saveNow(store, mandateState(2)));
    store.get = () => Promise.reject(new StoreError('storage-failed', 'x'));
    const c = await started(store);
    expect(c.getSnapshot().phase).toBe('error');
    expect(c.getSnapshot().loadError).toBe('storage-failed');
  });

  it('a lost pointer is "error" bad-response', async () => {
    const store = new MemoryStore();
    value(await saveNow(store, mandateState(3)));
    store.data.delete('state/current');
    const c = await started(store);
    expect(c.getSnapshot().loadError).toBe('bad-response');
  });

  it('damage without a fallback is "error" bad-checksum', async () => {
    const store = new MemoryStore();
    value(await saveNow(store, mandateState(4)));
    store.data.set('state/g1/mandates', 'kaputt');
    const c = await started(store);
    expect(c.getSnapshot().loadError).toBe('bad-checksum');
  });

  it('damaged current generation with a good previous one: loads it and says so (recoveredFrom)', async () => {
    const store = new MemoryStore();
    value(await saveNow(store, mandateState(5)));
    value(await saveNow(store, mandateState(6)));
    store.data.set('state/g2/mandates', 'kaputt');
    const c = await started(store);
    const s = c.getSnapshot();
    expect(s.phase).toBe('ready');
    expect(s.recoveredFrom).toEqual({ generation: 2, reason: 'bad-checksum' });
    c.dismissRecovered();
    expect(c.getSnapshot().recoveredFrom).toBeNull();
  });
});

describe('AppController: commit', () => {
  it('the very first save uses expectedGeneration "none" and gives generation 1', async () => {
    const store = new MemoryStore();
    const c = await started(store);
    const r = await c.commit((s) => ({ ...s, mandates: [randomMandate(rng(1), 1, ['gmbh'])] }));
    expect(r.ok).toBe(true);
    expect(c.getSnapshot().phase).toBe('ready');
    expect(c.getSnapshot().state?.generation).toBe(1);
    expect(c.getSnapshot().state?.mandates.length).toBe(1);
    // a second container sees it
    const again = await started(store);
    expect(again.getSnapshot().phase).toBe('ready');
    expect(again.getSnapshot().state?.generation).toBe(1);
  });

  it('sets savedOn to today and ignores the generation of the given state', async () => {
    const store = new MemoryStore();
    const c = await started(store);
    await c.commit({ ...mandateState(7), savedOn: '2000-01-01', generation: 99 });
    expect(c.getSnapshot().state?.savedOn).toBe(TODAY);
    expect(c.getSnapshot().state?.generation).toBe(1);
  });

  it('two commits at once are queued: one save after the other, no stale-state, generations 1 and 2', async () => {
    const store = new MemoryStore();
    const c = await started(store);
    const seen: boolean[] = [];
    c.subscribe(() => seen.push(c.getSnapshot().saving));
    const a = c.commit((s) => ({ ...s, mandates: [randomMandate(rng(1), 1, ['gmbh'])] }));
    expect(c.getSnapshot().saving).toBe(true);
    const b = c.commit((s) => ({
      ...s,
      mandates: [...s.mandates, randomMandate(rng(2), 2, ['gmbh'])],
    }));
    const [ra, rb] = await Promise.all([a, b]);
    expect(value(ra).generation).toBe(1);
    expect(value(rb).generation).toBe(2);
    expect(c.getSnapshot().saving).toBe(false);
    expect(seen).toContain(true);
    // the second one worked on the result of the first (function form)
    expect(c.getSnapshot().state?.mandates.length).toBe(2);
    const again = await started(store);
    expect(again.getSnapshot().state?.generation).toBe(2);
    expect(again.getSnapshot().state?.mandates.length).toBe(2);
  });

  it('saves never run in parallel (at most one save inside the store at a time)', async () => {
    class Counting extends MemoryStore {
      running = 0;
      max = 0;
      override async put(key: string, text: string) {
        this.running++;
        this.max = Math.max(this.max, this.running);
        await new Promise((r) => setTimeout(r, 1));
        await super.put(key, text);
        this.running--;
      }
    }
    const store = new Counting();
    const c = await started(store);
    await Promise.all([1, 2, 3, 4].map(() => c.commit((s) => s)));
    expect(store.max).toBe(1);
    expect(c.getSnapshot().state?.generation).toBe(4);
  });

  it('another tab saved: "stale-state" ends saving here for good, nothing is overwritten', async () => {
    const store = new MemoryStore();
    value(await saveNow(store, mandateState(8)));
    const tabA = await started(store);
    const tabB = await started(store);
    expect((await tabB.commit((s) => s)).ok).toBe(true); // generation 2
    const stored = new Map(store.data);
    const r = await tabA.commit((s) => ({ ...s, mandates: [] }));
    expect(r).toEqual({ ok: false, reason: 'stale-state' });
    expect(tabA.getSnapshot().phase).toBe('stale');
    expect(tabA.getSnapshot().saveError).toBeNull();
    expect(store.data).toEqual(stored); // not a byte changed
    // later commits (also queued ones) never touch the store again
    const r2 = await tabA.commit((s) => s);
    expect(r2).toEqual({ ok: false, reason: 'stale-state' });
    expect(store.data).toEqual(stored);
  });

  it('a failing save is shown as saveError, the state stays, the next save works', async () => {
    {
      const store = new FailingStore();
      value(await saveNow(store, mandateState(9)));
      const c = await started(store);
      const before = c.getSnapshot().state;
      store.puts = 0;
      store.failPutAt = 1;
      const r = await c.commit((s) => ({ ...s, mandates: [] }));
      expect(r).toEqual({ ok: false, reason: 'storage-failed' });
      const s: Snapshot = c.getSnapshot();
      expect(s.saveError).toBe('storage-failed');
      expect(s.phase).toBe('ready');
      expect(s.state).toBe(before);
      expect(s.saving).toBe(false);
      store.failPutAt = -1;
      const r2 = await c.commit((x) => x);
      expect(r2.ok).toBe(true);
      expect(c.getSnapshot().saveError).toBeNull();
      c.dismissSaveError();
    }
  });

  it('a full storage is its own code', async () => {
    class Full extends MemoryStore {
      full = false;
      override put(key: string, text: string) {
        return this.full
          ? Promise.reject(new StoreError('storage-full', 'quota'))
          : super.put(key, text);
      }
    }
    const store = new Full();
    value(await saveNow(store, mandateState(10)));
    const c = await started(store);
    store.full = true;
    const r = await c.commit((s) => s);
    expect(r).toEqual({ ok: false, reason: 'storage-full' });
    expect(c.getSnapshot().saveError).toBe('storage-full');
  });

  it('commit while loading or after a load error does nothing', async () => {
    const c = make(new MemoryStore());
    expect((await c.commit((s) => s)).ok).toBe(false);
    const store = new MemoryStore();
    value(await saveNow(store, mandateState(11)));
    store.data.delete('state/current');
    const e = await started(store);
    const before = new Map(store.data);
    expect((await e.commit(mandateState(12))).ok).toBe(false);
    expect(store.data).toEqual(before);
  });

  it('leftovers of a save are kept in the snapshot and can be dismissed', async () => {
    const store = new FailingStore();
    value(await saveNow(store, mandateState(13)));
    value(await saveNow(store, mandateState(14)));
    const c = await started(store);
    store.deletes = 0;
    store.failDeleteAt = 0;
    const r = await c.commit((s) => s);
    expect(value(r).leftovers).toBeGreaterThan(0);
    expect(c.getSnapshot().leftovers).toBeGreaterThan(0);
    c.dismissLeftovers();
    expect(c.getSnapshot().leftovers).toBe(0);
  });
});

describe('AppController: replaceBroken', () => {
  async function lostPointer() {
    const store = new MemoryStore();
    value(await saveNow(store, mandateState(15)));
    store.data.delete('state/current');
    return { store, c: await started(store) };
  }

  it('never without confirmation, and never automatically', async () => {
    const { store, c } = await lostPointer();
    const before = new Map(store.data);
    expect((await c.replaceBroken(false)).ok).toBe(false);
    expect(store.data).toEqual(before);
    expect(c.getSnapshot().phase).toBe('error'); // loading never replaced anything by itself
  });

  it('a lost pointer: after the confirmation an empty state is saved and the app is "ready"', async () => {
    const { c } = await lostPointer();
    const r = await c.replaceBroken(true);
    expect(r.ok).toBe(true);
    expect(c.getSnapshot().phase).toBe('ready');
    expect(c.getSnapshot().loadError).toBeNull();
    expect(c.getSnapshot().state?.mandates).toEqual([]);
  });

  it('a readable pointer with a damaged part: replacing is refused (stale-state), nothing is lost, the error stays', async () => {
    const store = new MemoryStore();
    value(await saveNow(store, mandateState(16)));
    store.data.set('state/g1/mandates', 'kaputt');
    const c = await started(store);
    const before = new Map(store.data);
    const r = await c.replaceBroken(true);
    expect(r.ok).toBe(false);
    expect(c.getSnapshot().phase).toBe('error');
    expect(c.getSnapshot().replaceError).toBe('stale-state');
    expect(store.data).toEqual(before);
  });
});
