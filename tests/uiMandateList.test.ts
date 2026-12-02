import {
  DEFAULT_RISK_GROUPS,
  auditExceptions,
  effectiveRiskClass,
  emptyAppState,
  nextReviewDate,
  type AppState,
  type Mandate,
} from '../src/logic/index.ts';
import {
  DEFAULT_QUERY,
  DUE_SOON_DAYS,
  dueFlagOf,
  filterCounts,
  mandateDetail,
  mandateRows,
  queryRows,
  statusOf,
  windowRange,
} from '../src/ui/viewmodel/mandateList.ts';
import { mandate } from './helpers.ts';

const TODAY = '2026-11-29';
const stateOf = (mandates: Mandate[], over: Partial<AppState> = {}): AppState => ({
  ...emptyAppState(TODAY),
  mandates,
  ...over,
});

describe('statusOf', () => {
  it('aktiv / inaktiv (no end date) / beendet', () => {
    expect(statusOf({ active: true, endedOn: null })).toBe('aktiv');
    expect(statusOf({ active: false, endedOn: null })).toBe('inaktiv');
    expect(statusOf({ active: false, endedOn: '2025-03-31' })).toBe('beendet');
  });
});

describe('dueFlagOf (border days)', () => {
  it('the day after the date is overdue, the date itself is due today, 30 days ahead is due, 31 is not', () => {
    expect(dueFlagOf('2026-11-28', TODAY)).toEqual({ flag: 'ueberfaellig', days: -1 });
    expect(dueFlagOf('2026-11-29', TODAY)).toEqual({ flag: 'faellig', days: 0 });
    expect(dueFlagOf('2026-12-29', TODAY)).toEqual({ flag: 'faellig', days: DUE_SOON_DAYS });
    expect(dueFlagOf('2026-12-30', TODAY)).toEqual({ flag: 'keine', days: DUE_SOON_DAYS + 1 });
    expect(dueFlagOf(null, TODAY)).toEqual({ flag: 'keine', days: null });
  });

  it('agrees with the audit list "overdue" on every day around the date', () => {
    // M-01 = normal = 24 months: last check 2024-11-29 is due 2026-11-29
    for (const today of ['2026-11-28', '2026-11-29', '2026-11-30']) {
      const m = mandate({ lastCheckOn: '2024-11-29' });
      const row = mandateRows(stateOf([m]), today)[0];
      const inAudit = auditExceptions([m], today).overdue.length === 1;
      expect(row?.dueFlag === 'ueberfaellig', today).toBe(inAudit);
    }
  });
});

describe('mandateRows', () => {
  it('takes every value from the rules', () => {
    const m = mandate({ id: '7', firstRequestOn: '2026-10-01', idStatus: 'unvollstaendig' });
    const r = mandateRows(stateOf([m]), TODAY)[0];
    expect(r?.riskClass).toBe(effectiveRiskClass(m, DEFAULT_RISK_GROUPS));
    expect(r?.nextReview).toBe(nextReviewDate(m, DEFAULT_RISK_GROUPS));
    expect(r?.dunning).toBe('eskalation'); // 59 days after the first request
    expect(r?.legalFormLabel).toBe('GmbH');
    expect(r?.exceptions).toEqual(['stalled']);
  });

  it('an ended mandate has a retention date and no review flag; due when today is on or after it', () => {
    const m = mandate({ active: false, endedOn: '2020-06-30', idStatus: 'vollstaendig' });
    expect(mandateRows(stateOf([m]), '2025-12-31')[0]).toMatchObject({
      status: 'beendet',
      retentionFrom: '2026-01-01',
      retentionDue: false,
      dueFlag: 'keine',
      nextReview: null,
    });
    expect(mandateRows(stateOf([m]), '2026-01-01')[0]?.retentionDue).toBe(true);
  });

  it('PEP is high risk; no group is "not classified"; an invalid record gets no deadlines', () => {
    const pep = mandate({ id: '1', isPep: true, riskGroupId: null });
    const none = mandate({ id: '2', riskGroupId: null, idStatus: 'leer', lastCheckOn: null });
    const bad = mandate({ id: '3', lastCheckOn: '2026-02-30' });
    const [a, b, c] = mandateRows(stateOf([pep, none, bad]), TODAY);
    expect(a?.riskClass).toBe('hoch');
    expect(b?.riskClass).toBeNull();
    expect(b?.exceptions).toEqual(expect.arrayContaining(['unclassified', 'unidentified']));
    expect(c).toMatchObject({ valid: false, nextReview: null, dueFlag: 'keine' });
    expect(c?.exceptions).toEqual(['invalid']);
  });

  it('an unknown legal form shows its key', () => {
    const r = mandateRows(stateOf([mandate({ legalForm: 'gibt-es-nicht' })]), TODAY)[0];
    expect(r?.legalFormLabel).toBe('gibt-es-nicht');
    expect(r?.valid).toBe(false);
  });
});

