import {
  BACKUP_FORMAT,
  MAX_AUDIT_LOG,
  MAX_AUDIT_LOG_CHARS,
  MAX_AUDIT_LOG_DATA_TEXT,
  MAX_AUDIT_LOG_JSON,
  MAX_AUDIT_LOG_TEXT,
  MAX_BACKUP_CHARS,
  MemoryStore,
  PART_NAMES,
  StoreError,
  addCustomForm,
  appendAuditLog,
  auditLogChars,
  auditRecordOf,
  backupFileName,
  changeCustomForm,
  diffStates,
  emptyAppState,
  emptyLegalFormBook,
  exportBackup,
  importBackup,
  isStoreKey,
  isStorePrefix,
  loadState,
  logFormChange,
  logFormRemoval,
  logQuestion,
  logWithdraw,
  parseParts,
  removeCustomForm,
  resolveLegalFormQuestion,
  rotateAuditLog,
  saveState,
  withdrawDecision,
  serializeParts,
  sha256Hex,
  type AppState,
  type AuditLogEntry,
  type DocumentStore,
} from '../src/logic/index.ts';
import { MAX_STATE_PART_CHARS } from '../src/logic/index.ts';
import {
  FailingStore,
  TODAY,
  saveNow,
  randomMandate,
  randomState,
  rng,
  value,
} from './storeHelpers.ts';

/** The state as the six stored texts: equal texts = equal states, whatever the key order of the objects. */
const texts = (s: AppState) => value(serializeParts(s));
const sameState = (a: AppState, b: AppState) => expect(texts(a)).toEqual(texts(b));

const loaded = async (store: MemoryStore) => {
  const r = value(await loadState(store));
  if (!r) throw new Error('nothing stored');
  return r;
};

const stateOf = (seed: number, n = 5) => randomState(rng(seed), n);

describe('store keys', () => {
  it('accepts local-vault blob names only', () => {
    for (const k of ['state/current', 'state/g12/risk-groups', 'a', '0.x_y:z/-'])
      expect(isStoreKey(k)).toBe(true);
    for (const k of ['', 'A', '/x', '-x', 'x y', 'ä', 'x'.repeat(201), 5, null, undefined])
      expect(isStoreKey(k)).toBe(false);
    expect(isStoreKey('x'.repeat(200))).toBe(true);
    expect(isStorePrefix('')).toBe(true);
    expect(isStorePrefix('state/g')).toBe(true);
    expect(isStorePrefix('State')).toBe(false);
  });
  it('MemoryStore rejects a bad key with a StoreError instead of storing it', async () => {
    const s = new MemoryStore();
    await expect(s.put('Bad Key', 'x')).rejects.toBeInstanceOf(StoreError);
    await expect(s.get('')).rejects.toBeInstanceOf(StoreError);
    expect(s.data.size).toBe(0);
  });
});

