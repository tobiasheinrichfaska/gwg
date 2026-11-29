// View model of "Klären > Beziehungen" without React: the stored relations (`state.clarification`) judged against the stored decisions
// (`resolveRelations` through `clarifyState`), counted, grouped by relation text and cut into cards. No rule of its own: what is
// open, hidden or accepted is decided by src/logic/relations.ts; this file only arranges the answer for display.
import {
  CLARIFY_PAGE_SIZE,
  MAX_CHAIN_DEPTH,
  clarifyState,
  coreRoleOf,
  daysBetween,
  isCautionKind,
  normalizeKind,
  type AppState,
  type Clarification,
  type ClarificationSnapshot,
  type DateKey,
  type OpenReason,
  type PartyIdentity,
  type PartyKey,
  type PersonRole,
  type Relation,
  type RelevanceDecision,
  type StaleDecision,
} from '../../logic/index.ts';

export const OPEN_REASONS: readonly OpenReason[] = [
  'unbekannte-rolle',
  'veraltet',
  'umfeld-geaendert',
  'umfeld-unbekannt',
  'mehrdeutige-person',
  'richtung-unklar',
  'unbestaetigt',
  'selbstbeziehung',
  'unbekannte-person',
];

/** Reasons for which the user can decide the relation (the others need the SOURCE to be corrected). */
const DECIDABLE_REASONS: readonly OpenReason[] = [
  'unbekannte-rolle',
  'veraltet',
  'unbestaetigt',
  'umfeld-geaendert',
  'umfeld-unbekannt',
];

export type RelationStatus =
  'open' | 'ignored-decision' | 'ignored-rule' | 'accepted-role' | 'accepted-decision';

export interface RelationEntry {
  relation: Relation;
  status: RelationStatus;
  /** Open entries only. */
  reason: OpenReason | null;
  /** Accepted entries: the core role it counts as. */
  role: PersonRole | null;
}

export const LIST_KINDS = ['offen', 'entschieden', 'regel', 'angenommen'] as const;
export type ListKind = (typeof LIST_KINDS)[number];

export interface ClarifyQuery {
  list: ListKind;
  reason: 'alle' | OpenReason;
  search: string;
}

export const DEFAULT_CLARIFY_QUERY: ClarifyQuery = { list: 'offen', reason: 'alle', search: '' };

export interface KindGroup {
  /** Normalized relation text. */
  kind: string;
  count: number;
  /** Up to 3 raw spellings. */
  spellings: string[];
  /** Up to 3 example relations. */
  examples: Relation[];
  caution: boolean;
}

export interface ClarifyCounts {
  relations: number;
  parties: number;
  open: number;
  ignoredByDecision: number;
  ignoredByRule: number;
  accepted: number;
  staleDecisions: number;
  targets: number;
  notScreened: number;
  onlyIgnored: number;
  rules: number;
}

export interface ClarifyView {
  snapshot: ClarificationSnapshot;
  clarification: Clarification;
  counts: ClarifyCounts;
  byReason: Record<OpenReason, number>;
  groups: KindGroup[];
  entries: RelationEntry[];
  /** Days since the import that made the stored relations. */
  ageDays: number;
  /** Stored decisions by (from, to, normalized text). */
  decisions: Map<string, RelevanceDecision>;
  ruleKinds: Set<string>;
  up: Map<PartyKey, PartyKey[]>;
  mandatesOf: Map<PartyKey, string[]>;
}

export const relationId = (r: Pick<Relation, 'from' | 'to' | 'kind'>): string =>
  JSON.stringify([r.from, r.to, r.kind]);
const decisionId = (d: Pick<RelevanceDecision, 'from' | 'to' | 'kind'>): string =>
  JSON.stringify([d.from, d.to, d.kind]);

