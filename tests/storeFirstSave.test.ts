import {
  AUDIT_ARCHIVE_FORMAT,
  MAX_AUDIT_LOG,
  MemoryStore,
  PART_NAMES,
  appendAuditLogs,
  applyMerge,
  auditArchiveFileName,
  emptyAppState,
  exportAuditArchive,
  importAuditArchive,
  importMandates,
  loadState,
  mergeImport,
  rotateAuditLog,
  saveState,
  serializeParts,
  type AppState,
  type AuditLogEntry,
} from '../src/logic/index.ts';
import { FailingStore, TODAY, randomState, rng, saveNow, value } from './storeHelpers.ts';

const stateOf = (seed: number, n = 4) => randomState(rng(seed), n);
const same = (a: AppState, b: AppState) =>
  expect(value(serializeParts(a))).toEqual(value(serializeParts(b)));
const WRITES = PART_NAMES.length + 2; // marker, parts, pointer

/** What a caller does: load, then save based on what it loaded ('none' for an empty store). */
async function attempt(store: MemoryStore, state: AppState) {
  const l = await loadState(store);
  if (!l.ok) return { loadFailed: l.reason } as const;
  const r = await saveState(store, state, {
    expectedGeneration: l.value === null ? 'none' : l.value.state.generation,
  });
  return { saved: r } as const;
}

