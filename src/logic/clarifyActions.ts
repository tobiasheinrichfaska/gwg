import { MAX_DECISIONS, MAX_KIND_RULES } from './config.ts';
import { clarify, type Clarification } from './clarification.ts';
import { PREVIEW_REASON, checkEditReason } from './edit.ts';
import { fail, ok, type DateKey, type Mandate, type PersonRole, type Result } from './model.ts';
import { planMandatesUpdate, planReplace, type SnapshotPlan } from './dropped.ts';
import { identityName } from './origin.ts';
import {
  acknowledge,
  acknowledgeMany,
  appendAcknowledgeLog,
  buildContextIndex,
  coreRoleOf,
  decide,
  makeRule,
  mergeAcknowledgements,
  normalizeKind,
  resolveRelations,
  withdrawDecision,
  type AcknowledgeLog,
  type KindRule,
  type PartyIdentity,
  type Relation,
} from './relations.ts';
import { undecidedHitParties } from './sanctionState.ts';
import type { ClarificationSnapshot } from './snapshot.ts';
import { isDateKey } from './time.ts';
import {
  appendAuditLogs,
  logWithdraw,
  recordEntry,
  type AppState,
  type AuditLogEntry,
} from './store.ts';

/**
 * The actions of the clarification list on the STORED state (round 30): decide a relation, make a rule for a relation text,
 * acknowledge a rule hit, withdraw a decision. Pure functions `AppState -> Result<AppState>` over the functions of `relations.ts`;
 * each action needs a reason (`checkEditReason`), writes exactly ONE audit log entry (kinds 'decision-made', 'rule-made',
 * 'acknowledged', 'decision-withdrawn', whole record canonical in `data.json`) and refuses 'too-large' without partial application
 * when the log or a list is full. No save, no clock.
 */

/** The clarification of the stored state, or null when no relations are stored yet. */
/**
 * The stored relations, or (round 32) an EMPTY snapshot when none are stored but mandates are (a state from before the snapshot existed, a
 * backup): every stored mandate is screened as a client anyway, so the screening must not read "nothing stored". null = no relations and no mandates.
 */
export function effectiveSnapshot(state: AppState): ClarificationSnapshot | null {
  const s = state.clarification;
  if (s !== null && s !== undefined) return s;
  if (!Array.isArray(state.mandates) || state.mandates.length === 0) return null;
  const none = () => Object.create(null) as Record<string, never>;
  return {
    importedOn: state.savedOn,
    source: 'csv',
    parties: none(),
    mandateParties: none(),
    pendingMandateParties: none(),
    relations: [],
    ambiguous: [],
    legalFormQuestions: [],
    unscreened: [],
    dropped: [],
  };
}

export function clarifyState(
  state: AppState,
  options: { screenEnded?: boolean } = {},
): Clarification | null {
  const s = effectiveSnapshot(state);
  if (s === null) return null;
  // round 36: parties of ended mandates are not screened, except those with an undecided stored hit (unknown hits: nobody is dropped)
  const undecided = undecidedHitParties(state.sanctions);
  return clarify(
    s,
    {
      decisions: state.decisions.decisions,
      rules: state.decisions.rules,
      acknowledged: state.decisions.acknowledged,
    },
    // round 32: every stored mandate is a screening target, also one the stored relations do not know
    {
      mandates: Array.isArray(state.mandates) ? state.mandates : [],
      ...(options.screenEnded !== undefined || undecided === null
        ? { screenEnded: options.screenEnded ?? true }
        : {}),
      ...(undecided !== null ? { keepScreened: undecided } : {}),
    },
  );
}

export type ClarifyAction =
  | { kind: 'relevant'; relation: Relation; asRole: PersonRole }
  | { kind: 'nicht-relevant'; relation: Relation; confirmed: boolean }
  | { kind: 'rule'; text: string; confirmed: boolean }
  | { kind: 'acknowledge'; relation: Relation }
  | { kind: 'withdraw'; relation: Pick<Relation, 'from' | 'to' | 'kind'> }
  | { kind: 'remove-rule'; text: string };

