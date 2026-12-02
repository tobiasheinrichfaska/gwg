import {
  MAX_NAME_LENGTH,
  MAX_NAME_TOKENS,
  MAX_SANCTION_ALIASES,
  MAX_SANCTION_BIRTHS,
  MAX_SANCTION_ENTRIES,
  MAX_SANCTION_FILE_CHARS,
  MAX_SANCTION_ID_LENGTH,
  MAX_SANCTION_REJECTED_SAMPLE,
  MAX_SANCTION_TEXT_LENGTH,
  MAX_XML_ATTRIBUTES,
  MAX_XML_ATTRIBUTE_CHARS,
  MAX_XML_DEPTH,
  MAX_XML_ELEMENTS,
  MAX_XML_TEXT_CHARS,
  MAX_XML_TOKEN_CHARS,
} from './config.ts';
import { fail, ok, type DateKey, type Result } from './model.ts';
import { nameSimilarity } from './sanctions.ts';
import { createSlicer, type SliceOptions, type Slicer } from './slicer.ts';
import { isDateKey } from './time.ts';

/*
 * Sanctions lists as files (round 34). Pure and UI-free; the file is text (the caller decodes the bytes strictly and hashes them).
 *
 * Formats: (a) the EU consolidated financial sanctions list as XML (FSF schema 'sanctionEntity'), read TOLERANTLY by an own minimal
 * tokenizer (no DOM, no entity expansion, DOCTYPE refused: no XXE, no billion laughs), written from knowledge of the schema and read
 * against the real list on 2026-11-30 (6303 entries, 31 260 aliases, no rejection; not a legal acceptance, see `SANCTION_FORMAT_WARNING`); (b) an own simple format as CSV (`id;art;name;aliase;geburtsdaten;quelle;programm`; a birth date with a leading `~` is circa) or JSON lines, the
 * reliable fallback and the format of the tests. An entry that cannot be read is COUNTED with a reason (`rejected`), never dropped silently.
 */

export type ListFormat = 'eu-xml' | 'gwg-csv' | 'gwg-jsonl';
export const LIST_FORMATS: readonly ListFormat[] = ['eu-xml', 'gwg-csv', 'gwg-jsonl'];
export type EntryKind = 'person' | 'gesellschaft' | 'unbekannt';

export interface SanctionEntry {
  /** Id inside the list (EU: logicalId); decisions hang on it. */
  id: string;
  kind: EntryKind;
  /** Usable names: [0] is the main name, the rest are aliases. At least one. */
  names: string[];
  /** 'YYYY', 'YYYY-MM' or 'YYYY-MM-DD'; a leading '~' marks "circa" (approximate, e.g. '~1958': the EU attribute `circa="true"`). */
  births: string[];
  source: string;
  program: string;
}

export type EntryRejectReason =
  'no-name' | 'no-id' | 'duplicate-id' | 'bad-line' | 'bad-field' | 'too-many-entries' | 'bad-kind';

export interface RejectedEntry {
  /** Line (own formats) or ordinal of the sanctionEntity (XML), 1-based. */
  at: number;
  reason: EntryRejectReason;
  sample: string;
}

export interface ListMeta {
  format: ListFormat;
  fileName: string;
  /** Date of the list when the file says so (EU: generationDate), else null. */
  listDate: DateKey | null;
  importedOn: DateKey;
  entryCount: number;
  rejectedCount: number;
  /** Names and birth dates of ACCEPTED entries that were left out (unusable name, bad date): counted, shown. */
  droppedNames: number;
  droppedBirths: number;
  /** SHA-256 of the file bytes (64 hex). */
  hash: string;
}

export interface ParsedList {
  format: ListFormat;
  listDate: DateKey | null;
  entries: SanctionEntry[];
  rejectedCount: number;
  rejected: RejectedEntry[];
  droppedNames: number;
  droppedBirths: number;
  /** Entries without an id of their own got a position id (decisions on them do not survive a new list). */
  idless: number;
  /** XML only: unknown `&name;` references, kept literally. */
  unknownEntities: number;
  /** Counts of entries per kind. */
  kinds: Record<EntryKind, number>;
}

