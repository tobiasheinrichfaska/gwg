import {
  BACKUP_FORMAT,
  MAX_AUDIT_LOG,
  MAX_BACKUP_CHARS,
  MemoryStore,
  PART_NAMES,
  StoreError,
  appendAuditLog,
  backupFileName,
  diffStates,
  emptyAppState,
  emptyLegalFormBook,
  exportBackup,
  importBackup,
  isStoreKey,
  isStorePrefix,
  loadState,
  saveState,
  serializeParts,
  sha256Hex,
  type AppState,
  type AuditLogEntry,
} from '../src/logic/index.ts';
import { FailingStore, TODAY, randomMandate, randomState, rng, value } from './storeHelpers.ts';

/** The state as the five stored texts: equal texts = equal states, whatever the key order of the objects. */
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
    const r1 = value(await saveState(store, a));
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
    value(await saveState(store, stateOf(4)));
    for (const k of store.data.keys()) expect(isStoreKey(k)).toBe(true);
  });
  it('refuses a state that could not be read back, and writes nothing', async () => {
    const bad = async (edit: (s: AppState) => void, reason: string) => {
      const store = new MemoryStore();
      const s = stateOf(5, 3);
      edit(s);
      expect(await saveState(store, s)).toEqual({ ok: false, reason });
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
    expect(await saveState(new MemoryStore(), s)).toEqual({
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
        value(await saveState(store, A));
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
    for (let k = 0; k <= PART_NAMES.length; k++) {
      const store = new FailingStore();
      store.failPutAt = k;
      expect((await saveState(store, A)).ok).toBe(false);
      expect(value(await loadState(store))).toBeNull();
      store.failPutAt = -1;
      value(await saveState(store, A, { expectedGeneration: 0 }));
      sameState((await loaded(store)).state, A);
    }
  });
  it('a failing clean-up does not fail the save: leftovers are counted and removed by the next one', async () => {
    const store = new FailingStore();
    value(await saveState(store, stateOf(13)));
    value(await saveState(store, stateOf(14)));
    store.failDeleteAt = 0;
    const r = value(await saveState(store, stateOf(15)));
    expect(r.generation).toBe(3);
    expect(r.leftovers).toBe(1);
    expect([...store.data.keys()].some((k) => k.startsWith('state/g1/'))).toBe(true);
    const again = value(await saveState(store, stateOf(16)));
    expect(again.leftovers).toBe(0);
    expect([...store.data.keys()].some((k) => k.startsWith('state/g1/'))).toBe(false);
  });
  it('a failing read is a code, never a throw', async () => {
    const store = new MemoryStore();
    value(await saveState(store, stateOf(17)));
    store.get = () => Promise.reject(new StoreError('storage-failed', 'closed'));
    expect(await loadState(store)).toEqual({ ok: false, reason: 'storage-failed' });
    expect(await saveState(store, stateOf(18))).toEqual({ ok: false, reason: 'storage-failed' });
    store.get = () => Promise.reject(new Error('anything'));
    expect(await loadState(store)).toEqual({ ok: false, reason: 'storage-failed' });
  });
  it('a full storage is its own code', async () => {
    class Full extends MemoryStore {
      override put(): Promise<void> {
        return Promise.reject(new StoreError('storage-full', 'quota'));
      }
    }
    expect(await saveState(new Full(), stateOf(19))).toEqual({ ok: false, reason: 'storage-full' });
  });

  describe('damage', () => {
    const twoGenerations = async () => {
      const store = new MemoryStore();
      const A = stateOf(20);
      const B = stateOf(21);
      value(await saveState(store, A));
      value(await saveState(store, B));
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
      value(await saveState(store, stateOf(22)));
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
        expect(await saveState(store, stateOf(23))).toEqual({ ok: false, reason: 'bad-response' });
      }
      const C = stateOf(24);
      const r = value(await saveState(store, C, { replaceBroken: true }));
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
      expect(await saveState(store, stateOf(25))).toEqual({ ok: false, reason: 'bad-response' });
      const fresh = new MemoryStore();
      value(await saveState(fresh, stateOf(26)));
      fresh.data.delete('state/current');
      expect(value(await loadState(fresh))).toBeNull();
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
      value(await saveState(store, stateOf(30)));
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
    value(await saveState(store, s));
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
      if (rnd() < 0.7) value(await saveState(store, randomState(rnd)));
      value(await saveState(store, s));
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
