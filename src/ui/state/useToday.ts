import { useEffect, useState } from 'react';
import type { DateKey } from '../../logic/index.ts';

/** How often an open page re-reads the day (the timer of a hidden tab may run late; `visibilitychange` catches that up). */
export const DAY_CHECK_MS = 60_000;

/**
 * "Today" for a page that stays open: `read` is the container's `todayKey` (the one clock of the UI). The day is read again
 * every `DAY_CHECK_MS` and when the tab becomes visible; the page renders again ONLY when the day changed (the same string
 * is no state change), so deadline flags are not stale after midnight.
 */
export function useToday(read: () => DateKey): DateKey {
  const [today, setToday] = useState<DateKey>(read);
  useEffect(() => {
    const tick = () => setToday(read());
    const id = setInterval(tick, DAY_CHECK_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible') tick();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [read]);
  return today;
}