export type ListError =
  | 'too-large'
  | 'empty'
  | 'xml-doctype'
  | 'xml-malformed'
  | 'xml-limit'
  | 'bad-header'
  | 'no-entries'
  | 'bad-format';

/* ---------------------------------------------------------------- shared helpers */

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;

/** Text without control characters, whitespace collapsed, trimmed. */
const clean = (s: string): string =>
  s
    .replace(CONTROL, ' ')
    .replace(/[\t\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** A name the comparison can handle (not empty after normalization, within `MAX_NAME_LENGTH` and `MAX_NAME_TOKENS`). */
export const nameUsable = (n: string): boolean => !Number.isNaN(nameSimilarity(n, n));

/** 'YYYY', 'YYYY-MM' or 'YYYY-MM-DD' with real calendar values; else null. */
export function cleanBirth(raw: string): string | null {
  const t = raw.trim();
  const m = /^(\d{4})(?:-(\d{1,2})(?:-(\d{1,2}))?)?$/.exec(t);
  if (!m) return null;
  const y = Number(m[1]);
  if (y < 1000 || y > 2200) return null;
  if (m[2] === undefined) return m[1] ?? null;
  const mo = String(m[2]).padStart(2, '0');
  if (Number(mo) < 1 || Number(mo) > 12) return null;
  if (m[3] === undefined) return `${m[1]}-${mo}`;
  const d = `${m[1]}-${mo}-${String(m[3]).padStart(2, '0')}`;
  return isDateKey(d) ? d : null;
}

/** A list birth date: `cleanBirth`, with an optional leading '~' (circa). Else null. */
export function cleanListBirth(raw: string): string | null {
  const t = raw.trim();
  if (t.startsWith('~')) {
    const v = cleanBirth(t.slice(1));
    return v === null ? null : `~${v}`;
  }
  return cleanBirth(t);
}

interface Collector {
  entries: SanctionEntry[];
  rejected: RejectedEntry[];
  rejectedCount: number;
  droppedNames: number;
  droppedBirths: number;
  idless: number;
  ids: Set<string>;
  kinds: Record<EntryKind, number>;
}

const newCollector = (): Collector => ({
  entries: [],
  rejected: [],
  rejectedCount: 0,
  droppedNames: 0,
  droppedBirths: 0,
  idless: 0,
  ids: new Set(),
  kinds: { person: 0, gesellschaft: 0, unbekannt: 0 },
});

function reject(c: Collector, at: number, reason: EntryRejectReason, sample: string): void {
  c.rejectedCount++;
  if (c.rejected.length < MAX_SANCTION_REJECTED_SAMPLE)
    c.rejected.push({ at, reason, sample: clean(sample).slice(0, 80) });
}

interface RawEntry {
  at: number;
  id: string;
  kind: EntryKind;
  names: string[];
  births: string[];
  source: string;
  program: string;
}

/** Checks one raw entry and adds it (or rejects it with a reason). Names and birth dates that cannot be used are counted. */
function accept(c: Collector, raw: RawEntry): void {
  if (c.entries.length >= MAX_SANCTION_ENTRIES)
    return reject(c, raw.at, 'too-many-entries', raw.id);
  const names: string[] = [];
  const seen = new Set<string>();
  for (const n0 of raw.names) {
    const n = clean(n0);
    if (n === '') continue;
    if (!nameUsable(n)) {
      c.droppedNames++;
      continue;
    }
    const key = n.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    if (names.length >= MAX_SANCTION_ALIASES + 1) {
      c.droppedNames++;
      continue;
    }
    names.push(n);
  }
  if (names.length === 0) return reject(c, raw.at, 'no-name', raw.id || raw.names[0] || '');
  let id = clean(raw.id);
  if (id === '') {
    id = `pos${raw.at}`;
    c.idless++;
  }
  if (id.length > MAX_SANCTION_ID_LENGTH) return reject(c, raw.at, 'bad-field', id);
  if (c.ids.has(id)) return reject(c, raw.at, 'duplicate-id', id);
  const births: string[] = [];
  for (const b of raw.births) {
    const v = cleanListBirth(b);
    if (v === null) {
      if (b.trim() !== '') c.droppedBirths++;
    } else if (!births.includes(v)) {
      if (births.length >= MAX_SANCTION_BIRTHS) c.droppedBirths++;
      else births.push(v);
    }
  }
  c.ids.add(id);
  c.kinds[raw.kind]++;
  c.entries.push({
    id,
    kind: raw.kind,
    names,
    births,
    source: clean(raw.source).slice(0, MAX_SANCTION_TEXT_LENGTH),
    program: clean(raw.program).slice(0, MAX_SANCTION_TEXT_LENGTH),
  });
}

function finish(
  c: Collector,
  format: ListFormat,
  listDate: DateKey | null,
  unknownEntities = 0,
): ParsedList {
  return {
    format,
    listDate,
    entries: c.entries,
    rejectedCount: c.rejectedCount,
    rejected: c.rejected,
    droppedNames: c.droppedNames,
    droppedBirths: c.droppedBirths,
    idless: c.idless,
    unknownEntities,
    kinds: c.kinds,
  };
}

/* ---------------------------------------------------------------- minimal safe XML tokenizer */

export interface XmlHandlers {
  start(name: string, attrs: Record<string, string>): void;
  end(name: string): void;
  text(text: string): void;
}

export class XmlError extends Error {
  constructor(
    readonly code: 'xml-doctype' | 'xml-malformed' | 'xml-limit',
    message: string,
    readonly line: number,
  ) {
    super(message);
    this.name = 'XmlError';
  }
}

const ENTITY = /&(#x[0-9a-fA-F]{1,6}|#[0-9]{1,7}|amp|lt|gt|quot|apos);/g;
const NAME_START = /[A-Za-z_:]/;
const NAME_RE = /^[A-Za-z_:][A-Za-z0-9_:.-]*$/;

/**
 * Streaming tokenizer: `write(chunk)` any number of times, then `end()`. SAX-like callbacks, no tree. What it does NOT do, on purpose:
 * no DOCTYPE and no entity declarations (refused: `xml-doctype`), no expansion of anything but the five predefined entities and numeric
 * references (an unknown `&name;` stays literal and is counted), no external references, no DTD. Limits: nesting depth, element
 * count, attributes per element, attribute length, text node length, single token length. Namespace prefixes are cut off the names.
 * Malformed input (mismatched tags, unclosed tokens, text outside the root, a second root) is an error, never a guess.
 */
export class XmlTokenizer {
  private buf = '';
  private line = 1;
  private depth = 0;
  private stack: string[] = [];
  private elements = 0;
  private roots = 0;
  unknownEntities = 0;
  constructor(private readonly h: XmlHandlers) {}

  private err(code: XmlError['code'], msg: string): never {
    throw new XmlError(code, msg, this.line);
  }

  private decode(s: string): string {
    let out = s.replace(ENTITY, (_m, e: string) => {
      if (e === 'amp') return '&';
      if (e === 'lt') return '<';
      if (e === 'gt') return '>';
      if (e === 'quot') return '"';
      if (e === 'apos') return "'";
      const cp = e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      const okCp =
        Number.isInteger(cp) &&
        cp <= 0x10ffff &&
        !(cp >= 0xd800 && cp <= 0xdfff) &&
        (cp >= 0x20 || cp === 9 || cp === 10 || cp === 13);
      return okCp ? String.fromCodePoint(cp) : '�';
    });
    const rest = out.match(/&[A-Za-z_][\w.-]*;/g);
    if (rest) this.unknownEntities += rest.length;
    if (out.length > MAX_XML_TEXT_CHARS) out = out.slice(0, MAX_XML_TEXT_CHARS);
    return out;
  }

  private count(s: string): void {
    for (let i = s.indexOf('\n'); i >= 0; i = s.indexOf('\n', i + 1)) this.line++;
  }

  write(chunk: string): void {
    this.buf += chunk;
    let pos = 0;
    const b = this.buf;
    for (;;) {
      if (pos >= b.length) break;
      if (b[pos] !== '<') {
        const lt = b.indexOf('<', pos);
        if (lt < 0) {
          if (b.length - pos > MAX_XML_TEXT_CHARS * 2) this.err('xml-limit', 'text node too long');
          break; // text goes on in the next chunk
        }
        this.emitText(b.slice(pos, lt));
        this.count(b.slice(pos, lt));
        pos = lt;
        continue;
      }
      if (b.startsWith('<!--', pos)) {
        const e = b.indexOf('-->', pos + 4);
        if (e < 0) break;
        this.count(b.slice(pos, e));
        pos = e + 3;
      } else if (b.startsWith('<![CDATA[', pos)) {
        const e = b.indexOf(']]>', pos + 9);
        if (e < 0) break;
        const t = b.slice(pos + 9, e);
        if (this.depth === 0) this.err('xml-malformed', 'CDATA outside the root');
        this.h.text(t.length > MAX_XML_TEXT_CHARS ? t.slice(0, MAX_XML_TEXT_CHARS) : t);
        this.count(t);
        pos = e + 3;
      } else if (b.startsWith('<!', pos)) {
        if (b.length - pos < 9 && !b.includes('>', pos)) break;
        this.err('xml-doctype', 'DOCTYPE and declarations are refused');
      } else if (b.startsWith('<?', pos)) {
        const e = b.indexOf('?>', pos + 2);
        if (e < 0) break;
        this.count(b.slice(pos, e));
        pos = e + 2;
      } else if (b.startsWith('</', pos)) {
        const e = b.indexOf('>', pos + 2);
        if (e < 0) break;
        const name = this.local(b.slice(pos + 2, e).trim());
        const top = this.stack.pop();
        if (top === undefined || top !== name) this.err('xml-malformed', `unexpected </${name}>`);
        this.depth--;
        this.h.end(name);
        this.count(b.slice(pos, e));
        pos = e + 1;
      } else {
        // start tag: find the closing '>' outside quotes
        let q = '';
        let i = pos + 1;
        let close = -1;
        for (; i < b.length; i++) {
          const ch = b[i] as string;
          if (q !== '') {
            if (ch === q) q = '';
          } else if (ch === '"' || ch === "'") q = ch;
          else if (ch === '>') {
            close = i;
            break;
          } else if (ch === '<') this.err('xml-malformed', 'unexpected < inside a tag');
        }
        if (close < 0) {
          if (b.length - pos > MAX_XML_TOKEN_CHARS) this.err('xml-limit', 'tag too long');
          break;
        }
        const inner = b.slice(pos + 1, close);
        this.startTag(inner);
        this.count(inner);
        pos = close + 1;
      }
      if (b.length - pos > MAX_XML_TOKEN_CHARS * 2) this.err('xml-limit', 'token too long');
    }
    this.buf = b.slice(pos);
    if (this.buf.length > MAX_XML_TOKEN_CHARS) this.err('xml-limit', 'token too long');
  }

  private local(n: string): string {
    if (!NAME_RE.test(n)) this.err('xml-malformed', 'bad element name');
    const i = n.lastIndexOf(':');
    return i >= 0 ? n.slice(i + 1) : n;
  }

  private emitText(t: string): void {
    if (this.depth === 0) {
      if (t.trim() !== '') this.err('xml-malformed', 'text outside the root');
      return;
    }
    if (t.trim() === '') return;
    this.h.text(this.decode(t));
  }

  private startTag(inner0: string): void {
    let inner = inner0;
    let selfClose = false;
    if (inner.endsWith('/')) {
      selfClose = true;
      inner = inner.slice(0, -1);
    }
    const m = /^([^\s/]+)/.exec(inner);
    if (!m || !NAME_START.test(m[1]?.[0] ?? '')) this.err('xml-malformed', 'bad tag');
    const name = this.local(m[1] as string);
    let rest = inner.slice((m[1] as string).length);
    const attrs: Record<string, string> = Object.create(null) as Record<string, string>;
    let n = 0;
    const re = /^\s+([^\s=/>]+)\s*=\s*("([^"]*)"|'([^']*)')/;
    for (;;) {
      const a = re.exec(rest);
      if (!a) break;
      const key = this.local(a[1] as string);
      const val = a[3] ?? a[4] ?? '';
      if (++n > MAX_XML_ATTRIBUTES) this.err('xml-limit', 'too many attributes');
      if (val.length > MAX_XML_ATTRIBUTE_CHARS) this.err('xml-limit', 'attribute too long');
      if (!Object.hasOwn(attrs, key)) attrs[key] = this.decode(val);
      rest = rest.slice(a[0].length);
    }
    if (rest.trim() !== '') this.err('xml-malformed', 'bad attribute syntax');
    if (this.depth === 0 && ++this.roots > 1) this.err('xml-malformed', 'second root element');
    if (++this.elements > MAX_XML_ELEMENTS) this.err('xml-limit', 'too many elements');
    if (this.depth + 1 > MAX_XML_DEPTH) this.err('xml-limit', 'nesting too deep');
    this.h.start(name, attrs);
    if (selfClose) this.h.end(name);
    else {
      this.stack.push(name);
      this.depth++;
    }
  }

  end(): void {
    if (this.buf.trim() !== '') this.err('xml-malformed', 'unfinished token at the end');
    if (this.depth !== 0) this.err('xml-malformed', 'unclosed element');
    if (this.roots === 0) this.err('xml-malformed', 'no root element');
  }
}

/* ---------------------------------------------------------------- EU FSF reader */

/** Birth date of a `birthdate` element: the attribute `birthdate`, else year/monthOfYear/dayOfMonth. */
function fsfBirth(a: Record<string, string>): string | null {
  const b = fsfBirthExact(a);
  return b !== null && (a.circa ?? '').trim().toLowerCase() === 'true' ? `~${b}` : b;
}

function fsfBirthExact(a: Record<string, string>): string | null {
  const direct = a.birthdate ?? '';
  const d = cleanBirth(direct.slice(0, 10));
  if (d !== null) return d;
  const y = a.year ?? '';
  if (!/^\d{4}$/.test(y)) return null;
  const mo = a.monthOfYear ?? '';
  const da = a.dayOfMonth ?? '';
  if (mo === '' || !/^\d{1,2}$/.test(mo)) return cleanBirth(y);
  if (da === '' || !/^\d{1,2}$/.test(da)) return cleanBirth(`${y}-${mo}`);
  return cleanBirth(`${y}-${mo}-${da}`);
}

/**
 * Reads the EU consolidated financial sanctions list (FSF export) as far as known: root attribute `generationDate`; per `sanctionEntity`:
 * `logicalId` (else `euReferenceNumber`), `subjectType code` (person | enterprise), `nameAlias` (attribute `wholeName`, else first/middle/last name
 * or a child element `wholeName`; `strong="true"` first), `birthdate` (attributes `birthdate`, `year`, `monthOfYear`, `dayOfMonth`, `circa`), `regulation` (`programme`, `numberTitle`). Tolerant: unknown elements
 * and attributes are ignored. Read against the real list on 2026-11-30 (see `SANCTION_FORMAT_WARNING`).
 */
export async function readEuXml(
  chunks: Iterable<string>,
  sl: Slicer = createSlicer(),
): Promise<Result<ParsedList> | { error: ListError; line?: number; message: string }> {
  const c = newCollector();
  let listDate: DateKey | null = null;
  let ordinal = 0;
  let cur: {
    id: string;
    ref: string;
    kind: EntryKind;
    names: { name: string; strong: boolean }[];
    births: string[];
    source: string;
    program: string;
  } | null = null;
  let alias: {
    whole: string;
    first: string;
    middle: string;
    last: string;
    strong: boolean;
  } | null = null;
  let textFor: 'wholeName' | 'birthYear' | null = null;
  const path: string[] = [];
  const flushAlias = () => {
    if (!cur || !alias) return;
    const whole =
      alias.whole !== ''
        ? alias.whole
        : [alias.first, alias.middle, alias.last].filter((x) => x !== '').join(' ');
    if (whole.trim() !== '') cur.names.push({ name: whole, strong: alias.strong });
    alias = null;
  };
  const tk = new XmlTokenizer({
    start(name, a) {
      path.push(name);
      if (path.length === 1) {
        const g = (a.generationDate ?? '').slice(0, 10);
        if (isDateKey(g)) listDate = g;
      }
      if (name === 'sanctionEntity') {
        ordinal++;
        cur = {
          id: a.logicalId ?? '',
          ref: a.euReferenceNumber ?? '',
          kind: 'unbekannt',
          names: [],
          births: [],
          source: '',
          program: '',
        };
      } else if (cur) {
        if (name === 'subjectType') {
          const code = (a.code ?? a.classificationCode ?? '').toLowerCase();
          cur.kind =
            code === 'person' || code === 'p'
              ? 'person'
              : code === 'enterprise' || code === 'e'
                ? 'gesellschaft'
                : 'unbekannt';
        } else if (name === 'nameAlias') {
          alias = {
            whole: a.wholeName ?? '',
            first: a.firstName ?? '',
            middle: a.middleName ?? '',
            last: a.lastName ?? '',
            strong: (a.strong ?? '').toLowerCase() === 'true',
          };
        } else if (name === 'wholeName' && alias) textFor = 'wholeName';
        else if (name === 'birthdate') {
          const b = fsfBirth(a);
          if (b !== null) cur.births.push(b);
          else if ((a.birthdate ?? a.year ?? '') !== '') c.droppedBirths++;
        } else if (name === 'regulation') {
          if (cur.program === '' && a.programme) cur.program = a.programme;
          if (cur.source === '') cur.source = a.numberTitle ?? a.publicationUrl ?? '';
        }
      }
    },
    end(name) {
      if (name === 'nameAlias') flushAlias();
      if (name === 'wholeName') textFor = null;
      if (name === 'sanctionEntity' && cur) {
        const e = cur;
        cur = null;
        const sorted = [...e.names].sort((x, y) => Number(y.strong) - Number(x.strong));
        accept(c, {
          at: ordinal,
          id: e.id !== '' ? e.id : e.ref,
          kind: e.kind,
          names: sorted.map((n) => n.name),
          births: e.births,
          source: e.source !== '' ? e.source : e.ref,
          program: e.program,
        });
      }
      path.pop();
    },
    text(t) {
      if (textFor === 'wholeName' && alias) alias.whole = (alias.whole + t).slice(0, 1000);
    },
  });
  try {
    for (const ch of chunks) {
      tk.write(ch);
      await sl.tick();
    }
    tk.end();
  } catch (e) {
    if (e instanceof XmlError) return { error: e.code, line: e.line, message: e.message };
    throw e;
  }
  if (c.entries.length === 0 && c.rejectedCount === 0)
    return { error: 'no-entries', message: 'no sanctionEntity found' };
  return ok(finish(c, 'eu-xml', listDate, tk.unknownEntities));
}

/* ---------------------------------------------------------------- own formats */

export const OWN_CSV_HEADER = [
  'id',
  'art',
  'name',
  'aliase',
  'geburtsdaten',
  'quelle',
  'programm',
] as const;
export const OWN_JSONL_FORMAT = 'gwg-sanktionsliste';

const kindOfText = (t: string): EntryKind | null => {
  const k = t.trim().toLowerCase();
  if (k === 'person') return 'person';
  if (k === 'gesellschaft') return 'gesellschaft';
  return null;
};

/** Splits CSV text into rows of fields (quotes, doubled quotes, separator `;`), line numbers kept, one row at a time; 'open-quote' at the end of a text with an unclosed quote. */
function* csvRows(text: string): Generator<{ line: number; fields: string[] } | 'open-quote'> {
  let field = '';
  let fields: string[] = [];
  let inQ = false;
  let line = 1;
  let rowLine = 1;
  let any = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i] as string;
    if (inQ) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else inQ = false;
      } else {
        if (ch === '\n') line++;
        field += ch;
      }
    } else if (ch === '"' && field === '') {
      inQ = true;
      any = true;
    } else if (ch === ';') {
      fields.push(field);
      field = '';
      any = true;
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      if (any || field !== '') {
        fields.push(field);
        yield { line: rowLine, fields };
      }
      fields = [];
      field = '';
      any = false;
      line++;
      rowLine = line;
    } else {
      field += ch;
      any = true;
    }
  }
  if (inQ) {
    yield 'open-quote';
    return;
  }
  if (any || field !== '') {
    fields.push(field);
    yield { line: rowLine, fields };
  }
}

