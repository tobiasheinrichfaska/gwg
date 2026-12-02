import {
  LEGAL_FORMS,
  REVIEW_INTERVAL_MONTHS,
  auditExceptions,
  auditIsClean,
  checkMandate,
  checkTypeOf,
  dunningStage,
  effectiveRiskClass,
  needsRegisterLookup,
  nextReviewDate,
  retentionDueFrom,
} from '../src/logic/index.ts';
import type { RiskGroup } from '../src/logic/index.ts';
import { mandate } from './helpers.ts';

describe('legal forms', () => {
  it('maps every form to a check type', () => {
    for (const f of LEGAL_FORMS) expect(checkTypeOf(f.key)).toBe(f.checkType);
    expect(checkTypeOf('unbekannt')).toBeNull();
  });
  it('separates the registered sole trader and the eGbR from their plain cousins', () => {
    expect(checkTypeOf('einzelunternehmen')).toBe('A');
    expect(checkTypeOf('ek')).toBe('B');
    expect(checkTypeOf('egbr')).toBe('C');
  });
  it('gives a plain GbR type C but no register lookup', () => {
    expect(checkTypeOf('gbr')).toBe('C');
    expect(needsRegisterLookup('gbr')).toBe(false);
    expect(needsRegisterLookup('egbr')).toBe(true);
    expect(needsRegisterLookup('gmbh')).toBe(true);
    expect(needsRegisterLookup('ek')).toBe(true);
    expect(needsRegisterLookup('einzelunternehmen')).toBe(false);
    // fail closed (round 18): an unknown key (own form, typo) never skips the register lookup; was `false` before
    expect(needsRegisterLookup('unbekannt')).toBe(true);
  });
  it('classes eG, SE, GmbH & Co. KG and the non-registered association as type C (Tobias 2026-11-29)', () => {
    for (const k of ['eg', 'se', 'gmbh-co-kg', 'nicht-eingetragener-verein']) {
      expect(checkTypeOf(k)).toBe('C');
    }
    expect(needsRegisterLookup('eg')).toBe(true);
    expect(needsRegisterLookup('se')).toBe(true);
    expect(needsRegisterLookup('gmbh-co-kg')).toBe(true);
    expect(needsRegisterLookup('nicht-eingetragener-verein')).toBe(false);
    expect(needsRegisterLookup('verein')).toBe(true);
  });
  it('classes the silent partnership as type C without register lookup (confirmed by Tobias 2026-12-01)', () => {
    expect(checkTypeOf('stille-gesellschaft')).toBe('C');
    expect(needsRegisterLookup('stille-gesellschaft')).toBe(false);
  });
  it('has unique keys', () => {
    expect(new Set(LEGAL_FORMS.map((f) => f.key)).size).toBe(LEGAL_FORMS.length);
  });
});

describe('risk class and next review', () => {
  it('takes the class from the group', () => {
    expect(effectiveRiskClass(mandate({ riskGroupId: 'N-01' }))).toBe('niedrig');
    expect(effectiveRiskClass(mandate({ riskGroupId: 'H-01' }))).toBe('hoch');
    expect(effectiveRiskClass(mandate({ riskGroupId: null }))).toBeNull();
  });
  it('forces high risk for a PEP, whatever the group', () => {
    expect(effectiveRiskClass(mandate({ riskGroupId: 'N-01', isPep: true }))).toBe('hoch');
    expect(effectiveRiskClass(mandate({ riskGroupId: null, isPep: true }))).toBe('hoch');
  });
  it('rolls the interval from the last check', () => {
    expect(nextReviewDate(mandate({ riskGroupId: 'H-01', lastCheckOn: '2026-11-16' }))).toBe(
      '2027-11-16',
    );
    expect(nextReviewDate(mandate({ riskGroupId: 'M-01', lastCheckOn: '2026-11-16' }))).toBe(
      '2028-11-16',
    );
    expect(nextReviewDate(mandate({ riskGroupId: 'N-01', lastCheckOn: '2026-11-16' }))).toBe(
      '2029-11-16',
    );
    expect(REVIEW_INTERVAL_MONTHS).toEqual({ niedrig: 36, normal: 24, hoch: 12 });
  });
  it('a PEP shortens the interval', () => {
    expect(
      nextReviewDate(mandate({ riskGroupId: 'N-01', isPep: true, lastCheckOn: '2026-11-16' })),
    ).toBe('2027-11-16');
  });
  it('has no date without a check or a class', () => {
    expect(nextReviewDate(mandate({ lastCheckOn: null }))).toBeNull();
    expect(nextReviewDate(mandate({ riskGroupId: null }))).toBeNull();
  });
  it('has no date (no throw) for an invalid risk class or a result beyond the date range', () => {
    const bogus = [{ id: 'M-01', riskClass: 'bogus' }] as unknown as RiskGroup[];
    expect(nextReviewDate(mandate({ riskGroupId: 'M-01' }), bogus)).toBeNull();
    expect(nextReviewDate(mandate({ riskGroupId: 'M-01', lastCheckOn: '2199-12-31' }))).toBeNull();
  });
});

