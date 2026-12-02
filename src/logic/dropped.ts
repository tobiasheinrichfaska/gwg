import {
  MAX_CLARIFICATION_DROPPED,
  MAX_DROPPED_RELATIONS,
  SCREENING_ORIGIN_SAMPLE,
} from './config.ts';
import type { DroppedParty, DroppedRelation } from './clarification.ts';
import { checkEditReason } from './edit.ts';
import { fail, ok, type DateKey, type Mandate, type Result } from './model.ts';
import type { PartyIdentity, PartyKey, Relation } from './relations.ts';
import type { ClarificationSnapshot } from './snapshot.ts';
import { appendAuditLogs, recordEntry, type AppState, type AuditLogEntry } from './store.ts';
import { originLookup, identityName } from './origin.ts';
import { isDateKey } from './time.ts';

/*
 * Parties that fall out of an import (round 32). An import with a persons file REPLACES the stored relations; a party that the new stand
 * does not show any more (a shareholder who left the file, a typo fixed in the source) used to vanish from the sanctions screening without a
 * trace. Now it is carried as `dropped` and stays a screening target until the user confirms that it has left (`dismissDropped`, reason
 * and log entry) or a later import shows it again (then the record is deleted). Pure functions, no save, no clock.
 */

/** A party in words (names, not keys), for previews and lists. */
export interface PartyRef {
  key: PartyKey;
  name: string;
  kind: 'person' | 'gesellschaft';
  /** Mandate numbers (sample) it hangs on. */
  mandates: string[];
  /** Its relations in words (at most `MAX_DROPPED_RELATIONS`). */
  relations: DroppedRelation[];
}

/** What replacing or updating the snapshot does to the parties: the stored result and who leaves, comes or returns. */
export interface SnapshotPlan {
  snapshot: ClarificationSnapshot;
  /** Parties of the old stand that the new one does not show: carried as `dropped` (still screened). */
  gone: PartyRef[];
  /** Parties of the new stand that the old one did not know. */
  appeared: PartyRef[];
  /** Parties that were dropped before and are shown again (their record is deleted). */
  reappeared: PartyRef[];
  /** Parties that were dropped before and are still missing. */
  stillGone: number;
}

const kindOf = (id: PartyIdentity): 'person' | 'gesellschaft' =>
  id.kind === 'gesellschaft' ? 'gesellschaft' : 'person';

const has = (o: object, k: string): boolean => Object.hasOwn(o, k);

function refOf(
  key: PartyKey,
  identity: PartyIdentity,
  snap: ClarificationSnapshot,
  lookup: ReturnType<typeof originLookup>,
): PartyRef {
  const name = (k: PartyKey): string => {
    const id = has(snap.parties, k) ? snap.parties[k] : undefined;
    return id ? identityName(id) : k;
  };
  const relations: DroppedRelation[] = [];
  for (const r of snap.relations) {
    if (r.from !== key && r.to !== key) continue;
    if (relations.length >= MAX_DROPPED_RELATIONS) break;
    relations.push({
      kind: r.kind,
      other: name(r.from === key ? r.to : r.from).slice(0, 200),
      outgoing: r.from === key,
      role: r.role,
    });
  }
  return {
    key,
    name: identityName(identity),
    kind: kindOf(identity),
    mandates: lookup(key).mandates.slice(0, SCREENING_ORIGIN_SAMPLE),
    relations,
  };
}

const copyParties = (p: Readonly<Record<PartyKey, PartyIdentity>>) =>
  Object.assign(Object.create(null) as Record<PartyKey, PartyIdentity>, p);

const byKey = (a: { key: string }, b: { key: string }) =>
  a.key < b.key ? -1 : a.key > b.key ? 1 : 0;

/** Keys that stay screenable through a stored mandate (`mandat:<number>` is the key of a mandate without its own party). */
const mandateKeys = (mandates: readonly Mandate[]): Set<PartyKey> =>
  new Set(mandates.map((m) => `mandat:${m.id}`));

