import {
  SANCTION_THRESHOLDS,
  buildSanctionIndex,
  companyCore,
  companyNameSimilarity,
  nameSimilarity,
  nameSimilarityParts,
  screenTargets,
  tokensOf,
  type SanctionEntry,
  type SanctionHit,
  type SanctionTarget,
  type SimilarityParts,
} from '../src/logic/index.ts';
import type { Disturbed, Party } from './alarmData.ts';

/*
 * Measurement of the alarm rate (round 35): how many parties get at least one yellow hit, WHICH rule makes the hit, and how many deliberately
 * disturbed real list names are still found (recall). Pure functions over invented or real data; no I/O. Used by the regression test
 * `tests/sanctionAlarm.test.ts` and the manual script `tests/measureAlarm.ts` (`npm run measure-alarm -- <list file>`).
 */

const P = SANCTION_THRESHOLDS.possible;

export interface CauseInfo {
  /** Name of the rule that makes the pair a hit, with the part of the name it rests on. */
  cause: string;
  value: number;
}

const bucket = (n: number): string => (n <= 1 ? '1' : n === 2 ? '2' : '3+');

/** Names the rule that gives the (party, list name) pair its similarity. For a company the better of raw and core. */
export function causeOf(
  kind: 'person' | 'gesellschaft',
  party: string,
  listName: string,
): CauseInfo {
  const raw = nameSimilarityParts(party, listName);
  let parts: SimilarityParts = raw;
  let prefix = '';
  if (kind === 'gesellschaft') {
    const [ca, cb] = [companyCore(party), companyCore(listName)];
    if (ca !== '' && cb !== '') {
      const core = nameSimilarityParts(ca, cb);
      if (Number.isNaN(raw.value) || core.value > raw.value) {
        parts = core;
        prefix = 'firmenkern/';
      }
    }
  }
  const value = parts.value;
  const ta = tokensOf(party);
  const tb = tokensOf(listName);
  let cause: string;
  if (parts.whole >= P - 1e-9) cause = 'gesamtname';
  else if (parts.token >= P - 1e-9) cause = 'wortweise';
  else if (parts.contained !== 'none') {
    const partyIsShort = ta.length <= tb.length;
    const short = partyIsShort ? ta : tb;
    const len = short.join('').length;
    cause = `teilname-${parts.contained}/${partyIsShort ? 'beteiligter' : 'liste'}-${bucket(short.length)}wort-${len <= 6 ? 'kurz' : 'lang'}`;
  } else if (parts.initials) cause = 'initialen';
  else if (parts.cjk) cause = 'cjk';
  else cause = 'sonstige';
  return { cause: prefix + cause, value };
}

export interface CauseStat {
  cause: string;
  hits: number;
  examples: { party: string; listName: string; value: number }[];
}

export interface AlarmKindResult {
  parties: number;
  withYellow: number;
  withRed: number;
  yellowHits: number;
  /** Yellow hits that are WEAK (ranked last, still open). */
  weakHits: number;
  /** Parties with at least one NORMAL (not weak) yellow hit. */
  withNormalYellow: number;
  causes: CauseStat[];
}

/** Runs the real comparison (index + scoring) and sums the result up per party kind. */
export async function measureAlarm(
  entries: readonly SanctionEntry[],
  parties: readonly Party[],
  examplesPerCause = 15,
): Promise<AlarmKindResult> {
  const index = await buildSanctionIndex(entries, { yieldFn: async () => {} });
  const targets: SanctionTarget[] = parties.map((p, i) => ({
    key: `t${i}`,
    kind: p.kind,
    name: p.name,
    birth: null,
    fp: `f${i}`,
  }));
  const res = await screenTargets(targets, index, { yieldFn: async () => {} });
  return summarize(parties.length, res.hits, examplesPerCause);
}

