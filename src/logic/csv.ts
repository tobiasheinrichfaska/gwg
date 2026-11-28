import { fail, ok, type Result } from './model.ts';

const DELIMITERS = [';', ',', '\t'] as const;

/** Picks the delimiter from the header line (first physical line): most frequent wins, ties prefer ';'. */
function detectDelimiter(text: string): string {
  const firstLine = text.split(/\r\n|\n|\r/, 1)[0] ?? '';
  let best = ';';
  let bestCount = 0;
  for (const d of DELIMITERS) {
    const count = firstLine.split(d).length - 1;
    if (count > bestCount) {
      best = d;
      bestCount = count;
    }
  }
  return best;
}

/**
 * Strict RFC-4180-style reader. Handles a UTF-8 BOM, CRLF/LF, quoted fields with `""` escapes and
 * embedded newlines; fully blank lines are ignored. Fails with 'bad-csv' on an unterminated quote,
 * a stray quote inside an unquoted field, text after a closing quote, or rows whose field count
 * differs from the first row. Never throws.
 */
export function parseCsv(text: string, delimiter?: string): Result<string[][]> {
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const delim = delimiter ?? detectDelimiter(src);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false; // inside quotes
  let wasQuoted = false; // current field started with a quote
  let rowHasQuote = false;
  let afterQuote = false; // closing quote seen, only delimiter/newline may follow

  const endField = (): void => {
    row.push(field);
    field = '';
    wasQuoted = false;
    afterQuote = false;
  };
  const endRow = (): void => {
    endField();
    const blank = row.length === 1 && row[0] === '' && !rowHasQuote;
    if (!blank) rows.push(row);
    row = [];
    rowHasQuote = false;
  };

  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          quoted = false;
          afterQuote = true;
        }
      } else field += c;
      continue;
    }
    if (c === delim) endField();
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      endRow();
    } else if (afterQuote) return fail('bad-csv');
    else if (c === '"') {
      if (field !== '' || wasQuoted) return fail('bad-csv');
      quoted = true;
      wasQuoted = true;
      rowHasQuote = true;
    } else field += c;
  }
  if (quoted) return fail('bad-csv');
  if (field !== '' || row.length > 0 || wasQuoted) endRow();

  const width = rows[0]?.length ?? 0;
  if (rows.some((r) => r.length !== width)) return fail('bad-csv');
  return ok(rows);
}

/**
 * Spreadsheet formula-injection guard: a cell that starts with = + - @ (or a tab / carriage return)
 * would be executed as a formula by Excel and friends, so it gets a leading single quote `'`
 * (spreadsheets show the quote as a text marker, not as content). Side effect: a negative number
 * like -5 is exported as '-5; this export is for people, not for round-tripping numbers.
 */
function neutralise(cell: string): string {
  return /^[=+\-@\t\r]/.test(cell) ? `'${cell}` : cell;
}

/** Writer counterpart: quotes fields containing delimiter, quote or newline; neutralises formulas. */
export function toCsv(rows: readonly (readonly string[])[], delimiter = ';'): string {
  const cell = (raw: string): string => {
    const s = neutralise(raw);
    return s.includes(delimiter) || /["\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
  };
  return rows.map((r) => r.map(cell).join(delimiter)).join('\r\n') + (rows.length ? '\r\n' : '');
}
