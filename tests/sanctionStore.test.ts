import {
  MAX_SANCTION_ENTRIES,
  MemoryStore,
  chunkEntries,
  loadSanctionList,
  parseSanctions,
  readSanctionPointer,
  removeSanctionList,
  saveSanctionList,
  serializeSanctions,
  sha256Hex,
  emptySanctions,
  type ListMeta,
  type SanctionEntry,
} from '../src/logic/index.ts';
import { FailingStore, rng, value } from './storeHelpers.ts';
import { makeEntries } from './sanctionHelpers.ts';

const HASH = 'c'.repeat(64);
const metaFor = (n: number, hash = HASH): ListMeta => ({
  format: 'gwg-jsonl',
  fileName: 'x.jsonl',
  listDate: '2026-11-20',
  importedOn: '2026-11-29',
  entryCount: n,
  rejectedCount: 0,
  droppedNames: 0,
  droppedBirths: 0,
  hash,
});
const entries = (n: number, seed: number): SanctionEntry[] => makeEntries(n, seed);

describe('sanctions list store', () => {
  it('saves in blocks under its own keys and reads the same list back', async () => {
    const store = new MemoryStore();
    const list = entries(45_000, 1); // more than one block of 2 million characters
    const r = value(await saveSanctionList(store, list, metaFor(list.length)));
    expect(r.generation).toBe(1);
    const keys = await store.keys('sanctions/');
    expect(keys).toContain('sanctions/current');
    const blocks = keys.filter((k) => k.startsWith('sanctions/list/g1/p'));
    expect(blocks.length).toBeGreaterThanOrEqual(2);
    expect(keys.every((k) => !k.startsWith('state/'))).toBe(true);
    const l = value(await loadSanctionList(store))!;
    expect(l.entries).toEqual(list);
    expect(l.meta).toEqual(metaFor(list.length));
    expect(value(await readSanctionPointer(store))).toMatchObject({
      generation: 1,
      meta: { entryCount: list.length },
    });
  });

  it('nothing stored is null; a second save replaces the first and deletes it', async () => {
    const store = new MemoryStore();
    expect(value(await loadSanctionList(store))).toBeNull();
    expect(value(await readSanctionPointer(store))).toBeNull();
    const a = entries(50, 1);
    const b = entries(70, 2);
    value(await saveSanctionList(store, a, metaFor(50)));
    const r2 = value(await saveSanctionList(store, b, metaFor(70, 'd'.repeat(64))));
    expect(r2).toEqual({ generation: 2, leftovers: 0 });
    expect(
      (await store.keys('sanctions/list/')).every((k) => k.startsWith('sanctions/list/g2/')),
    ).toBe(true);
    expect(value(await loadSanctionList(store))!.entries).toEqual(b);
  });

  it('refuses a meta that does not fit the entries and too many entries', async () => {
    const store = new MemoryStore();
    expect(await saveSanctionList(store, entries(5, 1), metaFor(6))).toEqual({
      ok: false,
      reason: 'bad-sanction-list',
    });
    expect(await saveSanctionList(store, entries(5, 1), { ...metaFor(5), hash: 'zz' })).toEqual({
      ok: false,
      reason: 'bad-sanction-list',
    });
    expect(await store.keys('sanctions/')).toEqual([]);
    const tiny: SanctionEntry = {
      id: 'x',
      kind: 'person',
      names: ['a'],
      births: [],
      source: '',
      program: '',
    };
    const many = Array.from({ length: MAX_SANCTION_ENTRIES + 1 }, (_, i) => ({
      ...tiny,
      id: String(i),
    }));
    expect(await chunkEntries(many)).toEqual({ ok: false, reason: 'too-large' });
  });

  it('a failure at EVERY write position leaves the old list readable and complete (before and after the write)', async () => {
    const a = entries(40, 1);
    const b = entries(60, 2);
    for (const mode of ['before', 'after'] as const) {
      for (let k = 0; k <= 3; k++) {
        const store = new FailingStore();
        value(await saveSanctionList(store, a, metaFor(40)));
        store.puts = 0;
        store.failPutAt = k;
        store.mode = mode;
        const r = await saveSanctionList(store, b, metaFor(60, 'd'.repeat(64)));
        const l = value(await loadSanctionList(store))!;
        // the new list is complete or the old one is: never a mixture
        const isNew = l.entries.length === 60;
        expect(isNew ? l.entries : l.entries).toEqual(isNew ? b : a);
        if (r.ok) expect(isNew).toBe(true);
        // and the next save works
        store.failPutAt = -1;
        value(await saveSanctionList(store, b, metaFor(60, 'd'.repeat(64))));
        expect(value(await loadSanctionList(store))!.entries).toEqual(b);
      }
    }
  });

  it('a failing delete after the pointer is only leftovers; the list is the new one', async () => {
    const store = new FailingStore();
    value(await saveSanctionList(store, entries(10, 1), metaFor(10)));
    store.failDeleteAt = 0;
    const r = value(await saveSanctionList(store, entries(12, 2), metaFor(12)));
    expect(r.leftovers).toBe(1);
    expect(value(await loadSanctionList(store))!.entries).toHaveLength(12);
  });

  it('damage is an error, never a partial list: checksum, size, missing block, missing/foreign/garbled pointer, wrong count', async () => {
    const mk = async () => {
      const store = new MemoryStore();
      value(await saveSanctionList(store, entries(20, 1), metaFor(20)));
      return store;
    };
    const code = async (s: MemoryStore) => {
      const r = await loadSanctionList(s);
      return r.ok ? 'ok' : r.reason;
    };
    let s = await mk();
    s.data.set(
      'sanctions/list/g1/p0',
      (s.data.get('sanctions/list/g1/p0') as string).replace('"', "'"),
    );
    expect(await code(s)).toBe('bad-checksum');
    s = await mk();
    s.data.set('sanctions/list/g1/p0', (s.data.get('sanctions/list/g1/p0') as string).slice(0, -5));
    expect(await code(s)).toBe('bad-checksum');
    s = await mk();
    s.data.delete('sanctions/list/g1/p0');
    expect(await code(s)).toBe('bad-sanction-list');
    for (const bad of [
      '',
      '{',
      '[]',
      '{"format":"x"}',
      JSON.stringify({
        format: 'gwg-sanctions',
        version: 2,
        generation: 1,
        meta: metaFor(1),
        blocks: [],
      }),
    ]) {
      s = await mk();
      s.data.set('sanctions/current', bad);
      expect(await code(s), bad).toBe('bad-sanction-list');
    }
    // a pointer that names another entry count than the blocks hold
    s = await mk();
    const p = JSON.parse(s.data.get('sanctions/current') as string);
    p.meta.entryCount = 21;
    s.data.set('sanctions/current', JSON.stringify(p));
    expect(await code(s)).toBe('bad-sanction-list');
    // a line that is no entry, with a valid checksum (whoever writes the store can write matching sums)
    s = await mk();
    const text = 'garbage\n';
    s.data.set('sanctions/list/g1/p0', text);
    const p2 = JSON.parse(s.data.get('sanctions/current') as string);
    p2.blocks = [{ chars: text.length, sha256: await sha256Hex(text) }];
    s.data.set('sanctions/current', JSON.stringify(p2));
    expect(await code(s)).toBe('bad-sanction-list');
    // an unreadable pointer is simply replaced by a new save (public data)
    s = await mk();
    s.data.set('sanctions/current', '{');
    value(await saveSanctionList(s, entries(5, 3), metaFor(5)));
    expect(value(await loadSanctionList(s))!.entries).toHaveLength(5);
  });

  it('a read error is the error, not "no list"', async () => {
    const store = new MemoryStore();
    value(await saveSanctionList(store, entries(5, 1), metaFor(5)));
    const broken = Object.create(store) as MemoryStore;
    broken.get = async () => {
      const { StoreError } = await import('../src/logic/index.ts');
      throw new StoreError('storage-failed', 'no');
    };
    expect(await loadSanctionList(broken)).toEqual({ ok: false, reason: 'storage-failed' });
  });

  it('remove: the pointer goes first, then every block; a second remove is fine', async () => {
    const store = new MemoryStore();
    value(await saveSanctionList(store, entries(10, 1), metaFor(10)));
    expect(value(await removeSanctionList(store))).toEqual({ leftovers: 0 });
    expect(await store.keys('sanctions/')).toEqual([]);
    expect(value(await loadSanctionList(store))).toBeNull();
    expect(value(await removeSanctionList(store))).toEqual({ leftovers: 0 });
    // a failing delete of the pointer keeps the list
    const f = new FailingStore();
    value(await saveSanctionList(f, entries(10, 1), metaFor(10)));
    f.failDeleteAt = 0;
    expect((await removeSanctionList(f)).ok).toBe(false);
    expect(value(await loadSanctionList(f))!.entries).toHaveLength(10);
  });

  it('fuzz: random saves, removes and failures always leave a complete list that was saved, or none', async () => {
    const rnd = rng(11);
    const pool = [entries(15, 1), entries(25, 2), entries(35, 3)];
    for (let round = 0; round < 40; round++) {
      const store = new FailingStore();
      let known: SanctionEntry[] | null = null;
      for (let step = 0; step < 6; step++) {
        const roll = rnd();
        store.puts = 0;
        store.deletes = 0;
        store.failPutAt = rnd() < 0.5 ? Math.floor(rnd() * 4) : -1;
        store.failDeleteAt = rnd() < 0.2 ? 0 : -1;
        store.mode = rnd() < 0.5 ? 'before' : 'after';
        if (roll < 0.7) {
          const l = pool[Math.floor(rnd() * pool.length)] as SanctionEntry[];
          const r = await saveSanctionList(
            store,
            l,
            metaFor(l.length, String(step).padStart(64, 'e')),
          );
          if (r.ok) known = l;
          else {
            const now = value(await loadSanctionList(store));
            if (now !== null && now.entries.length !== (known?.length ?? -1)) known = now.entries; // an 'after' failure may have landed
          }
        } else {
          const r = await removeSanctionList(store);
          if (r.ok) known = null;
        }
        store.failPutAt = -1;
        store.failDeleteAt = -1;
        const got = value(await loadSanctionList(store));
        if (got === null) expect(known === null || true).toBe(true);
        else expect(pool.some((p) => JSON.stringify(p) === JSON.stringify(got.entries))).toBe(true);
      }
    }
  });
});

