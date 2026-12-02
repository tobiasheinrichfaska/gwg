// View model of "System > Protokoll" (round 33), pure: filter, search and paging of the audit log (newest first), the readable details
// of one entry, the fill level. No React, no clock. The entries come from `state.logs` or from an archive file.
import {
  LOG_WARN_FRACTION,
  MAX_AUDIT_LOG,
  MAX_AUDIT_LOG_CHARS,
  auditLogChars,
  auditRecordOf,
  type AuditLogEntry,
} from '../../logic/index.ts';

export const LOG_PAGE_SIZE = 20;

export interface LogQuery {
  /** An entry kind or 'alle'. */
  kind: string;
  /** A mandate number or the name of a party (see `partyMatches`). */
  party: string;
  /** Free text over the day, the kind, the text and every detail. */
  search: string;
}

export const DEFAULT_LOG_QUERY: LogQuery = { kind: 'alle', party: '', search: '' };

/** Lower-case text of an entry as it is searched: day, kind (and its German name), text, the plain values of `data` and the record in `data.json`. */
export function entryHaystack(e: AuditLogEntry, kindLabel = ''): string {
  const parts: string[] = [e.at, e.kind, kindLabel, e.text];
  if (e.data) {
    for (const [k, v] of Object.entries(e.data)) {
      if (k === 'json') parts.push(String(v));
      else if (v !== null) parts.push(String(v));
    }
  }
  return parts.join('\n').toLowerCase();
}

/**
 * Does the haystack mention this mandate number or party? A query made only of digits matches as a whole number (200 does not find
 * 2001 or 12005), anything else as a part of a word or name. Case does not matter; an empty query matches everything.
 */
export function partyMatches(haystack: string, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (q === '') return true;
  if (/^\d+$/.test(q)) return new RegExp(`(^|[^0-9])${q}([^0-9]|$)`).test(haystack);
  return haystack.includes(q);
}

/** The indices (into `entries`) of the entries that pass the query, NEWEST FIRST. */
export function queryLog(
  entries: readonly AuditLogEntry[],
  q: LogQuery,
  /** The German name of a kind: the search finds it too. */
  labelOfKind: (kind: string) => string = () => '',
): number[] {
  const search = q.search.trim().toLowerCase();
  const party = q.party.trim();
  const out: number[] = [];
  const needsText = search !== '' || party !== '';
  for (let i = entries.length - 1; i >= 0; i--) {
    const e = entries[i] as AuditLogEntry;
    if (q.kind !== 'alle' && e.kind !== q.kind) continue;
    if (needsText) {
      const hay = entryHaystack(e, labelOfKind(e.kind));
      if (search !== '' && !hay.includes(search)) continue;
      if (party !== '' && !partyMatches(hay, party)) continue;
    }
    out.push(i);
  }
  return out;
}

/** Entries per kind (for the filter). */
export function kindCounts(entries: readonly AuditLogEntry[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const e of entries) out[e.kind] = (out[e.kind] ?? 0) + 1;
  return out;
}

export interface DetailLine {
  /** Path of the value, labels joined with ' › '. */
  label: string;
  value: string;
}

export interface EntryDetail {
  lines: DetailLine[];
  /** The reason of the entry (a field `reason` of the record or of `data`), shown first. */
  reason: string | null;
  /** The entry has a record that could not be read. */
  unreadable: boolean;
}

const MAX_LINES = 120;
const MAX_VALUE = 400;
const MAX_ITEMS = 25;
const MAX_DEPTH = 5;

/**
 * The details of an entry for reading: the plain values of `data` and, for an entry with a record (`data.json`, read by
 * `auditRecordOf`), every value of the record with the old and new values and the reason. Long lists are cut with a count, deep
 * nesting is written as text. `labelOf(key)` turns a key into words.
 */
export function entryDetail(e: AuditLogEntry, labelOf: (key: string) => string): EntryDetail {
  const lines: DetailLine[] = [];
  let reason: string | null = null;
  let cut = 0;
  const push = (path: string[], value: string) => {
    if (lines.length >= MAX_LINES) {
      cut++;
      return;
    }
    lines.push({
      label: path.map((p) => (/^\d+$/.test(p) ? `Nr. ${Number(p) + 1}` : labelOf(p))).join(' › '),
      value: value.length > MAX_VALUE ? `${value.slice(0, MAX_VALUE)} …` : value,
    });
  };
  const walk = (v: unknown, path: string[], depth: number) => {
    if (v === null || v === undefined) return push(path, '–');
    if (typeof v === 'string') return push(path, v === '' ? '(leer)' : v);
    if (typeof v === 'number' || typeof v === 'boolean')
      return push(path, typeof v === 'boolean' ? (v ? 'ja' : 'nein') : String(v));
    if (depth >= MAX_DEPTH) return push(path, JSON.stringify(v));
    if (Array.isArray(v)) {
      if (v.length === 0) return push(path, '(leer)');
      v.slice(0, MAX_ITEMS).forEach((x, i) => walk(x, [...path, String(i)], depth + 1));
      if (v.length > MAX_ITEMS) push([...path, '…'], `${v.length - MAX_ITEMS} weitere`);
      return;
    }
    const keys = Object.keys(v as object);
    if (keys.length === 0) return push(path, '(leer)');
    for (const k of keys) walk((v as Record<string, unknown>)[k], [...path, k], depth + 1);
  };
  let unreadable = false;
  if (e.data) {
    for (const [k, v] of Object.entries(e.data)) {
      if (k === 'json') continue;
      if (k === 'reason' && typeof v === 'string') reason = v;
      walk(v, [k], 1);
    }
    if (typeof e.data.json === 'string') {
      const r = auditRecordOf(e);
      if (!r.ok) unreadable = true;
      else {
        const rec = r.value;
        if (rec !== null && typeof rec === 'object' && !Array.isArray(rec)) {
          const rr = (rec as Record<string, unknown>).reason;
          if (typeof rr === 'string') reason = rr;
        }
        walk(rec, [], 0);
      }
    }
  }
  if (cut > 0) lines.push({ label: '…', value: `${cut} weitere Werte nicht gezeigt` });
  // a record at the top level has an empty path: drop the empty label of single values
  return {
    lines: lines.map((l) => ({ ...l, label: l.label === '' ? '–' : l.label })),
    reason,
    unreadable,
  };
}

export interface LogFill {
  count: number;
  maxCount: number;
  chars: number;
  maxChars: number;
  /** Share of the fuller of the two limits, 0 to 1 (1 = full: new entries are refused). */
  share: number;
  /** From `LOG_WARN_FRACTION` on. */
  warn: boolean;
}

/** How full the log is: entries against `MAX_AUDIT_LOG` and characters against `MAX_AUDIT_LOG_CHARS` (the log is refused at either). */
export function logFill(logs: readonly AuditLogEntry[]): LogFill {
  const chars = auditLogChars(logs);
  const share = Math.min(1, Math.max(logs.length / MAX_AUDIT_LOG, chars / MAX_AUDIT_LOG_CHARS));
  return {
    count: logs.length,
    maxCount: MAX_AUDIT_LOG,
    chars,
    maxChars: MAX_AUDIT_LOG_CHARS,
    share,
    warn: share >= LOG_WARN_FRACTION,
  };
}
