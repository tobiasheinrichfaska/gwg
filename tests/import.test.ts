import {
  IMPORT_SEPARATORS,
  LEGAL_FORMS,
  LEGAL_FORM_ALIASES,
  MAX_IMPORT_CHARS,
  MAX_IMPORT_PERSON_ROWS,
  MAX_IMPORT_ROWS,
  PERSON_ROLE_ALIASES,
  detectSeparator,
  importMandates,
  legalFormKeyOf,
  mapMandateRow,
  mapPartyRow,
  mapPersonRow,
  mapWorkerResponse,
  parseBirthLoose,
  parseCsv,
  parseDateLoose,
  personRoleOf,
  type ImportResult,
  type PersonRole,
  type WorkerAddressee,
  type WorkerRelationship,
  type Result,
} from '../src/logic/index.ts';
import { fakeWorker, fetchAll, type FakeData } from './fakeWorker.ts';

const csv = (text: string, separator: ';' | ',' | '\t' = ';') => {
  const r = parseCsv(text, { separator });
  if (!r.ok) throw new Error(r.reason);
  return r.value;
};
const value = <T>(r: Result<T>): T => {
  if (!r.ok) throw new Error(r.reason);
  return r.value;
};

describe('parseCsv', () => {
  it('reads header and rows, with or without final line break', () => {
    const t = csv('a;b\n1;2\n3;4');
    expect(t.header).toEqual(['a', 'b']);
    expect(t.rows).toEqual([
      { line: 2, fields: ['1', '2'] },
      { line: 3, fields: ['3', '4'] },
    ]);
    expect(csv('a;b\r\n1;2\r\n').rows).toHaveLength(1);
  });
  it('handles quotes, doubled quotes, separators and line breaks inside fields', () => {
    const t = csv('a;b\n"x;y";"say ""hi"""\n"two\nlines";z\nlast;row\n');
    expect(t.rows[0]!.fields).toEqual(['x;y', 'say "hi"']);
    expect(t.rows[1]).toEqual({ line: 3, fields: ['two\nlines', 'z'] });
    expect(t.rows[2]).toEqual({ line: 5, fields: ['last', 'row'] });
  });
  it('removes a BOM and skips blank lines', () => {
    const t = csv('﻿a;b\n\n1;2\n');
    expect(t.header).toEqual(['a', 'b']);
    expect(t.rows).toEqual([{ line: 3, fields: ['1', '2'] }]);
  });
  it('takes the separator as a parameter', () => {
    expect(csv('a,b\n1,2', ',').rows[0]!.fields).toEqual(['1', '2']);
    expect(csv('a\tb\n1\t2', '\t').rows[0]!.fields).toEqual(['1', '2']);
    expect(csv('a;b\n1,2;3', ',').rejected).toEqual([{ line: 2, reason: 'bad-row-width' }]);
  });
  it('reports a wrong column count with the line, and keeps reading', () => {
    const t = csv('a;b\n1;2\n3\n4;5;6\n7;8');
    expect(t.rows.map((r) => r.line)).toEqual([2, 5]);
    expect(t.rejected).toEqual([
      { line: 3, reason: 'bad-row-width' },
      { line: 4, reason: 'bad-row-width' },
    ]);
  });
  it('reports a stray quote and resumes at the next line', () => {
    const t = csv('a;b\n1;x"y\n"ok"junk;2\n3;4');
    expect(t.rejected).toEqual([
      { line: 2, reason: 'bad-quote' },
      { line: 3, reason: 'bad-quote' },
    ]);
    expect(t.rows).toEqual([{ line: 4, fields: ['3', '4'] }]);
  });
  it('reports an open quote at its start line (the rest of the file belongs to it)', () => {
    const t = csv('a;b\n1;2\n3;"open\n5;6\n7;8');
    expect(t.rows).toEqual([{ line: 2, fields: ['1', '2'] }]);
    expect(t.rejected).toEqual([{ line: 3, reason: 'bad-quote', swallowedLines: 3 }]);
  });
  it('reports swallowedLines for every bad quote over several lines and keeps the line balance', () => {
    const lines = ['1;GV;"x;a;', '1;GV;Bauer;C;', '1;GV;Huber;D;', '1;GV;E"z;F;', '1;WB;Last;Z;'];
    const t = csv(['a;b;c;d;e', ...lines].join('\n'));
    expect(t.rows.map((r) => r.line)).toEqual([6]);
    expect(t.rejected).toEqual([{ line: 2, reason: 'bad-quote', swallowedLines: 4 }]);
    const text = (body: string[]) => ['a;b', ...body].join('\n');
    for (const body of [
      ['1;"x', '2;y', '3;z"q', '4;w', '5;"open', '6;a'],
      ['1;"x', '2;y"q', '3;z', 'a"b;c', '4;5'],
      ['1;2', '3;"a\nb"x', '4;5', '6;7;8', '9;a"b'],
    ]) {
      const r = csv(text(body));
      const counted = r.rows.length + r.rejected.reduce((n, x) => n + (x.swallowedLines ?? 1), 0);
      expect(counted).toBe(body.join('\n').split('\n').length);
    }
  });
  it('refuses a bad header, an unknown separator, empty text', () => {
    expect(parseCsv('a;a\n1;2', { separator: ';' })).toEqual({ ok: false, reason: 'bad-header' });
    expect(parseCsv('A;a \n1;2', { separator: ';' })).toEqual({ ok: false, reason: 'bad-header' });
    expect(parseCsv('a;\n1;2', { separator: ';' })).toEqual({ ok: false, reason: 'bad-header' });
    expect(parseCsv('', { separator: ';' })).toEqual({ ok: false, reason: 'bad-header' });
    expect(parseCsv('"a;b\n1;2', { separator: ';' })).toEqual({ ok: false, reason: 'bad-header' });
    expect(parseCsv('a|b\n1|2', { separator: '|' as ';' })).toEqual({
      ok: false,
      reason: 'bad-separator',
    });
  });
  it('stops with too-large instead of crashing', () => {
    expect(parseCsv('x'.repeat(MAX_IMPORT_CHARS + 1), { separator: ';' })).toEqual({
      ok: false,
      reason: 'too-large',
    });
    const many = 'a\n' + '1\n'.repeat(MAX_IMPORT_ROWS * 11);
    expect(parseCsv(many, { separator: ';' })).toEqual({ ok: false, reason: 'too-large' });
    expect(csv(`a;b\n${'x'.repeat(1001)};1`).rejected).toEqual([{ line: 2, reason: 'too-large' }]);
  });
});

