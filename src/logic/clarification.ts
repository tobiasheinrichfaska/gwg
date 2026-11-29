import type { ImportResult, LegalFormQuestion } from './import.ts';
import {
  resolveRelations,
  screeningTargets,
  type Acknowledgement,
  type KindRule,
  type PartyIdentity,
  type PartyKey,
  type Relation,
  type RelevanceDecision,
  type NotScreened,
  type Resolved,
  type ScreeningTargets,
} from './relations.ts';

/**
 * Wiring of the import to the clarification list (`relations.ts`): the import delivers parties and relations,
 * this file hands them to `resolveRelations` and `screeningTargets`. No storage here: the decisions, rules and
 * acknowledgements come in as parameters (where they live, `local-vault`, is open).
 */

/**
 * What the clarification needs of an import result: the parties, relations and the lists around them. An `ImportResult` is one;
 * so is the stored `ClarificationSnapshot` (round 30), which keeps exactly these fields, so the list works on the stored stand.
 */
export type ClarificationSource = Pick<
  ImportResult,
  | 'relations'
  | 'parties'
  | 'mandateParties'
  | 'pendingMandateParties'
  | 'ambiguous'
  | 'unscreened'
  | 'legalFormQuestions'
>;

/** What the user has decided so far (all optional: a first run has nothing). */
export interface ClarificationStored {
  decisions?: readonly RelevanceDecision[];
  rules?: readonly KindRule[];
  acknowledged?: readonly Acknowledgement[];
}

/** Arguments of `resolveRelations` (in this order) and the parties `screeningTargets` must also screen. */
export interface ClarificationInput {
  relations: readonly Relation[];
  identities: Readonly<Record<PartyKey, PartyIdentity>>;
  decisions: readonly RelevanceDecision[];
  rules: readonly KindRule[];
  ambiguous: ReadonlySet<PartyKey>;
  acknowledged: readonly Acknowledgement[];
  /**
   * ONLY the parties of the accepted mandates (`ImportResult.mandateParties`): screened although no relation touches them
   * (`screeningTargets` option `alsoParties`). Every other party (persons, companies) reaches the screening through the
   * relations, not through this list.
   */
  alsoScreen: readonly PartyKey[];
  /** Parties of pending mandates (`ImportResult.pendingMandateParties`): screened provisionally (option `provisionalParties`). */
  provisionalScreen: readonly PartyKey[];
}

/** Input for `resolveRelations(relations, identities, decisions, rules, ambiguous, acknowledged)` from an import result. */
export function clarificationInput(
  result: ClarificationSource,
  stored: ClarificationStored = {},
): ClarificationInput {
  return {
    relations: result.relations,
    identities: result.parties,
    decisions: stored.decisions ?? [],
    rules: stored.rules ?? [],
    ambiguous: new Set(result.ambiguous),
    acknowledged: stored.acknowledged ?? [],
    alsoScreen: [...new Set(Object.values(result.mandateParties))].sort(),
    provisionalScreen: [...new Set(Object.values(result.pendingMandateParties))].sort(),
  };
}

/** `screeningTargets` plus the parties of rejected rows (`ImportResult.unscreened`) as `notScreened` 'zeile-abgelehnt'. */
export interface ClarificationScreening extends ScreeningTargets {
  notScreened: NotScreened[];
}

export interface Clarification {
  input: ClarificationInput;
  resolved: Resolved;
  screening: ClarificationScreening;
  /**
   * Parties of the import that are neither a screening target nor in `screening.notScreened`: they occur ONLY in
   * relations that a decision or a rule ignored ('nicht relevant'), by design of `screeningTargets`. Shown on purpose:
   * nothing disappears without a trace. Sorted.
   */
  onlyIgnored: PartyKey[];
  /** The unknown legal forms of the import, passed through (the mandate rows stay rejected). */
  legalFormQuestions: LegalFormQuestion[];
}

/**
 * Runs the whole clarification for an import result: `resolveRelations` over its relations, then
 * `screeningTargets` over the accepted AND open ones (plus the accepted mandates themselves, plus the pending mandates
 * provisionally). Every relation ends up in exactly one list of `resolved`; every party of `result.parties` is a screening
 * target, in `notScreened` or in `onlyIgnored`. Every entry of `result.unscreened` (a party from a rejected row) is added
 * to `screening.notScreened` as 'zeile-abgelehnt' with a synthetic key 'zeile:<source>:<line>:<n>': never silent.
 */
export function clarify(
  result: ClarificationSource,
  stored: ClarificationStored = {},
  options: { maxDepth?: number } = {},
): Clarification {
  const input = clarificationInput(result, stored);
  const resolved = resolveRelations(
    input.relations,
    input.identities,
    input.decisions,
    input.rules,
    input.ambiguous,
    input.acknowledged,
  );
  const base = screeningTargets(resolved.accepted, resolved.open, input.identities, {
    ...options,
    alsoParties: input.alsoScreen,
    provisionalParties: input.provisionalScreen,
  });
  const perLine = new Map<string, number>();
  const rows: NotScreened[] = result.unscreened.map((u) => {
    const tag = `${u.source}:${u.line}`;
    const n = perLine.get(tag) ?? 0;
    perLine.set(tag, n + 1);
    return {
      party: `zeile:${tag}:${n}`,
      reason: 'zeile-abgelehnt',
      line: u.line,
      source: u.source,
      rowReason: u.reason,
      identity: u.identity,
    };
  });
  const screening: ClarificationScreening = {
    targets: base.targets,
    notScreened: [...base.notScreened, ...rows],
  };
  const seen = new Set<PartyKey>([
    ...screening.targets.map((t) => t.key),
    ...screening.notScreened.map((n) => n.party),
  ]);
  const onlyIgnored = Object.keys(result.parties)
    .filter((k) => !seen.has(k))
    .sort();
  return { input, resolved, screening, onlyIgnored, legalFormQuestions: result.legalFormQuestions };
}