describe('saveState / loadState', () => {
  it('an empty store loads as null', async () => {
    expect(await loadState(new MemoryStore())).toEqual({ ok: true, value: null });
  });
  it('round trip, generation counts up, only the previous generation is kept', async () => {
    const store = new MemoryStore();
    const a = stateOf(1);
    const r1 = value(await saveNow(store, a));
    expect(r1).toEqual({ generation: 1, leftovers: 0 });
    const l1 = await loaded(store);
    expect(l1.recoveredFrom).toBeNull();
    expect(l1.state.generation).toBe(1);
    expect(l1.state.savedOn).toBe(a.savedOn);
    sameState(l1.state, a);
    expect(l1.state.mandates).toEqual(a.mandates);

    const b = stateOf(2);
    expect(value(await saveState(store, b, { expectedGeneration: 1 })).generation).toBe(2);
    const c = stateOf(3);
    expect(value(await saveState(store, c, { expectedGeneration: 2 })).generation).toBe(3);
    const keys = [...store.data.keys()];
    expect(keys.filter((k) => k.startsWith('state/g1/'))).toEqual([]); // two generations back: gone
    expect(keys.filter((k) => k.startsWith('state/g2/'))).toHaveLength(PART_NAMES.length);
    expect(keys.filter((k) => k.startsWith('state/g3/'))).toHaveLength(PART_NAMES.length);
    sameState((await loaded(store)).state, c);
  });
  it('every stored key is a valid blob name', async () => {
    const store = new MemoryStore();
    value(await saveNow(store, stateOf(4)));
    for (const k of store.data.keys()) expect(isStoreKey(k)).toBe(true);
  });
  it('refuses a state that could not be read back, and writes nothing', async () => {
    const bad = async (edit: (s: AppState) => void, reason: string) => {
      const store = new MemoryStore();
      const s = stateOf(5, 3);
      edit(s);
      expect(await saveNow(store, s)).toEqual({ ok: false, reason });
      expect(store.data.size).toBe(0);
    };
    await bad((s) => void (s.mandates[0]!.riskGroupId = 'X-99'), 'unknown-risk-group');
    await bad((s) => void (s.mandates[0]!.legalForm = 'gibt-es-nicht'), 'unknown-legal-form');
    await bad((s) => void s.mandates.push({ ...s.mandates[0]! }), 'duplicate-id');
    await bad((s) => void (s.mandates[0]!.lastCheckOn = '2026-02-30'), 'bad-date');
    await bad((s) => void (s.mandates[0]!.name = ' '), 'bad-id');
    await bad((s) => void (s.mandates[0]!.name = 'x'.repeat(1001)), 'too-large');
    await bad((s) => void (s.riskGroups[1]!.id = s.riskGroups[0]!.id), 'duplicate-id');
    await bad((s) => void (s.riskGroups[0]!.riskClass = 'extrem' as never), 'bad-response');
    await bad((s) => void (s.mandates as unknown[]).push(null), 'bad-response');
    await bad((s) => void (s.logs = [{ at: '2026-13-01', kind: 'x', text: 'y' }]), 'bad-date');
    await bad((s) => void (s.logs = [{ at: TODAY, kind: 'X Y', text: 'y' }]), 'bad-response');
    await bad((s) => void (s.savedOn = 'gestern'), 'bad-date');
    await bad((s) => void ((s as { decisions: unknown }).decisions = null), 'bad-response');
  });
  it('a mandate with an own legal form needs the book of the same state', async () => {
    const s = stateOf(6, 0);
    s.legalFormBook = emptyLegalFormBook();
    s.mandates = [{ ...randomMandate(rng(1), 0), legalForm: 'eigene-form' }];
    expect(await saveNow(new MemoryStore(), s)).toEqual({
      ok: false,
      reason: 'unknown-legal-form',
    });
  });

  it('an error at ANY write position leaves a readable state (before and after the text landed)', async () => {
    const A = stateOf(10);
    const B = stateOf(11);
    for (const mode of ['before', 'after'] as const) {
      for (let k = 0; k <= PART_NAMES.length; k++) {
        const store = new FailingStore();
        value(await saveNow(store, A));
        store.puts = 0;
        store.failPutAt = k;
        store.mode = mode;
        const r = await saveState(store, B, { expectedGeneration: 1 });
        expect(r).toEqual({ ok: false, reason: 'storage-failed' });
        const l = await loaded(store);
        expect(l.recoveredFrom).toBeNull();
        // only the pointer decides: B only when the pointer text landed
        sameState(l.state, mode === 'after' && k === PART_NAMES.length ? B : A);
        // and the store is not stuck: the next save works and wins
        store.failPutAt = -1;
        const gen = l.state.generation;
        value(await saveState(store, B, { expectedGeneration: gen }));
        sameState((await loaded(store)).state, B);
        expect([...store.data.keys()].some((x) => x.startsWith(`state/g${gen - 1}/`))).toBe(false);
      }
    }
  });
  it('an error at any write of the FIRST save: nothing stored, the next save works', async () => {
    const A = stateOf(12);
    // writes of a first save: marker, six parts, pointer (positions 0..7); position 8 (marker 'committed') is in storeFirstSave.test.ts
    for (let k = 0; k <= PART_NAMES.length + 1; k++) {
      const store = new FailingStore();
      store.failPutAt = k;
      expect((await saveNow(store, A)).ok).toBe(false);
      expect(value(await loadState(store))).toBeNull();
      store.failPutAt = -1;
      value(await saveState(store, A, { expectedGeneration: 0 }));
      sameState((await loaded(store)).state, A);
    }
  });
  it('a failing clean-up does not fail the save: leftovers are counted and removed by the next one', async () => {
    const store = new FailingStore();
    value(await saveNow(store, stateOf(13)));
    value(await saveNow(store, stateOf(14)));
    store.failDeleteAt = 0;
    const r = value(await saveNow(store, stateOf(15)));
    expect(r.generation).toBe(3);
    expect(r.leftovers).toBe(1);
    expect([...store.data.keys()].some((k) => k.startsWith('state/g1/'))).toBe(true);
    const again = value(await saveNow(store, stateOf(16)));
    expect(again.leftovers).toBe(0);
    expect([...store.data.keys()].some((k) => k.startsWith('state/g1/'))).toBe(false);
  });
  it('a failing read is a code, never a throw', async () => {
    const store = new MemoryStore();
    value(await saveNow(store, stateOf(17)));
    store.get = () => Promise.reject(new StoreError('storage-failed', 'closed'));
    expect(await loadState(store)).toEqual({ ok: false, reason: 'storage-failed' });
    expect(await saveNow(store, stateOf(18))).toEqual({ ok: false, reason: 'storage-failed' });
    store.get = () => Promise.reject(new Error('anything'));
    expect(await loadState(store)).toEqual({ ok: false, reason: 'storage-failed' });
  });
  it('a full storage is its own code', async () => {
    class Full extends MemoryStore {
      override put(): Promise<void> {
        return Promise.reject(new StoreError('storage-full', 'quota'));
      }
    }
    expect(await saveNow(new Full(), stateOf(19))).toEqual({ ok: false, reason: 'storage-full' });
  });

  describe('damage', () => {
    const twoGenerations = async () => {
      const store = new MemoryStore();
      const A = stateOf(20);
      const B = stateOf(21);
      value(await saveNow(store, A));
      value(await saveNow(store, B));
      return { store, A, B };
    };
    const repoint = async (store: MemoryStore, index: number, key: string, text: string) => {
      const p = JSON.parse(store.data.get('state/current')!);
      store.data.set(key, text);
      p.current.parts[index].chars = text.length;
      p.current.parts[index].sha256 = await sha256Hex(text);
      store.data.set('state/current', JSON.stringify(p));
    };

    it('a changed part falls back to the previous generation, loudly', async () => {
      for (const name of PART_NAMES) {
        const { store, A } = await twoGenerations();
        const key = `state/g2/${name}`;
        store.data.set(key, ' ' + store.data.get(key)!);
        const l = await loaded(store);
        expect(l.recoveredFrom).toEqual({ generation: 2, reason: 'bad-checksum' });
        sameState(l.state, A);
        expect(l.state.generation).toBe(2); // the pointer's generation: saving later is not 'stale'
      }
    });
    it('a missing part, a shortened part and a wrong checksum all fall back', async () => {
      const { store, A } = await twoGenerations();
      store.data.delete('state/g2/logs');
      expect((await loaded(store)).recoveredFrom).toEqual({
        generation: 2,
        reason: 'bad-response',
      });
      store.data.set('state/g2/logs', '{"version":1,"entries":[]}');
      const short = await loaded(store);
      expect(short.recoveredFrom?.reason).toBe('bad-checksum');
      sameState(short.state, A);
      const p = JSON.parse(store.data.get('state/current')!);
      p.current.parts[0].sha256 = '0'.repeat(64);
      store.data.set('state/current', JSON.stringify(p));
      expect((await loaded(store)).recoveredFrom?.reason).toBe('bad-checksum');
    });
    it('a part with a matching checksum but invalid content is refused by the strict parsers', async () => {
      const { store, A } = await twoGenerations();
      const text = store.data
        .get('state/g2/mandates')!
        .replace(/"idStatus":"[a-z]+"/, '"idStatus":"komisch"');
      await repoint(store, 0, 'state/g2/mandates', text);
      const l = await loaded(store);
      expect(l.recoveredFrom).toEqual({ generation: 2, reason: 'bad-status' });
      sameState(l.state, A);
    });
    it('a checksum is no protection against manipulation: a consistent forgery loads (documented limit)', async () => {
      const { store, B } = await twoGenerations();
      await repoint(store, 0, 'state/g2/mandates', JSON.stringify({ version: 1, mandates: [] }));
      const l = await loaded(store);
      expect(l.recoveredFrom).toBeNull();
      expect(l.state.mandates).toEqual([]);
      expect(B.mandates.length).toBeGreaterThan(0);
    });
    it('both generations broken: the code of the current one, no partial state', async () => {
      const { store } = await twoGenerations();
      store.data.set('state/g2/logs', 'kaputt');
      store.data.set('state/g1/decisions', 'kaputt');
      expect(await loadState(store)).toEqual({ ok: false, reason: 'bad-checksum' });
    });
    it('a damaged first generation without a fallback is an error', async () => {
      const store = new MemoryStore();
      value(await saveNow(store, stateOf(22)));
      store.data.set('state/g1/mandates', 'kaputt');
      expect(await loadState(store)).toEqual({ ok: false, reason: 'bad-checksum' });
    });
    it('an unreadable pointer is an error; saving over it needs replaceBroken', async () => {
      const { store } = await twoGenerations();
      for (const bad of [
        '',
        'nix',
        '[]',
        '{"format":"gwg-state","version":2}',
        '{"__proto__":{"x":1}}',
      ]) {
        store.data.set('state/current', bad);
        expect(await loadState(store)).toEqual({ ok: false, reason: 'bad-response' });
        expect(await saveNow(store, stateOf(23))).toEqual({ ok: false, reason: 'bad-response' });
      }
      const C = stateOf(24);
      const r = value(await saveState(store, C, { expectedGeneration: 0, replaceBroken: true }));
      expect(r.generation).toBe(3); // above every leftover generation
      sameState((await loaded(store)).state, C);
    });
    it('a pointer with a rewound previous generation or odd numbers is refused', async () => {
      const { store } = await twoGenerations();
      const good = JSON.parse(store.data.get('state/current')!);
      for (const f of [
        (p: any) => void (p.current.generation = 0),
        (p: any) => void (p.current.generation = 1.5),
        (p: any) => void (p.previous.generation = 5),
        (p: any) => void (p.current.parts = p.current.parts.slice(1)),
        (p: any) => void (p.current.parts[0].name = 'logs'),
        (p: any) => void (p.current.parts[0].sha256 = 'ABC'),
        (p: any) => void (p.extra = 1),
      ]) {
        const p = structuredClone(good);
        f(p);
        store.data.set('state/current', JSON.stringify(p));
        expect(await loadState(store)).toEqual({ ok: false, reason: 'bad-response' });
      }
    });
    it('a lost pointer: only the leftovers of an unfinished first save count as empty', async () => {
      const { store } = await twoGenerations();
      store.data.delete('state/current');
      expect(await loadState(store)).toEqual({ ok: false, reason: 'bad-response' });
      expect(await saveNow(store, stateOf(25))).toEqual({ ok: false, reason: 'bad-response' });
      const fresh = new MemoryStore();
      value(await saveNow(fresh, stateOf(26)));
      fresh.data.delete('state/current');
      // since round 23 a CONFIRMED first save (marker 'committed') that lost its pointer is no longer "empty"
      expect(await loadState(fresh)).toEqual({ ok: false, reason: 'bad-response' });
      expect(await saveNow(fresh, stateOf(26))).toEqual({ ok: false, reason: 'bad-response' });
      // a store of an older version has no marker: leftovers of generation 1 stay tolerated (compatibility)
      fresh.data.delete('state/started');
      expect(value(await loadState(fresh))).toBeNull();
      value(await saveState(fresh, stateOf(26), { expectedGeneration: 'none' }));
      expect(value(await loadState(fresh))).not.toBeNull();
    });
    it('saving after a recovery drops the broken generation and keeps the good one as fallback', async () => {
      const { store, A } = await twoGenerations();
      store.data.set('state/g2/logs', 'kaputt');
      const l = await loaded(store);
      expect(l.recoveredFrom).not.toBeNull();
      const C = stateOf(27);
      const r = value(
        await saveState(store, C, { expectedGeneration: l.state.generation, recovered: true }),
      );
      expect(r.generation).toBe(3);
      const keys = [...store.data.keys()];
      expect(keys.some((k) => k.startsWith('state/g2/'))).toBe(false);
      expect(keys.some((k) => k.startsWith('state/g1/'))).toBe(true);
      // g3 damaged now: the fallback is the good g1 (still A)
      store.data.set('state/g3/logs', 'kaputt');
      const l2 = await loaded(store);
      expect(l2.recoveredFrom?.generation).toBe(3);
      sameState(l2.state, A);
    });
  });

  describe('two tabs', () => {
    it('the second writer is stale and nothing is overwritten', async () => {
      const store = new MemoryStore();
      value(await saveNow(store, stateOf(30)));
      const tab1 = await loaded(store);
      const tab2 = await loaded(store);
      const mine = stateOf(31);
      value(await saveState(store, mine, { expectedGeneration: tab1.state.generation }));
      const before = new Map(store.data);
      expect(
        await saveState(store, stateOf(32), { expectedGeneration: tab2.state.generation }),
      ).toEqual({ ok: false, reason: 'stale-state' });
      expect(store.data).toEqual(before);
      sameState((await loaded(store)).state, mine);
    });
    it('0 means "nothing stored"', async () => {
      const store = new MemoryStore();
      expect(await saveState(store, stateOf(33), { expectedGeneration: 1 })).toEqual({
        ok: false,
        reason: 'stale-state',
      });
      value(await saveState(store, stateOf(33), { expectedGeneration: 0 }));
      expect(await saveState(store, stateOf(34), { expectedGeneration: 0 })).toEqual({
        ok: false,
        reason: 'stale-state',
      });
    });
  });

  describe('two tabs under the exclusive lock (B1)', () => {
    const tick = async (n: number) => {
      for (let i = 0; i < n; i++) await Promise.resolve();
    };
    /** One tab: waits a random number of ticks, then saves from the generation it loaded. */
    const tab = async (store: DocumentStore, base: AppState, delay: number) => {
      await tick(delay);
      return saveState(store, base, { expectedGeneration: base.generation });
    };

    it('200 random parallel saves of two tabs: exactly one wins per base generation, the other is stale, nothing is lost', async () => {
      const rnd = rng(4242);
      for (let run = 0; run < 200; run++) {
        const store = new MemoryStore();
        value(await saveNow(store, stateOf(100 + run)));
        const a = (await loaded(store)).state;
        const b = (await loaded(store)).state;
        const A = { ...stateOf(300 + run), generation: a.generation };
        const B = { ...stateOf(500 + run), generation: b.generation };
        const [ra, rb] = await Promise.all([
          tab(store, A, Math.floor(rnd() * 40)),
          tab(store, B, Math.floor(rnd() * 40)),
        ]);
        const oks = [ra, rb].filter((r) => r.ok);
        expect(oks).toHaveLength(1);
        const loser = ra.ok ? rb : ra;
        expect(loser).toEqual({ ok: false, reason: 'stale-state' });
        const l = await loaded(store);
        expect(l.recoveredFrom).toBeNull();
        expect(l.state.generation).toBe(2);
        sameState(l.state, ra.ok ? A : B);
      }
    });

    it('B1 scenario: tab B read g1, tab A saves g2 and g3, B then saves: stale, the generation never runs backwards, g3 survives', async () => {
      const store = new MemoryStore();
      value(await saveNow(store, stateOf(60)));
      const bState = (await loaded(store)).state; // generation 1
      const A2 = stateOf(61);
      const A3 = stateOf(62);
      value(await saveState(store, A2, { expectedGeneration: 1 }));
      value(await saveState(store, A3, { expectedGeneration: 2 }));
      expect(
        await saveState(store, stateOf(63), { expectedGeneration: bState.generation }),
      ).toEqual({ ok: false, reason: 'stale-state' });
      const l = await loaded(store);
      expect(l.state.generation).toBe(3);
      sameState(l.state, A3);
    });

    it('both tabs save five times with reload and retry: every save lands, generations only grow', async () => {
      const store = new MemoryStore();
      value(await saveNow(store, stateOf(70)));
      const seen: number[] = [];
      const worker = async (seed: number) => {
        let done = 0;
        while (done < 5) {
          const { state } = await loaded(store);
          const r = await saveState(store, stateOf(seed + done), {
            expectedGeneration: state.generation,
          });
          if (r.ok) {
            done++;
            seen.push(r.value.generation);
          } else expect(r.reason).toBe('stale-state');
        }
      };
      await Promise.all([worker(1000), worker(2000)]);
      expect([...seen].sort((x, y) => x - y)).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
      expect((await loaded(store)).state.generation).toBe(11);
      expect((await loaded(store)).recoveredFrom).toBeNull();
    });

    it('the pointer is read again directly before it is written: a change in between is stale', async () => {
      const store = new MemoryStore();
      value(await saveNow(store, stateOf(80)));
      const other = stateOf(81);
      const racing = new MemoryStore();
      for (const [k, v] of store.data) racing.data.set(k, v);
      let injected = false;
      const origPut = racing.put.bind(racing);
      racing.put = async (key: string, text: string) => {
        // the other tab slips its own save in after the first part of ours landed (no lock held by it)
        if (!injected && key === 'state/g2/decisions') {
          injected = true;
          const p = JSON.parse(racing.data.get('state/current')!);
          p.current.savedOn = '2026-01-01';
          racing.data.set('state/current', JSON.stringify(p));
        }
        return origPut(key, text);
      };
      expect(await saveState(racing, other, { expectedGeneration: 1 })).toEqual({
        ok: false,
        reason: 'stale-state',
      });
      expect(JSON.parse(racing.data.get('state/current')!).current.generation).toBe(1);
    });

    it('WITHOUT a lock the window stays open (documented limit: one tab per app)', async () => {
      // both tabs have checked and re-read the pointer, then both write it: a barrier makes the interleaving exact
      class NoLockStore extends MemoryStore {
        override withExclusive = undefined as unknown as MemoryStore['withExclusive'];
        waiting = 0;
        open!: () => void;
        readonly gate = new Promise<void>((r) => (this.open = r));
        override async put(key: string, text: string): Promise<void> {
          if (key === 'state/current' && this.data.has(key)) {
            if (++this.waiting === 2) this.open();
            await this.gate;
          }
          return super.put(key, text);
        }
      }
      const store = new NoLockStore();
      value(await saveNow(store, stateOf(90)));
      const a = (await loaded(store)).state;
      const rs = await Promise.all([
        saveState(store, stateOf(91), { expectedGeneration: a.generation }),
        saveState(store, stateOf(92), { expectedGeneration: a.generation }),
      ]);
      // both passed every check with the same base: one state is silently lost. This test pins the LIMIT, not a goal.
      expect(rs.every((r) => r.ok)).toBe(true);
      expect((await loaded(store)).state.generation).toBe(2);
    });

    it('a store without withExclusive still saves and loads (no lock, no warning from the logic)', async () => {
      class NoLockStore extends MemoryStore {
        override withExclusive = undefined as unknown as MemoryStore['withExclusive'];
      }
      const store = new NoLockStore();
      const s = stateOf(95);
      value(await saveNow(store, s));
      sameState((await loaded(store)).state, s);
    });
  });

  describe('fallback only for damaged content (B2)', () => {
    /** A store whose reads of one key fail once. */
    const flaky = (base: MemoryStore, key: string, reason: 'storage-failed' | 'storage-full') => {
      let armed = true;
      const get = base.get.bind(base);
      base.get = async (k: string) => {
        if (armed && k === key) {
          armed = false;
          throw new StoreError(reason, 'one-time read error');
        }
        return get(k);
      };
    };

    it('a one-time read error on the current generation is an error, not a recovery; nothing is thrown away', async () => {
      for (const reason of ['storage-failed', 'storage-full'] as const) {
        const store = new MemoryStore();
        const A = stateOf(110);
        const B = stateOf(111);
        value(await saveNow(store, A));
        value(await saveNow(store, B));
        const before = new Map(store.data);
        flaky(store, 'state/g2/logs', reason);
        expect(await loadState(store)).toEqual({ ok: false, reason });
        expect(store.data).toEqual(before);
        sameState((await loaded(store)).state, B); // the error was one-time: the good generation is still there
      }
    });

    it('a read error while saving is an error and writes nothing', async () => {
      const store = new MemoryStore();
      value(await saveNow(store, stateOf(112)));
      value(await saveNow(store, stateOf(113)));
      const before = new Map(store.data);
      flaky(store, 'state/g2/mandates', 'storage-failed');
      expect(await saveState(store, stateOf(114), { expectedGeneration: 2 })).toEqual({
        ok: false,
        reason: 'storage-failed',
      });
      expect(store.data).toEqual(before);
    });

    it('the caller forgets `recovered`: the good older generation is still kept as the fallback', async () => {
      const store = new MemoryStore();
      const A = stateOf(115);
      value(await saveNow(store, A));
      value(await saveNow(store, stateOf(116)));
      store.data.set('state/g2/logs', 'kaputt');
      const l = await loaded(store);
      expect(l.recoveredFrom?.reason).toBe('bad-checksum');
      const C = stateOf(117);
      value(await saveState(store, C, { expectedGeneration: l.state.generation })); // no `recovered`
      const keys = [...store.data.keys()];
      expect(keys.some((k) => k.startsWith('state/g1/'))).toBe(true);
      expect(keys.some((k) => k.startsWith('state/g2/'))).toBe(false);
      store.data.set('state/g3/logs', 'kaputt');
      sameState((await loaded(store)).state, A);
    });

    it('the caller sets `recovered` although the current generation is good (after a one-time read error): the good one stays', async () => {
      const store = new MemoryStore();
      value(await saveNow(store, stateOf(118)));
      const B = stateOf(119);
      value(await saveNow(store, B));
      value(await saveState(store, stateOf(120), { expectedGeneration: 2, recovered: true }));
      expect([...store.data.keys()].some((k) => k.startsWith('state/g2/'))).toBe(true);
      store.data.set('state/g3/logs', 'kaputt');
      const l = await loaded(store);
      expect(l.recoveredFrom?.generation).toBe(3);
      sameState(l.state, B);
    });

    it('current damaged and no good fallback: saving keeps the damaged generation as it is (nothing readable is deleted)', async () => {
      const store = new MemoryStore();
      value(await saveNow(store, stateOf(121)));
      store.data.set('state/g1/logs', 'kaputt');
      value(await saveState(store, stateOf(122), { expectedGeneration: 1 }));
      expect([...store.data.keys()].some((k) => k.startsWith('state/g1/'))).toBe(true);
    });
  });
});

