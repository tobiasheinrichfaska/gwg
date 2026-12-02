// Round 31 (logic): removeRule, dismissIssue, the legal-form actions on the state, the screening targets file.
import {
  MAX_AUDIT_LOG,
  PREVIEW_REASON,
  applyClarifyAction,
  applyFormAction,
  applyMerge,
  auditRecordOf,
  clarifyState,
  dismissIssue,
  effectiveLegalForms,
  emptyAppState,
  importMandates,
  legalFormSet,
  mergeImport,
  previewClarifyAction,
  previewFormAction,
  removeRule,
  screeningFileName,
  screeningTargetsReport,
  usedFormKeys,
  DEFAULT_RISK_GROUPS,
  FORM_ENTRY_KINDS,
  MERGE_ISSUE_KINDS,
  type AppState,
  type FormAction,
  type MergeIssue,
  type MergeIssueKind,
} from '../src/logic/index.ts';
import { holding, stateWith } from './clarifyHelpers.ts';
import { mandate } from './helpers.ts';
import { TODAY, rng, value } from './storeHelpers.ts';

const R = 'Weil kein Bezug zur Mandantschaft besteht';
const LATER = '2026-12-05';
const fullLog = (n = MAX_AUDIT_LOG) =>
  Array.from({ length: n }, () => ({ at: TODAY, kind: 'import', text: 'x' }));

/** The holding state with a rule on "Ehemann" (and its first-run acknowledgement). */
function withRule(): AppState {
  const h = holding();
  const s = stateWith(h.snapshot);
  return value(applyClarifyAction(s, { kind: 'rule', text: 'Ehemann', confirmed: false }, TODAY, R))
    .state;
}

