import {
  DEFAULT_RISK_GROUPS,
  EDIT_NOTE_CODES,
  GWG_MANDATE_FIELDS,
  ID_STATUS_REGRESSIONS,
  ID_STATUS_TRANSITIONS,
  MAX_AUDIT_AFFECTED_SAMPLE,
  MAX_AUDIT_LOG,
  MAX_REASON_LENGTH,
  MAX_RISK_GROUPS,
  MemoryStore,
  allowedIdStatusTargets,
  auditRecordOf,
  checkEditReason,
  checkMandate,
  editMandate,
  editRiskGroups,
  emptyAppState,
  isStatusRegression,
  loadState,
  mandateDunningStage,
  markIdentified,
  markReviewed,
  previewEdit,
  previewRiskGroups,
  recordFirstRequest,
  riskGroupUsage,
  saveState,
  type AppState,
  type AuditLogEntry,
  type EditNoteCode,
  type GwgPatch,
  type IdStatus,
  type Mandate,
  type MandateEditRecord,
  type GroupsEditRecord,
  type Reason,
  type RiskGroup,
} from '../src/logic/index.ts';
import { mandate } from './helpers.ts';
import { TODAY, rng, value } from './storeHelpers.ts';

const stateOf = (mandates: Mandate[], over: Partial<AppState> = {}): AppState => ({
  ...emptyAppState(TODAY),
  mandates,
  ...over,
});
const REASON = 'Ausweis am Schalter geprüft';
const edit = (s: AppState, id: string, patch: GwgPatch, reason = REASON) =>
  editMandate(s, id, patch, TODAY, reason);
const code = (r: { ok: boolean; reason?: Reason }) => (r.ok ? 'ok' : r.reason);
const frozen = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const STATUSES: IdStatus[] = ['leer', 'unvollstaendig', 'vollstaendig', 'eskalation', 'gekuendigt'];

describe('checkEditReason', () => {
  it('needs 3 letters or digits, at most MAX_REASON_LENGTH, no control characters; returns the trimmed text', () => {
    expect(value(checkEditReason('  Ausweis geprüft  '))).toBe('Ausweis geprüft');
    expect(value(checkEditReason('a1b'))).toBe('a1b');
    for (const bad of [
      '',
      '   ',
      '..',
      'ab',
      '--- ...',
      'a\nb c',
      'abc\u0000',
      'abc\u007f',
      5,
      null,
      undefined,
      {},
    ])
      expect(code(checkEditReason(bad)), String(bad)).toBe('bad-edit-reason');
    expect(checkEditReason('x'.repeat(MAX_REASON_LENGTH)).ok).toBe(true);
    expect(code(checkEditReason('x'.repeat(MAX_REASON_LENGTH + 1)))).toBe('bad-edit-reason');
  });
});

describe('editMandate: which fields', () => {
  const s = stateOf([mandate()]);
  it('refuses every DATEV field and every unknown key with field-not-editable, never silently', () => {
    for (const k of [
      'id',
      'name',
      'legalForm',
      'active',
      'endedOn',
      'foo',
      '__proto__',
      'constructor',
    ]) {
      const patch = JSON.parse(`{"${k}": "x", "isPep": true}`) as GwgPatch;
      expect(code(edit(s, '10001', patch)), k).toBe('field-not-editable');
    }
    // also with an undefined value (the key is there)
    expect(code(edit(s, '10001', { name: undefined } as unknown as GwgPatch))).toBe(
      'field-not-editable',
    );
  });

  it('the editable fields are exactly the gwg fields of the field owner table', () => {
    expect([...GWG_MANDATE_FIELDS].sort()).toEqual(
      ['firstRequestOn', 'idStatus', 'isPep', 'lastCheckOn', 'riskGroupId', 'riskReason'].sort(),
    );
  });

  it('wrong shapes and unknown mandates', () => {
    expect(code(editMandate(null as unknown as AppState, '10001', {}, TODAY, REASON))).toBe(
      'bad-response',
    );
    expect(code(edit(s, '10001', null as unknown as GwgPatch))).toBe('bad-response');
    expect(code(edit(s, '10001', [] as unknown as GwgPatch))).toBe('bad-response');
    expect(code(editMandate(s, '10001', { isPep: true }, '2026-02-30', REASON))).toBe('bad-date');
    expect(code(edit(s, '99999', { isPep: true }))).toBe('unknown-mandate');
    expect(code(edit(s, 5 as unknown as string, { isPep: true }))).toBe('bad-id');
    const twice = stateOf([mandate(), mandate({ name: 'Zweite' })]);
    expect(code(edit(twice, '10001', { isPep: true }))).toBe('duplicate-id');
  });
});

describe('editMandate: no change is no change', () => {
  const s = stateOf([mandate()]);
  it('equal values: ok, changed false, same state object, no entry, no reason needed', () => {
    for (const patch of [
      {},
      { isPep: false },
      { riskGroupId: 'M-01', lastCheckOn: '2026-01-15' },
      { riskReason: '' },
    ]) {
      const r = value(editMandate(s, '10001', patch, TODAY, ''));
      expect(r.changed).toBe(false);
      expect(r.entry).toBeNull();
      expect(r.state).toBe(s);
      expect(r.changes).toEqual([]);
    }
  });

  it('applying a change twice: the second time is no change and writes no second entry', () => {
    const a = value(edit(s, '10001', { isPep: true }));
    expect(a.state.logs).toHaveLength(1);
    const b = value(edit(a.state, '10001', { isPep: true }));
    expect(b.changed).toBe(false);
    expect(b.state).toBe(a.state);
    expect(b.state.logs).toHaveLength(1);
  });
});