describe('audit log', () => {
  it('appends, refuses a bad entry and a full log, never drops entries', () => {
    const e: AuditLogEntry = {
      at: TODAY,
      kind: 'import',
      text: 'Import',
      data: { n: 3, ok: true },
    };
    const one = value(appendAuditLog([], e));
    expect(one).toEqual([e]);
    expect(appendAuditLog([], { ...e, at: 'x' }).ok).toBe(false);
    expect(appendAuditLog([], { ...e, text: 'x'.repeat(501) })).toEqual({
      ok: false,
      reason: 'too-large',
    });
    expect(appendAuditLog([], { ...e, data: { 'bad key': 1 } }).ok).toBe(false);
    expect(appendAuditLog([], { ...e, data: { n: NaN } }).ok).toBe(false);
    const full = Array.from({ length: MAX_AUDIT_LOG }, () => e);
    expect(appendAuditLog(full, e)).toEqual({ ok: false, reason: 'too-large' });
    expect(value(appendAuditLog(full.slice(1), e))).toHaveLength(MAX_AUDIT_LOG);
  });
});

describe('audit log: size and rotation (B3)', () => {
  const e: AuditLogEntry = { at: TODAY, kind: 'import', text: 'Import', data: { n: 3 } };
  const big = (i: number): AuditLogEntry => ({
    at: TODAY,
    kind: 'big',
    text: 'x'.repeat(MAX_AUDIT_LOG_TEXT),
    data: {
      i,
      json: 'y'.repeat(MAX_AUDIT_LOG_JSON),
      ...Object.fromEntries(
        Array.from({ length: 18 }, (_, n) => [`k${n}`, 'z'.repeat(MAX_AUDIT_LOG_DATA_TEXT)]),
      ),
    },
  });

  it('the limits per entry are tight: one entry stays well below a part', () => {
    expect(value(appendAuditLog([], big(0)))).toHaveLength(1);
    expect(
      appendAuditLog([], { ...e, data: { json: 'y'.repeat(MAX_AUDIT_LOG_JSON + 1) } }),
    ).toEqual({
      ok: false,
      reason: 'too-large',
    });
    expect(
      appendAuditLog([], { ...e, data: { k: 'z'.repeat(MAX_AUDIT_LOG_DATA_TEXT + 1) } }),
    ).toEqual({
      ok: false,
      reason: 'too-large',
    });
    expect(MAX_AUDIT_LOG_CHARS).toBeLessThan(MAX_STATE_PART_CHARS / 2);
  });

  it('a log full by characters is refused (not dropped), the state still saves, rotation frees room', async () => {
    const one = big(0);
    const per = auditLogChars([one]);
    const n = Math.floor(MAX_AUDIT_LOG_CHARS / per);
    const logs = Array.from({ length: n }, (_, i) => big(i));
    expect(logs.length).toBeLessThan(MAX_AUDIT_LOG);
    expect(auditLogChars(logs)).toBeLessThanOrEqual(MAX_AUDIT_LOG_CHARS);
    expect(appendAuditLog(logs, big(n))).toEqual({ ok: false, reason: 'too-large' });
    // the full log does not block the save of the state
    const s = { ...stateOf(130), logs };
    const store = new MemoryStore();
    value(await saveNow(store, s));
    sameState((await loaded(store)).state, s);
    // rotation: the oldest go to the archive, nothing is lost, appending works again
    const r = value(rotateAuditLog(logs, 100));
    expect(r.logs).toHaveLength(100);
    expect(r.archived).toHaveLength(n - 100);
    expect([...r.archived, ...r.logs]).toEqual(logs);
    expect(value(appendAuditLog(r.logs, big(n)))).toHaveLength(101);
  });

  it('an over-full part is refused when serialized, with a code', () => {
    const per = auditLogChars([big(0)]);
    const n = Math.floor(MAX_AUDIT_LOG_CHARS / per) + 2;
    const s = { ...stateOf(131), logs: Array.from({ length: n }, (_, i) => big(i)) };
    expect(serializeParts(s)).toEqual({ ok: false, reason: 'too-large' });
  });

  it('rotateAuditLog: keep counts from the end, never deletes, bad numbers are refused', () => {
    const logs = Array.from({ length: 10 }, (_, i) => ({ ...e, text: `E${i}` }));
    expect(value(rotateAuditLog(logs, 10))).toEqual({ logs, archived: [] });
    expect(value(rotateAuditLog(logs, 50))).toEqual({ logs, archived: [] });
    const r = value(rotateAuditLog(logs, 3));
    expect(r.logs.map((x) => x.text)).toEqual(['E7', 'E8', 'E9']);
    expect(r.archived.map((x) => x.text)).toEqual(['E0', 'E1', 'E2', 'E3', 'E4', 'E5', 'E6']);
    expect(value(rotateAuditLog(logs, 0)).archived).toHaveLength(10);
    for (const bad of [-1, 1.5, NaN, Infinity]) expect(rotateAuditLog(logs, bad).ok).toBe(false);
    expect(logs).toHaveLength(10); // the input is untouched
  });
});

