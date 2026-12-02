import {
  DEFAULT_MANDATE_COLUMNS,
  DEFAULT_PERSON_COLUMNS,
  DEFAULT_RISK_GROUPS,
  IMPORT_BOOLEAN_ALIASES,
  IMPORT_SEPARATORS,
  MAX_FIELD_LENGTH,
  MAX_IMPORT_CHARS,
  MAX_IMPORT_COLUMNS,
  MAX_IMPORT_PERSON_ROWS,
  MAX_IMPORT_ROWS,
  MAX_KIND_LENGTH,
  MAX_LEGAL_FORM_QUESTION_EXAMPLES,
  MAX_PERSON_KEY_LENGTH,
  PERSON_LIKE_LEGAL_FORMS,
  PERSON_ROLE_ALIASES,
  WORKER_NATURAL_PERSON_LEGAL_FORM,
  WORKER_NATURAL_PERSON_TYPES,
  type Separator,
} from './config.ts';
import { BUILTIN_LEGAL_FORM_SET, normalizeFormAlias, type LegalFormSet } from './legalforms.ts';
import { checkMandate } from './rules.ts';
import {
  fail,
  ok,
  type DateKey,
  type IdStatus,
  type Mandate,
  type Person,
  type PersonRole,
  type Reason,
  type Result,
  type RiskGroup,
} from './model.ts';
// relations.ts imports `personRoleOf` from this file: a cycle of function declarations only, nothing runs at load time.
import {
  buildPartyKeys,
  coreRoleOf,
  normalizeKind,
  type PartyIdentity,
  type PartyKey,
  type PartySource,
  type Relation,
} from './relations.ts';
import { normalizeName, type PartialDate } from './sanctions.ts';
import { isDateKey } from './time.ts';

/* ---------------------------------------------------------------- CSV reader */

export interface CsvRejected {
  /** 1-based line of the file where the record starts. */
  line: number;
  reason: Reason;
  /** Bad record over several lines (line breaks inside quotes): how many lines of the file it swallowed, its start line included. */
  swallowedLines?: number;
}

export interface CsvTable {
  header: string[];
  /** Readable rows with the same number of fields as the header. */
  rows: { line: number; fields: string[] }[];
  /** Records that could not be read; never dropped silently. */
  rejected: CsvRejected[];
}

const BOM = '﻿';
const stripBom = (t: string) => (t.startsWith(BOM) ? t.slice(1) : t);
const isSeparator = (s: unknown): s is Separator =>
  (IMPORT_SEPARATORS as readonly unknown[]).includes(s);

interface RawRecord {
  line: number;
  fields: string[];
  bad: boolean;
  swallowedLines?: number;
}

/** Splits text into records (RFC 4180: quotes, doubled quotes, line breaks inside quotes; CRLF, LF, lone CR). */
function tokenize(text: string, sep: Separator): Result<RawRecord[]> {
  const out: RawRecord[] = [];
  const n = text.length;
  let i = 0;
  let line = 1;
  const isEol = (c: string | undefined) => c === '\n' || c === '\r';
  const skipToEol = () => {
    while (i < n && !isEol(text[i])) i++;
  };
  while (i < n) {
    if (out.length > MAX_IMPORT_ROWS + MAX_IMPORT_PERSON_ROWS) return fail('too-large');
    const startLine = line;
    const fields: string[] = [];
    let bad = false;
    let sawQuote = false;
    let swallowedLines: number | undefined;
    for (;;) {
      let field = '';
      let more = false;
      if (text[i] === '"') {
        sawQuote = true;
        i++;
        let closed = false;
        while (i < n) {
          const d = text[i];
          if (d === '"') {
            if (text[i + 1] === '"') {
              field += '"';
              i += 2;
              continue;
            }
            i++;
            closed = true;
            break;
          }
          if (d === '\n') line++;
          field += d;
          i++;
        }
        if (!closed) {
          bad = true; // open quote: swallows the rest of the file, reported at its start line
          swallowedLines = field.replace(/(\r\n|\r|\n)$/, '').split(/\r\n|\r|\n/).length;
        } else if (i < n && text[i] === sep) {
          more = true;
          i++;
        } else if (i < n && !isEol(text[i])) {
          bad = true; // text after the closing quote
          skipToEol();
        }
      } else {
        const start = i;
        while (i < n && text[i] !== sep && !isEol(text[i]) && text[i] !== '"') i++;
        field = text.slice(start, i);
        if (i < n && text[i] === '"') {
          bad = true; // quote inside an unquoted field
          skipToEol();
        } else if (i < n && text[i] === sep) {
          more = true;
          i++;
        }
      }
      fields.push(field);
      if (!more) break;
    }
    // a bad record that reaches over several physical lines (line breaks inside its quotes) swallowed them
    if (bad && swallowedLines === undefined && line > startLine)
      swallowedLines = line - startLine + 1;
    if (i < n && isEol(text[i])) {
      if (text[i] === '\r' && text[i + 1] === '\n') i++;
      i++;
      line++;
    }
    const blank = fields.length === 1 && fields[0] === '' && !bad && !sawQuote;
    if (!blank)
      out.push({
        line: startLine,
        fields,
        bad,
        ...(swallowedLines !== undefined && { swallowedLines }),
      });
  }
  return ok(out);
}

/** Guesses the separator from the header line (outside quotes): the one that occurs most; null if none or a tie. */
export function detectSeparator(text: string): Separator | null {
  const t = stripBom(text);
  const counts = new Map<Separator, number>(IMPORT_SEPARATORS.map((s) => [s, 0]));
  let inQuote = false;
  let content = false;
  for (let i = 0; i < t.length; i++) {
    const c = t.charAt(i);
    if (c === '"') {
      inQuote = !inQuote;
      content = true;
    } else if (!inQuote && (c === '\n' || c === '\r')) {
      if (content) break; // end of the header line (blank lines before it are skipped)
    } else {
      content = true;
      if (!inQuote && isSeparator(c)) counts.set(c, (counts.get(c) ?? 0) + 1);
    }
  }
  let best: Separator | null = null;
  let bestCount = 0;
  let tie = false;
  for (const [s, c] of counts) {
    if (c > bestCount) {
      best = s;
      bestCount = c;
      tie = false;
    } else if (c === bestCount && c > 0) tie = true;
  }
  return tie ? null : best;
}

/** Strict CSV reader. Unreadable records land in `rejected`; limits and a bad header are errors (never a crash). */
export function parseCsv(
  text: string,
  options: {
    separator: Separator;
    /** Most data rows; default MAX_IMPORT_PERSON_ROWS. */ maxRows?: number;
  },
): Result<CsvTable> {
  if (typeof text !== 'string') return fail('bad-header');
  if (!isSeparator(options?.separator)) return fail('bad-separator');
  if (text.length > MAX_IMPORT_CHARS) return fail('too-large');
  const tok = tokenize(stripBom(text), options.separator);
  if (!tok.ok) return tok;
  const [head, ...body] = tok.value;
  if (!head || head.bad) return fail('bad-header');
  if (head.fields.length > MAX_IMPORT_COLUMNS) return fail('too-large');
  const header = head.fields.map((f) => f.trim());
  const seen = new Set<string>();
  for (const h of header) {
    const k = normalizeColumn(h);
    if (k === '' || seen.has(k)) return fail('bad-header');
    seen.add(k);
  }
  if (body.length > (options.maxRows ?? MAX_IMPORT_PERSON_ROWS)) return fail('too-large');
  const rows: CsvTable['rows'] = [];
  const rejected: CsvRejected[] = [];
  for (const r of body) {
    if (r.bad)
      rejected.push({
        line: r.line,
        reason: 'bad-quote',
        ...(r.swallowedLines !== undefined && { swallowedLines: r.swallowedLines }),
      });
    else if (r.fields.length !== header.length)
      rejected.push({ line: r.line, reason: 'bad-row-width' });
    else if (r.fields.some((f) => f.length > MAX_FIELD_LENGTH))
      rejected.push({ line: r.line, reason: 'too-large' });
    else rows.push({ line: r.line, fields: r.fields });
  }
  return ok({ header, rows, rejected });
}

/* ---------------------------------------------------------------- dates */

const pad2 = (s: string) => s.padStart(2, '0');

/** 'DD.MM.YYYY', 'D.M.YYYY' or 'YYYY-MM-DD' -> DateKey; only real calendar days; never guesses (no 2-digit years). */
export function parseDateLoose(text: string): Result<DateKey> {
  if (typeof text !== 'string') return fail('bad-date');
  const s = text.trim();
  let key: string | null = null;
  const de = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(s);
  if (de) key = `${de[3]}-${pad2(de[2] ?? '')}-${pad2(de[1] ?? '')}`;
  else if (/^\d{4}-\d{2}-\d{2}$/.test(s)) key = s;
  return key !== null && isDateKey(key) ? ok(key) : fail('bad-date');
}

