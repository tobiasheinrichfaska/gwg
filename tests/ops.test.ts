import { AUDIT_CHECKLIST_IDS, DEFAULT_RISK_GROUPS } from '../src/logic/config.ts';
import type { AppData, Person, SanctionCheck } from '../src/logic/model.ts';
import {
  classify,
  closeAudit,
  deleteDueMandate,
  endMandate,
  reactivate,
  recordCheck,
  recordFirstRequest,
  removePerson,
  setIdStatus,
  setAuditTick,
  setPep,
  terminateRelationship,
  upsertMandate,
  upsertPerson,
} from '../src/logic/ops.ts';
import { mandate } from './helpers.ts';

const NOW = '2026-11-28T09:30:00Z';

function data(over: Partial<AppData> = {}): AppData {
  return {
    version: 1,
    mandates: [mandate()],
    persons: [],
    groups: [...DEFAULT_RISK_GROUPS],
    sanctionChecks: [],
    log: [],
    auditsClosed: {},
    auditTicks: { '2026': [...AUDIT_CHECKLIST_IDS] },
    ...over,
  };
}

const person = (over: Partial<Person> = {}): Person => ({
  id: '10001-1',
  mandateId: '10001',
  role: 'gesellschafter',
  lastName: 'Beispiel',
  firstName: 'Erika',
  birth: '1980',
  birthPlace: '',
  nationality: 'DE',
  ...over,
});

const check = (over: Partial<SanctionCheck> = {}): SanctionCheck => ({
  personId: '10001-1',
  checkedOn: '2026-11-01',
  listDate: null,
  entryId: 'E1',
  entryName: 'X',
  similarity: 0.9,
  result: 'gelb',
  decision: 'offen',
  reason: '',
  ...over,
});

function val<T>(r: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!r.ok) throw new Error(r.reason);
  return r.value;
}