const splitList = (s: string): string[] =>
  s
    .split('|')
    .map((x) => x.trim())
    .filter((x) => x !== '');

export async function readOwnCsv(
  text: string,
  sl: Slicer = createSlicer(),
): Promise<Result<ParsedList> | { error: ListError; message: string }> {
  let listDate: DateKey | null = null;
  let header: string[] | null = null;
  const c = newCollector();
  let n = 0;
  for (const row of csvRows(text)) {
    if (row === 'open-quote') return { error: 'bad-format', message: 'open quote' };
    if ((++n & 127) === 0) await sl.tick();
    const f = row.fields;
    if (header === null) {
      if ((f[0] ?? '').startsWith('#')) {
        // optional comment line: #stand;YYYY-MM-DD
        if ((f[0] ?? '').toLowerCase() === '#stand' && isDateKey((f[1] ?? '').trim()))
          listDate = (f[1] ?? '').trim();
        continue;
      }
      header = f.map((h) => h.trim().toLowerCase());
      if (
        header.length !== OWN_CSV_HEADER.length ||
        OWN_CSV_HEADER.some((h, k) => header?.[k] !== h)
      )
        return { error: 'bad-header', message: `expected ${OWN_CSV_HEADER.join(';')}` };
      continue;
    }
    if (f.length !== OWN_CSV_HEADER.length) {
      reject(c, row.line, 'bad-line', f.join(';'));
      continue;
    }
    const kind = kindOfText(f[1] as string);
    if (kind === null) {
      reject(c, row.line, 'bad-kind', f[1] as string);
      continue;
    }
    accept(c, {
      at: row.line,
      id: f[0] as string,
      kind,
      names: [f[2] as string, ...splitList(f[3] as string)],
      births: splitList(f[4] as string),
      source: f[5] as string,
      program: f[6] as string,
    });
  }
  if (header === null) return { error: 'bad-header', message: 'no header' };
  return ok(finish(c, 'gwg-csv', listDate));
}