/** Birth date of a person: a full date, 'MM.YYYY' / 'YYYY-MM' or 'YYYY' (-> PartialDate format). */
export function parseBirthLoose(text: string): Result<PartialDate & string> {
  if (typeof text !== 'string') return fail('bad-date');
  const s = text.trim();
  const full = parseDateLoose(s);
  if (full.ok) return full;
  const year = /^(\d{4})$/.exec(s);
  const monthYear = /^(\d{1,2})\.(\d{4})$/.exec(s);
  const isoMonth = /^(\d{4})-(\d{2})$/.exec(s);
  let y: string;
  let m: string | null = null;
  if (year) y = year[1] ?? '';
  else if (monthYear) [y, m] = [monthYear[2] ?? '', pad2(monthYear[1] ?? '')];
  else if (isoMonth) [y, m] = [isoMonth[1] ?? '', isoMonth[2] ?? ''];
  else return fail('bad-date');
  if (Number(y) < 1900 || Number(y) > 2200) return fail('bad-date');
  if (m !== null && (Number(m) < 1 || Number(m) > 12)) return fail('bad-date');
  return ok(m === null ? y : `${y}-${m}`);
}

/* ---------------------------------------------------------------- row mapping */

export type MandateColumns = Readonly<Record<string, keyof Mandate>>;
export type PersonColumns = Readonly<Record<string, keyof Person>>;
export type Row = Readonly<Record<string, string | undefined>>;

/** Column names compare without case and surrounding/repeated blanks. */
export const normalizeColumn = (s: string): string =>
  s.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();

const normalizeAlias = normalizeFormAlias;

function aliasIndex<K extends string>(
  table: Readonly<Record<K, readonly string[]>>,
): Map<string, K | null> {
  const index = new Map<string, K | null>();
  for (const [key, spellings] of Object.entries(table) as [K, readonly string[]][]) {
    for (const sp of [key, ...spellings]) {
      const n = normalizeAlias(sp);
      // A spelling that belongs to two keys is ambiguous: null = refuse.
      index.set(n, index.has(n) && index.get(n) !== key ? null : key);
    }
  }
  return index;
}

const roleIndex = aliasIndex(PERSON_ROLE_ALIASES);

/** Legal form key for a spelling, or null (never guessed). */
export function legalFormKeyOf(text: string): string | null {
  return BUILTIN_LEGAL_FORM_SET.keyOf(text);
}

/** Person role for a spelling, or null. */
export function personRoleOf(text: string): PersonRole | null {
  return roleIndex.get(normalizeAlias(String(text))) ?? null;
}

function boolOf(text: string): boolean | null {
  const t = text.trim().toLowerCase();
  if ((IMPORT_BOOLEAN_ALIASES.true as readonly string[]).includes(t)) return true;
  if ((IMPORT_BOOLEAN_ALIASES.false as readonly string[]).includes(t)) return false;
  return null;
}

// eslint-disable-next-line no-control-regex
const hasControl = (s: string) => /[\u0000-\u001f\u007f]/.test(s);

/** Values by target field; a field is present only if its column is in the row. */
function pick<F extends string>(row: Row, columns: Readonly<Record<string, F>>): Map<F, string> {
  const byName = new Map<string, string>();
  for (const [k, v] of Object.entries(row)) byName.set(normalizeColumn(k), v ?? '');
  const out = new Map<F, string>();
  for (const [col, field] of Object.entries(columns)) {
    const v = byName.get(normalizeColumn(col));
    if (v !== undefined) out.set(field, v);
  }
  return out;
}

function optionalDate(raw: Map<string, string>, field: string): Result<DateKey | null> {
  const v = (raw.get(field) ?? '').trim();
  if (v === '') return ok(null);
  return parseDateLoose(v);
}

/** One CSV row -> `Mandate` (then `checkMandate`). Fields gwg keeps itself start with their defaults. */
export function mapMandateRow(
  row: Row,
  columns: MandateColumns = DEFAULT_MANDATE_COLUMNS,
  groups: readonly RiskGroup[] = DEFAULT_RISK_GROUPS,
  forms: LegalFormSet = BUILTIN_LEGAL_FORM_SET,
): Result<Mandate> {
  const raw = pick(row, columns);
  const text = (f: keyof Mandate) => (raw.get(f) ?? '').trim();
  const id = text('id');
  const name = text('name');
  if (id === '' || name === '' || hasControl(id) || hasControl(name)) return fail('bad-id');
  const legalForm = forms.keyOf(text('legalForm'));
  if (legalForm === null) return fail('unknown-legal-form');
  const active = boolOf(text('active'));
  if (active === null) return fail('bad-status');
  let isPep = false;
  if (raw.has('isPep')) {
    const p = boolOf(text('isPep'));
    if (p === null) return fail('bad-status');
    isPep = p;
  }
  const first = optionalDate(raw, 'firstRequestOn');
  const last = optionalDate(raw, 'lastCheckOn');
  const ended = optionalDate(raw, 'endedOn');
  if (!first.ok || !last.ok || !ended.ok) return fail('bad-date');
  const riskGroup = text('riskGroupId');
  const m: Mandate = {
    id,
    name,
    legalForm,
    active,
    idStatus: raw.has('idStatus') ? (text('idStatus').toLowerCase() as IdStatus) : 'leer',
    riskGroupId: riskGroup === '' ? null : riskGroup,
    riskReason: text('riskReason'),
    isPep,
    firstRequestOn: first.value,
    lastCheckOn: last.value,
    endedOn: ended.value,
  };
  return checkMandate(m, groups, forms.forms);
}

/**
 * Role or relation text of a source (CSV cell, worker `name`/`abbreviation`): trimmed, or null when empty, with a
 * control character, empty after normalization or longer than `MAX_KIND_LENGTH` (such a text could never be decided).
 */
export function relationText(raw: unknown): string | null {
  const t = typeof raw === 'string' ? raw.trim() : '';
  if (t === '' || hasControl(t)) return null;
  const nk = normalizeKind(t);
  return nk === '' || nk.length > MAX_KIND_LENGTH ? null : t;
}

/** A person row of the CSV with its role text kept raw (also an unknown role: it becomes a relation). */
export interface PartyRow {
  mandateId: string;
  /** Raw role text, trimmed; becomes `Relation.kind`. */
  roleText: string;
  /** Core role the text stands for (`coreRoleOf`), null = unknown role (clarification list). */
  role: PersonRole | null;
  surname: string;
  firstname: string;
  birth: PartialDate;
}

/** Fields of a person row without the role decision. `bad-role` only for an empty or unusable role text. */
function readPartyRow(
  row: Row,
  columns: PersonColumns,
  strict: boolean,
): Result<Omit<PartyRow, 'role'>> {
  const raw = pick(row, columns);
  const text = (f: keyof Person) => (raw.get(f) ?? '').trim();
  const mandateId = text('mandateId');
  const surname = text('surname');
  const firstname = text('firstname');
  if (mandateId === '' || surname === '') return fail('bad-id');
  if (hasControl(mandateId) || hasControl(surname) || hasControl(firstname)) return fail('bad-id');
  const roleText = relationText(raw.get('role'));
  if (roleText === null || (strict && personRoleOf(roleText) === null)) return fail('bad-role');
  let birth: PartialDate = null;
  if (text('birth') !== '') {
    const b = parseBirthLoose(text('birth'));
    if (!b.ok) return fail(b.reason);
    birth = b.value;
  }
  return ok({ mandateId, roleText, surname, firstname, birth });
}

/**
 * One CSV row -> `PartyRow`: like `mapPersonRow`, but an UNKNOWN role is kept (raw text, `role` null) so that it can go
 * to the clarification list. An empty or unusable role text is still `bad-role`.
 */
export function mapPartyRow(
  row: Row,
  columns: PersonColumns = DEFAULT_PERSON_COLUMNS,
): Result<PartyRow> {
  const r = readPartyRow(row, columns, false);
  if (!r.ok) return r;
  return ok({ ...r.value, role: coreRoleOf(r.value.roleText) });
}

/**
 * One CSV row -> `Person` (STRICT: the role must be on the fixed list, else `bad-role`; the birth date may be partial or
 * empty = unknown). `importMandates` uses `mapPartyRow` instead; this one stays for callers that want core roles only.
 */