function finishPlan(
  old: ClarificationSnapshot | null,
  base: ClarificationSnapshot,
  newPartiesIn: Record<PartyKey, PartyIdentity>,
  goneKeys: PartyKey[],
  today: DateKey,
): Result<SnapshotPlan> {
  let newParties = newPartiesIn;
  const oldDropped = old?.dropped ?? [];
  const stillGone = oldDropped.filter((d) => !has(newParties, d.key));
  const reappeared = oldDropped.filter((d) => has(newParties, d.key));
  const lookup = old && goneKeys.length > 0 ? originLookup(old) : null;
  const gone: PartyRef[] = [];
  const newDropped: DroppedParty[] = [];
  for (const key of goneKeys) {
    const identity = (old as ClarificationSnapshot).parties[key] as PartyIdentity;
    const ref = refOf(
      key,
      identity,
      old as ClarificationSnapshot,
      lookup as ReturnType<typeof originLookup>,
    );
    gone.push(ref);
    newDropped.push({
      key,
      identity,
      mandates: ref.mandates,
      relations: ref.relations,
      since: today,
    });
  }
  const dropped = [...stillGone, ...newDropped].sort(byKey);
  if (dropped.length > MAX_CLARIFICATION_DROPPED) return fail('too-large');
  const dropKeys = new Set(dropped.map((d) => d.key));
  const kept = Object.create(null) as Record<PartyKey, PartyIdentity>;
  for (const k of Object.keys(newParties))
    if (!dropKeys.has(k)) kept[k] = newParties[k] as PartyIdentity;
  newParties = kept;
  const appeared: PartyRef[] = [];
  const emptyLookup = originLookup(base);
  for (const key of Object.keys(newParties)) {
    if (old && has(old.parties, key)) continue;
    if (oldDropped.some((d) => d.key === key)) continue;
    appeared.push(refOf(key, newParties[key] as PartyIdentity, base, emptyLookup));
  }
  const reappearedRefs: PartyRef[] = reappeared.map((d) => ({
    key: d.key,
    name: identityName(d.identity),
    kind: kindOf(d.identity),
    mandates: d.mandates,
    relations: d.relations,
  }));
  return ok({
    snapshot: { ...base, parties: newParties, dropped },
    gone,
    appeared,
    reappeared: reappearedRefs,
    stillGone: stillGone.length,
  });
}

/**
 * The stored snapshot after an import WITH a persons file: `fresh` replaces relations, parties and the lists around them, BUT a party of
 * the old stand that `fresh` does not show is not discarded: it becomes a `dropped` record (since `today`) and stays screened. Parties that were
 * dropped before and appear again lose their record. Mandate parties of STORED mandates that `fresh` does not show stay (a merge never
 * deletes a mandate, so its party is not dropped). 'too-large' above `MAX_CLARIFICATION_DROPPED`.
 */
export function planReplace(
  old: ClarificationSnapshot | null,
  fresh: ClarificationSnapshot,
  mandates: readonly Mandate[],
  today: DateKey,
): Result<SnapshotPlan> {
  const storedIds = new Set(mandates.map((m) => m.id));
  const stored = mandateKeys(mandates);
  const newParties = copyParties(fresh.parties);
  const mandateParties = Object.assign(
    Object.create(null) as Record<string, PartyKey>,
    fresh.mandateParties,
  );
  if (old)
    for (const id of Object.keys(old.mandateParties)) {
      if (!storedIds.has(id) || has(mandateParties, id)) continue;
      const key = old.mandateParties[id] as PartyKey;
      mandateParties[id] = key;
      if (!has(newParties, key) && has(old.parties, key))
        newParties[key] = old.parties[key] as PartyIdentity;
    }
  const goneKeys: PartyKey[] = [];
  if (old)
    for (const key of Object.keys(old.parties).sort())
      if (!has(newParties, key) && !stored.has(key)) goneKeys.push(key);
  return finishPlan(old, { ...fresh, mandateParties }, newParties, goneKeys, today);
}

/**
 * The stored snapshot after an import WITHOUT a persons file (`fresh` has no relations): relations, relation parties and decisions stay;
 * what the mandates file DOES tell is updated: the legal form questions, the pending mandate parties, the parties of rejected mandate
 * rows (`unscreened` of source 'mandates'). A pending party that is no longer pending,
 * no longer a mandate and hangs on no relation becomes `dropped` (still screened). Without an old snapshot the fresh one is stored as it is.
 */
