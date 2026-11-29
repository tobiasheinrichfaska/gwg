import {
  LEGAL_FORMS,
  LEGAL_FORM_ALIASES,
  MAX_ALIASES_PER_FORM,
  MAX_ALIAS_LENGTH,
  MAX_CUSTOM_FORMS,
  MAX_FORM_KEY_LENGTH,
  MAX_FORM_REASON_LENGTH,
  MAX_LEGAL_FORM_FILE_CHARS,
} from './config.ts';
import type { LegalFormQuestion } from './import.ts';
import {
  fail,
  ok,
  type CheckType,
  type DateKey,
  type LegalForm,
  type Mandate,
  type Result,
} from './model.ts';
import { normalizeName } from './sanctions.ts';
import { isDateKey } from './time.ts';

/*
 * Legal forms in two layers (Tobias 2026-11-29): the BUILT-IN forms (`LEGAL_FORMS`, never changed here; the user can
 * only add SPELLINGS) and OWN forms created by the user without a program change. The legal classification of an own
 * form (check type, register lookup) is the user's responsibility; gwg only keeps it consistent and logs every change.
 * Storage and screens are not built: `serializeLegalFormBook` / `parseLegalFormBook` only define the file.
 */

/** An own legal form. `aliases` are the extra spellings given at creation (key and label count as spellings too). */
export interface CustomLegalForm {
  key: string;
  label: string;
  checkType: CheckType;
  registerLookup: boolean;
  aliases: string[];
  createdOn: DateKey;
  reason: string;
}

/** An added spelling of a built-in or own form (never changes the form itself). */
export interface AliasAddition {
  formKey: string;
  alias: string;
  addedOn: DateKey;
  reason: string;
}

export interface LegalFormBook {
  version: 1;
  /** Sorted by key. */
  forms: CustomLegalForm[];
  /** Sorted by form key, then spelling. */
  aliasAdditions: AliasAddition[];
}

/** What a form is classed as; the part of an own form that can be changed. */
export interface FormValues {
  label: string;
  checkType: CheckType;
  registerLookup: boolean;
}

/** Log entry of a change: the caller MUST store it (the book keeps only the current values). */
export interface FormChange {
  formKey: string;
  changedOn: DateKey;
  reason: string;
  before: FormValues;
  after: FormValues;
}

export interface CustomFormInput {
  key: string;
  label: string;
  checkType: CheckType;
  registerLookup: boolean;
  aliases?: readonly string[];
  reason: string;
}

export const emptyLegalFormBook = (): LegalFormBook => ({
  version: 1,
  forms: [],
  aliasAdditions: [],
});

/** Legal forms plus the spelling lookup of one book; build once per import (`legalFormSet`). */
export interface LegalFormSet {
  forms: readonly LegalForm[];
  /** Spelling -> form key, or null (unknown or ambiguous: never guessed). */
  keyOf(text: string): string | null;
}

/* ---------------------------------------------------------------- normalization */

/** Comparison of spellings (same as the CSV import always used): case, blanks and dots do not matter. */
export const normalizeFormAlias = (s: string): string =>
  s.normalize('NFC').toLowerCase().replace(/[\s.]/g, '');

/**
 * Looser second comparison (`normalizeName` without blanks: hyphens, umlauts, punctuation); the text of a
 * `LegalFormQuestion` is in this form. It is used ONLY for spellings the USER added (own forms, added spellings), never
 * to recognise a built-in spelling: 'GmbH Co KG' stays a question, even with an empty book.
 */
export const foldFormAlias = (s: string): string => normalizeName(s).replace(/\s+/g, '');

const BUILTIN_KEYS: ReadonlySet<string> = new Set(LEGAL_FORMS.map((f) => f.key));

const builtinTexts = (f: LegalForm): string[] => [
  f.key,
  f.label,
  ...(LEGAL_FORM_ALIASES[f.key] ?? []),
];

type OwnerMap = Map<string, Set<string>>;

/**
 * Owners of spellings. `primary` = every spelling (built-in and user) under the usual comparison: the lookup. The user
 * maps hold only what the USER added (primary and loose comparison): the loose lookup. The built-in maps are constants.
 */
interface OwnerIndex {
  primary: OwnerMap;
  userPrimary: OwnerMap;
  userFold: OwnerMap;
}

// copy on write: the sets of the base maps are shared by every book and must never change
function addOwner(map: OwnerMap, n: string, formKey: string): void {
  if (n === '') return;
  const set = new Set(map.get(n) ?? []);
  set.add(formKey);
  map.set(n, set);
}

function indexText(idx: OwnerIndex, formKey: string, text: string): void {
  addOwner(idx.primary, normalizeFormAlias(text), formKey);
  addOwner(idx.userPrimary, normalizeFormAlias(text), formKey);
  addOwner(idx.userFold, foldFormAlias(text), formKey);
}

const BUILTIN_PRIMARY: OwnerMap = new Map();
const BUILTIN_FOLD: OwnerMap = new Map();
for (const f of LEGAL_FORMS)
  for (const t of builtinTexts(f)) {
    addOwner(BUILTIN_PRIMARY, normalizeFormAlias(t), f.key);
    addOwner(BUILTIN_FOLD, foldFormAlias(t), f.key);
  }