const JSONL_KEYS = ['id', 'art', 'name', 'aliase', 'geburtsdaten', 'quelle', 'programm'];

export async function readOwnJsonl(
  text: string,
  sl: Slicer = createSlicer(),
): Promise<Result<ParsedList> | { error: ListError; message: string }> {
  const c = newCollector();
  let listDate: DateKey | null = null;
  let line = 0;
  let first = true;
  for (const raw of text.split('\n')) {
    line++;
    if ((line & 127) === 0) await sl.tick();
    const l = raw.trim();
    if (l === '') continue;
    let o: unknown;
    try {
      o = JSON.parse(l) as unknown;
    } catch {
      if (first) return { error: 'bad-header', message: 'first line is not JSON' };
      reject(c, line, 'bad-line', l);
      continue;
    }
    const isObj = typeof o === 'object' && o !== null && !Array.isArray(o);
    if (first && isObj && Object.hasOwn(o as object, 'format')) {
      first = false;
      const h = o as Record<string, unknown>;
      if (h.format !== OWN_JSONL_FORMAT || h.version !== 1)
        return { error: 'bad-header', message: 'unknown header' };
      if (typeof h.stand === 'string' && isDateKey(h.stand)) listDate = h.stand;
      continue;
    }
    first = false;
    if (!isObj) {
      reject(c, line, 'bad-line', l);
      continue;
    }
    const e = o as Record<string, unknown>;
    if (Object.keys(e).some((k) => !JSONL_KEYS.includes(k))) {
      reject(c, line, 'bad-field', l);
      continue;
    }
    const str = (k: string): string | null =>
      e[k] === undefined ? '' : typeof e[k] === 'string' ? (e[k] as string) : null;
    const strs = (k: string): string[] | null =>
      e[k] === undefined
        ? []
        : Array.isArray(e[k]) && (e[k] as unknown[]).every((x) => typeof x === 'string')
          ? (e[k] as string[])
          : null;
    const id = str('id');
    const name = str('name');
    const kindT = str('art');
    const al = strs('aliase');
    const bi = strs('geburtsdaten');
    const src = str('quelle');
    const prog = str('programm');
    if (
      id === null ||
      name === null ||
      kindT === null ||
      al === null ||
      bi === null ||
      src === null ||
      prog === null
    ) {
      reject(c, line, 'bad-field', l);
      continue;
    }
    const kind = kindOfText(kindT);
    if (kind === null) {
      reject(c, line, 'bad-kind', kindT);
      continue;
    }
    accept(c, { at: line, id, kind, names: [name, ...al], births: bi, source: src, program: prog });
  }
  return ok(finish(c, 'gwg-jsonl', listDate));
}