export function planMandatesUpdate(
  old: ClarificationSnapshot | null,
  fresh: ClarificationSnapshot,
  mandates: readonly Mandate[],
  today: DateKey,
): Result<SnapshotPlan> {
  if (old === null) return finishPlan(null, fresh, copyParties(fresh.parties), [], today);
  const stored = mandateKeys(mandates);
  const parties = copyParties(old.parties);
  const mandateParties = Object.assign(
    Object.create(null) as Record<string, PartyKey>,
    old.mandateParties,
  );
  const pending = Object.assign(
    Object.create(null) as Record<string, PartyKey>,
    fresh.pendingMandateParties,
  );
  for (const id of Object.keys(pending)) {
    const key = pending[id] as PartyKey;
    if (!has(parties, key) && has(fresh.parties, key))
      parties[key] = fresh.parties[key] as PartyIdentity;
  }
  const screenable = new Set<PartyKey>([
    ...old.relations.flatMap((r) => [r.from, r.to]),
    ...Object.values(mandateParties),
    ...Object.values(pending),
    ...stored,
  ]);
  const oldPending = new Set<PartyKey>(Object.values(old.pendingMandateParties));
  const goneKeys = Object.keys(parties)
    .sort()
    .filter((k) => oldPending.has(k) && !screenable.has(k));
  const base: ClarificationSnapshot = {
    ...old,
    mandateParties,
    pendingMandateParties: pending,
    legalFormQuestions: fresh.legalFormQuestions.map((q) => ({
      ...q,
      mandateIds: [...q.mandateIds],
    })),
    unscreened: [
      ...old.unscreened.filter((u) => u.source !== 'mandates'),
      ...fresh.unscreened.filter((u) => u.source === 'mandates'),
    ],
  };
  const plan = finishPlan(old, base, parties, goneKeys, today);
  if (!plan.ok) return plan;
  // nothing was replaced: parties that only the old relations knew are not "appeared" or "gone" here
  return plan;
}

/* ---------------------------------------------------------------- confirming that a party has left */

export interface DroppedDismissal {
  state: AppState;
  entry: AuditLogEntry;
  /** The removed record, complete. */
  dropped: DroppedParty;
}

/**
 * "Als ausgeschieden bestätigen": removes ONE record of `dropped` (found by party key) so that the party is no longer screened because of it,
 * ONLY with a mandatory reason (`checkEditReason`) and with exactly ONE log entry 'party-dropped-dismissed' (the record complete, the day, the
 * reason; whole record canonical in `data.json`, `auditRecordOf` reads it back). It suppresses nothing else: a later import that shows the party
 * again brings it back as an ordinary party. Refusals without any change: 'bad-date', 'bad-response' (state of the wrong shape or no snapshot),
 * 'bad-edit-reason', 'bad-id' (no such record), 'too-large' (the log is full).
 */
export function dismissDropped(
  state: AppState,
  partyKey: PartyKey,
  today: DateKey,
  reason: string,
): Result<DroppedDismissal> {
  const snap = state?.clarification;
  if (!snap || !Array.isArray(snap.dropped) || !Array.isArray(state.logs))
    return fail('bad-response');
  if (typeof partyKey !== 'string') return fail('bad-response');
  if (!isDateKey(today)) return fail('bad-date');
  const why = checkEditReason(reason);
  if (!why.ok) return why;
  const rec = snap.dropped.find((d) => d.key === partyKey);
  if (!rec) return fail('bad-id');
  const entry = recordEntry(
    today,
    'party-dropped-dismissed',
    `Beteiligte(r) ${identityName(rec.identity)} als ausgeschieden bestätigt`,
    { dropped: rec, dismissedOn: today, reason: why.value },
  );
  if (!entry.ok) return entry;
  const logs = appendAuditLogs(state.logs, [entry.value]);
  if (!logs.ok) return logs;
  return ok({
    state: {
      ...state,
      clarification: { ...snap, dropped: snap.dropped.filter((d) => d !== rec) },
      logs: logs.value,
    },
    entry: logs.value[logs.value.length - 1] as AuditLogEntry,
    dropped: rec,
  });
}

/** Relations of the old stand that touch a party (for tests and texts). */
export const relationsOf = (snap: ClarificationSnapshot, key: PartyKey): Relation[] =>
  snap.relations.filter((r) => r.from === key || r.to === key);
