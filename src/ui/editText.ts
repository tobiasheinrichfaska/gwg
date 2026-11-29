// Small text helpers of the edit screens (kept apart from the components: a component file exports only components).
import type { EditValue, Reason, RiskGroup } from '../logic/index.ts';
import {
  EDIT_REASON_TEXTS,
  EDIT_UI as E,
  IMPORT_REASON_TEXTS,
  LIST_UI as L,
  formatDateDe,
} from './texts.ts';

export const editErrorText = (r: Reason): string => EDIT_REASON_TEXTS[r] ?? IMPORT_REASON_TEXTS[r];

/** One value of a gwg field as text (for the change lines of the preview and of the log). */
export function valueText(field: string, v: EditValue, groups: readonly RiskGroup[]): string {
  if (v === null || v === '') return E.valueNone;
  if (field === 'isPep') return v === true ? E.valueYes : E.valueNo;
  if (field === 'idStatus') return L.idStatus[String(v)] ?? String(v);
  if (field === 'riskGroupId') {
    const g = groups.find((x) => x.id === v);
    return g ? `${g.id} – ${g.name}` : String(v);
  }
  if (field === 'firstRequestOn' || field === 'lastCheckOn') return formatDateDe(String(v));
  return String(v);
}