function sample(): AppState {
  return stateOf([
    mandate({ id: '10', name: 'Zeta GmbH', lastCheckOn: '2024-11-28' }), // overdue
    mandate({ id: '9', name: 'alpha Kanzlei', lastCheckOn: '2025-12-01' }), // due 2027-12-01: no flag
    mandate({
      id: '100',
      name: 'Müller, Hans',
      legalForm: 'natuerliche-person',
      lastCheckOn: '2024-12-15',
    }), // due soon
    mandate({ id: '11', name: 'Neu GmbH', riskGroupId: null, idStatus: 'leer', lastCheckOn: null }),
    mandate({ id: '12', name: 'Alt GmbH', active: false, endedOn: '2019-12-31' }),
  ]);
}

describe('queryRows: filter, search, sort', () => {
  const rows = mandateRows(sample(), TODAY);
  const ids = (q: Partial<typeof DEFAULT_QUERY>) =>
    queryRows(rows, { ...DEFAULT_QUERY, ...q }).map((r) => r.id);

  it('sorts numbers numerically (9 before 10 before 100) and names without case', () => {
    expect(ids({})).toEqual(['9', '10', '11', '12', '100']);
    expect(ids({ descending: true })).toEqual(['100', '12', '11', '10', '9']);
    expect(ids({ sort: 'name' })).toEqual(['9', '12', '100', '11', '10']);
  });

  it('sorts by review date with missing dates last in both directions', () => {
    expect(ids({ sort: 'pruefung' })).toEqual(['10', '100', '9', '11', '12']);
    expect(ids({ sort: 'pruefung', descending: true })).toEqual(['9', '100', '10', '11', '12']);
    expect(ids({ sort: 'loeschung' })).toEqual(['12', '9', '10', '11', '100']);
  });

  it('filters', () => {
    expect(ids({ filter: 'aktiv' })).toEqual(['9', '10', '11', '100']);
    expect(ids({ filter: 'ueberfaellig' })).toEqual(['10']);
    expect(ids({ filter: 'nicht-eingestuft' })).toEqual(['11']);
    expect(ids({ filter: 'nicht-identifiziert' })).toEqual(['11']);
    expect(ids({ filter: 'audit-unclassified' })).toEqual(['11']);
    expect(ids({ filter: 'audit-unidentified' })).toEqual(['11']);
    expect(ids({ filter: 'audit-overdue' })).toEqual(['10']);
    expect(ids({ filter: 'audit-stalled' })).toEqual([]);
    expect(ids({ filter: 'audit-invalid' })).toEqual([]);
  });

  it('every audit filter equals the audit list itself', () => {
    const st = sample();
    const lists = auditExceptions(st.mandates, TODAY, st.riskGroups);
    const map = {
      'audit-unclassified': lists.unclassified,
      'audit-unidentified': lists.unidentified,
      'audit-stalled': lists.stalled,
      'audit-overdue': lists.overdue,
      'audit-invalid': lists.invalid,
    } as const;
    for (const [f, list] of Object.entries(map))
      expect(ids({ filter: f as keyof typeof map }).sort()).toEqual(list.map((m) => m.id).sort());
  });

  it('searches number and name, any case, trimmed; combined with a filter', () => {
    expect(ids({ search: ' ALPHA ' })).toEqual(['9']);
    expect(ids({ search: '10' })).toEqual(['10', '100']);
    expect(ids({ search: 'gmbh', filter: 'aktiv' })).toEqual(['10', '11']);
    expect(ids({ search: 'nichts' })).toEqual([]);
  });

  it('counts per filter', () => {
    const c = filterCounts(rows);
    expect(c.alle).toBe(5);
    expect(c.aktiv).toBe(4);
    expect(c.ueberfaellig).toBe(1);
  });
});