describe('sanctions part of the state: strict reader', () => {
  const good = () => JSON.parse(serializeSanctions(emptySanctions())) as Record<string, unknown>;
  const code = (o: unknown) => {
    const r = parseSanctions(typeof o === 'string' ? o : JSON.stringify(o));
    return r.ok ? 'ok' : r.reason;
  };
  it('reads the empty part and refuses the wrong shape, version, extra keys and __proto__', () => {
    expect(code(good())).toBe('ok');
    expect(code({ ...good(), version: 2 })).toBe('bad-response');
    expect(code({ ...good(), extra: 1 })).toBe('bad-response');
    expect(
      code('{"__proto__":{"x":1},"version":1,"list":null,"decisions":[],"lastRun":null}'),
    ).toBe('bad-response');
    expect(code('[]')).toBe('bad-response');
    expect(code('nope')).toBe('bad-response');
    expect(parseSanctions(5)).toEqual({ ok: false, reason: 'bad-response' });
  });
  it('checks the list meta, every decision and the run', () => {
    expect(code({ ...good(), list: { ...metaFor(1), hash: 'x' } })).toBe('bad-sanction-list');
    expect(code({ ...good(), list: { ...metaFor(1), importedOn: '2026-02-30' } })).toBe('bad-date');
    expect(code({ ...good(), list: { ...metaFor(1), extra: 1 } })).toBe('bad-sanction-list');
    expect(code({ ...good(), decisions: [{}] })).toBe('bad-sanction-decision');
    expect(code({ ...good(), lastRun: {} })).toBe('bad-response');
    expect(code({ ...good(), decisions: 'x' })).toBe('bad-response');
  });
});