describe('records of the other modules as log entries (B4)', () => {
  const book0 = () => {
    let b = emptyLegalFormBook();
    b = value(
      addCustomForm(
        b,
        {
          key: 'muster-form',
          label: 'Muster Form',
          checkType: 'C',
          registerLookup: false,
          reason: 'Test',
        },
        TODAY,
      ),
    );
    return b;
  };
  const roundTrip = (entry: AuditLogEntry, record: unknown) => {
    expect(entry.data?.json).toBeTypeOf('string');
    expect(entry.text.length).toBeLessThanOrEqual(MAX_AUDIT_LOG_TEXT);
    expect(auditRecordOf(entry)).toEqual({ ok: true, value: JSON.parse(JSON.stringify(record)) });
    // survives a save and a load of the state
    return entry;
  };

  it('FormChange, QuestionLog, removal and withdrawal are stored losslessly and survive save and load', async () => {
    const book = book0();
    const ch = value(
      changeCustomForm(
        book,
        'muster-form',
        { label: 'Neu "Ü" \\ x' },
        TODAY,
        'Grund mit "Anführungszeichen" und Ü',
      ),
    );
    const q = value(
      resolveLegalFormQuestion(
        ch.book,
        { text: 'musterform gesellschaft' },
        { action: 'zuordnen', formKey: 'muster-form' },
        TODAY,
        'Schreibweise der Quelle',
      ),
    );
    const rm = value(removeCustomForm(q.book, 'muster-form', []));
    const withState = Array.from({ length: 50 }, (_, i) => stateOf(140 + i)).find(
      (x) => x.decisions.decisions.length > 0,
    )!;
    const d = withState.decisions.decisions[0]!;
    const wd = value(withdrawDecision(withState.decisions.decisions, d, TODAY, 'Zurückgenommen'));

    let logs: AuditLogEntry[] = [];
    for (const [entry, record] of [
      [value(logFormChange(ch.change)), ch.change],
      [value(logQuestion(q.log)), q.log],
      [
        value(logFormRemoval(rm, TODAY)),
        {
          removed: rm.removed,
          removedAliases: rm.removedAliases,
          freedSpellings: rm.freedSpellings,
        },
      ],
      [value(logWithdraw(wd.log)), wd.log],
    ] as const) {
      logs = value(appendAuditLog(logs, roundTrip(entry, record)));
    }
    expect(logs.map((l) => l.kind)).toEqual([
      'form-change',
      'form-question',
      'form-removed',
      'decision-withdrawn',
    ]);
    const store = new MemoryStore();
    const s = { ...stateOf(150), logs };
    value(await saveNow(store, s));
    const back = (await loaded(store)).state.logs;
    expect(back).toEqual(logs);
    expect(auditRecordOf(back[0]!)).toEqual({
      ok: true,
      value: JSON.parse(JSON.stringify(ch.change)),
    });
    expect(auditRecordOf(back[3]!)).toEqual({
      ok: true,
      value: JSON.parse(JSON.stringify(wd.log)),
    });
  });

  it('the serialization is canonical: key order of the record does not matter', () => {
    const c = value(
      changeCustomForm(book0(), 'muster-form', { registerLookup: true }, TODAY, 'Grund'),
    ).change;
    const reordered = {
      reason: c.reason,
      after: c.after,
      before: c.before,
      changedOn: c.changedOn,
      formKey: c.formKey,
    };
    expect(value(logFormChange(c))).toEqual(value(logFormChange(reordered as typeof c)));
  });

  it('a DEL character in a reason is escaped, not refused: the record stays lossless', () => {
    const c = value(
      changeCustomForm(book0(), 'muster-form', { registerLookup: true }, TODAY, 'Grund'),
    ).change;
    const odd = { ...c, reason: 'a\u007fb\u0001c' };
    const entry = value(logFormChange(odd));
    expect(auditRecordOf(entry)).toEqual({ ok: true, value: odd });
  });

  it('upper bounds: a record over MAX_AUDIT_LOG_JSON is refused (never cut), bad input is a code, never a throw', () => {
    const c = value(
      changeCustomForm(book0(), 'muster-form', { registerLookup: true }, TODAY, 'Grund'),
    ).change;
    expect(logFormChange({ ...c, reason: 'r'.repeat(MAX_AUDIT_LOG_JSON) })).toEqual({
      ok: false,
      reason: 'too-large',
    });
    expect(logFormChange({ ...c, changedOn: 'x' }).ok).toBe(false);
    for (const bad of [null, undefined, 5, 'x', []]) {
      expect(() => logFormChange(bad as never)).not.toThrow();
      expect(logFormChange(bad as never).ok).toBe(false);
      expect(logQuestion(bad as never).ok).toBe(false);
      expect(logWithdraw(bad as never).ok).toBe(false);
      expect(logFormRemoval(bad as never, TODAY).ok).toBe(false);
    }
    expect(auditRecordOf(e0())).toEqual({ ok: false, reason: 'bad-response' });
    function e0(): AuditLogEntry {
      return { at: TODAY, kind: 'import', text: 'x' };
    }
  });
});