describe('detectSeparator', () => {
  it('finds ; , and tab from the header line', () => {
    expect(detectSeparator('a;b;c\n1,2,3')).toBe(';');
    expect(detectSeparator('a,b,c\n1;2;3')).toBe(',');
    expect(detectSeparator('﻿a\tb\tc')).toBe('\t');
    expect(IMPORT_SEPARATORS).toHaveLength(3);
  });
  it('ignores separators inside quotes and refuses a tie or none', () => {
    expect(detectSeparator('"a;b;c",d,e')).toBe(',');
    expect(detectSeparator('a;b,c')).toBeNull();
    expect(detectSeparator('abc\n1;2')).toBeNull();
    expect(detectSeparator('')).toBeNull();
  });
});

describe('parseDateLoose', () => {
  it('accepts the three forms', () => {
    expect(value(parseDateLoose('31.12.2025'))).toBe('2025-12-31');
    expect(value(parseDateLoose('1.2.2025'))).toBe('2025-02-01');
    expect(value(parseDateLoose(' 2025-02-01 '))).toBe('2025-02-01');
    expect(value(parseDateLoose('29.02.2024'))).toBe('2024-02-29');
  });
  it('never guesses', () => {
    for (const bad of [
      '31.02.2025',
      '29.02.2025',
      '1.1.25',
      '01.01.99',
      '2025-1-5',
      '2025-13-01',
      '00.01.2025',
      '2025/01/01',
      '01.01.2025 10:00',
      '01.01.1800',
      '',
      'morgen',
    ]) {
      expect(parseDateLoose(bad)).toEqual({ ok: false, reason: 'bad-date' });
    }
  });
});

describe('parseBirthLoose', () => {
  it('accepts full and partial dates', () => {
    expect(value(parseBirthLoose('01.03.1980'))).toBe('1980-03-01');
    expect(value(parseBirthLoose('3.1980'))).toBe('1980-03');
    expect(value(parseBirthLoose('1980-03'))).toBe('1980-03');
    expect(value(parseBirthLoose('1980'))).toBe('1980');
  });
  it('rejects the rest', () => {
    for (const bad of [
      '80',
      '13.1980',
      '00.1980',
      '1980-13',
      '1700',
      '31.02.1980',
      '',
      '1980-03-1',
    ]) {
      expect(parseBirthLoose(bad)).toEqual({ ok: false, reason: 'bad-date' });
    }
  });
});

describe('alias tables', () => {
  it('every legal form key, label and alias finds its own key', () => {
    for (const f of LEGAL_FORMS) {
      for (const s of [f.key, f.label, ...(LEGAL_FORM_ALIASES[f.key] ?? [])]) {
        expect(legalFormKeyOf(s)).toBe(f.key);
      }
    }
    expect(Object.keys(LEGAL_FORM_ALIASES).every((k) => LEGAL_FORMS.some((f) => f.key === k))).toBe(
      true,
    );
  });
  it('resolves the spellings of the four forms added 2026-11-29', () => {
    const cases: Record<string, string[]> = {
      eg: ['eG', 'e.G.', 'Genossenschaft', 'Eingetragene Genossenschaft'],
      se: ['SE', 'Europäische Gesellschaft', 'Societas Europaea'],
      'gmbh-co-kg': [
        'GmbH & Co. KG',
        'GmbH&Co.KG',
        'GmbH u. Co. KG',
        'GmbH und Co. KG',
        'UG & Co. KG',
      ],
      'nicht-eingetragener-verein': [
        'Nicht eingetragener Verein',
        'Nichtrechtsfähiger Verein',
        'nicht rechtsfähiger Verein',
        'n.e.V.',
      ],
    };
    for (const [key, list] of Object.entries(cases)) {
      for (const s of list) expect(legalFormKeyOf(s)).toBe(key);
    }
    expect(legalFormKeyOf('e.V.')).toBe('verein');
    expect(legalFormKeyOf('KG')).toBe('kg');
  });
  it('no legal form spelling hits two forms', () => {
    const seen = new Map<string, string>();
    for (const f of LEGAL_FORMS) {
      for (const s of [f.key, f.label, ...(LEGAL_FORM_ALIASES[f.key] ?? [])]) {
        const n = s.normalize('NFC').toLowerCase().replace(/[\s.]/g, '');
        expect(seen.get(n) ?? f.key).toBe(f.key);
        seen.set(n, f.key);
      }
    }
  });
  it('every role spelling finds its own role', () => {
    for (const [role, list] of Object.entries(PERSON_ROLE_ALIASES)) {
      for (const s of [role, ...list]) expect(personRoleOf(s)).toBe(role as PersonRole);
    }
  });
  it('is tolerant for case and blanks but does not guess', () => {
    expect(legalFormKeyOf('  g m b h ')).toBe('gmbh');
    expect(legalFormKeyOf('E. K.')).toBe('ek');
    expect(legalFormKeyOf('GmbH & Co. KG')).toBe('gmbh-co-kg');
    expect(legalFormKeyOf('eG')).toBe('eg');
    expect(legalFormKeyOf('e.G.')).toBe('eg');
    expect(legalFormKeyOf('')).toBeNull();
    expect(legalFormKeyOf('constructor')).toBeNull();
    expect(personRoleOf('Kind')).toBeNull();
  });
});

const row = (over: Record<string, string> = {}) => ({
  Mandantennummer: '10001',
  Name: 'Muster GmbH',
  Rechtsform: 'GmbH',
  Status: 'aktiv',
  Mandatsende: '',
  ...over,
});