/** The view of the stored relations; null = nothing stored yet (no import with a persons file). */
export function clarifyView(state: AppState, today: DateKey): ClarifyView | null {
  const snapshot = state.clarification;
  const clarification = clarifyState(state);
  if (!snapshot || !clarification) return null;
  const r = clarification.resolved;
  const byReason = Object.fromEntries(OPEN_REASONS.map((x) => [x, 0])) as Record<
    OpenReason,
    number
  >;
  const entries: RelationEntry[] = [];
  const groupMap = new Map<string, KindGroup>();
  for (const o of r.open) {
    byReason[o.reason]++;
    entries.push({ relation: o.relation, status: 'open', reason: o.reason, role: null });
    if (o.reason === 'unbekannte-rolle') {
      const nk = normalizeKind(o.relation.kind);
      let g = groupMap.get(nk);
      if (!g) {
        g = { kind: nk, count: 0, spellings: [], examples: [], caution: isCautionKind(nk) };
        groupMap.set(nk, g);
      }
      g.count++;
      if (g.examples.length < 3) g.examples.push(o.relation);
      if (g.spellings.length < 3 && !g.spellings.includes(o.relation.kind))
        g.spellings.push(o.relation.kind);
    }
  }
  let byDecision = 0;
  let byRule = 0;
  for (const i of r.ignored) {
    if (i.by === 'regel') byRule++;
    else byDecision++;
    entries.push({
      relation: i.relation,
      status: i.by === 'regel' ? 'ignored-rule' : 'ignored-decision',
      reason: null,
      role: null,
    });
  }
  for (const a of r.accepted)
    entries.push({
      relation: a.relation,
      status: a.by === 'rolle' ? 'accepted-role' : 'accepted-decision',
      reason: null,
      role: a.role,
    });
  const up = new Map<PartyKey, PartyKey[]>();
  for (const rel of snapshot.relations) {
    const l = up.get(rel.from);
    if (l) l.push(rel.to);
    else up.set(rel.from, [rel.to]);
  }
  const mandatesOf = new Map<PartyKey, string[]>();
  for (const map of [snapshot.mandateParties, snapshot.pendingMandateParties])
    for (const id of Object.keys(map)) {
      const key = map[id] as PartyKey;
      const l = mandatesOf.get(key);
      if (l) l.push(id);
      else mandatesOf.set(key, [id]);
    }
  const groups = [...groupMap.values()].sort(
    (a, b) => b.count - a.count || (a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : 0),
  );
  const decisions = new Map(state.decisions.decisions.map((d) => [decisionId(d), d]));
  return {
    snapshot,
    clarification,
    counts: {
      relations: snapshot.relations.length,
      parties: Object.keys(snapshot.parties).length,
      open: r.open.length,
      ignoredByDecision: byDecision,
      ignoredByRule: byRule,
      accepted: r.accepted.length,
      staleDecisions: r.stale.length,
      targets: clarification.screening.targets.length,
      notScreened: clarification.screening.notScreened.length,
      onlyIgnored: clarification.onlyIgnored.length,
      rules: state.decisions.rules.length,
    },
    byReason,
    groups,
    entries,
    ageDays: daysBetween(snapshot.importedOn, today),
    decisions,
    ruleKinds: new Set(state.decisions.rules.map((x) => x.kind)),
    up,
    mandatesOf,
  };
}

/* ---------------------------------------------------------------- parties and cards */

export interface PartyView {
  key: PartyKey;
  name: string;
  kind: 'person' | 'gesellschaft';
  birth: string | null;
  /** Mandates this party stands for or hangs on (over the relations), at most 5. */
  mandates: string[];
  mandateCount: number;
  /** The key has an identity (else the name is the key itself). */
  known: boolean;
}

export const partyName = (p: PartyIdentity): string =>
  p.kind === 'gesellschaft' ? p.name : `${p.firstname} ${p.surname}`.trim();

function mandatesAbove(view: ClarifyView, key: PartyKey): string[] {
  const out = new Set<string>();
  const seen = new Set<PartyKey>([key]);
  let level: PartyKey[] = [key];
  for (let depth = 0; depth <= MAX_CHAIN_DEPTH && level.length > 0; depth++) {
    const next: PartyKey[] = [];
    for (const k of level) {
      for (const m of view.mandatesOf.get(k) ?? []) out.add(m);
      for (const t of view.up.get(k) ?? []) {
        if (seen.has(t)) continue;
        seen.add(t);
        next.push(t);
      }
    }
    level = next;
  }
  return [...out].sort();
}

export function partyView(view: ClarifyView, key: PartyKey): PartyView {
  const id = Object.hasOwn(view.snapshot.parties, key) ? view.snapshot.parties[key] : undefined;
  const all = mandatesAbove(view, key);
  return {
    key,
    name: id ? partyName(id) : key,
    kind: id?.kind === 'gesellschaft' ? 'gesellschaft' : 'person',
    birth: id && id.kind !== 'gesellschaft' ? id.birth : null,
    mandates: all.slice(0, 5),
    mandateCount: all.length,
    known: id !== undefined,
  };
}

export interface CardActions {
  relevant: boolean;
  nichtRelevant: boolean;
  rule: boolean;
  acknowledge: boolean;
  withdraw: boolean;
}

export interface RelationCard {
  id: string;
  entry: RelationEntry;
  from: PartyView;
  to: PartyView;
  kindNorm: string;
  caution: boolean;
  /** The decision stored under exactly this relation (may be stale: then it is the one "next to" the card). */
  decision: RelevanceDecision | null;
  /** Other stale decisions that touch the same persons and carry the same text. */
  staleNext: StaleDecision[];
  ruleExists: boolean;
  /** How many open 'unbekannte-rolle' relations carry the same text (what a rule would hide). */
  sameText: number;
  actions: CardActions;
}

