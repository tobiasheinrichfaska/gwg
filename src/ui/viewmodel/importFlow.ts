// Flow of "Mandanten > Import" without React: bytes -> text -> import result -> merge preview -> apply and save.
// All rules stay in src/logic/ (importMandates, mergeImport, applyMerge); this file only chains them, picks their inputs
// from the stored state and arranges the answers for display. No clock (the container's `todayKey` is passed in), no network.
import {
  IMPORT_SEPARATORS,
  MAX_IMPORT_BYTES,
  applyClarificationSnapshot,
  applyMerge,
  detectSeparator,
  effectiveLegalForms,
  fail,
  importMandates,
  legalFormSet,
  mergeImport,
  ok,
  previewSnapshotReplace,
  recordMergeIssues,
  retentionDueFrom,
  snapshotOf,
  type AppState,
  type ClarificationSnapshot,
  type DateKey,
  type DatevMandateField,
  type ImportRejected,
  type ImportResult,
  type LegalForm,
  type Mandate,
  type MergeChange,
  type MergeResult,
  type MergeScope,
  type MergeValue,
  type Reason,
  type Result,
  type SaveInfo,
  type Separator,
  type SnapshotReplacePreview,
} from '../../logic/index.ts';
import type { CheckedUpdater } from '../state/controller.ts';

/* ---------------------------------------------------------------- bytes to text */

export const ENCODINGS = ['utf-8', 'windows-1252'] as const;
export type Encoding = (typeof ENCODINGS)[number];
/** What a file was really read as: the chosen encoding, or UTF-16 when the file starts with a UTF-16 byte order mark. */
export type UsedEncoding = Encoding | 'utf-16le' | 'utf-16be';

export interface Decoded {
  text: string;
  /** What the bytes were read as (a UTF-16 BOM overrides the choice). */
  encoding: UsedEncoding;
  /** UTF-8 chosen but the bytes are not valid UTF-8: the file looks like Windows-1252 (the usual DATEV export). */
  invalidUtf8: boolean;
  /** The file starts with a UTF-16 BOM but is not valid UTF-16 (odd length, lone surrogate, UTF-32 BOM). */
  invalidUtf16: boolean;
  /**
   * The text is mojibake (`looksLikeMojibake`): a UTF-8 file read as Windows-1252 ('Ã¤' for 'ä'). Only Windows-1252 can set it
   * (a strict UTF-8 reading never produces it). The name stays for the tests of round 25.
   */
  looksLikeUtf8: boolean;
}

/* Windows-1252 as the browser decodes it (WHATWG table; the five undefined bytes 81 8D 8F 90 9D become U+0081 ...): char -> byte. */
const BYTE_OF_CHAR: Int16Array = (() => {
  const t = new Int16Array(65536).fill(-1);
  const dec = new TextDecoder('windows-1252');
  for (let b = 0; b < 256; b++) t[dec.decode(Uint8Array.of(b)).charCodeAt(0)] = b;
  return t;
})();

const NON_ASCII = /[\u0080-\uffff]/;

/**
 * Is this text what a UTF-8 file looks like when read as Windows-1252? Pure function over the WHOLE text, no sampling:
 * the text is mapped back to bytes with the same table the browser decodes with, then
 * (1) if every character maps back and the bytes are strictly valid UTF-8 with at least one non-ASCII character, the file is
 *     UTF-8 (a real Windows-1252 file has such byte patterns only by accident, e.g. only 'Ã' + 'Â' next to each other), or
 * (2) a MIXED file (UTF-8 parts plus single ANSI bytes, so (1) fails) holds a complete UTF-8 sequence that starts with
 *     'Ã', 'Â' or 'â' (the leads of umlauts, ß, the euro sign, typographic quotes and dashes): 'Ã¤', 'Ã–', 'â€“'.
 * A lone 'Ã' or 'Ã' + letter is NOT mojibake (a real Windows-1252 file). Limit: a Windows-1252 file in which EVERY non-ASCII
 * character happens to form valid UTF-8 (e.g. only the pair 'Ü' + '°') reads as mojibake; the user then sees the hint and the
 * import is blocked, which is the safe side.
 */
