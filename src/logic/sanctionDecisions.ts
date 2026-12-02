import {
  MAX_SANCTION_DECISIONS,
  MAX_SANCTION_SCREENED,
  MAX_SANCTION_STORED_HITS,
  SANCTION_DECISIONS,
  SANCTION_EXCLUSIONS,
  SANCTION_LIST_MAX_AGE_DAYS,
} from './config.ts';
import { clarifyState, effectiveSnapshot } from './clarifyActions.ts';
import { checkEditReason } from './edit.ts';
import { fail, ok, type DateKey, type Result } from './model.ts';
import { identityName } from './origin.ts';
import { identitySegment, type PartyIdentity } from './relations.ts';
import { hash64 } from './sanctionFp.ts';
import type { RunResult, SanctionHit, SanctionTarget } from './sanctionIndex.ts';
import type { ListMeta } from './sanctionList.ts';
import {
  decisionFor,
  emptySanctions,
  openSanctionCounts,
  type SanctionDecision,
  type SanctionDecisionKind,
  type SanctionExclusion,
  type SanctionHitKey,
  type SanctionRun,
  type SanctionSnapshot,
} from './sanctionState.ts';
import {
  sha256Hex,
  appendAuditLog,
  appendAuditLogs,
  recordEntry,
  type AppState,
  type AuditLogEntry,
} from './store.ts';
import { daysBetween, isDateKey } from './time.ts';

/*
 * Resolving sanctions hits and keeping the check fresh (round 34). The tool DECIDES NOTHING LEGALLY: it finds hits, and it records which human decided what, why, and
 * on which two texts. Pure functions on `AppState` (no save, no clock); the UI saves through `AppController.commitChecked`.
 *
 *  - A decision belongs to (party key, list entry id) and is valid only while the party fingerprint (name, birth date, legal form / register number) AND the entry
 *    fingerprint (names, birth dates) are the ones it was made for; any change makes the hit OPEN again ("stale"). A new list therefore reopens only hits whose
 *    entry changed (the diff is the fingerprint comparison).
 *  - "Falschtreffer" needs an exclusion reason from the fixed list and a written reason; a RED hit (strong name AND the full birth date equal) also needs the second,
 *    explicit confirmation. "Treffer bestätigt" needs a written reason and shows the notice (block, report by the responsible person; gwg reports nothing).
 *    "Zurückgestellt" needs a reason and stays on the task list.
 *  - Every decision and every withdrawal is ONE log entry (`sanction-decision`, `sanction-decision-withdrawn`) holding both sides as text; a full log refuses
 *    'too-large' without partial application.
 */

/* ---------------------------------------------------------------- targets and fingerprints */

const has = (o: object, k: string): boolean => Object.hasOwn(o, k);

/** Fingerprint of a party: kind, normalized name, birth date, legal form and register number (as the clarification keys them). */
export function targetFingerprint(
  t: { kind: 'person' | 'gesellschaft'; name: string; birth: string | null },
  identity?: PartyIdentity,
): string {
  const seg = identity
    ? identitySegment(identity)
    : `${t.kind}|${t.name.toLowerCase().replace(/\s+/g, ' ').trim()}|${t.birth ?? ''}`;
  return `t1:${hash64(`${t.kind}|${seg}`)}`;
}

export interface SanctionTargets {
  targets: SanctionTarget[];
  /** Parties the clarification cannot screen at all (no identity, rejected row): listed on the page, never silent. */
  notScreened: number;
  /** Round 36: parties of ended mandates, not screened by the firm's rule (listed, counted; NOT part of `notScreened`). */
  endedNotScreened: number;
  /** Parties that only occur in "not relevant" relations (not screened by design). */
  onlyIgnored: number;
}

const memo = new WeakMap<object, SanctionTargets>();

/**
 * The parties the comparison has to cover: `clarifyState(state).screening.targets` (accepted AND open relations, every stored mandate, dropped parties) as
 * `SanctionTarget`s with their fingerprint. Cached per state object. `null` stand (no mandates, no relations) = no targets.
 */