describe('mapMandateRow', () => {
  it('maps a row with the gwg defaults for what gwg keeps itself', () => {
    expect(value(mapMandateRow(row()))).toEqual({
      id: '10001',
      name: 'Muster GmbH',
      legalForm: 'gmbh',
      active: true,
      idStatus: 'leer',
      riskGroupId: null,
      riskReason: '',
      isPep: false,
      firstRequestOn: null,
      lastCheckOn: null,
      endedOn: null,
    });
  });
  it('reads an ended mandate and ignores column case', () => {
    const m = value(
      mapMandateRow({
        MANDANTENNUMMER: ' 10002 ',
        name: 'Beispiel e. K.',
        rechtsform: 'e. K.',
        STATUS: 'Inaktiv',
        mandatsende: '31.12.2024',
      }),
    );
    expect(m).toMatchObject({ id: '10002', legalForm: 'ek', active: false, endedOn: '2024-12-31' });
  });
  it('rejects, with a code, what it cannot read', () => {
    const code = (over: Record<string, string>) => {
      const r = mapMandateRow(row(over));
      return r.ok ? 'ok' : r.reason;
    };
    expect(code({ Rechtsform: 'Fantasia-Gesellschaft' })).toBe('unknown-legal-form');
    expect(code({ Rechtsform: '' })).toBe('unknown-legal-form');
    expect(code({ Status: 'vielleicht' })).toBe('bad-status');
    expect(code({ Status: '' })).toBe('bad-status');
    expect(code({ Mandatsende: '31.02.2024', Status: 'inaktiv' })).toBe('bad-date');
    expect(code({ Mandatsende: '31.12.2024' })).toBe('bad-end');
    expect(code({ Mandantennummer: ' ' })).toBe('bad-id');
    expect(code({ Name: 'Muster\nGmbH' })).toBe('bad-id');
    expect(code({})).toBe('ok');
  });
  it('uses a custom mapping table and validates optional columns', () => {
    const cols = {
      Nr: 'id',
      Firma: 'name',
      Form: 'legalForm',
      Aktiv: 'active',
      PEP: 'isPep',
      Status: 'idStatus',
    } as const;
    const r = {
      Nr: '7',
      Firma: 'Muster AG',
      Form: 'AG',
      Aktiv: 'ja',
      PEP: 'nein',
      Status: 'VOLLSTAENDIG',
    };
    expect(mapMandateRow(r, cols)).toEqual({ ok: false, reason: 'bad-status' }); // vollstaendig needs lastCheckOn
    expect(value(mapMandateRow({ ...r, Status: 'leer' }, cols))).toMatchObject({
      isPep: false,
      idStatus: 'leer',
    });
    expect(mapMandateRow({ ...r, PEP: '' }, cols)).toEqual({ ok: false, reason: 'bad-status' });
    expect(mapMandateRow({ ...r, Status: 'x' }, cols)).toEqual({ ok: false, reason: 'bad-status' });
  });
});

describe('mapPersonRow', () => {
  const p = (over: Record<string, string> = {}) => ({
    Mandantennummer: '10001',
    Rolle: 'Gesellschafter',
    Name: 'Beispiel',
    Vorname: 'Erika',
    Geburtsdatum: '03.1980',
    ...over,
  });
  it('maps a person with a partial birth date', () => {
    expect(value(mapPersonRow(p()))).toEqual({
      mandateId: '10001',
      role: 'gesellschafter',
      surname: 'Beispiel',
      firstname: 'Erika',
      birth: '1980-03',
    });
    expect(value(mapPersonRow(p({ Geburtsdatum: '', Rolle: 'wb', Vorname: '' })))).toMatchObject({
      role: 'wirtschaftlich-berechtigter',
      birth: null,
    });
  });
  it('rejects unknown roles, bad dates, empty names', () => {
    expect(mapPersonRow(p({ Rolle: 'Kind' }))).toEqual({ ok: false, reason: 'bad-role' });
    expect(mapPersonRow(p({ Geburtsdatum: '80' }))).toEqual({ ok: false, reason: 'bad-date' });
    expect(mapPersonRow(p({ Name: '' }))).toEqual({ ok: false, reason: 'bad-id' });
    expect(mapPersonRow(p({ Mandantennummer: '' }))).toEqual({ ok: false, reason: 'bad-id' });
  });
});

describe('mapPartyRow', () => {
  const p = (over: Record<string, string> = {}) => ({
    Mandantennummer: '10001',
    Rolle: 'Ehefrau',
    Name: 'Beispiel',
    Vorname: 'Erika',
    Geburtsdatum: '',
    ...over,
  });
  it('keeps an unknown role as raw text with role null, a core role with its role', () => {
    expect(value(mapPartyRow(p()))).toMatchObject({ roleText: 'Ehefrau', role: null });
    expect(value(mapPartyRow(p({ Rolle: ' Geschäftsführer ' })))).toMatchObject({
      roleText: 'Geschäftsführer',
      role: 'gesetzlicher-vertreter',
    });
    expect(value(mapPartyRow(p({ Rolle: 'Geschaeftsfuehrer' })))).toMatchObject({
      role: 'gesetzlicher-vertreter',
    });
  });
  it('rejects an empty or unusable role text and keeps the other checks', () => {
    expect(mapPartyRow(p({ Rolle: '' }))).toEqual({ ok: false, reason: 'bad-role' });
    expect(mapPartyRow(p({ Rolle: '---' }))).toEqual({ ok: false, reason: 'bad-role' });
    expect(mapPartyRow(p({ Rolle: 'a\u0001b' }))).toEqual({ ok: false, reason: 'bad-role' });
    expect(mapPartyRow(p({ Rolle: 'x'.repeat(300) }))).toEqual({ ok: false, reason: 'bad-role' });
    expect(mapPartyRow(p({ Name: '' }))).toEqual({ ok: false, reason: 'bad-id' });
    expect(mapPartyRow(p({ Geburtsdatum: '80' }))).toEqual({ ok: false, reason: 'bad-date' });
  });
});

