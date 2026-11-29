import {
  MemoryStore,
  emptyAppState,
  loadState,
  type AppState,
  type DocumentStore,
  type Result,
} from '../src/logic/index.ts';
import { AppController, type StoreOpening } from '../src/ui/state/controller.ts';
import {
  applyImport,
  changeViews,
  decodeBytes,
  fieldValueText,
  mergeCounts,
  previewMerge,
  rejectedPage,
  runImport,
  summarizeImport,
  type ImportInput,
} from '../src/ui/viewmodel/importFlow.ts';
import { IMPORT_REASON_TEXTS, REASON_TEXTS } from '../src/ui/texts.ts';
import { ok as okR, effectiveLegalForms } from '../src/logic/index.ts';
import { TODAY, value } from './storeHelpers.ts';

const HEADER = 'Mandantennummer;Name;Rechtsform;Status;Mandatsende';
const utf8 = (s: string) => new TextEncoder().encode(s);
const ANSI: Record<string, number> = {
  ä: 0xe4,
  ö: 0xf6,
  ü: 0xfc,
  ß: 0xdf,
  Ä: 0xc4,
  Ö: 0xd6,
  Ü: 0xdc,
  '€': 0x80,
};
const ansi = (s: string) => Uint8Array.from([...s].map((c) => ANSI[c] ?? c.charCodeAt(0)));
const csv = (...rows: string[]) => [HEADER, ...rows].join('\n');
const input = (bytes: Uint8Array, over: Partial<ImportInput> = {}): ImportInput => ({
  mandates: bytes,
  persons: null,
  encoding: 'utf-8',
  separator: 'auto',
  ...over,
});
const start = (store: DocumentStore = new MemoryStore()) =>
  new AppController(
    (): Promise<Result<StoreOpening>> => Promise.resolve(okR({ store, swept: 0 })),
    () => TODAY,
  );
const run = (bytes: Uint8Array, state: AppState, over: Partial<ImportInput> = {}) => {
  const r = runImport(input(bytes, over), state);
  if (!r.ok) throw new Error(JSON.stringify(r.error));
  return r.value;
};

describe('decodeBytes', () => {
  it('UTF-8 with and without BOM', () => {
    expect(decodeBytes(utf8('Müller'), 'utf-8').text).toBe('Müller');
    const bom = Uint8Array.from([0xef, 0xbb, 0xbf, ...utf8('Müller')]);
    expect(decodeBytes(bom, 'utf-8').text).toBe('Müller');
  });
  it('ANSI bytes are not UTF-8: no text, no replacement characters', () => {
    const d = decodeBytes(ansi('Müller'), 'utf-8');
    expect(d).toMatchObject({ invalidUtf8: true, text: '' });
  });
  it('Windows-1252 reads umlauts and the euro sign', () => {
    expect(decodeBytes(ansi('Müller Größe Ä Ö Ü ß €'), 'windows-1252').text).toBe(
      'Müller Größe Ä Ö Ü ß €',
    );
  });
  it('UTF-8 read as Windows-1252 gives a hint, real ANSI does not', () => {
    expect(decodeBytes(utf8('Müller Straße'), 'windows-1252').looksLikeUtf8).toBe(true);
    expect(decodeBytes(ansi('Müller Straße'), 'windows-1252').looksLikeUtf8).toBe(false);
  });
});

