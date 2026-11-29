import {
  DATEV_MANDATE_FIELDS,
  DEFAULT_MERGE_SCOPE,
  MAX_ISSUES,
  MAX_ISSUE_TEXT,
  MERGE_ISSUE_KINDS,
  type MergeIssueKind,
  type MergeScope,
  GWG_MANDATE_FIELDS,
  LEGAL_FORMS,
  MAX_STATE_MANDATES,
  type DatevMandateField,
  type GwgMandateField,
} from './config.ts';
import { checkTypeOfWith, effectiveLegalForms, needsRegisterLookupWith } from './legalforms.ts';
import {
  fail,
  ok,
  type CheckType,
  type DateKey,
  type LegalForm,
  type Mandate,
  type Reason,
  type Result,
  type RiskGroup,
} from './model.ts';
import type { ImportResult } from './import.ts';
import { checkEditReason } from './edit.ts';
import { checkMandate, retentionDueFrom } from './rules.ts';
import {
  appendAuditLogs,
  recordEntry,
  type AppState,
  type AuditLogEntry,
  type MergeIssue,
} from './store.ts';
import { isDateKey } from './time.ts';

/*
 * Merge of a new import with the stored stand (round 21, decision Tobias). Rule of docs/uebergabe-datev.md: "a new fetch
 * never overwrites what gwg keeps itself". Pure functions, no I/O, "today" is a parameter.
 *
 * The field owners are DATA in config.ts (`MANDATE_FIELD_OWNER`, `DATEV_MANDATE_FIELDS`, `GWG_MANDATE_FIELDS`).
 * Relations and parties are NOT merged and not stored: they are derived again from every import (`clarify`); a changed
 * name or legal form of a person or company changes its fingerprint, so earlier decisions about it go stale by
 * themselves (`Resolved.stale`, reason 'veraltet') and the relation is open again.
 *
 * Safety rules (all tested): a mandate is NEVER deleted or hidden by a merge; a stored mandate that the import did not
 * show stays unchanged in the result and is only listed (`vanished`); an empty or incomplete import proves nothing
 * (`vanishedUnknown`); a mandate seen only in a rejected row is `notRead`, not vanished; the gwg fields of a stored
 * mandate are always kept; a merge that would make a mandate fail `checkMandate` is NOT applied to it (the stored version
 * stays, the proposal is listed in `invalid`); a number stored twice is never merged (`conflicts`).
 */

export type MergeValue = string | boolean | null;

/** What a change of a DATEV field means for the user (shown, never silent). */
export type MergeEffect = 'rechtsform-geaendert' | 'reaktiviert' | 'beendet' | 'name-geaendert';

export interface FieldChange {
  field: DatevMandateField;
  before: MergeValue;
  after: MergeValue;
}

/** What a legal-form change does to the review duties (old and new check type and register lookup). */
export interface DutyChange {
  /** null = the key is unknown in the forms passed to the merge. */
  oldCheckType: CheckType | null;
  newCheckType: CheckType | null;
  /** An unknown key counts as true (fail closed, like `needsRegisterLookupWith`). */
  oldRegisterLookup: boolean;
  newRegisterLookup: boolean;
  /** Check type or register lookup differ: the user must review the mandate again. */
  changed: boolean;
}

export interface MergeChange {
  id: string;
  /** At least one entry; in the order of `DATEV_MANDATE_FIELDS`. */
  fields: FieldChange[];
  effects: MergeEffect[];
  /** Set when the legal form changed. */
  duties: DutyChange | null;
}

export type MergeNoteCode =
  | 'rechtsform-pflichten'
  | 'endedOn-geaendert'
  | 'endedOn-entfernt'
  | 'endedOn-behalten'
  | 'gwg-feld-ignoriert'
  | 'ungueltig-nach-abgleich'
  | 'doppelt-gespeichert'
  | 'doppelt-importiert'
  | 'import-leer'
  | 'import-unvollstaendig'
  | 'zeilen-nicht-lesbar'
  | 'aehnliche-nummer'
  | 'endedOn-fehlt';

