import {
  AUDIT_LISTS,
  MAX_AUDIT_LOG,
  MAX_AUDIT_LOG_JSON,
  appendAuditLog,
  auditExceptions,
  auditKey,
  auditRecordOf,
  auditReport,
  auditReportFileName,
  auditsOf,
  closeAudit,
  emptyAppState,
  inAuditPeriod,
  mandatesFingerprint,
  missingReasons,
  rotateAuditLog,
  type AppState,
  type AuditExceptions,
  type Mandate,
} from '../src/logic/index.ts';
import { mandate } from './helpers.ts';
import { TODAY, rng, value } from './storeHelpers.ts';

const stateOf = (mandates: Mandate[], extra: Partial<AppState> = {}): AppState => ({
  ...emptyAppState(TODAY),
  mandates,
  ...extra,
});
const exc = (s: AppState, stichtag = TODAY): AuditExceptions =>
  auditExceptions(s.mandates, stichtag, s.riskGroups);
const reasonsFor = (
  e: AuditExceptions,
  text = 'Bewusst offen gelassen',
): Record<string, string> => {
  const r: Record<string, string> = {};
  for (const l of AUDIT_LISTS) for (const m of e[l]) r[auditKey(l, m.id)] = text;
  return r;
};
const bad = (): Mandate[] => [
  mandate({ id: 'u', riskGroupId: null }), // unclassified
  mandate({ id: 'e', idStatus: 'leer', lastCheckOn: null }), // unidentified
  mandate({ id: 's', idStatus: 'unvollstaendig', lastCheckOn: null, firstRequestOn: '2026-10-01' }),
  mandate({ id: 'o', lastCheckOn: '2024-01-01' }), // overdue
  mandate({ id: 'x', riskGroupId: 'GIBTSNICHT' }), // invalid
  mandate({ id: 'fine', lastCheckOn: '2026-05-01' }),
];

describe('inAuditPeriod', () => {
  it('1 to 30 November only (a proposal)', () => {
    expect(inAuditPeriod('2026-10-31')).toBe(false);
    expect(inAuditPeriod('2026-11-01')).toBe(true);
    expect(inAuditPeriod('2026-11-30')).toBe(true);
    expect(inAuditPeriod('2026-12-01')).toBe(false);
    expect(inAuditPeriod('kaputt')).toBe(false);
  });
});

describe('closeAudit: empty lists', () => {
  it('closes without reasons, entry holds the numbers and the checksum; clean only with mandates and no issues', () => {
    const s = stateOf([mandate({ lastCheckOn: '2026-05-01' })]);
    const c = value(closeAudit(s, TODAY, exc(s), {}, TODAY));
    expect(c.clean).toBe(true);
    expect(c.entries).toHaveLength(1);
    expect(c.entries[0]?.kind).toBe('audit-closed');
    expect(c.state.logs).toHaveLength(1);
    expect(s.logs).toHaveLength(0); // the stored state is not touched
    const rec = value(auditRecordOf(c.entries[0]!)) as Record<string, unknown>;
    expect(rec.fingerprint).toBe(mandatesFingerprint(s.mandates));
    expect(rec.counts).toEqual({
      unclassified: 0,
      unidentified: 0,
      stalled: 0,
      overdue: 0,
      invalid: 0,
    });
    expect(rec.stichtag).toBe(TODAY);
  });
  it('an empty stand is never "clean"; open findings make it not clean', () => {
    const e = stateOf([]);
    expect(value(closeAudit(e, TODAY, exc(e), {}, TODAY)).clean).toBe(false);
    const i = stateOf([mandate({ lastCheckOn: '2026-05-01' })], {
      issues: [{ id: 'z', kind: 'doppelt', since: TODAY, lastSeen: TODAY, text: 't' }],
    });
    const c = value(closeAudit(i, TODAY, exc(i), {}, TODAY));
    expect(c.clean).toBe(false);
    expect(c.openIssues).toBe(1);
  });
});