export function looksLikeMojibake(text: string): boolean {
  if (!NON_ASCII.test(text)) return false;
  const n = text.length;
  const bytes = new Uint8Array(n);
  let mapped = true;
  for (let i = 0; i < n; i++) {
    const c = text.charCodeAt(i);
    const b = c < 128 ? c : (BYTE_OF_CHAR[c] ?? -1);
    if (b < 0) {
      mapped = false;
      bytes[i] = 0x3f; // not a continuation byte: breaks every sequence
    } else bytes[i] = b;
  }
  if (mapped) {
    try {
      const back = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
      if (back !== text && NON_ASCII.test(back)) return true;
    } catch {
      /* not UTF-8 as a whole: look for sequences inside a mixed file */
    }
  }
  const cont = (i: number) => i < n && (bytes[i] ?? 0) >= 0x80 && (bytes[i] ?? 0) <= 0xbf;
  for (let i = 0; i < n; i++) {
    const b = bytes[i] ?? 0;
    if ((b === 0xc2 || b === 0xc3) && cont(i + 1)) return true;
    if (b === 0xe2 && cont(i + 1) && cont(i + 2)) return true;
  }
  return false;
}

/**
 * Bytes to text. UTF-8 is the default and strict: a byte sequence that is not UTF-8 is NOT decoded with replacement
 * characters (`text` is then empty and `invalidUtf8` set), so no damaged name can reach the stored state. A BOM is removed.
 * A UTF-16 BOM (FF FE / FE FF) is recognised whatever was chosen and read strictly as UTF-16 (without a BOM UTF-16 stays
 * unrecognised). Windows-1252 decodes every byte; `looksLikeUtf8` says the text is mojibake (the caller blocks the import).
 */
export function decodeBytes(bytes: Uint8Array, encoding: Encoding): Decoded {
  const bad = (over: Partial<Decoded>): Decoded => ({
    text: '',
    encoding,
    invalidUtf8: false,
    invalidUtf16: false,
    looksLikeUtf8: false,
    ...over,
  });
  if (
    bytes.length >= 2 &&
    ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff))
  ) {
    const le = bytes[0] === 0xff;
    const utf32 = le && bytes.length >= 4 && bytes[2] === 0 && bytes[3] === 0;
    if (utf32) return bad({ invalidUtf16: true });
    try {
      const text = new TextDecoder(le ? 'utf-16le' : 'utf-16be', {
        fatal: true,
        ignoreBOM: false,
      }).decode(bytes);
      return bad({ text, encoding: le ? 'utf-16le' : 'utf-16be' });
    } catch {
      return bad({ invalidUtf16: true });
    }
  }
  if (encoding === 'utf-8') {
    try {
      const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(bytes);
      return bad({ text });
    } catch {
      return bad({ invalidUtf8: true });
    }
  }
  const text = new TextDecoder('windows-1252').decode(bytes);
  return bad({ text, looksLikeUtf8: looksLikeMojibake(text) });
}

/** Too big to read at all (checked on `file.size` BEFORE the file is read); null = fine. */
export function fileSizeProblem(size: number): 'too-large' | null {
  return size > MAX_IMPORT_BYTES ? 'too-large' : null;
}

/* ---------------------------------------------------------------- reading the files */

export const SEPARATOR_CHOICES = ['auto', ...IMPORT_SEPARATORS] as const;
export type SeparatorChoice = (typeof SEPARATOR_CHOICES)[number];

export interface ImportInput {
  mandates: Uint8Array;
  /** Optional persons file. */
  persons: Uint8Array | null;
  encoding: Encoding;
  separator: SeparatorChoice;
}

export type FileRole = 'mandanten' | 'personen';

export interface ImportRun {
  result: ImportResult;
  /** What `detectSeparator` says for the mandates file (null: none or a tie); shown next to the choice. */
  detectedSeparator: Separator | null;
  /**
   * 'sieht-nach-utf8-aus' = mojibake (`looksLikeMojibake`): the preview may be shown, but applying is BLOCKED
   * (`importBlock`), no confirmation lifts it.
   */
  warnings: { kind: 'sieht-nach-utf8-aus'; file: FileRole }[];
  /** What each file was read as (a UTF-16 BOM overrides the choice); null = no such file. */
  readAs: Record<FileRole, UsedEncoding | null>;
}