export function summarize(
  parties: number,
  hits: readonly SanctionHit[],
  examplesPerCause = 15,
): AlarmKindResult {
  const withYellow = new Set<string>();
  const withRed = new Set<string>();
  const withNormal = new Set<string>();
  let weakHits = 0;
  const byCause = new Map<string, CauseStat>();
  let yellowHits = 0;
  for (const h of hits) {
    if (h.cls === 'rot') {
      withRed.add(h.target.key);
      continue;
    }
    yellowHits++;
    withYellow.add(h.target.key);
    if (h.weak) weakHits++;
    else withNormal.add(h.target.key);
    const c = causeOf(h.target.kind, h.target.name, h.matchedName);
    const label = `${h.weak ? 'SCHWACH ' : ''}${c.cause}`;
    let s = byCause.get(label);
    if (!s) byCause.set(label, (s = { cause: label, hits: 0, examples: [] }));
    s.hits++;
    if (s.examples.length < examplesPerCause)
      s.examples.push({ party: h.target.name, listName: h.matchedName, value: c.value });
  }
  return {
    parties,
    withYellow: withYellow.size,
    withRed: withRed.size,
    yellowHits,
    weakHits,
    withNormalYellow: withNormal.size,
    causes: [...byCause.values()].sort((a, b) => b.hits - a.hits),
  };
}

export interface RecallResult {
  total: number;
  found: number;
  /** Per disturbance: [found, total]. */
  by: Record<string, [number, number]>;
  /** Names of the cases that were lost (disturbance, kind, base, disturbed). */
  lost: { how: string; kind: string; base: string; name: string }[];
}

/** A disturbed name counts as found when its best similarity against ANY name of its entry reaches the threshold (a human would see the hit). */
export function measureRecall(
  entries: readonly SanctionEntry[],
  set: readonly Disturbed[],
): RecallResult {
  const by: Record<string, [number, number]> = {};
  const lost: RecallResult['lost'] = [];
  let found = 0;
  for (const d of set) {
    const e = entries[d.entryIndex] as SanctionEntry;
    let best = 0;
    for (const n of e.names) {
      const v =
        d.kind === 'gesellschaft' ? companyNameSimilarity(d.name, n) : nameSimilarity(d.name, n);
      if (v > best || Number.isNaN(v)) best = Number.isNaN(v) ? 1 : v;
    }
    const slot = (by[d.how] ??= [0, 0]);
    slot[1]++;
    if (best >= P - 1e-9) {
      found++;
      slot[0]++;
    } else lost.push({ how: d.how, kind: d.kind, base: d.base, name: d.name });
  }
  return { total: set.length, found, by, lost };
}

export const pct = (a: number, b: number): string =>
  b === 0 ? '-' : `${((100 * a) / b).toFixed(1)} %`;

/** Plain-text report of one alarm measurement (for the manual script). */
export function formatAlarm(label: string, r: AlarmKindResult, topExamples = 15): string {
  const lines = [
    `${label}: ${r.parties} Beteiligte, mit >= 1 gelbem Treffer: ${r.withYellow} (${pct(r.withYellow, r.parties)}), rot: ${r.withRed}, gelbe Treffer gesamt: ${r.yellowHits} (davon schwach: ${r.weakHits}); mit >= 1 NORMALEM gelben Treffer: ${r.withNormalYellow} (${pct(r.withNormalYellow, r.parties)}), nur schwach: ${r.withYellow - r.withNormalYellow} (${pct(r.withYellow - r.withNormalYellow, r.parties)})`,
  ];
  for (const c of r.causes) {
    lines.push(`  ${c.cause}: ${c.hits}`);
    for (const e of c.examples.slice(0, topExamples))
      lines.push(`      '${e.party}' ~ '${e.listName}' ${e.value.toFixed(2)}`);
  }
  return lines.join('\n');
}

export function formatRecall(r: RecallResult, lostShown = 25): string {
  const lines = [`Recall Stoerungsmenge: ${r.found} von ${r.total} (${pct(r.found, r.total)})`];
  for (const [how, [f, t]] of Object.entries(r.by))
    lines.push(`  ${how}: ${f}/${t} (${pct(f, t)})`);
  for (const l of r.lost.slice(0, lostShown))
    lines.push(`  verloren [${l.how}/${l.kind}] '${l.base}' -> '${l.name}'`);
  if (r.lost.length > lostShown) lines.push(`  ... und ${r.lost.length - lostShown} weitere`);
  return lines.join('\n');
}
