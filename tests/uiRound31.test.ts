// Round 31 (UI without a browser): view models of "Rechtsformen", "Offene Fälle" and "Prüfziele", controller flows end to end, page renders.
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import {
  MemoryStore,
  emptyAppState,
  loadState,
  ok as okR,
  type AppState,
  type DocumentStore,
  type MergeIssue,
  type Result,
} from '../src/logic/index.ts';
import { PageView } from '../src/ui/Pages.tsx';
import { ControllerContext } from '../src/ui/state/context.ts';
import { AppController, type StoreOpening } from '../src/ui/state/controller.ts';
import { FORMS_UI as F, ISSUES_UI as I, NAV_TEXTS, TARGETS_UI as T } from '../src/ui/texts.ts';
import { saveAction } from '../src/ui/viewmodel/clarifyFlow.ts';
import {
  affectedViews,
  formRows,
  questionViews,
  suggestFormKey,
} from '../src/ui/viewmodel/formsList.ts';
import { previewForm, saveForm } from '../src/ui/viewmodel/formsFlow.ts';
import {
  applyImport,
  previewMerge,
  runImport,
  importSnapshot,
} from '../src/ui/viewmodel/importFlow.ts';
import { saveDismiss } from '../src/ui/viewmodel/issueFlow.ts';
import { issueCounts, issueRows, queryIssues } from '../src/ui/viewmodel/issueList.ts';
import { ignoredReasons, queryTargets, targetView } from '../src/ui/viewmodel/targetList.ts';
import { pageCount, pageOf } from '../src/ui/viewmodel/clarifyList.ts';
import { holding, snapshotWith, stateWith, company, person, rel } from './clarifyHelpers.ts';
import { TODAY, value } from './storeHelpers.ts';
import { mandate } from './helpers.ts';

const R = 'Weil die Kanzlei das so einordnet';
const enc = (s: string) => new TextEncoder().encode(s);
const MANDATES = (...rows: string[]) =>
  ['Mandantennummer;Name;Rechtsform;Status;Mandatsende', ...rows].join('\n');
const PERSONS = (...rows: string[]) =>
  ['Mandantennummer;Rolle;Name;Vorname;Geburtsdatum', ...rows].join('\n');

const start = async (initial: AppState | null = null, store: DocumentStore = new MemoryStore()) => {
  const day = TODAY;
  const c = new AppController(
    (): Promise<Result<StoreOpening>> => Promise.resolve(okR({ store, swept: 0 })),
    () => day,
  );
  await c.start();
  if (initial) value(await c.commit(initial));
  return { c, store, state: () => c.getSnapshot().state! };
};

const runOf = (state: AppState, mandates: string, persons: string | null) => {
  const r = runImport(
    {
      mandates: enc(mandates),
      persons: persons === null ? null : enc(persons),
      encoding: 'utf-8',
      separator: 'auto',
    },
    state,
  );
  if (!r.ok) throw new Error(JSON.stringify(r.error));
  return r.value;
};

const importInto = async (
  t: Awaited<ReturnType<typeof start>>,
  mandates: string,
  persons: string | null,
  scope: 'nur-aktive' | 'vollstaendig' = 'nur-aktive',
) => {
  const run = runOf(t.state(), mandates, persons);
  const merge = previewMerge(t.state(), run.result, scope);
  return applyImport(t.c, merge, 'uebernehmen', value(importSnapshot(run, TODAY)));
};

const FANTASIA = {
  key: 'fantasia-gesellschaft',
  label: 'Fantasia-Gesellschaft',
  checkType: 'C' as const,
  registerLookup: false,
};