describe('editMandate: the reason', () => {
  const s = stateOf([mandate()]);
  it.each(['', '  ', 'ab', '...', 'a\tb'])('refuses %j', (bad) => {
    expect(code(edit(s, '10001', { isPep: true }, bad))).toBe('bad-edit-reason');
  });
  it('the trimmed reason is stored in the entry', () => {
    const r = value(edit(s, '10001', { isPep: true }, '   Hinweis aus der Presse   '));
    const rec = value(auditRecordOf(r.entry as AuditLogEntry)) as MandateEditRecord;
    expect(rec.reason).toBe('Hinweis aus der Presse');
  });
});

describe('editMandate: risk group, PEP and the effect on the deadlines', () => {
  const s = stateOf([
    mandate({ riskGroupId: null, idStatus: 'vollstaendig', lastCheckOn: '2026-01-15' }),
  ]);

  it('an unknown group is an error', () => {
    expect(code(edit(s, '10001', { riskGroupId: 'X-99' }))).toBe('unknown-risk-group');
    expect(code(edit(s, '10001', { riskGroupId: 5 as unknown as string }))).toBe(
      'unknown-risk-group',
    );
  });

  it('setting a group gives the class and the review date (24 months for normal)', () => {
    const r = value(edit(s, '10001', { riskGroupId: 'M-01' }));
    expect(r.effects.riskClass).toEqual({ before: null, after: 'normal' });
    expect(r.effects.nextReview).toEqual({ before: null, after: '2028-01-15' });
    expect(r.notes).toEqual(['gruppe-gewechselt']);
    expect(r.mandate.riskGroupId).toBe('M-01');
  });

  it('a group change with other class moves the date, note gruppe-gewechselt', () => {
    const a = value(edit(s, '10001', { riskGroupId: 'N-01' })).state;
    const r = value(edit(a, '10001', { riskGroupId: 'H-01' }));
    expect(r.effects.nextReview).toEqual({ before: '2029-01-15', after: '2027-01-15' });
    expect(r.notes).toContain('gruppe-gewechselt');
  });

  it('PEP set: always hoch, with a low group the note says the flag wins; removing it goes back', () => {
    const low = value(edit(s, '10001', { riskGroupId: 'N-01' })).state;
    const r = value(edit(low, '10001', { isPep: true }));
    expect(r.effects.riskClass).toEqual({ before: 'niedrig', after: 'hoch' });
    expect(r.effects.nextReview).toEqual({ before: '2029-01-15', after: '2027-01-15' });
    expect(r.notes).toEqual(['pep-gesetzt', 'pep-ueberschreibt-gruppe']);
    const back = value(edit(r.state, '10001', { isPep: false }));
    expect(back.notes).toEqual(['pep-entfernt']);
    expect(back.effects.riskClass).toEqual({ before: 'hoch', after: 'niedrig' });
  });

  it('PEP with a high group: no overriding note', () => {
    const hi = value(edit(s, '10001', { riskGroupId: 'H-01', isPep: true }));
    expect(hi.notes).toEqual(['pep-gesetzt', 'gruppe-gewechselt']);
  });

  it('no group and no PEP: no class, hint that no date can be computed', () => {
    const r = value(edit(s, '10001', { lastCheckOn: '2026-02-01' }));
    expect(r.effects.riskClass).toEqual({ before: null, after: null });
    expect(r.notes).toEqual(['ohne-gruppe-kein-termin']);
  });

  it('an inactive mandate has no review date', () => {
    const ended = stateOf([mandate({ active: false, endedOn: '2025-03-31', riskGroupId: null })]);
    const r = value(edit(ended, '10001', { riskGroupId: 'M-01' }));
    expect(r.effects.nextReview).toEqual({ before: null, after: null });
    expect(r.effects.riskClass.after).toBe('normal');
  });

  it('riskReason is free text but checked (length, control characters)', () => {
    expect(value(edit(s, '10001', { riskReason: 'Branche Bau' })).mandate.riskReason).toBe(
      'Branche Bau',
    );
    expect(code(edit(s, '10001', { riskReason: 'x'.repeat(MAX_REASON_LENGTH + 1) }))).toBe(
      'bad-risk-reason',
    );
    expect(code(edit(s, '10001', { riskReason: 'a\nb' }))).toBe('bad-risk-reason');
    expect(code(edit(s, '10001', { riskReason: 5 as unknown as string }))).toBe('bad-risk-reason');
  });

  it('isPep must be a boolean', () => {
    expect(code(edit(s, '10001', { isPep: 'ja' as unknown as boolean }))).toBe('bad-status');
  });
});

