import { PREVIEW_REASON, checkEditReason } from './edit.ts';
import {
  addAlias,
  addCustomForm,
  changeCustomForm,
  removeCustomForm,
  resolveLegalFormQuestion,
  usedLegalFormKeys,
  type AliasAddition,
  type CustomFormInput,
  type FormChange,
  type FormChangePatch,
  type LegalFormBook,
} from './legalforms.ts';
import { fail, ok, type DateKey, type Result } from './model.ts';
import {
  appendAuditLogs,
  logFormChange,
  logFormRemoval,
  logQuestion,
  recordEntry,
  type AppState,
  type AuditLogEntry,
} from './store.ts';
import { isDateKey } from './time.ts';

/*
 * The actions of "Klären > Rechtsformen" on the STORED state (round 31): answer a legal-form question of the import (assign it as a spelling of a
 * form, or create a new own form), add a spelling to a form, change an own form, remove an unused own form. Pure functions
 * `AppState -> Result<outcome>` over the functions of `legalforms.ts` and the log converters of `store.ts`; each action needs a reason
 * (`checkEditReason`), writes exactly ONE log entry and refuses 'too-large' (log full) without partial application. No save, no clock.
 * The legal classification of an own form (check type, register lookup) is the user's responsibility; nothing here judges it.
 */

export type FormAction =
  /** The normalized text of a `legalFormQuestions` entry becomes a spelling of an existing form (built-in or own). */
  | { kind: 'question-assign'; text: string; formKey: string }
  /** The text becomes the first spelling of a NEW own form. */
  | { kind: 'question-new'; text: string; form: Omit<CustomFormInput, 'reason'> }
  /** A new own form without a question (the user knows a form the import will meet). */
  | { kind: 'create'; form: Omit<CustomFormInput, 'reason'> }
  | { kind: 'alias'; formKey: string; alias: string }
  | { kind: 'change'; key: string; patch: FormChangePatch }
  | { kind: 'remove'; key: string };

/** Entry kinds the form actions write. 'form-alias' keeps the `AliasAddition` (day, spelling, form, reason) and 'form-created' the new `CustomLegalForm` in `data.json`. */
export const FORM_ENTRY_KINDS = [
  'form-question',
  'form-created',
  'form-alias',
  'form-change',
  'form-removed',
] as const;

export interface FormOutcome {
  state: AppState;
  entry: AuditLogEntry;
  /** 'change': numbers of ALL stored mandates that use the form when its duties (check type, register lookup) change; else empty. */
  affectedMandates: string[];
  /** 'change': the record of the change (old and new values). */
  change: FormChange | null;
  /** 'change': the old label kept as a spelling. */
  reservedSpelling: AliasAddition | null;
  /** 'remove': every spelling that is free again. */
  freedSpellings: string[];
}

const NONE = {
  affectedMandates: [] as string[],
  change: null,
  reservedSpelling: null,
  freedSpellings: [] as string[],
};

/**
 * The keys of the legal forms in use: of EVERY stored mandate (also ended ones) and of every party of the stored relations
 * (`clarification.parties`, the parties of rejected rows, mandate parties with a form), so `removeCustomForm` sees all of them.
 */
export function usedFormKeys(state: AppState): Set<string> {
  const parties: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
  const snap = state.clarification;
  if (snap) {
    for (const [k, v] of Object.entries(snap.parties)) parties[`p:${k}`] = v;
    snap.unscreened.forEach((u, i) => {
      parties[`u:${i}`] = u.identity;
    });
  }
  return usedLegalFormKeys(state.mandates, parties);
}

function finish(
  state: AppState,
  book: LegalFormBook,
  entry: Result<AuditLogEntry>,
  extra: Partial<Omit<FormOutcome, 'state' | 'entry'>>,
): Result<FormOutcome> {
  if (!entry.ok) return entry;
  const logs = appendAuditLogs(state.logs, [entry.value]);
  if (!logs.ok) return logs;
  return ok({
    ...NONE,
    ...extra,
    state: { ...state, legalFormBook: book, logs: logs.value },
    entry: logs.value[logs.value.length - 1] as AuditLogEntry,
  });
}

/**
 * Applies one action to the state. Refusals: 'bad-response' (state of the wrong shape, unusable action), 'bad-date', 'bad-edit-reason', the codes
 * of the legal-form functions ('bad-form', 'bad-form-reason', 'builtin-form', 'duplicate-form', 'alias-collision', 'unknown-legal-form',
 * 'form-in-use') and 'too-large' (forms, spellings or log full). Nothing changes on a refusal.
 */
export function applyFormAction(
  state: AppState,
  action: FormAction,
  today: DateKey,
  reason: string,
): Result<FormOutcome> {
  if (!state?.legalFormBook || !Array.isArray(state.logs) || !Array.isArray(state.mandates))
    return fail('bad-response');
  if (typeof action !== 'object' || action === null) return fail('bad-response');
  if (!isDateKey(today)) return fail('bad-date');
  const why = checkEditReason(reason);
  if (!why.ok) return why;
  const text = why.value;
  const book = state.legalFormBook;

  if (action.kind === 'question-assign' || action.kind === 'question-new') {
    const r = resolveLegalFormQuestion(
      book,
      { text: action.text },
      action.kind === 'question-assign'
        ? { action: 'zuordnen', formKey: action.formKey }
        : { action: 'neu-anlegen', form: action.form },
      today,
      text,
    );
    if (!r.ok) return r;
    return finish(state, r.value.book, logQuestion(r.value.log), {});
  }

  if (action.kind === 'create') {
    if (typeof action.form !== 'object' || action.form === null) return fail('bad-form');
    const r = addCustomForm(book, { ...action.form, reason: text }, today);
    if (!r.ok) return r;
    const made = r.value.forms.find((f) => f.key === action.form.key);
    return finish(
      state,
      r.value,
      recordEntry(today, 'form-created', `Rechtsform ${String(action.form.key)} angelegt`, {
        form: made,
      }),
      {},
    );
  }

  if (action.kind === 'alias') {
    const r = addAlias(book, action.formKey, action.alias, today, text);
    if (!r.ok) return r;
    const added = r.value.aliasAdditions.find(
      (a) => a.formKey === action.formKey && a.addedOn === today && a.reason === text,
    );
    return finish(
      state,
      r.value,
      recordEntry(
        today,
        'form-alias',
        `Schreibweise zu Rechtsform ${String(action.formKey)} ergänzt`,
        {
          alias: added ?? {
            formKey: action.formKey,
            alias: action.alias.trim(),
            addedOn: today,
            reason: text,
          },
        },
      ),
      {},
    );
  }

  if (action.kind === 'change') {
    const r = changeCustomForm(book, action.key, action.patch, today, text, state.mandates);
    if (!r.ok) return r;
    return finish(state, r.value.book, logFormChange(r.value.change), {
      affectedMandates: r.value.affectedMandates,
      change: r.value.change,
      reservedSpelling: r.value.reservedSpelling,
    });
  }

  if (action.kind === 'remove') {
    const r = removeCustomForm(book, action.key, usedFormKeys(state));
    if (!r.ok) return r;
    return finish(state, r.value.book, logFormRemoval(r.value, today), {
      freedSpellings: r.value.freedSpellings,
    });
  }
  return fail('bad-response');
}

/** The effect of an action without saving (placeholder reason): the same checks and the same result, the state and entry are not to be saved. */
export function previewFormAction(
  state: AppState,
  action: FormAction,
  today: DateKey,
): Result<FormOutcome> {
  return applyFormAction(state, action, today, PREVIEW_REASON);
}