const BASE_INDEX: OwnerIndex = {
  primary: BUILTIN_PRIMARY,
  userPrimary: new Map(),
  userFold: new Map(),
};

/** Owners of every spelling: built-in forms, own forms (key, label, aliases) and added spellings. */
function ownerIndex(book: LegalFormBook): OwnerIndex {
  const idx: OwnerIndex = {
    primary: new Map(BUILTIN_PRIMARY),
    userPrimary: new Map(),
    userFold: new Map(),
  };
  for (const f of book.forms)
    for (const t of [f.key, f.label, ...f.aliases]) indexText(idx, f.key, t);
  for (const a of book.aliasAdditions) indexText(idx, a.formKey, a.alias);
  return idx;
}

/**
 * The first owner of one of the texts that is NOT allowed, else null. Any existing owner counts (a different form or the
 * same one), except: `except` (a form that is being changed); `own` (the form the spelling is meant for): its
 * BUILT-IN spellings under the loose comparison are no conflict, because the lookup never matches built-in spellings
 * loosely, so the added spelling is what makes 'GmbH Co KG' findable; with `ownPrimaryOk` its built-in spellings under
 * the usual comparison are none either (an answer to a question whose text only LOOKS like the form). Spellings the
 * user added to `own` earlier are always a collision (the same spelling twice is no information).
 */
function findCollision(
  idx: OwnerIndex,
  texts: readonly string[],
  except: string | null,
  own: string | null = null,
  ownPrimaryOk = false,
): string | null {
  for (const t of texts) {
    const p = normalizeFormAlias(t);
    const f = foldFormAlias(t);
    for (const owner of idx.userPrimary.get(p) ?? []) if (owner !== except) return owner;
    for (const owner of idx.userFold.get(f) ?? []) if (owner !== except) return owner;
    for (const owner of BUILTIN_PRIMARY.get(p) ?? [])
      if (owner !== except && !(ownPrimaryOk && owner === own)) return owner;
    for (const owner of BUILTIN_FOLD.get(f) ?? [])
      if (owner !== except && owner !== own) return owner;
  }
  return null;
}

const lookup = (map: OwnerMap, n: string): string | null | undefined => {
  const s = map.get(n);
  if (s === undefined) return undefined;
  return s.size === 1 ? ([...s][0] as string) : null;
};

function makeSet(forms: readonly LegalForm[], idx: OwnerIndex, useFold: boolean): LegalFormSet {
  return {
    forms,
    keyOf(text: string): string | null {
      const t = String(text);
      const p = lookup(idx.primary, normalizeFormAlias(t));
      if (p !== undefined) return p; // a spelling hit (also an ambiguous one = null) is final
      if (!useFold) return null;
      const f = foldFormAlias(t);
      return f === '' ? null : (lookup(idx.userFold, f) ?? null); // loose: only what the user added
    },
  };
}

/**
 * The built-in forms only, with exactly the lookup the import always had (case, blanks and dots ignored). The default
 * of every function that takes a `LegalFormSet`: leaving the parameter out changes nothing.
 */
export const BUILTIN_LEGAL_FORM_SET: LegalFormSet = makeSet(LEGAL_FORMS, BASE_INDEX, false);

/* ---------------------------------------------------------------- using a book */

const formsCache = new WeakMap<LegalFormBook, readonly LegalForm[]>();
const setCache = new WeakMap<LegalFormBook, LegalFormSet>();

/** Built-in forms followed by the own forms, as `LegalForm[]` (for `checkMandate`, `auditExceptions`). */
export function effectiveLegalForms(book: LegalFormBook): readonly LegalForm[] {
  let forms = formsCache.get(book);
  if (!forms) {
    forms = [
      ...LEGAL_FORMS,
      ...book.forms.map((f) => ({
        key: f.key,
        label: f.label,
        checkType: f.checkType,
        registerLookup: f.registerLookup,
      })),
    ];
    formsCache.set(book, forms);
  }
  return forms;
}

/**
 * Forms and spelling lookup of a book for the import (`ImportOptions.forms`, `mapWorkerResponse`). Cached per book object
 * (books are never changed in place). With a book the lookup tries the usual comparison first (built-in and user
 * spellings) and, only when that finds nothing, the looser `foldFormAlias` over the spellings the USER added (so the
 * text of a `LegalFormQuestion` finds the spelling it was answered with). Built-in spellings are NEVER matched loosely:
 * with an empty book the result is identical to `BUILTIN_LEGAL_FORM_SET` ('GmbH Co KG' stays a question).
 * An ambiguous spelling is never resolved. The book must come from `parseLegalFormBook` or the functions of this file.
 */
export function legalFormSet(book: LegalFormBook): LegalFormSet {
  let s = setCache.get(book);
  if (!s) {
    s = makeSet(effectiveLegalForms(book), ownerIndex(book), true);
    setCache.set(book, s);
  }
  return s;
}

