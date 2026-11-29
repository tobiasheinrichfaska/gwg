import {
  BUILTIN_LEGAL_FORM_SET,
  LEGAL_FORMS,
  MAX_ALIASES_PER_FORM,
  MAX_ALIAS_LENGTH,
  MAX_CUSTOM_FORMS,
  addAlias,
  addCustomForm,
  auditExceptions,
  changeCustomForm,
  checkMandate,
  checkTypeOfWith,
  effectiveLegalForms,
  emptyLegalFormBook,
  importMandates,
  legalFormKeyOf,
  legalFormKeyOfWith,
  legalFormSet,
  legalFormTexts,
  mapWorkerResponse,
  needsRegisterLookupWith,
  parseLegalFormBook,
  removeCustomForm,
  resolveLegalFormQuestion,
  serializeLegalFormBook,
  usedLegalFormKeys,
  type CustomFormInput,
  type LegalFormBook,
  type Result,
  type WorkerResponse,
} from '../src/logic/index.ts';
import { mandate } from './helpers.ts';

const TODAY = '2026-11-29';
const REASON = 'Einordnung durch die Kanzlei';

function value<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(`expected ok, got ${r.reason}`);
  return r.value;
}
const reasonOf = <T>(r: Result<T>) => (r.ok ? 'ok' : r.reason);

const fantasia: CustomFormInput = {
  key: 'fantasia-gesellschaft',
  label: 'Fantasia-Gesellschaft',
  checkType: 'C',
  registerLookup: false,
  aliases: ['Fantasia Ges.'],
  reason: REASON,
};
const stiftung: CustomFormInput = {
  key: 'muster-stiftung-co',
  label: 'Muster-Stiftung & Co',
  checkType: 'C',
  registerLookup: true,
  reason: REASON,
};

function bookWith(...inputs: CustomFormInput[]): LegalFormBook {
  let b = emptyLegalFormBook();
  for (const i of inputs) b = value(addCustomForm(b, i, TODAY));
  return b;
}