export interface MergeOptions {
  /**
   * What the import covers. 'nur-aktive' (default, conservative): only a stored ACTIVE mandate can be `vanished`; a stored
   * inactive one the import did not show is `notInScope` (an export of the active clients does not list the ended ones).
   * 'vollstaendig': the import is the whole client base, every unseen stored mandate can be `vanished`. The caller says
   * 'vollstaendig' only when the user declared it.
   */
  scope?: MergeScope;
  /**
   * `AppState.generation` of the state the stored mandates come from. When given, `applyMerge`/`recordMergeIssues` also refuse a
   * state of ANOTHER generation ('stale-state'): a merge computed from one load is not applied to a state that was reloaded
   * meanwhile (decisions or other parts may have changed, the mandates fingerprint alone does not see that). Without it the
   * merge only checks the mandates; `saveState` still refuses a stale save through its required `expectedGeneration`.
   */
  generation?: number;
}

export interface MergeNote {
  code: MergeNoteCode;
  /** Mandate number the note is about; null = the whole import. */
  mandateId: string | null;
  text: string;
}

export interface MergeResult {
  /**
   * The merged stand: every stored mandate in stored order (merged where the import showed it), then the new ones sorted
   * by number. Nothing is ever removed. Every entry passes `checkMandate`, except mandates that were already invalid
   * before and stay unchanged.
   */
  mandates: Mandate[];
  /** In the import (read), not stored: taken over as the import delivered them, sorted by number. */
  added: Mandate[];
  /** Stored and in the import with a different DATEV field; the merged values are in `mandates`. */
  changed: MergeChange[];
  /** Stored, NOT seen in a complete import. They stay unchanged in `mandates`. Empty when `vanishedUnknown`. */
  vanished: Mandate[];
  /**
   * Stored INACTIVE, not seen, and the scope is 'nur-aktive': outside what this import covers, so no alarm and no issue.
   * Counted, stays unchanged in `mandates`.
   */
  notInScope: Mandate[];
  /** The scope the merge was computed with. */
  scope: MergeScope;
  /** Numbers of the mandates seen in the import and valid after the merge (added, changed, unchanged), sorted. Clears stored issues. */
  seenValid: string[];
  /** Stored, seen in the import only as a rejected, pending or duplicate row: NOT vanished, to be read again. */
  notRead: Mandate[];
  /**
   * NOT stored and not taken over, but the import showed the number in a row that was rejected (unknown legal form, a number twice, an
   * unusable row): round 32. Each becomes an open issue of kind 'nicht-gelesen' ('abgelehnt: ...'); it clears itself when a later import
   * reads the number as a valid mandate. Sorted by number.
   */
  rejectedNew: { id: string; text: string }[];
  /** Stored, not seen, but the import is empty or incomplete: whether it vanished is unknown. */
  unconfirmed: Mandate[];
  /** Stored and in the import, no DATEV field differs. */
  unchanged: number;
  /** true = the import is empty or incomplete or has unreadable mandate rows: no mandate may be called vanished. */
  vanishedUnknown: boolean;
  /**
   * Merge (or new mandate) that would fail `checkMandate` (e.g. reactivated while the identification is 'gekuendigt'):
   * the PROPOSED version, NOT applied (the stored mandate stays; a new one is not added).
   */
  invalid: Mandate[];
  /** Numbers that appear more than once in the stored stand or in the import: never merged, never guessed. */
  conflicts: string[];
  notes: MergeNote[];
  /** Fingerprint of the stored stand this merge was computed from; `applyMerge` refuses a different one ('stale-state'). */
  basedOn: string;
  /** The `generation` option of `mergeImport` (null when none was given); checked by `applyMerge` against `state.generation`. */
  basedOnGeneration: number | null;
}

/* ---------------------------------------------------------------- helpers */

const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** The import's defaults of the gwg fields (a mapped CSV may carry other values). */
const GWG_DEFAULTS: Readonly<Record<GwgMandateField, MergeValue>> = {
  idStatus: 'leer',
  riskGroupId: null,
  riskReason: '',
  isPep: false,
  firstRequestOn: null,
  lastCheckOn: null,
};

/**
 * Fingerprint of a list of mandates (order and all fields; two FNV-1a runs, 64 bits). Detects a changed stored stand
 * between `mergeImport` and `applyMerge`; not a security measure.
 */