/** Legal form key for a spelling with the added spellings, or null (never guessed). Bulk work: use `legalFormSet`. */
export function legalFormKeyOfWith(book: LegalFormBook, text: string): string | null {
  return legalFormSet(book).keyOf(text);
}

/** Check type of a form in `forms` (use `effectiveLegalForms(book)` for own forms); null = unknown key. */
export function checkTypeOfWith(forms: readonly LegalForm[], legalForm: string): CheckType | null {
  return forms.find((f) => f.key === legalForm)?.checkType ?? null;
}

/**
 * Register lookup of a form in `forms` (use `effectiveLegalForms(book)` for own forms). An UNKNOWN key answers `true`:
 * fail closed, when in doubt the register is looked up (a form that is not in the list must never skip the lookup).
 */
export function needsRegisterLookupWith(forms: readonly LegalForm[], legalForm: string): boolean {
  return forms.find((f) => f.key === legalForm)?.registerLookup ?? true;
}

/** Every spelling of every form (key, label, aliases, added spellings), by form key. For screens and tests. */
export function legalFormTexts(book: LegalFormBook): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const f of LEGAL_FORMS) out.set(f.key, builtinTexts(f));
  for (const f of book.forms) out.set(f.key, [f.key, f.label, ...f.aliases]);
  for (const a of book.aliasAdditions) out.get(a.formKey)?.push(a.alias);
  return out;
}

/** Keys of the legal forms in use (mandates, and parties of an `ImportResult.parties` with a `legalForm`): the `usedKeys` of `removeCustomForm`. */
export function usedLegalFormKeys(
  mandates: readonly Mandate[],
  parties: Readonly<Record<string, unknown>> = {},
): Set<string> {
  const used = new Set<string>();
  for (const m of mandates) used.add(m.legalForm);
  for (const p of Object.values(parties)) {
    const lf = (p as { legalForm?: unknown } | null)?.legalForm;
    if (typeof lf === 'string') used.add(lf);
  }
  return used;
}

/* ---------------------------------------------------------------- validation */

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/;
const KEY_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const CHECK_TYPES: readonly CheckType[] = ['A', 'B', 'C'];

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const onlyKeys = (v: Record<string, unknown>, allowed: readonly string[]): boolean =>
  Object.keys(v).every((k) => allowed.includes(k));

/** A spelling or label: trimmed, 1..MAX_ALIAS_LENGTH characters, no control character, a letter or digit left after both comparisons. */
function cleanText(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  if (t === '' || t.length > MAX_ALIAS_LENGTH || CONTROL.test(t)) return null;
  return normalizeFormAlias(t) === '' || foldFormAlias(t) === '' ? null : t;
}

/** A reason: trimmed, at least 3 letters or digits, at most MAX_FORM_REASON_LENGTH, no control character. */
function cleanReason(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  if (t.length > MAX_FORM_REASON_LENGTH || CONTROL.test(t)) return null;
  return (t.match(/[\p{L}\p{N}]/gu) ?? []).length >= 3 ? t : null;
}

const validKey = (v: unknown): v is string =>
  typeof v === 'string' && v.length <= MAX_FORM_KEY_LENGTH && KEY_RE.test(v);

const userSpellings = (book: LegalFormBook, formKey: string): number =>
  (book.forms.find((f) => f.key === formKey)?.aliases.length ?? 0) +
  book.aliasAdditions.filter((a) => a.formKey === formKey).length;

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

function canon(book: LegalFormBook): LegalFormBook {
  return {
    version: 1,
    forms: [...book.forms].sort((a, b) => cmp(a.key, b.key)),
    aliasAdditions: [...book.aliasAdditions].sort(
      (a, b) =>
        cmp(a.formKey, b.formKey) ||
        cmp(normalizeFormAlias(a.alias), normalizeFormAlias(b.alias)) ||
        cmp(a.alias, b.alias),
    ),
  };
}

const formExists = (book: LegalFormBook, key: string): boolean =>
  BUILTIN_KEYS.has(key) || book.forms.some((f) => f.key === key);

interface FormFields {
  label: string;
  checkType: CheckType;
  registerLookup: boolean;
  aliases: string[];
}

/** Shared by `addCustomForm` and the file reader. Codes: 'bad-form' (any field), 'too-large' (too many aliases). */
function readFormFields(v: Record<string, unknown>): Result<FormFields> {
  const label = cleanText(v.label);
  if (label === null) return fail('bad-form');
  if (!CHECK_TYPES.includes(v.checkType as CheckType) || typeof v.registerLookup !== 'boolean')
    return fail('bad-form');
  const raw = v.aliases === undefined ? [] : v.aliases;
  if (!Array.isArray(raw)) return fail('bad-form');
  if (raw.length > MAX_ALIASES_PER_FORM) return fail('too-large');
  const aliases: string[] = [];
  for (const a of raw as unknown[]) {
    const c = cleanText(a);
    if (c === null) return fail('bad-form');
    aliases.push(c);
  }
  return ok({
    label,
    checkType: v.checkType as CheckType,
    registerLookup: v.registerLookup,
    aliases,
  });
}