/* ---------------------------------------------------------------- entry point */

/** The format of a text by its first characters ('<' = XML, '{' = JSON lines, else CSV). */
export function detectListFormat(text: string): ListFormat {
  const t = text.replace(/^\uFEFF/, '').trimStart();
  if (t.startsWith('<')) return 'eu-xml';
  if (t.startsWith('{')) return 'gwg-jsonl';
  return 'gwg-csv';
}

export interface ReadListOptions extends SliceOptions {
  format?: ListFormat;
}

/** Reads a whole list text. 'too-large' above `MAX_SANCTION_FILE_CHARS`, 'empty' for an empty text; the other errors name what is wrong. */
export async function readSanctionList(
  text: string,
  options: ReadListOptions = {},
): Promise<
  | { ok: true; list: ParsedList }
  | { ok: false; error: ListError; line?: number | undefined; message: string }
> {
  if (typeof text !== 'string') return { ok: false, error: 'bad-format', message: 'not text' };
  if (text.length > MAX_SANCTION_FILE_CHARS)
    return { ok: false, error: 'too-large', message: 'too large' };
  const t = text.replace(/^\uFEFF/, '');
  if (t.trim() === '') return { ok: false, error: 'empty', message: 'empty' };
  const format = options.format ?? detectListFormat(t);
  const sl = createSlicer(options);
  const r =
    format === 'eu-xml'
      ? await readEuXml(chunksOf(t), sl)
      : format === 'gwg-csv'
        ? await readOwnCsv(t, sl)
        : await readOwnJsonl(t, sl);
  if ('error' in r)
    return {
      ok: false,
      error: r.error,
      line: 'line' in r ? (r.line as number | undefined) : undefined,
      message: r.message,
    };
  if (!r.ok) return { ok: false, error: 'bad-format', message: r.reason };
  return { ok: true, list: r.value };
}

