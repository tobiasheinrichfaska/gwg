// Round 29 (browser audit findings): task list and audit may not drift apart, the retention note, a reference date in the past,
// reasons with invisible/bidi characters, drafts of the audit page. Invented data only.
import {
  AUDIT_LISTS,
  MAX_AUDIT_LOG,
  MemoryStore,
  addDays,
  auditExceptions,
  auditRecordOf,
  auditReport,
  auditsOf,
  checkEditReason,
  closeAudit,
  editMandate,
  emptyAppState,
  markRetentionHandled,
  ok,
  retentionDueFrom,
  retentionHandledKeys,
  type AppState,
  type AuditExceptions,
  type Mandate,
  type Result,
} from '../src/logic/index.ts';
import { AppController, type StoreOpening } from '../src/ui/state/controller.ts';
import { saveRetentionHandled } from '../src/ui/viewmodel/editFlow.ts';
import { auditView, invalidWhy, saveAudit } from '../src/ui/viewmodel/auditFlow.ts';
import { mandateDetail } from '../src/ui/viewmodel/mandateList.ts';
import { quickKindsFor, taskList, type Task } from '../src/ui/viewmodel/taskList.ts';
import { taskMainLine } from '../src/ui/taskText.ts';
import { TASK_UI } from '../src/ui/texts.ts';
import { clearDrafts, draftCount, getDraft, hasDrafts, setDraft } from '../src/ui/drafts.ts';
import { mandate } from './helpers.ts';
import { TODAY, rng, value } from './storeHelpers.ts';

const stateOf = (mandates: Mandate[], extra: Partial<AppState> = {}): AppState => ({
  ...emptyAppState(TODAY),
  mandates,
  ...extra,
});
const tasksOf = (s: AppState, today = TODAY): Task[] =>
  value(taskList(s, today)).tasks.filter((t) => t.kind !== 'sanctions');
const reasonsFor = (e: AuditExceptions, text = 'Bewusst offen gelassen') => {
  const r: Record<string, string> = {};
  for (const l of AUDIT_LISTS) for (const m of e[l]) r[`${l}|${m.id}`] = text;
  return r;
};

/* ------------------------------------------------------------------ (1) + (7) task list and audit agree */

describe('finding 1: a step back to "leer" gives no review task', () => {
  const back = mandate({ id: 'z', idStatus: 'leer', lastCheckOn: '2024-01-01' }); // overdue date stays, status is back
  it('no review task, the audit lists the mandate only under "leer", and there is a task for that', () => {
    const s = stateOf([back]);
    expect(tasksOf(s).map((t) => t.kind)).toEqual(['id-missing']);
    const e = auditExceptions(s.mandates, TODAY, s.riskGroups);
    expect(e.unidentified).toHaveLength(1);
    expect(e.overdue).toHaveLength(0);
  });
  it('a step back from "vollstaendig" through editMandate drops the review task', () => {
    const s = stateOf([mandate({ id: 'z', lastCheckOn: '2024-01-01' })]);
    expect(tasksOf(s).map((t) => t.kind)).toEqual(['review']);
    const e = value(editMandate(s, 'z', { idStatus: 'leer' }, TODAY, 'Rückschritt geprüft'));
    expect(tasksOf(e.state).map((t) => t.kind)).toEqual(['id-missing']);
  });
  it('an unvollstaendig mandate with an old last check has no review task either', () => {
    const m = mandate({
      id: 'u',
      idStatus: 'unvollstaendig',
      firstRequestOn: addDays(TODAY, -3),
      lastCheckOn: '2024-01-01',
    });
    expect(tasksOf(stateOf([m])).map((t) => t.kind)).toEqual(['incomplete']);
  });
});

describe('finding 7: "unvollstaendig"/"eskalation" without a dunning stage has a task', () => {
  it('first request 4 days ago: kind "incomplete", open, with the day count and the next step', () => {
    const m = mandate({
      id: 'u',
      idStatus: 'unvollstaendig',
      lastCheckOn: null,
      firstRequestOn: addDays(TODAY, -4),
    });
    const [t] = tasksOf(stateOf([m]));
    expect(t?.kind).toBe('incomplete');
    expect(t?.urgency).toBe('offen');
    expect(t?.sinceFirstRequest).toBe(4);
    expect(t?.nextStage).toEqual({ stage: 'erinnerung', inDays: 10 });
    expect(taskMainLine(t as Task)).toBe(TASK_UI.incomplete);
    expect(quickKindsFor('incomplete')).toEqual(['identified']);
  });
  it('status "eskalation" with a young first request is a task too; at the dunning step it is the dunning task only', () => {
    const e = mandate({
      id: 'e',
      idStatus: 'eskalation',
      lastCheckOn: null,
      firstRequestOn: addDays(TODAY, -2),
    });
    expect(tasksOf(stateOf([e])).map((t) => t.kind)).toEqual(['incomplete']);
    const late = { ...e, firstRequestOn: addDays(TODAY, -15) };
    expect(tasksOf(stateOf([late])).map((t) => t.kind)).toEqual(['remind']);
  });
});