/** Aliases without repeats by comparison (a repeat of the same form is no information). */
function dedupe(texts: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const t of texts) {
    const n = normalizeFormAlias(t);
    if (seen.has(n)) continue;
    seen.add(n);
    out.push(t);
  }
  return out;
}

/* ---------------------------------------------------------------- changing a book (immutable) */

/**
 * Adds an own legal form. Codes: 'bad-date' (today), 'bad-form' (key syntax a-z, 0-9, single hyphens, at most
 * MAX_FORM_KEY_LENGTH; label; check type; register flag; spelling; not an object), 'builtin-form' (key of a built-in form),
 * 'duplicate-form' (key already an own form), 'too-large' (MAX_CUSTOM_FORMS or MAX_ALIASES_PER_FORM), 'bad-form-reason'
 * (a reason of at least 3 letters or digits is mandatory), 'alias-collision' (key, label or an alias is already a spelling of
 * ANY form, built-in or own; never resolved silently). The legal classification is the user's responsibility.
 */
export function addCustomForm(
  book: LegalFormBook,
  input: CustomFormInput,
  today: DateKey,
): Result<LegalFormBook> {
  if (!isDateKey(today)) return fail('bad-date');
  if (!isRecord(input)) return fail('bad-form');
  if (!validKey(input.key)) return fail('bad-form');
  if (BUILTIN_KEYS.has(input.key)) return fail('builtin-form');
  if (book.forms.some((f) => f.key === input.key)) return fail('duplicate-form');
  if (book.forms.length >= MAX_CUSTOM_FORMS) return fail('too-large');
  const fields = readFormFields(input);
  if (!fields.ok) return fail(fields.reason);
  const reason = cleanReason(input.reason);
  if (reason === null) return fail('bad-form-reason');
  const form: CustomLegalForm = {
    key: input.key,
    label: fields.value.label,
    checkType: fields.value.checkType,
    registerLookup: fields.value.registerLookup,
    aliases: dedupe(fields.value.aliases),
    createdOn: today,
    reason,
  };
  if (findCollision(ownerIndex(book), [form.key, form.label, ...form.aliases], null) !== null)
    return fail('alias-collision');
  return ok(canon({ ...book, forms: [...book.forms, form] }));
}

/**
 * Adds a spelling to a built-in OR own form. Codes: 'bad-date', 'unknown-legal-form' (form key), 'bad-form' (spelling),
 * 'bad-form-reason', 'too-large' (MAX_ALIASES_PER_FORM), 'alias-collision' (the spelling already belongs to another form,
 * or to this form under the usual comparison, or was added to it before). The spelling may match a BUILT-IN spelling of
 * this form only loosely ('GmbH Co KG' for 'GmbH & Co. KG'): that is no collision, it is what makes it findable.
 * Mandates that use the form are NOT listed (no `affectedMandates`): an existing mandate keeps its form key whatever
 * its source text was; a new spelling only decides how FUTURE import rows are read, and rows that were rejected before
 * are taken over by the next import (the caller imports again). Contrast `changeCustomForm`, which changes duties.
 */
export function addAlias(
  book: LegalFormBook,
  formKey: string,
  alias: string,
  today: DateKey,
  reason: string,
): Result<LegalFormBook> {
  return addAliasWith(book, formKey, alias, today, reason, { ownPrimaryOk: false, noop: false });
}

function addAliasWith(
  book: LegalFormBook,
  formKey: string,
  alias: string,
  today: DateKey,
  reason: string,
  mode: { ownPrimaryOk: boolean; noop: boolean },
): Result<LegalFormBook> {
  if (!isDateKey(today)) return fail('bad-date');
  if (typeof formKey !== 'string' || !formExists(book, formKey)) return fail('unknown-legal-form');
  const a = cleanText(alias);
  if (a === null) return fail('bad-form');
  const r = cleanReason(reason);
  if (r === null) return fail('bad-form-reason');
  const idx = ownerIndex(book);
  if (mode.noop && ownsSpelling(idx, formKey, a)) return ok(book); // already spelled by the user: nothing to add
  if (userSpellings(book, formKey) >= MAX_ALIASES_PER_FORM) return fail('too-large');
  if (findCollision(idx, [a], null, formKey, mode.ownPrimaryOk) !== null)
    return fail('alias-collision');
  return ok(
    canon({
      ...book,
      aliasAdditions: [...book.aliasAdditions, { formKey, alias: a, addedOn: today, reason: r }],
    }),
  );
}

/** The user already added this spelling (usual or loose comparison) to this very form. */
function ownsSpelling(idx: OwnerIndex, formKey: string, text: string): boolean {
  return (
    (idx.userPrimary.get(normalizeFormAlias(text))?.has(formKey) ?? false) ||
    (idx.userFold.get(foldFormAlias(text))?.has(formKey) ?? false)
  );
}

export interface FormChangePatch {
  label?: string | undefined;
  checkType?: CheckType | undefined;
  registerLookup?: boolean | undefined;
}