export function mandatesFingerprint(mandates: readonly Mandate[]): string {
  const text = JSON.stringify(
    mandates.map((m) => [
      m.id,
      m.name,
      m.legalForm,
      m.active,
      m.idStatus,
      m.riskGroupId,
      m.riskReason,
      m.isPep,
      m.firstRequestOn,
      m.lastCheckOn,
      m.endedOn,
    ]),
  );
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193 ^ text.length;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ c, 0x85ebca6b) >>> 0;
  }
  return `${mandates.length}:${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

function dutiesOf(forms: readonly LegalForm[], before: string, after: string): DutyChange {
  const oldCheckType = checkTypeOfWith(forms, before);
  const newCheckType = checkTypeOfWith(forms, after);
  const oldRegisterLookup = needsRegisterLookupWith(forms, before);
  const newRegisterLookup = needsRegisterLookupWith(forms, after);
  return {
    oldCheckType,
    newCheckType,
    oldRegisterLookup,
    newRegisterLookup,
    changed: oldCheckType !== newCheckType || oldRegisterLookup !== newRegisterLookup,
  };
}

/* ---------------------------------------------------------------- merge */

/**
 * Compares a new import with the stored stand. Matching is by mandate number (plain text, no stripping of zeros). Only
 * the DATEV fields (`DATEV_MANDATE_FIELDS`: name, legalForm, active, endedOn) are taken from the import; the gwg fields
 * (`GWG_MANDATE_FIELDS`) of a stored mandate stay as they are, whatever the import carries. An inactive import mandate
 * without an end date does not erase a stored end date (it is kept, note 'endedOn-behalten'): the retention clock must
 * not be lost by a missing value. A removed or changed end date is reported ('endedOn-entfernt', 'endedOn-geaendert').
 * Ending a mandate does NOT reset any gwg field. `groups` and `forms` are the ones `checkMandate` needs (own legal forms:
 * `effectiveLegalForms(book)`). Pure, independent of the order of the import rows.
 */
export function mergeImport(
  stored: readonly Mandate[],
  imported: ImportResult,
  groups: readonly RiskGroup[],
  forms: readonly LegalForm[] = LEGAL_FORMS,
  options: MergeOptions = {},
): MergeResult {
  // an unknown value counts as the conservative default (never "complete" by accident)
  const scope: MergeScope = options.scope === 'vollstaendig' ? 'vollstaendig' : DEFAULT_MERGE_SCOPE;
  const notes: MergeNote[] = [];
  const note = (code: MergeNoteCode, mandateId: string | null, text: string) =>
    notes.push({ code, mandateId, text });

  // stored: numbers that occur more than once are never merged
  const storedCount = new Map<string, number>();
  for (const m of stored) storedCount.set(m.id, (storedCount.get(m.id) ?? 0) + 1);
  const importCount = new Map<string, number>();
  for (const m of imported.mandates) importCount.set(m.id, (importCount.get(m.id) ?? 0) + 1);
  const importById = new Map<string, Mandate>();
  for (const m of imported.mandates) if (!importById.has(m.id)) importById.set(m.id, m);

  // every number the import showed, whatever happened to the row
  const seen = new Set<string>(imported.seenMandateIds ?? []);
  for (const id of Object.keys(imported.pendingMandateParties ?? {})) seen.add(id);
  for (const q of imported.legalFormQuestions ?? []) for (const id of q.mandateIds) seen.add(id);
  for (const d of imported.duplicates ?? []) seen.add(d.id);
  for (const m of imported.mandates) seen.add(m.id);

  // numbers shown in a rejected row that are not stored and not taken over (round 32)
  const storedNumbers = new Set(stored.map((m) => m.id));
  const questionOf = new Map<string, string>();
  for (const q of imported.legalFormQuestions ?? [])
    for (const id of q.mandateIds) if (!questionOf.has(id)) questionOf.set(id, q.text);
  const duplicateIds = new Set((imported.duplicates ?? []).map((d) => d.id));
  const pendingIds = new Set(Object.keys(imported.pendingMandateParties ?? {}));
  const rejectedNew: { id: string; text: string }[] = [...seen]
    .filter((id) => !storedNumbers.has(id) && !importById.has(id))
    .sort()
    .map((id) => ({
      id,
      text: duplicateIds.has(id)
        ? 'abgelehnt: Nummer mehrfach im Import, keine Zeile übernommen'
        : questionOf.has(id)
          ? `abgelehnt: unbekannte Rechtsform „${questionOf.get(id)}“ (Klären › Rechtsformen)`.slice(
              0,
              MAX_ISSUE_TEXT,
            )
          : pendingIds.has(id)
            ? 'abgelehnt: unbekannte Rechtsform (Klären › Rechtsformen)'
            : 'abgelehnt: Zeile nicht übernommen (siehe abgelehnte Zeilen des Imports)',
    }));

  const unread = imported.unreadMandateRows ?? 0;
  const vanishedUnknown = imported.empty || imported.incomplete || unread > 0;
  if (imported.empty)
    note('import-leer', null, 'Der Import enthält kein Mandat: ein Verschwinden ist nicht belegt.');
  if (imported.incomplete)
    note(
      'import-unvollstaendig',
      null,
      'Der Import ist unvollständig: ein Verschwinden ist nicht belegt.',
    );
  if (unread > 0)
    note(
      'zeilen-nicht-lesbar',
      null,
      `${unread} Mandantenzeile(n) ohne lesbare Nummer: ein Verschwinden ist nicht belegt.`,
    );

  const conflicts = new Set<string>();
  const result: Mandate[] = [];
  const changed: MergeChange[] = [];
  const vanished: Mandate[] = [];
  const notInScope: Mandate[] = [];
  const seenValid: string[] = [];
  const notRead: Mandate[] = [];
  const unconfirmed: Mandate[] = [];
  const invalid: Mandate[] = [];
  const added: Mandate[] = [];
  let unchanged = 0;

  for (const s of stored) {
    const imp = importById.get(s.id);
    if ((storedCount.get(s.id) ?? 0) > 1) {
      result.push(s);
      if (!conflicts.has(s.id)) {
        conflicts.add(s.id);
        note(
          'doppelt-gespeichert',
          s.id,
          'Die Nummer steht mehrfach im gespeicherten Stand: nicht abgeglichen.',
        );
      }
      continue;
    }
    if (imp !== undefined && (importCount.get(s.id) ?? 0) > 1) {
      result.push(s);
      conflicts.add(s.id);
      note('doppelt-importiert', s.id, 'Die Nummer steht mehrfach im Import: nicht abgeglichen.');
      continue;
    }
    if (imp === undefined) {
      result.push(s); // never removed, never touched
      if (seen.has(s.id)) notRead.push(s);
      else if (scope === 'nur-aktive' && !s.active) notInScope.push(s);
      else if (vanishedUnknown) unconfirmed.push(s);
      else vanished.push(s);
      continue;
    }

    // the end date: an inactive import without one does not erase a stored one
    let endedOn: DateKey | null = imp.endedOn;
    if (imp.endedOn === null && !imp.active && s.endedOn !== null) {
      endedOn = s.endedOn;
      note(
        'endedOn-behalten',
        s.id,
        'Inaktiv ohne Enddatum im Import: das gespeicherte Enddatum bleibt (Aufbewahrungsfrist).',
      );
    }
    const merged: Mandate = {
      ...s,
      name: imp.name,
      legalForm: imp.legalForm,
      active: imp.active,
      endedOn,
    };
    const fields: FieldChange[] = [];
    for (const f of DATEV_MANDATE_FIELDS)
      if (s[f] !== merged[f]) fields.push({ field: f, before: s[f], after: merged[f] });
    const ignored = GWG_MANDATE_FIELDS.filter((f) => imp[f] !== GWG_DEFAULTS[f] && imp[f] !== s[f]);
    if (ignored.length > 0)
      note(
        'gwg-feld-ignoriert',
        s.id,
        `Der Import trägt andere Werte für ${ignored.join(', ')}: gwg-Felder werden nie überschrieben.`,
      );
    if (fields.length === 0) {
      unchanged += 1;
      seenValid.push(s.id);
      result.push(s);
      continue;
    }
    // a merge that would make the mandate unusable is not applied
    const check = checkMandate(merged, groups, forms);
    if (!check.ok) {
      invalid.push(merged);
      result.push(s);
      note(
        'ungueltig-nach-abgleich',
        s.id,
        `Der Abgleich würde das Mandat ungültig machen (${check.reason}): nicht übernommen.`,
      );
      continue;
    }
    const effects: MergeEffect[] = [];
    if (s.name !== merged.name) effects.push('name-geaendert');
    let duties: DutyChange | null = null;
    if (s.legalForm !== merged.legalForm) {
      effects.push('rechtsform-geaendert');
      duties = dutiesOf(forms, s.legalForm, merged.legalForm);
      if (duties.changed)
        note(
          'rechtsform-pflichten',
          s.id,
          `Prüftyp ${duties.oldCheckType ?? '?'} -> ${duties.newCheckType ?? '?'}, Registerabruf ${
            duties.oldRegisterLookup ? 'ja' : 'nein'
          } -> ${duties.newRegisterLookup ? 'ja' : 'nein'}: Mandat neu prüfen.`,
        );
    }
    if (s.active && !merged.active) {
      effects.push('beendet');
      if (merged.endedOn === null)
        note(
          'endedOn-fehlt',
          s.id,
          'Inaktiv ohne Enddatum: die Löschfrist ist nicht berechenbar (Enddatum in der Quelle nachtragen).',
        );
    }
    if (!s.active && merged.active) effects.push('reaktiviert');
    if (s.endedOn !== null && merged.endedOn === null)
      note(
        'endedOn-entfernt',
        s.id,
        'Das Enddatum fehlt jetzt in DATEV (Aufbewahrungsfrist prüfen).',
      );
    else if (s.endedOn !== null && merged.endedOn !== null && s.endedOn !== merged.endedOn)
      note('endedOn-geaendert', s.id, `Enddatum ${s.endedOn} -> ${merged.endedOn}.`);
    changed.push({ id: s.id, fields, effects, duties });
    seenValid.push(s.id);
    result.push(merged);
  }

  // new mandates: the import's own values (a mapped CSV vouches for them), if they pass the checks
  const storedIds = new Set(stored.map((m) => m.id));
  const fresh = [...importById.values()].filter(
    (m) => !storedIds.has(m.id) && (importCount.get(m.id) ?? 0) === 1,
  );
  for (const m of fresh.sort(byId)) {
    const check = checkMandate(m, groups, forms);
    if (check.ok) {
      added.push(m);
      seenValid.push(m.id);
      result.push(m);
    } else {
      invalid.push(m);
      note(
        'ungueltig-nach-abgleich',
        m.id,
        `Neues Mandat besteht die Prüfung nicht (${check.reason}): nicht übernommen.`,
      );
    }
  }
  for (const [id, n] of importCount)
    if (n > 1 && !storedIds.has(id)) {
      conflicts.add(id);
      note('doppelt-importiert', id, 'Die Nummer steht mehrfach im Import: nicht übernommen.');
    }

  // similar numbers (same after trim, case and leading zeros, but different text): a hint, never merged
  const similarKey = (id: string) =>
    id
      .trim()
      .toLowerCase()
      .replace(/^0+(?=.)/, '');
  const groupsOf = new Map<string, Set<string>>();
  const addTo = (id: string) => {
    const k = similarKey(id);
    const g = groupsOf.get(k);
    if (g) g.add(id);
    else groupsOf.set(k, new Set([id]));
  };
  for (const m of stored) addTo(m.id);
  for (const id of seen) addTo(id);
  for (const g of groupsOf.values()) {
    if (g.size < 2 || ![...g].some((id) => seen.has(id))) continue;
    for (const id of g) {
      const others = [...g].filter((x) => x !== id).sort();
      note(
        'aehnliche-nummer',
        id,
        `Ähnliche Nummer (gleich nach Leerzeichen, Groß-/Kleinschreibung und führenden Nullen): ${others
          .slice(0, 3)
          .map((x) => `'${x}'`)
          .join(
            ', ',
          )}${others.length > 3 ? ', ...' : ''}. Nicht zusammengeführt: prüfen, ob dasselbe Mandat.`,
      );
    }
  }

  const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  notes.sort((a, b) => cmp(a.mandateId ?? '', b.mandateId ?? '') || cmp(a.code, b.code));
  return {
    mandates: result,
    added,
    changed,
    vanished,
    notInScope,
    scope,
    seenValid: seenValid.sort(),
    notRead,
    rejectedNew,
    unconfirmed,
    unchanged,
    vanishedUnknown,
    invalid,
    conflicts: [...conflicts].sort(),
    notes,
    basedOn: mandatesFingerprint(stored),
    basedOnGeneration: Number.isSafeInteger(options.generation)
      ? (options.generation as number)
      : null,
  };
}

/* ---------------------------------------------------------------- apply */

/**
 * One compact entry per mandate with a changed DATEV field (kind 'import-merge-change'): the number, every changed field
 * with before and after, the effects and, when the end date or the active state changed, the retention date before and after
 * (`retentionDueFrom`; null = not computable). The whole record is canonical in `data.json`, never truncated.
 */
function changeEntry(
  c: MergeChange,
  stored: Mandate | undefined,
  today: DateKey,
): Result<AuditLogEntry> {
  const ended = c.fields.find((f) => f.field === 'endedOn');
  const touchesRetention = ended !== undefined || c.fields.some((f) => f.field === 'active');
  const dueOf = (v: MergeValue | undefined) => (typeof v === 'string' ? retentionDueFrom(v) : null);
  const unchangedEnd = stored?.endedOn ?? null;
  const retention = touchesRetention
    ? {
        before: dueOf(ended ? ended.before : unchangedEnd),
        after: dueOf(ended ? ended.after : unchangedEnd),
      }
    : null;
  return recordEntry(today, 'import-merge-change', 'DATEV-Felder durch Import geändert', {
    mandateId: c.id,
    fields: c.fields.map((f) => ({ field: f.field, before: f.before, after: f.after })),
    effects: c.effects,
    ...(retention && { retention }),
  });
}

function logsOf(
  merge: MergeResult,
  state: AppState,
  today: DateKey,
  issueCounts: { opened: number; resolved: number },
): Result<AuditLogEntry[]> {
  const withDuties = merge.changed.filter((c) => c.duties !== null);
  const entries: AuditLogEntry[] = [
    {
      at: today,
      kind: 'import-merge',
      text: 'Import abgeglichen',
      data: {
        added: merge.added.length,
        changed: merge.changed.length,
        unchanged: merge.unchanged,
        vanished: merge.vanished.length,
        notInScope: merge.notInScope.length,
        scope: merge.scope,
        notRead: merge.notRead.length,
        rejectedNew: (merge.rejectedNew ?? []).length,
        unconfirmed: merge.unconfirmed.length,
        invalid: merge.invalid.length,
        conflicts: merge.conflicts.length,
        vanishedUnknown: merge.vanishedUnknown,
        legalFormChanges: withDuties.length,
        issuesOpened: issueCounts.opened,
        issuesResolved: issueCounts.resolved,
      },
    },
  ];
  for (const c of withDuties) {
    const f = c.fields.find((x) => x.field === 'legalForm');
    const d = c.duties;
    if (!f || !d) continue;
    entries.push({
      at: today,
      kind: 'import-merge-form',
      text: 'Rechtsform durch Import geändert',
      data: {
        mandateId: c.id,
        oldForm: String(f.before),
        newForm: String(f.after),
        oldCheckType: d.oldCheckType,
        newCheckType: d.newCheckType,
        oldRegisterLookup: d.oldRegisterLookup,
        newRegisterLookup: d.newRegisterLookup,
        dutiesChanged: d.changed,
      },
    });
  }
  const before = new Map(state.mandates.map((m) => [m.id, m]));
  for (const c of merge.changed) {
    const e = changeEntry(c, before.get(c.id), today);
    if (!e.ok) return e;
    entries.push(e.value);
  }
  return ok(entries);
}

const issueKey = (id: string, kind: MergeIssueKind) => JSON.stringify([id, kind]);

/**
 * The issues after a merge. What the merge found becomes an entry (new: `since` = today; known: `lastSeen` = today, text
 * renewed). A stored issue is cleared only when this merge settled it: 'verschwunden' when the number was seen again in
 * any way; 'ungueltig', 'doppelt' and 'nicht-gelesen' when the number was seen and is valid (`seenValid`). Everything else
 * stays as it was (an unconfirmed or out-of-scope mandate proves nothing). Never a silent drop.
 */
function issuesAfter(
  merge: MergeResult,
  current: readonly MergeIssue[],
  today: DateKey,
): { issues: MergeIssue[]; opened: number; resolved: number } {
  const found = new Map<string, MergeIssue>();
  const add = (id: string, kind: MergeIssueKind, text: string) =>
    found.set(issueKey(id, kind), {
      id,
      kind,
      since: today,
      lastSeen: today,
      text: text.slice(0, MAX_ISSUE_TEXT),
    });
  const noteOf = (id: string) =>
    merge.notes.find((n) => n.mandateId === id && n.code === 'ungueltig-nach-abgleich')?.text;
  for (const m of merge.invalid)
    add(
      m.id,
      'ungueltig',
      noteOf(m.id) ?? 'Der Abgleich würde das Mandat ungültig machen: nicht übernommen.',
    );
  for (const m of merge.vanished)
    add(
      m.id,
      'verschwunden',
      'Im vollständigen Import nicht mehr gesehen (bleibt gespeichert, Aufbewahrungsfristen).',
    );
  for (const id of merge.conflicts)
    add(
      id,
      'doppelt',
      'Die Nummer steht mehrfach im gespeicherten Stand oder im Import: nicht abgeglichen.',
    );
  for (const m of merge.notRead)
    add(
      m.id,
      'nicht-gelesen',
      'Im Import nur in einer abgelehnten, wartenden oder doppelten Zeile gesehen: Quelle klären.',
    );

  for (const r of merge.rejectedNew ?? [])
    if (!found.has(issueKey(r.id, 'nicht-gelesen'))) add(r.id, 'nicht-gelesen', r.text);

  const valid = new Set(merge.seenValid);
  const seenAtAll = new Set<string>([
    ...merge.seenValid,
    ...merge.invalid.map((m) => m.id),
    ...merge.notRead.map((m) => m.id),
    ...(merge.rejectedNew ?? []).map((r) => r.id),
  ]);
  const settled = (i: MergeIssue): boolean =>
    i.kind === 'verschwunden' ? seenAtAll.has(i.id) : valid.has(i.id);

  const out: MergeIssue[] = [];
  let resolved = 0;
  const kept = new Set<string>();
  for (const i of current) {
    const k = issueKey(i.id, i.kind);
    const f = found.get(k);
    if (f) {
      out.push({ ...i, lastSeen: today, text: f.text });
      kept.add(k);
    } else if (settled(i)) resolved += 1;
    else out.push(i);
  }
  let opened = 0;
  for (const [k, f] of [...found].sort(([, a], [, b]) =>
    a.id < b.id ? -1 : a.id > b.id ? 1 : a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : 0,
  )) {
    if (kept.has(k)) continue;
    out.push(f);
    opened += 1;
  }
  return { issues: out, opened, resolved };
}

/**
 * Applies a merge to the state: takes `merge.mandates`, updates `issues` (new findings, `lastSeen`, cleared ones) and appends
 * the log: one summary entry of kind 'import-merge' with the counts, one entry of kind 'import-merge-form' per legal-form
 * change (number, old/new form and duties) and one entry of kind 'import-merge-change' per mandate with a changed DATEV
 * field (number, every field before/after, effects, retention date before/after when the end date or active state
 * changed). Refuses without partial application: 'stale-state' when the stored mandates are not the ones the merge was
 * computed from (`basedOn`) or, when `mergeImport` was given the generation, the state is of another generation; 'duplicate-id' for conflicts or repeated numbers; 'too-large' when the log, the issue list or the
 * mandate list is full; the reason of `checkMandate` for a mandate of the result that fails against the state's own groups and
 * legal forms. The generation is NOT raised (`saveState` does that). Decisions, rules and the other parts stay untouched.
 */
export function applyMerge(state: AppState, merge: MergeResult, today: DateKey): Result<AppState> {
  if (!Array.isArray(merge?.mandates) || !Array.isArray(state?.mandates))
    return fail('bad-response');
  if (!Array.isArray(state.issues) || !Array.isArray(merge.seenValid)) return fail('bad-response');
  if (merge.basedOn !== mandatesFingerprint(state.mandates)) return fail('stale-state');
  if (merge.basedOnGeneration != null && merge.basedOnGeneration !== state.generation)
    return fail('stale-state');
  if (merge.conflicts.length > 0) return fail('duplicate-id');
  if (merge.mandates.length > MAX_STATE_MANDATES) return fail('too-large');
  const ids = new Set<string>();
  const forms = effectiveLegalForms(state.legalFormBook);
  const before = new Map(state.mandates.map((m) => [m.id, m]));
  for (const m of merge.mandates) {
    if (ids.has(m.id)) return fail('duplicate-id');
    ids.add(m.id);
    // an unchanged stored mandate is not re-judged here (it was valid when it was stored)
    if (before.get(m.id) === m) continue;
    const c = checkMandate(m, state.riskGroups, forms);
    if (!c.ok) return fail(c.reason as Reason);
  }
  for (const m of state.mandates) if (!ids.has(m.id)) return fail('bad-response'); // never lose a mandate
  if (!isDateKey(today)) return fail('bad-date');
  const next = issuesAfter(merge, state.issues, today);
  if (next.issues.length > MAX_ISSUES) return fail('too-large');
  const entries = logsOf(merge, state, today, next);
  if (!entries.ok) return entries;
  const logs = appendAuditLogs(state.logs, entries.value);
  if (!logs.ok) return logs;
  return ok({ ...state, mandates: merge.mandates, logs: logs.value, issues: next.issues });
}

/**
 * For a merge that `applyMerge` refuses because of conflicts ('duplicate-id': a number stored or imported twice): records
 * what the merge found as issues (kind 'doppelt' and the others) WITHOUT touching mandates, and logs one entry of kind
 * 'import-merge-issues' with the counts. Same refusals as `applyMerge` for a stale merge ('stale-state'), a bad day and a full
 * issue list or log ('too-large'). Nothing is applied on a refusal.
 */
export function recordMergeIssues(
  state: AppState,
  merge: MergeResult,
  today: DateKey,
): Result<AppState> {
  if (
    !Array.isArray(state?.mandates) ||
    !Array.isArray(state.issues) ||
    !Array.isArray(merge?.seenValid)
  )
    return fail('bad-response');
  if (merge.basedOn !== mandatesFingerprint(state.mandates)) return fail('stale-state');
  if (merge.basedOnGeneration != null && merge.basedOnGeneration !== state.generation)
    return fail('stale-state');
  if (!isDateKey(today)) return fail('bad-date');
  const next = issuesAfter(merge, state.issues, today);
  if (next.issues.length > MAX_ISSUES) return fail('too-large');
  const logs = appendAuditLogs(state.logs, [
    {
      at: today,
      kind: 'import-merge-issues',
      text: 'Import nicht übernommen, Befunde gespeichert',
      data: {
        conflicts: merge.conflicts.length,
        issuesOpened: next.opened,
        issuesResolved: next.resolved,
        scope: merge.scope,
      },
    },
  ]);
  if (!logs.ok) return logs;
  return ok({ ...state, logs: logs.value, issues: next.issues });
}

/* ---------------------------------------------------------------- dismissing an issue (round 31) */

/** What `dismissIssue` did. */
export interface IssueDismissal {
  state: AppState;
  entry: AuditLogEntry;
  /** The removed issue, complete. */
  issue: MergeIssue;
}

/**
 * "Zur Kenntnis genommen und erledigt": removes ONE open issue (`AppState.issues`, found by mandate number and kind) from the list, ONLY with a
 * mandatory reason (`checkEditReason`) and with exactly ONE log entry 'issue-dismissed' (the issue complete, the day, the reason; whole record
 * canonical in `data.json`). It does NOT suppress anything: the mandates stay as they are and a later merge that finds the same fact opens the
 * issue AGAIN (as a new one, `since` = that day); only a merge that no longer finds it keeps it away. Refusals without any change: 'bad-date',
 * 'bad-response' (state or kind of the wrong shape), 'bad-edit-reason', 'bad-id' (no open issue with this number and kind), 'too-large' (the log is full).
 */
export function dismissIssue(
  state: AppState,
  number: string,
  kind: MergeIssueKind,
  today: DateKey,
  reason: string,
): Result<IssueDismissal> {
  if (!Array.isArray(state?.issues) || !Array.isArray(state.logs)) return fail('bad-response');
  if (typeof number !== 'string' || !(MERGE_ISSUE_KINDS as readonly string[]).includes(kind))
    return fail('bad-response');
  if (!isDateKey(today)) return fail('bad-date');
  const why = checkEditReason(reason);
  if (!why.ok) return why;
  const issue = state.issues.find((i) => i.id === number && i.kind === kind);
  if (!issue) return fail('bad-id');
  const entry = recordEntry(
    today,
    'issue-dismissed',
    `Offener Fall ${kind} zu Mandat ${number} als erledigt vermerkt`,
    { issue, dismissedOn: today, reason: why.value },
  );
  if (!entry.ok) return entry;
  const logs = appendAuditLogs(state.logs, [entry.value]);
  if (!logs.ok) return logs;
  return ok({
    state: { ...state, issues: state.issues.filter((i) => i !== issue), logs: logs.value },
    entry: logs.value[logs.value.length - 1] as AuditLogEntry,
    issue,
  });
}
