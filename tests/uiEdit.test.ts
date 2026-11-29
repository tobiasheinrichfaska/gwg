import {
  DEFAULT_RISK_GROUPS,
  MemoryStore,
  auditRecordOf,
  editMandate,
  emptyAppState,
  loadState,
  ok,
  type AppState,
  type Mandate,
  type Reason,
  type Result,
} from '../src/logic/index.ts';
import { AppController, type StoreOpening } from '../src/ui/state/controller.ts';
import {
  QUICK_KINDS,
  canSave,
  formOf,
  patchOf,
  previewOf,
  quickStates,
  reasonOk,
  saveEdit,
  saveQuick,
  statusChoices,
} from '../src/ui/viewmodel/editFlow.ts';
import {
  groupRows,
  listAfter,
  newIdLooksRight,
  previewGroups,
  saveGroups,
} from '../src/ui/viewmodel/groupsFlow.ts';
import { mandateDetail, mandateRows } from '../src/ui/viewmodel/mandateList.ts';
import {
  EDIT_REASON_TEXTS,
  EDIT_UI,
  IMPORT_REASON_TEXTS,
  NAV_TEXTS,
  RISK_UI,
  formatDateDe,
} from '../src/ui/texts.ts';
import { editErrorText } from '../src/ui/editText.ts';
import { mandate } from './helpers.ts';
import { TODAY, value } from './storeHelpers.ts';

const stateOf = (mandates: Mandate[]): AppState => ({ ...emptyAppState(TODAY), mandates });
const open = (store: MemoryStore) => (): Promise<Result<StoreOpening>> =>
  Promise.resolve(ok({ store, swept: 0 }));

async function appWith(mandates: Mandate[]) {
  const store = new MemoryStore();
  const c = new AppController(open(store), () => TODAY);
  await c.start();
  value(await c.commit(stateOf(mandates)));
  return { c, store };
}
const REASON = 'Ausweis am Schalter geprüft';
const first = (c: AppController) => (c.getSnapshot().state as AppState).mandates[0] as Mandate;

describe('edit form model', () => {
  const m = mandate({ riskGroupId: null, idStatus: 'leer', lastCheckOn: null });
  it('formOf and patchOf: an untouched form is an empty patch, only differing fields are in the patch', () => {
    const f = formOf(m);
    expect(patchOf(m, f)).toEqual({});
    expect(
      patchOf(m, {
        ...f,
        riskGroupId: 'M-01',
        isPep: true,
        lastCheckOn: '2026-11-01',
        firstRequestOn: '',
      }),
    ).toEqual({ riskGroupId: 'M-01', isPep: true, lastCheckOn: '2026-11-01' });
    // clearing a date and the group turns them into null
    const full = mandate();
    expect(patchOf(full, { ...formOf(full), riskGroupId: '', lastCheckOn: '' })).toEqual({
      riskGroupId: null,
      lastCheckOn: null,
    });
  });

  it('statusChoices: the current status first, then only the allowed steps (gekuendigt only for an inactive mandate)', () => {
    expect(statusChoices({ idStatus: 'leer', active: true })).toEqual([
      'leer',
      'unvollstaendig',
      'vollstaendig',
    ]);
    expect(statusChoices({ idStatus: 'eskalation', active: true })).not.toContain('gekuendigt');
    expect(statusChoices({ idStatus: 'eskalation', active: false })).toContain('gekuendigt');
  });

  it('previewOf: nothing changed, the effect, a refusal with its code, a changed mandate = stale-state', () => {
    const s = stateOf([m]);
    expect(previewOf(s, m, formOf(m), TODAY)).toEqual({ kind: 'none' });
    const ok1 = previewOf(
      s,
      m,
      { ...formOf(m), riskGroupId: 'H-01', idStatus: 'vollstaendig', lastCheckOn: TODAY },
      TODAY,
    );
    expect(ok1.kind).toBe('ok');
    if (ok1.kind === 'ok') {
      expect(ok1.edit.effects.nextReview.after).toBe('2027-11-29');
      expect(ok1.edit.effects.riskClass.after).toBe('hoch');
    }
    expect(previewOf(s, m, { ...formOf(m), idStatus: 'vollstaendig' }, TODAY)).toEqual({
      kind: 'error',
      reason: 'bad-status',
    });
    expect(
      previewOf(s, m, { ...formOf(m), lastCheckOn: '2026-12-01', idStatus: 'vollstaendig' }, TODAY),
    ).toEqual({ kind: 'error', reason: 'bad-date' });
    const moved = stateOf([{ ...m, isPep: true }]);
    expect(previewOf(moved, m, { ...formOf(m), riskGroupId: 'M-01' }, TODAY)).toEqual({
      kind: 'error',
      reason: 'stale-state',
    });
    expect(previewOf(stateOf([]), m, formOf(m), TODAY)).toEqual({
      kind: 'error',
      reason: 'unknown-mandate',
    });
  });

  it('canSave needs a change, a good preview, a reason and no running save', () => {
    const s = stateOf([m]);
    const p = previewOf(s, m, { ...formOf(m), riskGroupId: 'M-01' }, TODAY);
    expect(canSave(p, REASON, false)).toBe(true);
    expect(canSave(p, 'ab', false)).toBe(false);
    expect(canSave(p, REASON, true)).toBe(false);
    expect(canSave({ kind: 'none' }, REASON, false)).toBe(false);
    expect(canSave({ kind: 'error', reason: 'bad-date' }, REASON, false)).toBe(false);
    expect(reasonOk('  ab  ')).toBe(false);
    expect(reasonOk('abc')).toBe(true);
  });
});

