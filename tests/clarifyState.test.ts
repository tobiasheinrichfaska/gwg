import {
  BACKUP_FORMAT,
  MAX_CLARIFICATION_RELATIONS,
  MemoryStore,
  PART_NAMES,
  applyClarificationSnapshot,
  diffStates,
  emptyAppState,
  exportBackup,
  importBackup,
  loadState,
  parseClarification,
  parseParts,
  saveState,
  serializeClarification,
  serializeParts,
  sha256Hex,
  snapshotCounts,
  snapshotOf,
  MAX_AUDIT_LOG,
  type AppState,
  type ClarificationSnapshot,
  type PartyIdentity,
} from '../src/logic/index.ts';
import { company, holding, person, rel, snapshotWith, stateWith } from './clarifyHelpers.ts';
import { FailingStore, TODAY, randomState, rng, saveNow, value } from './storeHelpers.ts';

const rich = (): ClarificationSnapshot => {
  const h = holding();
  const x = company('Beispiel Verwaltungs GmbH', 'gmbh');
  const y = person('Muster', 'Mia', '1985');
  return snapshotWith(
    [...h.parties, x, y],
    [
      ...h.relations,
      { ...rel(x, h.mandate, 'Gesellschafter'), directionUnclear: true },
      rel(y, x, 'Nachbar'),
    ],
    {
      mandateParties: { '10001': h.mandate.key },
      pendingMandateParties: { '10002': x.key },
      ambiguous: [y.key],
      legalFormQuestions: [{ text: 'komische form', count: 2, mandateIds: ['10005', '10006'] }],
      unscreened: [
        {
          line: 7,
          source: 'persons',
          reason: 'bad-id',
          identity: { surname: 'Ohne', firstname: 'Zeile', birth: null },
        },
      ],
    },
  );
};

const loaded = async (store: MemoryStore) => {
  const l = value(await loadState(store));
  if (l === null) throw new Error('nothing stored');
  return l;
};

