import { SANCTION_THRESHOLDS } from './config.ts';
import type {
  DateKey,
  Person,
  Result,
  SanctionCheck,
  SanctionClass,
  SanctionDecision,
} from './model.ts';
import { fail, ok } from './model.ts';
import type { PartialDate } from './sanctions.ts';
import { classifyMatch, nameSimilarity, normalizeName } from './sanctions.ts';
import { daysBetween, isDateKey } from './time.ts';

/** Starting proposal, not law: a list older than this many days is reported as stale. */
export const SANCTION_LIST_MAX_AGE_DAYS = 7;

export type EntryType = 'person' | 'unternehmen' | 'sonstige';

export interface SanctionEntry {
  id: string;
  type: EntryType;
  names: string[];
  births: PartialDate[];
}

export interface SanctionIndex {
  /** Date the list was generated (from the file); null if the file had none. */
  listDate: DateKey | null;
  entries: SanctionEntry[];
}

export interface ScreenHit {
  entryId: string;
  entryName: string;
  similarity: number;
  result: SanctionClass;
}

// ---------------------------------------------------------------------------
// XML scanning
// ---------------------------------------------------------------------------

/*
 * UNVERIFIED format assumption (EU consolidated financial sanctions list, XML):
 *   <export generationDate="2026-11-20T..." ...>
 *     <sanctionEntity logicalId="123" ...>
 *       <subjectType code="person|enterprise" .../>
 *       <nameAlias wholeName=".." firstName=".." lastName=".." .../>
 *       <birthdate birthdate="1970-05-01" year="1970" .../>
 *     </sanctionEntity>
 *   </export>
 * The scanner is deliberately lenient: namespace prefixes are ignored, attributes may be missing,
 * elements may be self-closing or not, unknown elements are skipped. Check against a real file.
 */