describe('first save: failed attempts are never "pointer lost" (audit round 23, finding 1)', () => {
  it('a failure at ANY write position, twice in a row, then a save and a load', async () => {
    const A = stateOf(1);
    for (const mode of ['before', 'after'] as const) {
      for (let k = 0; k < WRITES; k++) {
        for (let j = 0; j < WRITES; j++) {
          const store = new FailingStore();
          store.mode = mode;
          for (const at of [k, j]) {
            store.puts = 0;
            store.failPutAt = at;
            const r = await attempt(store, A);
            expect(r).not.toHaveProperty('loadFailed');
            // loading in between is never an error: empty, or the state when the pointer landed
            const l = await loadState(store);
            expect(l.ok).toBe(true);
          }
          store.failPutAt = -1;
          const r = await attempt(store, A);
          expect(r).not.toHaveProperty('loadFailed');
          const l = value(await loadState(store));
          expect(l).not.toBeNull();
          same(l!.state, A);
          expect(l!.recoveredFrom).toBeNull();
          // a second ordinary save goes on from there
          value(await saveState(store, A, { expectedGeneration: l!.state.generation }));
        }
      }
    }
  });
  it('failed first saves restart at generation 1 and remove the unconfirmed parts', async () => {
    const A = stateOf(2);
    const store = new FailingStore();
    for (const k of [3, 5, 6]) {
      store.puts = 0;
      store.failPutAt = k;
      expect((await saveState(store, A, { expectedGeneration: 'none' })).ok).toBe(false);
    }
    store.failPutAt = -1;
    const info = value(await saveState(store, A, { expectedGeneration: 'none' }));
    expect(info.generation).toBe(1);
    expect([...store.data.keys()].filter((x) => x.startsWith('state/g')).length).toBe(
      PART_NAMES.length,
    );
    expect(store.data.get('state/started')).toBe('committed');
  });
  it('a failing clean-up of unconfirmed parts refuses the save and writes nothing', async () => {
    const A = stateOf(3);
    const store = new FailingStore();
    store.failPutAt = 3;
    await saveState(store, A, { expectedGeneration: 'none' });
    store.failPutAt = -1;
    store.failDeleteAt = 0;
    const before = [...store.data.entries()];
    expect(await saveState(store, A, { expectedGeneration: 'none' })).toEqual({
      ok: false,
      reason: 'storage-failed',
    });
    expect([...store.data.entries()]).toEqual(before);
    store.failDeleteAt = -1;
    value(await saveState(store, A, { expectedGeneration: 'none' }));
  });
  it('the failing marker update after the pointer keeps the save (leftovers 1) and the next save repairs it', async () => {
    const A = stateOf(4);
    const store = new FailingStore();
    store.failPutAt = PART_NAMES.length + 2; // the 'committed' marker
    const r = value(await saveState(store, A, { expectedGeneration: 'none' }));
    expect(r).toEqual({ generation: 1, leftovers: 1 });
    expect(store.data.get('state/started')).toBe('pending');
    store.failPutAt = -1;
    value(await saveNow(store, A));
    expect(store.data.get('state/started')).toBe('committed');
  });
  it('a pointer that was lost after a confirmed save stays an error; pending leftovers with several generations are empty', async () => {
    const A = stateOf(5);
    const store = new MemoryStore();
    value(await saveNow(store, A));
    value(await saveNow(store, A));
    store.data.delete('state/current');
    expect(await loadState(store)).toEqual({ ok: false, reason: 'bad-response' });
    expect(await attempt(store, A)).toEqual({ loadFailed: 'bad-response' });
    expect(await saveState(store, A, { expectedGeneration: 0 })).toEqual({
      ok: false,
      reason: 'bad-response',
    });
    // unconfirmed: marker 'pending' with leftovers of generations 1..3
    const s2 = new MemoryStore();
    for (const g of [1, 2, 3]) s2.data.set(`state/g${g}/mandates`, 'x');
    s2.data.set('state/started', 'pending');
    expect(value(await loadState(s2))).toBeNull();
    expect(value(await saveState(s2, A, { expectedGeneration: 'none' })).generation).toBe(1);
    expect([...s2.data.keys()].some((x) => x.startsWith('state/g2/'))).toBe(false);
    // an unknown marker text is not guessed
    const s3 = new MemoryStore();
    s3.data.set('state/started', 'garbage');
    expect(await loadState(s3)).toEqual({ ok: false, reason: 'bad-response' });
  });
  it('compatibility: a store without marker still loads, and is marked on the next save', async () => {
    const A = stateOf(6);
    const store = new MemoryStore();
    value(await saveNow(store, A));
    store.data.delete('state/started'); // as written by the version before round 23
    same(value(await loadState(store))!.state, A);
    value(await saveNow(store, stateOf(7)));
    expect(store.data.get('state/started')).toBe('committed');
    // an old store with leftovers above generation 1 and no pointer stays an error
    const old = new MemoryStore();
    for (const g of [1, 2]) old.data.set(`state/g${g}/mandates`, 'x');
    expect(await loadState(old)).toEqual({ ok: false, reason: 'bad-response' });
  });
  it('fuzz: 5000 sequences of failing first saves never produce bad-response (except a real pointer loss)', async () => {
    const rnd = rng(2323);
    let completed = 0;
    for (let i = 0; i < 5000; i++) {
      const A = stateOf(10 + (i % 7), 1 + (i % 3));
      const store = new FailingStore();
      const attempts = 1 + Math.floor(rnd() * 4);
      for (let n = 0; n < attempts; n++) {
        store.puts = 0;
        store.deletes = 0;
        store.failPutAt = rnd() < 0.15 ? -1 : Math.floor(rnd() * (WRITES + 1));
        store.failDeleteAt = rnd() < 0.7 ? -1 : Math.floor(rnd() * 3);
        store.mode = rnd() < 0.5 ? 'before' : 'after';
        const r = await attempt(store, A);
        expect(r).not.toHaveProperty('loadFailed');
        if ('saved' in r && !r.saved.ok) expect(r.saved.reason).not.toBe('bad-response');
        // a real pointer loss is told apart by the marker: lose it now and then, but only after a CONFIRMED save
        if (rnd() < 0.05 && store.data.get('state/started') === 'committed') {
          store.data.delete('state/current');
          expect(await loadState(store)).toEqual({ ok: false, reason: 'bad-response' });
          store.data.set('state/current', 'x'); // put back something; the invariant is checked, end this run
          break;
        }
      }
      if (store.data.get('state/current') === 'x') continue;
      store.failPutAt = -1;
      store.failDeleteAt = -1;
      const r = await attempt(store, A);
      expect(r).not.toHaveProperty('loadFailed');
      expect('saved' in r && r.saved.ok).toBe(true);
      same(value(await loadState(store))!.state, A);
      completed++;
    }
    expect(completed).toBeGreaterThan(4000);
  });
});