describe('addCustomForm', () => {
  it('adds a form, immutably, and finds it by key, label and alias', () => {
    const empty = emptyLegalFormBook();
    const b = value(addCustomForm(empty, fantasia, TODAY));
    expect(empty.forms).toEqual([]);
    expect(b.forms).toHaveLength(1);
    expect(b.forms[0]).toMatchObject({
      key: 'fantasia-gesellschaft',
      createdOn: TODAY,
      reason: REASON,
    });
    for (const t of [
      'Fantasia-Gesellschaft',
      'fantasia-gesellschaft',
      'FANTASIA GES.',
      'fantasiages',
    ])
      expect(legalFormKeyOfWith(b, t)).toBe(
        t === 'fantasiages' ? 'fantasia-gesellschaft' : 'fantasia-gesellschaft',
      );
  });
  it('rejects a bad key, a built-in key and a repeated key', () => {
    const e = emptyLegalFormBook();
    for (const key of ['', 'Fantasia', 'a_b', '-a', 'a--b', 'a-', 'ä', '__proto__', 'x'.repeat(41)])
      expect(reasonOf(addCustomForm(e, { ...fantasia, key }, TODAY))).toBe('bad-form');
    expect(reasonOf(addCustomForm(e, { ...fantasia, key: 'gmbh' }, TODAY))).toBe('builtin-form');
    expect(reasonOf(addCustomForm(e, { ...fantasia, key: 'ek' }, TODAY))).toBe('builtin-form');
    expect(reasonOf(addCustomForm(bookWith(fantasia), fantasia, TODAY))).toBe('duplicate-form');
  });
  it('rejects bad label, check type, register flag, aliases, reason and date', () => {
    const e = emptyLegalFormBook();
    const bad = (over: object) =>
      reasonOf(addCustomForm(e, { ...fantasia, ...over } as CustomFormInput, TODAY));
    expect(bad({ label: '' })).toBe('bad-form');
    expect(bad({ label: '   ' })).toBe('bad-form');
    expect(bad({ label: 'A\u0000B' })).toBe('bad-form');
    expect(bad({ label: 'x'.repeat(MAX_ALIAS_LENGTH + 1) })).toBe('bad-form');
    expect(bad({ label: '..' })).toBe('bad-form');
    expect(bad({ checkType: 'D' })).toBe('bad-form');
    expect(bad({ registerLookup: 'ja' })).toBe('bad-form');
    expect(bad({ aliases: 'x' })).toBe('bad-form');
    expect(bad({ aliases: [''] })).toBe('bad-form');
    expect(bad({ aliases: [5] })).toBe('bad-form');
    expect(
      bad({ aliases: Array.from({ length: MAX_ALIASES_PER_FORM + 1 }, (_, i) => `Alias ${i}`) }),
    ).toBe('too-large');
    expect(bad({ reason: '' })).toBe('bad-form-reason');
    expect(bad({ reason: 'ab' })).toBe('bad-form-reason');
    expect(bad({ reason: '--- ...' })).toBe('bad-form-reason');
    expect(bad({ reason: 'x'.repeat(501) })).toBe('bad-form-reason');
    expect(reasonOf(addCustomForm(e, fantasia, '2026-13-01'))).toBe('bad-date');
    expect(reasonOf(addCustomForm(e, null as unknown as CustomFormInput, TODAY))).toBe('bad-form');
  });
  it('refuses a collision with a built-in spelling, never silently', () => {
    const e = emptyLegalFormBook();
    for (const t of [
      'GmbH',
      'g.m.b.h',
      'G M B H',
      'Aktiengesellschaft',
      'e.V.',
      'Natürliche Person',
      'GmbH & Co. KG',
    ])
      expect(reasonOf(addCustomForm(e, { ...fantasia, aliases: [t] }, TODAY))).toBe(
        'alias-collision',
      );
    expect(reasonOf(addCustomForm(e, { ...fantasia, label: 'Verein' }, TODAY))).toBe(
      'alias-collision',
    );
    // the key counts as a spelling too: 'Stiftung' as a key would be built-in anyway, 'se' likewise
    expect(
      reasonOf(
        addCustomForm(
          e,
          { ...fantasia, aliases: ['Gesellschaft-mit-beschränkter-Haftung'] },
          TODAY,
        ),
      ),
    ).toBe('alias-collision');
  });
  it('refuses a collision with an own form (key, label, alias, loose spelling)', () => {
    const b = bookWith(fantasia);
    const other = { ...stiftung };
    expect(reasonOf(addCustomForm(b, { ...other, aliases: ['fantasia ges'] }, TODAY))).toBe(
      'alias-collision',
    );
    expect(reasonOf(addCustomForm(b, { ...other, label: 'Fantasia Gesellschaft' }, TODAY))).toBe(
      'alias-collision',
    );
    expect(
      reasonOf(addCustomForm(b, { ...other, aliases: ['FANTASIA-GESELLSCHAFT'] }, TODAY)),
    ).toBe('alias-collision');
    expect(reasonOf(addCustomForm(b, other, TODAY))).toBe('ok');
  });
  it('repeats in the own alias list collapse; the key spelling is the form itself', () => {
    const b = value(
      addCustomForm(
        emptyLegalFormBook(),
        { ...fantasia, aliases: ['Abc', 'abc', 'A.b.c', 'Fantasia-Gesellschaft'] },
        TODAY,
      ),
    );
    expect(b.forms[0]?.aliases).toEqual(['Abc', 'Fantasia-Gesellschaft']);
  });
  it('limits the number of own forms', () => {
    let b = emptyLegalFormBook();
    for (let i = 0; i < MAX_CUSTOM_FORMS; i++)
      b = value(
        addCustomForm(b, { ...stiftung, key: `form-${i}`, label: `Form Nummer ${i}x` }, TODAY),
      );
    expect(
      reasonOf(addCustomForm(b, { ...stiftung, key: 'one-more', label: 'Eine mehr' }, TODAY)),
    ).toBe('too-large');
  });
});