export function sanctionTargetsOf(state: AppState): SanctionTargets {
  const hit = memo.get(state);
  if (hit) return hit;
  const snap = effectiveSnapshot(state);
  const c = snap === null ? null : clarifyState(state);
  const out: SanctionTargets = { targets: [], notScreened: 0, endedNotScreened: 0, onlyIgnored: 0 };
  if (snap !== null && c !== null) {
    const dropped = new Map(snap.dropped.map((d) => [d.key, d.identity]));
    const identityOf = (k: string): PartyIdentity | undefined =>
      has(snap.parties, k) ? snap.parties[k] : dropped.get(k);
    const seen = new Set<string>();
    for (const t of c.screening.targets) {
      const id = identityOf(t.key);
      const name = id ? identityName(id) : t.name;
      const target: SanctionTarget = {
        key: t.key,
        kind: t.kind,
        name,
        birth: t.birth,
        fp: targetFingerprint({ kind: t.kind, name, birth: t.birth }, id),
      };
      if (seen.has(target.key)) continue;
      seen.add(target.key);
      out.targets.push(target);
    }
    out.notScreened = c.screening.notScreened.length;
    out.endedNotScreened = c.screening.endedSkipped.length;
    out.onlyIgnored = c.onlyIgnored.length;
  }
  memo.set(state, out);
  return out;
}

/* ---------------------------------------------------------------- snapshots and log records */

const cut = (s: string, n: number): string => (s.length > n ? s.slice(0, n) : s);

function snapshotOf(hit: SanctionHit): SanctionSnapshot {
  const e = hit.entry;
  return {
    target: {
      key: cut(hit.target.key, 4000),
      name: cut(hit.target.name, 400),
      kind: hit.target.kind,
      birth: hit.target.birth,
    },
    entry: {
      id: e.id,
      kind: e.kind,
      names: e.names.slice(0, 10).map((n) => cut(n, 200)),
      namesTotal: e.names.length,
      births: e.births.slice(0, 10),
      source: e.source,
      program: e.program,
    },
  };
}

export interface DecideRequest {
  decision: SanctionDecisionKind;
  /** Only for 'falschtreffer'. */
  exclusion?: SanctionExclusion | null;
  reason: string;
  /** The tick "Mir ist bewusst: Name UND Geburtsdatum stimmen überein" (red hits only). */
  redConfirmed?: boolean;
}

export interface ListContext {
  listDate: DateKey | null;
  listHash: string;
}

