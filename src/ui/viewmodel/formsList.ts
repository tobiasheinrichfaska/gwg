// View model of "Klären > Rechtsformen" without React: the forms (built-in and own) with their duties, the number of stored mandates per
// form, their spellings, the questions of the import and what is already answered. No rule of its own: the book, the lookup and the duties
// come from src/logic/legalforms.ts and formActions.ts.
import {
  LEGAL_FORMS,
  effectiveLegalForms,
  legalFormSet,
  legalFormTexts,
  usedFormKeys,
  type AppState,
  type CheckType,
  type DateKey,
  type Mandate,
} from '../../logic/index.ts';

/** The one built-in form that is only a PROPOSAL (confirmation by the firm open). */
export const PROPOSAL_FORM_KEYS: readonly string[] = ['stille-gesellschaft'];

export interface FormRow {
  key: string;
  label: string;
  checkType: CheckType;
  registerLookup: boolean;
  builtin: boolean;
  /** Built-in form that is only a proposal (confirmation by the firm open). */
  proposal: boolean;
  /** Stored mandates (all, also ended ones) that carry the form. */
  mandateCount: number;
  /** Every spelling (key, label, aliases, added), distinct, as shown. */
  spellings: string[];
  /** Own forms: day and reason of creation. */
  createdOn: DateKey | null;
  reason: string | null;
  /** Own form that no mandate and no stored party uses (`removeCustomForm` would accept it). */
  removable: boolean;
}

export function mandateCountsByForm(mandates: readonly Mandate[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const x of mandates) m.set(x.legalForm, (m.get(x.legalForm) ?? 0) + 1);
  return m;
}

/** All forms, built-in first (in the order of `LEGAL_FORMS`), then own ones by key. */
export function formRows(state: AppState): FormRow[] {
  const counts = mandateCountsByForm(state.mandates);
  const texts = legalFormTexts(state.legalFormBook);
  const used = usedFormKeys(state);
  const own = new Map(state.legalFormBook.forms.map((f) => [f.key, f]));
  const builtinKeys = new Set(LEGAL_FORMS.map((f) => f.key));
  return effectiveLegalForms(state.legalFormBook).map((f) => {
    const o = own.get(f.key);
    const seen = new Set<string>();
    const spellings: string[] = [];
    for (const t of texts.get(f.key) ?? []) {
      const k = t.normalize('NFC').toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k);
      spellings.push(t);
    }
    return {
      key: f.key,
      label: f.label,
      checkType: f.checkType,
      registerLookup: f.registerLookup,
      builtin: builtinKeys.has(f.key),
      proposal: PROPOSAL_FORM_KEYS.includes(f.key),
      mandateCount: counts.get(f.key) ?? 0,
      spellings,
      createdOn: o?.createdOn ?? null,
      reason: o?.reason ?? null,
      removable: o !== undefined && !used.has(f.key),
    };
  });
}

export interface QuestionView {
  /** Normalized text of the source. */
  text: string;
  count: number;
  examples: string[];
  /** The text can be answered by a spelling at all (not empty, not 'kennung:...'). */
  answerable: boolean;
  /** Already answered: the book now finds this form for the text (a new import takes the rows over). */
  answeredAs: { key: string; label: string } | null;
}

/** The questions stored with the relations of the last import with a persons file, with what the book already answers. */
export function questionViews(state: AppState): QuestionView[] {
  const qs = state.clarification?.legalFormQuestions ?? [];
  const set = legalFormSet(state.legalFormBook);
  return qs.map((q) => {
    const k = q.text === '' || q.text.startsWith('kennung:') ? null : set.keyOf(q.text);
    const f = k === null ? undefined : set.forms.find((x) => x.key === k);
    return {
      text: q.text,
      count: q.count,
      examples: [...q.mandateIds],
      answerable: q.text.trim() !== '' && !q.text.startsWith('kennung:'),
      answeredAs: f ? { key: f.key, label: f.label } : null,
    };
  });
}

/** A proposal for the key of a new own form from its name: a-z, 0-9, single hyphens, at most 40 characters, not taken. */
export function suggestFormKey(label: string, taken: ReadonlySet<string>): string {
  const base =
    label
      .toLowerCase()
      .replace(/ä/g, 'ae')
      .replace(/ö/g, 'oe')
      .replace(/ü/g, 'ue')
      .replace(/ß/g, 'ss')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 36)
      .replace(/-+$/g, '') || 'form';
  let key = base;
  for (let i = 2; taken.has(key); i++) key = `${base}-${i}`;
  return key;
}

export interface AffectedView {
  id: string;
  name: string;
  active: boolean;
}

/** The mandates behind `affectedMandates` (number, name, active) for the preview. */
export function affectedViews(state: AppState, ids: readonly string[]): AffectedView[] {
  const want = new Set(ids);
  const out: AffectedView[] = [];
  for (const m of state.mandates)
    if (want.has(m.id)) out.push({ id: m.id, name: m.name, active: m.active });
  return out;
}