export type ImportRunError =
  | { kind: 'kodierung'; file: FileRole }
  | { kind: 'utf16'; file: FileRole }
  | { kind: 'logik'; reason: Reason };

/** Why the import must not be applied although it was read (null: nothing in the way). Hard: no checkbox lifts it. */
export function importBlock(run: ImportRun | null | undefined): 'kodierung-kaputt' | null {
  return run && run.warnings.length > 0 ? 'kodierung-kaputt' : null;
}

/** Reads the files with the chosen encoding and separator and runs `importMandates` with the state's groups and legal forms. */
export function runImport(
  input: ImportInput,
  state: Pick<AppState, 'riskGroups' | 'legalFormBook'>,
): { ok: true; value: ImportRun } | { ok: false; error: ImportRunError } {
  const m = decodeBytes(input.mandates, input.encoding);
  if (m.invalidUtf16) return { ok: false, error: { kind: 'utf16', file: 'mandanten' } };
  if (m.invalidUtf8) return { ok: false, error: { kind: 'kodierung', file: 'mandanten' } };
  const p = input.persons ? decodeBytes(input.persons, input.encoding) : null;
  if (p?.invalidUtf16) return { ok: false, error: { kind: 'utf16', file: 'personen' } };
  if (p?.invalidUtf8) return { ok: false, error: { kind: 'kodierung', file: 'personen' } };
  const r = importMandates(m.text, {
    separator: input.separator,
    ...(p && { personsCsv: p.text }),
    groups: state.riskGroups,
    forms: legalFormSet(state.legalFormBook),
  });
  if (!r.ok) return { ok: false, error: { kind: 'logik', reason: r.reason } };
  const warnings: ImportRun['warnings'] = [];
  if (m.looksLikeUtf8) warnings.push({ kind: 'sieht-nach-utf8-aus', file: 'mandanten' });
  if (p?.looksLikeUtf8) warnings.push({ kind: 'sieht-nach-utf8-aus', file: 'personen' });
  return {
    ok: true,
    value: {
      result: r.value,
      detectedSeparator: detectSeparator(m.text),
      warnings,
      readAs: { mandanten: m.encoding, personen: p?.encoding ?? null },
    },
  };
}

/* ---------------------------------------------------------------- the import result in plain terms */

export interface SwallowedQuote {
  line: number;
  lines: number;
}

export interface ImportSummary {
  taken: number;
  rejected: number;
  /** Mandate numbers that stand more than once (none of their rows is taken over). */
  duplicates: number;
  /** Rows without a usable number (a stand cannot prove anything vanished). */
  unreadRows: number;
  /** Legal form questions (kinds of unknown spelling) and the records behind them. */
  questions: number;
  questionRecords: number;
  /** Parties of rejected rows that the sanctions screening cannot see yet. */
  unscreened: number;
  /** Persons file: relations found (not stored yet). */
  relations: number;
  empty: boolean;
  incomplete: boolean;
  swallowed: SwallowedQuote[];
}

export function summarizeImport(r: ImportResult): ImportSummary {
  const swallowed: SwallowedQuote[] = [];
  for (const x of r.rejected)
    if (x.reason === 'bad-quote' && x.swallowedLines !== undefined)
      swallowed.push({ line: x.line, lines: x.swallowedLines });
  return {
    taken: r.mandates.length,
    rejected: r.rejected.length,
    duplicates: r.duplicates.length,
    unreadRows: r.unreadMandateRows,
    questions: r.legalFormQuestions.length,
    questionRecords: r.legalFormQuestions.reduce((n, q) => n + q.count, 0),
    unscreened: r.unscreened.length,
    relations: r.relations.length,
    empty: r.empty,
    incomplete: r.incomplete,
    swallowed,
  };
}

/** The rejected rows shown so far: the first `shown`, and how many are left. */
export function rejectedPage(
  rejected: readonly ImportRejected[],
  shown: number,
): { items: readonly ImportRejected[]; rest: number } {
  const n = Math.max(0, Math.min(Math.floor(shown), rejected.length));
  return { items: rejected.slice(0, n), rest: rejected.length - n };
}

/* ---------------------------------------------------------------- merge preview */