export const CLARIFY_ENTRY_KINDS = [
  'decision-made',
  'rule-made',
  'acknowledged',
  'decision-withdrawn',
  'rule-removed',
] as const;

export interface ActionOutcome {
  state: AppState;
  entry: AuditLogEntry;
  /** Acknowledgements made by the action (a rule: the first run for its text; 'acknowledge': 1). */
  acknowledged: number;
  /** 'remove-rule' only: see `RuleRemoval`. */
  removal?: Omit<RuleRemoval, 'state' | 'entry'>;
}

const sameRelation = (a: Pick<Relation, 'from' | 'to' | 'kind'>, b: Relation) =>
  a.from === b.from && a.to === b.to && a.kind === b.kind;

/** A relation the user may decide on: stored, direction known, two different known parties, not ambiguous, not a core role. */
function decidable(snap: ClarificationSnapshot, r: Relation): Relation | null {
  const found = snap.relations.find((x) => sameRelation(x, r));
  if (!found) return null;
  if (found.directionUnclear === true || found.from === found.to) return null;
  if (found.role !== null || coreRoleOf(found.kind) !== null) return null;
  if (!Object.hasOwn(snap.parties, found.from) || !Object.hasOwn(snap.parties, found.to))
    return null;
  const amb = new Set(snap.ambiguous);
  if (amb.has(found.from) || amb.has(found.to)) return null;
  return found;
}

function finish(
  state: AppState,
  patch: Partial<AppState['decisions']>,
  entry: Result<AuditLogEntry>,
  acknowledged: number,
): Result<ActionOutcome> {
  if (!entry.ok) return entry;
  const logs = appendAuditLogs(state.logs, [entry.value]);
  if (!logs.ok) return logs;
  const last = logs.value[logs.value.length - 1] as AuditLogEntry;
  return ok({
    state: { ...state, decisions: { ...state.decisions, ...patch }, logs: logs.value },
    entry: last,
    acknowledged,
  });
}

/**
 * Applies one action to the state (the relations come from `state.clarification`). Refusals: 'bad-response' (no stored relations
 * or a state of the wrong shape), 'bad-date', 'bad-edit-reason', 'bad-decision' (relation not stored, not decidable, no rule for an
 * acknowledgement, unknown decision), 'needs-confirmation' (caution text without confirmation), 'core-role-rule', 'duplicate-id'
 * (a rule for this text exists), 'too-large' (decisions, rules, acknowledgements or log full).
 */
