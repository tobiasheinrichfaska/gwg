import {
  AUDIT_LISTS,
  AUDIT_PERIOD,
  DUE_SOON_DAYS,
  DUNNING_STEPS,
  MAX_AUDIT_LOG_JSON,
  MAX_AUDIT_REPORT_CHARS,
  RETENTION_YEARS,
  REVIEW_INTERVAL_MONTHS,
  type AuditListKey,
} from './config.ts';
import { checkEditReason } from './edit.ts';
import { effectiveLegalForms } from './legalforms.ts';
import { mandatesFingerprint } from './merge.ts';
import { fail, ok, type DateKey, type Mandate, type Result } from './model.ts';
import { auditExceptions, type AuditExceptions } from './rules.ts';
import {
  appendAuditLogs,
  auditRecordOf,
  recordEntry,
  type AppState,
  type AuditLogEntry,
  type MergeIssue,
} from './store.ts';
import { sanctionBlocking } from './sanctionState.ts';
import { isDateKey } from './time.ts';

/*
 * The yearly audit (round 28, decision Tobias): the five exception lists of `auditExceptions` as a procedure. PURE functions on
 * `AppState`: nothing is saved here (the caller saves through the one `commit`), nothing reads the clock ("today" is a parameter),
 * the stored state is never changed in place.
 *
 * `closeAudit` is the PROOF: it writes a log entry 'audit-closed' (reference date, numbers per list, the exceptions with their
 * reasons as canonical `data.json`, a checksum of the mandate list). A closed audit is never changed: the log only grows, a new
 * run is a new entry. The tool decides nothing legally: the audit says what the stored data shows against the firm's own proposal
 * (periods, intervals), a human signs off. "Everything in order" is only said when the lists are empty AND no open finding exists.
 */

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const stateShapeOk = (state: unknown): state is AppState =>
  isRecord(state) &&
  Array.isArray(state.mandates) &&
  Array.isArray(state.logs) &&
  Array.isArray(state.riskGroups) &&
  Array.isArray(state.issues);

const LIST_SET: ReadonlySet<string> = new Set(AUDIT_LISTS);

/** Number of mandates in each of the five lists. */
export type AuditCounts = Record<AuditListKey, number>;

export function auditCounts(e: AuditExceptions): AuditCounts {
  return {
    unclassified: e.unclassified.length,
    unidentified: e.unidentified.length,
    stalled: e.stalled.length,
    overdue: e.overdue.length,
    invalid: e.invalid.length,
  };
}

/** Total number of entries in the five lists (a mandate in two lists counts twice: it is two exceptions). */
export const auditTotal = (e: AuditExceptions): number =>
  AUDIT_LISTS.reduce((n, k) => n + e[k].length, 0);

/** The key of one exception (list and mandate number) in the `reasons` map. The list names contain no '|'. */
export const auditKey = (list: AuditListKey, id: string): string => `${list}|${id}`;

/** One exception with its reason, as stored in the log entry. */
export interface AuditExceptionRecord {
  list: AuditListKey;
  id: string;
  reason: string;
}

/** Reasons by `auditKey`; only own keys count. */
export type AuditReasons = Readonly<Record<string, string>>;

/** Is `today` inside the planned period (1 to 30 November, a proposal)? Not enforced by anything. */
export function inAuditPeriod(today: DateKey): boolean {
  if (!isDateKey(today)) return false;
  const month = Number(today.slice(5, 7));
  const day = Number(today.slice(8, 10));
  const from = AUDIT_PERIOD.fromMonth * 100 + AUDIT_PERIOD.fromDay;
  const to = AUDIT_PERIOD.toMonth * 100 + AUDIT_PERIOD.toDay;
  const at = month * 100 + day;
  return at >= from && at <= to;
}

/** The exceptions that still have no usable reason (`checkEditReason`: at least 3 letters or digits), in list order. */
export function missingReasons(
  exceptions: AuditExceptions,
  reasons: AuditReasons,
): { list: AuditListKey; id: string }[] {
  const out: { list: AuditListKey; id: string }[] = [];
  for (const list of AUDIT_LISTS)
    for (const m of exceptions[list]) {
      const key = auditKey(list, m.id);
      if (!isRecord(reasons) || !Object.hasOwn(reasons, key) || !checkEditReason(reasons[key]).ok)
        out.push({ list, id: m.id });
    }
  return out;
}

