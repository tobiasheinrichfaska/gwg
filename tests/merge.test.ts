import {
  DATEV_MANDATE_FIELDS,
  DEFAULT_RISK_GROUPS,
  GWG_MANDATE_FIELDS,
  MANDATE_FIELD_OWNER,
  MAX_AUDIT_LOG,
  MemoryStore,
  applyMerge,
  effectiveLegalForms,
  emptyAppState,
  importMandates,
  legalFormSet,
  loadState,
  mandatesFingerprint,
  mapWorkerResponse,
  mergeImport,
  saveState,
  type AppState,
  type ImportResult,
  type Mandate,
  type MergeResult,
  type WorkerResponse,
} from '../src/logic/index.ts';
import { mandate } from './helpers.ts';
import { TODAY, randomMandate, randomState, rng, value } from './storeHelpers.ts';

const G = DEFAULT_RISK_GROUPS;
const HEADER = 'Mandantennummer;Name;Rechtsform;Status;Mandatsende';

type Row = [id: string, name: string, form: string, status: string, ended?: string];
const csvOf = (rows: readonly string[]) => [HEADER, ...rows].join('\n');
const rowText = ([id, name, form, status, ended]: Row) =>
  `${id};${name};${form};${status};${ended ?? ''}`;
const imp = (rows: readonly Row[]): ImportResult => value(importMandates(csvOf(rows.map(rowText))));
const merge = (stored: readonly Mandate[], rows: readonly Row[]) =>
  mergeImport(stored, imp(rows), G);

/** The ids of every bucket of a merge, each bucket as a sorted list. */
function buckets(r: MergeResult) {
  return {
    added: r.added.map((m) => m.id),
    changed: r.changed.map((c) => c.id),
    vanished: r.vanished.map((m) => m.id),
    notRead: r.notRead.map((m) => m.id),
    unconfirmed: r.unconfirmed.map((m) => m.id),
    invalid: r.invalid.map((m) => m.id),
    conflicts: r.conflicts,
  };
}

describe('field owners (data in config.ts)', () => {
  it('every Mandate field has exactly one owner, the lists follow the table', () => {
    const keys = Object.keys(mandate()) as (keyof Mandate)[];
    expect(Object.keys(MANDATE_FIELD_OWNER).sort()).toEqual([...keys].sort());
    expect([...DATEV_MANDATE_FIELDS].sort()).toEqual(
      keys.filter((k) => MANDATE_FIELD_OWNER[k] === 'datev').sort(),
    );
    expect([...GWG_MANDATE_FIELDS].sort()).toEqual(
      keys.filter((k) => MANDATE_FIELD_OWNER[k] === 'gwg').sort(),
    );
    expect(keys.filter((k) => MANDATE_FIELD_OWNER[k] === 'key')).toEqual(['id']);
  });
});

describe('seenMandateIds of the import', () => {
  it('lists every number of every mandate row, rejected ones too, and counts unreadable rows', () => {
    const text = csvOf([
      '1;A GmbH;gmbh;aktiv;',
      '2;B;fantasieform;aktiv;', // unknown legal form
      '3;C GmbH;gmbh;vielleicht;', // bad status
      '1;A doppelt;gmbh;aktiv;', // duplicate
      ';ohne Nummer;gmbh;aktiv;',
      '5;zu;kurz',
    ]);
    const r = value(importMandates(text));
    expect(r.seenMandateIds).toEqual(['1', '2', '3']);
    expect(r.unreadMandateRows).toBe(2); // empty number + a row of the wrong width
    expect(r.mandates).toHaveLength(0);
  });
  it('worker: client numbers, also of rejected clients; an unusable number is unread', () => {
    const resp: WorkerResponse = {
      clients: [
        { number: '10', name: 'Muster GmbH', status: 'active', legal_person_id: 1 },
        { number: 11, name: 'Beispiel AG', status: 'maybe' as 'active', legal_person_id: 2 },
        { number: '  ', name: 'Ohne Nummer', status: 'active', legal_person_id: 3 },
      ],
      addressees: [
        { id: 1, current_legal_form_id: 10 },
        { id: 2, current_legal_form_id: 10 },
        { id: 3, current_legal_form_id: 10 },
      ],
      relationships: [],
      legalForms: [{ id: 10, name: 'GmbH' }],
      failures: [],
    };
    const r = value(mapWorkerResponse(resp));
    expect(r.mandates.map((m) => m.id)).toEqual(['10']);
    expect(r.seenMandateIds).toEqual(['10', '11']);
    expect(r.unreadMandateRows).toBe(1);
  });
});