describe('saveEdit through the one central save', () => {
  it('saves, the controller state and the stored state agree, the log has the entry', async () => {
    const m = mandate({ riskGroupId: null, idStatus: 'leer', lastCheckOn: null });
    const { c, store } = await appWith([m]);
    const r = value(await saveEdit(c, first(c), { riskGroupId: 'H-01', isPep: true }, REASON));
    expect(r.edit.effects.riskClass.after).toBe('hoch');
    expect(r.info.generation).toBe(2);
    const st = c.getSnapshot().state as AppState;
    expect(st.mandates[0]).toMatchObject({ riskGroupId: 'H-01', isPep: true });
    const loaded = value(await loadState(store));
    expect(loaded?.state.mandates).toEqual(st.mandates);
    expect(value(auditRecordOf(st.logs[0]!))).toMatchObject({ mandateId: '10001', reason: REASON });
  });

  it('a refusal (reason, rule) saves nothing and leaves the tab usable (not the stale screen)', async () => {
    const { c } = await appWith([mandate({ idStatus: 'leer', lastCheckOn: null })]);
    const gen = c.getSnapshot().state?.generation;
    const r = await saveEdit(c, first(c), { idStatus: 'vollstaendig' }, REASON);
    expect(r).toEqual({ ok: false, reason: 'bad-status' });
    expect(await saveEdit(c, first(c), { isPep: true }, 'x')).toEqual({
      ok: false,
      reason: 'bad-edit-reason',
    });
    expect(c.getSnapshot().phase).toBe('ready');
    expect(c.getSnapshot().state?.generation).toBe(gen);
  });

  it('stale: the mandate changed since the form was opened -> stale-state, nothing saved, no stale screen', async () => {
    const { c } = await appWith([mandate()]);
    const base = first(c);
    value(await saveEdit(c, base, { isPep: true }, REASON)); // another edit in between
    const gen = c.getSnapshot().state?.generation;
    const r = await saveEdit(c, base, { riskGroupId: 'H-01' }, REASON);
    expect(r).toEqual({ ok: false, reason: 'stale-state' });
    expect(c.getSnapshot().state?.generation).toBe(gen);
    expect(c.getSnapshot().phase).toBe('ready');
    // a mandate that vanished
    const gone = await saveEdit(c, mandate({ id: '404' }), { isPep: true }, REASON);
    expect(gone).toEqual({ ok: false, reason: 'unknown-mandate' });
  });

  it('two saves in a row run one after the other on the current state', async () => {
    const { c } = await appWith([mandate({ id: 'a' }), mandate({ id: 'b' })]);
    const [a, b] = (c.getSnapshot().state as AppState).mandates as [Mandate, Mandate];
    const [r1, r2] = await Promise.all([
      saveEdit(c, a, { isPep: true }, REASON),
      saveEdit(c, b, { isPep: true }, REASON),
    ]);
    expect(r1.ok && r2.ok).toBe(true);
    const st = c.getSnapshot().state as AppState;
    expect(st.mandates.map((x) => x.isPep)).toEqual([true, true]);
    expect(st.logs).toHaveLength(2);
  });
});