describe('dunning ladder', () => {
  const first = '2026-11-01';
  it('has no stage before day 14 or without a request', () => {
    expect(dunningStage(null, '2026-12-31')).toBe('keine');
    expect(dunningStage(first, '2026-11-01')).toBe('keine');
    expect(dunningStage(first, '2026-11-14')).toBe('keine');
  });
  it('steps at 14, 28 and 42 days', () => {
    expect(dunningStage(first, '2026-11-15')).toBe('erinnerung');
    expect(dunningStage(first, '2026-11-28')).toBe('erinnerung');
    expect(dunningStage(first, '2026-11-29')).toBe('androhung');
    expect(dunningStage(first, '2026-12-12')).toBe('androhung');
    expect(dunningStage(first, '2026-12-13')).toBe('eskalation');
    expect(dunningStage(first, '2027-06-01')).toBe('eskalation');
  });
});

describe('audit with broken group configuration', () => {
  it('puts mandates of an invalid or duplicate group into invalid instead of throwing', () => {
    const bogus = [{ id: 'M-01', riskClass: 'bogus' }] as unknown as RiskGroup[];
    expect(checkMandate(mandate(), bogus)).toMatchObject({
      ok: false,
      reason: 'unknown-risk-group',
    });
    const m = mandate({ id: '1' });
    expect(auditExceptions([m], '2030-01-01', bogus).invalid).toEqual([m]);
    const dup = [
      { id: 'M-01', riskClass: 'normal' },
      { id: 'M-01', riskClass: 'hoch' },
    ] as unknown as RiskGroup[];
    expect(auditExceptions([m], '2030-01-01', dup).invalid).toEqual([m]);
  });
});

describe('retention', () => {
  it('is 5 years after the end of the calendar year of the end', () => {
    expect(retentionDueFrom('2026-05-14')).toBe('2032-01-01');
    expect(retentionDueFrom('2026-12-31')).toBe('2032-01-01');
    expect(retentionDueFrom('2027-01-01')).toBe('2033-01-01');
  });
  it('is unknown without an end date', () => {
    expect(retentionDueFrom(null)).toBeNull();
  });
  it('is unknown (never NaN) for an invalid date', () => {
    expect(retentionDueFrom('gestern')).toBeNull();
    expect(retentionDueFrom('2026-02-30')).toBeNull();
  });
  it('is unknown when the result leaves the valid date range', () => {
    expect(retentionDueFrom('2200-05-01')).toBeNull();
  });
});

describe('checkMandate', () => {
  it('accepts a sound mandate', () => {
    expect(checkMandate(mandate()).ok).toBe(true);
  });
  const reason = (over: Parameters<typeof mandate>[0]) => {
    const r = checkMandate(mandate(over));
    return r.ok ? 'ok' : r.reason;
  };
  it('refuses each defect with its code', () => {
    expect(reason({ id: ' ' })).toBe('bad-id');
    expect(reason({ name: '' })).toBe('bad-id');
    expect(reason({ legalForm: 'x' })).toBe('unknown-legal-form');
    expect(reason({ riskGroupId: 'Z-99' })).toBe('unknown-risk-group');
    expect(reason({ lastCheckOn: '2026-02-30' })).toBe('bad-date');
    expect(reason({ firstRequestOn: 'gestern' })).toBe('bad-date');
    expect(reason({ riskReason: 'a\nb' })).toBe('bad-risk-reason');
    expect(reason({ riskReason: 'x'.repeat(501) })).toBe('bad-risk-reason');
    expect(reason({ idStatus: 'vollstaendig', lastCheckOn: null })).toBe('bad-status');
    expect(reason({ active: true, endedOn: '2026-05-01' })).toBe('bad-end');
    expect(reason({ idStatus: 'gekuendigt', active: true })).toBe('bad-status');
    expect(reason({ idStatus: 'foo' as never })).toBe('bad-status');
    expect(reason({ name: null as never })).toBe('bad-id');
    expect(reason({ riskReason: undefined as never })).toBe('bad-risk-reason');
  });
  it('accepts an inactive mandate with an end date', () => {
    expect(reason({ active: false, endedOn: '2026-05-01' })).toBe('ok');
  });
});