describe('addAlias', () => {
  it('adds a spelling to a built-in form without changing the form', () => {
    const b = value(addAlias(emptyLegalFormBook(), 'gmbh', 'Ges. m. b. H.x', TODAY, REASON));
    expect(legalFormKeyOfWith(b, 'ges.m.b.h.x')).toBe('gmbh');
    expect(legalFormKeyOf('ges.m.b.h.x')).toBeNull(); // the built-in lookup is untouched
    expect(effectiveLegalForms(b).slice(0, LEGAL_FORMS.length)).toEqual(LEGAL_FORMS);
    expect(b.aliasAdditions).toEqual([
      { formKey: 'gmbh', alias: 'Ges. m. b. H.x', addedOn: TODAY, reason: REASON },
    ]);
  });
  it('adds a spelling to an own form', () => {
    const b = value(
      addAlias(bookWith(fantasia), 'fantasia-gesellschaft', 'Fanta GmbH', TODAY, REASON),
    );
    expect(legalFormKeyOfWith(b, 'fanta gmbh')).toBe('fantasia-gesellschaft');
  });
  it('rejects unknown form, collision (also with the same form), bad spelling, bad reason', () => {
    const b = bookWith(fantasia);
    expect(reasonOf(addAlias(b, 'nope', 'Neu', TODAY, REASON))).toBe('unknown-legal-form');
    expect(reasonOf(addAlias(b, 'gmbh', 'AG', TODAY, REASON))).toBe('alias-collision');
    expect(reasonOf(addAlias(b, 'gmbh', 'gmbh', TODAY, REASON))).toBe('alias-collision');
    expect(reasonOf(addAlias(b, 'gmbh', 'Fantasia Ges', TODAY, REASON))).toBe('alias-collision');
    expect(reasonOf(addAlias(b, 'gmbh', '', TODAY, REASON))).toBe('bad-form');
    expect(reasonOf(addAlias(b, 'gmbh', 'Neu', TODAY, 'x'))).toBe('bad-form-reason');
    expect(reasonOf(addAlias(b, 'gmbh', 'Neu', 'gestern', REASON))).toBe('bad-date');
    expect(reasonOf(addAlias(b, '__proto__', 'Neu', TODAY, REASON))).toBe('unknown-legal-form');
  });
  it('limits the spellings per form', () => {
    let b = emptyLegalFormBook();
    for (let i = 0; i < MAX_ALIASES_PER_FORM; i++)
      b = value(addAlias(b, 'gmbh', `Gesellschaft Variante ${i}`, TODAY, REASON));
    expect(reasonOf(addAlias(b, 'gmbh', 'Eine mehr', TODAY, REASON))).toBe('too-large');
  });
});

describe('changeCustomForm', () => {
  const used = [
    mandate({ id: '1', legalForm: 'fantasia-gesellschaft' }),
    mandate({ id: '2' }),
    mandate({ id: '3', legalForm: 'fantasia-gesellschaft', active: false }),
  ];
  it('logs the old values and lists the affected mandates when the duties change', () => {
    const r = value(
      changeCustomForm(
        bookWith(fantasia),
        'fantasia-gesellschaft',
        { checkType: 'B', registerLookup: true },
        TODAY,
        REASON,
        used,
      ),
    );
    expect(r.change).toEqual({
      formKey: 'fantasia-gesellschaft',
      changedOn: TODAY,
      reason: REASON,
      before: { label: 'Fantasia-Gesellschaft', checkType: 'C', registerLookup: false },
      after: { label: 'Fantasia-Gesellschaft', checkType: 'B', registerLookup: true },
    });
    expect(r.affectedMandates).toEqual(['1', '3']);
    expect(checkTypeOfWith(effectiveLegalForms(r.book), 'fantasia-gesellschaft')).toBe('B');
    expect(needsRegisterLookupWith(effectiveLegalForms(r.book), 'fantasia-gesellschaft')).toBe(
      true,
    );
  });
  it('a label-only change affects no mandate; the register flag alone does', () => {
    const b = bookWith(fantasia);
    expect(
      value(
        changeCustomForm(
          b,
          'fantasia-gesellschaft',
          { label: 'Fantasia GmbH neu' },
          TODAY,
          REASON,
          used,
        ),
      ).affectedMandates,
    ).toEqual([]);
    expect(
      value(
        changeCustomForm(b, 'fantasia-gesellschaft', { registerLookup: true }, TODAY, REASON, used),
      ).affectedMandates,
    ).toEqual(['1', '3']);
  });
  it('nothing affected when no mandate uses the form', () => {
    expect(
      value(
        changeCustomForm(
          bookWith(fantasia),
          'fantasia-gesellschaft',
          { checkType: 'A' },
          TODAY,
          REASON,
          [mandate()],
        ),
      ).affectedMandates,
    ).toEqual([]);
  });
  it('built-in forms cannot be changed', () => {
    expect(
      reasonOf(changeCustomForm(emptyLegalFormBook(), 'gmbh', { checkType: 'A' }, TODAY, REASON)),
    ).toBe('builtin-form');
  });
  it('rejects unknown form, empty or unchanged patch, unknown field, bad values, bad reason, label collision', () => {
    const b = bookWith(fantasia, stiftung);
    const k = 'fantasia-gesellschaft';
    expect(reasonOf(changeCustomForm(b, 'nope', { checkType: 'A' }, TODAY, REASON))).toBe(
      'unknown-legal-form',
    );
    expect(reasonOf(changeCustomForm(b, k, {}, TODAY, REASON))).toBe('bad-form');
    expect(reasonOf(changeCustomForm(b, k, { checkType: 'C' }, TODAY, REASON))).toBe('bad-form');
    expect(reasonOf(changeCustomForm(b, k, { key: 'x' } as never, TODAY, REASON))).toBe('bad-form');
    expect(reasonOf(changeCustomForm(b, k, { checkType: 'Z' as never }, TODAY, REASON))).toBe(
      'bad-form',
    );
    expect(reasonOf(changeCustomForm(b, k, { registerLookup: 1 as never }, TODAY, REASON))).toBe(
      'bad-form',
    );
    expect(reasonOf(changeCustomForm(b, k, { label: '' }, TODAY, REASON))).toBe('bad-form');
    expect(reasonOf(changeCustomForm(b, k, { checkType: 'A' }, TODAY, ''))).toBe('bad-form-reason');
    expect(reasonOf(changeCustomForm(b, k, { label: 'Muster-Stiftung & Co' }, TODAY, REASON))).toBe(
      'alias-collision',
    );
    expect(reasonOf(changeCustomForm(b, k, { label: 'GmbH' }, TODAY, REASON))).toBe(
      'alias-collision',
    );
    expect(reasonOf(changeCustomForm(b, k, { checkType: 'A' }, 'x', REASON))).toBe('bad-date');
  });
  it('a changed form changes the review duty of checkMandate/auditExceptions', () => {
    const m = mandate({ legalForm: 'fantasia-gesellschaft' });
    const b = bookWith(fantasia);
    expect(checkMandate(m).ok).toBe(false); // unknown without the book
    expect(checkMandate(m, undefined, effectiveLegalForms(b)).ok).toBe(true);
    expect(auditExceptions([m], TODAY).invalid).toHaveLength(1);
    expect(auditExceptions([m], TODAY, undefined, effectiveLegalForms(b)).invalid).toHaveLength(0);
  });
});