export function mapPersonRow(
  row: Row,
  columns: PersonColumns = DEFAULT_PERSON_COLUMNS,
): Result<Person> {
  const r = readPartyRow(row, columns, true);
  if (!r.ok) return r;
  const role = personRoleOf(r.value.roleText);
  if (role === null) return fail('bad-role');
  const { mandateId, surname, firstname, birth } = r.value;
  return ok({ mandateId, role, surname, firstname, birth });
}

/* ---------------------------------------------------------------- import result */

export type ImportSource = 'mandates' | 'persons' | 'worker';

export interface ImportRejected {
  /** 1-based file line (CSV) or 1-based position in the list (worker); 0 = not tied to a row. */
  line: number;
  reason: Reason;
  source: ImportSource;
  /** Worker only: what could not be fetched (an id, no personal data). */
  ref?: string;
  /** Worker only: HTTP status of the failed call. */
  status?: number;
  /** CSV only, `bad-quote` over several lines: lines of the file swallowed from `line` on (start line included). */
  swallowedLines?: number;
}

export interface ImportDuplicate {
  /** Mandate number that appears more than once; NONE of the rows is taken over. */
  id: string;
  lines: number[];
}

/** An unknown legal form text, aggregated: the user can assign it to a form (or create one) later. */
export interface LegalFormQuestion {
  /** Normalized text (`normalizeName`); empty = the source gave no legal form at all. 'kennung:<id>' = a worker form id missing in the catalog. */
  text: string;
  /** How many source records carry it (mandate rows and company parties; exact). */
  count: number;
  /** Mandate numbers concerned, at most `MAX_LEGAL_FORM_QUESTION_EXAMPLES` (examples, not the full list). */
  mandateIds: string[];
}

/**
 * A party that comes from a source row the import REJECTED (bad role text, unknown mandate number, unknown legal form of
 * a mandate that is not a pending party, duplicate mandate number, ...). It has a usable name, so it must not drop out of
 * the sanctions screening unseen: `clarify` lists it as `notScreened` with the reason 'zeile-abgelehnt'; the row has to be
 * corrected in the source and imported again. Birth date and legal form are only what the row carried.
 */
export interface UnscreenedParty {
  /** 1-based file line (CSV) or 1-based position in the list (worker) of the rejected row. */
  line: number;
  source: ImportSource;
  /** Why the row was rejected (the code of the matching `rejected`/`duplicates` entry). */
  reason: Reason;
  identity: PartyIdentity;
}

export interface ImportResult {
  mandates: Mandate[];
  /**
   * Natural persons with a CORE role at a mandate. Kept for compatibility, now REDUNDANT: it is derived from the
   * accepted core-role relations in `relations` (a person that holds a core role directly at the mandate) and is
   * going to be dropped once the screens read `relations`. Unknown roles and companies are only in `relations`.
   */
  persons: Person[];
  rejected: ImportRejected[];
  duplicates: ImportDuplicate[];
  /** true = nothing was taken over (0 mandates): the caller must not read this as "all mandates are gone". */
  empty: boolean;
  /**
   * true = part of the source was not read (bad quote in a CSV, failed worker calls, a client whose addressee could not be
   * read ('bad-id' with `ref` = mandate number), person limit reached): the result is not the whole stand.
   */
  incomplete: boolean;
  /**
   * Every PARTY of the clarification list: persons AND companies, the mandates themselves included, by party key
   * (null-prototype object). Worker: 'datev:<addressee id>'; CSV: persons by `buildPartyKeys`, mandates 'mandat:<number>'.
   * SIMPLIFICATION: a mandate is a company unless its legal form is in `PERSON_LIKE_LEGAL_FORMS`; then it is a person
   * named like the mandate (worker: the addressee's own name when it has one).
   */
  parties: Record<PartyKey, PartyIdentity>;
  /**
   * Mandate number -> party key of the mandate itself (start of `naturalPersonsBehind`). EVERY accepted mandate has one:
   * 'mandat:<number>' (CSV, and the worker when its addressee is unusable: name and legal form of the mandate), or
   * 'datev:<addressee id>'.
   */
  mandateParties: Record<string, PartyKey>;
  /**
   * Mandates rejected only because their legal form is unknown, as a PARTY (a company with `legalForm` null): number ->
   * party key. They are screened provisionally (`clarify` passes them as `provisionalParties`) and the persons of their
   * rows hang on them as open relations, although the mandate itself stays out of `mandates` (its review duties are
   * unclear until the legal form question is answered, `legalFormQuestions`). Not listed here: a number that occurs
   * twice among the unknown rows or also as an accepted mandate (those rows are in `unscreened`).
   */
  pendingMandateParties: Record<string, PartyKey>;
  /** Parties of rejected rows with a usable name, never silent: see `UnscreenedParty`. Sorted by source, then line. */
  unscreened: UnscreenedParty[];
  /**
   * Relations for `resolveRelations`: `from` holds the role at `to` (ASSUMED direction, unchecked against the real
   * worker); `kind` = raw DATEV or CSV text; `role` = core role or null (unknown: the clarification list decides).
   * One entry per distinct (from, to, text), never per mandate.
   */
  relations: Relation[];
  /** Party keys that stand for more than one source record (`buildPartyKeys`): pass to `resolveRelations`; their relations stay open. Sorted. */
  ambiguous: PartyKey[];
  /** Unknown legal forms, aggregated (the mandate rows stay rejected as 'unknown-legal-form', their mandate is a pending party). Most frequent first. */
  legalFormQuestions: LegalFormQuestion[];
  /**
   * EVERY mandate number the source showed in a mandate row or client, taken over or not (rejected row, unknown legal
   * form, duplicate, bad date ...): trimmed, without a control character, unique, sorted. `mergeImport` needs it: a
   * stored mandate whose number is here but not in `mandates` was SEEN and not read (not "vanished").
   */
  seenMandateIds: string[];
  /**
   * Mandate rows or clients whose number could NOT be read (empty or unusable number, a row the CSV layer rejected: bad
   * quote, width, oversized field). While this is above 0 the stand cannot prove that a mandate vanished.
   */
  unreadMandateRows: number;
}

interface Candidate<T> {
  line: number;
  value: T;
}

const newRecord = <T>(): Record<string, T> => Object.create(null) as Record<string, T>;

/** Collects unknown legal form texts: exact counts, a bounded list of example mandate numbers. */
function makeQuestions() {
  const map = new Map<string, { count: number; ids: Set<string> }>();
  return {
    add(raw: string, mandateIds: Iterable<string>) {
      const text = normalizeName(raw);
      const q = map.get(text) ?? { count: 0, ids: new Set<string>() };
      q.count += 1;
      for (const id of mandateIds) {
        if (q.ids.size >= MAX_LEGAL_FORM_QUESTION_EXAMPLES) break;
        q.ids.add(id);
      }
      map.set(text, q);
    },
    list(): LegalFormQuestion[] {
      return [...map]
        .map(([text, q]) => ({ text, count: q.count, mandateIds: [...q.ids] }))
        .sort((x, y) => y.count - x.count || (x.text < y.text ? -1 : x.text > y.text ? 1 : 0));
    },
  };
}

/** Party identity of a mandate itself (SIMPLIFICATION, see `ImportResult.parties`). */
export function mandateIdentity(m: Mandate): PartyIdentity {
  return PERSON_LIKE_LEGAL_FORMS.includes(m.legalForm)
    ? { surname: m.name, firstname: '', birth: null }
    : { kind: 'gesellschaft', name: m.name, legalForm: m.legalForm, registerNumber: null };
}

interface Assembled<P extends { mandateId: string }> {
  mandates: Mandate[];
  /** Rows whose mandate was taken over (or is pending: see `extraKnown`). */
  accepted: Candidate<P>[];
  duplicates: ImportDuplicate[];
  /** Mandate rows that were left out because their number appears more than once. */
  duplicateMandates: Candidate<Mandate>[];
  /** Rows that were rejected here, with the reason. */
  rejectedRows: { candidate: Candidate<P>; reason: Reason }[];
}

/**
 * Shared head of both import ways: duplicates are reported and left out, rows need an accepted mandate (or a number in
 * `extraKnown`: a pending mandate, see `ImportResult.pendingMandateParties`).
 */