describe('mandate ops', () => {
  it('upsertMandate inserts, replaces, validates and logs', () => {
    const d = data();
    const added = val(upsertMandate(d, mandate({ id: '10002' }), NOW));
    expect(added.mandates).toHaveLength(2);
    expect(added.log).toEqual([
      { at: NOW, mandateId: '10002', kind: 'mandate', text: 'Mandat angelegt' },
    ]);
    const changed = val(upsertMandate(added, mandate({ name: 'Neu' }), NOW));
    expect(changed.mandates[0]?.name).toBe('Neu');
    expect(changed.log).toHaveLength(2);
    expect(upsertMandate(d, mandate({ legalForm: 'x' }), NOW)).toEqual({
      ok: false,
      reason: 'unknown-legal-form',
    });
    expect(d.mandates).toHaveLength(1);
    expect(d.log).toHaveLength(0);
  });

  it('setIdStatus changes status; vollstaendig needs lastCheckOn; unknown id fails', () => {
    const d = data({ mandates: [mandate({ idStatus: 'leer', lastCheckOn: null })] });
    const r = val(setIdStatus(d, '10001', 'unvollstaendig', NOW));
    expect(r.mandates[0]?.idStatus).toBe('unvollstaendig');
    expect(r.log[0]).toMatchObject({ kind: 'status', mandateId: '10001' });
    expect(setIdStatus(d, '10001', 'vollstaendig', NOW)).toEqual({
      ok: false,
      reason: 'bad-status',
    });
    expect(setIdStatus(d, '99', 'leer', NOW)).toEqual({ ok: false, reason: 'bad-id' });
    expect(d.mandates[0]?.idStatus).toBe('leer');
  });

  it('recordFirstRequest moves leer to unvollstaendig and refuses vollstaendig', () => {
    const d = data({ mandates: [mandate({ idStatus: 'leer', lastCheckOn: null })] });
    const r = val(recordFirstRequest(d, '10001', '2026-11-20', NOW));
    expect(r.mandates[0]).toMatchObject({
      idStatus: 'unvollstaendig',
      firstRequestOn: '2026-11-20',
    });
    expect(r.log[0]?.kind).toBe('request');
    expect(recordFirstRequest(data(), '10001', '2026-11-20', NOW)).toEqual({
      ok: false,
      reason: 'bad-status',
    });
    expect(recordFirstRequest(d, '10001', 'nope', NOW)).toEqual({ ok: false, reason: 'bad-date' });
    expect(d.mandates[0]?.firstRequestOn).toBeNull();
  });

  it('recordCheck completes identification and clears the dunning clock', () => {
    const d = data({
      mandates: [
        mandate({ idStatus: 'eskalation', firstRequestOn: '2026-09-01', lastCheckOn: null }),
      ],
    });
    const r = val(recordCheck(d, '10001', '2026-11-28', NOW));
    expect(r.mandates[0]).toMatchObject({
      idStatus: 'vollstaendig',
      lastCheckOn: '2026-11-28',
      firstRequestOn: null,
    });
    expect(r.log[0]?.kind).toBe('check');
    expect(recordCheck(d, '10001', '2026-13-01', NOW)).toEqual({ ok: false, reason: 'bad-date' });
    expect(recordCheck(d, '5', '2026-11-28', NOW)).toEqual({ ok: false, reason: 'bad-id' });
  });

  it('classify requires a reason when deviating from the suggestion', () => {
    const d = data({ mandates: [mandate({ riskGroupId: null })] });
    expect(classify(d, '10001', 'N-01', ' ', 'M-01', NOW)).toEqual({
      ok: false,
      reason: 'bad-risk-reason',
    });
    const same = val(classify(d, '10001', 'M-01', '', 'M-01', NOW));
    expect(same.mandates[0]?.riskGroupId).toBe('M-01');
    const none = val(classify(d, '10001', 'M-01', '', null, NOW));
    expect(none.log[0]?.kind).toBe('classify');
    const dev = val(classify(d, '10001', 'H-01', ' Bargeld ', 'M-01', NOW));
    expect(dev.mandates[0]).toMatchObject({ riskGroupId: 'H-01', riskReason: 'Bargeld' });
    expect(classify(d, '10001', 'ZZ', 'x', null, NOW)).toEqual({
      ok: false,
      reason: 'unknown-risk-group',
    });
  });

  it('setPep, endMandate and reactivate', () => {
    const d = data();
    expect(val(setPep(d, '10001', true, NOW)).mandates[0]?.isPep).toBe(true);
    const ended = val(endMandate(d, '10001', '2026-06-30', NOW));
    expect(ended.mandates[0]).toMatchObject({ active: false, endedOn: '2026-06-30' });
    expect(ended.log[0]?.kind).toBe('end');
    const back = val(reactivate(ended, '10001', NOW));
    expect(back.mandates[0]).toMatchObject({ active: true, endedOn: null });
    expect(back.log).toHaveLength(2);
    expect(endMandate(d, '10001', 'x', NOW)).toEqual({ ok: false, reason: 'bad-date' });
    expect(setPep(d, '7', true, NOW)).toEqual({ ok: false, reason: 'bad-id' });
    expect(d.mandates[0]?.active).toBe(true);
  });

  it('terminateRelationship only from eskalation', () => {
    const esc = data({ mandates: [mandate({ idStatus: 'eskalation' })] });
    expect(val(terminateRelationship(esc, '10001', NOW)).mandates[0]?.idStatus).toBe('gekuendigt');
    expect(terminateRelationship(data(), '10001', NOW)).toEqual({
      ok: false,
      reason: 'bad-status',
    });
    expect(terminateRelationship(esc, '9', NOW)).toEqual({ ok: false, reason: 'bad-id' });
  });
});

describe('person ops', () => {
  it('upsertPerson needs an existing mandate', () => {
    const d = data();
    const r = val(upsertPerson(d, person(), NOW));
    expect(r.persons).toHaveLength(1);
    expect(r.log[0]).toMatchObject({ kind: 'person', mandateId: '10001' });
    const r2 = val(upsertPerson(r, person({ firstName: 'Anna' }), NOW));
    expect(r2.persons).toHaveLength(1);
    expect(r2.persons[0]?.firstName).toBe('Anna');
    expect(upsertPerson(d, person({ mandateId: '404' }), NOW)).toEqual({
      ok: false,
      reason: 'bad-person',
    });
    expect(upsertPerson(d, person({ lastName: ' ' }), NOW)).toEqual({
      ok: false,
      reason: 'bad-person',
    });
    expect(d.persons).toHaveLength(0);
  });

  it('log text carries no personal names', () => {
    const r = val(upsertPerson(data(), person(), NOW));
    expect(r.log[0]?.text).not.toContain('Beispiel');
  });

  it('removePerson drops the person and screening results', () => {
    const d = data({ persons: [person()], sanctionChecks: [check()] });
    const r = val(removePerson(d, '10001-1', NOW));
    expect(r.persons).toHaveLength(0);
    expect(r.sanctionChecks).toHaveLength(0);
    expect(r.log[0]?.mandateId).toBe('10001');
    expect(removePerson(d, 'nope', NOW)).toEqual({ ok: false, reason: 'bad-person' });
    expect(d.persons).toHaveLength(1);
  });
});