describe('removeCustomForm', () => {
  it('removes an unused own form with its added spellings and returns them', () => {
    let b = bookWith(fantasia, stiftung);
    b = value(addAlias(b, 'fantasia-gesellschaft', 'Fanta', TODAY, REASON));
    const r = value(removeCustomForm(b, 'fantasia-gesellschaft', ['gmbh']));
    expect(r.book.forms.map((f) => f.key)).toEqual(['muster-stiftung-co']);
    expect(r.book.aliasAdditions).toEqual([]);
    expect(r.removed.key).toBe('fantasia-gesellschaft');
    expect(r.removedAliases).toHaveLength(1);
    expect(legalFormKeyOfWith(r.book, 'Fanta')).toBeNull();
    // the spelling is free again
    expect(
      reasonOf(
        addCustomForm(
          r.book,
          { ...fantasia, key: 'andere', label: 'Fantasia-Gesellschaft' },
          TODAY,
        ),
      ),
    ).toBe('ok');
  });
  it('refuses a form that a mandate or a party uses', () => {
    const b = bookWith(fantasia);
    const ms = [mandate({ legalForm: 'fantasia-gesellschaft' })];
    expect(reasonOf(removeCustomForm(b, 'fantasia-gesellschaft', usedLegalFormKeys(ms)))).toBe(
      'form-in-use',
    );
    expect(
      reasonOf(
        removeCustomForm(
          b,
          'fantasia-gesellschaft',
          usedLegalFormKeys([], {
            'datev:1': {
              kind: 'gesellschaft',
              name: 'X',
              legalForm: 'fantasia-gesellschaft',
              registerNumber: null,
            },
            'datev:2': { surname: 'A', firstname: '', birth: null },
          }),
        ),
      ),
    ).toBe('form-in-use');
  });
  it('built-in and unknown forms', () => {
    expect(reasonOf(removeCustomForm(emptyLegalFormBook(), 'gmbh', []))).toBe('builtin-form');
    expect(reasonOf(removeCustomForm(emptyLegalFormBook(), 'nope', []))).toBe('unknown-legal-form');
  });
});