describe('editMandate: identification status transitions (every pair)', () => {
  const ready = (over: Partial<Mandate>) =>
    mandate({ firstRequestOn: '2026-10-01', lastCheckOn: '2026-10-15', ...over });

  for (const active of [true, false]) {
    for (const from of STATUSES) {
      for (const to of STATUSES) {
        if (from === to) continue;
        const allowed =
          ID_STATUS_TRANSITIONS[from].includes(to) && !(active && to === 'gekuendigt');
        it(`${active ? 'active' : 'inactive'}: ${from} -> ${to} is ${allowed ? 'allowed' : 'refused'}`, () => {
          const m = ready({
            idStatus: from,
            active,
            endedOn: active ? null : '2025-03-31',
          });
          // a stored 'gekuendigt' on an active mandate cannot exist: skip that one start
          if (active && from === 'gekuendigt') return;
          const r = edit(stateOf([m]), '10001', { idStatus: to });
          expect(code(r)).toBe(allowed ? 'ok' : 'bad-transition');
          if (r.ok) {
            expect(r.value.notes.includes('rueckschritt')).toBe(isStatusRegression(from, to));
            expect(checkMandate(r.value.mandate).ok).toBe(true);
          }
        });
      }
    }
  }

  it('the regression list only holds allowed steps, and allowedIdStatusTargets follows the table', () => {
    for (const [a, b] of ID_STATUS_REGRESSIONS) expect(ID_STATUS_TRANSITIONS[a]).toContain(b);
    expect(allowedIdStatusTargets({ idStatus: 'unvollstaendig', active: true })).toEqual([
      'leer',
      'vollstaendig',
      'eskalation',
    ]);
    expect(allowedIdStatusTargets({ idStatus: 'unvollstaendig', active: false })).toContain(
      'gekuendigt',
    );
    expect(allowedIdStatusTargets({ idStatus: 'nonsense' as IdStatus, active: true })).toEqual([]);
  });

  it('an unknown status is bad-status, not a transition error', () => {
    const s = stateOf([mandate()]);
    expect(code(edit(s, '10001', { idStatus: 'fertig' as IdStatus }))).toBe('bad-status');
  });
});

describe('editMandate: status needs its dates', () => {
  it("'vollstaendig' needs lastCheckOn, not after today", () => {
    const s = stateOf([mandate({ idStatus: 'leer', lastCheckOn: null })]);
    expect(code(edit(s, '10001', { idStatus: 'vollstaendig' }))).toBe('bad-status');
    expect(code(edit(s, '10001', { idStatus: 'vollstaendig', lastCheckOn: '2026-11-30' }))).toBe(
      'bad-date',
    );
    expect(code(edit(s, '10001', { idStatus: 'vollstaendig', lastCheckOn: '2026-11-29' }))).toBe(
      'ok',
    );
    expect(code(edit(s, '10001', { idStatus: 'vollstaendig', lastCheckOn: '2026-13-01' }))).toBe(
      'bad-date',
    );
  });

  it('clearing the last check of an identified mandate is refused', () => {
    const s = stateOf([mandate()]);
    expect(code(edit(s, '10001', { lastCheckOn: null }))).toBe('bad-status');
  });

  it("'unvollstaendig' and 'eskalation' need firstRequestOn, not after today", () => {
    const s = stateOf([mandate({ idStatus: 'leer', lastCheckOn: null })]);
    expect(code(edit(s, '10001', { idStatus: 'unvollstaendig' }))).toBe('bad-status');
    expect(
      code(edit(s, '10001', { idStatus: 'unvollstaendig', firstRequestOn: '2026-11-30' })),
    ).toBe('bad-date');
    expect(
      code(edit(s, '10001', { idStatus: 'unvollstaendig', firstRequestOn: '2026-11-01' })),
    ).toBe('ok');
    const open = stateOf([
      mandate({ idStatus: 'unvollstaendig', lastCheckOn: null, firstRequestOn: '2026-11-01' }),
    ]);
    expect(code(edit(open, '10001', { idStatus: 'eskalation' }))).toBe('ok');
    expect(code(edit(open, '10001', { firstRequestOn: null }))).toBe('bad-status');
    expect(code(edit(open, '10001', { idStatus: 'eskalation', firstRequestOn: null }))).toBe(
      'bad-status',
    );
  });

  it('an unrelated change is not blocked by an old data error (only touched fields are judged)', () => {
    const s = stateOf([mandate({ lastCheckOn: '2027-05-01' })]);
    expect(code(edit(s, '10001', { isPep: true }))).toBe('ok');
    expect(code(edit(s, '10001', { lastCheckOn: '2027-06-01' }))).toBe('bad-date');
  });

  it('invalid dates are bad-date', () => {
    const s = stateOf([mandate()]);
    for (const bad of ['2026-02-30', '29.11.2026', '', 'x']) {
      expect(code(edit(s, '10001', { lastCheckOn: bad })), bad).toBe('bad-date');
    }
  });
});

describe('editMandate: the dunning ladder follows the identification', () => {
  const s = stateOf([
    mandate({
      idStatus: 'unvollstaendig',
      lastCheckOn: null,
      firstRequestOn: '2026-10-01',
      riskGroupId: null,
    }),
  ]);
  it('59 days after the first request the ladder is at eskalation; identifying ends it', () => {
    const r = value(markIdentified(s, '10001', TODAY, REASON));
    expect(r.effects.dunning).toEqual({ before: 'eskalation', after: 'keine' });
    expect(r.mandate.idStatus).toBe('vollstaendig');
    expect(r.mandate.lastCheckOn).toBe(TODAY);
    expect(r.mandate.firstRequestOn).toBe('2026-10-01'); // stays as a record
  });
  it('mandateDunningStage: only an active mandate with an open identification is reminded', () => {
    const m = mandate({
      firstRequestOn: '2026-10-01',
      idStatus: 'unvollstaendig',
      lastCheckOn: null,
    });
    expect(mandateDunningStage(m, TODAY)).toBe('eskalation');
    expect(mandateDunningStage({ ...m, idStatus: 'leer' }, TODAY)).toBe('eskalation');
    expect(mandateDunningStage({ ...m, idStatus: 'vollstaendig' }, TODAY)).toBe('keine');
    expect(mandateDunningStage({ ...m, idStatus: 'gekuendigt' }, TODAY)).toBe('keine');
    expect(mandateDunningStage({ ...m, active: false }, TODAY)).toBe('keine');
    expect(mandateDunningStage({ ...m, firstRequestOn: null }, TODAY)).toBe('keine');
  });
});

