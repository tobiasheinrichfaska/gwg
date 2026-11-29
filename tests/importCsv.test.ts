import type { AppData } from '../src/logic/index.ts';
import { parseCsv, toCsv } from '../src/logic/csv.ts';
import {
  applyImport,
  parseMandatesCsv,
  parsePersonsCsv,
  previewImport,
} from '../src/logic/importCsv.ts';
import { mandate } from './helpers.ts';

const data = (over: Partial<AppData> = {}): AppData => ({
  version: 1,
  mandates: [],
  persons: [],
  groups: [],
  sanctionChecks: [],
  log: [],
  auditsClosed: {},
  ...over,
});

const MH =
  'Mandantennummer;Name;Rechtsform;Aktiv;Identifizierungsstatus;LetztePruefung;Mandatsende;ErsteAnforderung;Risikogruppe;PEP;Begruendung';

describe('parseCsv', () => {
  it('handles quotes, escapes, embedded newlines, BOM, CRLF and blank lines', () => {
    const r = parseCsv('﻿a;b\r\n"x;1";"he said ""hi"""\r\n\r\n"two\nlines";z\r\n');
    expect(r).toEqual({
      ok: true,
      value: [
        ['a', 'b'],
        ['x;1', 'he said "hi"'],
        ['two\nlines', 'z'],
      ],
    });
  });
  it('detects comma and tab, prefers semicolon', () => {
    expect(parseCsv('a,b\n1,2')).toEqual({
      ok: true,
      value: [
        ['a', 'b'],
        ['1', '2'],
      ],
    });
    expect(parseCsv('a\tb\n1\t2')).toEqual({
      ok: true,
      value: [
        ['a', 'b'],
        ['1', '2'],
      ],
    });
    expect(parseCsv('a;b,c\n1;2,3')).toEqual({
      ok: true,
      value: [
        ['a', 'b,c'],
        ['1', '2,3'],
      ],
    });
  });
  it('fails on unterminated quote, ragged rows, stray quotes', () => {
    expect(parseCsv('a;b\n"x;1')).toEqual({ ok: false, reason: 'bad-csv' });
    expect(parseCsv('a;b\n1')).toEqual({ ok: false, reason: 'bad-csv' });
    expect(parseCsv('a;b\nx"y;1')).toEqual({ ok: false, reason: 'bad-csv' });
    expect(parseCsv('a;b\n"x"y;1')).toEqual({ ok: false, reason: 'bad-csv' });
  });
});

describe('toCsv', () => {
  it('quotes when needed and round-trips', () => {
    const rows = [['a;b', 'c"d', 'e\nf', 'plain']];
    const text = toCsv(rows);
    expect(parseCsv(text)).toEqual({ ok: true, value: rows });
  });
  it('neutralises formula injection', () => {
    expect(toCsv([['=1+1', '+3', '-2', '@SUM(A1)', 'ok']])).toBe("'=1+1;'+3;'-2;'@SUM(A1);ok\r\n");
  });
});

describe('parseMandatesCsv', () => {
  it('parses a full row, German words and date formats', () => {
    const r = parseMandatesCsv(
      `${MH}\n10001;Muster GmbH;GmbH;ja;vollständig;15.01.2026;;2026-02-01;M-01;nein;Grund\n10002;Beispiel e.K.;ek;0;gekündigt;;31.12.2025;;;1;`,
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.rejected).toEqual([]);
    expect(r.value.rows[0]).toMatchObject({
      id: '10001',
      legalForm: 'gmbh',
      active: true,
      idStatus: 'vollstaendig',
      lastCheckOn: '2026-01-15',
      firstRequestOn: '2026-02-01',
      riskGroupId: 'M-01',
      riskReason: 'Grund',
    });
    expect(r.value.rows[1]).toMatchObject({
      legalForm: 'ek',
      active: false,
      idStatus: 'gekuendigt',
      endedOn: '2025-12-31',
      isPep: true,
    });
  });
  it('accepts case-insensitive headers, optional columns and legal form labels', () => {
    const r = parseMandatesCsv(
      'MANDANTENNUMMER,name,rechtsform\n1,Muster UG,UG (haftungsbeschränkt)',
    );
    expect(r.ok && r.value.rows[0]).toMatchObject({
      legalForm: 'ug',
      active: true,
      idStatus: 'leer',
    });
  });
  it('rejects bad rows with line, reason and detail; keeps good ones', () => {
    const r = parseMandatesCsv(
      `${MH}\n1;Muster GmbH;gmbh;;;;;;;;\n2;X;nonsense;;;;;;;;\n3;Y;gmbh;;;31.02.2026;;;;;\n4;Z;gmbh;vielleicht;;;;;;;\n5;W;gmbh;;kaputt;;;;;;\n1;Dup;gmbh;;;;;;;;\n;Nameless;gmbh;;;;;;;;`,
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.rows.map((m) => m.id)).toEqual(['1']);
    expect(r.value.rejected.map((x) => [x.line, x.reason])).toEqual([
      [3, 'unknown-legal-form'],
      [4, 'bad-date'],
      [5, 'bad-status'],
      [6, 'bad-status'],
      [7, 'bad-id'],
      [8, 'bad-id'],
    ]);
    expect(r.value.rejected.every((x) => x.detail.length > 0)).toBe(true);
  });
  it('fails on bad header or bad csv', () => {
    expect(parseMandatesCsv('Name;Rechtsform\nA;gmbh')).toEqual({ ok: false, reason: 'bad-csv' });
    expect(parseMandatesCsv('')).toEqual({ ok: false, reason: 'bad-csv' });
    expect(parseMandatesCsv('Mandantennummer;Name;Rechtsform\n"1;A')).toEqual({
      ok: false,
      reason: 'bad-csv',
    });
  });
});