describe('quick actions', () => {
  it('quickStates: what each action would do today, or why not', () => {
    const s = stateOf([mandate({ idStatus: 'leer', lastCheckOn: null, riskGroupId: null })]);
    const q = quickStates(s, '10001', TODAY);
    expect(q.map((x) => x.kind)).toEqual([...QUICK_KINDS]);
    expect(q.map((x) => x.available)).toEqual([true, true, false]);
    expect(q[2]).toEqual({ kind: 'reviewed', available: false, why: 'bad-status' });
    const done = stateOf([mandate({ lastCheckOn: TODAY })]);
    const d = quickStates(done, '10001', TODAY);
    expect(d[0]).toEqual({ kind: 'identified', available: false, why: 'already' });
    expect(d[1]).toEqual({ kind: 'firstRequest', available: false, why: 'bad-status' });
    expect(d[2]).toEqual({ kind: 'reviewed', available: false, why: 'already' });
  });

  it('saveQuick: identified today with the pre-filled reason; a second click is stale (no change)', async () => {
    const { c } = await appWith([
      mandate({
        idStatus: 'unvollstaendig',
        lastCheckOn: null,
        firstRequestOn: '2026-10-01',
        riskGroupId: 'M-01',
      }),
    ]);
    const base = first(c);
    const r = value(await saveQuick(c, 'identified', base, EDIT_UI.quick.identified!.reason));
    expect(r.edit.effects.dunning).toEqual({ before: 'eskalation', after: 'keine' });
    expect(first(c)).toMatchObject({ idStatus: 'vollstaendig', lastCheckOn: TODAY });
    expect(await saveQuick(c, 'identified', base, REASON)).toEqual({
      ok: false,
      reason: 'stale-state',
    });
    // already reviewed today (the identification set the date): no change is not saved as a second entry
    expect(await saveQuick(c, 'reviewed', first(c), REASON)).toEqual({
      ok: false,
      reason: 'stale-state',
    });
    expect((c.getSnapshot().state as AppState).logs).toHaveLength(1);
  });

  it('the default reasons are usable reasons', () => {
    for (const k of QUICK_KINDS) expect(reasonOk(EDIT_UI.quick[k]!.reason)).toBe(true);
  });
});

describe('risk groups flow', () => {
  const m = [
    mandate({ id: '1', riskGroupId: 'M-01' }),
    mandate({ id: '2', riskGroupId: 'M-01' }),
    mandate({ id: '3', riskGroupId: null }),
  ];
  it('groupRows: every group with the numbers that use it', () => {
    const rows = groupRows(stateOf(m));
    expect(rows).toHaveLength(DEFAULT_RISK_GROUPS.length);
    expect(rows.find((r) => r.group.id === 'M-01')?.ids).toEqual(['1', '2']);
    expect(rows.find((r) => r.group.id === 'H-01')?.ids).toEqual([]);
  });

  it('listAfter: new, edit, remove', () => {
    const g = DEFAULT_RISK_GROUPS;
    expect(listAfter(g, { kind: 'new', id: 'X-01', name: 'n', riskClass: 'hoch' }).at(-1)).toEqual({
      id: 'X-01',
      name: 'n',
      riskClass: 'hoch',
    });
    expect(listAfter(g, { kind: 'edit', id: 'N-01', name: 'neu', riskClass: 'hoch' })[0]).toEqual({
      id: 'N-01',
      name: 'neu',
      riskClass: 'hoch',
    });
    expect(listAfter(g, { kind: 'remove', id: 'N-01' }).some((x) => x.id === 'N-01')).toBe(false);
    expect(g).toHaveLength(DEFAULT_RISK_GROUPS.length);
  });

  it('previewGroups: none, the affected mandates, the refusals with their numbers', () => {
    const s = stateOf(m);
    expect(
      previewGroups(
        s,
        {
          kind: 'edit',
          id: 'M-01',
          name: DEFAULT_RISK_GROUPS.find((g) => g.id === 'M-01')!.name,
          riskClass: 'normal',
        },
        TODAY,
      ),
    ).toEqual({ kind: 'none' });
    const p = previewGroups(
      s,
      { kind: 'edit', id: 'M-01', name: 'Handel', riskClass: 'hoch' },
      TODAY,
    );
    expect(p.kind).toBe('ok');
    if (p.kind === 'ok') expect(p.edit.affectedMandates.map((a) => a.id)).toEqual(['1', '2']);
    const rm = previewGroups(s, { kind: 'remove', id: 'M-01' }, TODAY);
    expect(rm).toMatchObject({
      kind: 'error',
      reason: 'group-in-use',
      inUse: [{ groupId: 'M-01', mandateIds: ['1', '2'] }],
    });
    expect(
      previewGroups(s, { kind: 'new', id: 'x1', name: 'n', riskClass: 'hoch' }, TODAY),
    ).toMatchObject({ kind: 'error', reason: 'bad-risk-group' });
    expect(newIdLooksRight('X-01')).toBe(true);
    expect(newIdLooksRight('x-01')).toBe(false);
  });

  it('saveGroups: saves through the one save; an import (changed mandates) in between = stale-state', async () => {
    const { c, store } = await appWith(m);
    const base = c.getSnapshot().state as AppState;
    const r = value(
      await saveGroups(
        c,
        base,
        { kind: 'edit', id: 'M-01', name: 'Handel', riskClass: 'hoch' },
        REASON,
      ),
    );
    expect(r.edit.affectedMandates).toHaveLength(2);
    const now = c.getSnapshot().state as AppState;
    expect(now.riskGroups.find((g) => g.id === 'M-01')).toEqual({
      id: 'M-01',
      name: 'Handel',
      riskClass: 'hoch',
    });
    expect(value(await loadState(store))?.state.riskGroups).toEqual(now.riskGroups);
    // the preview was made from `base`; the groups changed since: stale
    expect(
      await saveGroups(
        c,
        base,
        { kind: 'new', id: 'X-01', name: 'n', riskClass: 'normal' },
        REASON,
      ),
    ).toEqual({ ok: false, reason: 'stale-state' });
    // mandates changed since the preview: stale
    const base2 = c.getSnapshot().state as AppState;
    value(await saveEdit(c, first(c), { isPep: true }, REASON));
    expect(
      await saveGroups(
        c,
        base2,
        { kind: 'new', id: 'X-01', name: 'n', riskClass: 'normal' },
        REASON,
      ),
    ).toEqual({ ok: false, reason: 'stale-state' });
    // a refusal comes through as its code
    const base3 = c.getSnapshot().state as AppState;
    expect(await saveGroups(c, base3, { kind: 'remove', id: 'M-01' }, REASON)).toEqual({
      ok: false,
      reason: 'group-in-use',
    });
    expect(
      await saveGroups(c, base3, { kind: 'new', id: 'X-01', name: 'n', riskClass: 'normal' }, 'x'),
    ).toEqual({ ok: false, reason: 'bad-edit-reason' });
    expect(c.getSnapshot().phase).toBe('ready');
  });
});

