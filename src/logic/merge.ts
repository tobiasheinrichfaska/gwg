import {
  DATEV_MANDATE_FIELDS,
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
import { checkMandate } from './rules.ts';
import { appendAuditLog, type AppState, type AuditLogEntry } from './store.ts';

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
  | 'zeilen-nicht-lesbar';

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
  /** Stored, seen in the import only as a rejected, pending or duplicate row: NOT vanished, to be read again. */
  notRead: Mandate[];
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
): MergeResult {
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
    if (s.active && !merged.active) effects.push('beendet');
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

  const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  notes.sort((a, b) => cmp(a.mandateId ?? '', b.mandateId ?? '') || cmp(a.code, b.code));
  return {
    mandates: result,
    added,
    changed,
    vanished,
    notRead,
    unconfirmed,
    unchanged,
    vanishedUnknown,
    invalid,
    conflicts: [...conflicts].sort(),
    notes,
    basedOn: mandatesFingerprint(stored),
  };
}

/* ---------------------------------------------------------------- apply */

function logOf(merge: MergeResult, today: DateKey): AuditLogEntry[] {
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
        notRead: merge.notRead.length,
        unconfirmed: merge.unconfirmed.length,
        invalid: merge.invalid.length,
        conflicts: merge.conflicts.length,
        vanishedUnknown: merge.vanishedUnknown,
        legalFormChanges: withDuties.length,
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
  return entries;
}

/**
 * Applies a merge to the state: takes `merge.mandates` and appends the log (one summary entry of kind 'import-merge' with
 * the counts, and one entry of kind 'import-merge-form' per legal-form change with the mandate number and old/new form
 * and duties). Refuses without partial application: 'stale-state' when the stored mandates are not the ones the merge was
 * computed from (`basedOn`); 'duplicate-id' for conflicts or repeated numbers; 'too-large' when the log or the mandate
 * list is full; the reason of `checkMandate` for a mandate of the result that fails against the state's own groups and
 * legal forms. The generation is NOT raised (`saveState` does that). Decisions, rules and the other parts stay untouched.
 */
export function applyMerge(state: AppState, merge: MergeResult, today: DateKey): Result<AppState> {
  if (!Array.isArray(merge?.mandates) || !Array.isArray(state?.mandates))
    return fail('bad-response');
  if (merge.basedOn !== mandatesFingerprint(state.mandates)) return fail('stale-state');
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
  let logs: AuditLogEntry[] = state.logs;
  for (const e of logOf(merge, today)) {
    const r = appendAuditLog(logs, e);
    if (!r.ok) return r;
    logs = r.value;
  }
  return ok({ ...state, mandates: merge.mandates, logs });
}