describe('backup file', () => {
  it('round trip: strict, unencrypted by notice, generation 0, name suggestion', async () => {
    const s = stateOf(40, 12);
    const text = value(await exportBackup(s));
    const doc = JSON.parse(text);
    expect(Object.keys(doc)).toEqual([
      'format',
      'version',
      'createdOn',
      'notice',
      'parts',
      'checksum',
    ]);
    expect(doc.format).toBe(BACKUP_FORMAT);
    expect(doc.notice).toMatch(/UNVERSCHLUESSELTE/);
    const back = value(await importBackup(text));
    sameState(back, s);
    expect(back.generation).toBe(0);
    expect(back.savedOn).toBe(s.savedOn);
    expect(value(backupFileName('2026-11-29'))).toBe('gwg-backup-2026-11-29.gwg.json');
    expect(backupFileName('29.11.2026')).toEqual({ ok: false, reason: 'bad-date' });
  });
  it('an invalid state is not exported', async () => {
    const s = stateOf(41, 2);
    s.mandates[0]!.riskGroupId = 'Q-1';
    expect(await exportBackup(s)).toEqual({ ok: false, reason: 'unknown-risk-group' });
    expect(await exportBackup(null as never)).toEqual({ ok: false, reason: 'bad-date' });
  });
  it('rejects what is not exactly a backup', async () => {
    const text = value(await exportBackup(stateOf(42, 3)));
    const doc = JSON.parse(text);
    const re = (f: (d: any) => void) => {
      const d = structuredClone(doc);
      f(d);
      return importBackup(JSON.stringify(d));
    };
    const bad = (reason: string) => ({ ok: false, reason });
    expect(await importBackup('')).toEqual(bad('bad-response'));
    expect(await importBackup('{')).toEqual(bad('bad-response'));
    expect(await importBackup('[]')).toEqual(bad('bad-response'));
    expect(await importBackup(5 as never)).toEqual(bad('bad-response'));
    expect(await re((d) => void (d.version = 2))).toEqual(bad('bad-response'));
    expect(await re((d) => void (d.format = 'other'))).toEqual(bad('bad-response'));
    expect(await re((d) => void (d.extra = 1))).toEqual(bad('bad-response'));
    expect(await re((d) => void delete d.notice)).toEqual(bad('bad-response'));
    expect(await re((d) => void (d.parts.extra = ''))).toEqual(bad('bad-response'));
    expect(await re((d) => void delete d.parts.logs)).toEqual(bad('bad-response'));
    expect(await re((d) => void (d.parts.logs = {}))).toEqual(bad('bad-response'));
    expect(await re((d) => void (d.createdOn = '2026-02-30'))).toEqual(bad('bad-date'));
    expect(await re((d) => void (d.checksum = 'xyz'))).toEqual(bad('bad-checksum'));
    expect(await re((d) => void (d.checksum = '0'.repeat(64)))).toEqual(bad('bad-checksum'));
    expect(await re((d) => void (d.parts.mandates += ' '))).toEqual(bad('bad-checksum'));
    expect(await re((d) => void (d.createdOn = '2020-01-01'))).toEqual(bad('bad-checksum'));
    expect(await importBackup(text.slice(0, text.length - 5))).toEqual(bad('bad-response'));
  });
  it('a consistent checksum over an invalid part is refused by the strict parsers', async () => {
    const doc = JSON.parse(value(await exportBackup(stateOf(43, 3))));
    doc.parts.mandates = doc.parts.mandates.replace('"active":', '"aktiv":');
    const lines = [BACKUP_FORMAT, '1', doc.createdOn];
    for (const n of PART_NAMES)
      lines.push(`${n}:${doc.parts[n].length}:${await sha256Hex(doc.parts[n])}`);
    doc.checksum = await sha256Hex(lines.join('\n'));
    expect(await importBackup(JSON.stringify(doc))).toEqual({ ok: false, reason: 'bad-response' });
  });
  it('__proto__ and constructor keys never pollute and never load', async () => {
    const text = value(await exportBackup(stateOf(44, 2)));
    const evil = [
      text.replace('{', '{"__proto__":{"polluted":1},'),
      text.replace('"parts": {', '"parts": {"__proto__":{"polluted":1},'),
      text.replace('"format"', '"constructor":{"prototype":{"polluted":1}},"format"'),
    ];
    for (const e of evil) {
      expect(e).not.toBe(text);
      expect(await importBackup(e)).toEqual({ ok: false, reason: 'bad-response' });
    }
    // inside a part: the strict parsers
    const doc = JSON.parse(text);
    doc.parts.logs = '{"version":1,"entries":[],"__proto__":{"polluted":1}}';
    expect((await importBackup(JSON.stringify(doc))).ok).toBe(false);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect((Object.prototype as Record<string, unknown>).polluted).toBeUndefined();
  });
  it('an oversized text is refused before it is parsed', async () => {
    const big = ' '.repeat(MAX_BACKUP_CHARS + 1);
    expect(await importBackup(big)).toEqual({ ok: false, reason: 'too-large' });
  });
  it('an oversized part inside is refused too', async () => {
    const doc = JSON.parse(value(await exportBackup(stateOf(45, 1))));
    doc.parts.logs = ' '.repeat(100_000_001);
    expect(await importBackup(JSON.stringify(doc))).toEqual({ ok: false, reason: 'too-large' });
  });
});