export interface ChangeResult {
  book: LegalFormBook;
  /** To be stored by the caller. */
  change: FormChange;
  /**
   * Numbers of the given mandates that use this form, when the check type or the register flag changed: their review
   * duties change with it, the user must re-check them. Empty for a label-only change or when none uses the form.
   */
  affectedMandates: string[];
  /**
   * Label change only: the OLD label, kept as a spelling of the form (also in `book.aliasAdditions`), so that it is never
   * free for another form (a freed spelling would redirect the review duties of every row that carries it). Null when the
   * label did not change, or when another spelling of the form already holds the old one.
   */
  reservedSpelling: AliasAddition | null;
}

/**
 * Changes label, check type and/or register flag of an OWN form; built-in forms cannot be changed ('builtin-form').
 * Codes: 'bad-date', 'unknown-legal-form', 'bad-form' (empty patch, unknown field, invalid value, or nothing differs),
 * 'bad-form-reason', 'alias-collision' (new label), 'too-large' (the old label cannot be kept as a spelling: the form
 * is at MAX_ALIASES_PER_FORM). The result carries the log entry (old and new values) and, for a change of check type or
 * register flag, the numbers of `mandates` (all of them, active or not) that use the form. A spelling that once belonged
 * to a form never becomes free: the old label stays with the form as an added spelling (`reservedSpelling`, logged in
 * the book). A spelling added earlier that equals the NEW label is absorbed by the label (still owned by the form).
 */
export function changeCustomForm(
  book: LegalFormBook,
  key: string,
  patch: FormChangePatch,
  today: DateKey,
  reason: string,
  mandates: readonly Mandate[] = [],
): Result<ChangeResult> {
  if (!isDateKey(today)) return fail('bad-date');
  if (typeof key === 'string' && BUILTIN_KEYS.has(key)) return fail('builtin-form');
  const form = typeof key === 'string' ? book.forms.find((f) => f.key === key) : undefined;
  if (!form) return fail('unknown-legal-form');
  if (!isRecord(patch) || !onlyKeys(patch, ['label', 'checkType', 'registerLookup']))
    return fail('bad-form');
  const before: FormValues = {
    label: form.label,
    checkType: form.checkType,
    registerLookup: form.registerLookup,
  };
  const after: FormValues = { ...before };
  if (patch.label !== undefined) {
    const l = cleanText(patch.label);
    if (l === null) return fail('bad-form');
    after.label = l;
  }
  if (patch.checkType !== undefined) {
    if (!CHECK_TYPES.includes(patch.checkType as CheckType)) return fail('bad-form');
    after.checkType = patch.checkType as CheckType;
  }
  if (patch.registerLookup !== undefined) {
    if (typeof patch.registerLookup !== 'boolean') return fail('bad-form');
    after.registerLookup = patch.registerLookup;
  }
  if (
    after.label === before.label &&
    after.checkType === before.checkType &&
    after.registerLookup === before.registerLookup
  )
    return fail('bad-form');
  const r = cleanReason(reason);
  if (r === null) return fail('bad-form-reason');
  if (after.label !== before.label && findCollision(ownerIndex(book), [after.label], key) !== null)
    return fail('alias-collision');
  const dutiesChanged =
    after.checkType !== before.checkType || after.registerLookup !== before.registerLookup;
  const affected = dutiesChanged
    ? [...new Set(mandates.filter((m) => m.legalForm === key).map((m) => m.id))]
    : [];
  // the old label stays reserved for this form (a spelling that once belonged to a form is never freed)
  let additions = book.aliasAdditions;
  let reserved: AliasAddition | null = null;
  if (after.label !== before.label) {
    const sameAs = (x: string, y: string) =>
      normalizeFormAlias(x) === normalizeFormAlias(y) || foldFormAlias(x) === foldFormAlias(y);
    // an added spelling that equals the new label is absorbed by it (the form still owns it)
    additions = additions.filter((a) => !(a.formKey === key && sameAs(a.alias, after.label)));
    const others = [
      form.key,
      after.label,
      ...form.aliases,
      ...additions.filter((a) => a.formKey === key).map((a) => a.alias),
    ];
    if (!others.some((o) => sameAs(o, before.label))) {
      if (
        form.aliases.length + additions.filter((a) => a.formKey === key).length >=
        MAX_ALIASES_PER_FORM
      )
        return fail('too-large');
      reserved = {
        formKey: key,
        alias: before.label,
        addedOn: today,
        reason: `Frühere Bezeichnung: ${r}`.slice(0, MAX_FORM_REASON_LENGTH).trim(),
      };
      additions = [...additions, reserved];
    }
  }
  return ok({
    book: canon({
      ...book,
      forms: book.forms.map((f) => (f.key === key ? { ...f, ...after } : f)),
      aliasAdditions: additions,
    }),
    change: { formKey: key, changedOn: today, reason: r, before, after },
    affectedMandates: affected,
    reservedSpelling: reserved,
  });
}

export interface RemoveResult {
  book: LegalFormBook;
  /** The removed form and its spellings: to be stored by the caller. */
  removed: CustomLegalForm;
  removedAliases: AliasAddition[];
  /**
   * EVERY spelling that is free again after the removal (key, label, aliases, added spellings incl. reserved old labels),
   * so the caller sees what another form can now take over. To be stored with the rest.
   */
  freedSpellings: string[];
}