describe('runImport', () => {
  const state = emptyAppState(TODAY);

  it('reads an ANSI file with umlauts once Windows-1252 is chosen, and refuses it as UTF-8', () => {
    const bytes = ansi(csv('1;Bäckerei Müller GmbH;GmbH;aktiv;', '2;Schröder & Söhne;KG;aktiv;'));
    const bad = runImport(input(bytes), state);
    expect(bad).toEqual({ ok: false, error: { kind: 'kodierung', file: 'mandanten' } });
    const r = run(bytes, state, { encoding: 'windows-1252' });
    expect(r.result.mandates.map((m) => m.name)).toEqual([
      'Bäckerei Müller GmbH',
      'Schröder & Söhne',
    ]);
  });

  it('detects the separator and lets the user override it', () => {
    const comma = utf8(
      'Mandantennummer,Name,Rechtsform,Status,Mandatsende\n1,Eins GmbH,GmbH,aktiv,',
    );
    const r = run(comma, state);
    expect(r.detectedSeparator).toBe(',');
    expect(r.result.mandates).toHaveLength(1);
    // forced wrong separator: the header is not usable
    const wrong = runImport(input(comma, { separator: ';' }), state);
    expect(wrong.ok).toBe(false);
  });

  it('reports a bad header as a code, never throws', () => {
    const r = runImport(input(utf8('Foo;Bar\n1;2')), state);
    expect(r).toMatchObject({ ok: false, error: { kind: 'logik' } });
  });

  it('an empty file is a result with the flag empty, not an error', () => {
    const r = run(utf8(HEADER + '\n'), state);
    expect(summarizeImport(r.result)).toMatchObject({ empty: true, taken: 0 });
  });

  it('an open quote: incomplete, with the start line and the swallowed lines', () => {
    const rows = [
      '1;Eins GmbH;GmbH;aktiv;',
      '2;"Zwei GmbH;GmbH;aktiv;',
      '3;Drei GmbH;GmbH;aktiv;',
      '4;Vier GmbH;GmbH;aktiv;',
    ];
    const s = summarizeImport(run(utf8(csv(...rows)), state).result);
    expect(s.incomplete).toBe(true);
    expect(s.swallowed).toEqual([{ line: 3, lines: 3 }]);
    expect(s.taken).toBe(1);
  });

  it('rejected rows, duplicates and legal form questions are counted and listed', () => {
    const rows = [
      '1;Eins GmbH;GmbH;aktiv;',
      '2;Zwei;Fantasieform;aktiv;',
      '3;Drei GmbH;GmbH;vielleicht;',
      '4;Vier GmbH;GmbH;aktiv;',
      '4;Vier GmbH;GmbH;aktiv;',
    ];
    const r = run(utf8(csv(...rows)), state).result;
    const s = summarizeImport(r);
    expect(s).toMatchObject({ taken: 1, duplicates: 1, questions: 1, questionRecords: 1 });
    expect(s.rejected).toBeGreaterThanOrEqual(2);
    const p = rejectedPage(r.rejected, 1);
    expect(p.items).toHaveLength(1);
    expect(p.rest).toBe(r.rejected.length - 1);
    expect(rejectedPage(r.rejected, 999).rest).toBe(0);
    expect(rejectedPage(r.rejected, -3).items).toHaveLength(0);
  });

  it('every reason has an import text that differs from the storage wording where it matters', () => {
    for (const reason of Object.keys(REASON_TEXTS) as (keyof typeof REASON_TEXTS)[])
      expect(IMPORT_REASON_TEXTS[reason], reason).toMatch(/\S/);
    expect(IMPORT_REASON_TEXTS['bad-quote']).not.toContain('Gespeicherte');
  });
});