// Attribute values may contain '>'; the alternatives start with different characters, so no backtracking blow-up.
const TAG_RE = /<(\/?)([A-Za-z_][\w:.-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>/g;
const ATTR_RE = /([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

function decodeEntities(s: string): string {
  if (!s.includes('&')) return s;
  return s.replace(/&(#x[0-9a-fA-F]{1,6}|#\d{1,7}|amp|lt|gt|quot|apos);/g, (m, e: string) => {
    switch (e) {
      case 'amp':
        return '&';
      case 'lt':
        return '<';
      case 'gt':
        return '>';
      case 'quot':
        return '"';
      case 'apos':
        return "'";
    }
    const code = e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    if (!Number.isFinite(code) || code < 0 || code > 0x10ffff || (code >= 0xd800 && code < 0xe000))
      return m;
    return String.fromCodePoint(code);
  });
}

function parseAttrs(raw: string): Map<string, string> {
  const out = new Map<string, string>();
  ATTR_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = ATTR_RE.exec(raw)) !== null) {
    const name = m[1] ?? '';
    if (!out.has(name)) out.set(name, decodeEntities(m[2] ?? m[3] ?? ''));
  }
  return out;
}

const localName = (n: string) => n.slice(n.lastIndexOf(':') + 1).toLowerCase();
const clean = (s: string | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();

function birthOf(attrs: Map<string, string>): PartialDate {
  const full = clean(attrs.get('birthdate'));
  const m = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?/.exec(full);
  if (m) {
    // Keep as much precision as the file has; a zero month/day means "unknown".
    if (m[2] && m[2] !== '00') {
      if (m[3] && m[3] !== '00') return `${m[1]}-${m[2]}-${m[3]}`;
      return `${m[1]}-${m[2]}`;
    }
    return m[1] ?? null;
  }
  const year = clean(attrs.get('year'));
  return /^\d{4}$/.test(year) ? year : null;
}

interface Draft {
  id: string;
  type: EntryType;
  names: Set<string>;
  births: Set<string>;
}

/** Reads the EU list XML text into a compact index. Single pass, no DOM. */
export function parseSanctionList(xml: string): Result<SanctionIndex> {
  if (typeof xml !== 'string' || xml.length === 0) return fail('bad-list');
  let listDate: DateKey | null = null;
  const entries: SanctionEntry[] = [];
  let entities = 0;
  let cur: Draft | null = null;

  const finish = () => {
    if (cur && cur.names.size > 0) {
      entries.push({
        id: cur.id,
        type: cur.type,
        names: [...cur.names],
        births: [...cur.births],
      });
    }
    cur = null;
  };

  TAG_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = TAG_RE.exec(xml)) !== null) {
    const closing = m[1] === '/';
    const name = localName(m[2] ?? '');
    const rawAttrs = m[3] ?? '';
    if (closing) {
      if (name === 'sanctionentity') finish();
      continue;
    }
    const selfClosing = rawAttrs.trimEnd().endsWith('/');
    if (name === 'export') {
      if (listDate === null) {
        const g = clean(parseAttrs(rawAttrs).get('generationDate')).slice(0, 10);
        if (isDateKey(g)) listDate = g;
      }
    } else if (name === 'sanctionentity') {
      finish();
      entities++;
      const a = parseAttrs(rawAttrs);
      cur = {
        id: clean(a.get('logicalId')) || clean(a.get('id')) || String(entities),
        type: 'sonstige',
        names: new Set(),
        births: new Set(),
      };
      if (selfClosing) finish();
    } else if (cur) {
      const a = parseAttrs(rawAttrs);
      if (name === 'subjecttype') {
        const code = clean(a.get('code') ?? a.get('classificationCode')).toLowerCase();
        cur.type =
          code === 'person' ? 'person' : code === 'enterprise' ? 'unternehmen' : 'sonstige';
      } else if (name === 'namealias') {
        let whole = clean(a.get('wholeName'));
        if (!whole) whole = clean(`${a.get('firstName') ?? ''} ${a.get('lastName') ?? ''}`);
        if (whole) cur.names.add(whole);
      } else if (name === 'birthdate') {
        const b = birthOf(a);
        if (b !== null) cur.births.add(b);
      }
    }
  }
  finish();
  if (entities === 0) return fail('bad-list');
  return ok({ listDate, entries });
}

// ---------------------------------------------------------------------------
// Serialization
// ---------------------------------------------------------------------------

/** Compact JSON text of the index (kept in the vault instead of the 26 MB XML). */
export function serializeIndex(index: SanctionIndex): string {
  return JSON.stringify({
    v: 1,
    d: index.listDate,
    e: index.entries.map((e) => [e.id, e.type, e.names, e.births]),
  });
}

const isStringArray = (x: unknown): x is string[] =>
  Array.isArray(x) && x.every((s) => typeof s === 'string');

export function deserializeIndex(text: string): Result<SanctionIndex> {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return fail('bad-list');
  }
  if (typeof raw !== 'object' || raw === null) return fail('bad-list');
  const r = raw as { v?: unknown; d?: unknown; e?: unknown };
  if (r.v !== 1 || !Array.isArray(r.e)) return fail('bad-list');
  if (r.d !== null && !isDateKey(r.d)) return fail('bad-list');
  const entries: SanctionEntry[] = [];
  for (const row of r.e as unknown[]) {
    if (!Array.isArray(row) || row.length !== 4) return fail('bad-list');
    const [id, type, names, births] = row as unknown[];
    if (typeof id !== 'string') return fail('bad-list');
    if (type !== 'person' && type !== 'unternehmen' && type !== 'sonstige') return fail('bad-list');
    if (!isStringArray(names)) return fail('bad-list');
    if (
      !Array.isArray(births) ||
      !births.every((b) => typeof b === 'string' && /^\d{4}(-\d{2}(-\d{2})?)?$/.test(b))
    )
      return fail('bad-list');
    entries.push({ id, type, names, births: births as string[] });
  }
  return ok({ listDate: (r.d as DateKey | null) ?? null, entries });
}

// ---------------------------------------------------------------------------
// Screening
// ---------------------------------------------------------------------------

const CHARS = 36;
const charIdx = (c: number) => (c >= 97 ? c - 97 : c - 48 + 26);

interface Prepared {
  name: string;
  /** Length of the normalized, word-sorted string (what nameSimilarity compares). */
  len: number;
  hist: Uint16Array;
}

function prepare(name: string): Prepared {
  const sorted = normalizeName(name).split(' ').filter(Boolean).sort().join(' ');
  const hist = new Uint16Array(CHARS);
  for (let i = 0; i < sorted.length; i++) {
    const c = sorted.charCodeAt(i);
    if (c !== 32) hist[charIdx(c)] = (hist[charIdx(c)] ?? 0) + 1;
  }
  return { name, len: sorted.length, hist };
}

/**
 * Cheap exact lower bounds of the edit distance: the length difference, and the multiset difference of
 * the characters (every edit repairs at most one missing and one surplus character). Returns false only
 * when the possible threshold cannot be reached, so no pair that could be a hit is ever dropped.
 */
function canReach(a: Prepared, b: Prepared): boolean {
  const longest = Math.max(a.len, b.len);
  if (longest === 0) return false;
  const maxDist = (1 - SANCTION_THRESHOLDS.possible) * longest + 1e-9;
  if (Math.abs(a.len - b.len) > maxDist) return false;
  let over = 0;
  let under = 0;
  for (let i = 0; i < CHARS; i++) {
    const d = (a.hist[i] ?? 0) - (b.hist[i] ?? 0);
    if (d > 0) over += d;
    else under -= d;
  }
  return Math.max(over, under) <= maxDist;
}