describe('removeRule', () => {
  it('removes the rule and its acknowledgements, the hit is open again, one log entry', () => {
    const s = withRule();
    expect(s.decisions.rules).toHaveLength(1);
    expect(s.decisions.acknowledged).toHaveLength(1);
    const before = clarifyState(s)!;
    expect(before.resolved.ignored.map((i) => i.by)).toEqual(['regel']);
    const r = value(removeRule(s, 'Ehemann', LATER, 'Regel war zu breit'));
    expect(r.state.decisions.rules).toHaveLength(0);
    expect(r.state.decisions.acknowledged).toHaveLength(0);
    expect(r.state.decisions.acknowledgeLogs).toEqual(s.decisions.acknowledgeLogs); // history stays
    expect(r.acknowledgementsRemoved).toBe(1);
    expect(r.reopened).toBe(1);
    expect(r.examples.map((x) => x.kind)).toEqual(['Ehemann']);
    const after = clarifyState(r.state)!;
    expect(after.resolved.open.filter((o) => o.reason === 'unbekannte-rolle')).toHaveLength(3);
    expect(after.resolved.ignored).toHaveLength(0);
    expect(r.state.logs).toHaveLength(s.logs.length + 1);
    expect(r.entry.kind).toBe('rule-removed');
    expect(r.entry.at).toBe(LATER);
    const rec = value(auditRecordOf(r.entry)) as Record<string, unknown>;
    expect(rec.reason).toBe('Regel war zu breit');
    expect(rec.acknowledgementsRemoved).toBe(1);
    expect((rec.rule as { kind: string }).kind).toBe('ehemann');
  });

  it('the raw text is normalized; other rules, decisions and core roles stay', () => {
    let s = withRule();
    s = value(
      applyClarifyAction(s, { kind: 'rule', text: 'Sohn', confirmed: false }, TODAY, R),
    ).state;
    const r = value(removeRule(s, '  EHEMANN ', TODAY, R));
    expect(r.state.decisions.rules.map((x) => x.kind)).toEqual(['sohn']);
    expect(r.state.decisions.acknowledged.every((a) => a.kind === 'sohn')).toBe(true);
    expect(clarifyState(r.state)!.resolved.accepted).toHaveLength(1); // the Gesellschafter
  });

  it('a decision of a single relation wins and is not "reopened"', () => {
    const h = holding();
    let s = stateWith(h.snapshot);
    s = value(
      applyClarifyAction(
        s,
        {
          kind: 'nicht-relevant',
          relation: h.relations[1]!,
          confirmed: false,
        },
        TODAY,
        R,
      ),
    ).state;
    s = value(
      applyClarifyAction(s, { kind: 'rule', text: 'Sohn', confirmed: false }, TODAY, R),
    ).state;
    const r = value(removeRule(s, 'Sohn', TODAY, R));
    expect(r.reopened).toBe(1);
    expect(clarifyState(r.state)!.resolved.ignored.map((i) => i.by)).toEqual(['entscheidung']);
  });

  it('every refusal changes nothing', () => {
    const s = withRule();
    const code = (r: { ok: boolean; reason?: string }) => (r.ok ? 'ok' : r.reason);
    expect(code(removeRule(s, 'Ehemann', 'nope', R))).toBe('bad-date');
    expect(code(removeRule(s, 'Ehemann', TODAY, ''))).toBe('bad-edit-reason');
    expect(code(removeRule(s, 'Ehemann', TODAY, 'ab'))).toBe('bad-edit-reason');
    expect(code(removeRule(s, 'Ehemann', TODAY, '‮abc def'))).toBe('bad-edit-reason');
    expect(code(removeRule(s, 'Unbekannt', TODAY, R))).toBe('bad-decision');
    expect(code(removeRule(s, 7 as unknown as string, TODAY, R))).toBe('bad-decision');
    expect(code(removeRule(null as unknown as AppState, 'x', TODAY, R))).toBe('bad-response');
    expect(code(removeRule({ ...s, logs: undefined } as unknown as AppState, 'x', TODAY, R))).toBe(
      'bad-response',
    );
    expect(
      code(removeRule({ ...s, logs: fullLog() } as unknown as AppState, 'Ehemann', TODAY, R)),
    ).toBe('too-large');
    expect(s.decisions.rules).toHaveLength(1);
  });

  it('works without stored relations (reopened 0)', () => {
    const s = emptyAppState(TODAY);
    const withRules: AppState = {
      ...s,
      decisions: {
        ...s.decisions,
        rules: [{ kind: 'x', relevance: 'nicht-relevant', decidedOn: TODAY, confirmed: false }],
      },
    };
    const r = value(removeRule(withRules, 'x', TODAY, R));
    expect(r.reopened).toBe(0);
    expect(r.state.decisions.rules).toHaveLength(0);
  });

  it('is available as an action with a preview of the effect', () => {
    const s = withRule();
    const p = value(previewClarifyAction(s, { kind: 'remove-rule', text: 'Ehemann' }, TODAY));
    expect(p.outcome.removal?.reopened).toBe(1);
    expect(p.effect.open.after).toBe(p.effect.open.before + 1);
    // Erika is a party of the other relations too: still screened, nothing to announce wrongly
    expect(p.effect.changedRelations).toBe(1);
    const a = value(applyClarifyAction(s, { kind: 'remove-rule', text: 'Ehemann' }, TODAY, R));
    expect(a.entry.kind).toBe('rule-removed');
  });

  it('a party that was only ignored by the rule is screened again (preview)', () => {
    const h = holding();
    // only Erika's relation exists for her; the rule hides it, she leaves the screening
    let s = stateWith(h.snapshot);
    s = value(
      applyClarifyAction(s, { kind: 'rule', text: 'Ehemann', confirmed: false }, TODAY, R),
    ).state;
    expect(clarifyState(s)!.onlyIgnored.length).toBe(1);
    const p = value(previewClarifyAction(s, { kind: 'remove-rule', text: 'Ehemann' }, TODAY));
    expect(p.effect.screenedAgain.map((t) => t.name)).toEqual(['Erika Beispiel']);
  });

  it('round trip: rule, remove, rule again works and is idempotent in numbers', () => {
    let s = withRule();
    for (let i = 0; i < 3; i++) {
      s = value(removeRule(s, 'Ehemann', TODAY, R)).state;
      s = value(
        applyClarifyAction(s, { kind: 'rule', text: 'Ehemann', confirmed: false }, TODAY, R),
      ).state;
      expect(s.decisions.rules).toHaveLength(1);
      expect(s.decisions.acknowledged).toHaveLength(1);
    }
    expect(s.logs.filter((l) => l.kind === 'rule-removed')).toHaveLength(3);
  });

  it('fuzz 3000: removing any rule leaves no trace of its text and never touches the rest', () => {
    const rnd = rng(31);
    const kinds = ['ehemann', 'sohn', 'prokurist'];
    const texts = ['Ehemann', 'Sohn', 'Prokurist'];
    for (let n = 0; n < 3000; n++) {
      const h = holding();
      let s = stateWith(h.snapshot);
      const chosen = texts.filter(() => rnd() < 0.6);
      for (const t of chosen)
        s = value(
          applyClarifyAction(s, { kind: 'rule', text: t, confirmed: true }, TODAY, R),
        ).state;
      const target = texts[Math.floor(rnd() * 3)]!;
      const res = removeRule(s, target, LATER, R);
      const has = chosen.includes(target);
      expect(res.ok).toBe(has);
      if (!res.ok) {
        expect(res.reason).toBe('bad-decision');
        continue;
      }
      const nk = kinds[texts.indexOf(target)]!;
      expect(res.value.state.decisions.rules.some((x) => x.kind === nk)).toBe(false);
      expect(res.value.state.decisions.acknowledged.some((x) => x.kind === nk)).toBe(false);
      expect(res.value.state.decisions.rules).toHaveLength(chosen.length - 1);
      expect(res.value.state.logs).toHaveLength(s.logs.length + 1);
      expect(res.value.state.mandates).toBe(s.mandates);
      expect(res.value.state.clarification).toBe(s.clarification);
      expect(res.value.reopened).toBe(1);
    }
  });
});