function* chunksOf(t: string, size = 131_072): Generator<string> {
  for (let i = 0; i < t.length; i += size) yield t.slice(i, i + size);
}

/* ---------------------------------------------------------------- compact stored form */

const KIND_CODE: Record<EntryKind, string> = { person: 'p', gesellschaft: 'g', unbekannt: 'u' };
const CODE_KIND: Record<string, EntryKind> = { p: 'person', g: 'gesellschaft', u: 'unbekannt' };

/** One entry as one line of JSON: [id, kind, names, births, source, program]. */
export const entryLine = (e: SanctionEntry): string =>
  JSON.stringify([e.id, KIND_CODE[e.kind], e.names, e.births, e.source, e.program]);

/** Strict reader of one stored line; null when it is not exactly an entry. */
export function parseEntryLine(line: string): SanctionEntry | null {
  let a: unknown;
  try {
    a = JSON.parse(line) as unknown;
  } catch {
    return null;
  }
  if (!Array.isArray(a) || a.length !== 6) return null;
  const [id, k, names, births, source, program] = a as unknown[];
  if (typeof id !== 'string' || id === '' || id.length > MAX_SANCTION_ID_LENGTH) return null;
  if (typeof k !== 'string' || !Object.hasOwn(CODE_KIND, k)) return null;
  const strs = (v: unknown, max: number): v is string[] =>
    Array.isArray(v) && v.length <= max && v.every((x) => typeof x === 'string');
  if (
    !strs(names, MAX_SANCTION_ALIASES + 1) ||
    names.length === 0 ||
    names.some((n) => n.length > MAX_NAME_LENGTH * 2 || n === '')
  )
    return null;
  if (!strs(births, MAX_SANCTION_BIRTHS) || births.some((b) => cleanListBirth(b) !== b))
    return null;
  if (typeof source !== 'string' || typeof program !== 'string') return null;
  if (source.length > MAX_SANCTION_TEXT_LENGTH || program.length > MAX_SANCTION_TEXT_LENGTH)
    return null;
  return { id, kind: CODE_KIND[k] as EntryKind, names, births, source, program };
}

/** Names longer than this never come from `nameUsable` entries (kept for the reader above). */
export const MAX_STORED_NAME = MAX_NAME_LENGTH;
export const MAX_STORED_TOKENS = MAX_NAME_TOKENS;

export const fromListError = (): Result<never> => fail('bad-sanction-list');