describe('expectedGeneration is required (audit round 23, finding 2)', () => {
  it('a missing, invalid or wrong declaration is refused as stale-state and writes nothing', async () => {
    const A = stateOf(20);
    const store = new MemoryStore();
    const call = (o: unknown) => saveState(store, A, o as never);
    for (const o of [
      undefined,
      {},
      { replaceBroken: true },
      { expectedGeneration: undefined },
      { expectedGeneration: -1 },
      { expectedGeneration: 1.5 },
      { expectedGeneration: NaN },
      { expectedGeneration: '0' },
      { expectedGeneration: null },
    ])
      expect(await call(o)).toEqual({ ok: false, reason: 'stale-state' });
    expect(store.data.size).toBe(0);
    value(await call({ expectedGeneration: 'none' }));
    const snapshot = [...store.data.entries()];
    // last writer no longer wins: Tab B without an answer, with 'none' or with an old generation
    for (const o of [{}, { expectedGeneration: 'none' }, { expectedGeneration: 0 }])
      expect(await call(o)).toEqual({ ok: false, reason: 'stale-state' });
    expect([...store.data.entries()]).toEqual(snapshot);
  });
  it('a type test: the option cannot be left out', () => {
    const never = async () => {
      const store = new MemoryStore();
      const s = emptyAppState(TODAY);
      // @ts-expect-error the options argument is required
      await saveState(store, s);
      // @ts-expect-error expectedGeneration is required
      await saveState(store, s, {});
      // @ts-expect-error expectedGeneration is required
      await saveState(store, s, { replaceBroken: true });
    };
    expect(typeof never).toBe('function'); // compiled, never run: `tsc` is the test
  });
  it('applyMerge refuses a state of another generation when the merge knows its own', async () => {
    const H = 'Mandantennummer;Name;Rechtsform;Status;Mandatsende';
    const imp = (rows: string[]) => value(importMandates([H, ...rows].join('\n')));
    let s = emptyAppState(TODAY);
    s = value(
      applyMerge(s, mergeImport(s.mandates, imp(['1;A GmbH;GmbH;aktiv;']), s.riskGroups), TODAY),
    );
    const store = new MemoryStore();
    value(await saveState(store, s, { expectedGeneration: 'none' }));
    const a = value(await loadState(store))!.state;
    const m = mergeImport(a.mandates, imp(['1;A neu GmbH;GmbH;aktiv;']), a.riskGroups, undefined, {
      generation: a.generation,
    });
    expect(m.basedOnGeneration).toBe(1);
    // another tab saved meanwhile: this state is the reloaded one (generation 2, same mandates)
    value(await saveState(store, a, { expectedGeneration: 1 }));
    const b = value(await loadState(store))!.state;
    expect(applyMerge(b, m, TODAY)).toEqual({ ok: false, reason: 'stale-state' });
    expect(applyMerge(a, m, TODAY).ok).toBe(true);
    // without the option the merge only checks the mandates (as before)
    const m0 = mergeImport(a.mandates, imp(['1;A neu GmbH;GmbH;aktiv;']), a.riskGroups);
    expect(m0.basedOnGeneration).toBeNull();
    expect(applyMerge(b, m0, TODAY).ok).toBe(true);
  });
});