export function cardOf(view: ClarifyView, entry: RelationEntry): RelationCard {
  const rel = entry.relation;
  const nk = normalizeKind(rel.kind);
  const decision = view.decisions.get(relationId({ ...rel, kind: nk })) ?? null;
  const ruleExists = view.ruleKinds.has(nk);
  const staleNext = view.clarification.resolved.stale.filter(
    (s) =>
      s.decision.kind === nk &&
      (s.decision.from === rel.from ||
        s.decision.to === rel.to ||
        s.decision.from === rel.to ||
        s.decision.to === rel.from) &&
      decisionId(s.decision) !== decisionId({ ...rel, kind: nk }),
  );
  const decidableRelation =
    rel.directionUnclear !== true &&
    rel.from !== rel.to &&
    rel.role === null &&
    coreRoleOf(rel.kind) === null &&
    Object.hasOwn(view.snapshot.parties, rel.from) &&
    Object.hasOwn(view.snapshot.parties, rel.to) &&
    !view.snapshot.ambiguous.includes(rel.from) &&
    !view.snapshot.ambiguous.includes(rel.to);
  const open = entry.status === 'open';
  const decidableOpen = open && entry.reason !== null && DECIDABLE_REASONS.includes(entry.reason);
  const hasDecision = decision !== null;
  const group =
    open && entry.reason === 'unbekannte-rolle'
      ? view.groups.find((g) => g.kind === nk)
      : undefined;
  return {
    id: relationId(rel),
    entry,
    from: partyView(view, rel.from),
    to: partyView(view, rel.to),
    kindNorm: nk,
    caution: isCautionKind(nk),
    decision,
    staleNext,
    ruleExists,
    sameText: group?.count ?? 0,
    actions: {
      relevant:
        decidableRelation &&
        (decidableOpen ||
          entry.status === 'ignored-rule' ||
          entry.status === 'ignored-decision' ||
          entry.status === 'accepted-decision'),
      nichtRelevant:
        decidableRelation &&
        (decidableOpen || entry.status === 'ignored-rule' || entry.status === 'accepted-decision'),
      rule: decidableRelation && open && entry.reason === 'unbekannte-rolle' && !ruleExists,
      acknowledge:
        decidableRelation &&
        open &&
        (entry.reason === 'umfeld-geaendert' || entry.reason === 'umfeld-unbekannt') &&
        ruleExists &&
        !hasDecision,
      withdraw: hasDecision,
    },
  };
}

/* ---------------------------------------------------------------- query and pages */

const LIST_STATUS: Record<ListKind, readonly RelationStatus[]> = {
  offen: ['open'],
  entschieden: ['ignored-decision'],
  regel: ['ignored-rule'],
  angenommen: ['accepted-role', 'accepted-decision'],
};

export function listCount(view: ClarifyView, list: ListKind): number {
  const c = view.counts;
  return list === 'offen'
    ? c.open
    : list === 'entschieden'
      ? c.ignoredByDecision
      : list === 'regel'
        ? c.ignoredByRule
        : c.accepted;
}

/** The entries of one list, filtered by reason and a search over names, mandate numbers and relation text. */
export function queryEntries(view: ClarifyView, q: ClarifyQuery): RelationEntry[] {
  const wanted = LIST_STATUS[q.list];
  const needle = normalizeKind(q.search);
  const parties = view.snapshot.parties;
  const nameOf = (k: PartyKey): string => {
    const id = Object.hasOwn(parties, k) ? parties[k] : undefined;
    return id ? partyName(id) : k;
  };
  return view.entries.filter((e) => {
    if (!wanted.includes(e.status)) return false;
    if (q.list === 'offen' && q.reason !== 'alle' && e.reason !== q.reason) return false;
    if (needle === '') return true;
    const hay = normalizeKind(
      `${nameOf(e.relation.from)} ${nameOf(e.relation.to)} ${e.relation.kind}`,
    );
    return hay.includes(needle);
  });
}

export function pageCount(total: number, size = CLARIFY_PAGE_SIZE): number {
  return Math.max(1, Math.ceil(total / size));
}

/** Entries of page `page` (0-based, clamped). */
export function pageOf<T>(items: readonly T[], page: number, size = CLARIFY_PAGE_SIZE): T[] {
  const last = pageCount(items.length, size) - 1;
  const p = Math.max(0, Math.min(Math.floor(page), last));
  return items.slice(p * size, p * size + size);
}

/** The stale decisions as a list with the names of their parties. */
export function staleViews(view: ClarifyView): {
  stale: StaleDecision;
  from: PartyView;
  to: PartyView;
}[] {
  return view.clarification.resolved.stale.map((s) => ({
    stale: s,
    from: partyView(view, s.decision.from),
    to: partyView(view, s.decision.to),
  }));
}

/** Parties that occur only in relations marked 'nicht relevant': NOT screened any more. */
export function onlyIgnoredViews(view: ClarifyView): PartyView[] {
  return view.clarification.onlyIgnored.map((k) => partyView(view, k));
}
