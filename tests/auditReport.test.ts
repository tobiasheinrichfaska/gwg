import {
  DEFAULT_RISK_GROUPS,
  DUNNING_STEPS,
  RETENTION_YEARS,
  REVIEW_INTERVAL_MONTHS,
  SANCTION_THRESHOLDS,
} from '../src/logic/config.ts';
import { AUDIT_HEADER, auditReportRows, auditSummary } from '../src/logic/auditReport.ts';
import type { AppData, Mandate, SanctionCheck } from '../src/logic/model.ts';
import { mandate } from './helpers.ts';

const TODAY = '2026-11-28';

function data(mandates: Mandate[], sanctionChecks: SanctionCheck[] = []): AppData {
  return {
    version: 1,
    mandates,
    persons: [],
    groups: [...DEFAULT_RISK_GROUPS],
    sanctionChecks,
    log: [],
    auditsClosed: {},
  };
}

const open: SanctionCheck = {
  personId: 'p',
  checkedOn: '2026-11-01',
  listDate: null,
  entryId: 'E',
  entryName: 'X',
  similarity: 0.9,
  result: 'gelb',
  decision: 'offen',
  reason: '',
};

describe('auditReportRows', () => {
  it('has the header and one row per active mandate', () => {
    const rows = auditReportRows(
      data([mandate(), mandate({ id: '2', active: false, endedOn: '2026-01-01' })]),
      TODAY,
    );
    expect(rows).toHaveLength(2);
    expect(rows[0]).toEqual([...AUDIT_HEADER]);
    expect(rows[1]).toEqual([
      '10001',
      'Muster GmbH',
      'GmbH',
      'normal',
      'M-01',
      'vollstaendig',
      '2026-01-15',
      '2028-01-15',
      '',
    ]);
  });

  it('lists the exception keys per mandate', () => {
    const rows = auditReportRows(
      data([
        mandate({ id: '1', riskGroupId: null, idStatus: 'leer', lastCheckOn: null }),
        mandate({ id: '2', lastCheckOn: '2020-01-01' }),
        mandate({ id: '3', idStatus: 'eskalation' }),
      ]),
      TODAY,
    );
    expect(rows[1]?.[8]).toBe('unclassified, unidentified');
    expect(rows[1]?.[3]).toBe('');
    expect(rows[2]?.[8]).toBe('overdue');
    expect(rows[3]?.[8]).toBe('stalled');
  });

  it('PEP shows risk class hoch', () => {
    expect(auditReportRows(data([mandate({ isPep: true })]), TODAY)[1]?.[3]).toBe('hoch');
  });
});

describe('auditSummary', () => {
  it('counts lists, open checks, clean flag and documents the configuration', () => {
    const s = auditSummary(
      data(
        [
          mandate({ id: '1', riskGroupId: null }),
          mandate({ id: '2', idStatus: 'unvollstaendig' }),
          mandate({ id: '3', active: false, endedOn: '2026-01-01' }),
        ],
        [open, { ...open, decision: 'ausgeschlossen' }, { ...open, result: 'gruen' }],
      ),
      TODAY,
    );
    expect(s).toMatchObject({
      activeMandates: 2,
      unclassified: 1,
      unidentified: 0,
      stalled: 1,
      overdue: 0,
      openSanctionChecks: 1,
      clean: false,
    });
    expect(s.config.reviewIntervalMonths).toEqual(REVIEW_INTERVAL_MONTHS);
    expect(s.config.dunningSteps.map((x) => x.day)).toEqual(DUNNING_STEPS.map((x) => x.day));
    expect(s.config.retentionYears).toBe(RETENTION_YEARS);
    expect(s.config.sanctionThresholds).toEqual(SANCTION_THRESHOLDS);
  });

  it('is clean without exceptions and open checks', () => {
    expect(auditSummary(data([mandate()]), TODAY).clean).toBe(true);
    expect(auditSummary(data([mandate()], [open]), TODAY).clean).toBe(false);
  });
});