export function applyClarifyAction(
  state: AppState,
  action: ClarifyAction,
  today: DateKey,
  reason: string,
): Result<ActionOutcome> {
  const snap = state?.clarification;
  if (!snap || !state.decisions) return fail('bad-response');
  if (!isDateKey(today)) return fail('bad-date');
  const why = checkEditReason(reason);
  if (!why.ok) return why;
  const text = why.value;
  const d = state.decisions;

  if (action.kind === 'relevant' || action.kind === 'nicht-relevant') {
    const rel = decidable(snap, action.relation);
    if (!rel) return fail('bad-decision');
    const made =
      action.kind === 'relevant'
        ? decide(rel, 'relevant', action.asRole, today, text, snap.parties, undefined, false)
        : decide(
            rel,
            'nicht-relevant',
            undefined,
            today,
            text,
            snap.parties,
            undefined,
            action.confirmed === true,
            buildContextIndex(snap.relations),
          );
    if (!made.ok) return made;
    const same = (x: { from: string; to: string; kind: string }) =>
      x.from === made.value.from && x.to === made.value.to && x.kind === made.value.kind;
    const replaced = d.decisions.find(same) ?? null;
    const list = [...d.decisions.filter((x) => !same(x)), made.value];
    if (list.length > MAX_DECISIONS) return fail('too-large');
    return finish(
      state,
      { decisions: list },
      recordEntry(
        today,
        'decision-made',
        `Beziehung „${made.value.kind}“ entschieden: ${action.kind === 'relevant' ? 'relevant' : 'nicht relevant'}`,
        { decision: made.value, replaced, reason: text },
      ),
      0,
    );
  }

  if (action.kind === 'rule') {
    if (typeof action.text !== 'string') return fail('bad-decision');
    const rule = makeRule(action.text, today, text, action.confirmed === true);
    if (!rule.ok) return rule;
    if (d.rules.some((r) => r.kind === rule.value.kind)) return fail('duplicate-id');
    if (d.rules.length >= MAX_KIND_RULES) return fail('too-large');
    const rules = [...d.rules, rule.value];
    // first run: every relation of this text that the rule now hides needs one acknowledgement of its environment
    const after = resolveRelations(
      snap.relations,
      snap.parties,
      d.decisions,
      rules,
      new Set(snap.ambiguous),
      d.acknowledged,
    );
    const hits = after.open
      .filter(
        (o) =>
          o.reason === 'umfeld-unbekannt' && normalizeKind(o.relation.kind) === rule.value.kind,
      )
      .map((o) => o.relation);
    const many = acknowledgeMany(hits, buildContextIndex(snap.relations), today, text, rules);
    if (!many.ok) return many;
    const merged = mergeAcknowledgements(d.acknowledged, many.value.acknowledged);
    if (!merged.ok) return merged;
    let logs: AcknowledgeLog[] = d.acknowledgeLogs;
    const count = many.value.log.count;
    if (count > 0) {
      const appended = appendAcknowledgeLog(d.acknowledgeLogs, many.value.log);
      if (appended.ok) logs = appended.value;
      else if (appended.reason !== 'duplicate-id') return appended;
    }
    return finish(
      state,
      { rules, acknowledged: merged.value, acknowledgeLogs: logs },
      recordEntry(today, 'rule-made', `Regel für Beziehungstext „${rule.value.kind}“ angelegt`, {
        rule: rule.value,
        acknowledgeLog: count > 0 ? many.value.log : null,
        skipped: many.value.skipped.length,
        reason: text,
      }),
      count,
    );
  }

  if (action.kind === 'acknowledge') {
    const found = snap.relations.find((x) => sameRelation(x, action.relation));
    if (!found) return fail('bad-decision');
    const ack = acknowledge(found, buildContextIndex(snap.relations), today, text, d.rules);
    if (!ack.ok) return ack;
    const merged = mergeAcknowledgements(d.acknowledged, [ack.value]);
    if (!merged.ok) return merged;
    return finish(
      state,
      { acknowledged: merged.value },
      recordEntry(today, 'acknowledged', `Regeltreffer „${ack.value.kind}“ quittiert`, {
        acknowledgement: ack.value,
      }),
      1,
    );
  }

  if (action.kind === 'remove-rule') {
    if (typeof action.text !== 'string') return fail('bad-decision');
    const r = removeRule(state, action.text, today, reason);
    if (!r.ok) return r;
    const { state: ns, entry, ...removal } = r.value;
    return ok({ state: ns, entry, acknowledged: 0, removal });
  }

  if (action.kind === 'withdraw') {
    const w = withdrawDecision(d.decisions, action.relation, today, text);
    if (!w.ok) return w;
    return finish(state, { decisions: w.value.decisions }, logWithdraw(w.value.log), 0);
  }
  return fail('bad-decision');
}

/* ---------------------------------------------------------------- removing a rule (round 31) */

/** What `removeRule` did (the new state, the one log entry and the numbers shown to the user). */
export interface RuleRemoval {
  state: AppState;
  entry: AuditLogEntry;
  /** The removed rule, complete. */
  rule: KindRule;
  /** The acknowledgements of the rule's hits that were removed with it. */
  acknowledgementsRemoved: number;
  /** Relations with this text that were hidden by the rule (or waited for its acknowledgement) and are open again ('unbekannte-rolle'). */
  reopened: number;
  /** Up to five of them. */
  examples: Relation[];
}

/** How many relation examples `removeRule` lists. */
export const RULE_REMOVAL_EXAMPLES = 5;

