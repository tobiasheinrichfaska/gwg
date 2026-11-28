import { LEGAL_FORMS } from './config.ts';
import { parseCsv } from './csv.ts';
import {
  fail,
  ok,
  type AppData,
  type IdStatus,
  type LogEntry,
  type Mandate,
  type Person,
  type PersonRole,
  type Reason,
  type Result,
} from './model.ts';
import { checkMandate } from './rules.ts';
import { isDateKey } from './time.ts';

export interface RejectedRow {
  /** 1-based record number in the file (the header is record 1). */
  line: number;
  reason: Reason;
  detail: string;
}

export interface ImportRows<T> {
  rows: T[];
  rejected: RejectedRow[];
}

/** Lower case, German umlauts transliterated, everything but letters/digits removed. */
function norm(s: string): string {
  return s
    .toLowerCase()
    .replaceAll('ä', 'ae')
    .replaceAll('ö', 'oe')
    .replaceAll('ü', 'ue')
    .replaceAll('ß', 'ss')
    .replace(/[^a-z0-9]/g, '');
}

type Columns = Map<string, number>;

/** Maps normalised header names to column indexes; null if a required column is missing or duplicated. */
function readHeader(header: readonly string[], required: readonly string[]): Columns | null {
  const cols: Columns = new Map();
  for (let i = 0; i < header.length; i++) {
    const key = norm(header[i] ?? '');
    if (cols.has(key)) return null;
    cols.set(key, i);
  }
  return required.every((r) => cols.has(r)) ? cols : null;
}

function cell(cols: Columns, row: readonly string[], key: string): string {
  const i = cols.get(key);
  return i === undefined ? '' : (row[i] ?? '').trim();
}

/** 'YYYY-MM-DD' or 'DD.MM.YYYY' -> 'YYYY-MM-DD'; '' -> null; anything else -> undefined. */
function parseDate(s: string): string | null | undefined {
  if (s === '') return null;
  let key = s;
  const de = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(s);
  if (de)
    key = `${de[3] ?? ''}-${(de[2] ?? '').padStart(2, '0')}-${(de[1] ?? '').padStart(2, '0')}`;
  return isDateKey(key) ? key : undefined;
}

/** Birth date, possibly partial: 'YYYY', 'MM.YYYY', 'YYYY-MM', plus the full forms. */
function parseBirth(s: string): string | null | undefined {
  if (s === '') return null;
  const month = (m: string): boolean => Number(m) >= 1 && Number(m) <= 12;
  if (/^\d{4}$/.test(s)) return s;
  const ym = /^(\d{4})-(\d{2})$/.exec(s);
  if (ym) return month(ym[2] ?? '') ? s : undefined;
  const my = /^(\d{1,2})\.(\d{4})$/.exec(s);
  if (my) return month(my[1] ?? '') ? `${my[2]}-${(my[1] ?? '').padStart(2, '0')}` : undefined;
  return parseDate(s);
}

/** ja/nein/1/0/true/false (also 'j', 'n', 'yes', 'no'); '' -> null; else undefined. */
function parseBool(s: string): boolean | null | undefined {
  if (s === '') return null;
  const v = norm(s);
  if (['ja', 'j', '1', 'true', 'yes', 'y', 'x'].includes(v)) return true;
  if (['nein', 'n', '0', 'false', 'no'].includes(v)) return false;
  return undefined;
}

const STATUS_WORDS: Record<string, IdStatus> = {
  leer: 'leer',
  unvollstaendig: 'unvollstaendig',
  vollstaendig: 'vollstaendig',
  eskalation: 'eskalation',
  gekuendigt: 'gekuendigt',
};

const ROLE_WORDS: Record<string, PersonRole> = {
  wirtschaftlichberechtigter: 'wirtschaftlich-berechtigter',
  wirtschaftlichberechtigte: 'wirtschaftlich-berechtigter',
  gesellschafter: 'gesellschafter',
  gesetzlichervertreter: 'gesetzlicher-vertreter',
  inhaber: 'inhaber',
  sonstige: 'sonstige',
};

function legalFormKey(s: string): string {
  const v = norm(s);
  const f = LEGAL_FORMS.find((x) => norm(x.key) === v || norm(x.label) === v);
  return f ? f.key : s; // unknown stays as typed: checkMandate reports 'unknown-legal-form'
}

function readTable<T>(
  text: string,
  required: readonly string[],
  build: (cols: Columns, row: string[], line: number, rows: T[]) => Result<T> | RejectedRow,
): Result<ImportRows<T>> {
  const parsed = parseCsv(text);
  if (!parsed.ok) return parsed;
  const [header, ...body] = parsed.value;
  if (!header) return fail('bad-csv');
  const cols = readHeader(header, required);
  if (!cols) return fail('bad-csv');
  const out: ImportRows<T> = { rows: [], rejected: [] };
  body.forEach((row, i) => {
    const line = i + 2;
    const r = build(cols, row, line, out.rows);
    if ('line' in r) out.rejected.push(r);
    else if (r.ok) out.rows.push(r.value);
    else out.rejected.push({ line, reason: r.reason, detail: 'row failed validation' });
  });
  return ok(out);
}