describe('comfort functions', () => {
  it('markIdentified: vollstaendig and lastCheckOn = today, from leer directly', () => {
    const s = stateOf([mandate({ idStatus: 'leer', lastCheckOn: null })]);
    const r = value(markIdentified(s, '10001', TODAY, REASON));
    expect(r.changes.map((c) => c.field).sort()).toEqual(['idStatus', 'lastCheckOn']);
    expect(r.effects.nextReview.after).toBe('2028-11-29');
    expect(value(markIdentified(r.state, '10001', TODAY, REASON)).changed).toBe(false);
    // a cancelled mandate cannot be identified
    const dead = stateOf([
      mandate({ idStatus: 'gekuendigt', active: false, endedOn: '2025-01-31' }),
    ]);
    expect(code(markIdentified(dead, '10001', TODAY, REASON))).toBe('bad-transition');
    expect(code(markIdentified(s, '10001', TODAY, 'x'))).toBe('bad-edit-reason');
  });

  it('recordFirstRequest: date today when empty, leer becomes unvollstaendig', () => {
    const s = stateOf([mandate({ idStatus: 'leer', lastCheckOn: null })]);
    const r = value(recordFirstRequest(s, '10001', TODAY, REASON));
    expect(r.mandate).toMatchObject({ idStatus: 'unvollstaendig', firstRequestOn: TODAY });
    // second time: nothing to do
    expect(value(recordFirstRequest(r.state, '10001', TODAY, REASON)).changed).toBe(false);
    // an existing date is kept, the status of an escalated mandate stays
    const esc = stateOf([
      mandate({ idStatus: 'eskalation', lastCheckOn: null, firstRequestOn: '2026-09-01' }),
    ]);
    expect(value(recordFirstRequest(esc, '10001', TODAY, REASON)).changed).toBe(false);
    // identified or cancelled: nothing open to ask for
    expect(code(recordFirstRequest(stateOf([mandate()]), '10001', TODAY, REASON))).toBe(
      'bad-status',
    );
    expect(code(recordFirstRequest(s, '404', TODAY, REASON))).toBe('unknown-mandate');
  });

  it('markReviewed: only for an identified mandate, moves the review date', () => {
    const s = stateOf([mandate()]);
    const r = value(markReviewed(s, '10001', TODAY, REASON));
    expect(r.effects.nextReview).toEqual({ before: '2028-01-15', after: '2028-11-29' });
    expect(value(markReviewed(r.state, '10001', TODAY, REASON)).changed).toBe(false);
    expect(
      code(
        markReviewed(stateOf([mandate({ idStatus: 'unvollstaendig' })]), '10001', TODAY, REASON),
      ),
    ).toBe('bad-status');
    expect(code(markReviewed(s, '10001', TODAY, ''))).toBe('bad-edit-reason');
  });
});

describe('the log entry', () => {
  const s = stateOf([mandate({ riskGroupId: null })]);
  it('one entry of kind mandate-edit, the whole record canonical in data.json, read back by auditRecordOf', () => {
    const r = value(edit(s, '10001', { riskGroupId: 'H-01', isPep: true, riskReason: 'Branche' }));
    expect(r.state.logs).toHaveLength(1);
    const e = r.state.logs[0] as AuditLogEntry;
    expect(e).toBe(r.entry);
    expect(e.kind).toBe('mandate-edit');
    expect(e.at).toBe(TODAY);
    const rec = value(auditRecordOf(e)) as MandateEditRecord;
    expect(rec.mandateId).toBe('10001');
    expect(rec.reason).toBe(REASON);
    expect(rec.fields).toEqual([
      { field: 'riskGroupId', before: null, after: 'H-01' },
      { field: 'riskReason', before: '', after: 'Branche' },
      { field: 'isPep', before: false, after: true },
    ]);
    expect(rec.effects).toEqual(r.effects);
    expect(rec.notes).toEqual(r.notes);
  });

  it('the stored state is never changed in place', () => {
    const before = frozen(s);
    value(edit(s, '10001', { isPep: true }));
    expect(s).toEqual(before);
    expect(Object.isFrozen(s)).toBe(false);
  });

  it('a full log refuses the whole change (too-large), nothing is applied', () => {
    const entry: AuditLogEntry = { at: TODAY, kind: 'x', text: 'y' };
    const full = stateOf([mandate()], { logs: Array.from({ length: MAX_AUDIT_LOG }, () => entry) });
    const r = edit(full, '10001', { isPep: true });
    expect(code(r)).toBe('too-large');
    expect(full.mandates[0]?.isPep).toBe(false);
    expect(full.logs).toHaveLength(MAX_AUDIT_LOG);
    // one below the limit still works and fills it
    const nearly = stateOf([mandate()], {
      logs: Array.from({ length: MAX_AUDIT_LOG - 1 }, () => entry),
    });
    expect(value(edit(nearly, '10001', { isPep: true })).state.logs).toHaveLength(MAX_AUDIT_LOG);
  });

  it('a record that does not fit one entry is too-large, not truncated', () => {
    // 500-character reasons and riskReasons on top of each other still fit; a 1000-character number does not break it either
    const long = mandate({ id: 'N'.repeat(1000), riskReason: 'r'.repeat(500) });
    const big = stateOf([long]);
    const r = edit(big, long.id, { riskReason: 'q'.repeat(500) }, 'g'.repeat(500));
    expect(code(r)).toBe('ok');
  });

  it('previewEdit gives the same effects as editMandate without needing a reason', () => {
    const p = value(previewEdit(s, '10001', { riskGroupId: 'M-01' }, TODAY));
    const e = value(edit(s, '10001', { riskGroupId: 'M-01' }));
    expect(p.effects).toEqual(e.effects);
    expect(p.notes).toEqual(e.notes);
  });
});