describe('closeAudit: exceptions', () => {
  const s = stateOf(bad());
  const e = exc(s);
  it('the five lists are filled as intended', () => {
    expect(e.unclassified.map((m) => m.id)).toEqual(['u']);
    expect(e.unidentified.map((m) => m.id)).toEqual(['e']);
    expect(e.stalled.map((m) => m.id)).toEqual(['s']);
    expect(e.overdue.map((m) => m.id)).toEqual(['o']);
    expect(e.invalid.map((m) => m.id)).toEqual(['x']);
  });
  it('without reasons: refused, nothing written', () => {
    const r = closeAudit(s, TODAY, e, {}, TODAY);
    expect(r).toEqual({ ok: false, reason: 'bad-edit-reason' });
    expect(missingReasons(e, {})).toHaveLength(5);
  });
  it('one missing or too short reason: refused', () => {
    const { [auditKey('overdue', 'o')]: _gone, ...r } = reasonsFor(e);
    expect(_gone).toBeDefined();
    expect(closeAudit(s, TODAY, e, r, TODAY)).toEqual({ ok: false, reason: 'bad-edit-reason' });
    r[auditKey('overdue', 'o')] = 'ab';
    expect(closeAudit(s, TODAY, e, r, TODAY)).toEqual({ ok: false, reason: 'bad-edit-reason' });
    r[auditKey('overdue', 'o')] = '..';
    expect(missingReasons(e, r)).toEqual([{ list: 'overdue', id: 'o' }]);
  });
  it('a reason for the list does not count for the same mandate in another list', () => {
    const m = mandate({ id: 'both', riskGroupId: null, idStatus: 'leer', lastCheckOn: null });
    const st = stateOf([m]);
    const ex = exc(st);
    expect(ex.unclassified).toHaveLength(1);
    expect(ex.unidentified).toHaveLength(1);
    const r = { [auditKey('unclassified', 'both')]: 'Gruppe folgt' };
    expect(closeAudit(st, TODAY, ex, r, TODAY)).toEqual({ ok: false, reason: 'bad-edit-reason' });
  });
  it('with every reason: closed, not clean, exceptions with reasons in the entry, round trip', () => {
    const c = value(closeAudit(s, TODAY, e, reasonsFor(e, '  Mandant ist informiert  '), TODAY));
    expect(c.clean).toBe(false);
    expect(c.exceptions).toHaveLength(5);
    expect(c.exceptions[0]?.reason).toBe('Mandant ist informiert');
    const back = auditsOf(c.state.logs);
    expect(back.unreadable).toBe(0);
    const a = back.audits[0]!;
    expect(a.complete).toBe(true);
    expect(a.exceptions).toEqual(c.exceptions);
    expect(a.counts).toEqual({
      unclassified: 1,
      unidentified: 1,
      stalled: 1,
      overdue: 1,
      invalid: 1,
    });
    expect(a.reasonedCount).toBe(5);
    expect(a.closedOn).toBe(TODAY);
    expect(a.clean).toBe(false);
  });
  it('is deterministic and does not change its input; a second run is a second entry', () => {
    const before = JSON.stringify(s);
    const r = reasonsFor(e);
    const a = value(closeAudit(s, TODAY, e, r, TODAY));
    const b = value(closeAudit(s, TODAY, e, r, TODAY));
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(JSON.stringify(s)).toBe(before);
    const again = value(closeAudit(a.state, TODAY, exc(a.state), r, TODAY));
    expect(again.state.logs).toHaveLength(2);
    expect(auditsOf(again.state.logs).audits).toHaveLength(2);
    expect(again.state.logs[0]).toEqual(a.state.logs[0]); // the closed one is untouched
  });
  it('lists that differ from the ones shown: stale-state; later stand too', () => {
    const r = reasonsFor(e);
    const changed = stateOf([...bad(), mandate({ id: 'new', riskGroupId: null })]);
    expect(closeAudit(changed, TODAY, e, r, TODAY)).toEqual({ ok: false, reason: 'stale-state' });
  });
  it('bad dates and shapes', () => {
    expect(closeAudit(s, '2026-13-01', e, {}, TODAY)).toEqual({ ok: false, reason: 'bad-date' });
    expect(closeAudit(s, '2026-12-01', e, {}, TODAY)).toEqual({ ok: false, reason: 'bad-date' });
    expect(closeAudit(s, TODAY, e, {}, 'x')).toEqual({ ok: false, reason: 'bad-date' });
    expect(closeAudit(null as never, TODAY, e, {}, TODAY).ok).toBe(false);
    expect(closeAudit(s, TODAY, null as never, {}, TODAY).ok).toBe(false);
  });
  it('a reference date before today uses that day for the rules', () => {
    const st = stateOf([mandate({ id: 'p', lastCheckOn: '2024-12-01' })]); // review 2026-12-01
    expect(exc(st, '2026-11-30').overdue).toHaveLength(0);
    expect(exc(st, '2026-12-02').overdue).toHaveLength(1);
    // round 29: a past reference date needs the explicit confirmation
    const c = value(
      closeAudit(st, '2026-11-30', exc(st, '2026-11-30'), {}, '2026-12-02', {
        acknowledgePast: true,
      }),
    );
    expect(c.stichtag).toBe('2026-11-30');
    expect(c.clean).toBe(true);
    expect(c.pastStichtag).toBe(true);
  });
  it('a reason with a __proto__ key does not leak', () => {
    const r = JSON.parse('{"__proto__": {"x": "yyyyy"}}') as Record<string, string>;
    expect(missingReasons(e, r)).toHaveLength(5);
  });
});