describe('windowRange', () => {
  const p = { total: 50_000, rowHeight: 100, viewportHeight: 500, overscan: 3 };
  it('draws the rows in view plus the overscan', () => {
    expect(windowRange({ ...p, scrollTop: 0 })).toEqual({
      start: 0,
      end: 8,
      padTop: 0,
      totalHeight: 5_000_000,
    });
    const w = windowRange({ ...p, scrollTop: 10_050 });
    expect(w).toMatchObject({ start: 97, end: 109, padTop: 9700 });
  });
  it('clamps at the end and survives nonsense', () => {
    const w = windowRange({ ...p, scrollTop: 1e12 });
    expect(w.end).toBe(50_000);
    expect(w.start).toBe(49_995 - 3);
    expect(windowRange({ total: 0, rowHeight: 10, scrollTop: 5, viewportHeight: 5 })).toEqual({
      start: 0,
      end: 0,
      padTop: 0,
      totalHeight: 0,
    });
    const nan = windowRange({ total: 10, rowHeight: NaN, scrollTop: NaN, viewportHeight: -5 });
    expect(nan.start).toBe(0);
    expect(nan.end).toBeGreaterThan(0);
    expect(nan.end).toBeLessThanOrEqual(10);
  });
  it('the drawn rows are always few, wherever the scroll is', () => {
    for (let top = 0; top < 5_000_000; top += 123_457) {
      const w = windowRange({ ...p, scrollTop: top });
      expect(w.end - w.start).toBeLessThan(20);
      expect(w.start).toBeGreaterThanOrEqual(0);
    }
  });
});

describe('50 000 mandates', () => {
  it('rows, filter counts, search and sort run in well under 3 seconds together', () => {
    const forms = ['gmbh', 'natuerliche-person', 'ek', 'kg', 'gbr'];
    const many: Mandate[] = Array.from({ length: 50_000 }, (_, i) =>
      mandate({
        id: String(10_000 + i),
        name: `Firma ${i} ${i % 7 === 0 ? 'Müller' : 'Schmidt'} GmbH`,
        legalForm: forms[i % forms.length] ?? 'gmbh',
        active: i % 10 !== 0,
        endedOn: i % 10 === 0 ? '2020-12-31' : null,
        riskGroupId: i % 13 === 0 ? null : 'M-01',
        idStatus: i % 13 === 0 ? 'leer' : 'vollstaendig',
        lastCheckOn:
          i % 13 === 0 ? null : `20${String(20 + (i % 6)).padStart(2, '0')}-0${1 + (i % 9)}-15`,
      }),
    );
    const t0 = performance.now();
    const rows = mandateRows(stateOf(many), TODAY);
    const counts = filterCounts(rows);
    const found = queryRows(rows, { ...DEFAULT_QUERY, search: 'müller', sort: 'pruefung' });
    const all = queryRows(rows, { ...DEFAULT_QUERY, sort: 'name', descending: true });
    const ms = performance.now() - t0;
    expect(rows).toHaveLength(50_000);
    expect(counts.alle).toBe(50_000);
    expect(found.length).toBeGreaterThan(0);
    expect(all).toHaveLength(50_000);
    expect(ms).toBeLessThan(3000);
  });
});

describe('mandateDetail', () => {
  it('finds the mandate, its issues and the log entries of its number', () => {
    const st = stateOf([mandate({ id: '5' }), mandate({ id: '55' })], {
      issues: [
        { id: '5', kind: 'verschwunden', since: '2026-01-01', lastSeen: '2026-01-01', text: 'x' },
        { id: '55', kind: 'doppelt', since: '2026-01-01', lastSeen: '2026-01-01', text: 'y' },
      ],
      logs: [
        {
          at: '2026-02-01',
          kind: 'import-merge-change',
          text: 'DATEV-Felder durch Import geändert',
          data: {
            json: JSON.stringify({
              mandateId: '5',
              fields: [{ field: 'name', before: 'a', after: 'b' }],
            }),
          },
        },
        {
          at: '2026-02-01',
          kind: 'import-merge-change',
          text: 'andere',
          data: { json: JSON.stringify({ mandateId: '55', fields: [] }) },
        },
        { at: '2026-02-01', kind: 'import-merge', text: 'Summe', data: { added: 1 } },
      ],
    });
    const d = mandateDetail(st, '5', TODAY);
    expect(d?.issues.map((i) => i.kind)).toEqual(['verschwunden']);
    expect(d?.log).toHaveLength(1);
    expect(d?.duplicate).toBe(false);
    expect(mandateDetail(st, 'nope', TODAY)).toBeNull();
  });

  it('flags a number that is stored twice', () => {
    const st = stateOf([mandate({ id: '5' }), mandate({ id: '5', name: 'zweite' })]);
    expect(mandateDetail(st, '5', TODAY)?.duplicate).toBe(true);
  });
});
