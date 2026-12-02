import { createElement, type ReactElement } from 'react';
import { renderToString } from 'react-dom/server';
import {
  MemoryStore,
  addDays,
  auditExceptions,
  ok,
  type AppState,
  type Mandate,
  type Result,
} from '../src/logic/index.ts';
import { PageView } from '../src/ui/Pages.tsx';
import { ControllerContext } from '../src/ui/state/context.ts';
import { AppController, type StoreOpening } from '../src/ui/state/controller.ts';
import {
  auditView,
  closeStatus,
  fillReasons,
  previousAudits,
  saveAudit,
} from '../src/ui/viewmodel/auditFlow.ts';
import { saveQuick } from '../src/ui/viewmodel/editFlow.ts';
import { taskList } from '../src/ui/viewmodel/taskList.ts';
import { AUDIT_UI, BUILT_PAGES, NAV_TEXTS, PLACEHOLDER_TEXTS, TASK_UI } from '../src/ui/texts.ts';
import { PAGES } from '../src/ui/navTree.ts';
import { mandate } from './helpers.ts';
import { TODAY, value } from './storeHelpers.ts';

const html = (e: ReactElement) =>
  renderToString(e)
    .replace(/<!-- -->/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&#x27;/g, "'");
const open = (store: MemoryStore) => (): Promise<Result<StoreOpening>> =>
  Promise.resolve(ok({ store, swept: 0 }));

async function appWith(mandates: Mandate[], today = TODAY) {
  const store = new MemoryStore();
  const c = new AppController(open(store), () => today);
  await c.start();
  value(await c.commit((s) => ({ ...s, mandates })));
  return c;
}
const st = (c: AppController) => c.getSnapshot().state as AppState;
const render = (c: AppController, page: string) =>
  html(createElement(ControllerContext.Provider, { value: c }, createElement(PageView, { page })));

const MS = [
  mandate({ id: '1', name: 'Alt GmbH', lastCheckOn: '2024-11-01' }), // review overdue
  mandate({ id: '2', name: 'Neu GmbH', riskGroupId: null, idStatus: 'leer', lastCheckOn: null }),
  mandate({
    id: '3',
    name: 'Mahn GmbH',
    idStatus: 'unvollstaendig',
    lastCheckOn: null,
    firstRequestOn: addDays(TODAY, -30),
  }),
];

describe('navigation', () => {
  it('Aufgaben and Jahresaudit are built pages, no placeholder', () => {
    expect(BUILT_PAGES).toContain('aufgaben');
    expect(BUILT_PAGES).toContain('audit');
    expect('aufgaben' in PLACEHOLDER_TEXTS).toBe(false);
    expect('audit' in PLACEHOLDER_TEXTS).toBe(false);
    expect(PAGES.aufgaben?.planned).toBeUndefined();
    expect(PAGES.audit?.planned).toBeUndefined();
  });
});

describe('page "Aufgaben"', () => {
  it('empty store says so; nothing sent; numbers marked as proposal', async () => {
    const c = await appWith([]);
    const out = render(c, 'aufgaben');
    expect(out).toContain(TASK_UI.noMandatesTitle);
    expect(out).toContain('gwg versendet nichts');
    expect(out).toContain('Startvorschlag der Kanzlei, keine gesetzliche Vorgabe');
    expect(out).toContain('14/28/42');
    expect(out).toContain('36/24/12');
    expect(out).toContain('höchstens 30 Tage');
    expect(out).not.toContain('Noch nicht gebaut');
  });
  it('shows tasks with text (not colour only): overdue review, missing identification, Mahnung', async () => {
    const out = render(await appWith(MS), 'aufgaben');
    expect(out).toContain('Periodische Prüfung · 1 · Alt GmbH');
    expect(out).toContain('ÜBERFÄLLIG seit');
    expect(out).toContain('Identifizierung fehlt · 2 · Neu GmbH');
    expect(out).toContain('Mahnen · 3 · Mahn GmbH');
    expect(out).toContain('Stufe Mahnung seit 2 Tagen');
    expect(out).toContain('Nicht eingestuft: 1');
  });
  it('no tasks with mandates: honest "nothing due" text, not "all fine"', async () => {
    const out = render(await appWith([mandate({ lastCheckOn: '2026-05-01' })]), 'aufgaben');
    // round 34: with mandates and no sanctions list the only task is "Sanktionsabgleich fällig"
    expect(out).toContain('Sanktionsabgleich fällig');
    expect(out).not.toContain(TASK_UI.emptyTitle);
  });
});

describe('quick action from a task leaves the task list', () => {
  it('"Prüfung erledigt" makes the review task disappear and logs it', async () => {
    const c = await appWith([MS[0] as Mandate]);
    const before = value(taskList(st(c), TODAY)).tasks.filter((t) => t.kind === 'review');
    expect(before).toHaveLength(1);
    value(
      await saveQuick(
        c,
        'reviewed',
        st(c).mandates[0] as Mandate,
        'Periodische Prüfung durchgeführt',
      ),
    );
    expect(value(taskList(st(c), TODAY)).tasks.filter((t) => t.kind !== 'sanctions')).toHaveLength(
      0,
    );
    expect(st(c).logs.at(-1)?.kind).toBe('mandate-edit');
  });
  it('"Erste Anforderung heute" turns "Identifizierung fehlt" into a waiting mandate and later into dunning', async () => {
    const c = await appWith([MS[1] as Mandate]);
    value(
      await saveQuick(
        c,
        'firstRequest',
        st(c).mandates[0] as Mandate,
        'Erste Anforderung versendet',
      ),
    );
    const kinds = (d: string) =>
      value(taskList(st(c), d))
        .tasks.map((t) => t.kind)
        .filter((k) => k !== 'sanctions');
    expect(kinds(TODAY)).toEqual(['incomplete', 'unclassified']);
    expect(kinds(addDays(TODAY, 14))).toContain('remind');
    expect(kinds(addDays(TODAY, 28))).toContain('warn');
    expect(kinds(addDays(TODAY, 42))).toContain('escalate');
  });
});

const bad = (): Mandate[] => [
  mandate({ id: 'u', riskGroupId: null }),
  mandate({ id: 'o', lastCheckOn: '2024-01-01' }),
  mandate({ id: 'ok', lastCheckOn: '2026-05-01' }),
];

describe('audit flow', () => {
  it('view: counts, clean only when lists are empty and no issues', async () => {
    const c = await appWith(bad());
    const v = value(auditView(st(c), TODAY, TODAY));
    expect(v.counts).toEqual({
      unclassified: 1,
      unidentified: 0,
      stalled: 0,
      overdue: 1,
      invalid: 0,
    });
    expect(v.total).toBe(2);
    expect(v.clean).toBe(false);
    expect(v.inPeriod).toBe(true);
    expect(auditView(st(c), '2026-12-01', TODAY)).toEqual({ ok: false, reason: 'bad-date' });
    const good = await appWith([mandate({ lastCheckOn: '2026-05-01' })]);
    expect(value(auditView(st(good), TODAY, TODAY)).clean).toBe(true);
    const empty = await appWith([]);
    expect(value(auditView(st(empty), TODAY, TODAY)).clean).toBe(false);
    expect(closeStatus(value(auditView(st(empty), TODAY, TODAY)), {}).canClose).toBe(false);
  });
  it('close needs every reason; fill helper only fills empty fields; save writes one entry', async () => {
    const c = await appWith(bad());
    const v = value(auditView(st(c), TODAY, TODAY));
    expect(closeStatus(v, {})).toEqual({ missing: 2, canClose: false });
    let reasons = fillReasons(v, 'overdue', 'Prüfung folgt', {});
    reasons = fillReasons(v, 'overdue', 'anderer Text', reasons);
    expect(reasons).toEqual({ 'overdue|o': 'Prüfung folgt' });
    expect(closeStatus(v, reasons).missing).toBe(1);
    expect((await saveAudit(c, TODAY, v.exceptions, reasons)).ok).toBe(false);
    expect(st(c).logs).toHaveLength(0);
    reasons = fillReasons(v, 'unclassified', 'Einstufung folgt', reasons);
    expect(closeStatus(v, reasons)).toEqual({ missing: 0, canClose: true });
    const saved = value(await saveAudit(c, TODAY, v.exceptions, reasons));
    expect(saved.close.exceptions).toHaveLength(2);
    expect(st(c).logs.map((l) => l.kind)).toEqual(['audit-closed']);
    const earlier = previousAudits(st(c));
    expect(earlier.audits).toHaveLength(1);
    expect(earlier.audits[0]?.reasonedCount).toBe(2);
  });
  it('stale: the stand changed after the lists were shown -> nothing saved', async () => {
    const c = await appWith(bad());
    const v = value(auditView(st(c), TODAY, TODAY));
    const reasons = { 'overdue|o': 'Prüfung folgt', 'unclassified|u': 'Einstufung folgt' };
    await c.commit((s) => ({
      ...s,
      mandates: [...s.mandates, mandate({ id: 'n', riskGroupId: null })],
    }));
    const r = await saveAudit(c, TODAY, v.exceptions, reasons);
    expect(r).toEqual({ ok: false, reason: 'stale-state' });
    expect(st(c).logs).toHaveLength(0);
    expect(c.getSnapshot().phase).toBe('ready'); // not the stale screen
    expect(auditExceptions(st(c).mandates, TODAY).unclassified).toHaveLength(2);
  });
});

describe('page "Jahresaudit"', () => {
  it('shows the period hint as a proposal, the lists, the counts, "nicht alles in Ordnung" and the export warning', async () => {
    const out = render(await appWith(bad()), 'audit');
    expect(out).toContain('Startvorschlag');
    expect(out).toContain('erzwingt ihn nicht');
    expect(out).toContain(AUDIT_UI.notCleanTitle);
    expect(out).not.toContain(AUDIT_UI.cleanTitle);
    expect(out).toContain('Prüfung überfällig (1)');
    expect(out).toContain('Es fehlen noch 2 Begründungen');
    expect(out).toContain('UNVERSCHLÜSSELT');
    expect(out).toContain('gwg-audit-2026-11-29.gwg.json');
    expect(out).toContain(AUDIT_UI.earlierNone);
    expect(out).toMatch(
      /data-testid="audit-close"[^>]*disabled|disabled=""[^>]*data-testid="audit-close"/,
    );
  });
  it('clean stand says "in order" only for empty lists; no mandates is never "in order"', async () => {
    const clean = render(await appWith([mandate({ lastCheckOn: '2026-05-01' })]), 'audit');
    expect(clean).toContain(AUDIT_UI.cleanTitle);
    expect(clean).toContain('kein Nachweis, dass die Daten selbst stimmen');
    const none = render(await appWith([]), 'audit');
    expect(none).toContain(AUDIT_UI.noMandatesTitle);
    expect(none).not.toContain(AUDIT_UI.cleanTitle);
  });
  it('invalid records and open issues give the explicit warning', async () => {
    const c = await appWith([mandate({ id: 'x', lastCheckOn: '2027-01-01' })]);
    await c.commit((s) => ({
      ...s,
      issues: [{ id: 'q', kind: 'doppelt', since: TODAY, lastSeen: TODAY, text: 't' }],
    }));
    const out = render(c, 'audit');
    expect(out).toContain(AUDIT_UI.invalidWarn);
    expect(out).toContain(AUDIT_UI.issuesWarn);
    expect(out).toContain('Offene Fälle aus Importabgleichen: 1');
  });
  it('earlier audits are listed with date, numbers and the count of reasoned exceptions', async () => {
    const c = await appWith(bad());
    const v = value(auditView(st(c), TODAY, TODAY));
    value(
      await saveAudit(c, TODAY, v.exceptions, {
        'overdue|o': 'Prüfung folgt',
        'unclassified|u': 'Einstufung folgt',
      }),
    );
    const out = render(c, 'audit');
    expect(out).toContain('Audit vom 29.11.2026 (Stichtag 29.11.2026)');
    expect(out).toContain('Ausnahmen begründet: 2');
    expect(out).toContain('mit Ausnahmen oder offenen Fällen');
    expect(NAV_TEXTS.pages.audit).toBe('Jahresaudit');
  });
});