describe('parsePersonsCsv', () => {
  const PH = 'Mandantennummer;Rolle;Name;Vorname;Geburtsdatum;Geburtsort;Staatsangehoerigkeit';
  it('parses roles, partial birth dates and generates ids per mandate', () => {
    const r = parsePersonsCsv(
      `${PH}\n10001;Wirtschaftlich Berechtigter;Muster;Max;1970;Berlin;DE\n10001;Gesetzlicher Vertreter;Beispiel;Erika;03.1980;;\n10002;Beirat;Probe;Paul;1990-05;;\n10001;Inhaber;Test;Tina;07.08.1985;;`,
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.rows.map((p) => [p.id, p.role, p.birth])).toEqual([
      ['10001-1', 'wirtschaftlich-berechtigter', '1970'],
      ['10001-2', 'gesetzlicher-vertreter', '1980-03'],
      ['10002-1', 'sonstige', '1990-05'],
      ['10001-3', 'inhaber', '1985-08-07'],
    ]);
  });
  it('rejects bad rows', () => {
    const r = parsePersonsCsv(
      `${PH}\n1;Inhaber;;Max;;;\n1;Inhaber;A;B;13.2020;;\n;Inhaber;A;;;;\n1;Inhaber;Ok;;;;`,
    );
    expect(r.ok && r.value.rejected.map((x) => [x.line, x.reason])).toEqual([
      [2, 'bad-person'],
      [3, 'bad-date'],
      [4, 'bad-id'],
    ]);
    expect(r.ok && r.value.rows).toHaveLength(1);
  });
});

describe('previewImport / applyImport', () => {
  it('classifies new, changed, unchanged and missing; never deletes', () => {
    const cur = data({
      mandates: [
        mandate({ id: '1', name: 'Alt GmbH' }),
        mandate({ id: '2' }),
        mandate({ id: '3', name: 'Fehlt GmbH' }),
      ],
    });
    const p = previewImport(
      cur,
      [mandate({ id: '1', name: 'Neu GmbH' }), mandate({ id: '2' }), mandate({ id: '4' })],
      [],
    );
    expect(p.newMandates.map((m) => m.id)).toEqual(['4']);
    expect(p.changedMandates[0]!.fields).toEqual(['name']);
    expect(p.unchanged).toBe(1);
    expect(p.missing.map((m) => m.id)).toEqual(['3']);
    const out = applyImport(cur, p, '2026-11-28T10:00:00Z');
    expect(out.mandates.map((m) => [m.id, m.name])).toEqual([
      ['1', 'Neu GmbH'],
      ['2', 'Muster GmbH'],
      ['3', 'Fehlt GmbH'],
      ['4', 'Muster GmbH'],
    ]);
    expect(cur.mandates[0]!.name).toBe('Alt GmbH');
    expect(out.log).toHaveLength(1);
    expect(out.log[0]).toMatchObject({
      kind: 'import',
      mandateId: null,
      at: '2026-11-28T10:00:00Z',
    });
    expect(out.log[0]!.text).not.toContain('GmbH');
  });

  it('does not overwrite tool-maintained fields with empty file values', () => {
    const cur = data({
      mandates: [
        mandate({
          riskGroupId: 'H-01',
          riskReason: 'because',
          isPep: true,
          firstRequestOn: '2026-03-01',
        }),
      ],
    });
    const file = mandate({
      riskGroupId: null,
      riskReason: '',
      isPep: false,
      firstRequestOn: null,
      name: 'Muster AG',
    });
    const p = previewImport(cur, [file], []);
    expect(p.changedMandates[0]!.fields).toEqual(['name']);
    expect(p.changedMandates[0]!.after).toMatchObject({
      riskGroupId: 'H-01',
      riskReason: 'because',
      isPep: true,
      firstRequestOn: '2026-03-01',
    });
    const p2 = previewImport(
      cur,
      [mandate({ riskGroupId: 'N-01', firstRequestOn: '2026-04-01' })],
      [],
    );
    expect(p2.changedMandates[0]!.fields).toEqual(['riskGroupId', 'firstRequestOn']);
  });

  it('matches persons by mandate, role and name; marks missing persons only for covered mandates', () => {
    const base = parsePersonsCsv(
      'Mandantennummer;Rolle;Name;Vorname;Geburtsdatum\n1;Inhaber;Muster;Max;1970\n1;Gesellschafter;Beispiel;Eva;1980\n2;Inhaber;Probe;Paul;1990',
    );
    if (!base.ok) throw new Error('fixture');
    const cur = data({ persons: base.value.rows });
    const file = parsePersonsCsv(
      'Mandantennummer;Rolle;Name;Vorname;Geburtsdatum;Geburtsort\n1;Inhaber;Muster;Max;1970;Berlin\n1;Inhaber;Neu;Nina;;',
    );
    if (!file.ok) throw new Error('fixture');
    const p = previewImport(cur, [], file.value.rows);
    expect(p.changedPersons.map((c) => [c.after.id, c.fields])).toEqual([['1-1', ['birthPlace']]]);
    expect(p.newPersons.map((x) => x.id)).toEqual(['1-3']);
    expect(p.missingPersons.map((x) => x.id)).toEqual(['1-2']);
    const out = applyImport(cur, p, '2026-11-28T10:00:00Z');
    expect(out.persons.map((x) => x.id)).toEqual(['1-1', '1-2', '2-1', '1-3']);
    expect(out.persons[0]!.birthPlace).toBe('Berlin');
  });
});