describe('view model: legal forms', () => {
  it('lists built-in forms first, then own ones, with counts, spellings, proposal and removability', () => {
    const s0: AppState = {
      ...emptyAppState(TODAY),
      mandates: [
        mandate({ id: '1' }),
        mandate({ id: '2', legalForm: 'gmbh' }),
        mandate({ id: '3', legalForm: 'ek' }),
      ],
    };
    const rows = formRows(s0);
    expect(rows).toHaveLength(18);
    expect(rows.find((r) => r.key === 'gmbh')).toMatchObject({
      builtin: true,
      mandateCount: 2,
      checkType: 'C',
      registerLookup: true,
      removable: false,
    });
    expect(rows.find((r) => r.key === 'ek')?.mandateCount).toBe(1);
    // round 36: 'Stille Gesellschaft' is confirmed (Tobias 2026-12-01): no row carries a proposal marker any more
    expect(rows.some((r) => 'proposal' in r)).toBe(false);
    expect(rows.find((r) => r.key === 'gmbh')!.spellings).toContain(
      'Gesellschaft mit beschränkter Haftung',
    );
  });

  it('own forms: removable only when unused; spellings include the added ones', async () => {
    const t = await start(emptyAppState(TODAY));
    value(
      await saveForm(t.c, { kind: 'create', form: { ...FANTASIA, aliases: ['Fantasia Ges'] } }, R),
    );
    value(await saveForm(t.c, { kind: 'alias', formKey: FANTASIA.key, alias: 'Fantasia GmbH' }, R));
    const own = formRows(t.state()).find((r) => r.key === FANTASIA.key)!;
    expect(own).toMatchObject({
      builtin: false,
      mandateCount: 0,
      removable: true,
      createdOn: TODAY,
      reason: R,
    });
    expect(own.spellings).toEqual(
      expect.arrayContaining(['fantasia-gesellschaft', 'Fantasia Ges', 'Fantasia GmbH']),
    );
    expect(formRows(t.state()).at(-1)!.key).toBe(FANTASIA.key);
  });

  it('suggestFormKey: umlauts, symbols, length, taken keys', () => {
    const none = new Set<string>();
    expect(suggestFormKey('Fantasia-Gesellschaft', none)).toBe('fantasia-gesellschaft');
    expect(suggestFormKey('Müller & Söhne (KG)', none)).toBe('mueller-soehne-kg');
    expect(suggestFormKey('!!!', none)).toBe('form');
    expect(suggestFormKey('x'.repeat(80), none).length).toBeLessThanOrEqual(36);
    expect(suggestFormKey('GmbH', new Set(['gmbh', 'gmbh-2']))).toBe('gmbh-3');
  });

  it('questions: stored with the relations, answered ones carry the form that answers them', async () => {
    const t = await start(emptyAppState(TODAY));
    expect(questionViews(t.state())).toEqual([]);
    value(
      await importInto(
        t,
        MANDATES(
          '10001;Muster Fantasia;Fantasia-Gesellschaft;aktiv;',
          '10002;Zwei GmbH;GmbH;aktiv;',
        ),
        PERSONS('10002;Gesellschafter;Beispiel;Max;1970-03-04'),
      ),
    );
    const q = questionViews(t.state());
    expect(q).toEqual([
      {
        text: 'fantasia gesellschaft',
        count: 1,
        examples: ['10001'],
        answerable: true,
        answeredAs: null,
      },
    ]);
    value(
      await saveForm(
        t.c,
        { kind: 'question-new', text: 'fantasia gesellschaft', form: FANTASIA },
        R,
      ),
    );
    expect(questionViews(t.state())[0]!.answeredAs).toEqual({
      key: FANTASIA.key,
      label: FANTASIA.label,
    });
  });
});