describe('part "clarification" (round 30)', () => {
  it('is the seventh part, null for a new state', () => {
    expect(PART_NAMES.at(-2)).toBe('clarification');
    expect(PART_NAMES.at(-1)).toBe('sanctions');
    expect(PART_NAMES).toHaveLength(8);
    expect(emptyAppState(TODAY).clarification).toBeNull();
    expect(value(serializeParts(emptyAppState(TODAY))).clarification).toBe(
      JSON.stringify({ version: 1, snapshot: null }),
    );
  });

  it('round trip: text -> snapshot -> text is identical and equal to the input', () => {
    const s = rich();
    const text = serializeClarification(s);
    const back = value(parseClarification(text));
    expect(serializeClarification(back)).toBe(text);
    expect(back).toEqual(s);
    expect(Object.getPrototypeOf(back!.parties)).toBeNull();
    expect(snapshotCounts(back)).toMatchObject({ relations: 6, parties: 7, unscreened: 1 });
  });

  it('save, load, backup and diff keep the snapshot', async () => {
    const state = stateWith(rich());
    const store = new MemoryStore();
    value(await saveNow(store, state));
    expect([...store.data.keys()].filter((k) => k.startsWith('state/g1/'))).toHaveLength(8);
    const l = await loaded(store);
    expect(l.state.clarification).toEqual(state.clarification);
    const back = value(await importBackup(value(await exportBackup(state))));
    expect(back.clarification).toEqual(state.clarification);
    expect(diffStates(state, back).identical).toBe(true);
    expect(
      diffStates(state, { ...state, clarification: null }).clarification.removed,
    ).toBeGreaterThan(5);
    const changed = { ...state, clarification: { ...rich(), importedOn: '2026-01-01' } };
    expect(diffStates(state, changed).identical).toBe(false);
  });

  it('a failure at every write of a save with the part leaves the old state readable', async () => {
    const old = stateWith(null, { savedOn: TODAY });
    const next = stateWith(rich());
    for (const mode of ['before', 'after'] as const)
      for (let k = 0; k <= PART_NAMES.length + 1; k++) {
        const store = new FailingStore();
        value(await saveNow(store, old));
        store.puts = 0;
        store.failPutAt = k;
        store.mode = mode;
        const r = await saveNow(store, next);
        const l = await loaded(store);
        // the pointer write is the commit: a failure AFTER it landed reports an error, the new state is stored (documented)
        if (r.ok || (mode === 'after' && k === PART_NAMES.length))
          expect(l.state.clarification).toEqual(next.clarification);
        else expect(l.state.clarification).toBeNull();
        expect(l.recoveredFrom).toBeNull();
      }
  });

  it('older states load with null: five parts, six parts, old backups', async () => {
    const s = stateWith(rich());
    for (const keep of [5, 6]) {
      const store = new MemoryStore();
      value(await saveNow(store, s));
      const p = JSON.parse(store.data.get('state/current')!);
      for (const name of PART_NAMES.slice(keep)) store.data.delete(`state/g1/${name}`);
      p.current.parts = p.current.parts.slice(0, keep);
      store.data.set('state/current', JSON.stringify(p));
      const l = await loaded(store);
      expect(l.recoveredFrom).toBeNull();
      expect(l.state.clarification).toBeNull();
      // saving it writes all seven parts again
      value(await saveState(store, l.state, { expectedGeneration: l.state.generation }));
      expect(store.data.has('state/g2/clarification')).toBe(true);
    }
    for (const keep of [5, 6]) {
      const doc = JSON.parse(value(await exportBackup(s)));
      for (const name of PART_NAMES.slice(keep)) Reflect.deleteProperty(doc.parts, name);
      const lines = [BACKUP_FORMAT, '1', doc.createdOn];
      for (const n of PART_NAMES)
        if (n in doc.parts)
          lines.push(`${n}:${doc.parts[n].length}:${await sha256Hex(doc.parts[n])}`);
      doc.checksum = await sha256Hex(lines.join('\n'));
      expect(value(await importBackup(JSON.stringify(doc))).clarification).toBeNull();
    }
    // a part list of eight, or seven with a hole, is no layout
    const bad = JSON.parse(value(await exportBackup(s)));
    delete bad.parts.issues;
    expect((await importBackup(JSON.stringify(bad))).ok).toBe(false);
    const parts = value(serializeParts(s));
    const hole: Record<string, string> = { ...parts };
    Reflect.deleteProperty(hole, 'issues');
    expect(parseParts(hole)).toEqual({ ok: false, reason: 'bad-response' });
  });

  it('a damaged part falls back to the previous generation and says so', async () => {
    const store = new MemoryStore();
    value(await saveNow(store, stateWith(null)));
    value(await saveNow(store, stateWith(rich())));
    store.data.set(
      'state/g2/clarification',
      store.data.get('state/g2/clarification')!.replace('Muster', 'Mustex'),
    );
    const l = await loaded(store);
    expect(l.recoveredFrom).toEqual({ generation: 2, reason: 'bad-checksum' });
    expect(l.state.clarification).toBeNull();
  });

  it('the strict reader refuses everything it does not know', () => {
    const good = JSON.parse(serializeClarification(rich())) as { snapshot: Record<string, any> };
    const bad = (mutate: (d: any) => void, reason?: string) => {
      const d = JSON.parse(JSON.stringify(good));
      mutate(d);
      const r = parseClarification(JSON.stringify(d));
      expect(r.ok).toBe(false);
      if (reason) expect(r).toEqual({ ok: false, reason });
    };
    bad((d) => (d.version = 2));
    bad((d) => (d.extra = 1));
    bad((d) => (d.snapshot.extra = 1));
    bad((d) => delete d.snapshot.unscreened);
    bad((d) => (d.snapshot.importedOn = '2026-13-01'), 'bad-date');
    bad((d) => (d.snapshot.source = 'xml'));
    bad((d) => (d.snapshot.relations[0].role = 'koenig'));
    bad((d) => (d.snapshot.relations[0].extra = 1));
    bad((d) => delete d.snapshot.relations[0].role);
    bad((d) => (d.snapshot.relations[0].kind = '  '));
    bad((d) => (d.snapshot.relations[0].kind = 'a\u0001b'));
    bad((d) => (d.snapshot.relations[0].directionUnclear = false));
    bad((d) => d.snapshot.relations.push(d.snapshot.relations[0]), 'duplicate-id');
    bad((d) => (d.snapshot.ambiguous = ['a', 'a']), 'duplicate-id');
    bad((d) => (d.snapshot.parties['x'] = { surname: 1, firstname: '', birth: null }));
    bad((d) => (d.snapshot.parties['x'] = { surname: 'a', firstname: '', birth: '19x0' }));
    bad(
      (d) =>
        (d.snapshot.parties['x'] = {
          kind: 'gesellschaft',
          name: 'a',
          legalForm: 5,
          registerNumber: null,
        }),
    );
    bad((d) => (d.snapshot.parties['x'] = { kind: 'robot', name: 'a' }));
    bad((d) => (d.snapshot.mandateParties['10002'] = ''));
    bad((d) => (d.snapshot.legalFormQuestions[0].count = 0));
    bad((d) => (d.snapshot.unscreened[0].source = 'cloud'));
    bad((d) => (d.snapshot.unscreened[0].reason = 'Bad Reason'));
    // __proto__ as a key in the party list or a mandate map
    const raw = JSON.stringify(good).replace(
      '"parties":{',
      '"parties":{"__proto__":{"surname":"a","firstname":"","birth":null},',
    );
    expect(parseClarification(raw).ok).toBe(false);
    const raw2 = JSON.stringify(good).replace(
      '"mandateParties":{',
      '"mandateParties":{"__proto__":"x",',
    );
    expect(parseClarification(raw2).ok).toBe(false);
    expect(parseClarification('nonsense').ok).toBe(false);
    expect(parseClarification(5).ok).toBe(false);
    expect(parseClarification('{"version":1,"snapshot":null}')).toEqual({ ok: true, value: null });
  });

  it('limits: more relations than the limit are too-large (writing and reading)', () => {
    const many = Array.from({ length: MAX_CLARIFICATION_RELATIONS + 1 }, (_, i) => ({
      from: `a${i}`,
      to: 'b',
      kind: 'x',
      role: null,
    }));
    const s = { ...snapshotWith([], []), relations: many };
    expect(snapshotOf(s, 'csv', TODAY)).toEqual({ ok: false, reason: 'too-large' });
    const text = JSON.stringify({
      version: 1,
      snapshot: {
        ...JSON.parse(serializeClarification(snapshotWith([], []))).snapshot,
        relations: many,
      },
    });
    expect(parseClarification(text)).toEqual({ ok: false, reason: 'too-large' });
    expect(snapshotOf(snapshotWith([], []), 'csv', '2026-02-30')).toEqual({
      ok: false,
      reason: 'bad-date',
    });
  });

  it('snapshotOf copies (nothing shared) and keeps the content', () => {
    const s = rich();
    const c = value(snapshotOf(s, 'worker', '2026-11-30'));
    expect(c.source).toBe('worker');
    expect(c.importedOn).toBe('2026-11-30');
    expect(c.relations).toEqual(s.relations);
    expect(c.relations[0]).not.toBe(s.relations[0]);
    expect(c.parties).toEqual(s.parties);
    expect(c.parties).not.toBe(s.parties);
  });

  it('fuzz: 1000 random states round trip and random damage never throws', async () => {
    const rnd = rng(30);
    let n = 0;
    for (let i = 0; i < 1000; i++) {
      const base = randomState(rnd, 2);
      const parties: PartyIdentity[] = [];
      const ps = Array.from({ length: Math.floor(rnd() * 6) }, (_, j) =>
        rnd() < 0.3
          ? company(`Firma ${j} ${i}`, rnd() < 0.5 ? null : 'ug')
          : person(`Name${j}`, `V${i}`, rnd() < 0.5 ? '1980' : null),
      );
      parties.push(...ps.map((p) => p.id));
      const rels = ps.flatMap((a, j) =>
        j > 0 && rnd() < 0.8
          ? [
              {
                ...rel(
                  a,
                  ps[j - 1]!,
                  ['Ehemann', 'Gesellschafter', 'Sohn'][Math.floor(rnd() * 3)]!,
                ),
                ...(rnd() < 0.2 && { directionUnclear: true as const }),
              },
            ]
          : [],
      );
      const state: AppState = {
        ...base,
        clarification:
          rnd() < 0.2
            ? null
            : snapshotWith(ps, rels, { ambiguous: ps.filter(() => rnd() < 0.2).map((p) => p.key) }),
      };
      const parts = value(serializeParts(state));
      const back = value(parseParts(parts));
      expect(back.clarification).toEqual(state.clarification);
      // random damage to the text: a Result, never an exception
      const t = parts.clarification;
      const at = Math.floor(rnd() * t.length);
      const damaged =
        rnd() < 0.5
          ? t.slice(0, at)
          : t.slice(0, at) + String.fromCharCode(Math.floor(rnd() * 128)) + t.slice(at + 1);
      const r = parseClarification(damaged);
      expect(typeof r.ok).toBe('boolean');
      if (r.ok) n++;
    }
    expect(n).toBeGreaterThanOrEqual(0);
  });
});