describe('diffStates', () => {
  it('counts what applying the import would change; nothing is applied', () => {
    const cur = stateOf(50, 6);
    expect(diffStates(cur, cur).identical).toBe(true);
    expect(diffStates(cur, { ...cur, savedOn: '2020-01-01', generation: 9 }).identical).toBe(true);

    const imp: AppState = structuredClone(cur);
    imp.mandates[0]!.name = 'Geändert';
    imp.mandates.splice(1, 1);
    imp.mandates.push(randomMandate(rng(9), 99));
    imp.mandates.push(randomMandate(rng(10), 100));
    imp.riskGroups[0]!.name = 'Anders';
    imp.logs.push({ at: TODAY, kind: 'x', text: 'neu' });
    imp.decisions.rules = [
      { kind: 'nachbar', relevance: 'nicht-relevant', decidedOn: TODAY, confirmed: false },
    ];
    const d = diffStates(cur, imp);
    expect(d.identical).toBe(false);
    expect(d.mandates).toEqual({ added: 2, removed: 1, changed: 1, same: 4 });
    expect(d.riskGroups.changed).toBe(1);
    expect(d.logs.added).toBe(1);
    expect(d.rules.added).toBe(1);
    expect(d.rules.removed).toBe(cur.decisions.rules.length);
    sameState(cur, stateOf(50, 6)); // the current state was not touched
  });
  it('is independent of key order inside entries and of list order', () => {
    const cur = stateOf(51, 4);
    const imp = structuredClone(cur);
    imp.mandates.reverse();
    imp.mandates = imp.mandates.map((m) =>
      Object.fromEntries(Object.entries(m).reverse()),
    ) as never;
    expect(diffStates(cur, imp).identical).toBe(true);
  });
  it('a backup of the same state differs in nothing; an older one shows the difference', async () => {
    const cur = stateOf(52, 5);
    const back = value(await importBackup(value(await exportBackup(cur))));
    expect(diffStates(cur, back).identical).toBe(true);
    const newer = { ...cur, mandates: [...cur.mandates, randomMandate(rng(3), 77)] };
    expect(diffStates(newer, back).mandates.removed).toBe(1);
  });
});

