import { addDays, addMonths, daysBetween, isDateKey } from '../src/logic/index.ts';

describe('time', () => {
  it('validates date keys', () => {
    expect(isDateKey('2026-02-28')).toBe(true);
    expect(isDateKey('2028-02-29')).toBe(true);
    expect(isDateKey('2026-02-29')).toBe(false);
    expect(isDateKey('2026-13-01')).toBe(false);
    expect(isDateKey('26-01-01')).toBe(false);
    expect(isDateKey(20260101)).toBe(false);
  });
  it('counts days across month and year ends', () => {
    expect(daysBetween('2026-12-31', '2027-01-01')).toBe(1);
    expect(daysBetween('2026-11-23', '2026-11-23')).toBe(0);
    expect(daysBetween('2026-11-23', '2026-11-20')).toBe(-3);
  });
  it('adds days', () => {
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });
  it('adds months and clamps to the last day', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2028-01-31', 1)).toBe('2028-02-29');
    expect(addMonths('2026-11-23', 12)).toBe('2027-11-23');
    expect(addMonths('2026-11-23', 36)).toBe('2029-11-23');
    expect(addMonths('2026-02-28', -3)).toBe('2025-11-28');
  });
  it('throws on non-finite, non-integer or absurd shifts instead of returning garbage', () => {
    for (const v of [Number.NaN, Infinity, -Infinity, 1e300, 2 ** 53, 1.5]) {
      expect(() => addDays('2026-01-01', v)).toThrow();
      expect(() => addMonths('2026-01-01', v)).toThrow();
    }
    expect(addMonths('2026-01-01', 4800)).toBe('2426-01-01');
    expect(() => addMonths('2026-01-01', 4801)).toThrow();
    expect(() => addMonths('2026-01-01', -4801)).toThrow();
  });
  it('handles leap days and refuses impossible input', () => {
    expect(addMonths('2028-02-29', 12)).toBe('2029-02-28');
    expect(addMonths('2028-02-29', 48)).toBe('2032-02-29');
    expect(() => addMonths('2026-01-31', 1.5)).toThrow();
    expect(() => addMonths('2026-02-30', 1)).toThrow();
    expect(() => daysBetween('2026-02-30', '2026-03-14')).toThrow();
  });
});