describe('applyClarificationSnapshot', () => {
  it('replaces the snapshot as a whole and logs it', () => {
    const h = holding();
    const first = stateWith(h.snapshot);
    const next = value(
      applyClarificationSnapshot(
        first,
        snapshotWith([h.max], [], { importedOn: '2026-12-01' }),
        '2026-12-01',
      ),
    );
    expect(next.clarification!.relations).toEqual([]);
    const e = next.logs.at(-1)!;
    expect(e).toMatchObject({ kind: 'relations-replaced', at: '2026-12-01' });
    expect(e.data).toMatchObject({
      relations: 0,
      parties: 1,
      beforeRelations: 4,
      beforeParties: 5,
    });
    expect(first.clarification).toBe(h.snapshot); // pure
  });

  it('a full log refuses and changes nothing', () => {
    const h = holding();
    const logs = Array.from({ length: MAX_AUDIT_LOG }, () => ({
      at: TODAY,
      kind: 'import',
      text: 'x',
    }));
    const state = stateWith(h.snapshot, { logs });
    expect(applyClarificationSnapshot(state, snapshotWith([], []), TODAY)).toEqual({
      ok: false,
      reason: 'too-large',
    });
    expect(applyClarificationSnapshot(state, snapshotWith([], []), 'x')).toEqual({
      ok: false,
      reason: 'bad-date',
    });
  });
});