const rej = (line: number, reason: Reason, detail: string): RejectedRow => ({
  line,
  reason,
  detail,
});

/**
 * Mandates table. Columns (case-insensitive, umlaut-tolerant): Mandantennummer, Name, Rechtsform
 * (required), Aktiv, Identifizierungsstatus, LetztePruefung, Mandatsende, ErsteAnforderung,
 * Risikogruppe, PEP, Begruendung (optional). Empty optional cells yield: active true, status 'leer',
 * dates/group null, PEP false, reason ''. Unparseable Aktiv/PEP values reject with 'bad-status'.
 */
export function parseMandatesCsv(text: string): Result<ImportRows<Mandate>> {
  const seen = new Set<string>();
  return readTable<Mandate>(text, ['mandantennummer', 'name', 'rechtsform'], (cols, row, line) => {
    const c = (k: string): string => cell(cols, row, k);
    const id = c('mandantennummer');
    const active = parseBool(c('aktiv'));
    const pep = parseBool(c('pep'));
    if (active === undefined) return rej(line, 'bad-status', 'Aktiv is not ja/nein/1/0/true/false');
    if (pep === undefined) return rej(line, 'bad-status', 'PEP is not ja/nein/1/0/true/false');
    const statusRaw = c('identifizierungsstatus');
    const status = statusRaw === '' ? 'leer' : STATUS_WORDS[norm(statusRaw)];
    if (!status) return rej(line, 'bad-status', `unknown identification status "${statusRaw}"`);
    const dates: Record<string, string | null> = {};
    for (const k of ['letztepruefung', 'mandatsende', 'ersteanforderung']) {
      const d = parseDate(c(k));
      if (d === undefined) return rej(line, 'bad-date', `column ${k}: unrecognised date "${c(k)}"`);
      dates[k] = d;
    }
    const m: Mandate = {
      id,
      name: c('name'),
      legalForm: legalFormKey(c('rechtsform')),
      active: active ?? true,
      idStatus: status,
      riskGroupId: c('risikogruppe') || null,
      riskReason: c('begruendung'),
      isPep: pep ?? false,
      firstRequestOn: dates.ersteanforderung ?? null,
      lastCheckOn: dates.letztepruefung ?? null,
      endedOn: dates.mandatsende ?? null,
    };
    const checked = checkMandate(m);
    if (!checked.ok) return rej(line, checked.reason, `mandate "${id}" failed checkMandate`);
    if (seen.has(id)) return rej(line, 'bad-id', `duplicate mandate number "${id}" in file`);
    seen.add(id);
    return checked;
  });
}

/**
 * Persons table. Columns: Mandantennummer, Rolle, Name (required), Vorname, Geburtsdatum,
 * Geburtsort, Staatsangehoerigkeit (optional). Unknown roles become 'sonstige'. Ids are
 * `${mandateId}-${n}`, n counting accepted rows per mandate in file order.
 */
export function parsePersonsCsv(text: string): Result<ImportRows<Person>> {
  return readTable<Person>(text, ['mandantennummer', 'rolle', 'name'], (cols, row, line, rows) => {
    const c = (k: string): string => cell(cols, row, k);
    const mandateId = c('mandantennummer');
    if (mandateId === '') return rej(line, 'bad-id', 'Mandantennummer is empty');
    if (c('name') === '') return rej(line, 'bad-person', 'Name is empty');
    if (c('rolle') === '') return rej(line, 'bad-person', 'Rolle is empty');
    const birth = parseBirth(c('geburtsdatum'));
    if (birth === undefined)
      return rej(line, 'bad-date', `unrecognised birth date "${c('geburtsdatum')}"`);
    const n = rows.filter((p) => p.mandateId === mandateId).length + 1;
    return ok({
      id: `${mandateId}-${n}`,
      mandateId,
      role: ROLE_WORDS[norm(c('rolle'))] ?? 'sonstige',
      lastName: c('name'),
      firstName: c('vorname'),
      birth,
      birthPlace: c('geburtsort'),
      nationality: c('staatsangehoerigkeit'),
    });
  });
}

export interface Change<T> {
  before: T;
  after: T;
  /** Names of the properties that differ. */
  fields: string[];
}

export interface ImportPreview {
  newMandates: Mandate[];
  changedMandates: Change<Mandate>[];
  unchanged: number;
  /** In the current data but not in the file: only marked, never deleted. */
  missing: Mandate[];
  newPersons: Person[];
  changedPersons: Change<Person>[];
  /** Persons of mandates present in the persons file that the file no longer lists. */
  missingPersons: Person[];
}