describe('legal form sets', () => {
  it('without a book nothing changes: the built-in lookup is exactly the old one', () => {
    expect(BUILTIN_LEGAL_FORM_SET.forms).toBe(LEGAL_FORMS);
    expect(legalFormKeyOf('GmbH')).toBe('gmbh');
    expect(legalFormKeyOf('g.m.b.h')).toBe('gmbh');
    expect(legalFormKeyOf('Gesellschaft-mit-beschränkter-Haftung')).toBeNull();
    expect(legalFormKeyOf('Fantasia-Gesellschaft')).toBeNull();
  });
  it('built-in spellings resolve the same with an own book', () => {
    const set = legalFormSet(bookWith(fantasia, stiftung));
    for (const [key, texts] of legalFormTexts(emptyLegalFormBook()))
      for (const t of texts) expect(set.keyOf(t)).toBe(BUILTIN_LEGAL_FORM_SET.keyOf(t) ?? key);
  });
  it('is cached per book and never guesses', () => {
    const b = bookWith(fantasia);
    expect(legalFormSet(b)).toBe(legalFormSet(b));
    expect(legalFormKeyOfWith(b, 'Unbekannt')).toBeNull();
    expect(legalFormKeyOfWith(b, '...')).toBeNull();
    expect(legalFormKeyOfWith(b, '')).toBeNull();
  });
  it('check type and register lookup of own and built-in forms', () => {
    const forms = effectiveLegalForms(bookWith(fantasia, stiftung));
    expect(checkTypeOfWith(forms, 'gmbh')).toBe('C');
    expect(checkTypeOfWith(forms, 'muster-stiftung-co')).toBe('C');
    expect(needsRegisterLookupWith(forms, 'muster-stiftung-co')).toBe(true);
    expect(needsRegisterLookupWith(forms, 'fantasia-gesellschaft')).toBe(false);
    expect(checkTypeOfWith(forms, 'nope')).toBeNull();
    expect(needsRegisterLookupWith(forms, 'nope')).toBe(false);
  });
});

describe('answering a legal form question (end to end)', () => {
  const csv =
    'Mandantennummer;Name;Rechtsform;Status\n1;Alpha;GmbH;aktiv\n2;Beta;Fantasia-Gesellschaft;aktiv\n3;Gamma;Fantasia-Gesellschaft;aktiv\n4;Delta;Muster-Stiftung & Co;aktiv\n';
  const imp = (book?: LegalFormBook) =>
    value(importMandates(csv, book ? { forms: legalFormSet(book) } : {}));

  it('assign to an existing form: the second import takes the rows over', () => {
    const first = imp();
    expect(first.mandates.map((m) => m.id)).toEqual(['1']);
    const q = first.legalFormQuestions.find((x) => x.text === 'fantasia gesellschaft');
    expect(q).toMatchObject({ count: 2, mandateIds: ['2', '3'] });
    const r = value(
      resolveLegalFormQuestion(
        emptyLegalFormBook(),
        q!,
        { action: 'zuordnen', formKey: 'gmbh' },
        TODAY,
        REASON,
      ),
    );
    expect(r.log).toEqual({
      action: 'zugeordnet',
      text: 'fantasia gesellschaft',
      formKey: 'gmbh',
      decidedOn: TODAY,
      reason: REASON,
    });
    const second = imp(r.book);
    expect(second.mandates.map((m) => [m.id, m.legalForm])).toEqual([
      ['1', 'gmbh'],
      ['2', 'gmbh'],
      ['3', 'gmbh'],
    ]);
    expect(second.legalFormQuestions.map((x) => x.text)).toEqual(['muster stiftung co']);
  });
  it('create a new form: both Fantasia rows and, after the next answer, the foundation row', () => {
    let book = emptyLegalFormBook();
    const q1 = imp().legalFormQuestions.find((x) => x.text === 'fantasia gesellschaft')!;
    const r1 = value(
      resolveLegalFormQuestion(
        book,
        q1,
        {
          action: 'neu-anlegen',
          form: { key: fantasia.key, label: fantasia.label, checkType: 'C', registerLookup: false },
        },
        TODAY,
        REASON,
      ),
    );
    expect(r1.log).toMatchObject({ action: 'angelegt', formKey: 'fantasia-gesellschaft' });
    book = r1.book;
    const second = imp(book);
    expect(second.mandates.map((m) => m.legalForm)).toEqual([
      'gmbh',
      'fantasia-gesellschaft',
      'fantasia-gesellschaft',
    ]);
    const q2 = second.legalFormQuestions[0]!;
    expect(q2.text).toBe('muster stiftung co');
    book = value(
      resolveLegalFormQuestion(
        book,
        q2,
        {
          action: 'neu-anlegen',
          form: { key: stiftung.key, label: stiftung.label, checkType: 'C', registerLookup: true },
        },
        TODAY,
        REASON,
      ),
    ).book;
    const third = imp(book);
    expect(third.mandates).toHaveLength(4);
    expect(third.legalFormQuestions).toEqual([]);
    expect(third.rejected).toEqual([]);
    // the mandates pass the review with the book's forms
    const forms = effectiveLegalForms(book);
    expect(third.mandates.every((m) => checkMandate(m, undefined, forms).ok)).toBe(true);
  });
  it('the worker import takes the new form too', () => {
    const resp: WorkerResponse = {
      legalForms: [{ id: 'lf1', name: 'Fantasia-Gesellschaft' }],
      failures: [],
      clients: [{ number: '7', name: 'Fantasia Eins', status: 'active', legal_person_id: 'x' }],
      addressees: [{ id: 'x', current_legal_form_id: 'lf1' }],
      relationships: [],
    };
    const before = value(mapWorkerResponse(resp));
    expect(before.mandates).toEqual([]);
    expect(before.legalFormQuestions[0]?.text).toBe('fantasia gesellschaft');
    const book = value(
      resolveLegalFormQuestion(
        emptyLegalFormBook(),
        before.legalFormQuestions[0]!,
        { action: 'zuordnen', formKey: 'gbr' },
        TODAY,
        REASON,
      ),
    ).book;
    const after = value(mapWorkerResponse(resp, undefined, legalFormSet(book)));
    expect(after.mandates.map((m) => m.legalForm)).toEqual(['gbr']);
  });
  it('refuses questions that no spelling can fix, and bad decisions', () => {
    const b = emptyLegalFormBook();
    for (const text of ['', '   ', 'kennung:12'])
      expect(
        reasonOf(
          resolveLegalFormQuestion(
            b,
            { text },
            { action: 'zuordnen', formKey: 'gmbh' },
            TODAY,
            REASON,
          ),
        ),
      ).toBe('bad-form');
    const q = { text: 'fantasia gesellschaft' };
    expect(
      reasonOf(
        resolveLegalFormQuestion(b, q, { action: 'zuordnen', formKey: 'nope' }, TODAY, REASON),
      ),
    ).toBe('unknown-legal-form');
    expect(reasonOf(resolveLegalFormQuestion(b, q, { action: 'x' } as never, TODAY, REASON))).toBe(
      'bad-form',
    );
    expect(
      reasonOf(resolveLegalFormQuestion(b, q, { action: 'zuordnen', formKey: 'gmbh' }, TODAY, '')),
    ).toBe('bad-form-reason');
    // a text that is already a spelling of another form cannot be assigned twice
    expect(
      reasonOf(
        resolveLegalFormQuestion(
          b,
          { text: 'gmbh' },
          { action: 'zuordnen', formKey: 'ag' },
          TODAY,
          REASON,
        ),
      ),
    ).toBe('alias-collision');
  });
});