/* ------------------------------------------------------------------ dismissIssue */

const issue = (id: string, kind: MergeIssueKind, since = '2026-11-01'): MergeIssue => ({
  id,
  kind,
  since,
  lastSeen: since,
  text: 'Text zum Fall',
});
const withIssues = (...is: MergeIssue[]): AppState => ({ ...emptyAppState(TODAY), issues: is });

describe('dismissIssue', () => {
  it('removes exactly one issue with a mandatory reason and writes one entry', () => {
    const s = withIssues(
      issue('1', 'verschwunden'),
      issue('1', 'ungueltig'),
      issue('2', 'doppelt'),
    );
    const r = value(
      dismissIssue(s, '1', 'verschwunden', LATER, 'Mandat wurde beendet, Quelle ist alt'),
    );
    expect(r.state.issues.map((i) => [i.id, i.kind])).toEqual([
      ['1', 'ungueltig'],
      ['2', 'doppelt'],
    ]);
    expect(r.state.logs).toHaveLength(1);
    expect(r.entry.kind).toBe('issue-dismissed');
    const rec = value(auditRecordOf(r.entry)) as {
      issue: MergeIssue;
      reason: string;
      dismissedOn: string;
    };
    expect(rec.issue).toEqual(issue('1', 'verschwunden'));
    expect(rec.reason).toBe('Mandat wurde beendet, Quelle ist alt');
    expect(rec.dismissedOn).toBe(LATER);
    expect(r.state.mandates).toBe(s.mandates);
  });

  it('every refusal changes nothing', () => {
    const s = withIssues(issue('1', 'verschwunden'));
    const code = (r: { ok: boolean; reason?: string }) => (r.ok ? 'ok' : r.reason);
    expect(code(dismissIssue(s, '1', 'verschwunden', 'x', R))).toBe('bad-date');
    expect(code(dismissIssue(s, '1', 'verschwunden', TODAY, ''))).toBe('bad-edit-reason');
    expect(code(dismissIssue(s, '1', 'verschwunden', TODAY, 'a b'))).toBe('bad-edit-reason');
    expect(code(dismissIssue(s, '2', 'verschwunden', TODAY, R))).toBe('bad-id');
    expect(code(dismissIssue(s, '1', 'doppelt', TODAY, R))).toBe('bad-id');
    expect(code(dismissIssue(s, '1', 'unsinn' as MergeIssueKind, TODAY, R))).toBe('bad-response');
    expect(code(dismissIssue(s, 1 as unknown as string, 'doppelt', TODAY, R))).toBe('bad-response');
    expect(code(dismissIssue(null as unknown as AppState, '1', 'doppelt', TODAY, R))).toBe(
      'bad-response',
    );
    expect(
      code(dismissIssue({ ...s, issues: null } as unknown as AppState, '1', 'doppelt', TODAY, R)),
    ).toBe('bad-response');
    expect(s.issues).toHaveLength(1);
  });

  it('a full log refuses too-large without partial application', () => {
    const s = { ...withIssues(issue('1', 'verschwunden')), logs: fullLog() };
    expect(dismissIssue(s, '1', 'verschwunden', TODAY, R)).toEqual({
      ok: false,
      reason: 'too-large',
    });
    expect(s.issues).toHaveLength(1);
    expect(s.logs).toHaveLength(MAX_AUDIT_LOG);
  });

  it('dismissing is no suppression: the next merge that still finds the fact opens it again', () => {
    const G = DEFAULT_RISK_GROUPS;
    const stored = [
      mandate({ id: '1', name: 'Alt GmbH' }),
      mandate({ id: '2', name: 'Bleibt GmbH' }),
    ];
    const csv = 'Mandantennummer;Name;Rechtsform;Status;Mandatsende\n2;Bleibt GmbH;GmbH;aktiv;';
    const run = () => value(importMandates(csv));
    let s: AppState = { ...emptyAppState(TODAY), mandates: stored };
    const m1 = mergeImport(s.mandates, run(), G, effectiveLegalForms(s.legalFormBook), {
      scope: 'vollstaendig',
    });
    s = value(applyMerge(s, m1, TODAY));
    expect(s.issues.map((i) => [i.id, i.kind])).toEqual([['1', 'verschwunden']]);
    const d = value(dismissIssue(s, '1', 'verschwunden', '2026-12-01', R));
    s = d.state;
    expect(s.issues).toHaveLength(0);
    // the same merge again: it is still true, so the issue comes back (new, since = that day)
    const m2 = mergeImport(s.mandates, run(), G, effectiveLegalForms(s.legalFormBook), {
      scope: 'vollstaendig',
    });
    s = value(applyMerge(s, m2, '2026-12-10'));
    expect(s.issues).toEqual([
      {
        id: '1',
        kind: 'verschwunden',
        since: '2026-12-10',
        lastSeen: '2026-12-10',
        text: expect.any(String),
      },
    ]);
    // and a merge that sees the mandate again keeps it away for good
    const csv2 = `${csv}\n1;Alt GmbH;GmbH;aktiv;`;
    const m3 = mergeImport(s.mandates, value(importMandates(csv2)), G, undefined, {
      scope: 'vollstaendig',
    });
    s = value(applyMerge(s, m3, '2026-12-20'));
    expect(s.issues).toHaveLength(0);
  });

  it('fuzz 3000: only the chosen issue goes, order and the rest stay, one entry each', () => {
    const rnd = rng(77);
    for (let n = 0; n < 3000; n++) {
      const count = 1 + Math.floor(rnd() * 6);
      const is: MergeIssue[] = [];
      const seen = new Set<string>();
      for (let i = 0; i < count; i++) {
        const id = String(Math.floor(rnd() * 4));
        const kind = MERGE_ISSUE_KINDS[Math.floor(rnd() * 4)]!;
        if (seen.has(id + kind)) continue;
        seen.add(id + kind);
        is.push(issue(id, kind));
      }
      const s = withIssues(...is);
      const pick = is[Math.floor(rnd() * is.length)]!;
      const useKnown = rnd() < 0.8;
      const id = useKnown ? pick.id : '99';
      const r = dismissIssue(s, id, pick.kind, TODAY, R);
      expect(r.ok).toBe(useKnown);
      if (r.ok) {
        expect(r.value.state.issues).toEqual(is.filter((x) => x !== pick));
        expect(r.value.state.logs).toHaveLength(1);
        expect(r.value.issue).toBe(pick);
      } else expect(r.reason).toBe('bad-id');
      expect(s.issues).toEqual(is);
    }
  });
});