/**
 * Removes the rule for a relation text AND its acknowledgements (an acknowledgement exists only for a rule hit). The relations that carried the
 * text and were hidden by the rule (or waited for their acknowledgement) are open again as 'unbekannte-rolle'; decisions of single relations
 * stay (a decision always wins over a rule), core roles are never touched. A reason is mandatory (`checkEditReason`), exactly ONE log
 * entry 'rule-removed' (the rule complete, numbers, reason) is written, 'too-large' when the log is full (nothing changes). The collective
 * logs of the first run (`acknowledgeLogs`) stay: they are history. Works without stored relations (then `reopened` is 0). Refusals:
 * 'bad-date', 'bad-response' (state of the wrong shape), 'bad-edit-reason', 'bad-decision' (no rule for this text), 'too-large'.
 */
export function removeRule(
  state: AppState,
  kind: string,
  today: DateKey,
  reason: string,
): Result<RuleRemoval> {
  const d = state?.decisions;
  if (!d || !Array.isArray(d.rules) || !Array.isArray(d.acknowledged) || !Array.isArray(state.logs))
    return fail('bad-response');
  if (!isDateKey(today)) return fail('bad-date');
  const why = checkEditReason(reason);
  if (!why.ok) return why;
  if (typeof kind !== 'string') return fail('bad-decision');
  const nk = normalizeKind(kind);
  const rule = d.rules.find((r) => r.kind === nk);
  if (!rule) return fail('bad-decision');
  const rules = d.rules.filter((r) => r.kind !== nk);
  const acknowledged = d.acknowledged.filter((a) => a.kind !== nk);
  const acknowledgementsRemoved = d.acknowledged.length - acknowledged.length;
  const next: AppState = { ...state, decisions: { ...d, rules, acknowledged } };
  let reopened = 0;
  const examples: Relation[] = [];
  const before = clarifyState(state);
  const after = clarifyState(next);
  if (before && after) {
    const was = new Set<Relation>();
    for (const i of before.resolved.ignored)
      if (i.by === 'regel' && i.kind === nk) was.add(i.relation);
    for (const o of before.resolved.open)
      if (
        o.reason !== 'unbekannte-rolle' &&
        normalizeKind(o.relation.kind) === nk &&
        !decidedAlready(d, o.relation)
      )
        was.add(o.relation);
    for (const o of after.resolved.open) {
      if (o.reason !== 'unbekannte-rolle' || !was.has(o.relation)) continue;
      reopened++;
      if (examples.length < RULE_REMOVAL_EXAMPLES) examples.push(o.relation);
    }
  }
  const entry = recordEntry(today, 'rule-removed', `Regel für Beziehungstext „${nk}“ entfernt`, {
    rule,
    acknowledgementsRemoved,
    reopened,
    reason: why.value,
  });
  if (!entry.ok) return entry;
  const logs = appendAuditLogs(state.logs, [entry.value]);
  if (!logs.ok) return logs;
  const last = logs.value[logs.value.length - 1] as AuditLogEntry;
  return ok({
    state: { ...next, logs: logs.value },
    entry: last,
    rule,
    acknowledgementsRemoved,
    reopened,
    examples,
  });
}

/** A decision of exactly this relation exists (it is not a rule hit, so it is never "reopened by removing the rule"). */
const decidedAlready = (d: AppState['decisions'], r: Relation): boolean =>
  d.decisions.some((x) => x.from === r.from && x.to === r.to && x.kind === normalizeKind(r.kind));

/* ---------------------------------------------------------------- effect */

export interface TargetRef {
  key: string;
  name: string;
  kind: 'person' | 'gesellschaft';
}

export interface ClarifyEffect {
  open: { before: number; after: number };
  ignored: { before: number; after: number };
  accepted: { before: number; after: number };
  /** Decisions that no longer fit (`Resolved.stale`). */
  stale: { before: number; after: number };
  /** Relations that land in another list or open for another reason. */
  changedRelations: number;
  /** Parties that were sanctions-screening targets and are NOT any more ("Person X wird nicht mehr geprüft"). */
  notScreenedAnymore: TargetRef[];
  /** Parties that are screening targets now and were not before ("wird wieder geprüft"). */
  screenedAgain: TargetRef[];
  /** Acknowledgements the action makes. */
  acknowledged: number;
}

