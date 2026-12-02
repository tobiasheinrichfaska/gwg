// Flow of "Pflege > Risikogruppen" without React: rows with their use, one pending change (new, edit, remove), the preview and
// the save. The rules are `editRiskGroups` in src/logic/edit.ts; nothing is decided here.
import {
  RISK_GROUP_ID_PATTERN,
  editRiskGroups,
  fail,
  mandatesFingerprint,
  ok,
  previewRiskGroups,
  riskGroupUsage,
  type AppState,
  type DateKey,
  type GroupsEdit,
  type GroupInUse,
  type Reason,
  type Result,
  type RiskClass,
  type RiskGroup,
  type SaveInfo,
} from '../../logic/index.ts';
import type { Committer } from './importFlow.ts';

export interface GroupRow {
  group: RiskGroup;
  /** Mandate numbers that use the group (stored order). */
  ids: string[];
}

export function groupRows(state: AppState): GroupRow[] {
  const usage = riskGroupUsage(state);
  return state.riskGroups.map((group) => ({ group, ids: usage.get(group.id) ?? [] }));
}

/** One change at a time (no multiple editing): a new group, the name and class of one group, or the removal of one. */
export type GroupDraft =
  | { kind: 'new'; id: string; name: string; riskClass: RiskClass }
  | { kind: 'edit'; id: string; name: string; riskClass: RiskClass }
  | { kind: 'remove'; id: string };

/** The whole new list the draft leads to (the logic checks it). */
export function listAfter(groups: readonly RiskGroup[], draft: GroupDraft): RiskGroup[] {
  if (draft.kind === 'remove')
    return groups.filter((g) => g.id !== draft.id).map((g) => ({ ...g }));
  if (draft.kind === 'new')
    return [
      ...groups.map((g) => ({ ...g })),
      { id: draft.id, name: draft.name, riskClass: draft.riskClass },
    ];
  return groups.map((g) =>
    g.id === draft.id ? { id: g.id, name: draft.name, riskClass: draft.riskClass } : { ...g },
  );
}

/** Does the id of a NEW group look right (what the logic will demand)? For a hint next to the input only. */
export const newIdLooksRight = (id: string): boolean => RISK_GROUP_ID_PATTERN.test(id);

export type GroupPreview =
  | { kind: 'none' }
  | { kind: 'error'; reason: Reason; inUse: GroupInUse[] }
  | { kind: 'ok'; edit: GroupsEdit };

export function previewGroups(state: AppState, draft: GroupDraft, today: DateKey): GroupPreview {
  const r = previewRiskGroups(state, listAfter(state.riskGroups, draft), today);
  if (!r.ok) return { kind: 'error', reason: r.reason, inUse: r.inUse ?? [] };
  return r.value.changed ? { kind: 'ok', edit: r.value } : { kind: 'none' };
}

export interface GroupsSaved {
  info: SaveInfo;
  edit: GroupsEdit;
}

const sameGroups = (a: readonly RiskGroup[], b: readonly RiskGroup[]): boolean =>
  JSON.stringify(a) === JSON.stringify(b);

/**
 * Saves the draft. The list is applied to the state that is current when its turn in the queue comes; when the groups or the
 * mandates are no longer what the preview was made from (an import in between changes the effect), it answers 'stale-state'.
 */
export async function saveGroups(
  committer: Committer,
  base: AppState,
  draft: GroupDraft,
  reason: string,
): Promise<Result<GroupsSaved>> {
  const list = listAfter(base.riskGroups, draft);
  const baseMandates = mandatesFingerprint(base.mandates);
  let edit: GroupsEdit | null = null;
  const r = await committer.commitChecked((cur) => {
    if (!sameGroups(cur.riskGroups, base.riskGroups)) return fail('stale-state');
    if (mandatesFingerprint(cur.mandates) !== baseMandates) return fail('stale-state');
    const e = editRiskGroups(cur, list, committer.todayKey(), reason);
    if (!e.ok) return fail(e.reason);
    edit = e.value;
    return ok(e.value.state);
  });
  if (!r.ok) return r;
  return edit === null ? fail('bad-response') : ok({ info: r.value, edit });
}