const sameIds = (a: readonly Mandate[], b: readonly Mandate[]): boolean =>
  a.length === b.length && a.every((m, i) => m.id === b[i]?.id);

function sameExceptions(a: AuditExceptions, b: unknown): boolean {
  if (!isRecord(b)) return false;
  for (const k of AUDIT_LISTS) {
    const other = b[k];
    if (!Array.isArray(other) || !sameIds(a[k], other as Mandate[])) return false;
  }
  return true;
}

/* ---------------------------------------------------------------- closing */

export interface AuditClose {
  /** The new state (the log has the new entries). `generation` is not raised: `saveState` does that. */
  state: AppState;
  /** The entries appended: first 'audit-closed', then the continuation 'audit-exceptions' entries (rare, see `auditsOf`). */
  entries: AuditLogEntry[];
  stichtag: DateKey;
  counts: AuditCounts;
  /** Exceptions with their reasons (also in the entries). */
  exceptions: AuditExceptionRecord[];
  openIssues: number;
  mandateCount: number;
  /** Checksum of the mandate list (`mandatesFingerprint`). */
  fingerprint: string;
  /** Empty lists AND no open finding AND at least one mandate: the only case in which the page may say "in order". */
  clean: boolean;
  /** The reference date lies before today (the user confirmed that the stored stand of today was used). */
  pastStichtag: boolean;
}

export interface CloseAuditOptions {
  /**
   * Required (true) when the reference date lies before `today`: the lists are computed from the state stored TODAY, gwg cannot
   * rebuild the stand of the reference date. Without it: 'needs-confirmation', nothing written.
   */
  acknowledgePast?: boolean;
}

/** The record behind an 'audit-closed' entry (`data.json`). The exceptions in `exceptions` are the first part; `exceptionParts` entries follow. */
export interface AuditClosedRecord {
  stichtag: DateKey;
  closedOn: DateKey;
  basedOnGeneration: number;
  mandateCount: number;
  fingerprint: string;
  counts: AuditCounts;
  exceptionCount: number;
  reasonedCount: number;
  openIssues: number;
  /** Round 34: open, deferred and confirmed sanctions hits of the last run (they make `clean` false); entries of earlier rounds have none. */
  openSanctionHits?: number;
  clean: boolean;
  /** The day the lists were really computed (the closing day): the stored state of THAT day, never a rebuilt past stand. */
  computedOn: DateKey;
  /** The reference date lies before the day of computing: the proof does not show the stand of the reference date. */
  pastStichtag: boolean;
  exceptions: AuditExceptionRecord[];
  exceptionParts: number;
}

/** The record behind a continuation entry 'audit-exceptions' (the exceptions that did not fit into `MAX_AUDIT_LOG_JSON`). */
export interface AuditExceptionsRecord {
  stichtag: DateKey;
  closedOn: DateKey;
  part: number;
  of: number;
  exceptions: AuditExceptionRecord[];
}

/** Room kept free in a record for everything but the exception list (summary fields, keys). */
const FIRST_OVERHEAD = 1200;
const PART_OVERHEAD = 400;

/** Splits the exceptions into chunks that each fit into one log entry; null when a single exception is already too big. */
function chunkExceptions(list: readonly AuditExceptionRecord[]): AuditExceptionRecord[][] | null {
  const chunks: AuditExceptionRecord[][] = [[]];
  let size = 0;
  let budget = MAX_AUDIT_LOG_JSON - FIRST_OVERHEAD;
  for (const e of list) {
    const n = JSON.stringify(e).length + 1;
    if (n > MAX_AUDIT_LOG_JSON - PART_OVERHEAD) return null;
    if (size + n > budget) {
      chunks.push([]);
      size = 0;
      budget = MAX_AUDIT_LOG_JSON - PART_OVERHEAD;
    }
    (chunks[chunks.length - 1] as AuditExceptionRecord[]).push(e);
    size += n;
  }
  return chunks;
}