describe('task list and audit lists agree (fuzz, 5000 mandates)', () => {
  const STATUS = ['leer', 'unvollstaendig', 'eskalation', 'vollstaendig'] as const;
  const GROUPS = [null, 'N-01', 'M-01', 'H-01', 'GIBTSNICHT'] as const;
  function random(rnd: () => number, i: number): Mandate {
    const pick = <T>(a: readonly T[]): T => a[Math.floor(rnd() * a.length)] as T;
    const date = (): string | null =>
      rnd() < 0.3 ? null : addDays(TODAY, -Math.floor(rnd() * 1500) + 40);
    return mandate({
      id: `m${i}`,
      idStatus: pick(STATUS),
      riskGroupId: pick(GROUPS),
      isPep: rnd() < 0.1,
      firstRequestOn: date(),
      lastCheckOn: date(),
    });
  }
  it('every exception of every list has a matching task; every review/dunning task fits the audit rule', () => {
    const rnd = rng(2911);
    const ms = Array.from({ length: 5000 }, (_, i) => random(rnd, i));
    const s = stateOf(ms);
    const e = auditExceptions(ms, TODAY, s.riskGroups);
    const byId = new Map<string, Set<string>>();
    const urgency = new Map<string, string>();
    for (const t of tasksOf(s)) {
      if (!byId.has(t.id)) byId.set(t.id, new Set());
      byId.get(t.id)?.add(t.kind);
      urgency.set(`${t.kind}|${t.id}`, t.urgency);
    }
    const kinds = (id: string) => byId.get(id) ?? new Set<string>();
    const inList = (k: keyof AuditExceptions) => new Set(e[k].map((m) => m.id));
    const lists = {
      unclassified: inList('unclassified'),
      unidentified: inList('unidentified'),
      stalled: inList('stalled'),
      overdue: inList('overdue'),
      invalid: inList('invalid'),
    };
    for (const m of e.unclassified) expect(kinds(m.id).has('unclassified')).toBe(true);
    for (const m of e.unidentified) expect(kinds(m.id).has('id-missing')).toBe(true);
    for (const m of e.invalid) expect(kinds(m.id).has('invalid')).toBe(true);
    for (const m of e.overdue) {
      expect(kinds(m.id).has('review')).toBe(true);
      expect(urgency.get(`review|${m.id}`)).toBe('ueberfaellig');
    }
    for (const m of e.stalled)
      expect(
        ['escalate', 'warn', 'remind', 'id-missing', 'incomplete'].some((k) => kinds(m.id).has(k)),
      ).toBe(true);
    // the other direction
    let reviews = 0;
    for (const m of ms) {
      const k = kinds(m.id);
      if (k.has('review')) {
        reviews += 1;
        expect(m.idStatus).toBe('vollstaendig');
        expect(lists.invalid.has(m.id)).toBe(false);
        if (urgency.get(`review|${m.id}`) === 'ueberfaellig')
          expect(lists.overdue.has(m.id)).toBe(true);
        else expect(lists.overdue.has(m.id)).toBe(false); // "fällig" = within the window, not yet overdue
      }
      if (lists.overdue.has(m.id)) expect(k.has('review')).toBe(true);
      if (k.has('incomplete')) expect(lists.stalled.has(m.id)).toBe(true);
      if (k.has('escalate') || k.has('warn') || k.has('remind'))
        expect(lists.stalled.has(m.id) || lists.unidentified.has(m.id)).toBe(true);
    }
    expect(reviews).toBeGreaterThan(0);
    expect(e.stalled.length).toBeGreaterThan(0);
    expect(e.overdue.length).toBeGreaterThan(0);
  });
});

/* ------------------------------------------------------------------ (2) retention note */

