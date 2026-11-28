import { DEFAULT_RISK_GROUPS } from '../src/logic/config.ts';
import type { AppData, Mandate, Person, SanctionCheck } from '../src/logic/model.ts';
import { buildTasks } from '../src/logic/tasks.ts';
import { mandate } from './helpers.ts';

const TODAY = '2026-11-28';

function data(mandates: Mandate[], over: Partial<AppData> = {}): AppData {
  return {
    version: 1,
    mandates,
    persons: [],
    groups: [...DEFAULT_RISK_GROUPS],
    sanctionChecks: [],
    log: [],
    auditsClosed: {},
    ...over,
  };
}

const person = (id: string, mandateId: string): Person => ({
  id,
  mandateId,
  role: 'inhaber',
  lastName: 'Muster',
  firstName: 'Max',
  birth: null,
  birthPlace: '',
  nationality: 'DE',
});

const check = (
  personId: string,
  result: SanctionCheck['result'],
  decision = 'offen',
): SanctionCheck => ({
  personId,
  checkedOn: '2026-11-01',
  listDate: null,
  entryId: 'E1',
  entryName: 'X',
  similarity: 0.9,
  result,
  decision: decision as SanctionCheck['decision'],
  reason: '',
});

describe('buildTasks', () => {
  it('yields nothing for a healthy mandate', () => {
    expect(buildTasks(data([mandate()]), TODAY)).toEqual([]);
  });

  it('overdue review (normal = 24 months)', () => {
    const t = buildTasks(data([mandate({ lastCheckOn: '2024-11-16' })]), TODAY);
    expect(t).toEqual([
      {
        kind: 'ueberfaellig',
        mandateId: '10001',
        dueOn: '2026-11-16',
        severity: 2,
        text: 'Prüfung überfällig seit 12 Tagen',
      },
    ]);
  });

  it('soon due within the horizon, not beyond', () => {
    const soon = buildTasks(data([mandate({ lastCheckOn: '2024-12-10' })]), TODAY);
    expect(soon[0]).toMatchObject({ kind: 'bald-faellig', dueOn: '2026-12-10', severity: 1 });
    expect(soon[0]?.text).toBe('Prüfung fällig in 12 Tagen');
    expect(buildTasks(data([mandate({ lastCheckOn: '2025-01-10' })]), TODAY)).toEqual([]);
    expect(buildTasks(data([mandate({ lastCheckOn: '2025-01-10' })]), TODAY, 60)).toHaveLength(1);
    const today = buildTasks(data([mandate({ lastCheckOn: '2024-11-28' })]), TODAY);
    expect(today[0]?.text).toBe('Prüfung heute fällig');
  });

  it('dunning stages', () => {
    const base = { idStatus: 'unvollstaendig', lastCheckOn: null } as const;
    const at = (first: string) =>
      buildTasks(data([mandate({ ...base, firstRequestOn: first })]), TODAY);
    expect(at('2026-11-20')).toEqual([]);
    expect(at('2026-11-14')[0]).toMatchObject({ kind: 'mahnen', severity: 1, dueOn: '2026-11-28' });
    expect(at('2026-11-14')[0]?.text).toContain('Erinnerung');
    expect(at('2026-10-31')[0]).toMatchObject({ kind: 'mahnen', severity: 2 });
    expect(at('2026-10-31')[0]?.text).toContain('Androhung');
    expect(at('2026-10-17')[0]).toMatchObject({
      kind: 'eskalieren',
      severity: 3,
      dueOn: '2026-11-28',
    });
    const leer = mandate({ idStatus: 'leer', lastCheckOn: null, firstRequestOn: '2026-10-01' });
    expect(buildTasks(data([leer]), TODAY)[0]?.kind).toBe('eskalieren');
  });

  it('kuendigen for status eskalation', () => {
    const t = buildTasks(data([mandate({ idStatus: 'eskalation', lastCheckOn: null })]), TODAY);
    expect(t).toHaveLength(1);
    expect(t[0]).toMatchObject({ kind: 'kuendigen', severity: 3, dueOn: null });
    expect(t[0]?.text).toContain('erwägen');
  });

  it('klassifizieren when no risk group', () => {
    const t = buildTasks(data([mandate({ riskGroupId: null })]), TODAY);
    expect(t.map((x) => x.kind)).toEqual(['klassifizieren']);
  });

  it('sanktion-klaeren: open yellow/red only, red is severity 3', () => {
    const d = data([mandate()], {
      persons: [person('p1', '10001'), person('p2', '10001')],
      sanctionChecks: [
        check('p1', 'gelb'),
        check('p2', 'gruen'),
        check('p2', 'rot', 'ausgeschlossen'),
      ],
    });
    const t = buildTasks(d, TODAY);
    expect(t).toHaveLength(1);
    expect(t[0]).toMatchObject({ kind: 'sanktion-klaeren', severity: 2 });
    const red = buildTasks(
      { ...d, sanctionChecks: [check('p1', 'gelb'), check('p2', 'rot')] },
      TODAY,
    );
    expect(red[0]).toMatchObject({ severity: 3 });
    expect(red).toHaveLength(1);
  });

  it('loeschen: ended mandates when retention is due or due within the horizon', () => {
    const due = mandate({ id: 'A', active: false, endedOn: '2020-06-30' });
    const soon = mandate({ id: 'B', active: false, endedOn: '2021-12-31' });
    const far = mandate({ id: 'C', active: false, endedOn: '2022-06-30' });
    const t = buildTasks(data([due, soon, far]), TODAY, 60);
    expect(t.map((x) => [x.mandateId, x.kind, x.severity])).toEqual([
      ['A', 'loeschen', 2],
      ['B', 'loeschen', 1],
    ]);
    expect(t[1]?.text).toBe('Aufbewahrungsfrist endet in 34 Tagen');
  });

  it('ignores inactive mandates for every other rule', () => {
    const m = mandate({
      active: false,
      endedOn: '2026-06-30',
      riskGroupId: null,
      idStatus: 'eskalation',
    });
    expect(buildTasks(data([m]), TODAY)).toEqual([]);
  });

  it('sorts by severity desc, dueOn asc, mandateId', () => {
    const ms = [
      mandate({ id: 'D', lastCheckOn: '2024-11-16' }), // overdue, sev 2, 2026-11-16
      mandate({ id: 'C', lastCheckOn: '2024-11-10' }), // overdue, sev 2, 2026-11-10
      mandate({ id: 'B', idStatus: 'eskalation', lastCheckOn: null }), // sev 3
      mandate({ id: 'A', lastCheckOn: '2024-12-10' }), // soon, sev 1
      mandate({ id: 'E', lastCheckOn: '2024-11-10' }), // same as C
    ];
    const t = buildTasks(data(ms), TODAY);
    expect(t.map((x) => x.mandateId)).toEqual(['B', 'C', 'E', 'D', 'A']);
  });

  it('does not mutate its input', () => {
    const d = data([mandate({ riskGroupId: null })]);
    const copy = structuredClone(d);
    buildTasks(d, TODAY);
    expect(d).toEqual(copy);
  });
});