describe('emptyAppState', () => {
  it('is a valid state that saves and loads', async () => {
    const s = emptyAppState(TODAY);
    expect(s.riskGroups).toHaveLength(10);
    const store = new MemoryStore();
    value(await saveNow(store, s));
    sameState((await loaded(store)).state, s);
  });
});

describe('fuzz: 2000 states', () => {
  it('save/load and backup keep every state, damage is never silent', async () => {
    const rnd = rng(2026);
    let recovered = 0;
    let refused = 0;
    for (let i = 0; i < 2000; i++) {
      const s = randomState(rnd);
      const store = new MemoryStore();
      if (rnd() < 0.7) value(await saveNow(store, randomState(rnd)));
      value(await saveNow(store, s));
      const l = await loaded(store);
      sameState(l.state, s);
      expect(l.state.mandates).toEqual(s.mandates);

      const back = value(await importBackup(value(await exportBackup(s))));
      sameState(back, s);
      expect(diffStates(s, back).identical).toBe(true);

      if (i % 2 === 0) {
        // damage one character of one stored text
        const keys = [...store.data.keys()].filter((k) => k !== 'state/current' || rnd() < 0.3);
        const key = keys[Math.floor(rnd() * keys.length)]!;
        const old = store.data.get(key)!;
        const at = Math.floor(rnd() * old.length);
        const ch = old[at] === 'q' ? 'r' : 'q';
        store.data.set(key, old.slice(0, at) + ch + old.slice(at + 1));
        const r = await loadState(store);
        if (!r.ok) refused++;
        else if (r.value!.recoveredFrom) recovered++;
        else sameState(r.value!.state, s); // an untouched current generation: exactly the saved state
      }
      if (i % 5 === 0) {
        const text = value(await exportBackup(s));
        const at = Math.floor(rnd() * text.length);
        const damaged = text.slice(0, at) + (text[at] === 'q' ? 'r' : 'q') + text.slice(at + 1);
        const r = await importBackup(damaged);
        // a change that no checksum covers (the notice, whitespace) may load, and then the state is the same
        if (r.ok) sameState(r.value, s);
      }
    }
    expect(recovered + refused).toBeGreaterThan(300);
  }, 120_000);
});