describe('checkMandate flags', () => {
  it('rejects non-boolean active / isPep with bad-status', () => {
    for (const v of [undefined, null, 0, 1, 'false', 'true']) {
      expect(checkMandate(mandate({ active: v as never }))).toEqual({
        ok: false,
        reason: 'bad-status',
      });
      expect(checkMandate(mandate({ isPep: v as never }))).toEqual({
        ok: false,
        reason: 'bad-status',
      });
    }
  });
});

describe('yearly audit exceptions', () => {
  const today = '2026-11-30';
  it('lists the five exception kinds, active mandates only', () => {
    const list = [
      mandate({ id: '1', riskGroupId: null }),
      mandate({ id: '2', idStatus: 'leer', lastCheckOn: null }),
      mandate({ id: '3', idStatus: 'unvollstaendig', lastCheckOn: null }),
      mandate({ id: '4', idStatus: 'eskalation', lastCheckOn: null }),
      mandate({ id: '5', riskGroupId: 'H-01', lastCheckOn: '2025-11-29' }),
      mandate({ id: '6', riskGroupId: null, active: false, endedOn: '2025-01-01' }),
      mandate({ id: '7' }),
    ];
    const e = auditExceptions(list, today);
    expect(e.unclassified.map((m) => m.id)).toEqual(['1']);
    expect(e.unidentified.map((m) => m.id)).toEqual(['2']);
    expect(e.stalled.map((m) => m.id)).toEqual(['3', '4']);
    expect(e.overdue.map((m) => m.id)).toEqual(['5']);
    expect(auditIsClean(e)).toBe(false);
  });
  it('never reports a broken active record as clean', () => {
    const broken = [
      mandate({ id: 'a', riskGroupId: 'Z-99' }),
      mandate({ id: 'b', idStatus: 'vollstaendig', lastCheckOn: null }),
      mandate({ id: 'c', idStatus: 'gekuendigt' }),
    ];
    const e = auditExceptions(broken, today);
    expect(e.invalid.map((m) => m.id)).toEqual(['a', 'b', 'c']);
    expect(auditIsClean(e)).toBe(false);
  });
  it('puts identified mandates without computable review date (lastCheckOn 2199-12-31) into invalid', () => {
    const m = mandate({ id: 'far', lastCheckOn: '2199-12-31' });
    const e = auditExceptions([m], today);
    expect(e.invalid).toEqual([m]);
    expect(e.overdue).toEqual([]);
    expect(auditIsClean(e)).toBe(false);
  });
  it('puts lastCheckOn / firstRequestOn after today into invalid (typo 2052 for 2025)', () => {
    const a = mandate({ id: 'a', lastCheckOn: '2052-01-15' });
    const b = mandate({
      id: 'b',
      idStatus: 'leer',
      lastCheckOn: null,
      firstRequestOn: '2052-01-15',
    });
    const c = mandate({ id: 'c', lastCheckOn: today });
    const e = auditExceptions([a, b, c], today);
    expect(e.invalid.map((m) => m.id)).toEqual(['a', 'b']);
    expect(e.unidentified).toEqual([]);
  });
  it('looks at every mandate whose active flag is not exactly false; foreign values are invalid', () => {
    const odd = [undefined, null, 0, 'false', 'true', 1].map((a, i) =>
      mandate({ id: `x${i}`, active: a as never, idStatus: 'leer' }),
    );
    const e = auditExceptions(
      [...odd, mandate({ id: 'off', active: false, idStatus: 'leer' })],
      today,
    );
    expect(e.invalid.map((m) => m.id)).toEqual(['x0', 'x1', 'x2', 'x3', 'x4', 'x5']);
    expect(e.unidentified).toEqual([]);
    expect(auditIsClean(e)).toBe(false);
  });
  it('calls checkMandate once per mandate', () => {
    const m = mandate();
    let reads = 0;
    const counted = new Proxy(m, {
      get(t, k, r) {
        if (k === 'legalForm') reads++;
        return Reflect.get(t, k, r) as unknown;
      },
    });
    auditExceptions([counted], today);
    expect(reads).toBe(1);
  });
  it('is clean when nothing is overdue — on the due day itself still in time', () => {
    const onDueDay = mandate({ riskGroupId: 'H-01', lastCheckOn: '2025-11-30' });
    expect(auditIsClean(auditExceptions([onDueDay, mandate()], today))).toBe(true);
  });
});