function assemble<P extends { mandateId: string }>(
  mandateCands: readonly Candidate<Mandate>[],
  rowCands: readonly Candidate<P>[],
  rejected: ImportRejected[],
  source: ImportSource,
  extraKnown: ReadonlySet<string> = new Set(),
): Assembled<P> {
  const lines = new Map<string, number[]>();
  for (const c of mandateCands) {
    const ls = lines.get(c.value.id);
    if (ls) ls.push(c.line);
    else lines.set(c.value.id, [c.line]);
  }
  const duplicates: ImportDuplicate[] = [];
  const dupIds = new Set<string>();
  for (const [id, ls] of lines) {
    if (ls.length > 1) {
      duplicates.push({ id, lines: ls });
      dupIds.add(id);
    }
  }
  const mandates = mandateCands.filter((c) => !dupIds.has(c.value.id)).map((c) => c.value);
  const duplicateMandates = mandateCands.filter((c) => dupIds.has(c.value.id));
  const known = new Set(mandates.map((m) => m.id));
  const accepted: Candidate<P>[] = [];
  const rejectedRows: Assembled<P>['rejectedRows'] = [];
  for (const c of rowCands) {
    if (known.has(c.value.mandateId) || extraKnown.has(c.value.mandateId)) accepted.push(c);
    else {
      const reason = dupIds.has(c.value.mandateId) ? 'duplicate-id' : 'unknown-mandate';
      rejected.push({ line: c.line, reason, source });
      rejectedRows.push({ candidate: c, reason });
    }
  }
  return { mandates, accepted, duplicates, duplicateMandates, rejectedRows };
}

/** Shared tail: sorts the rejections, sets the flags. */
function finish(
  base: { mandates: Mandate[]; duplicates: ImportDuplicate[] },
  rejected: ImportRejected[],
  extra: Pick<
    ImportResult,
    | 'persons'
    | 'parties'
    | 'mandateParties'
    | 'pendingMandateParties'
    | 'unscreened'
    | 'relations'
    | 'ambiguous'
    | 'legalFormQuestions'
    | 'seenMandateIds'
    | 'unreadMandateRows'
  >,
): ImportResult {
  const rank: Record<ImportSource, number> = { mandates: 0, persons: 1, worker: 2 };
  rejected.sort((a, b) => rank[a.source] - rank[b.source] || a.line - b.line); // stable: same line keeps its order
  extra.unscreened.sort((a, b) => rank[a.source] - rank[b.source] || a.line - b.line);
  const incomplete = rejected.some(
    (r) =>
      r.reason === 'bad-quote' ||
      (r.source === 'worker' &&
        (r.reason === 'fetch-failed' ||
          r.reason === 'too-large' ||
          (r.reason === 'bad-id' && r.ref !== undefined))), // an addressee that could not be read
  );
  return {
    mandates: base.mandates,
    rejected,
    duplicates: base.duplicates,
    empty: base.mandates.length === 0,
    incomplete,
    ...extra,
  };
}

const relationKey = (r: Relation) => JSON.stringify([r.from, r.to, normalizeKind(r.kind)]);

/* ---------------------------------------------------------------- CSV import */

export interface ImportOptions {
  /** Default: detected from the header line (a tie or no separator = error 'bad-separator'). */
  separator?: Separator | 'auto';
  mandateColumns?: MandateColumns;
  personColumns?: PersonColumns;
  /** Second file with the persons of the mandates. */
  personsCsv?: string;
  groups?: readonly RiskGroup[];
  /** Legal forms and spellings (default: the built-in ones; with own forms pass `legalFormSet(book)`). */
  forms?: LegalFormSet;
}

const REQUIRED_MANDATE: readonly (keyof Mandate)[] = ['id', 'name', 'legalForm', 'active'];
const REQUIRED_PERSON: readonly (keyof Person)[] = ['mandateId', 'role', 'surname'];

function readTable(
  text: string,
  sep: Separator | 'auto' | undefined,
  columns: Readonly<Record<string, string>>,
  required: readonly string[],
  maxRows: number,
): Result<CsvTable> {
  if (typeof text === 'string' && text.length > MAX_IMPORT_CHARS) return fail('too-large'); // before the separator guess
  let s: Separator | null;
  if (sep === undefined || sep === 'auto')
    s = typeof text === 'string' ? detectSeparator(text) : null;
  else s = sep;
  if (s === null) return fail('bad-separator');
  const t = parseCsv(text, { separator: s, maxRows });
  if (!t.ok) return t;
  const present = new Set(t.value.header.map(normalizeColumn));
  for (const f of required) {
    const has = Object.entries(columns).some(
      ([col, field]) => field === f && present.has(normalizeColumn(col)),
    );
    if (!has) return fail('bad-header');
  }
  return t;
}

function mapTable<T>(
  table: CsvTable,
  source: ImportSource,
  rejected: ImportRejected[],
  map: (row: Row) => Result<T>,
  onReject?: (row: Row, line: number, reason: Reason) => void,
): Candidate<T>[] {
  for (const r of table.rejected) rejected.push({ ...r, source });
  const out: Candidate<T>[] = [];
  for (const r of table.rows) {
    const row: Record<string, string> = {};
    table.header.forEach((h, i) => (row[h] = r.fields[i] ?? ''));
    const res = map(row);
    if (res.ok) out.push({ line: r.line, value: res.value });
    else {
      rejected.push({ line: r.line, reason: res.reason, source });
      onReject?.(row, r.line, res.reason);
    }
  }
  return out;
}

