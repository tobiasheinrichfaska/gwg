import type { DateKey } from '../../logic/index.ts';

/**
 * The ONLY place that decides what "today" is: the browser's date in local time as a `DateKey`. Everything else gets
 * it as a parameter (the logic layer never reads a clock).
 */
export function todayKey(now: Date = new Date()): DateKey {
  const y = String(now.getFullYear()).padStart(4, '0');
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}