/** The preview of an import against the stored state. The generation is bound in (`basedOnGeneration`). */
export function previewMerge(
  state: AppState,
  imported: ImportResult,
  scope: MergeScope,
): MergeResult {
  return mergeImport(
    state.mandates,
    imported,
    state.riskGroups,
    effectiveLegalForms(state.legalFormBook),
    { scope, generation: state.generation },
  );
}

export interface MergeCounts {
  added: number;
  changed: number;
  /** Changed mandates whose legal-form change alters the review duties. */
  dutyChanges: number;
  vanished: number;
  notInScope: number;
  notRead: number;
  /** Numbers shown only in a rejected row (not stored): open issues 'nicht-gelesen' (round 32). */
  rejectedNew: number;
  unconfirmed: number;
  invalid: number;
  conflicts: number;
  unchanged: number;
  notes: number;
}

export function mergeCounts(m: MergeResult): MergeCounts {
  return {
    added: m.added.length,
    changed: m.changed.length,
    dutyChanges: m.changed.filter((c) => c.duties?.changed === true).length,
    vanished: m.vanished.length,
    notInScope: m.notInScope.length,
    notRead: m.notRead.length,
    rejectedNew: (m.rejectedNew ?? []).length,
    unconfirmed: m.unconfirmed.length,
    invalid: m.invalid.length,
    conflicts: m.conflicts.length,
    unchanged: m.unchanged,
    notes: m.notes.length,
  };
}

/** A DATEV field value as text for the preview (key of a legal form -> label, boolean -> aktiv/inaktiv, none -> null). */
export function fieldValueText(
  field: DatevMandateField,
  v: MergeValue,
  forms: readonly LegalForm[],
  texts: { active: string; inactive: string },
  formatDate: (d: string) => string,
): string | null {
  if (v === null || v === '') return null;
  if (field === 'legalForm') return forms.find((f) => f.key === v)?.label ?? String(v);
  if (field === 'active') return v === true ? texts.active : texts.inactive;
  if (field === 'endedOn') return formatDate(String(v));
  return String(v);
}

export interface RetentionChange {
  before: DateKey | null;
  after: DateKey | null;
}

/**
 * Deletion date before and after, when the change touches the end date or the active state (null otherwise): the same
 * numbers the log entry `import-merge-change` stores. `retentionDueFrom` is the rule, not recomputed here.
 */
export function retentionChangeOf(
  c: MergeChange,
  stored: Mandate | undefined,
): RetentionChange | null {
  const ended = c.fields.find((f) => f.field === 'endedOn');
  const active = c.fields.find((f) => f.field === 'active');
  if (!ended && !active) return null;
  const dueOf = (v: MergeValue | undefined) => (typeof v === 'string' ? retentionDueFrom(v) : null);
  const unchangedEnd = stored?.endedOn ?? null;
  return {
    before: dueOf(ended ? ended.before : unchangedEnd),
    after: dueOf(ended ? ended.after : unchangedEnd),
  };
}

/** The changes of a preview with the stored mandate and the retention change, by number. */
export function changeViews(
  merge: MergeResult,
  stored: readonly Mandate[],
): {
  change: MergeChange;
  mandate: Mandate | undefined;
  name: string;
  retention: RetentionChange | null;
}[] {
  const byId = new Map<string, Mandate>();
  for (const m of stored) if (!byId.has(m.id)) byId.set(m.id, m);
  const merged = new Map(merge.mandates.map((m) => [m.id, m]));
  return merge.changed.map((change) => {
    const mandate = byId.get(change.id);
    return {
      change,
      mandate,
      name: merged.get(change.id)?.name ?? mandate?.name ?? '',
      retention: retentionChangeOf(change, mandate),
    };
  });
}

/* ---------------------------------------------------------------- apply */

export type ApplyMode = 'uebernehmen' | 'befunde';

/**
 * The relations an import would store (round 30): only when a persons file (or worker data) was read; without it the stored
 * relations stay (null). 'too-large' when a limit of the snapshot is exceeded.
 */
export function importSnapshot(
  run: ImportRun,
  today: DateKey,
): Result<ClarificationSnapshot | null> {
  if (run.readAs.personen === null) return ok(null);
  return snapshotOf(run.result, 'csv', today);
}