describe('importMandates, limits and incomplete results', () => {
  const H = 'Mandantennummer;Name;Rechtsform;Status';
  it('limits the mandates CSV to MAX_IMPORT_ROWS, the persons CSV stays at the larger limit', () => {
    const rows = (n: number) => Array.from({ length: n }, (_, i) => `${i};A;GmbH;aktiv`);
    expect(importMandates([H, ...rows(MAX_IMPORT_ROWS + 1)].join('\n'))).toEqual({
      ok: false,
      reason: 'too-large',
    });
    expect(importMandates([H, ...rows(MAX_IMPORT_ROWS)].join('\n')).ok).toBe(true);
    const pers = [
      'Mandantennummer;Rolle;Name',
      ...Array(MAX_IMPORT_ROWS + 1).fill('1;Gesellschafter;X'),
    ];
    expect(importMandates(`${H}\n1;A;GmbH;aktiv`, { personsCsv: pers.join('\n') }).ok).toBe(true);
  });
  it('checks the size before guessing the separator', () => {
    expect(importMandates('x'.repeat(MAX_IMPORT_CHARS + 1))).toEqual({
      ok: false,
      reason: 'too-large',
    });
    expect(importMandates(H + '\n', { personsCsv: 'x'.repeat(MAX_IMPORT_CHARS + 1) })).toEqual({
      ok: false,
      reason: 'too-large',
    });
  });
  it('counts a repeated number in linear time', () => {
    const t = Date.now();
    const text = [H, ...Array(MAX_IMPORT_ROWS).fill('1;A;GmbH;aktiv')].join('\n');
    const r = value(importMandates(text));
    expect(r.duplicates[0]?.lines).toHaveLength(MAX_IMPORT_ROWS);
    expect(Date.now() - t).toBeLessThan(30_000);
  });
  it('reports how many lines an open quote swallowed and marks the result incomplete', () => {
    const r = value(
      importMandates([H, '1;"offen;GmbH;aktiv', '2;B;GmbH;aktiv', '3;C;GmbH;aktiv'].join('\n')),
    );
    expect(r.rejected).toEqual([
      { line: 2, reason: 'bad-quote', source: 'mandates', swallowedLines: 3 },
    ]);
    expect(r.incomplete).toBe(true);
    expect(r.empty).toBe(true);
    const single = value(importMandates([H, '1;A;GmbH;aktiv', '2;B"x;GmbH;aktiv'].join('\n')));
    expect(single.incomplete).toBe(true);
    expect(single.mandates).toHaveLength(1);
    expect(value(importMandates([H, '1;A;GmbH;aktiv'].join('\n'))).incomplete).toBe(false);
  });
  it('flags an empty result (header only)', () => {
    expect(value(importMandates(H + '\n')).empty).toBe(true);
  });
  it('keeps 0123 and 123 as different numbers', () => {
    const r = value(importMandates([H, '0123;A;GmbH;aktiv', '123;B;GmbH;aktiv'].join('\n')));
    expect(r.mandates.map((m) => m.id)).toEqual(['0123', '123']);
    expect(r.empty).toBe(false);
  });
});

describe('importMandates', () => {
  const mandates = [
    'Mandantennummer;Name;Rechtsform;Status;Mandatsende',
    '10001;Muster GmbH;GmbH;aktiv;',
    '10002;Beispiel e. K.;e.K.;aktiv;',
    '10003;Alt UG;UG (haftungsbeschränkt);inaktiv;30.06.2020',
    '10004;Doppel AG;AG;aktiv;',
    '10004;Doppel AG neu;AG;aktiv;',
    '10005;Seltsam;Fantasia-Gesellschaft;aktiv;',
    '10006;Kurz;GmbH',
    '10007;Fehler GmbH;GmbH;aktiv;31.02.2024',
  ].join('\r\n');
  const persons = [
    'Mandantennummer,Rolle,Name,Vorname,Geburtsdatum',
    '10001,Gesellschafter,Beispiel,Erika,1980',
    '10001,Geschäftsführer,Beispiel,Erika,05.03.1980',
    '10002,Betriebsinhaber,Mustermann,Max,',
    '10004,Gesellschafter,Doppel,Dora,1970',
    '10099,Gesellschafter,Fremd,Fritz,1970',
    '10001,Kind,Klein,Kim,2010',
  ].join('\n');

  it('takes over, rejects with line and code, reports duplicates, never overwrites', () => {
    const r = value(importMandates(mandates, { personsCsv: persons }));
    expect(r.mandates.map((m) => m.id)).toEqual(['10001', '10002', '10003']);
    expect(r.mandates[2]).toMatchObject({ active: false, endedOn: '2020-06-30', legalForm: 'ug' });
    expect(r.duplicates).toEqual([{ id: '10004', lines: [5, 6] }]);
    expect(r.rejected.filter((x) => x.source === 'mandates')).toEqual([
      { line: 7, reason: 'unknown-legal-form', source: 'mandates' },
      { line: 8, reason: 'bad-row-width', source: 'mandates' },
      { line: 9, reason: 'bad-date', source: 'mandates' },
    ]);
    expect(r.persons).toHaveLength(3);
    expect(r.persons[1]).toMatchObject({ role: 'gesetzlicher-vertreter', birth: '1980-03-05' });
    // Round 16: the unknown role 'Kind' (line 7) is no longer rejected as 'bad-role', it is a relation
    expect(r.rejected.filter((x) => x.source === 'persons')).toEqual([
      { line: 5, reason: 'duplicate-id', source: 'persons' },
      { line: 6, reason: 'unknown-mandate', source: 'persons' },
    ]);
    const kind = r.relations.find((x) => x.kind === 'Kind');
    expect(kind).toMatchObject({ role: null, to: r.mandateParties['10001'] });
    expect(r.parties[kind?.from ?? '']).toEqual({
      surname: 'Klein',
      firstname: 'Kim',
      birth: '2010',
    });
    expect(r.persons.map((x) => x.surname)).not.toContain('Klein'); // `persons` holds core roles only
  });
  it('keeps the unknown legal form as a clarification question', () => {
    const r = value(importMandates(mandates, { personsCsv: persons }));
    expect(r.legalFormQuestions).toEqual([
      { text: 'fantasia gesellschaft', count: 1, mandateIds: ['10005'] },
    ]);
  });
  it('accounts for every data row', () => {
    const r = value(importMandates(mandates, { personsCsv: persons }));
    const dupRows = r.duplicates.reduce((n, d) => n + d.lines.length, 0);
    expect(
      r.mandates.length + dupRows + r.rejected.filter((x) => x.source === 'mandates').length,
    ).toBe(8);
    const unknownRole = r.relations.filter((x) => x.role === null).length;
    expect(
      r.persons.length + unknownRole + r.rejected.filter((x) => x.source === 'persons').length,
    ).toBe(6);
  });
  it('works with tab and explicit separators and a custom mapping', () => {
    const tsv = 'Nr\tFirma\tForm\tAktiv\n1\tMuster GmbH\tGmbH\tja';
    const cols = { Nr: 'id', Firma: 'name', Form: 'legalForm', Aktiv: 'active' } as const;
    expect(value(importMandates(tsv, { mandateColumns: cols })).mandates).toHaveLength(1);
    expect(
      value(importMandates(tsv, { mandateColumns: cols, separator: '\t' })).mandates,
    ).toHaveLength(1);
    expect(importMandates(tsv, { mandateColumns: cols, separator: ';' })).toEqual({
      ok: false,
      reason: 'bad-header',
    });
  });
  it('refuses as a whole: missing required column, no separator, too large', () => {
    expect(importMandates('Mandantennummer;Name;Status\n1;A;aktiv')).toEqual({
      ok: false,
      reason: 'bad-header',
    });
    expect(importMandates('einspaltig\n1')).toEqual({ ok: false, reason: 'bad-separator' });
    expect(importMandates('x'.repeat(MAX_IMPORT_CHARS + 1), { separator: ';' })).toEqual({
      ok: false,
      reason: 'too-large',
    });
    expect(importMandates('', {})).toEqual({ ok: false, reason: 'bad-separator' });
    expect(
      importMandates('Mandantennummer;Name;Rechtsform;Status\n1;A;GmbH;aktiv', {
        personsCsv: 'x;y\n1;2',
      }),
    ).toEqual({ ok: false, reason: 'bad-header' });
  });
});