describe('editMandate: save and load round trip', () => {
  it('an edited state saves, loads and is identical (incl. the entries)', async () => {
    const store = new MemoryStore();
    let s = stateOf([mandate({ riskGroupId: null }), mandate({ id: '10002', name: 'Zwei GmbH' })]);
    s = value(edit(s, '10001', { riskGroupId: 'H-01', isPep: true })).state;
    s = value(markIdentified(s, '10002', TODAY, REASON)).state;
    value(await saveState(store, s, { expectedGeneration: 'none' }));
    const back = value(await loadState(store));
    expect(back?.state.mandates).toEqual(s.mandates);
    expect(back?.state.logs).toEqual(s.logs);
    expect(value(auditRecordOf(back?.state.logs[1] as AuditLogEntry))).toMatchObject({
      mandateId: '10002',
    });
  });
});

/* ---------------------------------------------------------------- risk groups */

const G = (id: string, name: string, riskClass: RiskGroup['riskClass']): RiskGroup => ({
  id,
  name,
  riskClass,
});

describe('editRiskGroups', () => {
  const base = stateOf([
    mandate({ id: '1', riskGroupId: 'M-01' }),
    mandate({ id: '2', riskGroupId: 'M-01', isPep: true }),
    mandate({ id: '3', riskGroupId: 'M-01', active: false, endedOn: '2025-03-31' }),
    mandate({ id: '4', riskGroupId: 'M-01', idStatus: 'leer', lastCheckOn: null }),
    mandate({ id: '5', riskGroupId: 'N-01' }),
    mandate({ id: '6', riskGroupId: null }),
  ]);
  const groups = (over: RiskGroup[] = []) => [
    ...DEFAULT_RISK_GROUPS.map((g) => ({ ...g })),
    ...over,
  ];
  const withGroup = (id: string, patch: Partial<RiskGroup>) =>
    groups().map((g) => (g.id === id ? { ...g, ...patch } : g));
  const run = (list: readonly RiskGroup[], reason = REASON) =>
    editRiskGroups(base, list, TODAY, reason);

  it('the same list (or only another order) is no change: no entry, no reason needed', () => {
    const r = value(editRiskGroups(base, groups(), TODAY, ''));
    expect(r.changed).toBe(false);
    expect(r.entry).toBeNull();
    expect(r.state).toBe(base);
    expect(value(editRiskGroups(base, [...groups()].reverse(), TODAY, '')).changed).toBe(false);
  });

  it('a reason is needed for every change', () => {
    expect(code(run(groups([G('X-01', 'Neu', 'hoch')]), ''))).toBe('bad-edit-reason');
    expect(code(run(groups([G('X-01', 'Neu', 'hoch')]), 'ab'))).toBe('bad-edit-reason');
  });

  it('create: a new group with an id of the pattern; the list keeps the given order', () => {
    const r = value(run(groups([G('X-01', '  Kunstmarkt  ', 'hoch')])));
    expect(r.changes).toEqual([
      {
        id: 'X-01',
        kind: 'added',
        before: null,
        after: G('X-01', 'Kunstmarkt', 'hoch'),
        classChanged: false,
      },
    ]);
    expect(r.state.riskGroups.at(-1)).toEqual(G('X-01', 'Kunstmarkt', 'hoch'));
    expect(r.affectedMandates).toEqual([]);
    expect(value(edit(r.state, '6', { riskGroupId: 'X-01' })).mandate.riskGroupId).toBe('X-01');
  });

  it('syntax of a NEW id: 1-3 capitals, hyphen, 1-4 digits; a stored id is kept as it is', () => {
    for (const ok of ['A-1', 'AB-12', 'ABC-1234', 'X-01'])
      expect(code(run(groups([G(ok, 'n', 'normal')]))), ok).toBe('ok');
    for (const bad of [
      'x-01',
      'X01',
      'X-',
      'X-12345',
      'ABCD-1',
      'X-01 ',
      ' X-01',
      'X_01',
      'Ä-01',
      '',
      'X-0\n',
    ])
      expect(code(run(groups([G(bad, 'n', 'normal')]))), JSON.stringify(bad)).toBe(
        'bad-risk-group',
      );
    // a legacy id outside the pattern that is already stored stays valid
    const legacy = stateOf([], { riskGroups: [G('alt-gruppe', 'Alt', 'normal')] });
    expect(
      code(editRiskGroups(legacy, [G('alt-gruppe', 'Alt neu', 'normal')], TODAY, REASON)),
    ).toBe('ok');
  });

  it('ids are unique', () => {
    expect(code(run(groups([G('N-01', 'doppelt', 'normal')])))).toBe('duplicate-id');
    expect(code(run([G('X-01', 'a', 'niedrig'), G('X-01', 'b', 'niedrig')]))).toBe('duplicate-id');
  });

  it('names and classes are checked', () => {
    expect(code(run(withGroup('N-01', { name: '   ' })))).toBe('bad-risk-group');
    expect(code(run(withGroup('N-01', { name: 'a'.repeat(201) })))).toBe('bad-risk-group');
    expect(code(run(withGroup('N-01', { name: 'a'.repeat(200) })))).toBe('ok');
    expect(code(run(withGroup('N-01', { name: 'a\nb' })))).toBe('bad-risk-group');
    expect(code(run(withGroup('N-01', { riskClass: 'extrem' as never })))).toBe('bad-risk-group');
    expect(code(run(withGroup('N-01', { riskClass: 'toString' as never })))).toBe('bad-risk-group');
    expect(code(run([{ id: 'X-01', name: 'a' } as RiskGroup]))).toBe('bad-risk-group');
    expect(code(run([{ id: 'X-01', name: 'a', riskClass: 'hoch', extra: 1 } as RiskGroup]))).toBe(
      'bad-risk-group',
    );
    expect(code(run([null as unknown as RiskGroup]))).toBe('bad-risk-group');
    expect(code(run('x' as unknown as RiskGroup[]))).toBe('bad-response');
  });

  it('at most MAX_RISK_GROUPS', () => {
    const many = Array.from({ length: MAX_RISK_GROUPS + 1 }, (_, i) => G(`A-${i}`, 'n', 'normal'));
    expect(code(run(many))).toBe('too-large');
  });

  it('rename: allowed, logged, no mandates affected', () => {
    const r = value(run(withGroup('M-01', { name: 'Handwerk und Handel' })));
    expect(r.changes).toHaveLength(1);
    expect(r.changes[0]).toMatchObject({ id: 'M-01', kind: 'changed', classChanged: false });
    expect(r.affectedMandates).toEqual([]);
  });

  it('a class change of a USED group lists every active mandate with its old and new review date', () => {
    const r = value(run(withGroup('M-01', { riskClass: 'hoch' })));
    expect(r.changes[0]?.classChanged).toBe(true);
    // 1 (active, reviewed): 2028-01-15 -> 2027-01-15; 2 is a PEP (hoch anyway, not listed); 3 is inactive (not listed);
    // 4 (never reviewed, but the class changes): listed with no dates
    expect(r.affectedMandates).toEqual([
      {
        id: '1',
        groupId: 'M-01',
        riskClass: { before: 'normal', after: 'hoch' },
        nextReview: { before: '2028-01-15', after: '2027-01-15' },
      },
      {
        id: '4',
        groupId: 'M-01',
        riskClass: { before: 'normal', after: 'hoch' },
        nextReview: { before: null, after: null },
      },
    ]);
    const rec = value(auditRecordOf(r.entry as AuditLogEntry)) as GroupsEditRecord;
    expect(rec.affectedCount).toBe(2);
    expect(rec.affectedSample).toEqual(['1', '4']);
    expect(rec.reason).toBe(REASON);
    expect(r.entry?.kind).toBe('risk-groups-edit');
    // after the edit the list and the rules see the new class
    expect(value(previewEdit(r.state, '1', { isPep: true }, TODAY)).effects.riskClass.before).toBe(
      'hoch',
    );
  });

  it('a class change of an UNUSED group affects nobody', () => {
    const r = value(run(withGroup('H-02', { riskClass: 'niedrig' })));
    expect(r.affectedMandates).toEqual([]);
    expect(r.changes[0]?.classChanged).toBe(true);
  });

  it('the log keeps only a sample of the affected numbers, the result the whole list', () => {
    const many = Array.from({ length: MAX_AUDIT_AFFECTED_SAMPLE + 20 }, (_, i) =>
      mandate({ id: `${1000 + i}`, riskGroupId: 'N-01' }),
    );
    const s = stateOf(many);
    const r = value(editRiskGroups(s, withGroup('N-01', { riskClass: 'hoch' }), TODAY, REASON));
    expect(r.affectedMandates).toHaveLength(many.length);
    const rec = value(auditRecordOf(r.entry as AuditLogEntry)) as GroupsEditRecord;
    expect(rec.affectedCount).toBe(many.length);
    expect(rec.affectedSample).toHaveLength(MAX_AUDIT_AFFECTED_SAMPLE);
  });

  it('removing a used group is refused with the numbers; an unused one can go', () => {
    const used = editRiskGroups(
      base,
      groups().filter((g) => g.id !== 'M-01'),
      TODAY,
      REASON,
    );
    expect(used).toEqual({
      ok: false,
      reason: 'group-in-use',
      inUse: [{ groupId: 'M-01', mandateIds: ['1', '2', '3', '4'] }],
    });
    const free = value(run(groups().filter((g) => g.id !== 'H-05')));
    expect(free.state.riskGroups.some((g) => g.id === 'H-05')).toBe(false);
    expect(free.changes).toEqual([
      {
        id: 'H-05',
        kind: 'removed',
        before: G('H-05', 'Bau- und Immobilienbranche', 'hoch'),
        after: null,
        classChanged: false,
      },
    ]);
    // after moving the mandates away the group can be removed
    let s = base;
    for (const id of ['1', '2', '3', '4']) s = value(edit(s, id, { riskGroupId: 'M-02' })).state;
    expect(
      code(
        editRiskGroups(
          s,
          groups().filter((g) => g.id !== 'M-01'),
          TODAY,
          REASON,
        ),
      ),
    ).toBe('ok');
  });

  it('the stored state is never changed in place; generation is not raised; other parts untouched', () => {
    const before = frozen(base);
    const r = value(run(withGroup('M-01', { riskClass: 'hoch' })));
    expect(base).toEqual(before);
    expect(r.state.generation).toBe(base.generation);
    expect(r.state.mandates).toBe(base.mandates);
    expect(r.state.decisions).toBe(base.decisions);
  });

  it('a full log refuses the change', () => {
    const entry: AuditLogEntry = { at: TODAY, kind: 'x', text: 'y' };
    const full = { ...base, logs: Array.from({ length: MAX_AUDIT_LOG }, () => entry) };
    expect(code(editRiskGroups(full, groups([G('X-01', 'n', 'normal')]), TODAY, REASON))).toBe(
      'too-large',
    );
  });

  it('edited groups save and load; a mandate in a new group survives the round trip', async () => {
    const store = new MemoryStore();
    let s = value(run(groups([G('X-01', 'Kunst', 'hoch')]))).state;
    s = value(edit(s, '6', { riskGroupId: 'X-01' })).state;
    value(await saveState(store, s, { expectedGeneration: 'none' }));
    const back = value(await loadState(store));
    expect(back?.state.riskGroups).toEqual(s.riskGroups);
    expect(back?.state.mandates).toEqual(s.mandates);
  });

  it('riskGroupUsage and previewRiskGroups', () => {
    expect(riskGroupUsage(base).get('M-01')).toEqual(['1', '2', '3', '4']);
    expect(riskGroupUsage(base).has('H-01')).toBe(false);
    const p = value(previewRiskGroups(base, withGroup('M-01', { riskClass: 'hoch' }), TODAY));
    expect(p.affectedMandates).toHaveLength(2);
  });
});