/**
 * Closes the yearly audit for a reference date and writes the proof into the log. `seen` is the exception lists the user was
 * shown (from `auditExceptions` at `stichtag`): the lists are computed AGAIN here from the given state and must be the same
 * ('stale-state' otherwise, nothing written: a stand that changed since the lists were shown cannot be signed off blind).
 * `reasons` holds one reason per exception (`auditKey(list, mandate number)`, at least `EDIT_REASON_MIN_ALNUM` letters or
 * digits); with empty lists none is needed. Results in this order: 'bad-response' (shape), 'bad-date' (reference date or today
 * invalid, or the reference date after today), 'needs-confirmation' (reference date before today without
 * `options.acknowledgePast`), 'stale-state', 'bad-edit-reason' (an exception without a usable reason: the audit is NOT
 * closed), 'too-large' (log full or one exception too large: nothing applied).
 *
 * A reference date before today (`pastStichtag`): the deadlines are measured against the reference date, but the data is the stand
 * stored TODAY (`computedOn`); dates after TODAY (not after the reference date) make a record 'invalid'. Entry and export say so.
 *
 * The entry 'audit-closed' holds: reference date, closing day, generation of the state, number of mandates, checksum of the
 * mandate list, numbers per list, the exceptions with their reasons (canonical `data.json`), the number of open findings
 * (`state.issues`) and `clean`. When the list of exceptions does not fit into one entry, the rest follows in 'audit-exceptions'
 * entries appended in the same step (all or nothing). Nothing is ever replaced: a second run is a second entry.
 * Open findings and 'invalid' records do not block closing (the lists are the exceptions the user signed off one by one) but
 * are recorded and make `clean` false.
 */
export function closeAudit(
  state: AppState,
  stichtag: DateKey,
  seen: AuditExceptions,
  reasons: AuditReasons,
  today: DateKey,
  options: CloseAuditOptions = {},
): Result<AuditClose> {
  if (!stateShapeOk(state) || !isRecord(seen) || !isRecord(reasons)) return fail('bad-response');
  if (!isDateKey(today) || !isDateKey(stichtag) || stichtag > today) return fail('bad-date');
  const pastStichtag = stichtag < today;
  if (pastStichtag && !(isRecord(options) && options.acknowledgePast === true))
    return fail('needs-confirmation');
  const forms = effectiveLegalForms(state.legalFormBook);
  const now = auditExceptions(state.mandates, stichtag, state.riskGroups, forms, today);
  if (!sameExceptions(now, seen)) return fail('stale-state');
  if (missingReasons(now, reasons).length > 0) return fail('bad-edit-reason');

  const exceptions: AuditExceptionRecord[] = [];
  for (const list of AUDIT_LISTS)
    for (const m of now[list]) {
      const reason = checkEditReason(reasons[auditKey(list, m.id)]);
      if (!reason.ok) return fail('bad-edit-reason');
      exceptions.push({ list, id: m.id, reason: reason.value });
    }
  const counts = auditCounts(now);
  const openIssues = state.issues.length;
  const mandateCount = state.mandates.length;
  const fingerprint = mandatesFingerprint(state.mandates);
  const openSanctionHits = sanctionBlocking(state.sanctions);
  const clean =
    exceptions.length === 0 && openIssues === 0 && openSanctionHits === 0 && mandateCount > 0;

  const chunks = chunkExceptions(exceptions);
  if (chunks === null) return fail('too-large');
  const [first = [], ...rest] = chunks;
  const record: AuditClosedRecord = {
    stichtag,
    closedOn: today,
    basedOnGeneration: state.generation,
    mandateCount,
    fingerprint,
    counts,
    exceptionCount: exceptions.length,
    reasonedCount: exceptions.length,
    openIssues,
    openSanctionHits,
    clean,
    computedOn: today,
    pastStichtag,
    exceptions: first,
    exceptionParts: rest.length,
  };
  const entries: AuditLogEntry[] = [];
  const main = recordEntry(
    today,
    'audit-closed',
    pastStichtag
      ? `Jahresaudit abgeschlossen, Stichtag ${stichtag}, gerechnet am ${today} (Stand von heute, nicht vom Stichtag): ${exceptions.length} Ausnahmen begründet`
      : `Jahresaudit abgeschlossen, Stichtag ${stichtag}: ${exceptions.length} Ausnahmen begründet`,
    record,
  );
  if (!main.ok) return main;
  entries.push(main.value);
  for (const [i, chunk] of rest.entries()) {
    const part: AuditExceptionsRecord = {
      stichtag,
      closedOn: today,
      part: i + 1,
      of: rest.length,
      exceptions: chunk,
    };
    const e = recordEntry(
      today,
      'audit-exceptions',
      `Jahresaudit, Stichtag ${stichtag}: Ausnahmen Teil ${i + 1} von ${rest.length}`,
      part,
    );
    if (!e.ok) return e;
    entries.push(e.value);
  }
  const logs = appendAuditLogs(state.logs, entries);
  if (!logs.ok) return logs;
  return ok({
    state: { ...state, logs: logs.value },
    entries: logs.value.slice(logs.value.length - entries.length),
    stichtag,
    counts,
    exceptions,
    openIssues,
    mandateCount,
    fingerprint,
    clean,
    pastStichtag,
  });
}