/** A name from a rejected row: control characters become blanks (so it can still be screened), blanks collapse. */
const cleanName = (s: unknown): string =>
  typeof s === 'string'
    ? s
        // eslint-disable-next-line no-control-regex
        .replace(/[\u0000-\u001f\u007f]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
    : '';

/** Identity of the person in a REJECTED person row (any reason): the name is enough; a bad birth date counts as unknown. */
function looseRowPerson(row: Row, columns: PersonColumns): PartyIdentity | null {
  const raw = pick(row, columns);
  const surname = cleanName(raw.get('surname'));
  const firstname = cleanName(raw.get('firstname'));
  if (surname === '' && firstname === '') return null;
  const b = parseBirthLoose(raw.get('birth') ?? '');
  return { surname, firstname, birth: b.ok ? b.value : null };
}

/** Identity of the mandate in a REJECTED mandate row: its name (a company, or a person for a person-like form). */
function looseRowMandate(
  row: Row,
  columns: MandateColumns,
  forms: LegalFormSet,
): PartyIdentity | null {
  const raw = pick(row, columns);
  const name = cleanName(raw.get('name'));
  if (name === '') return null;
  const legalForm = forms.keyOf(raw.get('legalForm') ?? '');
  return legalForm !== null && PERSON_LIKE_LEGAL_FORMS.includes(legalForm)
    ? { surname: name, firstname: '', birth: null }
    : { kind: 'gesellschaft', name, legalForm, registerNumber: null };
}

/**
 * Reads a mandates CSV (and optionally a persons CSV). Every row ends up taken over or in `rejected`/`duplicates`.
 * Person rows with an UNKNOWN role (spouse, child, ...) are not rejected: they become a relation person -> mandate
 * (`role` null, `kind` = the raw text) for the clarification list; only an empty or unusable role text is `bad-role`.
 * A mandate row with an unknown legal form stays rejected ('unknown-legal-form') and is also counted in
 * `legalFormQuestions`. Person keys: `buildPartyKeys` with ONE record per (mandate number, surname, first name, birth
 * date) as `recordId`; two different people with identical such fields cannot be told apart in a CSV and count as one
 * person (the same person with several role rows is the intended case); a person with only a year of birth who appears
 * in two mandates is ambiguous (`ambiguous`), a complete birth date makes the key mandate-independent.
 */
export function importMandates(csvText: string, options: ImportOptions = {}): Result<ImportResult> {
  const mCols = options.mandateColumns ?? DEFAULT_MANDATE_COLUMNS;
  const pCols = options.personColumns ?? DEFAULT_PERSON_COLUMNS;
  const mt = readTable(csvText, options.separator, mCols, REQUIRED_MANDATE, MAX_IMPORT_ROWS);
  if (!mt.ok) return mt;
  let pt: CsvTable | null = null;
  if (options.personsCsv !== undefined) {
    const r = readTable(
      options.personsCsv,
      options.separator,
      pCols,
      REQUIRED_PERSON,
      MAX_IMPORT_PERSON_ROWS,
    );
    if (!r.ok) return r;
    pt = r.value;
  }
  const rejected: ImportRejected[] = [];
  const unscreened: UnscreenedParty[] = [];
  const forms = options.forms ?? BUILTIN_LEGAL_FORM_SET;
  const questions = makeQuestions();
  const seenIds = new Set<string>();
  let unreadRows = mt.value.rejected.length; // rows the CSV layer could not read have no usable number
  // mandate rows rejected ONLY for their legal form: pending parties (see `ImportResult.pendingMandateParties`)
  const unknownForm: { line: number; id: string; name: string; identity: PartyIdentity | null }[] =
    [];
  const ms = mapTable(
    mt.value,
    'mandates',
    rejected,
    (row) => {
      const rowId = (pick(row, mCols).get('id') ?? '').trim();
      if (rowId === '' || hasControl(rowId)) unreadRows += 1;
      else seenIds.add(rowId);
      const res = mapMandateRow(row, mCols, options.groups, options.forms);
      if (!res.ok && res.reason === 'unknown-legal-form') {
        const raw = pick(row, mCols);
        const id = (raw.get('id') ?? '').trim();
        questions.add(raw.get('legalForm') ?? '', id === '' ? [] : [id]);
      }
      return res;
    },
    (row, line, reason) => {
      if (reason === 'unknown-legal-form') {
        const raw = pick(row, mCols);
        unknownForm.push({
          line,
          id: (raw.get('id') ?? '').trim(),
          name: (raw.get('name') ?? '').trim(),
          identity: looseRowMandate(row, mCols, forms),
        });
      } else {
        const identity = looseRowMandate(row, mCols, forms);
        if (identity) unscreened.push({ line, source: 'mandates', reason, identity });
      }
    },
  );
  const ps = pt
    ? mapTable(
        pt,
        'persons',
        rejected,
        (row) => mapPartyRow(row, pCols),
        (row, line, reason) => {
          const identity = looseRowPerson(row, pCols);
          if (identity) unscreened.push({ line, source: 'persons', reason, identity });
        },
      )
    : [];
  const acceptedIds = new Set(ms.map((c) => c.value.id));
  const dupIds = new Set<string>();
  {
    const seenIds = new Set<string>();
    for (const c of ms) (seenIds.has(c.value.id) ? dupIds : seenIds).add(c.value.id);
  }
  const unknownById = new Map<string, number>();
  for (const u of unknownForm) unknownById.set(u.id, (unknownById.get(u.id) ?? 0) + 1);
  const pendingMandateParties = newRecord<PartyKey>();
  const parties = newRecord<PartyIdentity>();
  for (const u of unknownForm) {
    const unique =
      u.id !== '' &&
      u.name !== '' &&
      unknownById.get(u.id) === 1 &&
      !acceptedIds.has(u.id) &&
      !dupIds.has(u.id);
    if (unique) {
      const key = `mandat:${u.id}`;
      pendingMandateParties[u.id] = key;
      parties[key] = { kind: 'gesellschaft', name: u.name, legalForm: null, registerNumber: null };
    } else if (u.identity)
      // the number is not unique: no pending party (it would mix two mandates), the row is listed instead
      unscreened.push({
        line: u.line,
        source: 'mandates',
        reason: 'unknown-legal-form',
        identity: u.identity,
      });
  }
  const base = assemble(ms, ps, rejected, 'persons', new Set(Object.keys(pendingMandateParties)));
  for (const c of base.duplicateMandates)
    unscreened.push({
      line: c.line,
      source: 'mandates',
      reason: 'duplicate-id',
      identity: mandateIdentity(c.value),
    });
  for (const { candidate: c, reason } of base.rejectedRows)
    unscreened.push({
      line: c.line,
      source: 'persons',
      reason,
      identity: { surname: c.value.surname, firstname: c.value.firstname, birth: c.value.birth },
    });

  const mandateParties = newRecord<PartyKey>();
  for (const m of base.mandates) {
    const key = `mandat:${m.id}`;
    parties[key] = mandateIdentity(m);
    mandateParties[m.id] = key;
  }
  const sources: PartySource[] = base.accepted.map(({ value: r }) => ({
    recordId: JSON.stringify([r.mandateId, r.surname, r.firstname, r.birth]),
    surname: r.surname,
    firstname: r.firstname,
    birth: r.birth,
    mandateId: r.mandateId,
  }));
  const { keys, ambiguous } = buildPartyKeys(sources);
  const persons: Person[] = [];
  const relations: Relation[] = [];
  const seen = new Set<string>();
  base.accepted.forEach(({ value: r }, i) => {
    const from = keys[i] as PartyKey;
    parties[from] ??= { surname: r.surname, firstname: r.firstname, birth: r.birth };
    if (r.role !== null && mandateParties[r.mandateId] !== undefined)
      persons.push({
        mandateId: r.mandateId,
        role: r.role,
        surname: r.surname,
        firstname: r.firstname,
        birth: r.birth,
      });
    const relation: Relation = {
      from,
      to: (mandateParties[r.mandateId] ?? pendingMandateParties[r.mandateId]) as PartyKey,
      kind: r.roleText,
      role: r.role,
    };
    const k = relationKey(relation);
    if (seen.has(k)) return;
    seen.add(k);
    relations.push(relation);
  });
  return ok(
    finish(base, rejected, {
      persons,
      parties,
      mandateParties,
      pendingMandateParties,
      unscreened,
      relations,
      ambiguous: [...ambiguous].sort(),
      legalFormQuestions: questions.list(),
      seenMandateIds: [...seenIds].sort(),
      unreadMandateRows: unreadRows,
    }),
  );
}

/* ---------------------------------------------------------------- worker interface v1 */

/*
 * Types of the draft in docs/uebergabe-datev.md (version v1); only fields named in docs/datev-stammdaten.md and
 * docs/uebergabe-datev.md. No network here: the fetch layer (src/io) is not built; tests use a test double.
 * Gaps (also in CLAUDE.md): the legal-forms catalog fields (`id`, `name`) are ASSUMED; the date format of
 * `client_to` / `date_of_birth` is assumed to be 'YYYY-MM-DD'; the list bodies are assumed to be arrays.
 */

export type WorkerId = string | number;

/** `GET /v1/status`. */
export interface WorkerStatus {
  version: string;
  datev: 'erreichbar' | 'nicht erreichbar';
  pfade: string[];
}

/** Error of the worker itself (401, 403, 502, 504). */
export interface WorkerError {
  fehler: string;
  text: string;
}

export interface WorkerHttpResponse {
  status: number;
  body: unknown;
}

/** The two calls of the interface; `datevPath` is the DATEVconnect path with query, e.g. 'master-data/v1/clients'. */
export interface WorkerApi {
  status(): Promise<WorkerHttpResponse>;
  datev(datevPath: string): Promise<WorkerHttpResponse>;
}

export interface WorkerClient {
  number: WorkerId;
  name: string;
  status: 'active' | 'inactive';
  client_since?: string | null;
  client_to?: string | null;
  natural_person_id?: WorkerId | null;
  legal_person_id?: WorkerId | null;
}

export interface WorkerAddressee {
  id: WorkerId;
  current_legal_form_id?: WorkerId | null;
  current_surname?: string | null;
  firstname?: string | null;
  date_of_birth?: string | null;
  /** ASSUMED field: name of a company addressee (a client's own name comes from `WorkerClient.name`). */
  name?: string | null;
  /** Company data (docs/datev-stammdaten.md: `detail.registration_number`, `detail.registered_company_name`). */
  detail?: {
    registration_number?: WorkerId | null;
    registered_company_name?: string | null;
  } | null;
}

export interface WorkerRelationship {
  name?: string | null;
  abbreviation?: string | null;
  type_id?: WorkerId | null;
  has_addressee_id: WorkerId;
  is_addressee_id: WorkerId;
  has_addressee_type?: string | null;
  is_addressee_type?: string | null;
}

/** ASSUMED shape of the `legal-forms` catalog. */
export interface WorkerLegalForm {
  id: WorkerId;
  name: string;
}

/** Something the fetch layer could not get (e.g. 406 that stayed, 400 on a filter): reported, never dropped. */
export interface WorkerFailure {
  ref: string;
  status: number;
}

/** What the fetch layer assembles from the calls of section 4 of the handover. */
export interface WorkerResponse {
  clients: readonly WorkerClient[];
  addressees: readonly WorkerAddressee[];
  relationships: readonly WorkerRelationship[];
  legalForms: readonly WorkerLegalForm[];
  failures: readonly WorkerFailure[];
}

const idOf = (v: unknown): string | null => {
  if (typeof v === 'string' && v.trim() !== '') return v.trim();
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  return null;
};
const strOf = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

function mapWorkerClient(
  c: WorkerClient,
  addressees: Map<string, WorkerAddressee>,
  legalForms: Map<string, string>,
  dupAddressees: ReadonlySet<string>,
  groups: readonly RiskGroup[],
  forms: LegalFormSet,
): { result: Result<Mandate>; addresseeId: string | null; formText?: string } {
  const natural = idOf(c?.natural_person_id);
  const legal = idOf(c?.legal_person_id);
  if ((natural === null) === (legal === null))
    return { result: fail('bad-response'), addresseeId: null };
  const addresseeId = natural ?? legal ?? '';
  const a = addressees.get(addresseeId);
  if (!a)
    return {
      result: fail(dupAddressees.has(addresseeId) ? 'duplicate-id' : 'fetch-failed'),
      addresseeId,
    };
  const formId = idOf(a.current_legal_form_id);
  let legalForm: string | null;
  if (formId !== null) {
    const label = legalForms.get(formId);
    legalForm = label === undefined ? null : forms.keyOf(label);
  } else legalForm = natural !== null ? WORKER_NATURAL_PERSON_LEGAL_FORM : null;
  const status = c.status === 'active' ? true : c.status === 'inactive' ? false : null;
  if (status === null) return { result: fail('bad-status'), addresseeId };
  let endedOn: DateKey | null = null;
  if (c.client_to !== undefined && c.client_to !== null && c.client_to !== '') {
    const d = parseDateLoose(c.client_to);
    if (!d.ok) return { result: fail('bad-date'), addresseeId };
    endedOn = d.value;
  }
  const id = idOf(c.number);
  if (id === null || strOf(c.name) === '' || hasControl(id) || hasControl(c.name)) {
    return { result: fail('bad-id'), addresseeId };
  }
  if (legalForm === null) {
    const label = formId === null ? undefined : legalForms.get(formId);
    const formText = formId === null ? '' : (label ?? `kennung:${formId}`);
    return { result: fail('unknown-legal-form'), addresseeId, formText };
  }
  const m: Mandate = {
    id,
    name: c.name.trim(),
    legalForm,
    active: status,
    idStatus: 'leer',
    riskGroupId: null,
    riskReason: '',
    isPep: false,
    firstRequestOn: null,
    lastCheckOn: null,
    endedOn,
  };
  return { result: checkMandate(m, groups, forms.forms), addresseeId };
}

type PartyKind = 'person' | 'gesellschaft';

interface PartyInfo {
  id: string;
  key: PartyKey;
  source: PartySource;
  identity: PartyIdentity;
}

/** Minimal union-find over strings (iterative, path halving). */
function makeUnionFind() {
  const parent = new Map<string, string>();
  const find = (x: string): string => {
    let cur = x;
    while ((parent.get(cur) ?? cur) !== cur) {
      const up = parent.get(cur) as string;
      parent.set(cur, parent.get(up) ?? up);
      cur = parent.get(cur) as string;
    }
    return cur;
  };
  const union = (a: string, b: string) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(ra < rb ? rb : ra, ra < rb ? ra : rb);
  };
  return { find, union };
}