const bucketOf = (c: Clarification): Map<Relation, string> => {
  const m = new Map<Relation, string>();
  for (const a of c.resolved.accepted) m.set(a.relation, `accepted:${a.by}`);
  for (const i of c.resolved.ignored) m.set(i.relation, `ignored:${i.by}`);
  for (const o of c.resolved.open) m.set(o.relation, `open:${o.reason}`);
  return m;
};

/** What changes between two clarifications of the SAME relations (before and after an action). */
export function clarifyEffect(
  before: Clarification,
  after: Clarification,
  acknowledged = 0,
): ClarifyEffect {
  const b = bucketOf(before);
  const a = bucketOf(after);
  let changed = 0;
  for (const [r, v] of b) if (a.get(r) !== v) changed++;
  const ref = (t: Clarification['screening']['targets'][number]): TargetRef => ({
    key: t.key,
    name: t.name,
    kind: t.kind,
  });
  const was = new Map(before.screening.targets.map((t) => [t.key, t]));
  const now = new Map(after.screening.targets.map((t) => [t.key, t]));
  return {
    open: { before: before.resolved.open.length, after: after.resolved.open.length },
    ignored: { before: before.resolved.ignored.length, after: after.resolved.ignored.length },
    accepted: { before: before.resolved.accepted.length, after: after.resolved.accepted.length },
    stale: { before: before.resolved.stale.length, after: after.resolved.stale.length },
    changedRelations: changed,
    notScreenedAnymore: [...was].filter(([k]) => !now.has(k)).map(([, t]) => ref(t)),
    screenedAgain: [...now].filter(([k]) => !was.has(k)).map(([, t]) => ref(t)),
    acknowledged,
  };
}

/**
 * The effect of an action without saving: applies it with a placeholder reason and compares the clarification before and after.
 * Pass `before` (the clarification of `state`) to save one run. A refusal is returned as it is.
 */
export function previewClarifyAction(
  state: AppState,
  action: ClarifyAction,
  today: DateKey,
  before: Clarification | null = clarifyState(state),
): Result<{ outcome: ActionOutcome; effect: ClarifyEffect }> {
  if (before === null) return fail('bad-response');
  const outcome = applyClarifyAction(state, action, today, PREVIEW_REASON);
  if (!outcome.ok) return outcome;
  const after = clarifyState(outcome.value.state);
  if (after === null) return fail('bad-response');
  return ok({
    outcome: outcome.value,
    effect: clarifyEffect(before, after, outcome.value.acknowledged),
  });
}

/* ---------------------------------------------------------------- replacing the snapshot */

export interface SnapshotStand {
  relations: number;
  parties: number;
  open: number;
  stale: number;
}

/** A decision that no longer fits the new stand, in words (names of both parties, no keys). */
export interface StaleView {
  kind: string;
  from: string;
  to: string;
  why: string;
}

export interface SnapshotReplacePreview {
  before: SnapshotStand | null;
  after: SnapshotStand;
  /** Who leaves, comes or returns (names; see `SnapshotPlan`). */
  plan: SnapshotPlan;
  /** Decisions that become 'veraltet' through this import (they were fine before), by names. */
  newlyStale: StaleView[];
}

const standOf = (state: AppState): SnapshotStand | null => {
  const c = clarifyState(state);
  return c === null
    ? null
    : {
        relations: c.input.relations.length,
        parties: Object.keys(c.input.identities).length,
        open: c.resolved.open.length,
        stale: c.resolved.stale.length,
      };
};

const staleKey = (d: { from: string; to: string; kind: string }) =>
  JSON.stringify([d.from, d.to, d.kind]);

/**
 * What storing `snapshot` does, for the preview (nothing is saved): the planned stored snapshot (parties that fall out become `dropped`,
 * see `dropped.ts`), numbers before and after (decisions and rules are checked against the new stand) and names. `withRelations` false =
 * an import without a persons file (`planMandatesUpdate`). `mandates` = the stored mandates AFTER the merge (pass `merge.mandates`; default
 * the state's own).
 */