/* ---------------------------------------------------------------- reading earlier audits */

/** An earlier audit as read back from the log. */
export interface ClosedAudit {
  /** Day of the entry (the closing day). */
  at: DateKey;
  stichtag: DateKey;
  closedOn: DateKey;
  basedOnGeneration: number;
  mandateCount: number;
  fingerprint: string;
  counts: AuditCounts;
  exceptionCount: number;
  reasonedCount: number;
  openIssues: number;
  clean: boolean;
  /** The day the lists were computed (entries from before round 29 have none stored: the closing day) and whether the reference date lay before it. */
  computedOn: DateKey;
  pastStichtag: boolean;
  /** The exceptions with their reasons; when `complete` is false some continuation entries are missing (e.g. archived by a rotation). */
  exceptions: AuditExceptionRecord[];
  complete: boolean;
}

const isCount = (v: unknown): v is number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;

function exceptionRecordsOf(v: unknown): AuditExceptionRecord[] | null {
  if (!Array.isArray(v)) return null;
  const out: AuditExceptionRecord[] = [];
  for (const e of v) {
    if (
      !isRecord(e) ||
      typeof e.list !== 'string' ||
      !LIST_SET.has(e.list) ||
      typeof e.id !== 'string' ||
      typeof e.reason !== 'string'
    )
      return null;
    out.push({ list: e.list as AuditListKey, id: e.id, reason: e.reason });
  }
  return out;
}

function closedRecordOf(r: unknown): AuditClosedRecord | null {
  if (!isRecord(r) || !isRecord(r.counts)) return null;
  const counts = {} as AuditCounts;
  for (const k of AUDIT_LISTS) {
    const n = (r.counts as Record<string, unknown>)[k];
    if (!isCount(n)) return null;
    counts[k] = n;
  }
  const exceptions = exceptionRecordsOf(r.exceptions);
  if (
    exceptions === null ||
    !isDateKey(r.stichtag) ||
    !isDateKey(r.closedOn) ||
    !isCount(r.basedOnGeneration) ||
    !isCount(r.mandateCount) ||
    typeof r.fingerprint !== 'string' ||
    !isCount(r.exceptionCount) ||
    !isCount(r.reasonedCount) ||
    !isCount(r.openIssues) ||
    typeof r.clean !== 'boolean' ||
    !isCount(r.exceptionParts)
  )
    return null;
  return {
    stichtag: r.stichtag,
    closedOn: r.closedOn,
    basedOnGeneration: r.basedOnGeneration,
    mandateCount: r.mandateCount,
    fingerprint: r.fingerprint,
    counts,
    exceptionCount: r.exceptionCount,
    reasonedCount: r.reasonedCount,
    openIssues: r.openIssues,
    clean: r.clean,
    computedOn: isDateKey(r.computedOn) ? r.computedOn : r.closedOn,
    pastStichtag: typeof r.pastStichtag === 'boolean' ? r.pastStichtag : r.stichtag < r.closedOn,
    exceptions,
    exceptionParts: r.exceptionParts,
  };
}

/**
 * The earlier audits in the log, oldest first (log order). A continuation entry belongs to the 'audit-closed' entry directly
 * before it (they are appended together); one whose main entry was archived by `rotateAuditLog` is left out. `unreadable` counts
 * 'audit-closed' entries that do not read back as an audit (never skipped silently). Pure; one pass.
 */