describe('audit archive (audit round 23, finding 4)', () => {
  const entry = (i: number): AuditLogEntry => ({
    at: TODAY,
    kind: 'x',
    text: `Eintrag ${i}`,
    ...(i % 3 === 0 && { data: { n: i, ok: true, s: 'ä"\\', none: null } }),
  });
  it('full log -> merge too-large -> rotate -> archive exported -> merge ok -> archive re-imported identical', async () => {
    const H = 'Mandantennummer;Name;Rechtsform;Status;Mandatsende';
    const imp = (rows: string[]) => value(importMandates([H, ...rows].join('\n')));
    let s = emptyAppState(TODAY);
    s = value(
      applyMerge(s, mergeImport(s.mandates, imp(['1;A GmbH;GmbH;aktiv;']), s.riskGroups), TODAY),
    );
    const filler = Array.from({ length: MAX_AUDIT_LOG - s.logs.length }, (_, i) => entry(i));
    s = { ...s, logs: value(appendAuditLogs(s.logs, filler)) };
    const store = new MemoryStore();
    value(await saveState(store, s, { expectedGeneration: 'none' }));
    const m = mergeImport(s.mandates, imp(['1;A neu GmbH;GmbH;aktiv;']), s.riskGroups);
    expect(applyMerge(s, m, TODAY)).toEqual({ ok: false, reason: 'too-large' });
    const rot = value(rotateAuditLog(s.logs, 1000));
    const text = value(await exportAuditArchive(rot.archived, TODAY));
    // the caller has the file BEFORE the rotated state is saved
    expect(value(auditArchiveFileName(TODAY))).toBe('gwg-audit-archive-2026-11-29.gwg.json');
    const rotated = value(applyMerge({ ...s, logs: rot.logs }, m, TODAY));
    value(await saveState(store, rotated, { expectedGeneration: 1 }));
    const back = value(await importAuditArchive(text));
    expect(back.createdOn).toBe(TODAY);
    expect(back.entries).toEqual(rot.archived);
    expect(back.entries.length + rot.logs.length).toBe(s.logs.length);
    // nothing lost: archive + stored log (without the merge entries) = the full log from before
    const stored = value(await loadState(store))!.state.logs;
    expect([...back.entries, ...stored.slice(0, rot.logs.length)]).toEqual(s.logs);
  });
  it('is strict: format, version, checksum, extra keys, __proto__, size, entries', async () => {
    const entries = Array.from({ length: 20 }, (_, i) => entry(i));
    const text = value(await exportAuditArchive(entries, TODAY));
    expect(value(await importAuditArchive(text)).entries).toEqual(entries);
    expect(JSON.parse(text).format).toBe(AUDIT_ARCHIVE_FORMAT);
    const j = JSON.parse(text);
    const bad = async (f: (o: any) => void, reason: string) => {
      const o = structuredClone(j);
      f(o);
      expect(await importAuditArchive(JSON.stringify(o))).toEqual({ ok: false, reason });
    };
    await bad((o) => (o.format = 'gwg-backup'), 'bad-response');
    await bad((o) => (o.version = 2), 'bad-response');
    await bad((o) => (o.extra = 1), 'bad-response');
    await bad((o) => delete o.notice, 'bad-response');
    await bad((o) => (o.createdOn = '2026-13-01'), 'bad-date');
    await bad((o) => (o.checksum = 'ABC'), 'bad-checksum');
    await bad((o) => (o.createdOn = '2026-11-30'), 'bad-checksum');
    await bad((o) => (o.entries[3].text = 'verändert'), 'bad-checksum');
    await bad((o) => o.entries.pop(), 'bad-checksum');
    await bad((o) => (o.entries = 'x'), 'bad-response');
    // an entry that the log would refuse is refused even with a matching checksum (rebuilt by hand)
    const proto = text.replace('{"format"', '{"__proto__":{"x":1},"format"');
    expect(await importAuditArchive(proto)).toEqual({ ok: false, reason: 'bad-response' });
    expect(await importAuditArchive('{')).toEqual({ ok: false, reason: 'bad-response' });
    expect(await importAuditArchive(5 as never)).toEqual({ ok: false, reason: 'bad-response' });
    expect(await importAuditArchive(' '.repeat(21_000_001))).toEqual({
      ok: false,
      reason: 'too-large',
    });
  });
  it('export refuses what the log would refuse and a bad date; an empty archive is fine', async () => {
    expect(await exportAuditArchive([entry(1)], '2026-02-30')).toEqual({
      ok: false,
      reason: 'bad-date',
    });
    expect(await exportAuditArchive([{ at: TODAY, kind: 'X', text: 't' }], TODAY)).toEqual({
      ok: false,
      reason: 'bad-response',
    });
    expect(await exportAuditArchive(null as never, TODAY)).toEqual({
      ok: false,
      reason: 'bad-response',
    });
    const empty = value(await exportAuditArchive([], TODAY));
    expect(value(await importAuditArchive(empty)).entries).toEqual([]);
    expect(auditArchiveFileName('x' as never)).toEqual({ ok: false, reason: 'bad-date' });
  });
});
