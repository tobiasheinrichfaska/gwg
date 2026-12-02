// Text helpers of the mandate list shared by the list rows and the detail (kept apart from the components).
import { LIST_UI as L, formatDateDe } from './texts.ts';
import type { MandateRow } from './viewmodel/mandateList.ts';

function dueText(r: MandateRow): string | null {
  if (r.dueFlag === 'keine' || r.dueInDays === null) return null;
  if (r.dueFlag === 'ueberfaellig') return L.dueOverdue(r.dueInDays);
  return r.dueInDays === 0 ? L.dueToday : L.dueSoon(r.dueInDays);
}

export function reviewLine(r: MandateRow): string {
  if (!r.valid) return L.invalidRecord;
  if (r.status !== 'aktiv') return L.noReview;
  const flag = dueText(r);
  if (r.nextReview === null) return L.noReview;
  return flag
    ? `${L.reviewDate(formatDateDe(r.nextReview))}: ${flag}`
    : L.reviewDate(formatDateDe(r.nextReview));
}