describe('mergeImport', () => {
  it('new, changed, vanished and unchanged', () => {
    const stored = [
      mandate({ id: '1', name: 'Eins GmbH' }),
      mandate({ id: '2', name: 'Zwei GmbH' }),
      mandate({ id: '3', name: 'Drei GmbH' }),
    ];
    const r = merge(stored, [
      ['1', 'Eins GmbH', 'gmbh', 'aktiv'], // same
      ['2', 'Zwei neu GmbH', 'gmbh', 'aktiv'], // renamed
      ['4', 'Vier GmbH', 'gmbh', 'aktiv'], // new
    ]);
    expect(r.unchanged).toBe(1);
    expect(r.changed).toEqual([
      {
        id: '2',
        fields: [{ field: 'name', before: 'Zwei GmbH', after: 'Zwei neu GmbH' }],
        effects: ['name-geaendert'],
        duties: null,
      },
    ]);
    expect(r.added.map((m) => m.id)).toEqual(['4']);
    expect(r.vanished.map((m) => m.id)).toEqual(['3']);
    expect(r.vanishedUnknown).toBe(false);
    // nothing is removed: the vanished mandate stays, unchanged
    expect(r.mandates.map((m) => m.id)).toEqual(['1', '2', '3', '4']);
    expect(r.mandates[2]).toBe(stored[2]);
    expect(r.mandates[1]!.name).toBe('Zwei neu GmbH');
  });

  it('the gwg fields of the stored mandate always stay', () => {
    const s = mandate({
      id: '1',
      riskGroupId: 'H-01',
      riskReason: 'Branche',
      isPep: true,
      idStatus: 'vollstaendig',
      firstRequestOn: '2025-01-02',
      lastCheckOn: '2026-02-03',
    });
    const r = merge([s], [['1', 'Anders GmbH', 'ug', 'aktiv']]);
    const m = r.mandates[0]!;
    for (const f of GWG_MANDATE_FIELDS) expect(m[f]).toBe(s[f]);
    expect(m.name).toBe('Anders GmbH');
    expect(m.legalForm).toBe('ug');
  });

  it('a CSV that carries other gwg values does not overwrite them, and says so', () => {
    const text = [
      'Mandantennummer;Name;Rechtsform;Status;Risikogruppe;PEP',
      '1;Eins GmbH;gmbh;aktiv;N-01;ja',
    ].join('\n');
    const columns = {
      Mandantennummer: 'id',
      Name: 'name',
      Rechtsform: 'legalForm',
      Status: 'active',
      Risikogruppe: 'riskGroupId',
      PEP: 'isPep',
    } as const;
    const i = value(importMandates(text, { mandateColumns: columns }));
    const s = mandate({ id: '1', name: 'Eins GmbH', riskGroupId: 'H-02', isPep: false });
    const r = mergeImport([s], i, G);
    expect(r.mandates[0]).toBe(s);
    expect(r.unchanged).toBe(1);
    expect(r.notes.map((n) => n.code)).toContain('gwg-feld-ignoriert');
    // a NEW mandate takes what the import carries (the mapping vouches for it)
    const added = mergeImport([], i, G);
    expect(added.added[0]!.riskGroupId).toBe('N-01');
    expect(added.added[0]!.isPep).toBe(true);
  });

  it('a legal-form change is taken over WITH the changed duties', () => {
    const s = mandate({ id: '1', legalForm: 'gmbh' });
    const toEk = merge([s], [['1', s.name, 'ek', 'aktiv']]);
    expect(toEk.changed[0]!.effects).toEqual(['rechtsform-geaendert']);
    expect(toEk.changed[0]!.duties).toEqual({
      oldCheckType: 'C',
      newCheckType: 'B',
      oldRegisterLookup: true,
      newRegisterLookup: true,
      changed: true,
    });
    expect(toEk.mandates[0]!.legalForm).toBe('ek');
    expect(toEk.notes.map((n) => n.code)).toEqual(['rechtsform-pflichten']);
    // same check type, register lookup differs
    const toGbr = merge([s], [['1', s.name, 'gbr', 'aktiv']]);
    expect(toGbr.changed[0]!.duties).toMatchObject({
      oldCheckType: 'C',
      newCheckType: 'C',
      oldRegisterLookup: true,
      newRegisterLookup: false,
      changed: true,
    });
    // same duties: the effect is still shown, but no duty note
    const toUg = merge([s], [['1', s.name, 'ug', 'aktiv']]);
    expect(toUg.changed[0]!.effects).toEqual(['rechtsform-geaendert']);
    expect(toUg.changed[0]!.duties!.changed).toBe(false);
    expect(toUg.notes).toEqual([]);
  });

  it('ending: the mandate ends, the gwg fields are NOT reset', () => {
    const s = mandate({ id: '1', idStatus: 'vollstaendig', riskGroupId: 'M-01' });
    const r = merge([s], [['1', s.name, 'gmbh', 'inaktiv', '2026-06-30']]);
    expect(r.changed[0]!.effects).toEqual(['beendet']);
    expect(r.changed[0]!.fields.map((f) => f.field)).toEqual(['active', 'endedOn']);
    const m = r.mandates[0]!;
    expect(m).toMatchObject({ active: false, endedOn: '2026-06-30', idStatus: 'vollstaendig' });
    expect(m.riskGroupId).toBe('M-01');
    expect(r.invalid).toEqual([]);
  });

  it('reactivation: stored inactive with end date, import active', () => {
    const s = mandate({
      id: '1',
      active: false,
      endedOn: '2025-12-31',
      idStatus: 'leer',
      lastCheckOn: null,
    });
    const r = merge([s], [['1', s.name, 'gmbh', 'aktiv']]);
    expect(r.changed[0]!.effects).toEqual(['reaktiviert']);
    expect(r.mandates[0]).toMatchObject({ active: true, endedOn: null });
    expect(r.changed[0]!.fields).toEqual([
      { field: 'active', before: false, after: true },
      { field: 'endedOn', before: '2025-12-31', after: null },
    ]);
    expect(r.notes.map((n) => n.code)).toEqual(['endedOn-entfernt']);
  });

  it("a reactivation that clashes with the gwg state ('gekuendigt') is not applied, but listed", () => {
    const s = mandate({
      id: '1',
      active: false,
      endedOn: '2025-12-31',
      idStatus: 'gekuendigt',
      lastCheckOn: null,
    });
    const r = merge([s], [['1', s.name, 'gmbh', 'aktiv']]);
    expect(r.changed).toEqual([]);
    expect(r.invalid).toHaveLength(1);
    expect(r.invalid[0]).toMatchObject({ id: '1', active: true });
    expect(r.mandates[0]).toBe(s);
    expect(r.notes.map((n) => n.code)).toEqual(['ungueltig-nach-abgleich']);
  });

  it('a changed end date is reported; a missing one does not erase the stored one', () => {
    const s = mandate({
      id: '1',
      active: false,
      endedOn: '2025-12-31',
      idStatus: 'leer',
      lastCheckOn: null,
    });
    const changed = merge([s], [['1', s.name, 'gmbh', 'inaktiv', '2026-03-31']]);
    expect(changed.mandates[0]!.endedOn).toBe('2026-03-31');
    expect(changed.notes.map((n) => n.code)).toEqual(['endedOn-geaendert']);
    const missing = merge([s], [['1', s.name, 'gmbh', 'inaktiv']]);
    expect(missing.mandates[0]!.endedOn).toBe('2025-12-31');
    expect(missing.unchanged).toBe(1);
    expect(missing.notes.map((n) => n.code)).toEqual(['endedOn-behalten']);
  });

  it('an empty or incomplete import proves nothing: vanishedUnknown, vanished empty', () => {
    const stored = [mandate({ id: '1' }), mandate({ id: '2' })];
    const empty = mergeImport(stored, value(importMandates(HEADER)), G);
    expect(empty.vanishedUnknown).toBe(true);
    expect(empty.vanished).toEqual([]);
    expect(empty.unconfirmed.map((m) => m.id)).toEqual(['1', '2']);
    expect(empty.mandates).toEqual(stored);
    expect(empty.notes.map((n) => n.code)).toEqual(['import-leer']);

    const text = `${csvOf(['1;Muster GmbH;gmbh;aktiv;'])}\n9;"offen;gmbh;aktiv;\n8;x;gmbh;aktiv;`;
    const partial = value(importMandates(text));
    expect(partial.incomplete).toBe(true);
    const r = mergeImport(stored, partial, G);
    expect(r.vanishedUnknown).toBe(true);
    expect(r.vanished).toEqual([]);
    expect(r.unconfirmed.map((m) => m.id)).toEqual(['2']);
    expect(r.unchanged).toBe(1);
  });

  it('unreadable mandate rows also block "vanished"', () => {
    const stored = [mandate({ id: '1' }), mandate({ id: '2' })];
    const r = merge(stored, [
      ['1', stored[0]!.name, 'gmbh', 'aktiv'],
      ['', 'Ohne Nummer', 'gmbh', 'aktiv'],
    ]);
    expect(r.vanishedUnknown).toBe(true);
    expect(r.vanished).toEqual([]);
    expect(r.unconfirmed.map((m) => m.id)).toEqual(['2']);
  });

  it('a mandate seen only in a rejected row is notRead, not vanished', () => {
    const stored = [
      mandate({ id: '1' }),
      mandate({ id: '2' }),
      mandate({ id: '3' }),
      mandate({ id: '4' }),
    ];
    const r = merge(stored, [
      ['1', stored[0]!.name, 'gmbh', 'aktiv'],
      ['2', 'Zwei', 'fantasieform', 'aktiv'], // unknown legal form
      ['3', 'Drei', 'gmbh', 'vielleicht'], // bad status
    ]);
    expect(r.notRead.map((m) => m.id)).toEqual(['2', '3']);
    expect(r.vanished.map((m) => m.id)).toEqual(['4']);
    expect(r.mandates).toHaveLength(4);
    expect(r.mandates[1]).toBe(stored[1]);
  });

  it('a duplicate number in the import is notRead, a duplicate in the stand is a conflict', () => {
    const stored = [
      mandate({ id: '1' }),
      mandate({ id: '2' }),
      mandate({ id: '2', name: 'Zwei b' }),
    ];
    const r = merge(stored, [
      ['1', 'Eins', 'gmbh', 'aktiv'],
      ['1', 'Eins nochmal', 'gmbh', 'aktiv'],
      ['2', 'Neu', 'gmbh', 'aktiv'],
    ]);
    expect(r.notRead.map((m) => m.id)).toEqual(['1']);
    expect(r.conflicts).toEqual(['2']);
    expect(r.mandates).toEqual(stored); // nothing merged, nothing guessed
    expect(r.notes.map((n) => n.code)).toEqual(['doppelt-gespeichert']);
  });

  it('the order of the import rows does not matter', () => {
    const stored = [mandate({ id: '1' }), mandate({ id: '2' }), mandate({ id: '3' })];
    const rows: Row[] = [
      ['9', 'Neun GmbH', 'gmbh', 'aktiv'],
      ['2', 'Zwei neu', 'ek', 'aktiv'],
      ['1', stored[0]!.name, 'gmbh', 'inaktiv', '2026-01-31'],
      ['7', 'Sieben GmbH', 'ug', 'aktiv'],
      ['3', 'Drei', 'fantasieform', 'aktiv'],
    ];
    const a = merge(stored, rows);
    const b = merge(stored, [...rows].reverse());
    const c = merge(stored, [rows[3]!, rows[0]!, rows[4]!, rows[2]!, rows[1]!]);
    expect(JSON.stringify(b)).toBe(JSON.stringify(a));
    expect(JSON.stringify(c)).toBe(JSON.stringify(a));
    expect(a.added.map((m) => m.id)).toEqual(['7', '9']);
  });

  it('idempotent: merging the same import again changes nothing', () => {
    const stored = [mandate({ id: '1' }), mandate({ id: '2' })];
    const rows: Row[] = [
      ['1', 'Eins neu', 'ek', 'inaktiv', '2026-05-31'],
      ['5', 'Fünf GmbH', 'gmbh', 'aktiv'],
    ];
    const first = merge(stored, rows);
    const second = merge(first.mandates, rows);
    expect(second.changed).toEqual([]);
    expect(second.added).toEqual([]);
    expect(second.mandates).toEqual(first.mandates);
    expect(second.unchanged).toBe(2);
    expect(second.vanished.map((m) => m.id)).toEqual(['2']);
  });

  it('own legal forms: a key unknown to the forms is not guessed (invalid), known ones merge', () => {
    const s = mandate({ id: '1' });
    const i = imp([['1', s.name, 'ug', 'aktiv']]);
    const r = mergeImport([s], i, G, effectiveLegalForms(emptyAppState(TODAY).legalFormBook));
    expect(r.changed).toHaveLength(1);
    const noForms = mergeImport([s], i, G, []);
    expect(noForms.invalid).toHaveLength(1);
    expect(noForms.changed).toEqual([]);
  });
});