/* ------------------------------------------------------------ worker v1 */

const data = (): FakeData => ({
  legalForms: [
    { id: 'lf1', name: 'GmbH' },
    { id: 'lf2', name: 'Fantasia-Gesellschaft' },
  ],
  clients: [
    { number: 10001, name: 'Muster GmbH', status: 'active', legal_person_id: 'a1' },
    { number: '10002', name: 'Beispiel Erika', status: 'active', natural_person_id: 'p1' },
    {
      number: '10003',
      name: 'Alt GmbH',
      status: 'inactive',
      client_to: '2021-12-31',
      legal_person_id: 'a3',
    },
    {
      number: '10004',
      name: 'Seltsam Fantasia-Gesellschaft',
      status: 'active',
      legal_person_id: 'a4',
    },
  ],
  addressees: [
    { id: 'a1', current_legal_form_id: 'lf1' },
    { id: 'a3', current_legal_form_id: 'lf1' },
    { id: 'a4', current_legal_form_id: 'lf2' },
    { id: 'p1', current_surname: 'Beispiel', firstname: 'Erika', date_of_birth: '1980-03-05' },
    { id: 'p2', current_surname: 'Mustermann', firstname: 'Max', date_of_birth: '1975-11-30' },
    { id: 'a9', current_legal_form_id: 'lf1', name: 'Beteiligte GmbH' },
  ],
  relationships: [
    {
      name: 'Gesellschafter',
      abbreviation: 'GES',
      has_addressee_id: 'a1',
      is_addressee_id: 'p2',
      has_addressee_type: 'legal_person',
      is_addressee_type: 'natural_person',
    },
    {
      name: 'Gesetzlicher Vertreter des Unternehmens',
      has_addressee_id: 'p2',
      is_addressee_id: 'a1',
      has_addressee_type: 'natural_person',
      is_addressee_type: 'legal_person',
    },
    {
      name: 'Gesellschafter',
      has_addressee_id: 'a1',
      is_addressee_id: 'a9',
      has_addressee_type: 'legal_person',
      is_addressee_type: 'legal_person',
    },
    {
      name: 'Kind',
      has_addressee_id: 'p1',
      is_addressee_id: 'p2',
      has_addressee_type: 'natural_person',
      is_addressee_type: 'natural_person',
    },
  ],
});

const run = async (d: FakeData): Promise<Result<ImportResult>> => {
  const resp = await fetchAll(fakeWorker(d));
  if ('error' in resp) throw new Error(resp.error);
  return mapWorkerResponse(resp);
};