describe('finding 2: markRetentionHandled', () => {
  const ended = mandate({ id: 'r', active: false, endedOn: '2020-06-30', idStatus: 'gekuendigt' });
  const due = '2026-01-01';
  const s = stateOf([ended]);
  it('the retention date of this fixture is reached and the task exists', () => {
    expect(retentionDueFrom('2020-06-30')).toBe(due);
    expect(tasksOf(s).map((t) => t.kind)).toEqual(['retention']);
  });
  it('writes ONE entry with number, end date, retention date, reason; the stored mandate stays', () => {
    const r = value(markRetentionHandled(s, 'r', TODAY, '  Daten in DATEV und Ablage gelöscht  '));
    expect(r.changed).toBe(true);
    expect(r.state.mandates).toBe(s.mandates);
    expect(r.state.logs).toHaveLength(1);
    expect(r.entry?.kind).toBe('retention-handled');
    expect(value(auditRecordOf(r.entry as never))).toEqual({
      mandateId: 'r',
      endedOn: '2020-06-30',
      retentionDue: due,
      handledOn: TODAY,
      reason: 'Daten in DATEV und Ablage gelöscht',
    });
    expect(s.logs).toHaveLength(0); // the stored state is not touched
    expect(retentionHandledKeys(r.state.logs).has(`r|${due}`)).toBe(true);
  });
  it('the task disappears; a changed end date brings it back; another number is not hidden', () => {
    const r = value(markRetentionHandled(s, 'r', TODAY, 'Löschung erledigt'));
    expect(tasksOf(r.state)).toHaveLength(0);
    const changed = {
      ...r.state,
      mandates: [
        { ...ended, endedOn: '2020-12-31' },
        { ...ended, id: 'other' },
      ],
    };
    // 2020-12-31 -> still 2026-01-01: the same retention date stays hidden, the other number appears
    expect(tasksOf(changed).map((t) => t.id)).toEqual(['other']);
    const moved = {
      ...r.state,
      mandates: [{ ...ended, endedOn: '2019-12-31' }], // retention 2025-01-01: a different date
    };
    expect(tasksOf(moved).map((t) => t.kind)).toEqual(['retention']);
  });
  it('the detail of the mandate shows the note in its log', () => {
    const r = value(markRetentionHandled(s, 'r', TODAY, 'Löschung erledigt'));
    const d = mandateDetail(r.state, 'r', TODAY);
    expect(d?.log.map((l) => l.kind)).toEqual(['retention-handled']);
  });
  it('a second note for the same number and date changes nothing', () => {
    const r = value(markRetentionHandled(s, 'r', TODAY, 'Löschung erledigt'));
    const again = value(markRetentionHandled(r.state, 'r', TODAY, 'Löschung erledigt'));
    expect(again.changed).toBe(false);
    expect(again.entry).toBeNull();
    expect(again.state).toBe(r.state);
  });
  it('refusals, in order', () => {
    const f = (st: unknown, id: unknown, today: unknown, reason: unknown) =>
      markRetentionHandled(st as AppState, id as string, today as string, reason as string);
    expect(f(null, 'r', TODAY, 'Löschung erledigt')).toEqual({ ok: false, reason: 'bad-response' });
    expect(f(s, 'r', 'x', 'Löschung erledigt')).toEqual({ ok: false, reason: 'bad-date' });
    expect(f(s, 'nope', TODAY, 'Löschung erledigt')).toEqual({
      ok: false,
      reason: 'unknown-mandate',
    });
    expect(f(s, 5, TODAY, 'Löschung erledigt')).toEqual({ ok: false, reason: 'bad-id' });
    expect(f(stateOf([ended, ended]), 'r', TODAY, 'Löschung erledigt')).toEqual({
      ok: false,
      reason: 'duplicate-id',
    });
    // active mandate, or no end date: no retention
    expect(f(stateOf([mandate({ id: 'r' })]), 'r', TODAY, 'Löschung erledigt')).toEqual({
      ok: false,
      reason: 'bad-end',
    });
    expect(f(stateOf([{ ...ended, endedOn: null }]), 'r', TODAY, 'Löschung erledigt')).toEqual({
      ok: false,
      reason: 'bad-end',
    });
    // not reached yet (due 2026-01-01: the day before is too early, the day itself is fine)
    expect(f(s, 'r', '2025-12-31', 'Löschung erledigt')).toEqual({
      ok: false,
      reason: 'retention-not-reached',
    });
    expect(f(s, 'r', due, 'Löschung erledigt').ok).toBe(true);
    // reason is mandatory
    for (const bad of ['', '  ', 'ab', '..', undefined, 5, 'x\u0000yz abc'])
      expect(f(s, 'r', TODAY, bad)).toEqual({ ok: false, reason: 'bad-edit-reason' });
  });
  it('a full log refuses with too-large and applies nothing', () => {
    const filler = Array.from({ length: MAX_AUDIT_LOG }, () => ({
      at: TODAY,
      kind: 'x',
      text: 't',
    }));
    const full = stateOf([ended], { logs: filler });
    expect(markRetentionHandled(full, 'r', TODAY, 'Löschung erledigt')).toEqual({
      ok: false,
      reason: 'too-large',
    });
    expect(full.logs).toHaveLength(MAX_AUDIT_LOG);
  });
  it('entries that are not a valid note hide nothing (wrong kind, other date, broken json)', () => {
    const mk = (json: string, kind = 'retention-handled') => ({
      at: TODAY,
      kind,
      text: 't',
      data: { json },
    });
    const logs = [
      mk(
        '{"mandateId":"r","endedOn":"2020-06-30","retentionDue":"2026-01-01","handledOn":"2026-11-29","reason":"abc"}',
        'other',
      ),
      mk('{"mandateId":"r","endedOn":"2020-06-30","retentionDue":"2027-01-01"}'), // date does not follow from the end date
      mk('{kaputt'),
      mk('[]'),
    ];
    expect(retentionHandledKeys(logs).size).toBe(0);
    expect(tasksOf(stateOf([ended], { logs })).map((t) => t.kind)).toEqual(['retention']);
  });
  it('index over the log is linear: 100 000 entries and 20 000 retention tasks', () => {
    const ms = Array.from({ length: 20000 }, (_, i) => ({ ...ended, id: `a${i}` }));
    const logs = Array.from({ length: 50000 }, (_, i) => ({
      at: TODAY,
      kind: 'mandate-edit',
      text: `t${i}`,
    }));
    const t0 = Date.now();
    expect(tasksOf(stateOf(ms, { logs }))).toHaveLength(20000);
    expect(Date.now() - t0).toBeLessThan(5000);
  });
});