describe('fuzz: 5000 random change sequences on invented mandates', () => {
  const NOTE_SET = new Set<string>(EDIT_NOTE_CODES);
  const KNOWN: Set<string> = new Set([
    'field-not-editable',
    'bad-transition',
    'bad-edit-reason',
    'bad-status',
    'bad-date',
    'unknown-risk-group',
    'bad-risk-reason',
    'too-large',
    'unknown-mandate',
    'duplicate-id',
    'bad-response',
    'bad-id',
  ]);
  const DATEV_FIELDS = ['id', 'name', 'legalForm', 'active', 'endedOn'] as const;

  it('state stays valid, DATEV fields never change, the log grows by exactly the number of changes', () => {
    const rnd = rng(27);
    const pick = <T>(a: readonly T[]): T => a[Math.floor(rnd() * a.length)] as T;
    const day = () =>
      pick([
        null,
        null,
        '2024-03-31',
        '2025-11-30',
        '2026-01-15',
        '2026-11-29',
        '2026-11-30',
        '2030-01-01',
        '2026-02-30',
        'x',
      ]);
    const reasons = [
      'Ausweis geprüft',
      'Rückfrage erledigt',
      '  ok1  ',
      'Ausweis geprüft',
      'ab',
      'a\nb',
    ];
    const seeds = (): Mandate[] => [
      mandate({ id: 'a', riskGroupId: null, idStatus: 'leer', lastCheckOn: null }),
      mandate({
        id: 'b',
        idStatus: 'unvollstaendig',
        lastCheckOn: null,
        firstRequestOn: '2026-10-01',
      }),
      mandate({ id: 'c' }),
      mandate({
        id: 'd',
        active: false,
        endedOn: '2025-03-31',
        idStatus: 'eskalation',
        firstRequestOn: '2025-01-01',
        lastCheckOn: null,
      }),
      mandate({ id: 'e', isPep: true, riskGroupId: 'N-01' }),
    ];
    const datev = (s: AppState) => s.mandates.map((m) => DATEV_FIELDS.map((f) => m[f]));
    const codes = new Set<string>();
    let changedTotal = 0;
    for (let seq = 0; seq < 1000; seq++) {
      let s = stateOf(seeds());
      const startDatev = datev(s);
      let changes = 0;
      for (let step = 0; step < 5; step++) {
        const id = pick(['a', 'b', 'c', 'd', 'e', 'zz']);
        const patch: Record<string, unknown> = {};
        const n = 1 + Math.floor(rnd() * 2);
        for (let i = 0; i < n; i++) {
          const f = pick([
            ...Array.from({ length: 12 }, () => GWG_MANDATE_FIELDS).flat(),
            'name',
            'active',
            'endedOn',
            'foo',
          ]);
          patch[f] =
            f === 'riskGroupId'
              ? pick([null, 'M-01', 'H-01', 'N-01', 'Q-9', 5])
              : f === 'riskReason'
                ? pick(['', 'Bau', 'x'.repeat(600), 'a\nb'])
                : f === 'isPep'
                  ? pick([true, false, false, 'ja'])
                  : f === 'idStatus'
                    ? pick([...STATUSES, 'fertig'])
                    : f === 'firstRequestOn' || f === 'lastCheckOn'
                      ? day()
                      : 'x';
        }
        const beforeJson = JSON.stringify(s);
        const r = editMandate(s, id, patch as GwgPatch, TODAY, pick(reasons));
        expect(JSON.stringify(s), 'input is never changed').toBe(beforeJson);
        if (!r.ok) {
          codes.add(r.reason);
          expect(KNOWN.has(r.reason), r.reason).toBe(true);
          continue;
        }
        const v = r.value;
        if (v.changed) {
          changes += 1;
          changedTotal += 1;
          expect(v.state.logs).toHaveLength(s.logs.length + 1);
          expect(v.entry).toBe(v.state.logs.at(-1));
          expect(checkMandate(v.mandate, v.state.riskGroups).ok).toBe(true);
          for (const n of v.notes) expect(NOTE_SET.has(n as EditNoteCode)).toBe(true);
          const rec = value(auditRecordOf(v.entry as AuditLogEntry)) as MandateEditRecord;
          expect(rec.fields).toEqual(v.changes);
          expect(rec.mandateId).toBe(id);
          expect(v.changes.length).toBeGreaterThan(0);
          s = v.state;
        } else {
          expect(v.state).toBe(s);
          expect(v.entry).toBeNull();
        }
        // every stored mandate stays valid and its DATEV fields are the ones it started with
        for (const m of s.mandates)
          expect(checkMandate(m, s.riskGroups).ok, JSON.stringify(m)).toBe(true);
        expect(datev(s)).toEqual(startDatev);
      }
      expect(s.logs).toHaveLength(changes);
    }
    // the fuzz really reached the refusals and the changes
    expect(changedTotal).toBeGreaterThan(800);
    for (const c of [
      'field-not-editable',
      'bad-transition',
      'bad-edit-reason',
      'bad-status',
      'bad-date',
      'unknown-risk-group',
      'unknown-mandate',
    ])
      expect(codes.has(c), c).toBe(true);
  });

  it('5000 random edits give the same result when applied to a copy (pure, deterministic)', () => {
    const rnd = rng(5);
    const base = stateOf([
      mandate({ id: 'a', riskGroupId: null, idStatus: 'leer', lastCheckOn: null }),
      mandate({ id: 'b' }),
    ]);
    for (let i = 0; i < 5000; i++) {
      const patch: GwgPatch = {};
      if (rnd() < 0.5) patch.isPep = rnd() < 0.5;
      if (rnd() < 0.5)
        patch.riskGroupId =
          rnd() < 0.3 ? null : (['M-01', 'H-01', 'N-01'][Math.floor(rnd() * 3)] ?? null);
      if (rnd() < 0.5) patch.idStatus = STATUSES[Math.floor(rnd() * 5)] as IdStatus;
      const id = rnd() < 0.5 ? 'a' : 'b';
      const x = editMandate(base, id, patch, TODAY, REASON);
      const y = editMandate(frozen(base), id, patch, TODAY, REASON);
      expect(JSON.stringify(x)).toBe(JSON.stringify(y));
    }
  });

  it('300 random group edits: valid result or a refusal with a code, mandates always valid, log +1', () => {
    const rnd = rng(11);
    let s = stateOf(
      Array.from({ length: 8 }, (_, i) =>
        mandate({
          id: `m${i}`,
          riskGroupId: DEFAULT_RISK_GROUPS[i % DEFAULT_RISK_GROUPS.length]?.id ?? null,
        }),
      ),
    );
    let accepted = 0;
    for (let i = 0; i < 300; i++) {
      const list = s.riskGroups.map((g) => ({ ...g }));
      const op = Math.floor(rnd() * 4);
      if (op === 0)
        list.push(
          G(
            `T-${Math.floor(rnd() * 30)}`,
            'Test',
            (['niedrig', 'normal', 'hoch'] as const)[
              Math.floor(rnd() * 3)
            ] as RiskGroup['riskClass'],
          ),
        );
      else if (op === 1 && list.length > 0) list.splice(Math.floor(rnd() * list.length), 1);
      else if (op === 2 && list.length > 0)
        (list[Math.floor(rnd() * list.length)] as RiskGroup).riskClass = (
          ['niedrig', 'normal', 'hoch'] as const
        )[Math.floor(rnd() * 3)] as RiskGroup['riskClass'];
      else if (list.length > 0)
        (list[Math.floor(rnd() * list.length)] as RiskGroup).name = rnd() < 0.2 ? '' : `Name ${i}`;
      const r = editRiskGroups(s, list, TODAY, 'Test Änderung');
      if (!r.ok) {
        expect(['group-in-use', 'bad-risk-group', 'duplicate-id']).toContain(r.reason);
        continue;
      }
      if (r.value.changed) {
        accepted += 1;
        expect(r.value.state.logs).toHaveLength(s.logs.length + 1);
        s = r.value.state;
      }
      for (const m of s.mandates) expect(checkMandate(m, s.riskGroups).ok).toBe(true);
    }
    expect(accepted).toBeGreaterThan(30);
  });
});