describe('controller flow: answer a question, import again, change, remove', () => {
  it('Fantasia end to end: rejected row -> question -> new form -> new import takes the mandate', async () => {
    const t = await start(emptyAppState(TODAY));
    const M = MANDATES(
      '10001;Muster Fantasia;Fantasia-Gesellschaft;aktiv;',
      '10002;Zwei GmbH;GmbH;aktiv;',
    );
    const P = PERSONS('10002;Gesellschafter;Beispiel;Max;1970-03-04');
    value(await importInto(t, M, P));
    expect(t.state().mandates.map((m) => m.id)).toEqual(['10002']);
    // preview first: nothing changes, the effect is known
    const act = { kind: 'question-new', text: 'fantasia gesellschaft', form: FANTASIA } as const;
    const pv = previewForm(t.state(), act, TODAY);
    expect(pv.ok).toBe(true);
    expect(t.state().legalFormBook.forms).toHaveLength(0);
    value(await saveForm(t.c, act, R));
    expect(t.state().legalFormBook.forms.map((f) => f.key)).toEqual([FANTASIA.key]);
    expect(t.state().logs.at(-1)!.kind).toBe('form-question');
    // new import: the mandate is accepted now (the old rejected row is taken over)
    value(await importInto(t, M, P));
    expect(
      t
        .state()
        .mandates.map((m) => [m.id, m.legalForm])
        .sort(),
    ).toEqual([
      ['10001', FANTASIA.key],
      ['10002', 'gmbh'],
    ]);
    expect(questionViews(t.state())).toEqual([]);
    // reload keeps the book and the mandate
    const loaded = value(await loadState(t.store))!.state;
    expect(loaded.legalFormBook.forms).toHaveLength(1);
    expect(loaded.mandates).toHaveLength(2);
  });

  it('change shows the affected mandates BEFORE saving; removal is refused while used, allowed after', async () => {
    const t = await start(emptyAppState(TODAY));
    value(await saveForm(t.c, { kind: 'create', form: FANTASIA }, R));
    value(
      await importInto(
        t,
        MANDATES(
          '10001;Eins;Fantasia-Gesellschaft;aktiv;',
          '10002;Zwei;Fantasia-Gesellschaft;aktiv;',
          '10003;Drei;GmbH;aktiv;',
        ),
        null,
      ),
    );
    const change = {
      kind: 'change',
      key: FANTASIA.key,
      patch: { checkType: 'B', registerLookup: true },
    } as const;
    const pv = previewForm(t.state(), change, TODAY);
    if (!pv.ok) throw new Error(pv.reason);
    expect(pv.outcome.affectedMandates).toEqual(['10001', '10002']);
    expect(affectedViews(t.state(), pv.outcome.affectedMandates).map((a) => a.name)).toEqual([
      'Eins',
      'Zwei',
    ]);
    expect(t.state().legalFormBook.forms[0]!.checkType).toBe('C'); // not saved by the preview
    const saved = value(await saveForm(t.c, change, R));
    expect(saved.outcome.affectedMandates).toEqual(['10001', '10002']);
    expect(t.state().legalFormBook.forms[0]).toMatchObject({
      checkType: 'B',
      registerLookup: true,
    });
    expect(t.state().logs.at(-1)!.kind).toBe('form-change');
    // removal refused: the stored mandates use it
    expect(await saveForm(t.c, { kind: 'remove', key: FANTASIA.key }, R)).toEqual({
      ok: false,
      reason: 'form-in-use',
    });
    expect(formRows(t.state()).find((r) => r.key === FANTASIA.key)!.removable).toBe(false);
    // a second form nobody uses can go
    value(
      await saveForm(
        t.c,
        { kind: 'create', form: { ...FANTASIA, key: 'ungenutzt', label: 'Ungenutzte Form' } },
        R,
      ),
    );
    expect(formRows(t.state()).find((r) => r.key === 'ungenutzt')!.removable).toBe(true);
    value(await saveForm(t.c, { kind: 'remove', key: 'ungenutzt' }, R));
    expect(t.state().legalFormBook.forms.map((f) => f.key)).toEqual([FANTASIA.key]);
    expect(t.state().logs.at(-1)!.kind).toBe('form-removed');
  });

  it('a refused action saves nothing and does not switch to the stale screen', async () => {
    const t = await start(emptyAppState(TODAY));
    const g = t.state().generation;
    expect(
      await saveForm(t.c, { kind: 'create', form: { ...FANTASIA, label: 'GmbH' } }, R),
    ).toEqual({ ok: false, reason: 'alias-collision' });
    expect(await saveForm(t.c, { kind: 'create', form: FANTASIA }, 'ab')).toEqual({
      ok: false,
      reason: 'bad-edit-reason',
    });
    expect(t.c.getSnapshot().phase).not.toBe('stale');
    expect(t.state().generation).toBe(g);
  });
});