describe('closeAudit: log limits and many exceptions', () => {
  it('a full log refuses with too-large and applies nothing', () => {
    const filler = Array.from({ length: MAX_AUDIT_LOG }, () => ({
      at: TODAY,
      kind: 'x',
      text: 't',
    }));
    const s = stateOf([mandate({ lastCheckOn: '2026-05-01' })], { logs: filler });
    expect(closeAudit(s, TODAY, exc(s), {}, TODAY)).toEqual({ ok: false, reason: 'too-large' });
    expect(s.logs).toHaveLength(MAX_AUDIT_LOG);
  });
  it('many exceptions are split over continuation entries and read back in full, all or nothing', () => {
    const ms = Array.from({ length: 400 }, (_, i) =>
      mandate({ id: `n${i}`, riskGroupId: null, lastCheckOn: '2026-05-01' }),
    );
    const s = stateOf(ms);
    const e = exc(s);
    const c = value(
      closeAudit(s, TODAY, e, reasonsFor(e, 'Einstufung folgt nach Risikoanalyse'), TODAY),
    );
    expect(c.entries.length).toBeGreaterThan(1);
    expect(c.entries[0]?.kind).toBe('audit-closed');
    for (const x of c.entries.slice(1)) {
      expect(x.kind).toBe('audit-exceptions');
      expect((x.data?.json as string).length).toBeLessThanOrEqual(MAX_AUDIT_LOG_JSON);
    }
    const [a] = auditsOf(c.state.logs).audits;
    expect(a?.complete).toBe(true);
    expect(a?.exceptions).toHaveLength(400);
    expect(a?.exceptions.map((x) => x.id)).toEqual(ms.map((m) => m.id));
    // rotation that archives the main entry leaves orphan parts that are not shown as an audit
    const rot = value(rotateAuditLog(c.state.logs, c.entries.length - 1));
    expect(auditsOf(rot.logs).audits).toHaveLength(0);
    // a lost continuation makes the audit incomplete, never silently complete
    const cut = c.state.logs.slice(0, 1);
    expect(auditsOf(cut).audits[0]?.complete).toBe(false);
  });
  it('one reason that cannot fit an entry: too-large, nothing applied', () => {
    const id = 'x'.repeat(MAX_AUDIT_LOG_JSON);
    const s = stateOf([mandate({ id, riskGroupId: null, lastCheckOn: '2026-05-01' })]);
    const e = exc(s);
    expect(closeAudit(s, TODAY, e, reasonsFor(e), TODAY)).toEqual({
      ok: false,
      reason: 'too-large',
    });
  });
  it('an unreadable audit entry is counted, not skipped silently', () => {
    const logs = value(
      appendAuditLog([], { at: TODAY, kind: 'audit-closed', text: 't', data: { json: '{"a":1}' } }),
    );
    expect(auditsOf(logs)).toEqual({ audits: [], unreadable: 1 });
  });
});