/**
 * What the import stores of the relations (round 32): with a persons file the whole snapshot (`withRelations` true: replaces the relations,
 * parties that fall out become `dropped`); without one the same snapshot is built from the mandates file alone and only questions, pending
 * mandate parties and rejected rows are updated (relations stay, `planMandatesUpdate`). 'too-large' when a limit of the snapshot is exceeded.
 */
export function importSnapshotPlan(
  run: ImportRun,
  today: DateKey,
): Result<{ snapshot: ClarificationSnapshot; withRelations: boolean }> {
  const sn = snapshotOf(run.result, 'csv', today);
  if (!sn.ok) return sn;
  return ok({ snapshot: sn.value, withRelations: run.readAs.personen !== null });
}

export type RelationsView =
  | { kind: 'error'; reason: Reason }
  /** Persons file: replaces the stored relations; `preview.plan` names who leaves and who comes. */
  | { kind: 'replace'; preview: SnapshotReplacePreview }
  /** No persons file: relations stay; new mandates have no relation data yet; questions and rejected rows are updated. */
  | {
      kind: 'update';
      preview: SnapshotReplacePreview;
      newMandates: { id: string; name: string }[];
    };

/**
 * What the import does to the stored relations: replaces them (persons file) or only updates the lists around the mandates (no persons
 * file; the new mandates are listed: they are screened as clients but their shareholders and representatives are missing until an import with a
 * persons file). With `merge` the preview counts the mandates AFTER the merge (new mandates are known).
 */
export function relationsView(
  state: AppState,
  run: ImportRun,
  today: DateKey,
  merge?: MergeResult,
): RelationsView {
  const sn = importSnapshotPlan(run, today);
  if (!sn.ok) return { kind: 'error', reason: sn.reason };
  const preview = previewSnapshotReplace(state, sn.value.snapshot, {
    withRelations: sn.value.withRelations,
    today,
    ...(merge && { mandates: merge.mandates }),
  });
  if (!preview.ok) return { kind: 'error', reason: preview.reason };
  if (sn.value.withRelations) return { kind: 'replace', preview: preview.value };
  const known = new Set(state.clarification ? Object.keys(state.clarification.mandateParties) : []);
  const fresh = (merge?.added ?? []).filter((m) => !known.has(m.id));
  return {
    kind: 'update',
    preview: preview.value,
    newMandates: fresh.map((m) => ({ id: m.id, name: m.name })),
  };
}

/**
 * The stored state after a merge, or the reason the merge cannot be applied to THIS state. With a `snapshot` (an import with
 * persons data) the stored relations are replaced in the SAME step: mandates, relations and log together, or nothing.
 */
export function applyToState(
  state: AppState,
  merge: MergeResult,
  mode: ApplyMode,
  today: DateKey,
  snapshot: ClarificationSnapshot | null = null,
  withRelations = true,
): Result<AppState> {
  if (mode === 'befunde') return recordMergeIssues(state, merge, today);
  const merged = applyMerge(state, merge, today);
  if (!merged.ok || snapshot === null) return merged;
  return applyClarificationSnapshot(merged.value, snapshot, today, withRelations);
}

/** The part of the state container the import needs (`AppController` has it). */
export interface Committer {
  commitChecked(next: CheckedUpdater): Promise<Result<SaveInfo>>;
  todayKey(): DateKey;
}

/**
 * Applies a preview and saves, through the one central save. The merge is applied to the state that is current when the save's
 * turn comes: a state that changed since the preview (another save of this tab, a reload) answers 'stale-state' and nothing is
 * saved. 'duplicate-id' (a number twice) is the answer of `applyMerge` for conflicts: mode 'befunde' stores only the findings.
 * `snapshot` (round 30): the relations of an import with a persons file, replaced together with the mandates (mode 'uebernehmen' only).
 */
export async function applyImport(
  committer: Committer,
  merge: MergeResult,
  mode: ApplyMode,
  snapshot: ClarificationSnapshot | null = null,
  withRelations = true,
): Promise<Result<SaveInfo>> {
  if (merge === null || typeof merge !== 'object') return fail('bad-response');
  const today = committer.todayKey();
  const r = await committer.commitChecked((cur) =>
    applyToState(cur, merge, mode, today, snapshot, withRelations),
  );
  return r.ok ? ok(r.value) : r;
}