describe('view model and flow: open issues', () => {
  const issues: MergeIssue[] = [
    {
      id: '2',
      kind: 'doppelt',
      since: '2026-11-20',
      lastSeen: '2026-11-25',
      text: 'Nummer doppelt',
    },
    { id: '1', kind: 'verschwunden', since: '2026-11-10', lastSeen: '2026-11-10', text: 'weg' },
    {
      id: '9',
      kind: 'verschwunden',
      since: '2026-11-10',
      lastSeen: '2026-11-12',
      text: 'auch weg',
    },
  ];
  const state: AppState = {
    ...emptyAppState(TODAY),
    mandates: [mandate({ id: '1', name: 'Alt GmbH' })],
    issues,
  };

  it('rows are sorted oldest first with name and age; counts, filter and search', () => {
    const rows = issueRows(state, TODAY);
    expect(rows.map((r) => [r.id, r.kind])).toEqual([
      ['1', 'verschwunden'],
      ['9', 'verschwunden'],
      ['2', 'doppelt'],
    ]);
    expect(rows[0]).toMatchObject({ mandateName: 'Alt GmbH', ageDays: 19 });
    expect(rows[1]!.mandateName).toBeNull();
    expect(issueCounts(rows)).toEqual({
      ungueltig: 0,
      verschwunden: 2,
      doppelt: 1,
      'nicht-gelesen': 0,
    });
    expect(queryIssues(rows, { kind: 'doppelt', search: '' })).toHaveLength(1);
    expect(queryIssues(rows, { kind: 'alle', search: 'alt gmbh' }).map((r) => r.id)).toEqual(['1']);
    expect(queryIssues(rows, { kind: 'alle', search: 'zzz' })).toEqual([]);
  });

  it('paging and 50 000 issues', () => {
    const many = Array.from({ length: 50_000 }, (_, i) => ({
      id: String(i),
      kind: 'verschwunden' as const,
      since: '2026-11-01',
      lastSeen: '2026-11-01',
      text: 'x',
    }));
    const t0 = Date.now();
    const rows = issueRows({ ...emptyAppState(TODAY), issues: many }, TODAY);
    expect(rows).toHaveLength(50_000);
    expect(pageCount(rows.length)).toBe(2500);
    expect(pageOf(rows, 2499)).toHaveLength(20);
    expect(queryIssues(rows, { kind: 'alle', search: '49999' })).toHaveLength(1);
    expect(Date.now() - t0).toBeLessThan(3000);
  });

  it('dismiss through the controller: gone, logged, reload keeps it, a second try says bad-id', async () => {
    const t = await start(state);
    value(await saveDismiss(t.c, '1', 'verschwunden', R));
    expect(t.state().issues.map((i) => i.id)).toEqual(['2', '9']);
    expect(t.state().logs.map((l) => l.kind)).toEqual(['issue-dismissed']);
    expect(value(await loadState(t.store))!.state.issues).toHaveLength(2);
    expect(await saveDismiss(t.c, '1', 'verschwunden', R)).toEqual({ ok: false, reason: 'bad-id' });
    expect(await saveDismiss(t.c, '2', 'doppelt', '')).toEqual({
      ok: false,
      reason: 'bad-edit-reason',
    });
  });
});

describe('view model: screening targets', () => {
  it('counts and lists of the holding example; rule hides Erika; search; reasons of the ignored', async () => {
    const h = holding();
    const t = await start(stateWith(h.snapshot));
    let v = targetView(t.state())!;
    expect(v.counts).toEqual({ bestaetigt: 2, vorlaeufig: 3, 'nicht-geprueft': 0, ignoriert: 0 });
    value(await saveAction(t.c, { kind: 'rule', text: 'Ehemann', confirmed: false }, R));
    v = targetView(t.state())!;
    expect(v.counts).toEqual({ bestaetigt: 2, vorlaeufig: 2, 'nicht-geprueft': 0, ignoriert: 1 });
    expect(v.lists.ignoriert.map((r) => r.name)).toEqual(['Erika Beispiel']);
    expect(queryTargets(v, 'vorlaeufig', 'hans').map((r) => r.name)).toEqual(['Hans Muster']);
    expect(queryTargets(v, 'bestaetigt', '1970').map((r) => r.name)).toEqual(['Max Beispiel']);
    const why = ignoredReasons(t.state(), v, v.lists.ignoriert[0]!.party!);
    expect(why).toEqual([
      { by: 'regel', kind: 'Ehemann', decidedOn: null, reason: null, other: 'Max Beispiel' },
    ]);
    // a decision shows its day and reason
    value(
      await saveAction(
        t.c,
        { kind: 'nicht-relevant', relation: h.relations[2]!, confirmed: false },
        R,
      ),
    );
    v = targetView(t.state())!;
    const paul = v.lists.ignoriert.find((r) => r.name === 'Paul Beispiel')!;
    expect(ignoredReasons(t.state(), v, paul.party!)).toEqual([
      { by: 'entscheidung', kind: 'Sohn', decidedOn: TODAY, reason: R, other: 'Max Beispiel' },
    ]);
    // remove the rule -> Erika is screened again and the list is empty of her
    value(await saveAction(t.c, { kind: 'remove-rule', text: 'Ehemann' }, R));
    v = targetView(t.state())!;
    expect(v.lists.ignoriert.map((r) => r.name)).toEqual(['Paul Beispiel']);
    expect(v.counts.vorlaeufig).toBe(2);
  });

  it('rejected rows and parties without identity are listed as not screened', () => {
    const h = holding();
    const s = stateWith({
      ...h.snapshot,
      relations: [...h.snapshot.relations, rel('name:fehlt||', h.max, 'Freund')],
      unscreened: [
        {
          source: 'mandates',
          line: 4,
          reason: 'bad-role',
          identity: { surname: 'Fremd', firstname: 'Anna', birth: null },
        },
      ],
    });
    const v = targetView(s)!;
    expect(v.counts['nicht-geprueft']).toBe(2);
    const rows = v.lists['nicht-geprueft'];
    expect(rows.map((r) => r.reasons[0]).sort()).toEqual(['keine-identitaet', 'zeile-abgelehnt']);
    expect(rows.find((r) => r.row)?.row).toEqual({
      source: 'mandates',
      line: 4,
      reason: 'bad-role',
    });
  });

  it('no stored relations: null', () => {
    expect(targetView(emptyAppState(TODAY))).toBeNull();
  });

  it('50 000 targets: counts, search and paging stay fast', () => {
    const parties = Array.from({ length: 50_000 }, (_, i) =>
      person(`Name${i}`, 'Test', '1980-01-01'),
    );
    const m = company('Gross GmbH');
    const s = stateWith(
      snapshotWith(
        [m, ...parties],
        parties.map((p) => rel(p, m, 'Gesellschafter')),
        {
          mandateParties: { '1': m.key },
        },
      ),
    );
    const t0 = Date.now();
    const v = targetView(s)!;
    expect(v.counts.bestaetigt).toBe(50_001);
    expect(queryTargets(v, 'bestaetigt', 'name49999')).toHaveLength(1);
    const p = pageOf(v.lists.bestaetigt, 1234);
    expect(p).toHaveLength(20);
    expect(v.origin(p[0]!.party!).mandateCount).toBe(1);
    expect(Date.now() - t0).toBeLessThan(15_000);
  });
});