describe('auditReport', () => {
  const s = stateOf(bad(), {
    issues: [
      { id: 'o', kind: 'verschwunden', since: '2026-11-01', lastSeen: '2026-11-02', text: 'weg' },
    ],
  });
  it('lists, numbers, issues, settings, notice; deterministic; file name', () => {
    const r = value(auditReport(s, TODAY));
    expect(r.fileName).toBe('gwg-audit-2026-11-29.gwg.json');
    expect(auditReportFileName('2026-11-30')).toBe('gwg-audit-2026-11-30.gwg.json');
    const d = JSON.parse(r.json);
    expect(d.format).toBe('gwg-audit-report');
    expect(d.notice).toContain('UNVERSCHLÜSSELT');
    expect(d.counts).toEqual({
      unclassified: 1,
      unidentified: 1,
      stalled: 1,
      overdue: 1,
      invalid: 1,
    });
    expect(d.lists.overdue).toEqual([{ id: 'o', name: 'Muster GmbH' }]);
    expect(d.openIssues).toHaveLength(1);
    expect(d.clean).toBe(false);
    expect(d.settings.dunningStepsDays).toEqual({ erinnerung: 14, androhung: 28, eskalation: 42 });
    expect(d.settings.note).toContain('Startvorschlag');
    expect(value(auditReport(s, TODAY)).json).toBe(r.json);
  });
  it('contains the audits already closed for this reference date only', () => {
    const e = exc(s);
    const c = value(closeAudit(s, TODAY, e, reasonsFor(e), TODAY));
    expect(JSON.parse(value(auditReport(c.state, TODAY)).json).closedAudits).toHaveLength(1);
    expect(JSON.parse(value(auditReport(c.state, '2026-11-28')).json).closedAudits).toHaveLength(0);
  });
  it('clean only with no lists, no issues, mandates', () => {
    const ok = stateOf([mandate({ lastCheckOn: '2026-05-01' })]);
    expect(JSON.parse(value(auditReport(ok, TODAY)).json).clean).toBe(true);
    expect(JSON.parse(value(auditReport(stateOf([]), TODAY)).json).clean).toBe(false);
  });
  it('invalid input', () => {
    expect(auditReport(s, 'nope')).toEqual({ ok: false, reason: 'bad-date' });
    expect(auditReport(null as never, TODAY).ok).toBe(false);
  });
});

describe('closeAudit fuzz', () => {
  it('3000 random stands: refused without reasons, ok with reasons, entry reads back identically', () => {
    const rnd = rng(23);
    const pick = <T>(a: readonly T[]): T => a[Math.floor(rnd() * a.length)] as T;
    for (let i = 0; i < 3000; i++) {
      const ms: Mandate[] = [];
      for (let j = 0; j < Math.floor(rnd() * 7); j++)
        ms.push(
          mandate({
            id: `f${j}`,
            active: rnd() < 0.8,
            idStatus: pick(['leer', 'unvollstaendig', 'vollstaendig', 'eskalation']),
            riskGroupId: pick([null, 'M-01', 'H-01', 'ZZ']),
            lastCheckOn:
              rnd() < 0.7
                ? `20${20 + Math.floor(rnd() * 7)}-0${1 + Math.floor(rnd() * 9)}-15`
                : null,
            firstRequestOn: rnd() < 0.5 ? '2026-09-01' : null,
          }),
        );
      const s = stateOf(ms);
      const e = exc(s);
      const total = AUDIT_LISTS.reduce((n, l) => n + e[l].length, 0);
      const without = closeAudit(s, TODAY, e, {}, TODAY);
      expect(without.ok).toBe(total === 0);
      const c = value(closeAudit(s, TODAY, e, reasonsFor(e), TODAY));
      expect(c.exceptions).toHaveLength(total);
      const [a] = auditsOf(c.state.logs).audits;
      expect(a?.exceptions).toEqual(c.exceptions);
      expect(a?.complete).toBe(true);
    }
  });
});
