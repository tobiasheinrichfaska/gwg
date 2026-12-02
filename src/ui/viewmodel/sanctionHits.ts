// The hit list of the comparison without React: status of every hit (open, decided, stale), filter, search, order, counts.
import {
  hitStatus,
  type AppState,
  type HitStatus,
  type SanctionDecision,
  type SanctionHit,
} from '../../logic/index.ts';

export const HIT_FILTERS = ['offen', 'rot', 'gelb', 'schwach', 'entschieden', 'alle'] as const;
export type HitFilter = (typeof HIT_FILTERS)[number];

export interface HitRow {
  id: string;
  hit: SanctionHit;
  status: HitStatus;
  decision: SanctionDecision | null;
}

const RANK: Record<HitStatus, number> = {
  offen: 0,
  veraltet: 0,
  zurueckgestellt: 1,
  bestaetigt: 2,
  falschtreffer: 3,
};

export const isOpenStatus = (s: HitStatus): boolean =>
  s === 'offen' || s === 'veraltet' || s === 'zurueckgestellt';

/** All hits with their status, in the order of the page: open before decided, red before yellow, normal before WEAK (round 35: weak hits are ranked last, never hidden), then by similarity (descending). */
export function hitRows(state: AppState, hits: readonly SanctionHit[]): HitRow[] {
  const rows = hits.map((hit): HitRow => {
    const s = hitStatus(state, hit);
    return { id: `${hit.target.key}|${hit.entry.id}`, hit, status: s.status, decision: s.decision };
  });
  rows.sort(
    (a, b) =>
      RANK[a.status] - RANK[b.status] ||
      (a.hit.cls === b.hit.cls ? 0 : a.hit.cls === 'rot' ? -1 : 1) ||
      Number(a.hit.weak) - Number(b.hit.weak) ||
      b.hit.similarity - a.hit.similarity ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  return rows;
}

export function hitCounts(rows: readonly HitRow[]): Record<HitFilter, number> {
  return {
    offen: rows.filter((r) => isOpenStatus(r.status)).length,
    rot: rows.filter((r) => r.hit.cls === 'rot').length,
    gelb: rows.filter((r) => r.hit.cls === 'gelb').length,
    schwach: rows.filter((r) => r.hit.weak).length,
    entschieden: rows.filter((r) => !isOpenStatus(r.status)).length,
    alle: rows.length,
  };
}

export function queryHits(rows: readonly HitRow[], filter: HitFilter, search: string): HitRow[] {
  const needle = search.trim().toLowerCase();
  return rows.filter((r) => {
    if (filter === 'offen' && !isOpenStatus(r.status)) return false;
    if (filter === 'entschieden' && isOpenStatus(r.status)) return false;
    if (filter === 'rot' && r.hit.cls !== 'rot') return false;
    if (filter === 'gelb' && r.hit.cls !== 'gelb') return false;
    if (filter === 'schwach' && !r.hit.weak) return false;
    if (needle === '') return true;
    return `${r.hit.target.name} ${r.hit.entry.names.join(' ')} ${r.hit.entry.id}`
      .toLowerCase()
      .includes(needle);
  });
}