describe('import -> preview -> apply -> stored state', () => {
  it('first import into an empty store: everything new, gwg fields at default, saved and reloaded', async () => {
    const store = new MemoryStore();
    const c = start(store);
    await c.start();
    const state = c.getSnapshot().state!;
    const r = run(
      utf8(
        csv(
          '10;Eins GmbH;GmbH;aktiv;',
          '11;Zwei, Hans;natürliche Person;aktiv;',
          '12;Alt GmbH;GmbH;inaktiv;2022-05-31',
        ),
      ),
      state,
    );
    const merge = previewMerge(state, r.result, 'nur-aktive');
    expect(mergeCounts(merge)).toMatchObject({ added: 3, changed: 0, vanished: 0 });
    const saved = await applyImport(c, merge, 'uebernehmen');
    expect(saved.ok).toBe(true);
    const snap = c.getSnapshot();
    expect(snap.phase).toBe('ready');
    expect(snap.state?.mandates.map((m) => [m.id, m.idStatus, m.riskGroupId])).toEqual([
      ['10', 'leer', null],
      ['11', 'leer', null],
      ['12', 'leer', null],
    ]);
    const loaded = value(await loadState(store));
    expect(loaded?.state.mandates).toHaveLength(3);
    expect(loaded?.state.logs.some((l) => l.kind === 'import-merge')).toBe(true);
  });

  async function stored(): Promise<{ c: AppController; store: MemoryStore }> {
    const store = new MemoryStore();
    const c = start(store);
    await c.start();
    const s = c.getSnapshot().state!;
    const first = run(
      utf8(
        csv(
          '10;Eins GmbH;GmbH;aktiv;',
          '11;Zwei GmbH;GmbH;aktiv;',
          '12;Drei;Einzelunternehmen;aktiv;',
          '13;Alt GmbH;GmbH;inaktiv;2020-06-30',
        ),
      ),
      s,
    );
    expect(
      (await applyImport(c, previewMerge(s, first.result, 'nur-aktive'), 'uebernehmen')).ok,
    ).toBe(true);
    // the user classifies one mandate (gwg field), as a later screen will
    expect(
      (
        await c.commit((cur) => ({
          ...cur,
          mandates: cur.mandates.map((m) =>
            m.id === '10'
              ? { ...m, riskGroupId: 'M-01', idStatus: 'vollstaendig', lastCheckOn: '2026-01-15' }
              : m,
          ),
        }))
      ).ok,
    ).toBe(true);
    return { c, store };
  }

  it('second import: changed legal form and end date shown with effects, missing inactive mandate raises no alarm, gwg fields kept', async () => {
    const { c } = await stored();
    const s = c.getSnapshot().state!;
    const second = run(
      utf8(
        csv(
          '10;Eins GmbH;KG;aktiv;', // legal form GmbH -> KG (same check type, duties unchanged)
          '11;Zwei GmbH;GmbH;inaktiv;2026-03-31', // ended
          '12;Drei;GmbH;aktiv;', // Einzelunternehmen (A) -> GmbH (C): duties change
          '14;Neu AG;AG;aktiv;',
          // 13 (inactive) is not in the file
        ),
      ),
      s,
    );
    const merge = previewMerge(s, second.result, 'nur-aktive');
    const counts = mergeCounts(merge);
    expect(counts).toMatchObject({
      added: 1,
      changed: 3,
      vanished: 0,
      notInScope: 1,
      dutyChanges: 1,
    });
    const views = changeViews(merge, s.mandates);
    const ended = views.find((v) => v.change.id === '11');
    expect(ended?.change.effects).toContain('beendet');
    expect(ended?.retention).toEqual({ before: null, after: '2032-01-01' });
    expect(views.find((v) => v.change.id === '12')?.change.duties?.changed).toBe(true);

    const r = await applyImport(c, merge, 'uebernehmen');
    expect(r.ok).toBe(true);
    const after = c.getSnapshot().state!;
    const m10 = after.mandates.find((m) => m.id === '10')!;
    expect(m10).toMatchObject({
      legalForm: 'kg',
      riskGroupId: 'M-01',
      idStatus: 'vollstaendig',
      lastCheckOn: '2026-01-15',
    });
    expect(after.mandates.map((m) => m.id)).toEqual(['10', '11', '12', '13', '14']); // never deletes
    expect(after.issues).toEqual([]); // no false alarm for the inactive one
    expect(after.logs.filter((l) => l.kind === 'import-merge-change')).toHaveLength(3);
  });

  it('scope "alle": the missing mandate is vanished and becomes an open issue, still stored', async () => {
    const { c } = await stored();
    const s = c.getSnapshot().state!;
    const r = run(
      utf8(
        csv(
          '10;Eins GmbH;GmbH;aktiv;',
          '11;Zwei GmbH;GmbH;aktiv;',
          '12;Drei;Einzelunternehmen;aktiv;',
        ),
      ),
      s,
    );
    const merge = previewMerge(s, r.result, 'vollstaendig');
    expect(mergeCounts(merge)).toMatchObject({ vanished: 1, notInScope: 0 });
    expect((await applyImport(c, merge, 'uebernehmen')).ok).toBe(true);
    const after = c.getSnapshot().state!;
    expect(after.issues.map((i) => [i.id, i.kind])).toEqual([['13', 'verschwunden']]);
    expect(after.mandates).toHaveLength(4);
  });

  it('an empty or incomplete import proves nothing vanished', async () => {
    const { c } = await stored();
    const s = c.getSnapshot().state!;
    const empty = previewMerge(s, run(utf8(HEADER + '\n'), s).result, 'vollstaendig');
    expect(mergeCounts(empty)).toMatchObject({ vanished: 0, unconfirmed: 4 });
    const partial = previewMerge(
      s,
      run(
        utf8(
          csv(
            '10;Eins GmbH;GmbH;aktiv;',
            '11;"Zwei GmbH;GmbH;aktiv;',
            '12;Drei;Einzelunternehmen;aktiv;',
          ),
        ),
        s,
      ).result,
      'vollstaendig',
    );
    expect(partial.vanishedUnknown).toBe(true);
    expect(mergeCounts(partial).vanished).toBe(0);
  });

  it('a stored mandate seen only in a rejected row is "nicht gelesen", not vanished', async () => {
    const { c } = await stored();
    const s = c.getSnapshot().state!;
    const r = run(
      utf8(
        csv(
          '10;Eins GmbH;GmbH;aktiv;',
          '11;Zwei GmbH;Fantasie;aktiv;',
          '12;Drei;Einzelunternehmen;aktiv;',
        ),
      ),
      s,
    );
    const merge = previewMerge(s, r.result, 'vollstaendig');
    expect(mergeCounts(merge)).toMatchObject({ notRead: 1 });
    expect(merge.notRead.map((m) => m.id)).toEqual(['11']);
  });

  it('a preview from an older state is refused with stale-state and nothing is saved', async () => {
    const { c, store } = await stored();
    const s = c.getSnapshot().state!;
    const merge = previewMerge(
      s,
      run(utf8(csv('10;Neu Name;GmbH;aktiv;')), s).result,
      'nur-aktive',
    );
    // another save of this tab happens between preview and apply
    expect(
      (
        await c.commit((cur) => ({
          ...cur,
          mandates: cur.mandates.map((m) => (m.id === '12' ? { ...m, name: 'Geändert' } : m)),
        }))
      ).ok,
    ).toBe(true);
    const before = value(await loadState(store))!.state.generation;
    const r = await applyImport(c, merge, 'uebernehmen');
    expect(r).toEqual({ ok: false, reason: 'stale-state' });
    expect(c.getSnapshot().phase).toBe('ready'); // not the "other tab saved" screen
    expect(value(await loadState(store))!.state.generation).toBe(before);
  });

  it('a number twice in the file: apply refuses, "befunde" stores only the findings', async () => {
    const { c } = await stored();
    const s = c.getSnapshot().state!;
    const r = run(
      utf8(csv('10;Eins GmbH;GmbH;aktiv;', '20;Zwei;GmbH;aktiv;', '20;Zwei;GmbH;aktiv;')),
      s,
    );
    const merge = previewMerge(s, r.result, 'nur-aktive');
    expect(mergeCounts(merge).conflicts).toBe(0); // duplicates in the file are dropped by the import itself (listed in duplicates)
    expect(r.result.duplicates).toHaveLength(1);
    // the store refuses a number twice, so a conflict can only come from an import result with a repeated number (built by hand)
    const base = run(utf8(csv('10;Eins GmbH;GmbH;aktiv;')), s).result;
    const m2 = previewMerge(
      s,
      { ...base, mandates: [...base.mandates, ...base.mandates] },
      'nur-aktive',
    );
    expect(m2.conflicts).toEqual(['10']);
    expect(await applyImport(c, m2, 'uebernehmen')).toEqual({ ok: false, reason: 'duplicate-id' });
    const len = c.getSnapshot().state!.mandates.length;
    expect((await applyImport(c, m2, 'befunde')).ok).toBe(true);
    const after = c.getSnapshot().state!;
    expect(after.mandates).toHaveLength(len);
    expect(after.issues.some((i) => i.id === '10' && i.kind === 'doppelt')).toBe(true);
  });

  it('a save error is returned and the container state stays', async () => {
    const c = start(new MemoryStore());
    await c.start();
    const s = c.getSnapshot().state!;
    const merge = previewMerge(
      s,
      run(utf8(csv('1;Eins GmbH;GmbH;aktiv;')), s).result,
      'nur-aktive',
    );
    const broken = { ...merge, basedOn: 'x' };
    expect(await applyImport(c, broken, 'uebernehmen')).toEqual({
      ok: false,
      reason: 'stale-state',
    });
    expect(c.getSnapshot().state?.mandates).toEqual([]);
  });
});