describe('finding 2: saving the note through the controller', () => {
  const open = (store: MemoryStore) => (): Promise<Result<StoreOpening>> =>
    Promise.resolve(ok({ store, swept: 0 }));
  it('saveRetentionHandled stores the note; a second try answers stale-state', async () => {
    const c = new AppController(open(new MemoryStore()), () => TODAY);
    await c.start();
    value(
      await c.commit((st) => ({
        ...st,
        mandates: [
          mandate({ id: 'r', active: false, endedOn: '2020-06-30', idStatus: 'gekuendigt' }),
        ],
      })),
    );
    const r = value(await saveRetentionHandled(c, 'r', 'Daten außerhalb von gwg gelöscht'));
    expect(r.handled.changed).toBe(true);
    const st = c.getSnapshot().state as AppState;
    expect(tasksOf(st)).toHaveLength(0);
    expect(st.mandates).toHaveLength(1); // gwg never removes the mandate
    expect(await saveRetentionHandled(c, 'r', 'Daten außerhalb von gwg gelöscht')).toEqual({
      ok: false,
      reason: 'stale-state',
    });
    expect(await saveRetentionHandled(c, 'r', '')).toEqual({
      ok: false,
      reason: 'bad-edit-reason',
    });
  });
});

/* ------------------------------------------------------------------ (3) reference date in the past */

