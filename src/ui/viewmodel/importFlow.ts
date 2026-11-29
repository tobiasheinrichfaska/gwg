// Flow of "Mandanten > Import" without React: bytes -> text -> import result -> merge preview -> apply and save.
// All rules stay in src/logic/ (importMandates, mergeImport, applyMerge); this file only chains them, picks their inputs
// from the stored state and arranges the answers for display. No clock (the container's `todayKey` is passed in), no network.
import {
  IMPORT_SEPARATORS,
  applyMerge,
  detectSeparator,
  effectiveLegalForms,
  fail,
  importMandates,
  legalFormSet,
  mergeImport,
  ok,
  recordMergeIssues,
  retentionDueFrom,
  type AppState,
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
} from '../../logic/index.ts';
import type { CheckedUpdater } from '../state/controller.ts';

/* ---------------------------------------------------------------- bytes to text */

export const ENCODINGS = ['utf-8', 'windows-1252'] as const;
export type Encoding = (typeof ENCODINGS)[number];

export interface Decoded {
  text: string;
  /** UTF-8 chosen but the bytes are not valid UTF-8: the file looks like Windows-1252 (the usual DATEV export). */
  invalidUtf8: boolean;
  /** Windows-1252 chosen but the text holds typical UTF-8 debris ('Ã¼'): the file looks like UTF-8. */
  looksLikeUtf8: boolean;
}

/** `Ã` or `Â` followed by a Latin-1 symbol: what UTF-8 umlauts look like when read as Windows-1252. */
const UTF8_DEBRIS = /[ÃÂ][\u0080-¿‘-›€ŒœŠšŸŽžƒˆ˜]/;

/**
 * Bytes to text. UTF-8 is the default and strict: a byte sequence that is not UTF-8 is NOT decoded with replacement
 * characters (`text` is then empty and `invalidUtf8` set), so no damaged name can reach the stored state. A BOM is removed.
 * Windows-1252 decodes every byte; the check for UTF-8 debris is only a hint.
 */
export function decodeBytes(bytes: Uint8Array, encoding: Encoding): Decoded {
  if (encoding === 'utf-8') {
    try {
      const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(bytes);
      return { text, invalidUtf8: false, looksLikeUtf8: false };
    } catch {
      return { text: '', invalidUtf8: true, looksLikeUtf8: false };
    }
  }
  const text = new TextDecoder('windows-1252').decode(bytes);
  return { text, invalidUtf8: false, looksLikeUtf8: UTF8_DEBRIS.test(text) };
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
  /** Warnings that do not stop the import. */
  warnings: { kind: 'sieht-nach-utf8-aus'; file: FileRole }[];
}

export type ImportRunError =
  { kind: 'kodierung'; file: FileRole } | { kind: 'logik'; reason: Reason };

/** Reads the files with the chosen encoding and separator and runs `importMandates` with the state's groups and legal forms. */
export function runImport(
  input: ImportInput,
  state: Pick<AppState, 'riskGroups' | 'legalFormBook'>,
): { ok: true; value: ImportRun } | { ok: false; error: ImportRunError } {
  const m = decodeBytes(input.mandates, input.encoding);
  if (m.invalidUtf8) return { ok: false, error: { kind: 'kodierung', file: 'mandanten' } };
  const p = input.persons ? decodeBytes(input.persons, input.encoding) : null;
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
    value: { result: r.value, detectedSeparator: detectSeparator(m.text), warnings },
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

/** The stored state after a merge, or the reason the merge cannot be applied to THIS state. */
export function applyToState(
  state: AppState,
  merge: MergeResult,
  mode: ApplyMode,
  today: DateKey,
): Result<AppState> {
  if (mode === 'befunde') return recordMergeIssues(state, merge, today);
  return applyMerge(state, merge, today);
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
 */
export async function applyImport(
  committer: Committer,
  merge: MergeResult,
  mode: ApplyMode,
): Promise<Result<SaveInfo>> {
  if (merge === null || typeof merge !== 'object') return fail('bad-response');
  const today = committer.todayKey();
  const r = await committer.commitChecked((cur) => applyToState(cur, merge, mode, today));
  return r.ok ? ok(r.value) : r;
}