describe('file format', () => {
  const full = (): LegalFormBook => {
    let b = bookWith(fantasia, stiftung);
    b = value(addAlias(b, 'gmbh', 'Ges. mbH extra', TODAY, REASON));
    return value(addAlias(b, 'muster-stiftung-co', 'M-Stiftung', TODAY, REASON));
  };
  it('round trips deterministically', () => {
    const b = full();
    const text = serializeLegalFormBook(b);
    const back = value(parseLegalFormBook(text));
    expect(back.rejected).toEqual([]);
    expect(back.book).toEqual(b);
    expect(serializeLegalFormBook(back.book)).toBe(text);
    expect(value(parseLegalFormBook(JSON.parse(text))).book).toEqual(b);
    expect(value(parseLegalFormBook(serializeLegalFormBook(emptyLegalFormBook()))).book).toEqual(
      emptyLegalFormBook(),
    );
  });
  it('refuses a file as a whole: version, shape, unknown field, size', () => {
    const ok1 = JSON.parse(serializeLegalFormBook(full())) as Record<string, unknown>;
    for (const bad of [
      null,
      5,
      [],
      'x',
      '{',
      JSON.stringify({ ...ok1, version: 2 }),
      JSON.stringify({ ...ok1, extra: 1 }),
      JSON.stringify({ version: 1, forms: [] }),
      JSON.stringify({ version: 1, forms: {}, aliasAdditions: [] }),
      '{"__proto__":{"a":1},"version":1,"forms":[],"aliasAdditions":[]}',
    ])
      expect(reasonOf(parseLegalFormBook(bad))).toBe('bad-response');
    expect(reasonOf(parseLegalFormBook('x'.repeat(10_000_001)))).toBe('too-large');
    const many = {
      version: 1,
      forms: Array.from({ length: MAX_CUSTOM_FORMS + 1 }, () => ({})),
      aliasAdditions: [],
    };
    expect(reasonOf(parseLegalFormBook(many))).toBe('too-large');
  });
  const parsedWith = (
    mut: (o: {
      forms: Record<string, unknown>[];
      aliasAdditions: Record<string, unknown>[];
    }) => void,
  ) => {
    const o = JSON.parse(serializeLegalFormBook(full())) as {
      forms: Record<string, unknown>[];
      aliasAdditions: Record<string, unknown>[];
    };
    mut(o);
    return value(parseLegalFormBook(o));
  };
  it('rejects a form that wants a built-in key (the others are kept)', () => {
    const r = parsedWith((o) => void (o.forms[0]!.key = 'gmbh'));
    expect(r.rejected).toEqual([{ section: 'forms', index: 0, reason: 'builtin-form' }]);
    expect(r.book.forms.map((f) => f.key)).toEqual(['muster-stiftung-co']);
    expect(legalFormKeyOfWith(r.book, 'GmbH')).toBe('gmbh');
  });
  it('rejects duplicates, collisions and unreadable entries', () => {
    let r = parsedWith((o) => void o.forms.push({ ...o.forms[0]! }));
    expect(r.rejected).toEqual([{ section: 'forms', index: 2, reason: 'duplicate-form' }]);
    r = parsedWith((o) => void (o.forms[0]!.aliases = ['AG']));
    expect(r.rejected).toEqual([{ section: 'forms', index: 0, reason: 'alias-collision' }]);
    r = parsedWith((o) => void (o.forms[1]!.label = 'Fantasia Gesellschaft'));
    expect(r.rejected[0]).toEqual({ section: 'forms', index: 1, reason: 'alias-collision' });
    // the spelling added to the rejected form is reported too, never silently kept
    expect(r.rejected[1]).toEqual({
      section: 'aliasAdditions',
      index: 1,
      reason: 'unknown-legal-form',
    });
    r = parsedWith((o) => void (o.forms[0]!.extra = 1));
    expect(r.rejected[0]).toEqual({ section: 'forms', index: 0, reason: 'bad-form' });
    r = parsedWith((o) => void (o.forms[0]!.checkType = 'Q'));
    expect(r.rejected[0]?.reason).toBe('bad-form');
    r = parsedWith((o) => void (o.forms[0]!.createdOn = '2026-02-30'));
    expect(r.rejected[0]?.reason).toBe('bad-date');
    r = parsedWith((o) => void (o.forms[0]!.reason = 'ab'));
    expect(r.rejected[0]?.reason).toBe('bad-form-reason');
    r = parsedWith((o) => void (o.forms[0]!.label = '  padded '));
    expect(r.rejected[0]?.reason).toBe('bad-form');
    r = parsedWith((o) => void (o.forms[0]!.aliases = ['Abc', 'abc']));
    expect(r.rejected[0]?.reason).toBe('bad-form');
    r = parsedWith((o) => void (o.forms[0]!.key = '__proto__'));
    expect(r.rejected[0]?.reason).toBe('bad-form');
    r = parsedWith((o) => void o.forms.push(null as never));
    expect(r.rejected).toEqual([{ section: 'forms', index: 2, reason: 'bad-form' }]);
  });
  it('rejects bad added spellings', () => {
    let r = parsedWith((o) => void o.aliasAdditions.push({ ...o.aliasAdditions[0]! }));
    expect(r.rejected).toEqual([{ section: 'aliasAdditions', index: 2, reason: 'duplicate-form' }]);
    r = parsedWith((o) => void (o.aliasAdditions[0]!.alias = 'AG'));
    expect(r.rejected).toEqual([
      { section: 'aliasAdditions', index: 0, reason: 'alias-collision' },
    ]);
    r = parsedWith((o) => void (o.aliasAdditions[0]!.formKey = 'nope'));
    expect(r.rejected[0]?.reason).toBe('unknown-legal-form');
    r = parsedWith((o) => void (o.aliasAdditions[0]!.addedOn = 'x'));
    expect(r.rejected[0]?.reason).toBe('bad-date');
    r = parsedWith((o) => void (o.aliasAdditions[0]!.extra = 1));
    expect(r.rejected[0]?.reason).toBe('bad-form');
    r = parsedWith((o) => void (o.aliasAdditions[0]!.reason = ''));
    expect(r.rejected[0]?.reason).toBe('bad-form-reason');
    r = parsedWith((o) => {
      o.aliasAdditions = Array.from({ length: MAX_ALIASES_PER_FORM + 1 }, (_, i) => ({
        formKey: 'gmbh',
        alias: `Variante ${i}`,
        addedOn: TODAY,
        reason: REASON,
      }));
    });
    expect(r.rejected).toEqual([
      { section: 'aliasAdditions', index: MAX_ALIASES_PER_FORM, reason: 'too-large' },
    ]);
  });
});

