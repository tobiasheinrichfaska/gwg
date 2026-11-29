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
  type Resolved,
  type ScreeningTargets,
} from './relations.ts';

/**
 * Wiring of the import to the clarification list (`relations.ts`): the import delivers parties and relations,
 * this file hands them to `resolveRelations` and `screeningTargets`. No storage here: the decisions, rules and
 * acknowledgements come in as parameters (where they live, `local-vault`, is open).
 */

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
  /** The parties of the mandates themselves: screened although no relation touches them (`screeningTargets` option `alsoParties`). */
  alsoScreen: readonly PartyKey[];
}

/** Input for `resolveRelations(relations, identities, decisions, rules, ambiguous, acknowledged)` from an import result. */
export function clarificationInput(
  result: ImportResult,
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
  };
}

export interface Clarification {
  input: ClarificationInput;
  resolved: Resolved;
  screening: ScreeningTargets;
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
 * `screeningTargets` over the accepted AND open ones (plus the mandates themselves). Every relation ends up in exactly
 * one list of `resolved`; every party of `result.parties` is a screening target, in `notScreened` or in `onlyIgnored`.
 */
export function clarify(
  result: ImportResult,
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
  const screening = screeningTargets(resolved.accepted, resolved.open, input.identities, {
    ...options,
    alsoParties: input.alsoScreen,
  });
  const seen = new Set<PartyKey>([
    ...screening.targets.map((t) => t.key),
    ...screening.notScreened.map((n) => n.party),
  ]);
  const onlyIgnored = Object.keys(result.parties)
    .filter((k) => !seen.has(k))
    .sort();
  return { input, resolved, screening, onlyIgnored, legalFormQuestions: result.legalFormQuestions };
}
