// View model of "Klären > Prüfziele" without React: the parties the sanctions screening must cover (`clarify` through `clarifyState`),
// those it cannot cover and those it does not cover any more, with counts, lists, search and the origin of each party. The rules are in
// src/logic/ (resolveRelations, screeningTargets); the file format is src/logic/targets.ts.
import {
  clarifyState,
  effectiveSnapshot,
  identityName,
  originLookup,
  type AppState,
  type Clarification,
  type ClarificationSnapshot,
  type DroppedParty,
  type PartyKey,
  type TargetOrigin,
} from '../../logic/index.ts';

export const TARGET_LISTS = ['bestaetigt', 'vorlaeufig', 'nicht-geprueft', 'ignoriert'] as const;
export type TargetList = (typeof TARGET_LISTS)[number];

export interface TargetRow {
  /** Stable key of the row inside its list. */
  id: string;
  name: string;
  kind: 'person' | 'gesellschaft';
  birth: string | null;
  status: 'bestaetigt' | 'vorlaeufig' | 'nicht-geprueft' | 'ignoriert';
  /** Open reasons that make a target provisional; for 'nicht-geprueft' the reason code ('keine-identitaet' | 'zeile-abgelehnt'). */
  reasons: string[];
  /** 'zeile-abgelehnt': source and line of the rejected row, and why it was rejected. */
  row: { source: string; line: number; reason: string } | null;
  /** Party key (for the lookup of origin and decisions); null for a rejected row. */
  party: PartyKey | null;
  /** Round 32: the record of a party that is no longer in the import (still screened, can be confirmed as gone); null otherwise. */
  dropped: DroppedParty | null;
  /** Round 32: a stored mandate the stored relations do not know (screened as client, its shareholders are missing). */
  noRelationData: boolean;
  /** Round 32: every mandate it hangs on is ended. Round 36: in the list 'ignoriert' with reason 'mandat-beendet' = not screened (firm rule); in another list = still screened (undecided hit or rule switched). */
  onlyEnded: boolean;
}

export interface TargetView {
  snapshot: ClarificationSnapshot;
  clarification: Clarification;
  counts: Record<TargetList, number>;
  lists: Record<TargetList, TargetRow[]>;
  origin: (key: PartyKey) => TargetOrigin;
}

const kindOf = (p: { kind?: string } | undefined): 'person' | 'gesellschaft' =>
  p?.kind === 'gesellschaft' ? 'gesellschaft' : 'person';

/** The view of the screening targets of the stored relations; null = no relations stored yet. */
export function targetView(state: AppState): TargetView | null {
  const snap = effectiveSnapshot(state);
  const c = clarifyState(state);
  if (!snap || !c) return null;
  const origin = originLookup(snap, state.mandates);
  const droppedBy = new Map(snap.dropped.map((d) => [d.key, d]));
  const noData = new Set(c.extras.noRelationData);
  const idOf = (k: PartyKey) => (Object.hasOwn(snap.parties, k) ? snap.parties[k] : undefined);
  const lists: Record<TargetList, TargetRow[]> = {
    bestaetigt: [],
    vorlaeufig: [],
    'nicht-geprueft': [],
    ignoriert: [],
  };
  for (const t of c.screening.targets) {
    const d = c.extras.dropped.includes(t.key) ? (droppedBy.get(t.key) ?? null) : null;
    const o = origin(t.key);
    lists[t.status].push({
      id: t.key,
      name: t.name,
      kind: t.kind,
      birth: t.birth,
      status: t.status,
      reasons: [...t.openReasons, ...(d ? ['nicht-mehr-im-import'] : [])],
      row: null,
      party: t.key,
      dropped: d,
      noRelationData: noData.has(t.key),
      onlyEnded: o.mandateCount > 0 && o.endedCount === o.mandateCount,
    });
  }
  for (const n of c.screening.notScreened) {
    const id = n.identity ?? idOf(n.party);
    lists['nicht-geprueft'].push({
      id: n.party,
      name: id ? identityName(id) : n.party,
      kind: kindOf(id),
      birth: id && id.kind !== 'gesellschaft' ? (id.birth ?? null) : null,
      status: 'nicht-geprueft',
      reasons: [n.reason],
      row:
        n.reason === 'zeile-abgelehnt'
          ? { source: n.source ?? '', line: n.line ?? 0, reason: n.rowReason ?? '' }
          : null,
      party: n.reason === 'zeile-abgelehnt' ? null : n.party,
      dropped: null,
      noRelationData: false,
      onlyEnded: false,
    });
  }
  for (const n of c.screening.endedSkipped) {
    const id = n.identity ?? idOf(n.party);
    lists.ignoriert.push({
      id: n.party,
      name: id ? identityName(id) : n.party,
      kind: kindOf(id),
      birth: id && id.kind !== 'gesellschaft' ? (id.birth ?? null) : null,
      status: 'ignoriert',
      reasons: ['mandat-beendet'],
      row: null,
      party: n.party,
      dropped: null,
      noRelationData: false,
      onlyEnded: true,
    });
  }
  for (const k of c.onlyIgnored) {
    const id = idOf(k);
    lists.ignoriert.push({
      id: k,
      name: id ? identityName(id) : k,
      kind: kindOf(id),
      birth: id && id.kind !== 'gesellschaft' ? (id.birth ?? null) : null,
      status: 'ignoriert',
      reasons: [],
      row: null,
      party: k,
      dropped: null,
      noRelationData: false,
      onlyEnded: false,
    });
  }
  return {
    snapshot: snap,
    clarification: c,
    counts: {
      bestaetigt: lists.bestaetigt.length,
      vorlaeufig: lists.vorlaeufig.length,
      'nicht-geprueft': lists['nicht-geprueft'].length,
      ignoriert: lists.ignoriert.length,
    },
    lists,
    origin,
  };
}

/** One list, filtered by a search over name, birth date and (for a rejected row) its source. */
export function queryTargets(view: TargetView, list: TargetList, search: string): TargetRow[] {
  const needle = search.trim().toLowerCase();
  const rows = view.lists[list];
  if (needle === '') return rows;
  return rows.filter((r) =>
    `${r.name} ${r.birth ?? ''} ${r.row?.source ?? ''}`.toLowerCase().includes(needle),
  );
}

export interface IgnoredReason {
  by: 'entscheidung' | 'regel';
  kind: string;
  /** Decision: day and reason; rule: null. */
  decidedOn: string | null;
  reason: string | null;
  other: string;
}

/** Why a party that is no longer screened is hidden: the relations it stands in and the decision or rule behind each. */
export function ignoredReasons(state: AppState, view: TargetView, key: PartyKey): IgnoredReason[] {
  const snap = view.snapshot;
  const out: IgnoredReason[] = [];
  const name = (k: PartyKey) => {
    const id = Object.hasOwn(snap.parties, k) ? snap.parties[k] : undefined;
    return id ? identityName(id) : k;
  };
  for (const i of view.clarification.resolved.ignored) {
    const r = i.relation;
    if (r.from !== key && r.to !== key) continue;
    const d =
      i.by === 'entscheidung'
        ? state.decisions.decisions.find(
            (x) => x.from === r.from && x.to === r.to && x.kind === i.kind,
          )
        : undefined;
    out.push({
      by: i.by,
      kind: r.kind,
      decidedOn: d?.decidedOn ?? null,
      reason: d?.reason ?? null,
      other: name(r.from === key ? r.to : r.from),
    });
  }
  return out;
}