/**
 * Worker answer -> the same result as the CSV import. Fail-closed: a client or relationship that cannot be mapped is
 * reported; fetch failures from `failures` are reported with their reference. Only the fields the recording duty
 * needs are read (no tax ID, no identity document).
 *
 * Clarification list: EVERY addressee (person or company) of a relationship that hangs together with an accepted
 * mandate becomes a party ('datev:<id>', `parties`), every relationship a `Relation` (`kind` = raw DATEV text, `role` =
 * core role or null). An unknown role (spouse, child, lawyer, ...) is no longer rejected: it is a relation with role
 * null and lands in the open list of `resolveRelations`. A company as a party is no longer rejected either. Kind of an
 * addressee: from the client that points to it (person-like legal form or `natural_person_id` = person), else from the
 * `has_`/`is_addressee_type` of a relationship (`natural_person` = person, any other text = company), else from its
 * fields (legal form id = company, surname = person). DIRECTION (ASSUMED, unchecked against the real worker): `from`
 * holds the role at `to`; a person holds at a company; between two companies the side that is NOT a client holds at the
 * client; two persons or two companies that cannot be told apart are `ambiguous-relationship` for a core role text
 * (never guessed) and has -> is for any other text. A relationship counts when it hangs together (over any chain of
 * relationships) with an accepted mandate, else `unknown-mandate`. `persons` is derived from the core-role relations
 * of a natural person directly at a mandate. Unknown legal forms: mandate rows stay rejected, and are counted in
 * `legalFormQuestions` together with company parties whose legal form is not in the catalog.
 */