describe('finding 3: a reference date before today', () => {
  const past = '2019-06-01';
  // last check 2026-05-01 lies AFTER the reference date but before today: an orderly record
  const fine = mandate({ id: 'f', lastCheckOn: '2026-05-01' });
  const typo = mandate({ id: 't', lastCheckOn: '2052-05-01' });
  const s = stateOf([fine, typo]);
  it('dates between the reference date and today do not make a record invalid; dates after today do', () => {
    const old = auditExceptions(s.mandates, past, s.riskGroups); // old behaviour: both invalid
    expect(old.invalid.map((m) => m.id)).toEqual(['f', 't']);
    const e = auditExceptions(s.mandates, past, s.riskGroups, undefined, TODAY);
    expect(e.invalid.map((m) => m.id)).toEqual(['t']);
    expect(auditView(s, past, TODAY).ok).toBe(true);
    expect(value(auditView(s, past, TODAY)).exceptions.invalid.map((m) => m.id)).toEqual(['t']);
    expect(invalidWhy(s, typo, past, TODAY)).toEqual({ kind: 'future-date' });
    expect(invalidWhy(s, fine, past, TODAY).kind).not.toBe('future-date');
  });
  it('closeAudit needs the explicit confirmation; nothing is written without it', () => {
    const e = auditExceptions(s.mandates, past, s.riskGroups, undefined, TODAY);
    for (const options of [
      undefined,
      {},
      { acknowledgePast: false },
      { acknowledgePast: 'yes' as never },
    ])
      expect(closeAudit(s, past, e, reasonsFor(e), TODAY, options)).toEqual({
        ok: false,
        reason: 'needs-confirmation',
      });
    expect(s.logs).toHaveLength(0);
    // today as reference date needs no confirmation
    const e2 = auditExceptions(s.mandates, TODAY, s.riskGroups);
    expect(closeAudit(s, TODAY, e2, reasonsFor(e2), TODAY).ok).toBe(true);
  });
  it('the entry carries stichtag, computedOn and pastStichtag and reads back; export and earlier audits say so', () => {
    const e = auditExceptions(s.mandates, past, s.riskGroups, undefined, TODAY);
    const c = value(closeAudit(s, past, e, reasonsFor(e), TODAY, { acknowledgePast: true }));
    expect(c.pastStichtag).toBe(true);
    const rec = value(auditRecordOf(c.entries[0] as never)) as Record<string, unknown>;
    expect(rec).toMatchObject({
      stichtag: past,
      computedOn: TODAY,
      closedOn: TODAY,
      pastStichtag: true,
    });
    expect(c.entries[0]?.text).toContain(`gerechnet am ${TODAY}`);
    const [a] = auditsOf(c.state.logs).audits;
    expect(a).toMatchObject({ stichtag: past, computedOn: TODAY, pastStichtag: true });
    const rep = value(auditReport(c.state, past, TODAY));
    expect(rep.data).toMatchObject({ stichtag: past, computedOn: TODAY, pastStichtag: true });
    expect(rep.data.stichtagNote).toContain('nicht mit dem Stand am Stichtag');
    expect(rep.data.closedAudits[0]).toMatchObject({ computedOn: TODAY, pastStichtag: true });
    expect(rep.data.lists.invalid.map((m) => m.id)).toEqual(['t']);
    // an export without a day of computing is the old behaviour: no claim of a past stand
    const plain = value(auditReport(c.state, TODAY));
    expect(plain.data).toMatchObject({
      computedOn: TODAY,
      pastStichtag: false,
      stichtagNote: null,
    });
    expect(auditReport(c.state, TODAY, past)).toEqual({ ok: false, reason: 'bad-date' });
  });
  it('a today-audit entry says pastStichtag false; an old entry without the fields is derived', () => {
    const e = auditExceptions(s.mandates, TODAY, s.riskGroups);
    const c = value(closeAudit(s, TODAY, e, reasonsFor(e), TODAY));
    expect(auditsOf(c.state.logs).audits[0]).toMatchObject({
      computedOn: TODAY,
      pastStichtag: false,
    });
    const rec = value(auditRecordOf(c.entries[0] as never)) as Record<string, unknown>;
    delete rec.computedOn;
    delete rec.pastStichtag;
    rec.stichtag = '2026-11-01';
    const old = { ...(c.entries[0] as object), data: { json: JSON.stringify(rec) } } as never;
    expect(auditsOf([old]).audits[0]).toMatchObject({ computedOn: TODAY, pastStichtag: true });
  });
  it('saveAudit passes the confirmation on', async () => {
    const store = new MemoryStore();
    const c = new AppController(
      () => Promise.resolve(ok({ store, swept: 0 } as StoreOpening)),
      () => TODAY,
    );
    await c.start();
    value(await c.commit((st) => ({ ...st, mandates: [fine] })));
    const v = value(auditView(c.getSnapshot().state as AppState, past, TODAY));
    expect(v.pastStichtag).toBe(true);
    expect(await saveAudit(c, past, v.exceptions, {})).toEqual({
      ok: false,
      reason: 'needs-confirmation',
    });
    expect((await saveAudit(c, past, v.exceptions, {}, { acknowledgePast: true })).ok).toBe(true);
  });
});

/* ------------------------------------------------------------------ (8) reasons: invisible and bidi characters */