/**
 * Removes an OWN form together with the spellings added to it, only when no mandate (or party) uses it: `usedKeys` =
 * `usedLegalFormKeys(...)`. Codes: 'builtin-form', 'unknown-legal-form', 'form-in-use'. A removed form frees its
 * spellings (`freedSpellings`): that is safe only because no mandate carries the form. gwg cannot know about mandates it
 * is not given, so `usedKeys` must be built from EVERY stored mandate (also ended ones) and every party.
 */
export function removeCustomForm(
  book: LegalFormBook,
  key: string,
  usedKeys: Iterable<string>,
): Result<RemoveResult> {
  if (typeof key === 'string' && BUILTIN_KEYS.has(key)) return fail('builtin-form');
  const form = typeof key === 'string' ? book.forms.find((f) => f.key === key) : undefined;
  if (!form) return fail('unknown-legal-form');
  for (const u of usedKeys) if (u === key) return fail('form-in-use');
  return ok({
    book: canon({
      ...book,
      forms: book.forms.filter((f) => f.key !== key),
      aliasAdditions: book.aliasAdditions.filter((a) => a.formKey !== key),
    }),
    removed: form,
    removedAliases: book.aliasAdditions.filter((a) => a.formKey === key),
    freedSpellings: [
      form.key,
      form.label,
      ...form.aliases,
      ...book.aliasAdditions.filter((a) => a.formKey === key).map((a) => a.alias),
    ],
  });
}

/* ---------------------------------------------------------------- answering a legal-form question */

export type LegalFormDecision =
  | { action: 'zuordnen'; formKey: string }
  | { action: 'neu-anlegen'; form: Omit<CustomFormInput, 'reason'> };

/** Log entry of an answered question: to be stored by the caller. */
export interface QuestionLog {
  action: 'zugeordnet' | 'angelegt';
  /** The spelling that was added (the normalized question text). */
  text: string;
  formKey: string;
  decidedOn: DateKey;
  reason: string;
}

export interface QuestionResult {
  book: LegalFormBook;
  log: QuestionLog;
}

/**
 * Answers a `legalFormQuestions` entry: 'zuordnen' adds its text as a spelling of an existing form (`addAlias`), 'neu-anlegen'
 * creates an own form that carries the text as one of its aliases (`addCustomForm`). The caller imports again afterwards
 * (with `legalFormSet(book)`): the rejected rows are then taken over (a row whose number now meets an already accepted
 * mandate becomes a DUPLICATE: neither is taken over, both are reported in `duplicates`). Same codes as the two
 * functions; additionally 'bad-form' for a question without a usable text (empty = the source gave no legal form,
 * 'kennung:<id>' = a worker form id missing in the catalog: no spelling can fix that, the catalog or the source must).
 * 'zuordnen' is answerable for every question whose text belongs to one form: a text that only LOOKS like the target
 * form ('GmbH Co KG' for 'GmbH & Co. KG', 'g m b h' for 'GmbH') is no conflict with that form, it is recorded as an
 * added spelling (the lookup never matches built-in spellings loosely, so the record is what makes the source text
 * findable); a text the user already added to the form is a log entry without effect (the book stays as it is). A text
 * that belongs to ANOTHER form is 'alias-collision'.
 */
export function resolveLegalFormQuestion(
  book: LegalFormBook,
  question: Pick<LegalFormQuestion, 'text'>,
  decision: LegalFormDecision,
  today: DateKey,
  reason: string,
): Result<QuestionResult> {
  const text = question?.text;
  if (typeof text !== 'string' || text.trim() === '' || text.startsWith('kennung:'))
    return fail('bad-form');
  if (!isRecord(decision)) return fail('bad-form');
  if (decision.action === 'zuordnen') {
    const r = addAliasWith(book, decision.formKey, text, today, reason, {
      ownPrimaryOk: true,
      noop: true,
    });
    if (!r.ok) return r;
    return ok({
      book: r.value,
      log: {
        action: 'zugeordnet',
        text,
        formKey: decision.formKey,
        decidedOn: today,
        reason: reason.trim(),
      },
    });
  }
  if (decision.action === 'neu-anlegen') {
    const f = decision.form;
    if (!isRecord(f)) return fail('bad-form');
    const aliases = Array.isArray(f.aliases) ? f.aliases : f.aliases === undefined ? [] : null;
    if (aliases === null) return fail('bad-form');
    const r = addCustomForm(book, { ...f, aliases: [text, ...aliases], reason }, today);
    if (!r.ok) return r;
    return ok({
      book: r.value,
      log: { action: 'angelegt', text, formKey: f.key, decidedOn: today, reason: reason.trim() },
    });
  }
  return fail('bad-form');
}

/* ---------------------------------------------------------------- file format */

export interface LegalFormBookRejected {
  section: 'forms' | 'aliasAdditions';
  index: number;
  reason:
    | 'bad-form'
    | 'bad-form-reason'
    | 'bad-date'
    | 'builtin-form'
    | 'duplicate-form'
    | 'alias-collision'
    | 'unknown-legal-form'
    | 'too-large';
}