/* ------------------------------------------------------------------ legal form actions */

const FANTASIA = {
  key: 'fantasia-gesellschaft',
  label: 'Fantasia-Gesellschaft',
  checkType: 'C' as const,
  registerLookup: false,
};

describe('applyFormAction', () => {
  it('question-new: the form exists, the text is its spelling, the import then takes the row', () => {
    const csv =
      'Mandantennummer;Name;Rechtsform;Status;Mandatsende\n10001;Muster Fantasia;Fantasia-Gesellschaft;aktiv;';
    const s0 = emptyAppState(TODAY);
    const first = value(importMandates(csv, { forms: legalFormSet(s0.legalFormBook) }));
    expect(first.legalFormQuestions.map((q) => q.text)).toEqual(['fantasia gesellschaft']);
    expect(first.mandates).toHaveLength(0);
    const r = value(
      applyFormAction(
        s0,
        { kind: 'question-new', text: 'fantasia gesellschaft', form: FANTASIA },
        TODAY,
        R,
      ),
    );
    expect(r.entry.kind).toBe('form-question');
    expect(r.state.logs).toHaveLength(1);
    const second = value(importMandates(csv, { forms: legalFormSet(r.state.legalFormBook) }));
    expect(second.mandates.map((m) => [m.id, m.legalForm])).toEqual([
      ['10001', 'fantasia-gesellschaft'],
    ]);
    expect(second.legalFormQuestions).toHaveLength(0);
  });

  it('question-assign adds a spelling to an existing form, a repeat is a log entry without effect', () => {
    const s0 = emptyAppState(TODAY);
    const a: FormAction = { kind: 'question-assign', text: 'gesellschaft mbh', formKey: 'gmbh' };
    const r = value(applyFormAction(s0, a, TODAY, R));
    expect(r.state.legalFormBook.aliasAdditions.map((x) => x.alias)).toEqual(['gesellschaft mbh']);
    const again = value(applyFormAction(r.state, a, TODAY, R));
    expect(again.state.legalFormBook).toBe(r.state.legalFormBook);
    expect(again.state.logs).toHaveLength(2);
  });

  it('create and alias: one entry each with the record in data.json', () => {
    const s0 = emptyAppState(TODAY);
    const c = value(applyFormAction(s0, { kind: 'create', form: FANTASIA }, TODAY, R));
    expect(c.entry.kind).toBe('form-created');
    expect((value(auditRecordOf(c.entry)) as { form: { key: string } }).form.key).toBe(
      'fantasia-gesellschaft',
    );
    const a = value(
      applyFormAction(
        c.state,
        { kind: 'alias', formKey: 'fantasia-gesellschaft', alias: 'Fantasia Ges' },
        TODAY,
        R,
      ),
    );
    expect(a.entry.kind).toBe('form-alias');
    const rec = value(auditRecordOf(a.entry)) as {
      alias: { alias: string; formKey: string; reason: string };
    };
    expect(rec.alias).toMatchObject({
      alias: 'Fantasia Ges',
      formKey: 'fantasia-gesellschaft',
      reason: R,
    });
  });

  it('change lists ALL affected stored mandates with duties changed, none for a label-only change', () => {
    let s = value(
      applyFormAction(emptyAppState(TODAY), { kind: 'create', form: FANTASIA }, TODAY, R),
    ).state;
    s = {
      ...s,
      mandates: [
        mandate({ id: '1', legalForm: 'fantasia-gesellschaft' }),
        mandate({
          id: '2',
          legalForm: 'fantasia-gesellschaft',
          active: false,
          endedOn: '2025-01-01',
          idStatus: 'gekuendigt',
        }),
        mandate({ id: '3', legalForm: 'gmbh' }),
      ],
    };
    const label = value(
      applyFormAction(
        s,
        { kind: 'change', key: FANTASIA.key, patch: { label: 'Fantasia GmbH Neu' } },
        TODAY,
        R,
      ),
    );
    expect(label.affectedMandates).toEqual([]);
    expect(legalFormSet(label.state.legalFormBook).keyOf('Fantasia-Gesellschaft')).toBe(
      FANTASIA.key,
    ); // the old name still finds the form
    const duties = value(
      applyFormAction(
        s,
        { kind: 'change', key: FANTASIA.key, patch: { checkType: 'B', registerLookup: true } },
        TODAY,
        R,
      ),
    );
    expect(duties.affectedMandates).toEqual(['1', '2']);
    expect(duties.change?.before).toMatchObject({ checkType: 'C', registerLookup: false });
    expect(duties.change?.after).toMatchObject({ checkType: 'B', registerLookup: true });
    expect(duties.entry.kind).toBe('form-change');
    // the preview gives the same
    expect(
      value(
        previewFormAction(
          s,
          { kind: 'change', key: FANTASIA.key, patch: { checkType: 'A' } },
          TODAY,
        ),
      ).affectedMandates,
    ).toEqual(['1', '2']);
  });

  it('remove: refused while a mandate or a stored party uses the form, allowed when unused', () => {
    let s = value(
      applyFormAction(emptyAppState(TODAY), { kind: 'create', form: FANTASIA }, TODAY, R),
    ).state;
    expect(
      value(applyFormAction(s, { kind: 'remove', key: FANTASIA.key }, TODAY, R)).entry.kind,
    ).toBe('form-removed');
    const used = {
      ...s,
      mandates: [
        mandate({
          id: '1',
          legalForm: 'fantasia-gesellschaft',
          active: false,
          endedOn: '2020-01-01',
          idStatus: 'gekuendigt',
        }),
      ],
    };
    expect(applyFormAction(used, { kind: 'remove', key: FANTASIA.key }, TODAY, R)).toEqual({
      ok: false,
      reason: 'form-in-use',
    });
    // a party of the stored relations with that form (no mandate)
    const h = holding();
    const snap = {
      ...h.snapshot,
      parties: {
        ...h.snapshot.parties,
        'g:x': {
          kind: 'gesellschaft' as const,
          name: 'X',
          legalForm: 'fantasia-gesellschaft',
          registerNumber: null,
        },
      },
    };
    s = { ...s, clarification: snap };
    expect(usedFormKeys(s).has('fantasia-gesellschaft')).toBe(true);
    expect(applyFormAction(s, { kind: 'remove', key: FANTASIA.key }, TODAY, R)).toEqual({
      ok: false,
      reason: 'form-in-use',
    });
    // a party of a rejected row too
    const u = {
      ...s,
      clarification: {
        ...h.snapshot,
        unscreened: [
          {
            source: 'mandates' as const,
            line: 2,
            reason: 'bad-role' as const,
            identity: {
              kind: 'gesellschaft' as const,
              name: 'Y',
              legalForm: 'fantasia-gesellschaft',
              registerNumber: null,
            },
          },
        ],
      },
    };
    expect(usedFormKeys(u).has('fantasia-gesellschaft')).toBe(true);
    expect(
      applyFormAction(emptyAppState(TODAY), { kind: 'remove', key: 'gmbh' }, TODAY, R),
    ).toEqual({ ok: false, reason: 'builtin-form' });
  });

  it('every refusal changes nothing; a full log is too-large', () => {
    const s0 = emptyAppState(TODAY);
    const code = (r: { ok: boolean; reason?: string }) => (r.ok ? 'ok' : r.reason);
    const create: FormAction = { kind: 'create', form: FANTASIA };
    expect(code(applyFormAction(s0, create, 'x', R))).toBe('bad-date');
    expect(code(applyFormAction(s0, create, TODAY, ''))).toBe('bad-edit-reason');
    expect(
      code(
        applyFormAction(s0, { kind: 'create', form: { ...FANTASIA, key: 'Bad Key' } }, TODAY, R),
      ),
    ).toBe('bad-form');
    expect(
      code(applyFormAction(s0, { kind: 'create', form: { ...FANTASIA, key: 'gmbh' } }, TODAY, R)),
    ).toBe('builtin-form');
    expect(
      code(applyFormAction(s0, { kind: 'create', form: { ...FANTASIA, label: 'GmbH' } }, TODAY, R)),
    ).toBe('alias-collision');
    expect(
      code(applyFormAction(s0, { kind: 'alias', formKey: 'nix', alias: 'abc' }, TODAY, R)),
    ).toBe('unknown-legal-form');
    expect(
      code(applyFormAction(s0, { kind: 'change', key: 'gmbh', patch: { label: 'X' } }, TODAY, R)),
    ).toBe('builtin-form');
    expect(
      code(applyFormAction(s0, { kind: 'question-assign', text: '', formKey: 'gmbh' }, TODAY, R)),
    ).toBe('bad-form');
    expect(
      code(
        applyFormAction(
          s0,
          { kind: 'question-assign', text: 'kennung:7', formKey: 'gmbh' },
          TODAY,
          R,
        ),
      ),
    ).toBe('bad-form');
    expect(code(applyFormAction(s0, { kind: 'zzz' } as unknown as FormAction, TODAY, R))).toBe(
      'bad-response',
    );
    expect(code(applyFormAction(null as unknown as AppState, create, TODAY, R))).toBe(
      'bad-response',
    );
    const full = { ...s0, logs: fullLog() };
    expect(code(applyFormAction(full, create, TODAY, R))).toBe('too-large');
    expect(full.legalFormBook.forms).toHaveLength(0);
    expect(PREVIEW_REASON.length).toBeGreaterThan(3);
    expect(FORM_ENTRY_KINDS).toHaveLength(5);
  });
});