describe('the list shows what editing makes possible (view model)', () => {
  it('an edited mandate gets class, review date and the flags; an identified one no dunning any more (correction)', () => {
    const s0 = stateOf([
      mandate({
        idStatus: 'unvollstaendig',
        lastCheckOn: null,
        firstRequestOn: '2026-10-01',
        riskGroupId: null,
      }),
    ]);
    expect(mandateRows(s0, TODAY)[0]?.dunning).toBe('eskalation');
    const s1 = value(
      editMandate(
        s0,
        '10001',
        { idStatus: 'vollstaendig', lastCheckOn: '2024-12-01', riskGroupId: 'M-01' },
        TODAY,
        REASON,
      ),
    ).state;
    const row = mandateRows(s1, TODAY)[0]!;
    expect(row.dunning).toBe('keine');
    expect(row.riskClass).toBe('normal');
    expect(row.nextReview).toBe('2026-12-01');
    expect(row.dueFlag).toBe('faellig');
    expect(mandateRows(s1, '2026-12-02')[0]?.dueFlag).toBe('ueberfaellig');
  });

  it('the detail lists the mandate-edit entries of that number, with the record', () => {
    const s0 = stateOf([mandate({ id: '1' }), mandate({ id: '2' })]);
    const s1 = value(editMandate(s0, '2', { isPep: true }, TODAY, REASON)).state;
    expect(mandateDetail(s1, '1', TODAY)?.log).toEqual([]);
    const log = mandateDetail(s1, '2', TODAY)!.log;
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({
      kind: 'mandate-edit',
      record: { mandateId: '2', reason: REASON },
    });
  });
});

describe('texts', () => {
  const CODES: Reason[] = [
    'field-not-editable',
    'bad-transition',
    'bad-edit-reason',
    'bad-risk-group',
    'group-in-use',
    'duplicate-id',
    'unknown-risk-group',
    'bad-status',
    'bad-date',
    'bad-risk-reason',
    'unknown-mandate',
    'too-large',
    'stale-state',
  ];
  it('every code the edit functions give has an own, non-empty German text; every other code falls back to a text', () => {
    for (const r of CODES) expect(EDIT_REASON_TEXTS[r], r).toBeTruthy();
    for (const r of Object.keys(IMPORT_REASON_TEXTS) as Reason[])
      expect(editErrorText(r).length).toBeGreaterThan(5);
  });

  it('notes: every note code of the logic has a text', async () => {
    const { EDIT_NOTE_CODES } = await import('../src/logic/index.ts');
    for (const n of EDIT_NOTE_CODES) expect(EDIT_UI.notes[n], n).toBeTruthy();
  });

  it('the risk groups page is in the navigation', () => {
    expect(NAV_TEXTS.pages.risikogruppen).toBe('Risikogruppen');
    expect(RISK_UI.removeBlocked(2, '1, 2')).toContain('2 Mandaten');
    expect(formatDateDe('2026-11-29')).toBe('29.11.2026');
  });
});