describe('pages render (server render of the first state)', () => {
  const render = async (page: string, state: AppState | null) => {
    const c = new AppController(
      () => Promise.resolve(okR({ store: new MemoryStore(), swept: 0 })),
      () => TODAY,
    );
    await c.start();
    if (state) await c.commit(state);
    return renderToString(
      createElement(ControllerContext.Provider, { value: c }, createElement(PageView, { page })),
    )
      .replace(/<!-- -->/g, '')
      .replace(/&amp;/g, '&')
      .replace(/&quot;/g, '"')
      .replace(/&#x27;/g, "'");
  };

  it('Rechtsformen: title, responsibility, counts, no proposal marker, no placeholder', async () => {
    const out = await render('rechtsformen', emptyAppState(TODAY));
    expect(out).toContain(F.title);
    expect(out).toContain(F.responsibility);
    expect(out).not.toContain('Bestätigung durch die Kanzlei offen');
    expect(out).toContain(F.questionsNone);
    expect(out).toContain(F.mandates(0));
    expect(out).not.toContain('Noch nicht gebaut');
    const withQ = await render(
      'rechtsformen',
      stateWith({
        ...holding().snapshot,
        legalFormQuestions: [{ text: 'fantasia gesellschaft', count: 2, mandateIds: ['1', '2'] }],
      }),
    );
    expect(withQ).toContain(F.questionLine('fantasia gesellschaft', 2));
    expect(withQ).toContain(F.questionAssign);
    expect(withQ).toContain(F.questionNew);
  });

  it('Offene Fälle: empty text and an issue with explanation and advice', async () => {
    expect(await render('offene', emptyAppState(TODAY))).toContain(I.empty);
    const out = await render('offene', {
      ...emptyAppState(TODAY),
      issues: [{ id: '7', kind: 'verschwunden', since: TODAY, lastSeen: TODAY, text: 'weg' }],
    });
    expect(out).toContain(I.explain.verschwunden);
    expect(out).toContain(I.advice.verschwunden);
    expect(out).toContain(I.dismiss);
    expect(out).toContain(I.notStored);
  });

  it('Prüfziele: without relations a hint; with relations counts, export warning and rows', async () => {
    expect(await render('pruefziele', emptyAppState(TODAY))).toContain(T.noSnapshotTitle);
    const out = await render('pruefziele', stateWith(holding().snapshot));
    expect(out).toContain(T.exportWarn);
    expect(out).toContain(`${T.lists.bestaetigt}: 2`);
    expect(out).toContain('Max Beispiel');
  });

  it('the page names exist and every new text is German-looking and non-empty', () => {
    expect(NAV_TEXTS.pages.pruefziele).toBe('Prüfziele');
    for (const o of [F.panelText, F.panelTitle, I.explain, I.advice, T.listHelp, T.notScreenedWhy])
      for (const [k, v] of Object.entries(o)) expect(v.length, k).toBeGreaterThan(8);
    for (const k of ['question-assign', 'question-new', 'alias', 'change', 'remove', 'create'])
      expect(F.savedKinds[k], k).toBeTruthy();
  });
});