export interface LegalFormBookFile {
  book: LegalFormBook;
  /** Entries that could not be read; never dropped silently, the caller must show them. */
  rejected: LegalFormBookRejected[];
}

/** Most added spellings a file holds (every form at its limit). */
const MAX_ALIAS_ADDITIONS = (LEGAL_FORMS.length + MAX_CUSTOM_FORMS) * MAX_ALIASES_PER_FORM;

/** Versioned JSON text {version: 1, forms, aliasAdditions}; deterministic order, only the known fields. */
export function serializeLegalFormBook(book: LegalFormBook): string {
  const c = canon(book);
  return JSON.stringify(
    {
      version: 1,
      forms: c.forms.map((f) => ({
        key: f.key,
        label: f.label,
        checkType: f.checkType,
        registerLookup: f.registerLookup,
        aliases: [...f.aliases],
        createdOn: f.createdOn,
        reason: f.reason,
      })),
      aliasAdditions: c.aliasAdditions.map((a) => ({
        formKey: a.formKey,
        alias: a.alias,
        addedOn: a.addedOn,
        reason: a.reason,
      })),
    },
    null,
    2,
  );
}

const FORM_KEYS = ['key', 'label', 'checkType', 'registerLookup', 'aliases', 'createdOn', 'reason'];
const ADDITION_KEYS = ['formKey', 'alias', 'addedOn', 'reason'];

/**
 * Strict reader of the file (a JSON text or the parsed object). The file as a whole must be an object with exactly the
 * fields `version` (1), `forms` and `aliasAdditions`, within the limits (else 'bad-response' / 'too-large'). A single
 * entry that is unreadable (unknown field, wrong type, text not in its trimmed form, a repeated alias in one form), a
 * duplicate, one that wants a built-in key ('builtin-form'), or an added spelling for an unknown form goes to
 * `rejected`; the others are kept. COLLISIONS are decided without looking at the order of the file: when two entries
 * of DIFFERENT forms claim the same spelling (usual or loose comparison), BOTH are rejected 'alias-collision', so
 * re-sorting the file changes nothing; the same holds for a form or an added spelling that takes a spelling of a
 * built-in form (an added spelling may match a built-in spelling of its OWN form). Inside one form the later entry
 * loses ('duplicate-form' for the same spelling twice, 'alias-collision' for a loosely equal one). A rejected form
 * makes the spellings added to it 'unknown-legal-form' and the mandates that use it fail 'unknown-legal-form' (fail
 * closed), so the caller must show `rejected`. `rejected` is sorted: forms before added spellings, then by index.
 */