export function previewSnapshotReplace(
  state: AppState,
  snapshot: ClarificationSnapshot,
  options: { mandates?: readonly Mandate[]; withRelations?: boolean; today?: DateKey } = {},
): Result<SnapshotReplacePreview> {
  const mandates = options.mandates ?? state.mandates;
  const today = options.today ?? state.savedOn;
  const plan = (options.withRelations === false ? planMandatesUpdate : planReplace)(
    state.clarification,
    snapshot,
    mandates,
    today,
  );
  if (!plan.ok) return plan;
  const next: AppState = { ...state, clarification: plan.value.snapshot, mandates: [...mandates] };
  const before = standOf(state);
  const after = standOf(next) as SnapshotStand;
  const b = clarifyState(state);
  const a = clarifyState(next);
  const newlyStale: StaleView[] = [];
  if (a) {
    const was = new Set((b?.resolved.stale ?? []).map((s) => staleKey(s.decision)));
    const ids = Object.assign(
      Object.create(null) as Record<string, PartyIdentity>,
      state.clarification?.parties ?? {},
      a.input.identities,
    );
    const name = (k: string) => (Object.hasOwn(ids, k) ? identityName(ids[k] as PartyIdentity) : k);
    for (const s of a.resolved.stale) {
      if (was.has(staleKey(s.decision))) continue;
      newlyStale.push({
        kind: s.decision.kind,
        from: name(s.decision.from),
        to: name(s.decision.to),
        why: s.why,
      });
    }
  }
  return ok({ before, after, plan: plan.value, newlyStale });
}

/**
 * Stores the relations of an import and writes one log entry: 'relations-replaced' (an import WITH a persons file: `snapshot` replaces the old
 * stand; parties that fall out are carried as `dropped`, see `planReplace`) or 'relations-updated' (`withRelations` false, an import
 * WITHOUT a persons file: relations and relation parties stay, questions, pending mandate parties and rejected rows are updated, see
 * `planMandatesUpdate`; without an old snapshot the new one is created with no relations). Decisions, rules and acknowledgements stay.
 * `state.mandates` must already be the merged mandates (call it after `applyMerge`). 'too-large' when the log or the dropped list is full
 * (nothing changes).
 */
export function applyClarificationSnapshot(
  state: AppState,
  snapshot: ClarificationSnapshot,
  today: DateKey,
  withRelations = true,
): Result<AppState> {
  if (!Array.isArray(state?.logs)) return fail('bad-response');
  if (!isDateKey(today)) return fail('bad-date');
  const before = state.clarification;
  const plan = (withRelations ? planReplace : planMandatesUpdate)(
    before,
    snapshot,
    state.mandates,
    today,
  );
  if (!plan.ok) return plan;
  const stored = plan.value.snapshot;
  const sample = plan.value.gone
    .slice(0, 5)
    .map((g) => g.name)
    .join('; ')
    .slice(0, 190);
  const entry: AuditLogEntry = {
    at: today,
    kind: withRelations ? 'relations-replaced' : 'relations-updated',
    text: withRelations
      ? `Beziehungen ersetzt: ${stored.relations.length} Beziehungen, ${Object.keys(stored.parties).length} Beteiligte, ${plan.value.gone.length} nicht mehr im Import`
      : `Fragen und abgelehnte Zeilen aktualisiert (Beziehungen unverändert), ${plan.value.gone.length} nicht mehr im Import`,
    data: {
      source: stored.source,
      relations: stored.relations.length,
      parties: Object.keys(stored.parties).length,
      beforeRelations: before ? before.relations.length : 0,
      beforeParties: before ? Object.keys(before.parties).length : 0,
      beforeImportedOn: before ? before.importedOn : null,
      dropped: plan.value.gone.length,
      droppedAll: stored.dropped.length,
      reappeared: plan.value.reappeared.length,
      droppedSample: sample,
    },
  };
  const logs = appendAuditLogs(state.logs, [entry]);
  if (!logs.ok) return logs;
  return ok({ ...state, clarification: stored, logs: logs.value });
}