export interface DecisionResult {
  state: AppState;
  decision: SanctionDecision;
  entry: AuditLogEntry;
  /** Set when the decision was 'bestaetigt': the notice that goes with it (text only, no action). */
  replaced: SanctionDecision | null;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const DECISION_WORD: Record<SanctionDecisionKind, string> = {
  falschtreffer: 'Falschtreffer',
  bestaetigt: 'Treffer bestätigt',
  zurueckgestellt: 'zurückgestellt',
};

/**
 * Records a decision on a hit. Order of the answers: 'bad-response' (shape), 'bad-date', 'bad-sanction-decision' (unknown decision, the exclusion missing
 * or not on the list, a hit that is neither red nor yellow), 'needs-confirmation' (a red hit as false hit without `redConfirmed`), 'bad-edit-reason',
 * 'stale-state' (the loaded list is not the one the state records, or the party / entry changed since the hit was made), 'too-large' (log or
 * decisions full: nothing changes). An existing decision for the same party and entry is replaced (the log keeps both).
 */
export function decideHit(
  state: AppState,
  hit: SanctionHit,
  req: DecideRequest,
  list: ListContext,
  today: DateKey,
): Result<DecisionResult> {
  if (!isRecord(state) || !isRecord(hit) || !isRecord(req) || !isRecord(list))
    return fail('bad-response');
  if (!isDateKey(today)) return fail('bad-date');
  if (!(SANCTION_DECISIONS as readonly string[]).includes(req.decision))
    return fail('bad-sanction-decision');
  if (hit.cls !== 'rot' && hit.cls !== 'gelb') return fail('bad-sanction-decision');
  let exclusion: SanctionExclusion | null = null;
  if (req.decision === 'falschtreffer') {
    if (
      typeof req.exclusion !== 'string' ||
      !(SANCTION_EXCLUSIONS as readonly string[]).includes(req.exclusion)
    )
      return fail('bad-sanction-decision');
    exclusion = req.exclusion;
    if (hit.cls === 'rot' && req.redConfirmed !== true) return fail('needs-confirmation');
  }
  const reason = checkEditReason(req.reason);
  if (!reason.ok) return reason;
  const sanctions = state.sanctions ?? emptySanctions();
  if (sanctions.list === null || sanctions.list.hash !== list.listHash) return fail('stale-state');
  const d: SanctionDecision = {
    id: `${hit.target.key}|${hit.entry.id}`,
    targetKey: hit.target.key,
    targetFp: hit.target.fp,
    entryId: hit.entry.id,
    entryFp: hit.entryFp,
    decision: req.decision,
    exclusion,
    reason: reason.value,
    decidedOn: today,
    cls: hit.cls,
    redConfirmed: hit.cls === 'rot' && req.redConfirmed === true,
    similarity: Math.round(hit.similarity * 1000) / 1000,
    listDate: list.listDate,
    listHash: list.listHash,
    snapshot: snapshotOf(hit),
  };
  const old = sanctions.decisions.find((x) => x.id === d.id) ?? null;
  const decisions = [...sanctions.decisions.filter((x) => x.id !== d.id), d];
  if (decisions.length > MAX_SANCTION_DECISIONS) return fail('too-large');
  const entry = recordEntry(
    today,
    'sanction-decision',
    `Sanktionstreffer ${DECISION_WORD[d.decision]}: ${d.snapshot.target.name} / ${d.snapshot.entry.names[0] ?? ''}`,
    {
      ...d,
      replaced:
        old === null
          ? null
          : { decision: old.decision, decidedOn: old.decidedOn, reason: old.reason },
    },
  );
  if (!entry.ok) return entry;
  const logs = appendAuditLog(state.logs, entry.value);
  if (!logs.ok) return logs;
  return ok({
    state: { ...state, sanctions: { ...sanctions, decisions }, logs: logs.value },
    decision: d,
    entry: entry.value,
    replaced: old,
  });
}

/** Withdraws a decision (the hit is open again). A reason is required; the entry `sanction-decision-withdrawn` holds the withdrawn decision. 'bad-id' for an unknown id. */
export function withdrawSanctionDecision(
  state: AppState,
  id: string,
  reason: string,
  today: DateKey,
): Result<{ state: AppState; entry: AuditLogEntry; withdrawn: SanctionDecision }> {
  if (!isRecord(state)) return fail('bad-response');
  if (!isDateKey(today)) return fail('bad-date');
  const sanctions = state.sanctions ?? emptySanctions();
  const old = sanctions.decisions.find((x) => x.id === id);
  if (!old) return fail('bad-id');
  const r = checkEditReason(reason);
  if (!r.ok) return r;
  const entry = recordEntry(
    today,
    'sanction-decision-withdrawn',
    `Sanktions-Entscheidung zurückgenommen: ${old.snapshot.target.name} / ${old.snapshot.entry.names[0] ?? ''}`,
    { withdrawnOn: today, reason: r.value, decision: old },
  );
  if (!entry.ok) return entry;
  const logs = appendAuditLog(state.logs, entry.value);
  if (!logs.ok) return logs;
  return ok({
    state: {
      ...state,
      sanctions: { ...sanctions, decisions: sanctions.decisions.filter((x) => x.id !== id) },
      logs: logs.value,
    },
    entry: entry.value,
    withdrawn: old,
  });
}

/* ---------------------------------------------------------------- status of a hit */

export type HitStatus = 'offen' | 'veraltet' | SanctionDecisionKind;

/** Where a hit stands: 'offen' (no decision), 'veraltet' (a decision exists but party or entry changed: open again), or the decision. */
export function hitStatus(
  state: AppState,
  hit: SanctionHit,
): { status: HitStatus; decision: SanctionDecision | null } {
  const s = state.sanctions ?? emptySanctions();
  const valid = decisionFor(s, {
    key: hit.target.key,
    fp: hit.target.fp,
    entryId: hit.entry.id,
    entryFp: hit.entryFp,
  });
  if (valid) return { status: valid.decision, decision: valid };
  const old = s.decisions.find((x) => x.id === `${hit.target.key}|${hit.entry.id}`);
  return old ? { status: 'veraltet', decision: old } : { status: 'offen', decision: null };
}

/* ---------------------------------------------------------------- list and run records */

/** Records the stored list in the state (meta) with one entry `sanction-list`. Decisions stay (their hits are compared again by fingerprint). */
export function recordListSaved(state: AppState, meta: ListMeta, today: DateKey): Result<AppState> {
  if (!isDateKey(today)) return fail('bad-date');
  const s = state.sanctions ?? emptySanctions();
  const e = recordEntry(
    today,
    'sanction-list',
    `Sanktionsliste gespeichert: ${meta.entryCount} Einträge, ${meta.rejectedCount} abgelehnt, Stand ${meta.listDate ?? 'unbekannt'}`,
    { ...meta, previousHash: s.list?.hash ?? null },
  );
  if (!e.ok) return e;
  const logs = appendAuditLog(state.logs, e.value);
  if (!logs.ok) return logs;
  return ok({ ...state, sanctions: { ...s, list: meta }, logs: logs.value });
}

/** Records the removal of the list: meta gone, decisions and last run stay (the proof stays). One entry `sanction-list-removed`. */
export function recordListRemoved(state: AppState, today: DateKey): Result<AppState> {
  if (!isDateKey(today)) return fail('bad-date');
  const s = state.sanctions ?? emptySanctions();
  const e = recordEntry(today, 'sanction-list-removed', 'Sanktionsliste entfernt', {
    hash: s.list?.hash ?? null,
  });
  if (!e.ok) return e;
  const logs = appendAuditLog(state.logs, e.value);
  if (!logs.ok) return logs;
  return ok({ ...state, sanctions: { ...s, list: null }, logs: logs.value });
}

/** Hash of the sorted hit keys of a run (the same run gives the same value). */
export async function runResultHash(hits: readonly SanctionHit[]): Promise<string> {
  const keys = hits
    .map((h) => `${h.target.key}|${h.target.fp}|${h.entry.id}|${h.entryFp}|${h.cls}`)
    .sort();
  return sha256Hex(keys.join('\n'));
}

export interface RecordRunInput {
  run: RunResult;
  list: ListMeta;
  today: DateKey;
  notScreened: number;
  resultHash: string;
}

/**
 * Records a COMPLETE run as `lastRun` (and one entry `sanction-run`). Refused: 'bad-response' for an incomplete run (an aborted or cut-off run is shown but
 * not recorded), 'stale-state' when the list the run used is not the one the state records, 'too-large' (log, or more than `MAX_SANCTION_SCREENED` parties).
 * More than `MAX_SANCTION_STORED_HITS` hits: their keys are not stored and the run then counts every hit as open.
 */
export function recordRun(state: AppState, input: RecordRunInput): Result<AppState> {
  const { run, list, today } = input;
  if (!isDateKey(today)) return fail('bad-date');
  if (!run.complete) return fail('bad-response');
  const s = state.sanctions ?? emptySanctions();
  if (s.list === null || s.list.hash !== list.hash) return fail('stale-state');
  if (run.screened.length > MAX_SANCTION_SCREENED) return fail('too-large');
  const keys: SanctionHitKey[] | null =
    run.hits.length > MAX_SANCTION_STORED_HITS
      ? null
      : run.hits.map((h) => ({
          key: h.target.key,
          fp: h.target.fp,
          entryId: h.entry.id,
          entryFp: h.entryFp,
          cls: h.cls,
        }));
  const rec: SanctionRun = {
    ranOn: today,
    listHash: list.hash,
    listDate: list.listDate,
    targets: run.counts.targets,
    pairs: run.counts.pairs,
    scored: run.counts.scored,
    red: run.counts.red,
    yellow: run.counts.yellow,
    greenNotStored: run.counts.greenNotStored,
    notComparable: run.counts.notComparable,
    notScreened: input.notScreened,
    resultHash: input.resultHash,
    screened: [...new Set(run.screened)].sort(),
    hits: keys,
  };
  const e = recordEntry(
    today,
    'sanction-run',
    `Sanktionsabgleich: ${rec.targets} Beteiligte, ${rec.red} rot, ${rec.yellow} gelb, ${rec.notComparable + rec.notScreened} nicht geprüft`,
    {
      ranOn: today,
      listHash: rec.listHash,
      listDate: rec.listDate,
      targets: rec.targets,
      red: rec.red,
      yellow: rec.yellow,
      greenNotStored: rec.greenNotStored,
      notComparable: rec.notComparable,
      notScreened: rec.notScreened,
      resultHash: rec.resultHash,
    },
  );
  if (!e.ok) return e;
  const logs = appendAuditLogs(state.logs, [e.value]);
  if (!logs.ok) return logs;
  return ok({ ...state, sanctions: { ...s, lastRun: rec }, logs: logs.value });
}

/* ---------------------------------------------------------------- freshness */

export type FreshnessReason =
  'liste-fehlt' | 'kein-lauf' | 'neu-oder-geaendert' | 'liste-alt' | 'andere-liste';

export interface TargetFreshness {
  /** 'geprueft', or 'nicht-geprueft' / 'veraltet' with the reason. */
  status: 'geprueft' | 'nicht-geprueft' | 'veraltet';
  reason: FreshnessReason | null;
  ranOn: DateKey | null;
  listDate: DateKey | null;
}

/** The day a list counts from: its own date, else the day it was loaded. */
export const listBaseDate = (m: ListMeta): DateKey => m.listDate ?? m.importedOn;
/** Age of the list in days (negative = a date in the future counts as 0). */
export const listAgeDays = (m: ListMeta, today: DateKey): number =>
  Math.max(0, daysBetween(listBaseDate(m), today));
export const listIsOld = (m: ListMeta, today: DateKey): boolean =>
  listAgeDays(m, today) > SANCTION_LIST_MAX_AGE_DAYS;

/**
 * Per party: 'geprüft am <day> gegen Liste vom <day>' or why not. A party counts as screened only when its fingerprint is in the last COMPLETE run; a changed
 * party (name, birth date, legal form, register number) is 'neu-oder-geaendert'; a list older than `SANCTION_LIST_MAX_AGE_DAYS` (starting proposal, no
 * law) or replaced after the run makes every check 'veraltet'.
 */
export function sanctionStatus(
  state: AppState,
  targets: readonly SanctionTarget[],
  today: DateKey,
): Map<string, TargetFreshness> {
  const s = state.sanctions ?? emptySanctions();
  const run = s.lastRun;
  const screened = run ? new Set(run.screened) : new Set<string>();
  const out = new Map<string, TargetFreshness>();
  for (const t of targets) {
    let f: TargetFreshness;
    if (s.list === null)
      f = { status: 'nicht-geprueft', reason: 'liste-fehlt', ranOn: null, listDate: null };
    else if (run === null)
      f = { status: 'nicht-geprueft', reason: 'kein-lauf', ranOn: null, listDate: null };
    else if (!screened.has(t.fp))
      f = { status: 'nicht-geprueft', reason: 'neu-oder-geaendert', ranOn: null, listDate: null };
    else if (run.listHash !== s.list.hash)
      f = { status: 'veraltet', reason: 'andere-liste', ranOn: run.ranOn, listDate: run.listDate };
    else if (listIsOld(s.list, today))
      f = { status: 'veraltet', reason: 'liste-alt', ranOn: run.ranOn, listDate: run.listDate };
    else f = { status: 'geprueft', reason: null, ranOn: run.ranOn, listDate: run.listDate };
    out.set(t.key, f);
  }
  return out;
}

export interface SanctionDue {
  due: boolean;
  listMissing: boolean;
  listOld: boolean;
  /** No complete run yet (with parties to screen). */
  noRun: boolean;
  /** Parties without a valid check (new, changed, or the list changed). */
  unscreened: number;
  openHits: number;
  deferredHits: number;
  confirmedHits: number;
  targets: number;
}

/** "Sanktionsabgleich fällig": list missing or too old, parties without a valid check, open hits. Nothing is due without any party to screen. */
export function sanctionDue(state: AppState, today: DateKey): SanctionDue {
  const t = sanctionTargetsOf(state).targets;
  const s = state.sanctions ?? emptySanctions();
  const counts = openSanctionCounts(s);
  const status = sanctionStatus(state, t, today);
  let unscreened = 0;
  for (const f of status.values()) if (f.status !== 'geprueft') unscreened++;
  const listMissing = s.list === null;
  const listOld = s.list !== null && listIsOld(s.list, today);
  const noRun = t.length > 0 && s.lastRun === null;
  const hits = counts.open + counts.deferred;
  const due = t.length > 0 && (listMissing || listOld || unscreened > 0 || hits > 0);
  return {
    due: due || (t.length === 0 && hits > 0),
    listMissing,
    listOld,
    noRun,
    unscreened,
    openHits: counts.open,
    deferredHits: counts.deferred,
    confirmedHits: counts.confirmed,
    targets: t.length,
  };
}

/** Lines of the result hit list for the notice "who is NOT screened" (names only). */
export const notScreenedNames = (
  state: AppState,
  today: DateKey,
  run: RunResult | null,
): string[] => {
  const t = sanctionTargetsOf(state).targets;
  const status = sanctionStatus(state, t, today);
  const bad = new Set(run?.notComparable.map((x) => x.key) ?? []);
  return t
    .filter((x) => bad.has(x.key) || status.get(x.key)?.status === 'nicht-geprueft')
    .map((x) => x.name);
};