describe('finding 8: checkEditReason with invisible and bidi characters', () => {
  it('zero-width and other format characters are removed, not stored and not counted', () => {
    expect(value(checkEditReason('a​b​c'))).toBe('abc');
    expect(value(checkEditReason('​​Geprüft­﻿'))).toBe('Geprüft');
    expect(value(checkEditReason('ab‍⁠c'))).toBe('abc');
    // only invisible characters and too few letters
    expect(checkEditReason('​​​​​').ok).toBe(false);
    expect(checkEditReason('a​b​').ok).toBe(false);
  });
  it('bidi control characters are refused', () => {
    for (const c of ['‪', '‫', '‬', '‭', '‮', '⁦', '⁧', '⁨', '⁩', '‎', '‏', '؜'])
      expect(checkEditReason(`Geprüft${c}erledigt`)).toEqual({
        ok: false,
        reason: 'bad-edit-reason',
      });
    expect(checkEditReason('‮erledigt geprüft')).toEqual({ ok: false, reason: 'bad-edit-reason' });
  });
  it('C1 controls and line/paragraph separators are refused; ordinary text and umlauts pass', () => {
    for (const c of ['\u0085', '\u0090', ' ', ' '])
      expect(checkEditReason(`Geprüft${c}erledigt`).ok).toBe(false);
    expect(value(checkEditReason('Prüfung ÄÖÜ ß 2026, erledigt'))).toBe(
      'Prüfung ÄÖÜ ß 2026, erledigt',
    );
  });
  it('the same check guards edit, audit and retention reasons', () => {
    const s = stateOf([
      mandate({ id: 'a', riskGroupId: null }),
      mandate({ id: 'r', active: false, endedOn: '2020-06-30', idStatus: 'gekuendigt' }),
    ]);
    expect(editMandate(s, 'a', { riskGroupId: 'M-01' }, TODAY, 'Grund‮gnu')).toEqual({
      ok: false,
      reason: 'bad-edit-reason',
    });
    const e = auditExceptions(s.mandates, TODAY, s.riskGroups);
    expect(closeAudit(s, TODAY, e, reasonsFor(e, 'Grund‮gnu'), TODAY)).toEqual({
      ok: false,
      reason: 'bad-edit-reason',
    });
    expect(markRetentionHandled(s, 'r', TODAY, 'Grund‮gnu')).toEqual({
      ok: false,
      reason: 'bad-edit-reason',
    });
    // zero-width characters are cleaned in what the log stores
    const ok1 = value(editMandate(s, 'a', { riskGroupId: 'M-01' }, TODAY, 'Ein​gestuft'));
    expect((value(auditRecordOf(ok1.entry as never)) as { reason: string }).reason).toBe(
      'Eingestuft',
    );
    const c = value(closeAudit(s, TODAY, e, reasonsFor(e, 'Be​gründet'), TODAY));
    expect(c.exceptions.every((x) => x.reason === 'Begründet')).toBe(true);
  });
});

/* ------------------------------------------------------------------ (4) drafts */

describe('finding 4: drafts of the audit reasons', () => {
  afterEach(() => clearDrafts());
  it('are kept in the module, counted without blank ones, and cleared', () => {
    expect(hasDrafts()).toBe(false);
    setDraft({
      reasons: { 'overdue|1': '  ', 'overdue|2': 'noch offen' },
      stichtag: '2026-11-01',
      fill: '',
      pastAck: true,
    });
    expect(hasDrafts()).toBe(true);
    expect(draftCount()).toBe(1);
    expect(getDraft().stichtag).toBe('2026-11-01');
    clearDrafts();
    expect(hasDrafts()).toBe(false);
    expect(getDraft().reasons).toEqual({});
    expect(getDraft().pastAck).toBe(false);
  });
  it('a filled-in "same reason" text alone also counts as a draft', () => {
    setDraft({ reasons: {}, stichtag: null, fill: 'Einstufung folgt', pastAck: false });
    expect(hasDrafts()).toBe(true);
  });
  it('arms and removes a beforeunload warning while a draft exists', () => {
    const added: string[] = [];
    const removed: string[] = [];
    (globalThis as { window?: unknown }).window = {
      addEventListener: (t: string) => added.push(t),
      removeEventListener: (t: string) => removed.push(t),
    };
    try {
      setDraft({ reasons: { 'a|1': 'abc def' }, stichtag: null, fill: '', pastAck: false });
      setDraft({ reasons: { 'a|1': 'abc def ghi' }, stichtag: null, fill: '', pastAck: false });
      expect(added).toEqual(['beforeunload']); // armed once
      clearDrafts();
      expect(removed).toEqual(['beforeunload']);
    } finally {
      delete (globalThis as { window?: unknown }).window;
    }
  });
});