const preparedCache = new WeakMap<SanctionIndex, Prepared[][]>();
function preparedFor(index: SanctionIndex): Prepared[][] {
  let p = preparedCache.get(index);
  if (!p) {
    p = index.entries.map((e) => e.names.map(prepare));
    preparedCache.set(index, p);
  }
  return p;
}

const RANK: Record<SanctionClass, number> = { gruen: 0, gelb: 1, rot: 2 };

export interface ScreenOptions {
  /** Default true. Only for tests: false compares every pair without the pre-filter. */
  prefilter?: boolean;
}

export function screenPerson(
  person: Person,
  index: SanctionIndex,
  options: ScreenOptions = {},
): ScreenHit[] {
  const usePre = options.prefilter !== false;
  const full = `${person.firstName} ${person.lastName}`;
  const me = prepare(full);
  if (me.len === 0) return [];
  const prepared = preparedFor(index);
  const hits: ScreenHit[] = [];
  index.entries.forEach((entry, i) => {
    const births: PartialDate[] = entry.births.length > 0 ? entry.births : [null];
    let best: ScreenHit | null = null;
    for (const p of prepared[i] ?? []) {
      if (usePre && !canReach(me, p)) continue;
      const similarity = nameSimilarity(full, p.name);
      let result: SanctionClass = 'gruen';
      for (const b of births) {
        const c = classifyMatch(similarity, person.birth, b);
        if (RANK[c] > RANK[result]) result = c;
      }
      if (result === 'gruen') continue;
      if (
        !best ||
        RANK[result] > RANK[best.result] ||
        (result === best.result && similarity > best.similarity)
      ) {
        best = { entryId: entry.id, entryName: p.name, similarity, result };
      }
    }
    if (best) hits.push(best);
  });
  return hits.sort(
    (a, b) =>
      RANK[b.result] - RANK[a.result] ||
      b.similarity - a.similarity ||
      a.entryId.localeCompare(b.entryId),
  );
}

/** One check per hit; a person without a hit gets one green check (entryId null). */
export function screenAll(
  persons: Person[],
  index: SanctionIndex,
  today: DateKey,
): SanctionCheck[] {
  const out: SanctionCheck[] = [];
  for (const person of persons) {
    const hits = screenPerson(person, index);
    if (hits.length === 0) {
      out.push({
        personId: person.id,
        checkedOn: today,
        listDate: index.listDate,
        entryId: null,
        entryName: '',
        similarity: 0,
        result: 'gruen',
        decision: 'ausgeschlossen',
        reason: 'kein Treffer',
      });
      continue;
    }
    for (const h of hits) {
      out.push({
        personId: person.id,
        checkedOn: today,
        listDate: index.listDate,
        entryId: h.entryId,
        entryName: h.entryName,
        similarity: h.similarity,
        result: h.result,
        decision: 'offen',
        reason: '',
      });
    }
  }
  return out;
}

// eslint-disable-next-line no-control-regex
const CONTROL_RE = /[\u0000-\u001f\u007f-\u009f]/;

/** A human decides a yellow/red check. Excluding one needs a written reason (max 500 chars). */
export function decideCheck(
  check: SanctionCheck,
  decision: SanctionDecision,
  reason: string,
): Result<SanctionCheck> {
  if (decision !== 'ausgeschlossen' && decision !== 'bestaetigt') return fail('bad-status');
  if (typeof reason !== 'string') return fail('bad-risk-reason');
  const text = reason.trim();
  if (text.length > 500 || CONTROL_RE.test(text)) return fail('bad-risk-reason');
  if (decision === 'ausgeschlossen' && check.result !== 'gruen' && text === '') {
    return fail('bad-risk-reason');
  }
  return ok({ ...check, decision, reason: text });
}

/** Undecided yellow/red checks. */
export function openChecks(checks: SanctionCheck[]): SanctionCheck[] {
  return checks.filter((c) => c.result !== 'gruen' && c.decision === 'offen');
}

// ---------------------------------------------------------------------------
// List age
// ---------------------------------------------------------------------------

/** Days between the list date and today; null if the list has no date. */
export function listAgeDays(index: SanctionIndex, today: DateKey): number | null {
  return index.listDate === null || !isDateKey(today) ? null : daysBetween(index.listDate, today);
}

/** An undated list counts as stale. */
export function listIsStale(
  index: SanctionIndex,
  today: DateKey,
  maxDays: number = SANCTION_LIST_MAX_AGE_DAYS,
): boolean {
  const age = listAgeDays(index, today);
  return age === null || age > maxDays;
}