export function auditsOf(logs: readonly AuditLogEntry[]): {
  audits: ClosedAudit[];
  unreadable: number;
} {
  const audits: ClosedAudit[] = [];
  let unreadable = 0;
  for (let i = 0; i < logs.length; i++) {
    const e = logs[i] as AuditLogEntry;
    if (e.kind !== 'audit-closed') continue;
    const r = auditRecordOf(e);
    const rec = r.ok ? closedRecordOf(r.value) : null;
    if (rec === null) {
      unreadable += 1;
      continue;
    }
    let exceptions = rec.exceptions;
    let complete = true;
    for (let p = 1; p <= rec.exceptionParts; p++) {
      const next = logs[i + p];
      const pr = next && next.kind === 'audit-exceptions' ? auditRecordOf(next) : null;
      const part = pr && pr.ok && isRecord(pr.value) ? pr.value : null;
      const list = part ? exceptionRecordsOf(part.exceptions) : null;
      if (
        !part ||
        list === null ||
        part.stichtag !== rec.stichtag ||
        part.closedOn !== rec.closedOn ||
        part.part !== p
      ) {
        complete = false;
        break;
      }
      exceptions = exceptions.concat(list);
    }
    if (exceptions.length !== rec.exceptionCount) complete = false;
    audits.push({
      at: e.at,
      stichtag: rec.stichtag,
      closedOn: rec.closedOn,
      basedOnGeneration: rec.basedOnGeneration,
      mandateCount: rec.mandateCount,
      fingerprint: rec.fingerprint,
      counts: rec.counts,
      exceptionCount: rec.exceptionCount,
      reasonedCount: rec.reasonedCount,
      openIssues: rec.openIssues,
      clean: rec.clean,
      computedOn: rec.computedOn,
      pastStichtag: rec.pastStichtag,
      exceptions,
      complete,
    });
    if (complete) i += rec.exceptionParts;
  }
  return { audits, unreadable };
}

/* ---------------------------------------------------------------- export for a reference date */

export const AUDIT_REPORT_FORMAT = 'gwg-audit-report';
export const AUDIT_REPORT_VERSION = 1;

/** Suggested file name of the export of a reference date. */
export const auditReportFileName = (stichtag: DateKey): string => `gwg-audit-${stichtag}.gwg.json`;

export interface AuditReportData {
  format: typeof AUDIT_REPORT_FORMAT;
  version: typeof AUDIT_REPORT_VERSION;
  notice: string;
  stichtag: DateKey;
  /** The day the lists were computed (the stored stand of that day); `pastStichtag`: the reference date lies before it. */
  computedOn: DateKey;
  pastStichtag: boolean;
  stichtagNote: string | null;
  basedOnGeneration: number;
  savedOn: DateKey;
  mandateCount: number;
  fingerprint: string;
  clean: boolean;
  counts: AuditCounts;
  lists: Record<AuditListKey, { id: string; name: string }[]>;
  openIssues: Pick<MergeIssue, 'id' | 'kind' | 'since' | 'lastSeen' | 'text'>[];
  closedAudits: {
    closedOn: DateKey;
    computedOn: DateKey;
    pastStichtag: boolean;
    mandateCount: number;
    fingerprint: string;
    counts: AuditCounts;
    exceptionCount: number;
    openIssues: number;
    clean: boolean;
    complete: boolean;
    exceptions: AuditExceptionRecord[];
  }[];
  settings: {
    note: string;
    reviewIntervalMonths: Record<string, number>;
    dunningStepsDays: Record<string, number>;
    retentionYears: number;
    dueSoonDays: number;
  };
  riskGroups: { id: string; name: string; riskClass: string }[];
}

export interface AuditReport {
  fileName: string;
  /** The file content: pretty-printed JSON, unencrypted by decision. */
  json: string;
  data: AuditReportData;
}

export const AUDIT_PAST_NOTE =
  'Der Stichtag liegt vor dem Tag der Berechnung. Gerechnet wurde mit dem am Berechnungstag gespeicherten Stand der Mandate, nicht mit dem Stand am Stichtag; gwg kann einen früheren Stand nicht wiederherstellen.';

