import { MAX_CHAIN_DEPTH, SCREENING_ORIGIN_SAMPLE } from './config.ts';
import type { Mandate } from './model.ts';
import type { PartyIdentity, PartyKey } from './relations.ts';
import type { ClarificationSource } from './clarification.ts';

export const identityName = (p: PartyIdentity): string =>
  p.kind === 'gesellschaft' ? p.name : `${p.firstname} ${p.surname}`.trim();

export interface TargetOrigin {
  /** Mandate numbers the party stands for or hangs on (over the relations), sorted, at most `SCREENING_ORIGIN_SAMPLE`. */
  mandates: string[];
  /** All of them. */
  mandateCount: number;
  /** The party IS a mandate itself (accepted or pending). */
  isMandate: boolean;
  /** How many of ALL its mandates are stored as INACTIVE (ended). `endedCount === mandateCount` (and above 0) = only ended mandates (round 32). */
  endedCount: number;
}

/** Origin lookup over a snapshot: built once, then one call per party (walks up the relations like `naturalPersonsBehind`, bounded by `MAX_CHAIN_DEPTH`). */
export function originLookup(
  snapshot: Pick<
    ClarificationSource,
    'relations' | 'mandateParties' | 'pendingMandateParties' | 'dropped'
  >,
  mandates: readonly Mandate[] = [],
): (key: PartyKey) => TargetOrigin {
  const ended = new Set(mandates.filter((m) => !m.active).map((m) => m.id));
  const up = new Map<PartyKey, PartyKey[]>();
  for (const r of snapshot.relations) {
    const l = up.get(r.from);
    if (l) l.push(r.to);
    else up.set(r.from, [r.to]);
  }
  const mandatesOf = new Map<PartyKey, string[]>();
  for (const map of [snapshot.mandateParties, snapshot.pendingMandateParties])
    for (const id of Object.keys(map)) {
      const key = map[id] as PartyKey;
      const l = mandatesOf.get(key);
      if (l) l.push(id);
      else mandatesOf.set(key, [id]);
    }
  // stored mandates the snapshot does not know are their own party `mandat:<number>` (round 32)
  for (const m of mandates)
    if (!Object.hasOwn(snapshot.mandateParties, m.id)) {
      const key = `mandat:${m.id}`;
      const l = mandatesOf.get(key);
      if (l) l.push(m.id);
      else mandatesOf.set(key, [m.id]);
    }
  const droppedBy = new Map((snapshot.dropped ?? []).map((d) => [d.key, d]));
  return (key) => {
    const d = droppedBy.get(key);
    if (d && !mandatesOf.has(key))
      return {
        mandates: d.mandates,
        mandateCount: d.mandates.length,
        isMandate: false,
        endedCount: d.mandates.filter((m) => ended.has(m)).length,
      };
    const out = new Set<string>();
    const seen = new Set<PartyKey>([key]);
    let level: PartyKey[] = [key];
    for (let depth = 0; depth <= MAX_CHAIN_DEPTH && level.length > 0; depth++) {
      const next: PartyKey[] = [];
      for (const k of level) {
        for (const m of mandatesOf.get(k) ?? []) out.add(m);
        for (const t of up.get(k) ?? []) {
          if (seen.has(t)) continue;
          seen.add(t);
          next.push(t);
        }
      }
      level = next;
    }
    const all = [...out].sort();
    return {
      mandates: all.slice(0, SCREENING_ORIGIN_SAMPLE),
      mandateCount: all.length,
      isMandate: mandatesOf.has(key),
      endedCount: all.filter((m) => ended.has(m)).length,
    };
  };
}