describe('fieldValueText', () => {
  const forms = effectiveLegalForms(emptyAppState(TODAY).legalFormBook);
  const t = { active: 'aktiv', inactive: 'inaktiv' };
  const f = (d: string) => `<${d}>`;
  it('formats by field', () => {
    expect(fieldValueText('legalForm', 'gmbh', forms, t, f)).toBe('GmbH');
    expect(fieldValueText('legalForm', 'eigene', forms, t, f)).toBe('eigene');
    expect(fieldValueText('active', false, forms, t, f)).toBe('inaktiv');
    expect(fieldValueText('endedOn', '2026-01-02', forms, t, f)).toBe('<2026-01-02>');
    expect(fieldValueText('endedOn', null, forms, t, f)).toBeNull();
  });
});

describe('5000 mandates through the flow', () => {
  it('reads, merges and saves 5000 rows in a few seconds', async () => {
    const c = start();
    await c.start();
    const s = c.getSnapshot().state!;
    const rows = Array.from({ length: 5000 }, (_, i) => `${20000 + i};Firma ${i} GmbH;GmbH;aktiv;`);
    const t0 = performance.now();
    const r = run(utf8(csv(...rows)), s);
    const merge = previewMerge(s, r.result, 'nur-aktive');
    expect((await applyImport(c, merge, 'uebernehmen')).ok).toBe(true);
    expect(c.getSnapshot().state?.mandates).toHaveLength(5000);
    expect(performance.now() - t0).toBeLessThan(15_000);
  });
});