function diff<T extends object>(a: T, b: T): string[] {
  return (Object.keys(a) as (keyof T)[]).filter((k) => a[k] !== b[k]).map(String);
}

/**
 * Merge rule: values the tool maintains itself (riskGroupId, riskReason, isPep, firstRequestOn)
 * are NOT overwritten by an empty/absent file value (null / '' / false). A non-empty file value
 * wins. The file therefore cannot clear a PEP flag or a risk group; that is done in the tool.
 * Everything else (name, legal form, active, status, dates) is DATEV-owned and taken from the file.
 */
function mergeMandate(current: Mandate, file: Mandate): Mandate {
  return {
    ...file,
    riskGroupId: file.riskGroupId ?? current.riskGroupId,
    riskReason: file.riskReason !== '' ? file.riskReason : current.riskReason,
    isPep: file.isPep || current.isPep,
    firstRequestOn: file.firstRequestOn ?? current.firstRequestOn,
  };
}

const personKey = (p: Person): string =>
  [p.mandateId, p.role, p.lastName, p.firstName].map((s) => s.trim().toLowerCase()).join('|');

/** Same idea for persons: an empty file value keeps what is stored (birth, place, nationality). */
function mergePerson(current: Person, file: Person): Person {
  return {
    ...current,
    birth: file.birth ?? current.birth,
    birthPlace: file.birthPlace !== '' ? file.birthPlace : current.birthPlace,
    nationality: file.nationality !== '' ? file.nationality : current.nationality,
  };
}

/**
 * Compares file contents with the stored data. Persons are matched by mandate + role + name
 * (the ids in the file are positional and unstable); matched persons keep their stored id, new ones
 * get the next free `${mandateId}-${n}`. `missingPersons` only covers mandates that appear in the
 * persons file, so importing mandates alone never flags every person as missing.
 */
export function previewImport(
  current: AppData,
  mandates: Mandate[],
  persons: Person[],
): ImportPreview {
  const byId = new Map(current.mandates.map((m) => [m.id, m]));
  const fileIds = new Set(mandates.map((m) => m.id));
  const preview: ImportPreview = {
    newMandates: [],
    changedMandates: [],
    unchanged: 0,
    missing: current.mandates.filter((m) => !fileIds.has(m.id)),
    newPersons: [],
    changedPersons: [],
    missingPersons: [],
  };
  for (const file of mandates) {
    const before = byId.get(file.id);
    if (!before) {
      preview.newMandates.push(file);
      continue;
    }
    const after = mergeMandate(before, file);
    const fields = diff(before, after);
    if (fields.length === 0) preview.unchanged++;
    else preview.changedMandates.push({ before, after, fields });
  }

  const stored = new Map(current.persons.map((p) => [personKey(p), p]));
  const usedIds = new Set(current.persons.map((p) => p.id));
  const matched = new Set<string>();
  for (const file of persons) {
    const before = stored.get(personKey(file));
    if (before && !matched.has(before.id)) {
      matched.add(before.id);
      const after = mergePerson(before, file);
      const fields = diff(before, after);
      if (fields.length > 0) preview.changedPersons.push({ before, after, fields });
      continue;
    }
    let n = 1;
    while (usedIds.has(`${file.mandateId}-${n}`)) n++;
    const person = { ...file, id: `${file.mandateId}-${n}` };
    usedIds.add(person.id);
    preview.newPersons.push(person);
  }
  const coveredMandates = new Set(persons.map((p) => p.mandateId));
  preview.missingPersons = current.persons.filter(
    (p) => coveredMandates.has(p.mandateId) && !matched.has(p.id),
  );
  return preview;
}

/**
 * Returns new data with new and changed rows applied. Missing mandates/persons stay untouched.
 * Appends one 'import' log entry with counts only (no personal data).
 */
export function applyImport(current: AppData, preview: ImportPreview, nowIso: string): AppData {
  const mandateEdits = new Map(preview.changedMandates.map((c) => [c.before.id, c.after]));
  const personEdits = new Map(preview.changedPersons.map((c) => [c.before.id, c.after]));
  const entry: LogEntry = {
    at: nowIso,
    mandateId: null,
    kind: 'import',
    text:
      `CSV import: mandates ${preview.newMandates.length} new, ${preview.changedMandates.length} changed, ` +
      `${preview.unchanged} unchanged, ${preview.missing.length} missing; ` +
      `persons ${preview.newPersons.length} new, ${preview.changedPersons.length} changed, ` +
      `${preview.missingPersons.length} missing`,
  };
  return {
    ...current,
    mandates: [...current.mandates.map((m) => mandateEdits.get(m.id) ?? m), ...preview.newMandates],
    persons: [...current.persons.map((p) => personEdits.get(p.id) ?? p), ...preview.newPersons],
    log: [...current.log, entry],
  };
}