describe('deleteDueMandate', () => {
  const ended = () =>
    data({
      mandates: [
        mandate({ active: false, endedOn: '2020-06-30' }),
        mandate({ id: '10002', name: 'Andere' }),
      ],
      persons: [person(), person({ id: '10002-1', mandateId: '10002' })],
      sanctionChecks: [check(), check({ personId: '10002-1' })],
    });

  it('deletes mandate, persons and checks once retention is due and keeps the log', () => {
    const r = val(deleteDueMandate(ended(), '10001', '2026-01-01', NOW));
    expect(r.mandates.map((m) => m.id)).toEqual(['10002']);
    expect(r.persons.map((p) => p.id)).toEqual(['10002-1']);
    expect(r.sanctionChecks.map((c) => c.personId)).toEqual(['10002-1']);
    expect(r.log[0]).toMatchObject({ kind: 'delete', mandateId: '10001' });
  });

  it('refuses before the due day, for active mandates and unknown ids', () => {
    expect(deleteDueMandate(ended(), '10001', '2025-12-31', NOW)).toEqual({
      ok: false,
      reason: 'bad-end',
    });
    expect(deleteDueMandate(ended(), '10002', '2030-01-01', NOW)).toEqual({
      ok: false,
      reason: 'bad-end',
    });
    expect(deleteDueMandate(ended(), '1', '2030-01-01', NOW)).toEqual({
      ok: false,
      reason: 'bad-id',
    });
  });
});

describe('setAuditTick and the checklist', () => {
  it('ticks, unticks, logs and does not mutate', () => {
    const d = data({ auditTicks: {} });
    const a = val(setAuditTick(d, '2026', 'regelwerk', true, NOW));
    expect(a.auditTicks).toEqual({ '2026': ['regelwerk'] });
    expect(a.log.at(-1)).toMatchObject({ kind: 'audit-tick', mandateId: null });
    expect(d.auditTicks).toEqual({});
    const b = val(setAuditTick(a, '2026', 'regelwerk', false, NOW));
    expect(b.auditTicks).toEqual({ '2026': [] });
    expect(val(setAuditTick(a, '2026', 'regelwerk', true, NOW)).auditTicks).toEqual({
      '2026': ['regelwerk'],
    });
  });

  it('refuses unknown items, bad years and closed years', () => {
    expect(setAuditTick(data(), '2026', 'nope', true, NOW)).toEqual({
      ok: false,
      reason: 'bad-status',
    });
    expect(setAuditTick(data(), '26', 'export', true, NOW)).toEqual({
      ok: false,
      reason: 'bad-date',
    });
    const closed = data({ auditsClosed: { '2026': '2026-11-28' } });
    expect(setAuditTick(closed, '2026', 'export', false, NOW)).toEqual({
      ok: false,
      reason: 'bad-status',
    });
  });

  it('closeAudit needs every item ticked', () => {
    const partial = data({ auditTicks: { '2026': ['regelwerk'] } });
    expect(closeAudit(partial, '2026', '2026-11-28', NOW)).toEqual({
      ok: false,
      reason: 'bad-status',
    });
    expect(closeAudit(data({ auditTicks: {} }), '2026', '2026-11-28', NOW)).toEqual({
      ok: false,
      reason: 'bad-status',
    });
  });
});

describe('closeAudit', () => {
  it('closes a clean audit and logs it without a mandate', () => {
    const d = data();
    const r = val(closeAudit(d, '2026', '2026-11-28', NOW));
    expect(r.auditsClosed).toEqual({ '2026': '2026-11-28' });
    expect(r.log[0]).toMatchObject({ kind: 'audit-close', mandateId: null });
    expect(d.auditsClosed).toEqual({});
  });

  it('refuses with exceptions or open yellow/red checks, accepts decided ones', () => {
    const exc = data({ mandates: [mandate({ riskGroupId: null })] });
    expect(closeAudit(exc, '2026', '2026-11-28', NOW)).toEqual({ ok: false, reason: 'bad-status' });
    const open = data({ persons: [person()], sanctionChecks: [check()] });
    expect(closeAudit(open, '2026', '2026-11-28', NOW)).toEqual({
      ok: false,
      reason: 'bad-status',
    });
    const decided = data({
      persons: [person()],
      sanctionChecks: [check({ decision: 'ausgeschlossen', reason: 'anderer Geburtsort' })],
    });
    expect(closeAudit(decided, '2026', '2026-11-28', NOW).ok).toBe(true);
    expect(closeAudit(data(), '26', '2026-11-28', NOW)).toEqual({ ok: false, reason: 'bad-date' });
  });
});