/* ------------------------------------------------------------------ screening targets file */

describe('screeningTargetsReport', () => {
  it('lists targets, not-screened and only-ignored parties with origin; no keys, a notice, deterministic', () => {
    const h = holding();
    let s = stateWith(h.snapshot);
    s = value(
      applyClarifyAction(s, { kind: 'rule', text: 'Ehemann', confirmed: false }, TODAY, R),
    ).state;
    const f = value(screeningTargetsReport(s, LATER));
    expect(f.fileName).toBe('gwg-pruefziele-2026-12-05.gwg.json');
    expect(screeningFileName(LATER)).toBe(f.fileName);
    const d = JSON.parse(f.json);
    expect(d.format).toBe('gwg-screening-targets');
    expect(d.version).toBe(1);
    expect(d.notice).toMatch(/UNVERSCHLÜSSELT/);
    expect(d.counts).toEqual({
      targets: 4,
      confirmed: 2,
      provisional: 2,
      notInImport: 0,
      notScreened: 0,
      endedNotScreened: 0,
      onlyIgnored: 1,
    });
    const max = d.targets.find((t: { name: string }) => t.name === 'Max Beispiel');
    expect(max).toMatchObject({
      kind: 'person',
      birth: '1970-03-04',
      status: 'bestaetigt',
      mandates: ['10001'],
    });
    expect(d.targets.find((t: { name: string }) => t.name === 'Muster Holding GmbH')).toMatchObject(
      { kind: 'gesellschaft', isMandate: true, birth: null },
    );
    expect(d.onlyIgnored).toEqual([
      { name: 'Erika Beispiel', kind: 'person', birth: '1972-08-15' },
    ]);
    expect(f.json).not.toContain('p:'); // no internal keys
    expect(value(screeningTargetsReport(s, LATER)).json).toBe(f.json);
  });

  it('refusals', () => {
    const s = stateWith(holding().snapshot);
    expect(screeningTargetsReport(s, 'x')).toEqual({ ok: false, reason: 'bad-date' });
    expect(screeningTargetsReport(emptyAppState(TODAY), TODAY)).toEqual({
      ok: false,
      reason: 'bad-response',
    });
  });

  it('rejected rows show up as not screened with source and line', () => {
    const h = holding();
    const s = stateWith({
      ...h.snapshot,
      unscreened: [
        {
          source: 'mandates',
          line: 7,
          reason: 'bad-role',
          identity: { surname: 'Fremd', firstname: 'Anna', birth: null },
        },
      ],
    });
    const d = JSON.parse(value(screeningTargetsReport(s, TODAY)).json);
    expect(d.notScreened).toEqual([
      {
        name: 'Anna Fremd',
        reason: 'zeile-abgelehnt',
        source: 'mandates',
        line: 7,
        rowReason: 'bad-role',
      },
    ]);
    expect(d.counts.notScreened).toBe(1);
  });
});
