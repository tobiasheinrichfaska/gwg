import { SCREEN_ENDED_MANDATES } from './config.ts';
import { originLookup } from './origin.ts';
import { mandateIdentity, type ImportResult, type LegalFormQuestion } from './import.ts';
import type { DateKey, Mandate, PersonRole } from './model.ts';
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

/** One relation of a dropped party, in words (the other party by name, no keys). */
export interface DroppedRelation {
  /** Relation text as stored. */
  kind: string;
  /** Name of the other party. */
  other: string;
  /** true = the dropped party held the role at `other` (`Relation.from`); false = `other` held it at the dropped party. */
  outgoing: boolean;
  role: PersonRole | null;
}

/**
 * A party the LAST import did not show any more although an earlier one did (round 32). It is NOT forgotten: it stays a screening
 * target ('vorlaeufig', "nicht mehr im Import") until the user confirms that it has left (`dismissDropped`) or a later import shows it
 * again (then the record is deleted). Decisions about its relations are no longer applied (their relations are gone: 'veraltet').
 */
export interface DroppedParty {
  key: PartyKey;
  identity: PartyIdentity;
  /** Mandate numbers it hung on (sample, at most `SCREENING_ORIGIN_SAMPLE`). */
  mandates: string[];
  /** Its last relations (at most `MAX_DROPPED_RELATIONS`). */
  relations: DroppedRelation[];
  /** Day of the import that no longer showed it. */
  since: DateKey;
}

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
> & {
  /** Parties that dropped out of an import (stored snapshots only; round 32). */
  dropped?: readonly DroppedParty[];
};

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
  /**
   * Round 36: parties that hang ONLY on ended (inactive) mandates and are not screened by the firm's rule (`SCREEN_ENDED_MANDATES` false).
   * Reason 'mandat-beendet'; never silent (shown, counted, in the targets file); not part of `notScreened` (that list is "cannot be screened").
   */
  endedSkipped: NotScreened[];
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
  /**
   * Where a screening target comes from beyond the relations (round 32): `dropped` = no longer in the import (still screened, provisional),
   * `noRelationData` = a stored mandate the snapshot knows nothing about (screened as client, its shareholders/representatives are missing
   * until an import with a persons file), `endedMandates` = party keys of INACTIVE stored mandates (they stay screened: when in doubt too much).
   */
  extras: {
    dropped: PartyKey[];
    noRelationData: PartyKey[];
    endedMandates: PartyKey[];
    /** Round 36: only-ended parties that stay screened because of an undecided stored hit (`keepScreened`). */
    endedKept: PartyKey[];
  };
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
  options: {
    maxDepth?: number;
    mandates?: readonly Mandate[];
    /** Screen parties of ended mandates too (default `SCREEN_ENDED_MANDATES`). */
    screenEnded?: boolean;
    /** Party keys that stay screened although all their mandates are ended (undecided stored hits). */
    keepScreened?: ReadonlySet<PartyKey>;
  } = {},
): Clarification {
  const base0 = clarificationInput(result, stored);
  const identities: Record<PartyKey, PartyIdentity> = Object.assign(
    Object.create(null) as Record<PartyKey, PartyIdentity>,
    base0.identities,
  );
  const alsoScreen = new Set(base0.alsoScreen);
  const provisionalScreen = new Set(base0.provisionalScreen);
  const extras: Clarification['extras'] = {
    dropped: [],
    noRelationData: [],
    endedMandates: [],
    endedKept: [],
  };
  // every STORED mandate is a party, also when the stored relations do not know it (an import without persons file)
  for (const m of options.mandates ?? []) {
    const known = Object.hasOwn(result.mandateParties, m.id)
      ? result.mandateParties[m.id]
      : undefined;
    let key = known;
    if (key === undefined) {
      key = `mandat:${m.id}`;
      identities[key] = mandateIdentity(m);
      alsoScreen.add(key);
      extras.noRelationData.push(key);
    } else if (!m.active) alsoScreen.add(key);
    if (!m.active) extras.endedMandates.push(key);
  }
  for (const d of result.dropped ?? []) {
    if (Object.hasOwn(identities, d.key)) continue;
    identities[d.key] = d.identity;
    provisionalScreen.add(d.key);
    extras.dropped.push(d.key);
  }
  // the relations are judged against the identities of the stored relations ONLY (a dropped party must not make its old decisions fit again:
  // they stay 'veraltet'); the screening also knows the parties added above
  const input: ClarificationInput = {
    ...base0,
    alsoScreen: [...alsoScreen].sort(),
    provisionalScreen: [...provisionalScreen].sort(),
  };
  const resolved = resolveRelations(
    input.relations,
    input.identities,
    input.decisions,
    input.rules,
    input.ambiguous,
    input.acknowledged,
  );
  const { screenEnded, keepScreened, ...baseOptions } = options;
  const base = screeningTargets(resolved.accepted, resolved.open, identities, {
    ...baseOptions,
    alsoParties: input.alsoScreen,
    provisionalParties: input.provisionalScreen,
  });
  // round 36: parties that hang only on ENDED mandates are not screened (firm rule), but listed; a party with an undecided hit stays screened
  const endedSkipped: NotScreened[] = [];
  let targets = base.targets;
  if (!(screenEnded ?? SCREEN_ENDED_MANDATES) && (options.mandates ?? []).some((m) => !m.active)) {
    const origin = originLookup(result, options.mandates ?? []);
    targets = [];
    for (const t of base.targets) {
      const o = origin(t.key);
      if (o.mandateCount === 0 || o.endedCount !== o.mandateCount) targets.push(t);
      else if (keepScreened?.has(t.key)) {
        targets.push(t);
        extras.endedKept.push(t.key);
      } else
        endedSkipped.push({
          party: t.key,
          reason: 'mandat-beendet',
          ...(Object.hasOwn(identities, t.key)
            ? { identity: identities[t.key] as PartyIdentity }
            : {}),
        });
    }
  }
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
    targets,
    notScreened: [...base.notScreened, ...rows],
    endedSkipped,
  };
  const seen = new Set<PartyKey>([
    ...screening.targets.map((t) => t.key),
    ...screening.notScreened.map((n) => n.party),
    ...endedSkipped.map((n) => n.party),
  ]);
  extras.dropped.sort();
  extras.noRelationData.sort();
  extras.endedMandates.sort();
  extras.endedKept.sort();
  const onlyIgnored = Object.keys(result.parties)
    .filter((k) => !seen.has(k))
    .sort();
  return {
    input,
    resolved,
    screening,
    onlyIgnored,
    legalFormQuestions: result.legalFormQuestions,
    extras,
  };
}