describe('worker interface v1 (test double, invented data)', () => {
  it('maps clients and persons into the same result shape', async () => {
    const r = value(await run(data()));
    expect(r.mandates.map((m) => [m.id, m.legalForm, m.active, m.endedOn])).toEqual([
      ['10001', 'gmbh', true, null],
      ['10002', 'natuerliche-person', true, null],
      ['10003', 'gmbh', false, '2021-12-31'],
    ]);
    expect(r.mandates[0]).toMatchObject({ idStatus: 'leer', riskGroupId: null, isPep: false });
    expect(r.persons).toEqual([
      {
        mandateId: '10001',
        role: 'gesellschafter',
        surname: 'Mustermann',
        firstname: 'Max',
        birth: '1975-11-30',
      },
      {
        mandateId: '10001',
        role: 'gesetzlicher-vertreter',
        surname: 'Mustermann',
        firstname: 'Max',
        birth: '1975-11-30',
      },
    ]);
    expect(r.duplicates).toEqual([]);
  });
  it('reports what it cannot take over, with codes', async () => {
    const r = value(await run(data()));
    // Round 16: a company as a party ('not-natural-person') and an unknown role ('bad-role') are relations now
    expect(r.rejected).toEqual([{ line: 4, reason: 'unknown-legal-form', source: 'worker' }]);
    expect(r.legalFormQuestions).toEqual([
      { text: 'fantasia gesellschaft', count: 1, mandateIds: ['10004'] },
    ]);
  });
  it('turns every relationship into a relation between parties, companies and unknown roles included', async () => {
    const r = value(await run(data()));
    const key = (id: string) => `datev:${id}`;
    expect(r.relations).toEqual([
      { from: key('p2'), to: key('a1'), kind: 'Gesellschafter', role: 'gesellschafter' },
      { from: key('a9'), to: key('a1'), kind: 'Gesellschafter', role: 'gesellschafter' },
      {
        from: key('p2'),
        to: key('a1'),
        kind: 'Gesetzlicher Vertreter des Unternehmens',
        role: 'gesetzlicher-vertreter',
      },
      { from: key('p1'), to: key('p2'), kind: 'Kind', role: null },
    ]);
    expect(r.parties[key('a9')]).toEqual({
      kind: 'gesellschaft',
      name: 'Beteiligte GmbH',
      legalForm: 'gmbh',
      registerNumber: null,
    });
    // the mandate itself is a party: a company, or a person for a natural person (SIMPLIFICATION: named like the addressee)
    expect(r.parties[key('a1')]).toMatchObject({ kind: 'gesellschaft', name: 'Muster GmbH' });
    expect(r.parties[key('p1')]).toEqual({
      surname: 'Beispiel',
      firstname: 'Erika',
      birth: '1980-03-05',
    });
    expect(r.mandateParties).toEqual({
      '10001': key('a1'),
      '10002': key('p1'),
      '10003': key('a3'),
    });
    expect(r.ambiguous).toEqual([]);
  });
  it('names a person-like mandate after the mandate when the addressee has no name', () => {
    const r = value(
      mapWorkerResponse({
        legalForms: [{ id: 'lf', name: 'Einzelunternehmen' }],
        failures: [],
        clients: [{ number: '1', name: 'Muster Max', status: 'active', legal_person_id: 'x' }],
        addressees: [{ id: 'x', current_legal_form_id: 'lf' }],
        relationships: [],
      }),
    );
    expect(r.parties['datev:x']).toEqual({ surname: 'Muster Max', firstname: '', birth: null });
  });
  it('reads the register number and the company name of a company addressee', () => {
    const r = value(
      mapWorkerResponse({
        legalForms: [{ id: 'lf', name: 'GmbH' }],
        failures: [],
        clients: [{ number: '1', name: 'A GmbH', status: 'active', legal_person_id: 'a' }],
        addressees: [
          { id: 'a', current_legal_form_id: 'lf' },
          {
            id: 'h',
            current_legal_form_id: 'lf',
            detail: { registration_number: 'HRB 1', registered_company_name: 'Halter GmbH' },
          },
        ],
        relationships: [
          {
            name: 'Gesellschafter',
            has_addressee_id: 'a',
            is_addressee_id: 'h',
            has_addressee_type: 'legal_person',
            is_addressee_type: 'legal_person',
          },
        ],
      }),
    );
    expect(r.parties['datev:h']).toEqual({
      kind: 'gesellschaft',
      name: 'Halter GmbH',
      legalForm: 'gmbh',
      registerNumber: 'HRB 1',
    });
    expect(r.relations).toEqual([
      { from: 'datev:h', to: 'datev:a', kind: 'Gesellschafter', role: 'gesellschafter' },
    ]);
  });
  it('still rejects an empty relationship text and a company without a name', () => {
    const base = {
      legalForms: [{ id: 'lf', name: 'GmbH' }],
      failures: [],
      clients: [{ number: '1', name: 'A GmbH', status: 'active' as const, legal_person_id: 'a' }],
    };
    const r = value(
      mapWorkerResponse({
        ...base,
        addressees: [
          { id: 'a', current_legal_form_id: 'lf' },
          { id: 'n', current_legal_form_id: 'lf' },
          { id: 'p', current_surname: 'Muster', firstname: 'Max' },
        ],
        relationships: [
          { name: '  ', has_addressee_id: 'a', is_addressee_id: 'p' },
          { name: 'Gesellschafter', has_addressee_id: 'a', is_addressee_id: 'n' },
        ],
      }),
    );
    expect(r.rejected).toEqual([
      { line: 1, reason: 'bad-role', source: 'worker' },
      { line: 2, reason: 'bad-id', source: 'worker' },
    ]);
    expect(r.relations).toEqual([]);
  });
  it('takes a relationship that hangs on a mandate only through another company', () => {
    const r = value(
      mapWorkerResponse({
        legalForms: [{ id: 'lf', name: 'GmbH' }],
        failures: [],
        clients: [{ number: '1', name: 'Holding GmbH', status: 'active', legal_person_id: 'h' }],
        addressees: [
          { id: 'h', current_legal_form_id: 'lf' },
          { id: 'v', current_legal_form_id: 'lf', name: 'Verwaltungs GmbH' },
          { id: 'e', current_surname: 'Beispiel', firstname: 'Erika' },
          { id: 'z', current_surname: 'Fremd', firstname: 'Fritz' },
        ],
        relationships: [
          {
            name: 'Gesellschafter',
            has_addressee_id: 'h',
            is_addressee_id: 'v',
            has_addressee_type: 'legal_person',
            is_addressee_type: 'legal_person',
          },
          {
            name: 'Gesellschafter',
            has_addressee_id: 'v',
            is_addressee_id: 'e',
            has_addressee_type: 'legal_person',
            is_addressee_type: 'natural_person',
          },
          {
            name: 'Ehemann',
            has_addressee_id: 'z',
            is_addressee_id: 'z2',
            has_addressee_type: 'natural_person',
            is_addressee_type: 'natural_person',
          },
        ],
      }),
    );
    expect(r.relations.map((x) => [x.from, x.to])).toEqual([
      ['datev:v', 'datev:h'],
      ['datev:e', 'datev:v'],
    ]);
    expect(r.rejected).toEqual([{ line: 3, reason: 'unknown-mandate', source: 'worker' }]);
  });
  it('does not guess the direction between two companies that are no client: kept, marked, never rejected', () => {
    const r = value(
      mapWorkerResponse({
        legalForms: [{ id: 'lf', name: 'GmbH' }],
        failures: [],
        clients: [{ number: '1', name: 'A GmbH', status: 'active', legal_person_id: 'a' }],
        addressees: [
          { id: 'a', current_legal_form_id: 'lf' },
          { id: 'b', current_legal_form_id: 'lf', name: 'B GmbH' },
          { id: 'c', current_legal_form_id: 'lf', name: 'C GmbH' },
        ],
        relationships: [
          { name: 'Gesellschafter', has_addressee_id: 'a', is_addressee_id: 'b' },
          { name: 'Gesellschafter', has_addressee_id: 'b', is_addressee_id: 'c' },
          { name: 'Prokurist', has_addressee_id: 'b', is_addressee_id: 'c' },
        ],
      }),
    );
    // round 18: the relation is no longer rejected (the ownership chain would tear silently); it stays with a marker
    expect(r.rejected).toEqual([]);
    expect(r.incomplete).toBe(false);
    expect(r.relations.map((x) => [x.from, x.to, x.kind, x.directionUnclear ?? false])).toEqual([
      ['datev:b', 'datev:a', 'Gesellschafter', false],
      ['datev:b', 'datev:c', 'Gesellschafter', true],
      ['datev:b', 'datev:c', 'Prokurist', false],
    ]);
  });
  it('does not take over fields beyond the recording duty', async () => {
    const d = data();
    (d.addressees[3] as unknown as Record<string, unknown>).tax_identification_number =
      '00000000000';
    (d.addressees[3] as unknown as Record<string, unknown>).identification_number = 'X123';
    const r = value(await run(d));
    expect(JSON.stringify(r)).not.toMatch(/00000000000|X123/);
  });
  it('retries a 406 and reports a persistent one', async () => {
    const ok2 = value(await run({ ...data(), flaky406: { a1: 2 } }));
    expect(ok2.mandates.map((m) => m.id)).toContain('10001');
    const api = fakeWorker({ ...data(), flaky406: { a1: 99 } });
    const resp = await fetchAll(api);
    if ('error' in resp) throw new Error(resp.error);
    expect(resp.failures).toContainEqual({ ref: 'addressee a1', status: 406 });
    const r = value(mapWorkerResponse(resp));
    expect(r.mandates.map((m) => m.id)).not.toContain('10001');
    expect(r.rejected).toContainEqual({
      line: 0,
      reason: 'fetch-failed',
      source: 'worker',
      ref: 'addressee a1',
      status: 406,
    });
    expect(r.rejected).toContainEqual({ line: 1, reason: 'fetch-failed', source: 'worker' });
  });
  it('does not read a 400 on a filter as "no relationships"', async () => {
    const resp = await fetchAll(fakeWorker({ ...data(), badFilter: ['a1'] }));
    if ('error' in resp) throw new Error(resp.error);
    const r = value(mapWorkerResponse(resp));
    expect(r.persons.filter((p) => p.mandateId === '10001')).toEqual([]);
    expect(
      r.rejected.filter((x) => x.reason === 'fetch-failed' && x.ref === 'relationships a1'),
    ).toHaveLength(2);
  });
  it('stops when DATEV is not reachable', async () => {
    const resp = await fetchAll(fakeWorker({ ...data(), datev: 'nicht erreichbar' }));
    expect(resp).toEqual({ error: 'datev-nicht-erreichbar' });
  });
  it('reports duplicate client numbers and takes over none of them', async () => {
    const d = data();
    d.clients.push({ number: 10001, name: 'Doppel', status: 'active', legal_person_id: 'a9' });
    const resp = await fetchAll(fakeWorker(d));
    if ('error' in resp) throw new Error(resp.error);
    const r = value(mapWorkerResponse(resp));
    expect(r.duplicates).toEqual([{ id: '10001', lines: [1, 5] }]);
    expect(r.mandates.map((m) => m.id)).not.toContain('10001');
    expect(r.persons.every((p) => p.mandateId !== '10001')).toBe(true);
    expect(r.rejected.filter((x) => x.reason === 'duplicate-id').map((x) => x.line)).toEqual([
      1, 3,
    ]);
  });
  it('reports a relationship that belongs to no client', () => {
    const r = value(
      mapWorkerResponse({
        clients: [],
        addressees: [],
        legalForms: [],
        failures: [],
        relationships: [{ name: 'Gesellschafter', has_addressee_id: 'x1', is_addressee_id: 'x2' }],
      }),
    );
    expect(r.rejected).toEqual([{ line: 1, reason: 'unknown-mandate', source: 'worker' }]);
  });
  it('bounds the persons a relationship fans out to over all clients of an addressee', () => {
    const n = 10;
    const per = MAX_IMPORT_PERSON_ROWS / n + 1; // n clients x per relationships > limit
    const rels: WorkerRelationship[] = [];
    const addressees: WorkerAddressee[] = [{ id: 'g', current_legal_form_id: 'lf' }];
    for (let i = 0; i < per; i++) {
      addressees.push({ id: `p${i}`, current_surname: `S${i}`, firstname: 'F' });
      rels.push({
        name: 'Gesellschafter',
        has_addressee_id: 'g',
        is_addressee_id: `p${i}`,
        has_addressee_type: 'legal_person',
        is_addressee_type: 'natural_person',
      });
    }
    const r = value(
      mapWorkerResponse({
        clients: Array.from({ length: n }, (_, i) => ({
          number: String(i + 1),
          name: `M${i}`,
          status: 'active',
          legal_person_id: 'g',
        })),
        addressees,
        relationships: rels,
        legalForms: [{ id: 'lf', name: 'GmbH' }],
        failures: [],
      }),
    );
    expect(r.persons).toHaveLength(MAX_IMPORT_PERSON_ROWS);
    expect(r.rejected.filter((x) => x.reason === 'too-large')).toHaveLength(1);
    expect(r.incomplete).toBe(true);
  });
  it('marks the result incomplete when a relationship names an addressee that was not loaded', () => {
    const r = value(
      mapWorkerResponse({
        clients: [{ number: '1', name: 'M', status: 'active', legal_person_id: 'g' }],
        addressees: [{ id: 'g', current_legal_form_id: 'lf' }],
        relationships: [
          {
            name: 'Gesellschafter',
            has_addressee_id: 'g',
            is_addressee_id: 'zz',
            has_addressee_type: 'legal_person',
            is_addressee_type: 'natural_person',
          },
        ],
        legalForms: [{ id: 'lf', name: 'GmbH' }],
        failures: [],
      }),
    );
    expect(r.rejected).toEqual([{ line: 1, reason: 'fetch-failed', source: 'worker' }]);
    expect(r.incomplete).toBe(true);
  });
  it('refuses a malformed response and an oversized one', () => {
    expect(mapWorkerResponse({} as never)).toEqual({ ok: false, reason: 'bad-response' });
    expect(
      mapWorkerResponse({
        clients: new Array(MAX_IMPORT_ROWS + 1).fill(null),
        addressees: [],
        relationships: [],
        legalForms: [],
        failures: [],
      }),
    ).toEqual({ ok: false, reason: 'too-large' });
  });
  it('rejects a client with both or no addressee id and a bad end date', () => {
    const base = {
      addressees: [{ id: 'x', current_legal_form_id: 'lf1' }],
      relationships: [],
      legalForms: [{ id: 'lf1', name: 'GmbH' }],
      failures: [],
    };
    const r = value(
      mapWorkerResponse({
        ...base,
        clients: [
          { number: 1, name: 'A GmbH', status: 'active' },
          {
            number: 2,
            name: 'B GmbH',
            status: 'active',
            legal_person_id: 'x',
            natural_person_id: 'x',
          },
          {
            number: 3,
            name: 'C GmbH',
            status: 'inactive',
            legal_person_id: 'x',
            client_to: '2021-12-31T00:00:00',
          },
          { number: 4, name: 'D GmbH', status: 'weg' as never, legal_person_id: 'x' },
        ],
      }),
    );
    expect(r.rejected.map((x) => x.reason)).toEqual([
      'bad-response',
      'bad-response',
      'bad-date',
      'bad-status',
    ]);
  });
  it('keeps the persons on every client that shares an addressee', () => {
    const base = {
      legalForms: [{ id: 'lf', name: 'GmbH' }],
      failures: [],
      addressees: [
        { id: 'x', current_legal_form_id: 'lf' },
        { id: 'p', current_surname: 'Muster', firstname: 'Max' },
      ],
      relationships: [
        {
          name: 'Gesellschafter',
          has_addressee_id: 'x',
          is_addressee_id: 'p',
          has_addressee_type: 'legal_person',
          is_addressee_type: 'natural_person',
        },
      ],
    };
    const c = (number: number, status: 'active' | 'inactive' = 'active') => ({
      number,
      name: `N${number} GmbH`,
      status,
      legal_person_id: 'x',
    });
    const both = value(mapWorkerResponse({ ...base, clients: [c(1), c(2)] }));
    expect(both.persons.map((p) => p.mandateId)).toEqual(['1', '2']);
    const second = value(
      mapWorkerResponse({ ...base, clients: [c(1), { ...c(2), status: 'x' as never }] }),
    );
    expect(second.persons.map((p) => p.mandateId)).toEqual(['1']);
    expect(second.rejected).toEqual([{ line: 2, reason: 'bad-status', source: 'worker' }]);
    const first = value(
      mapWorkerResponse({ ...base, clients: [{ ...c(1), status: 'x' as never }, c(2)] }),
    );
    expect(first.persons.map((p) => p.mandateId)).toEqual(['2']);
  });
  it('reports a repeated addressee id and uses neither entry', () => {
    const r = value(
      mapWorkerResponse({
        legalForms: [{ id: 'lf', name: 'GmbH' }],
        failures: [],
        clients: [{ number: 1, name: 'A GmbH', status: 'active', legal_person_id: 'x' }],
        addressees: [
          { id: 'x', current_legal_form_id: 'lf' },
          { id: 'p', current_surname: 'Erste', firstname: 'F' },
          { id: 'p', current_surname: 'Zweite', firstname: 'F' },
          { id: 'p', current_surname: 'Dritte', firstname: 'F' },
        ],
        relationships: [
          {
            name: 'Gesellschafter',
            has_addressee_id: 'x',
            is_addressee_id: 'p',
            has_addressee_type: 'legal_person',
            is_addressee_type: 'natural_person',
          },
        ],
      }),
    );
    expect(r.persons).toEqual([]);
    // line 1 = the relationship that needs the person, lines 2 to 4 = the three entries
    expect(r.rejected.map((x) => [x.line, x.reason])).toEqual([
      [1, 'duplicate-id'],
      [2, 'duplicate-id'],
      [3, 'duplicate-id'],
      [4, 'duplicate-id'],
    ]);
  });
  it('does not guess the role direction between two natural persons: kept, marked, never a person at the mandate', () => {
    const r = value(
      mapWorkerResponse({
        legalForms: [],
        failures: [],
        clients: [
          { number: 1, name: 'A', status: 'active', natural_person_id: 'p1' },
          { number: 2, name: 'B', status: 'active', natural_person_id: 'p2' },
        ],
        addressees: [
          { id: 'p1', current_surname: 'A' },
          { id: 'p2', current_surname: 'B' },
        ],
        relationships: [
          {
            name: 'Gesellschafter',
            has_addressee_id: 'p1',
            is_addressee_id: 'p2',
            has_addressee_type: 'natural_person',
            is_addressee_type: 'natural_person',
          },
        ],
      }),
    );
    expect(r.persons).toEqual([]);
    expect(r.rejected).toEqual([]);
    expect(r.relations).toEqual([
      {
        from: 'datev:p1',
        to: 'datev:p2',
        kind: 'Gesellschafter',
        role: 'gesellschafter',
        directionUnclear: true,
      },
    ]);
  });
  it('marks an empty worker answer and an answer with failed calls', () => {
    const empty = value(
      mapWorkerResponse({
        clients: [],
        addressees: [],
        relationships: [],
        legalForms: [],
        failures: [],
      }),
    );
    expect(empty).toMatchObject({ empty: true, incomplete: false });
    const failed = value(
      mapWorkerResponse({
        clients: [],
        addressees: [],
        relationships: [],
        legalForms: [],
        failures: [{ ref: 'relationships 1', status: 400 }],
      }),
    );
    expect(failed.incomplete).toBe(true);
    expect(failed.rejected[0]).toMatchObject({ status: 400, ref: 'relationships 1' });
  });
});