export function parseLegalFormBook(input: unknown): Result<LegalFormBookFile> {
  let data = input;
  if (typeof input === 'string') {
    if (input.length > MAX_LEGAL_FORM_FILE_CHARS) return fail('too-large');
    try {
      data = JSON.parse(input);
    } catch {
      return fail('bad-response');
    }
  }
  if (!isRecord(data) || !onlyKeys(data, ['version', 'forms', 'aliasAdditions']))
    return fail('bad-response');
  if (data.version !== 1 || !Array.isArray(data.forms) || !Array.isArray(data.aliasAdditions))
    return fail('bad-response');
  if (data.forms.length > MAX_CUSTOM_FORMS || data.aliasAdditions.length > MAX_ALIAS_ADDITIONS)
    return fail('too-large');
  const rejected: LegalFormBookRejected[] = [];
  const reject = (
    section: LegalFormBookRejected['section'],
    index: number,
    reason: LegalFormBookRejected['reason'],
  ) => void rejected.push({ section, index, reason });

  // pass 1: every entry on its own (shape, key, duplicate keys)
  interface FormEntry {
    index: number;
    form: CustomLegalForm;
  }
  const formEntries: FormEntry[] = [];
  const seenKeys = new Set<string>();
  (data.forms as unknown[]).forEach((v, index) => {
    if (!isRecord(v) || !onlyKeys(v, FORM_KEYS) || !validKey(v.key))
      return reject('forms', index, 'bad-form');
    if (BUILTIN_KEYS.has(v.key)) return reject('forms', index, 'builtin-form');
    if (seenKeys.has(v.key)) return reject('forms', index, 'duplicate-form');
    const fields = readFormFields(v);
    if (!fields.ok) return reject('forms', index, fields.reason as LegalFormBookRejected['reason']);
    if (fields.value.aliases.length !== dedupe(fields.value.aliases).length)
      return reject('forms', index, 'bad-form');
    if (!isDateKey(v.createdOn)) return reject('forms', index, 'bad-date');
    const reason = cleanReason(v.reason);
    if (reason === null || reason !== v.reason) return reject('forms', index, 'bad-form-reason');
    const form: CustomLegalForm = {
      key: v.key,
      label: fields.value.label,
      checkType: fields.value.checkType,
      registerLookup: fields.value.registerLookup,
      aliases: fields.value.aliases,
      createdOn: v.createdOn,
      reason,
    };
    if (
      form.label !== v.label ||
      fields.value.aliases.some((a, i) => a !== (v.aliases as unknown[])[i])
    )
      return reject('forms', index, 'bad-form');
    seenKeys.add(form.key);
    formEntries.push({ index, form });
  });

  interface AdditionEntry {
    index: number;
    addition: AliasAddition;
  }
  const additionEntries: AdditionEntry[] = [];
  const countPerForm = new Map<string, number>(
    formEntries.map((e) => [e.form.key, e.form.aliases.length]),
  );
  const ownTexts = new Map<string, string[]>(
    formEntries.map((e) => [e.form.key, [e.form.key, e.form.label, ...e.form.aliases]]),
  );
  (data.aliasAdditions as unknown[]).forEach((v, index) => {
    if (!isRecord(v) || !onlyKeys(v, ADDITION_KEYS))
      return reject('aliasAdditions', index, 'bad-form');
    if (typeof v.formKey !== 'string' || !(BUILTIN_KEYS.has(v.formKey) || seenKeys.has(v.formKey)))
      return reject('aliasAdditions', index, 'unknown-legal-form');
    const alias = cleanText(v.alias);
    if (alias === null || alias !== v.alias) return reject('aliasAdditions', index, 'bad-form');
    if (!isDateKey(v.addedOn)) return reject('aliasAdditions', index, 'bad-date');
    const reason = cleanReason(v.reason);
    if (reason === null || reason !== v.reason)
      return reject('aliasAdditions', index, 'bad-form-reason');
    const count = countPerForm.get(v.formKey) ?? 0;
    if (count >= MAX_ALIASES_PER_FORM) return reject('aliasAdditions', index, 'too-large');
    // the same form twice: the later one loses (same spelling = duplicate, loosely equal = collision)
    const mine = ownTexts.get(v.formKey) ?? [];
    const samePrimary = additionEntries.some(
      (e) =>
        e.addition.formKey === v.formKey &&
        normalizeFormAlias(e.addition.alias) === normalizeFormAlias(alias),
    );
    if (samePrimary) return reject('aliasAdditions', index, 'duplicate-form');
    if (
      mine.some(
        (t) =>
          normalizeFormAlias(t) === normalizeFormAlias(alias) ||
          foldFormAlias(t) === foldFormAlias(alias),
      )
    )
      return reject('aliasAdditions', index, 'alias-collision');
    mine.push(alias);
    ownTexts.set(v.formKey, mine);
    countPerForm.set(v.formKey, count + 1);
    additionEntries.push({
      index,
      addition: { formKey: v.formKey, alias, addedOn: v.addedOn, reason },
    });
  });

  // pass 2: collisions between entries of DIFFERENT forms and with built-in forms; symmetric, so order does not matter
  interface Claim {
    id: string;
    formKey: string;
  }
  const claims = { primary: new Map<string, Claim[]>(), fold: new Map<string, Claim[]>() };
  const claim = (id: string, formKey: string, texts: readonly string[]) => {
    for (const t of texts)
      for (const [map, n] of [
        [claims.primary, normalizeFormAlias(t)],
        [claims.fold, foldFormAlias(t)],
      ] as const) {
        if (n === '') continue;
        const list = map.get(n) ?? [];
        list.push({ id, formKey });
        map.set(n, list);
      }
  };
  for (const e of formEntries)
    claim(`f${e.index}`, e.form.key, [e.form.key, e.form.label, ...e.form.aliases]);
  for (const e of additionEntries) claim(`a${e.index}`, e.addition.formKey, [e.addition.alias]);
  const collides = (id: string, formKey: string, texts: readonly string[], isForm: boolean) => {
    for (const t of texts) {
      const p = normalizeFormAlias(t);
      const f = foldFormAlias(t);
      for (const [map, n] of [
        [claims.primary, p],
        [claims.fold, f],
      ] as const)
        for (const c of map.get(n) ?? []) if (c.id !== id && c.formKey !== formKey) return true;
      // built-in forms: a form takes none of their spellings; an added spelling may match its OWN built-in form
      for (const owner of BUILTIN_PRIMARY.get(p) ?? [])
        if (isForm || owner !== formKey) return true;
      for (const owner of BUILTIN_FOLD.get(f) ?? []) if (isForm || owner !== formKey) return true;
    }
    return false;
  };
  const badForms = new Set<string>();
  for (const e of formEntries)
    if (collides(`f${e.index}`, e.form.key, [e.form.key, e.form.label, ...e.form.aliases], true)) {
      reject('forms', e.index, 'alias-collision');
      badForms.add(e.form.key);
    }
  const book: LegalFormBook = emptyLegalFormBook();
  for (const e of formEntries) if (!badForms.has(e.form.key)) book.forms.push(e.form);
  for (const e of additionEntries) {
    const { formKey, alias } = e.addition;
    if (collides(`a${e.index}`, formKey, [alias], false))
      reject('aliasAdditions', e.index, 'alias-collision');
    else if (badForms.has(formKey)) reject('aliasAdditions', e.index, 'unknown-legal-form');
    else book.aliasAdditions.push(e.addition);
  }
  rejected.sort(
    (x, y) => (x.section === y.section ? 0 : x.section === 'forms' ? -1 : 1) || x.index - y.index,
  );
  return ok({ book: canon(book), rejected });
}