describe('applyMerge', () => {
  const stateOf = (mandates: Mandate[]): AppState => ({
    ...emptyAppState(TODAY),
    mandates,
    generation: 4,
  });

  it('takes the merged mandates, logs counts and each legal-form change, keeps the generation', () => {
    const s0 = stateOf([mandate({ id: '1' }), mandate({ id: '2' }), mandate({ id: '3' })]);
    const m = merge(s0.mandates, [
      ['1', 'Eins GmbH', 'ek', 'aktiv'],
      ['2', 'Zwei GmbH', 'ug', 'aktiv'],
      ['8', 'Acht GmbH', 'gmbh', 'aktiv'],
    ]);
    const s1 = value(applyMerge(s0, m, TODAY));
    expect(s1.mandates).toBe(m.mandates);
    expect(s1.generation).toBe(4);
    expect(s1.decisions).toBe(s0.decisions);
    expect(s1.logs).toHaveLength(3);
    expect(s1.logs[0]).toMatchObject({
      at: TODAY,
      kind: 'import-merge',
      data: { added: 1, changed: 2, unchanged: 0, vanished: 1, notRead: 0, legalFormChanges: 2 },
    });
    expect(s1.logs[1]!.data).toMatchObject({
      mandateId: '1',
      oldForm: 'gmbh',
      newForm: 'ek',
      oldCheckType: 'C',
      newCheckType: 'B',
      dutiesChanged: true,
    });
    expect(s1.logs[2]!.data).toMatchObject({ mandateId: '2', newForm: 'ug', dutiesChanged: false });
    expect(s0.logs).toHaveLength(0); // the input state is not touched
  });

  it("a full log is 'too-large' and nothing is applied", () => {
    const s0 = stateOf([mandate({ id: '1' })]);
    s0.logs = Array.from({ length: MAX_AUDIT_LOG }, () => ({
      at: TODAY,
      kind: 'x',
      text: 't',
    }));
    const m = merge(s0.mandates, [['1', 'Neu', 'gmbh', 'aktiv']]);
    expect(applyMerge(s0, m, TODAY)).toEqual({ ok: false, reason: 'too-large' });
    expect(s0.mandates[0]!.name).not.toBe('Neu');
  });

  it("refuses a merge made from another stand ('stale-state'), conflicts and a bad day", () => {
    const s0 = stateOf([mandate({ id: '1' })]);
    const m = merge(s0.mandates, [['1', 'Neu', 'gmbh', 'aktiv']]);
    const other = stateOf([mandate({ id: '1', riskGroupId: 'H-01' })]);
    expect(applyMerge(other, m, TODAY)).toEqual({ ok: false, reason: 'stale-state' });
    expect(applyMerge(s0, { ...m, conflicts: ['1'] }, TODAY)).toEqual({
      ok: false,
      reason: 'duplicate-id',
    });
    expect(applyMerge(s0, m, '2026-13-01')).toEqual({ ok: false, reason: 'bad-date' });
    expect(applyMerge(s0, { ...m, mandates: [] }, TODAY)).toEqual({
      ok: false,
      reason: 'bad-response',
    });
  });

  it('end to end with the store: save, import with a new name and legal form, merge, apply, save, load', async () => {
    const store = new MemoryStore();
    const s0 = randomState(rng(7), 12);
    s0.mandates = s0.mandates.map((m, i) => ({
      ...m,
      legalForm: i % 2 === 0 ? 'gmbh' : m.legalForm,
    }));
    const saved = value(await saveState(store, s0));
    const loaded = value(await loadState(store))!.state;
    const rows: Row[] = loaded.mandates.map((m, i): Row => {
      const ended = m.endedOn ?? undefined;
      return [
        m.id,
        i % 3 === 0 ? `Umbenannt ${i} GmbH` : m.name.replace(/[;"\n]/g, ''),
        i % 4 === 0 ? 'ug' : m.legalForm === 'gmbh' ? 'gmbh' : m.legalForm,
        m.active ? 'aktiv' : 'inaktiv',
        ...(ended ? [ended] : []),
      ] as Row;
    });
    const i = value(
      importMandates(csvOf(rows.map(rowText)), { forms: legalFormSet(loaded.legalFormBook) }),
    );
    expect(i.incomplete).toBe(false);
    const r = mergeImport(
      loaded.mandates,
      i,
      loaded.riskGroups,
      effectiveLegalForms(loaded.legalFormBook),
    );
    const applied = value(applyMerge(loaded, r, TODAY));
    expect(applied.generation).toBe(saved.generation);
    const info = value(await saveState(store, applied, { expectedGeneration: saved.generation }));
    expect(info.generation).toBe(saved.generation + 1);
    const again = value(await loadState(store))!.state;
    expect(again.mandates).toEqual(applied.mandates);
    expect(again.logs.length).toBeGreaterThan(loaded.logs.length);
    for (const before of loaded.mandates) {
      const after = again.mandates.find((m) => m.id === before.id)!;
      for (const f of GWG_MANDATE_FIELDS) expect(after[f]).toBe(before[f]);
    }
    expect(r.changed.length).toBeGreaterThan(0);
    // idempotent through the store as well
    const second = mergeImport(
      again.mandates,
      i,
      again.riskGroups,
      effectiveLegalForms(again.legalFormBook),
    );
    expect(second.changed).toEqual([]);
    expect(second.added).toEqual([]);
  });
});

describe('fuzz: 5000 merges keep every invariant', () => {
  it('no stored mandate is lost, gwg fields stay, every number is in exactly one bucket', () => {
    const total = {
      added: 0,
      changed: 0,
      vanished: 0,
      notRead: 0,
      unconfirmed: 0,
      invalid: 0,
      conflicts: 0,
      unchanged: 0,
    };
    const FORMS = ['gmbh', 'ug', 'ek', 'gbr', 'einzelunternehmen', 'fantasieform'];
    for (let n = 0; n < 5000; n++) {
      const rnd = rng(1000 + n);
      const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)]!;
      const pool = 3 + Math.floor(rnd() * 10);
      const idOf = (k: number) => String(10000 + k);

      // stored stand: a random subset, sometimes with a repeated number
      const stored: Mandate[] = [];
      for (let k = 0; k < pool; k++)
        if (rnd() < 0.6)
          stored.push({
            ...randomMandate(rnd, k, ['gmbh', 'ug', 'ek', 'einzelunternehmen']),
            name: `Name ${k}`,
          });
      if (stored.length > 0 && rnd() < 0.1) stored.push({ ...stored[0]!, name: 'Doppelt' });

      // import rows: random subset, with bad rows, duplicates, an unreadable row
      const rows: string[] = [];
      for (let k = 0; k < pool; k++) {
        const same = stored.find((m) => m.id === idOf(k));
        if (same && rnd() < 0.4) {
          // the source shows the stored mandate exactly as it is
          rows.push(
            rowText([
              same.id,
              same.name,
              same.legalForm,
              same.active ? 'aktiv' : 'inaktiv',
              same.endedOn ?? '',
            ]),
          );
        } else if (rnd() < 0.55) {
          const form = pick(FORMS);
          const status = rnd() < 0.08 ? 'vielleicht' : pick(['aktiv', 'inaktiv']);
          const ended =
            status === 'inaktiv' && rnd() < 0.6
              ? '2026-0' + (1 + Math.floor(rnd() * 9)) + '-15'
              : '';
          rows.push(
            rowText([idOf(k), `Name ${k}${rnd() < 0.5 ? ' neu' : ''}`, form, status, ended]),
          );
          if (rnd() < 0.08) rows.push(rowText([idOf(k), 'Zweitzeile', 'gmbh', 'aktiv']));
        }
      }
      if (rnd() < 0.1) rows.push(';Ohne Nummer;gmbh;aktiv;');
      const quoted = rnd() < 0.03;
      const text = csvOf(rows) + (quoted ? '\n99999;"offen;gmbh;aktiv;' : '');
      const imported = value(importMandates(text));
      const r = mergeImport(stored, imported, G);

      const storedIds = new Set(stored.map((m) => m.id));
      const resultIds = r.mandates.map((m) => m.id);
      // (1) no stored mandate is lost; numbers are unique (the repeated stored one stays twice, as stored)
      for (const id of storedIds) expect(resultIds).toContain(id);
      const repeated = stored.length - storedIds.size;
      expect(resultIds.length).toBe(storedIds.size + repeated + r.added.length);
      // (2) every accepted import mandate is in the result, unless it is invalid or a conflict
      for (const m of imported.mandates) {
        const known = resultIds.includes(m.id);
        const excused = r.invalid.some((x) => x.id === m.id) || r.conflicts.includes(m.id);
        expect(known || excused).toBe(true);
      }
      // (3) gwg fields of every stored mandate are untouched
      for (const s of stored) {
        const out = r.mandates.find((m) => m.id === s.id)!;
        for (const f of GWG_MANDATE_FIELDS) expect(out[f]).toBe(s[f]);
      }
      // (4) the buckets are disjoint and add up to every known number
      const b = buckets(r);
      for (const k of Object.keys(b) as (keyof typeof b)[]) total[k] += b[k].length;
      total.unchanged += r.unchanged;
      const all = [
        ...b.added,
        ...b.changed,
        ...b.vanished,
        ...b.notRead,
        ...b.unconfirmed,
        ...b.invalid,
        ...b.conflicts,
      ];
      const unchangedIds = r.unchanged;
      const known = new Set([...storedIds, ...imported.mandates.map((m) => m.id)]);
      expect(new Set(all).size).toBe(all.length);
      expect(all.length + unchangedIds).toBe(known.size);
      // (5) safety
      if (r.vanishedUnknown) expect(r.vanished).toEqual([]);
      if (imported.empty || imported.incomplete) expect(r.vanishedUnknown).toBe(true);
      const seen = new Set(imported.seenMandateIds);
      for (const m of r.vanished) expect(seen.has(m.id)).toBe(false);
      for (const m of r.notRead) expect(seen.has(m.id)).toBe(true);
      for (const m of [...r.vanished, ...r.notRead, ...r.unconfirmed])
        expect(r.mandates.find((x) => x.id === m.id)).toBe(m);
      // (6) the result is valid wherever it was changed
      for (const c of r.changed) {
        expect(r.mandates.find((m) => m.id === c.id)).toBeDefined();
        expect(c.fields.length).toBeGreaterThan(0);
      }
      // (7) idempotence and independence of the row order (not with a swallowed tail)
      if (storedIds.size === stored.length) {
        const again = mergeImport(r.mandates, imported, G);
        expect(again.changed).toEqual([]);
        expect(again.added).toEqual([]);
      }
      if (!quoted) {
        const shuffled = [...rows].sort(() => rnd() - 0.5);
        const other = mergeImport(stored, value(importMandates(csvOf(shuffled))), G);
        expect(JSON.stringify(other)).toBe(JSON.stringify(r));
      }
      expect(r.basedOn).toBe(mandatesFingerprint(stored));
    }
    // the fuzz really reaches every bucket
    for (const [k, v] of Object.entries(total)) expect([k, v > 0]).toEqual([k, true]);
  });
});