export const AUDIT_REPORT_NOTICE =
  'Dieser Export ist UNVERSCHLÜSSELT (Entscheidung): er enthält Mandantennummern und -namen. Für den Schutz der Datei (Ablage, Sicherung, Weitergabe) ist der nachgelagerte Prozess zuständig. Die Zahlen und Fristen rechnet gwg nach den Einstellungen der Kanzlei (Startvorschlag, keine gesetzliche Vorgabe); der Export entscheidet nichts rechtlich, ein Mensch zeichnet ab.';

/**
 * Export for a reference date: the five exception lists as computed for `stichtag` from the stored state, the open findings, the
 * audits already closed for this reference date (with their reasons) and the settings the numbers come from. Pure and
 * deterministic (no clock: the state's generation and `savedOn` say which stand it is). `computedOn` is the day of computing
 * (default: the reference date); when it lies after the reference date the report says so (`pastStichtag`, `stichtagNote`).
 * 'bad-date' for an invalid reference date or a `computedOn` that is invalid or before it, 'bad-response' for a state of the
 * wrong shape, 'too-large' above `MAX_AUDIT_REPORT_CHARS`. The file is a JSON text, never a CSV or a PDF.
 */
export function auditReport(
  state: AppState,
  stichtag: DateKey,
  computedOn: DateKey = stichtag,
): Result<AuditReport> {
  if (!stateShapeOk(state)) return fail('bad-response');
  if (!isDateKey(stichtag) || !isDateKey(computedOn) || computedOn < stichtag)
    return fail('bad-date');
  const pastStichtag = stichtag < computedOn;
  const forms = effectiveLegalForms(state.legalFormBook);
  const e = auditExceptions(state.mandates, stichtag, state.riskGroups, forms, computedOn);
  const counts = auditCounts(e);
  const lists = {} as AuditReportData['lists'];
  for (const k of AUDIT_LISTS) lists[k] = e[k].map((m) => ({ id: m.id, name: m.name }));
  const { audits } = auditsOf(state.logs);
  const data: AuditReportData = {
    format: AUDIT_REPORT_FORMAT,
    version: AUDIT_REPORT_VERSION,
    notice: AUDIT_REPORT_NOTICE,
    stichtag,
    computedOn,
    pastStichtag,
    stichtagNote: pastStichtag ? AUDIT_PAST_NOTE : null,
    basedOnGeneration: state.generation,
    savedOn: state.savedOn,
    mandateCount: state.mandates.length,
    fingerprint: mandatesFingerprint(state.mandates),
    clean:
      auditTotal(e) === 0 &&
      state.issues.length === 0 &&
      sanctionBlocking(state.sanctions) === 0 &&
      state.mandates.length > 0,
    counts,
    lists,
    openIssues: state.issues.map((i) => ({
      id: i.id,
      kind: i.kind,
      since: i.since,
      lastSeen: i.lastSeen,
      text: i.text,
    })),
    closedAudits: audits
      .filter((a) => a.stichtag === stichtag)
      .map((a) => ({
        closedOn: a.closedOn,
        computedOn: a.computedOn,
        pastStichtag: a.pastStichtag,
        mandateCount: a.mandateCount,
        fingerprint: a.fingerprint,
        counts: a.counts,
        exceptionCount: a.exceptionCount,
        openIssues: a.openIssues,
        clean: a.clean,
        complete: a.complete,
        exceptions: a.exceptions,
      })),
    settings: {
      note: 'Startvorschlag der Kanzlei, keine gesetzliche Vorgabe: jede Kanzlei legt Intervalle, Mahnleiter und Fristen in ihrer Risikoanalyse fest.',
      reviewIntervalMonths: { ...REVIEW_INTERVAL_MONTHS },
      dunningStepsDays: Object.fromEntries(DUNNING_STEPS.map((s) => [s.stage, s.day])),
      retentionYears: RETENTION_YEARS,
      dueSoonDays: DUE_SOON_DAYS,
    },
    riskGroups: state.riskGroups.map((g) => ({ id: g.id, name: g.name, riskClass: g.riskClass })),
  };
  const json = JSON.stringify(data, null, 2);
  if (json.length > MAX_AUDIT_REPORT_CHARS) return fail('too-large');
  return ok({ fileName: auditReportFileName(stichtag), json, data });
}