describe('part "issues" (round 22)', () => {
  const issue = (over: Record<string, unknown> = {}) => ({
    id: '42',
    kind: 'verschwunden',
    since: '2026-11-01',
    lastSeen: '2026-11-20',
    text: 'Nicht mehr gesehen',
    ...over,
  });
  const withIssues = (n: number): AppState => {
    const s = stateOf(60, 2);
    s.issues = Array.from({ length: n }, (_, i) => ({
      id: String(100 + i),
      kind: 'ungueltig' as const,
      since: '2026-11-01',
      lastSeen: '2026-11-02',
      text: `t${i}`,
    }));
    return s;
  };

  it('is a part of its own (the sixth) and survives save/load and backup', async () => {
    expect(PART_NAMES).toContain('issues');
    const s = withIssues(3);
    const store = new MemoryStore();
    value(await saveNow(store, s));
    expect([...store.data.keys()].filter((k) => k.startsWith('state/g1/'))).toHaveLength(
      PART_NAMES.length,
    );
    expect((await loaded(store)).state.issues).toEqual(s.issues);
    const back = value(await importBackup(value(await exportBackup(s))));
    expect(back.issues).toEqual(s.issues);
    expect(diffStates(s, back).identical).toBe(true);
    expect(diffStates(s, { ...s, issues: [] }).issues.removed).toBe(3);
  });

  it('the strict reader refuses unusable issues (never a partial load)', () => {
    const base = texts(withIssues(1));
    const bad = (issues: unknown, reason: string) =>
      expect(parseParts({ ...base, issues: JSON.stringify({ version: 1, issues }) })).toEqual({
        ok: false,
        reason,
      });
    bad([issue({ kind: 'sonstiges' })], 'bad-response');
    bad([issue({ extra: 1 })], 'bad-response');
    bad([issue({ id: '' })], 'bad-id');
    bad([issue({ since: '2026-13-01' })], 'bad-date');
    bad([issue({ lastSeen: '2026-10-31' })], 'bad-date'); // before `since`
    bad([issue({ text: ' ' })], 'bad-response');
    bad([issue({ text: 'x'.repeat(301) })], 'too-large');
    bad([issue(), issue({ text: 'anders' })], 'duplicate-id');
    bad('nicht eine Liste', 'bad-response');
    expect(parseParts({ ...base, issues: '{"version":2,"issues":[]}' })).toEqual({
      ok: false,
      reason: 'bad-response',
    });
    expect(
      parseParts({ ...base, issues: JSON.stringify({ version: 1, issues: [issue()] }) }).ok,
    ).toBe(true);
    // the same number with two kinds is fine
    expect(
      parseParts({
        ...base,
        issues: JSON.stringify({ version: 1, issues: [issue(), issue({ kind: 'doppelt' })] }),
      }).ok,
    ).toBe(true);
  });

  it("too many issues are 'too-large' on writing, an unusable state is never written", async () => {
    const s = withIssues(2);
    s.issues = [...s.issues, { ...s.issues[0]!, kind: 'verschwunden' }, { ...s.issues[0]! }];
    expect(serializeParts(s)).toEqual({ ok: false, reason: 'duplicate-id' });
    const store = new MemoryStore();
    expect(await saveNow(store, s)).toEqual({ ok: false, reason: 'duplicate-id' });
    expect(store.data.size).toBe(0);
    const legacyShape = { ...stateOf(61, 1) } as Partial<AppState>;
    delete legacyShape.issues; // a caller that forgot the list
    expect(serializeParts(legacyShape as AppState)).toEqual({ ok: false, reason: 'bad-response' });
  });

  it('a stored generation and a backup of the first layout (five parts) still load, issues = []', async () => {
    const s = withIssues(2);
    // generation of the first layout: five parts and a pointer that names five
    const store = new MemoryStore();
    value(await saveNow(store, s));
    const p = JSON.parse(store.data.get('state/current')!);
    store.data.delete('state/g1/issues');
    store.data.delete('state/g1/clarification');
    store.data.delete('state/g1/sanctions');
    p.current.parts = p.current.parts.slice(0, 5);
    store.data.set('state/current', JSON.stringify(p));
    const l = await loaded(store);
    expect(l.recoveredFrom).toBeNull();
    expect(l.state.issues).toEqual([]);
    expect(l.state.mandates).toEqual(s.mandates);
    // saving it again writes the sixth part
    value(await saveState(store, l.state, { expectedGeneration: l.state.generation }));
    expect(store.data.has('state/g2/issues')).toBe(true);
    expect((await loaded(store)).state.issues).toEqual([]);

    // backup of the first layout: no 'issues' part, the checksum covers five parts
    const doc = JSON.parse(value(await exportBackup(s)));
    delete doc.parts.issues;
    delete doc.parts.clarification;
    delete doc.parts.sanctions;
    const lines = [BACKUP_FORMAT, '1', doc.createdOn];
    for (const n of PART_NAMES)
      if (n in doc.parts)
        lines.push(`${n}:${doc.parts[n].length}:${await sha256Hex(doc.parts[n])}`);
    doc.checksum = await sha256Hex(lines.join('\n'));
    expect(value(await importBackup(JSON.stringify(doc))).issues).toEqual([]);
    // but a new backup that lost its issues part is damaged (the checksum still covers it)
    const damaged = JSON.parse(value(await exportBackup(s)));
    delete damaged.parts.issues;
    expect(await importBackup(JSON.stringify(damaged))).toEqual({
      ok: false,
      reason: 'bad-checksum',
    });
    // five parts are the only shorter layout: four are refused
    const four = JSON.parse(value(await exportBackup(s)));
    delete four.parts.issues;
    delete four.parts.logs;
    expect((await importBackup(JSON.stringify(four))).ok).toBe(false);
  });
});