/* ---------------------------------------------------------------- fuzz */

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const KEYS = [
  'gmbh',
  'ag',
  'alpha',
  'beta',
  'gamma-x',
  'delta',
  '__proto__',
  'a b',
  'Alpha',
  'ek',
  'verein',
  'x1',
];
const WORDS = [
  'GmbH',
  'e.V.',
  'Alpha',
  'alpha',
  'A.l.p.h.a',
  'Beta Ges',
  'beta-ges',
  'Gamma',
  'Delta Co',
  'delta-co',
  'delta co',
  'Ünicode',
  'uenicode',
  'Stiftung',
  'Fantasia-Gesellschaft',
  'fantasia gesellschaft',
  '',
  ' ',
  '..',
  'X'.repeat(120),
  'ctl\u0001',
  'KG',
  'Eingetragener Verein',
  'n.e.V.',
  'Alpha-Co',
  'alpha co',
  'ALPHA CO',
];

describe('fuzz', () => {
  it('3000 random action sequences keep every spelling with exactly one form and the built-ins untouched', () => {
    const builtinTexts = legalFormTexts(emptyLegalFormBook());
    for (let seed = 1; seed <= 3000; seed++) {
      const r = rng(seed);
      const pick = <T>(l: readonly T[]): T => l[Math.floor(r() * l.length)]!;
      let book = emptyLegalFormBook();
      const steps = 1 + Math.floor(r() * 8);
      for (let s = 0; s < steps; s++) {
        const kind = Math.floor(r() * 5);
        const allKeys = [...KEYS, ...book.forms.map((f) => f.key)];
        let res: Result<{ book: LegalFormBook } | LegalFormBook>;
        if (kind === 0)
          res = addCustomForm(
            book,
            {
              key: pick(KEYS),
              label: pick(WORDS),
              checkType: pick(['A', 'B', 'C', 'Z'] as const) as 'A',
              registerLookup: r() < 0.5,
              aliases: [pick(WORDS), pick(WORDS)].slice(0, Math.floor(r() * 3)),
              reason: pick([REASON, 'x', '']),
            },
            TODAY,
          );
        else if (kind === 1) res = addAlias(book, pick(allKeys), pick(WORDS), TODAY, REASON);
        else if (kind === 2)
          res = changeCustomForm(
            book,
            pick(allKeys),
            {
              label: r() < 0.5 ? pick(WORDS) : undefined,
              checkType: r() < 0.5 ? pick(['A', 'B', 'C'] as const) : undefined,
              registerLookup: r() < 0.5 ? r() < 0.5 : undefined,
            },
            TODAY,
            REASON,
            [mandate({ legalForm: pick(allKeys) })],
          );
        else if (kind === 3)
          res = removeCustomForm(book, pick(allKeys), r() < 0.5 ? [] : [pick(allKeys)]);
        else
          res = resolveLegalFormQuestion(
            book,
            { text: pick(WORDS) },
            r() < 0.5
              ? { action: 'zuordnen', formKey: pick(allKeys) }
              : {
                  action: 'neu-anlegen',
                  form: {
                    key: pick(KEYS),
                    label: pick(WORDS),
                    checkType: 'C',
                    registerLookup: false,
                  },
                },
            TODAY,
            REASON,
          );
        if (res.ok) {
          const v = res.value;
          book = 'forms' in v ? v : v.book;
        }
        // invariants after EVERY action (also a refused one: the book must stay as it was)
        expect(book.forms.length).toBeLessThanOrEqual(MAX_CUSTOM_FORMS);
      }
      const forms = effectiveLegalForms(book);
      expect(forms.slice(0, LEGAL_FORMS.length)).toEqual(LEGAL_FORMS);
      const set = legalFormSet(book);
      const seenKeys = new Set<string>();
      for (const f of forms) {
        expect(seenKeys.has(f.key)).toBe(false);
        seenKeys.add(f.key);
      }
      const owners = new Map<string, string>();
      for (const [key, texts] of legalFormTexts(book)) {
        expect(seenKeys.has(key)).toBe(true);
        for (const t of texts) {
          expect(set.keyOf(t)).toBe(key); // exactly one form per spelling
          const n = t.normalize('NFC').toLowerCase().replace(/[\s.]/g, '');
          const prev = owners.get(n);
          expect(prev === undefined || prev === key).toBe(true);
          owners.set(n, key);
        }
      }
      for (const [key, texts] of builtinTexts)
        for (const t of texts) expect(set.keyOf(t)).toBe(key);
      const back = value(parseLegalFormBook(serializeLegalFormBook(book)));
      expect(back.rejected).toEqual([]);
      expect(back.book).toEqual(book);
    }
  }, 120_000);
});