export function mapWorkerResponse(
  resp: WorkerResponse,
  groups: readonly RiskGroup[] = DEFAULT_RISK_GROUPS,
  forms: LegalFormSet = BUILTIN_LEGAL_FORM_SET,
): Result<ImportResult> {
  if (
    !Array.isArray(resp?.clients) ||
    !Array.isArray(resp.addressees) ||
    !Array.isArray(resp.relationships) ||
    !Array.isArray(resp.legalForms) ||
    !Array.isArray(resp.failures)
  ) {
    return fail('bad-response');
  }
  if (
    resp.clients.length > MAX_IMPORT_ROWS ||
    resp.addressees.length > MAX_IMPORT_PERSON_ROWS ||
    resp.relationships.length > MAX_IMPORT_PERSON_ROWS
  ) {
    return fail('too-large');
  }
  const addressees = new Map<string, WorkerAddressee>();
  const dupAddressees = new Set<string>(); // an id that appears twice: neither entry is used
  const rejected: ImportRejected[] = [];
  resp.addressees.forEach((a, i) => {
    const id = idOf(a?.id);
    if (id === null) return;
    if (addressees.has(id) || dupAddressees.has(id)) {
      if (addressees.delete(id)) {
        const first = resp.addressees.findIndex((x) => idOf(x?.id) === id);
        rejected.push({ line: first + 1, reason: 'duplicate-id', source: 'worker', ref: id });
      }
      dupAddressees.add(id);
      rejected.push({ line: i + 1, reason: 'duplicate-id', source: 'worker', ref: id });
    } else addressees.set(id, a);
  });
  const legalForms = new Map<string, string>();
  for (const f of resp.legalForms) {
    const id = idOf(f?.id);
    if (id !== null && typeof f.name === 'string') legalForms.set(id, f.name);
  }
  for (const f of resp.failures) {
    rejected.push({
      line: 0,
      reason: 'fetch-failed',
      source: 'worker',
      ref: String(f?.ref ?? ''),
      ...(typeof f?.status === 'number' && { status: f.status }),
    });
  }

  const questions = makeQuestions();
  const questioned = new Set<string>(); // addressees already counted through their rejected client row
  const mandateCands: Candidate<Mandate>[] = [];
  // addressee id -> ALL accepted mandates on it (empty = every client on it was rejected and is reported)
  const clientAddressees = new Map<string, Candidate<Mandate>[]>();
  const clientPointer = new Map<string, PartyKind>(); // what a client says its addressee is (also a rejected client)
  // clients rejected ONLY for their legal form, by addressee: pending parties (`ImportResult.pendingMandateParties`)
  const pendingByAddr = new Map<string, { line: number; id: string; name: string }[]>();
  // rejected client rows with a usable name: identity for `unscreened` unless the client became a (pending) party
  const rejectedClients: {
    line: number;
    reason: Reason;
    addresseeId: string | null;
    client: WorkerClient;
  }[] = [];
  const seenIds = new Set<string>();
  let unreadRows = 0;
  resp.clients.forEach((c, i) => {
    const clientNumber = idOf(c?.number);
    if (clientNumber === null || hasControl(clientNumber)) unreadRows += 1;
    else seenIds.add(clientNumber);
    const { result, addresseeId, formText } = mapWorkerClient(
      c,
      addressees,
      legalForms,
      dupAddressees,
      groups,
      forms,
    );
    if (result.ok) mandateCands.push({ line: i + 1, value: result.value });
    else {
      rejected.push({ line: i + 1, reason: result.reason, source: 'worker' });
      rejectedClients.push({ line: i + 1, reason: result.reason, addresseeId, client: c });
      if (formText !== undefined) {
        questions.add(formText, [idOf(c.number) ?? '']);
        if (addresseeId !== null) {
          questioned.add(addresseeId);
          const list = pendingByAddr.get(addresseeId) ?? [];
          list.push({ line: i + 1, id: idOf(c.number) ?? '', name: strOf(c.name) });
          pendingByAddr.set(addresseeId, list);
        }
      }
    }
    if (addresseeId !== null) {
      // two clients on one addressee are rare; every accepted one keeps the relations, none replaces another
      const list = clientAddressees.get(addresseeId) ?? [];
      if (result.ok) list.push({ line: i + 1, value: result.value });
      clientAddressees.set(addresseeId, list);
      if (!clientPointer.has(addresseeId))
        clientPointer.set(
          addresseeId,
          idOf(c?.natural_person_id) !== null ? 'person' : 'gesellschaft',
        );
    }
  });
  const idCount = new Map<string, number>();
  for (const c of mandateCands) idCount.set(c.value.id, (idCount.get(c.value.id) ?? 0) + 1);
  const isDupMandate = (c: Candidate<Mandate>) => (idCount.get(c.value.id) ?? 0) > 1;
  const owners = (addrId: string) => clientAddressees.get(addrId) ?? [];
  const liveOwners = (addrId: string) => owners(addrId).filter((c) => !isDupMandate(c));

  // Which addressees hang together (over any chain of relationships) with an accepted mandate.
  const uf = makeUnionFind();
  const typeHint = new Map<string, PartyKind>();
  const relIds = resp.relationships.map((r) => {
    const has = idOf(r?.has_addressee_id);
    const is = idOf(r?.is_addressee_id);
    if (has === null || is === null || has === is) return null;
    uf.union(has, is);
    for (const [id, t] of [
      [has, r.has_addressee_type],
      [is, r.is_addressee_type],
    ] as const) {
      const text = strOf(t);
      if (text !== '' && !typeHint.has(id))
        typeHint.set(id, WORKER_NATURAL_PERSON_TYPES.includes(text) ? 'person' : 'gesellschaft');
    }
    return { has, is };
  });
  const isClient = (addrId: string) => owners(addrId).length > 0 || pendingByAddr.has(addrId);
  const readableRoots = new Set<string>(); // a client (even a duplicate one) is in the component
  const liveRoots = new Set<string>(); // a client that is not a duplicate is in the component
  const rootMandates = new Map<string, string[]>(); // example mandate numbers per component
  for (const [addrId, list] of clientAddressees) {
    if (list.length === 0) continue;
    const root = uf.find(addrId);
    readableRoots.add(root);
    const live = liveOwners(addrId);
    if (live.length > 0) {
      liveRoots.add(root);
      const ids = rootMandates.get(root) ?? [];
      for (const c of live) if (ids.length < MAX_LEGAL_FORM_QUESTION_EXAMPLES) ids.push(c.value.id);
      rootMandates.set(root, ids);
    }
  }

  // a pending mandate (unknown legal form) makes its component readable and live: its relations are open relations
  for (const [addrId, list] of pendingByAddr) {
    const root = uf.find(addrId);
    readableRoots.add(root);
    liveRoots.add(root);
    const ids = rootMandates.get(root) ?? [];
    for (const p of list)
      if (p.id !== '' && ids.length < MAX_LEGAL_FORM_QUESTION_EXAMPLES) ids.push(p.id);
    rootMandates.set(root, ids);
  }

  const partyCache = new Map<string, Result<PartyInfo>>();
  const partyForms = new Map<string, string>(); // company addressee -> unknown legal form text
  /** The party of an addressee, once (person or company, see the function comment); a failure is returned, not thrown. */
  const partyOf = (id: string): Result<PartyInfo> => {
    const hit = partyCache.get(id);
    if (hit) return hit;
    const res = buildParty(id, false);
    partyCache.set(id, res);
    return res;
  };
  /**
   * `loose` = the identity of an addressee for the list of unscreened parties only: no key checks, control characters in
   * names become blanks, a bad birth date counts as unknown, nothing is reported (the caller reports the row).
   */
  const buildParty = (id: string, loose: boolean): Result<PartyInfo> => {
    const a = addressees.get(id);
    if (!a) return fail(dupAddressees.has(id) ? 'duplicate-id' : 'fetch-failed');
    const own = owners(id);
    const cand = own.find((c) => !isDupMandate(c)) ?? own[0];
    const pend = cand ? undefined : pendingByAddr.get(id)?.[0];
    // the client row that names this addressee (accepted, or pending for its legal form)
    const anchor = cand
      ? { line: cand.line, name: cand.value.name }
      : pend
        ? { line: pend.line, name: pend.name }
        : undefined;
    let kind: PartyKind | null;
    if (cand)
      kind =
        PERSON_LIKE_LEGAL_FORMS.includes(cand.value.legalForm) || clientPointer.get(id) === 'person'
          ? 'person'
          : 'gesellschaft';
    else
      kind =
        clientPointer.get(id) ??
        typeHint.get(id) ??
        (idOf(a.current_legal_form_id) !== null
          ? 'gesellschaft'
          : strOf(a.current_surname) !== ''
            ? 'person'
            : null);
    if (kind === null) return fail('bad-response');
    const key = `datev:${id}`;
    if (!loose && (key.length > MAX_PERSON_KEY_LENGTH || hasControl(id))) return fail('bad-id');
    if (kind === 'person') {
      let surname = loose ? cleanName(a.current_surname) : strOf(a.current_surname);
      let firstname = loose ? cleanName(a.firstname) : strOf(a.firstname);
      if (anchor && (surname === '' || hasControl(surname) || hasControl(firstname))) {
        // the mandate is named like the person; unusable addressee data is reported, the mandate stays
        if (!loose && (surname !== '' || firstname !== ''))
          rejected.push({ line: anchor.line, reason: 'bad-id', source: 'worker' });
        [surname, firstname] = [loose ? cleanName(anchor.name) : anchor.name, ''];
      }
      if (surname === '' || hasControl(surname) || hasControl(firstname)) return fail('bad-id');
      let birth: PartialDate = null;
      if (typeof a.date_of_birth === 'string' && a.date_of_birth.trim() !== '') {
        const b = parseBirthLoose(a.date_of_birth);
        if (b.ok) birth = b.value;
        else if (loose) birth = null;
        else if (anchor) rejected.push({ line: anchor.line, reason: 'bad-date', source: 'worker' });
        else return fail('bad-date');
      }
      const identity: PartyIdentity = { surname, firstname, birth };
      return ok({
        id,
        key,
        identity,
        source: { recordId: id, datevId: id, surname, firstname, birth },
      });
    }
    const rawName = cand
      ? cand.value.name
      : strOf(a.name) || strOf(a.detail?.registered_company_name) || (pend ? pend.name : '');
    const name = loose ? cleanName(rawName) : rawName;
    const regRaw = a.detail?.registration_number;
    let registerNumber = (typeof regRaw === 'number' ? String(regRaw) : strOf(regRaw)) || null;
    if (registerNumber !== null && hasControl(registerNumber)) {
      if (!anchor && !loose) return fail('bad-id');
      registerNumber = null; // the mandate stays, the unusable number is reported
      if (!loose && anchor)
        rejected.push({ line: anchor.line, reason: 'bad-id', source: 'worker' });
    }
    if (name === '' || hasControl(name)) return fail('bad-id');
    let legalForm: string | null;
    if (cand) legalForm = cand.value.legalForm;
    else {
      const formId = idOf(a.current_legal_form_id);
      const label = formId === null ? undefined : legalForms.get(formId);
      legalForm = label === undefined ? null : forms.keyOf(label);
      if (!loose && formId !== null && legalForm === null)
        partyForms.set(id, label ?? `kennung:${formId}`);
    }
    const identity: PartyIdentity = { kind: 'gesellschaft', name, legalForm, registerNumber };
    return ok({
      id,
      key,
      identity,
      source: { kind: 'gesellschaft', recordId: id, datevId: id, name, legalForm, registerNumber },
    });
  };

  interface RelCand {
    line: number;
    relation: Relation;
    fromId: string;
    toId: string;
    root: string;
  }
  const relCands: RelCand[] = [];
  const seenRelations = new Set<string>();
  const seenRejects = new Set<string>();
  const reject = (line: number, reason: Reason) => {
    const k = `${line}:${reason}`;
    if (seenRejects.has(k)) return;
    seenRejects.add(k);
    rejected.push({ line, reason, source: 'worker' });
  };
  // addressees of relationships that were NOT taken over although they hang on a client: never lost from the screening
  const rowParties: { line: number; reason: Reason; id: string }[] = [];
  resp.relationships.forEach((r, i) => {
    const line = i + 1;
    const ids = relIds[i];
    if (!ids) return reject(line, 'bad-response');
    const { has, is } = ids;
    const root = uf.find(has);
    if (!readableRoots.has(root)) {
      // a client that was rejected is reported on its own line; anything else hangs on no mandate
      if (clientAddressees.has(has) || clientAddressees.has(is)) {
        rowParties.push(
          { line, reason: 'unknown-mandate', id: has },
          { line, reason: 'unknown-mandate', id: is },
        );
        return;
      }
      return reject(line, 'unknown-mandate');
    }
    const nameText = relationText(r.name);
    const abbrText = relationText(r.abbreviation);
    const kind = nameText ?? abbrText;
    if (kind === null) {
      rowParties.push({ line, reason: 'bad-role', id: has }, { line, reason: 'bad-role', id: is });
      return reject(line, 'bad-role');
    }
    const role =
      (nameText === null ? null : coreRoleOf(nameText)) ??
      (abbrText === null ? null : coreRoleOf(abbrText));
    const hp = partyOf(has);
    const ip = partyOf(is);
    for (const [id, p] of [
      [has, hp],
      [is, ip],
    ] as const) {
      if (p.ok) continue;
      rowParties.push({ line, reason: p.reason, id: has }, { line, reason: p.reason, id: is });
      // a missing addressee of a client is reported with that client; anything else is reported here
      const missing = p.reason === 'fetch-failed' || p.reason === 'duplicate-id';
      if (!(missing && clientAddressees.has(id))) reject(line, p.reason);
      return;
    }
    if (!hp.ok || !ip.ok) return;
    const hasPerson = hp.value.identity.kind !== 'gesellschaft';
    const isPerson = ip.value.identity.kind !== 'gesellschaft';
    let from: PartyInfo;
    let to: PartyInfo;
    let unclear = false;
    if (hasPerson !== isPerson)
      [from, to] = hasPerson ? [hp.value, ip.value] : [ip.value, hp.value];
    else {
      const hasClient = isClient(has);
      const isClientSide = isClient(is);
      if (!hasPerson && hasClient !== isClientSide)
        [from, to] = hasClient ? [ip.value, hp.value] : [hp.value, ip.value];
      else {
        // two like parties: a core role is NOT rejected and NOT guessed, the relation is kept in the order of the source
        // and marked; other texts (spouse, child ...) are no role, has -> is as before
        unclear = role !== null;
        [from, to] = [hp.value, ip.value];
      }
    }
    const relation: Relation = {
      from: from.key,
      to: to.key,
      kind,
      role,
      ...(unclear && { directionUnclear: true as const }),
    };
    const k = relationKey(relation);
    if (seenRelations.has(k)) return; // the same relationship fetched from both sides
    seenRelations.add(k);
    relCands.push({ line, relation, fromId: from.id, toId: to.id, root });
  });

  // persons: natural persons with a core role directly at a mandate (as before, one per mandate, role and person)
  const personCands: Candidate<Person>[] = [];
  const seenPersons = new Set<string>();
  for (const rc of relCands) {
    if (rc.relation.directionUnclear === true) continue; // who holds the role is not known: no person at the mandate
    const role = rc.relation.role ?? coreRoleOf(rc.relation.kind);
    if (role === null) continue;
    const holder = partyCache.get(rc.fromId);
    if (!holder?.ok || holder.value.identity.kind === 'gesellschaft') continue;
    const id = holder.value.identity;
    let stop = false;
    for (const mandate of owners(rc.toId)) {
      if (personCands.length >= MAX_IMPORT_PERSON_ROWS) {
        // one relationship fans out to every client on the addressee: bound the product, not just the input
        reject(rc.line, 'too-large');
        stop = true;
        break;
      }
      const key = `${mandate.value.id}|${role}|${rc.fromId}`; // the same relationship fetched from both sides
      if (seenPersons.has(key)) continue;
      seenPersons.add(key);
      personCands.push({
        line: rc.line,
        value: {
          mandateId: mandate.value.id,
          role,
          surname: id.surname,
          firstname: id.firstname,
          birth: id.birth,
        },
      });
    }
    if (stop) break;
  }
  const base = assemble(mandateCands, personCands, rejected, 'worker');
  const persons = base.accepted.map((c) => c.value);

  // parties: the mandates themselves and every addressee of a kept relation
  const parties = newRecord<PartyIdentity>();
  const mandateParties = newRecord<PartyKey>();
  const used = new Map<string, PartyInfo>(); // addressee id -> party, in order of first use
  const use = (id: string): Result<PartyInfo> => {
    const hit = used.get(id);
    if (hit) return ok(hit);
    const p = partyOf(id);
    if (p.ok) used.set(id, p.value);
    return p;
  };
  const mandateAddressee = new Map<string, string>();
  for (const [addrId, list] of clientAddressees)
    for (const c of list) if (!isDupMandate(c)) mandateAddressee.set(c.value.id, addrId);
  for (const m of base.mandates) {
    const addrId = mandateAddressee.get(m.id);
    const p = addrId === undefined ? fail('bad-response') : use(addrId);
    if (p.ok) mandateParties[m.id] = p.value.key;
    else {
      // the addressee cannot be used (control character in its id, id too long ...): the mandate is still a client, so it
      // is its own party, named like the mandate. The failure carries the mandate number and makes the result incomplete.
      const line =
        addrId === undefined ? 0 : (owners(addrId).find((c) => c.value.id === m.id)?.line ?? 0);
      rejected.push({ line, reason: p.reason, source: 'worker', ref: m.id });
      const key = `mandat:${m.id}`;
      mandateParties[m.id] = key;
      parties[key] = mandateIdentity(m);
    }
  }
  // clients rejected only for their legal form are pending parties (see `ImportResult.pendingMandateParties`)
  const unscreened: UnscreenedParty[] = [];
  const pendingMandateParties = newRecord<PartyKey>();
  const pendingCount = new Map<string, number>();
  for (const list of pendingByAddr.values())
    for (const p of list) pendingCount.set(p.id, (pendingCount.get(p.id) ?? 0) + 1);
  const takenIds = new Set(mandateCands.map((c) => c.value.id));
  const clientIdentity = (c: WorkerClient): PartyIdentity | null => {
    const name = cleanName(c?.name);
    if (name === '') return null;
    return idOf(c?.natural_person_id) !== null && idOf(c?.legal_person_id) === null
      ? { surname: name, firstname: '', birth: null }
      : { kind: 'gesellschaft', name, legalForm: null, registerNumber: null };
  };
  const pendingLines = new Set<number>(); // client rows that became a pending party
  for (const [addrId, list] of pendingByAddr)
    for (const pc of list) {
      if (pc.id === '' || pc.name === '' || pendingCount.get(pc.id) !== 1 || takenIds.has(pc.id))
        continue; // not unique: listed below as an unscreened row
      const p = use(addrId);
      if (!p.ok) continue; // listed below as an unscreened row
      pendingMandateParties[pc.id] = p.value.key;
      pendingLines.add(pc.line);
    }
  for (const rc of rejectedClients) {
    if (pendingLines.has(rc.line)) continue;
    const identity = clientIdentity(rc.client);
    if (identity) unscreened.push({ line: rc.line, source: 'worker', reason: rc.reason, identity });
  }
  for (const c of base.duplicateMandates)
    unscreened.push({
      line: c.line,
      source: 'worker',
      reason: 'duplicate-id',
      identity: mandateIdentity(c.value),
    });
  const relations: Relation[] = [];
  for (const rc of relCands) {
    if (!liveRoots.has(rc.root)) continue; // only duplicate mandates: reported in `duplicates`
    if (!use(rc.fromId).ok || !use(rc.toId).ok) continue;
    relations.push(rc.relation);
  }
  const infos = [...used.values()];
  const { ambiguous } = buildPartyKeys(infos.map((p) => p.source));
  for (const p of infos) parties[p.key] = p.identity;
  // addressees of relationships that were not taken over and are not a party otherwise: listed, not screened
  const listedRowParty = new Set<string>();
  for (const rp of rowParties) {
    const k = `${rp.line}|${rp.id}`;
    if (used.has(rp.id) || listedRowParty.has(k)) continue;
    listedRowParty.add(k);
    const loose = buildParty(rp.id, true);
    if (loose.ok)
      unscreened.push({
        line: rp.line,
        source: 'worker',
        reason: rp.reason,
        identity: loose.value.identity,
      });
  }
  for (const [addrId, text] of partyForms) {
    const p = used.get(addrId);
    if (!p || questioned.has(addrId)) continue;
    questions.add(text, rootMandates.get(uf.find(addrId)) ?? []);
  }
  return ok(
    finish(base, rejected, {
      persons,
      parties,
      mandateParties,
      pendingMandateParties,
      unscreened,
      relations,
      ambiguous: [...ambiguous].sort(),
      legalFormQuestions: questions.list(),
      seenMandateIds: [...seenIds].sort(),
      unreadMandateRows: unreadRows,
    }),
  );
}
