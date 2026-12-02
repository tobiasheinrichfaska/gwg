import {
  MAX_AUDIT_LOG_TEXT,
  MAX_CLARIFICATION_KEY_LENGTH,
  MAX_SANCTION_DECISIONS,
  MAX_SANCTION_SCREENED,
  MAX_SANCTION_STORED_HITS,
  MAX_SANCTION_TEXT_LENGTH,
  MAX_STATE_PART_CHARS,
  SANCTION_DECISIONS,
  SANCTION_EXCLUSIONS,
} from './config.ts';
import { fail, ok, type DateKey, type Result } from './model.ts';
import { LIST_FORMATS, type ListFormat, type ListMeta } from './sanctionList.ts';
import { isDateKey } from './time.ts';

/*
 * The small `sanctions` part of the stored state (round 34): the record of the loaded list (meta only; the list itself lives under its own store keys,
 * see sanctionStore.ts), the decisions on hits and the record of the last complete run. The hits of a run are NOT stored beyond their keys; only decided
 * ones carry a text snapshot of both sides. Strict reader, limits, no `__proto__`.
 */

export type SanctionDecisionKind = (typeof SANCTION_DECISIONS)[number];
export type SanctionExclusion = (typeof SANCTION_EXCLUSIONS)[number];

/** Both sides of a hit as text, so the proof stays readable after the list changed. */
export interface SanctionSnapshot {
  target: { key: string; name: string; kind: 'person' | 'gesellschaft'; birth: string | null };
  entry: {
    id: string;
    kind: 'person' | 'gesellschaft' | 'unbekannt';
    names: string[];
    namesTotal: number;
    births: string[];
    source: string;
    program: string;
  };
}

export interface SanctionDecision {
  /** `<target key>|<entry id>`: one decision per party and list entry; a new one replaces the old (the log keeps both). */
  id: string;
  targetKey: string;
  targetFp: string;
  entryId: string;
  entryFp: string;
  decision: SanctionDecisionKind;
  /** Only for 'falschtreffer'. */
  exclusion: SanctionExclusion | null;
  reason: string;
  decidedOn: DateKey;
  /** The light of the hit when it was decided. */
  cls: 'rot' | 'gelb';
  /** A red hit decided "false hit" needs the second, explicit confirmation. */
  redConfirmed: boolean;
  similarity: number;
  listDate: DateKey | null;
  listHash: string;
  snapshot: SanctionSnapshot;
}

export interface SanctionHitKey {
  key: string;
  fp: string;
  entryId: string;
  entryFp: string;
  cls: 'rot' | 'gelb';
}

export interface SanctionRun {
  ranOn: DateKey;
  listHash: string;
  listDate: DateKey | null;
  targets: number;
  pairs: number;
  scored: number;
  red: number;
  yellow: number;
  greenNotStored: number;
  /** Parties that could not be compared (name unusable) and parties the clarification could not screen at all. */
  notComparable: number;
  notScreened: number;
  /** Hash of the sorted hit keys: the same run gives the same value. */
  resultHash: string;
  /** Fingerprints of the parties that were screened. */
  screened: string[];
  /** The keys of the red and yellow hits; null when there were more than `MAX_SANCTION_STORED_HITS` (then the run counts as having open hits). */
  hits: SanctionHitKey[] | null;
}

export interface SanctionsState {
  list: ListMeta | null;
  decisions: SanctionDecision[];
  lastRun: SanctionRun | null;
}

export const emptySanctions = (): SanctionsState => ({ list: null, decisions: [], lastRun: null });

/* ---------------------------------------------------------------- strict reading */

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const exactKeys = (o: Record<string, unknown>, keys: readonly string[]) =>
  Object.keys(o).length === keys.length && keys.every((k) => Object.hasOwn(o, k));
// eslint-disable-next-line no-control-regex
const hasControl = (s: string) => /[\u0000-\u001f\u007f]/.test(s);
const HEX64 = /^[0-9a-f]{64}$/;
const FP = /^[a-z0-9:]{3,40}$/;

const str = (v: unknown, max: number, allowEmpty = false): v is string =>
  typeof v === 'string' && v.length <= max && !hasControl(v) && (allowEmpty || v !== '');
const strList = (v: unknown, maxCount: number, maxLen: number): v is string[] =>
  Array.isArray(v) && v.length <= maxCount && v.every((x) => str(x, maxLen));
const count = (v: unknown): v is number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const dateOrNull = (v: unknown): v is DateKey | null =>
  v === null || (typeof v === 'string' && isDateKey(v));

const META_KEYS = [
  'format',
  'fileName',
  'listDate',
  'importedOn',
  'entryCount',
  'rejectedCount',
  'droppedNames',
  'droppedBirths',
  'hash',
] as const;

export function checkListMeta(m: unknown): Result<ListMeta> {
  if (!isRecord(m) || !exactKeys(m, META_KEYS)) return fail('bad-sanction-list');
  if (typeof m.format !== 'string' || !(LIST_FORMATS as readonly string[]).includes(m.format))
    return fail('bad-sanction-list');
  if (!str(m.fileName, 200, true)) return fail('bad-sanction-list');
  if (!dateOrNull(m.listDate) || typeof m.importedOn !== 'string' || !isDateKey(m.importedOn))
    return fail('bad-date');
  if (
    !count(m.entryCount) ||
    !count(m.rejectedCount) ||
    !count(m.droppedNames) ||
    !count(m.droppedBirths)
  )
    return fail('bad-sanction-list');
  if (typeof m.hash !== 'string' || !HEX64.test(m.hash)) return fail('bad-sanction-list');
  return ok({
    format: m.format as ListFormat,
    fileName: m.fileName,
    listDate: m.listDate,
    importedOn: m.importedOn,
    entryCount: m.entryCount,
    rejectedCount: m.rejectedCount,
    droppedNames: m.droppedNames,
    droppedBirths: m.droppedBirths,
    hash: m.hash,
  });
}

const kindT = (v: unknown): v is 'person' | 'gesellschaft' =>
  v === 'person' || v === 'gesellschaft';

function checkSnapshot(s: unknown): Result<SanctionSnapshot> {
  if (!isRecord(s) || !exactKeys(s, ['target', 'entry'])) return fail('bad-sanction-decision');
  const t = s.target;
  const e = s.entry;
  if (!isRecord(t) || !exactKeys(t, ['key', 'name', 'kind', 'birth']))
    return fail('bad-sanction-decision');
  if (
    !isRecord(e) ||
    !exactKeys(e, ['id', 'kind', 'names', 'namesTotal', 'births', 'source', 'program'])
  )
    return fail('bad-sanction-decision');
  if (!str(t.key, MAX_CLARIFICATION_KEY_LENGTH) || !str(t.name, 1000) || !kindT(t.kind))
    return fail('bad-sanction-decision');
  if (!(t.birth === null || str(t.birth, 10))) return fail('bad-sanction-decision');
  if (!str(e.id, 100) || !(e.kind === 'unbekannt' || kindT(e.kind)))
    return fail('bad-sanction-decision');
  if (!strList(e.names, 20, 400) || !count(e.namesTotal) || !strList(e.births, 20, 11))
    return fail('bad-sanction-decision');
  if (
    !str(e.source, MAX_SANCTION_TEXT_LENGTH, true) ||
    !str(e.program, MAX_SANCTION_TEXT_LENGTH, true)
  )
    return fail('bad-sanction-decision');
  return ok({
    target: { key: t.key, name: t.name, kind: t.kind, birth: t.birth },
    entry: {
      id: e.id,
      kind: e.kind as 'person' | 'gesellschaft' | 'unbekannt',
      names: e.names,
      namesTotal: e.namesTotal,
      births: e.births,
      source: e.source,
      program: e.program,
    },
  });
}

const DECISION_KEYS = [
  'id',
  'targetKey',
  'targetFp',
  'entryId',
  'entryFp',
  'decision',
  'exclusion',
  'reason',
  'decidedOn',
  'cls',
  'redConfirmed',
  'similarity',
  'listDate',
  'listHash',
  'snapshot',
] as const;

export function checkSanctionDecision(d: unknown): Result<SanctionDecision> {
  if (!isRecord(d) || !exactKeys(d, DECISION_KEYS)) return fail('bad-sanction-decision');
  if (!str(d.targetKey, MAX_CLARIFICATION_KEY_LENGTH) || !str(d.entryId, 100))
    return fail('bad-sanction-decision');
  if (d.id !== `${d.targetKey}|${d.entryId}`) return fail('bad-sanction-decision');
  if (typeof d.targetFp !== 'string' || !FP.test(d.targetFp)) return fail('bad-sanction-decision');
  if (typeof d.entryFp !== 'string' || !FP.test(d.entryFp)) return fail('bad-sanction-decision');
  if (
    typeof d.decision !== 'string' ||
    !(SANCTION_DECISIONS as readonly string[]).includes(d.decision)
  )
    return fail('bad-sanction-decision');
  const exclusionOk =
    d.decision === 'falschtreffer'
      ? typeof d.exclusion === 'string' &&
        (SANCTION_EXCLUSIONS as readonly string[]).includes(d.exclusion)
      : d.exclusion === null;
  if (!exclusionOk) return fail('bad-sanction-decision');
  if (!str(d.reason, 600)) return fail('bad-sanction-decision');
  if (typeof d.decidedOn !== 'string' || !isDateKey(d.decidedOn)) return fail('bad-date');
  if (d.cls !== 'rot' && d.cls !== 'gelb') return fail('bad-sanction-decision');
  if (typeof d.redConfirmed !== 'boolean') return fail('bad-sanction-decision');
  if (d.decision === 'falschtreffer' && d.cls === 'rot' && !d.redConfirmed)
    return fail('bad-sanction-decision');
  if (typeof d.similarity !== 'number' || !(d.similarity >= 0 && d.similarity <= 1))
    return fail('bad-sanction-decision');
  if (!dateOrNull(d.listDate)) return fail('bad-date');
  if (typeof d.listHash !== 'string' || !HEX64.test(d.listHash))
    return fail('bad-sanction-decision');
  const snap = checkSnapshot(d.snapshot);
  if (!snap.ok) return snap;
  return ok({
    id: d.id,
    targetKey: d.targetKey,
    targetFp: d.targetFp,
    entryId: d.entryId,
    entryFp: d.entryFp,
    decision: d.decision as SanctionDecisionKind,
    exclusion: d.exclusion as SanctionExclusion | null,
    reason: d.reason,
    decidedOn: d.decidedOn,
    cls: d.cls,
    redConfirmed: d.redConfirmed,
    similarity: d.similarity,
    listDate: d.listDate,
    listHash: d.listHash,
    snapshot: snap.value,
  });
}

const RUN_KEYS = [
  'ranOn',
  'listHash',
  'listDate',
  'targets',
  'pairs',
  'scored',
  'red',
  'yellow',
  'greenNotStored',
  'notComparable',
  'notScreened',
  'resultHash',
  'screened',
  'hits',
] as const;

export function checkSanctionRun(r: unknown): Result<SanctionRun> {
  if (!isRecord(r) || !exactKeys(r, RUN_KEYS)) return fail('bad-response');
  if (typeof r.ranOn !== 'string' || !isDateKey(r.ranOn) || !dateOrNull(r.listDate))
    return fail('bad-date');
  if (typeof r.listHash !== 'string' || !HEX64.test(r.listHash)) return fail('bad-response');
  for (const k of [
    'targets',
    'pairs',
    'scored',
    'red',
    'yellow',
    'greenNotStored',
    'notComparable',
    'notScreened',
  ])
    if (!count(r[k])) return fail('bad-response');
  if (typeof r.resultHash !== 'string' || !HEX64.test(r.resultHash)) return fail('bad-response');
  if (!Array.isArray(r.screened) || r.screened.length > MAX_SANCTION_SCREENED)
    return fail('too-large');
  const seen = new Set<string>();
  for (const f of r.screened as unknown[]) {
    if (typeof f !== 'string' || !FP.test(f) || seen.has(f)) return fail('bad-response');
    seen.add(f);
  }
  let hits: SanctionHitKey[] | null = null;
  if (r.hits !== null) {
    if (!Array.isArray(r.hits)) return fail('bad-response');
    if (r.hits.length > MAX_SANCTION_STORED_HITS) return fail('too-large');
    hits = [];
    for (const h of r.hits as unknown[]) {
      if (!isRecord(h) || !exactKeys(h, ['key', 'fp', 'entryId', 'entryFp', 'cls']))
        return fail('bad-response');
      if (!str(h.key, MAX_CLARIFICATION_KEY_LENGTH) || !str(h.entryId, 100))
        return fail('bad-response');
      if (
        typeof h.fp !== 'string' ||
        !FP.test(h.fp) ||
        typeof h.entryFp !== 'string' ||
        !FP.test(h.entryFp)
      )
        return fail('bad-response');
      if (h.cls !== 'rot' && h.cls !== 'gelb') return fail('bad-response');
      hits.push({ key: h.key, fp: h.fp, entryId: h.entryId, entryFp: h.entryFp, cls: h.cls });
    }
  }
  return ok({
    ranOn: r.ranOn,
    listHash: r.listHash,
    listDate: r.listDate,
    targets: r.targets as number,
    pairs: r.pairs as number,
    scored: r.scored as number,
    red: r.red as number,
    yellow: r.yellow as number,
    greenNotStored: r.greenNotStored as number,
    notComparable: r.notComparable as number,
    notScreened: r.notScreened as number,
    resultHash: r.resultHash,
    screened: r.screened as string[],
    hits,
  });
}

/** The part text of the sanctions state (version 1). */
export function serializeSanctions(s: SanctionsState): string {
  return JSON.stringify({ version: 1, list: s.list, decisions: s.decisions, lastRun: s.lastRun });
}

/** Strict reader of the part: exact keys, version 1, limits, every decision and the run checked, a decision id only once. */
export function parseSanctions(text: unknown): Result<SanctionsState> {
  if (typeof text !== 'string') return fail('bad-response');
  if (text.length > MAX_STATE_PART_CHARS) return fail('too-large');
  let d: unknown;
  try {
    d = JSON.parse(text) as unknown;
  } catch {
    return fail('bad-response');
  }
  if (!isRecord(d) || !exactKeys(d, ['version', 'list', 'decisions', 'lastRun']) || d.version !== 1)
    return fail('bad-response');
  let list: ListMeta | null = null;
  if (d.list !== null) {
    const l = checkListMeta(d.list);
    if (!l.ok) return l;
    list = l.value;
  }
  if (!Array.isArray(d.decisions)) return fail('bad-response');
  if (d.decisions.length > MAX_SANCTION_DECISIONS) return fail('too-large');
  const ids = new Set<string>();
  const decisions: SanctionDecision[] = [];
  for (const raw of d.decisions as unknown[]) {
    const r = checkSanctionDecision(raw);
    if (!r.ok) return r;
    if (ids.has(r.value.id)) return fail('duplicate-id');
    ids.add(r.value.id);
    decisions.push(r.value);
  }
  let lastRun: SanctionRun | null = null;
  if (d.lastRun !== null) {
    const r = checkSanctionRun(d.lastRun);
    if (!r.ok) return r;
    lastRun = r.value;
  }
  return ok({ list, decisions, lastRun });
}

/** A short text for the log entries (kept within `MAX_AUDIT_LOG_TEXT`). */
export const logText = (s: string): string => s.slice(0, MAX_AUDIT_LOG_TEXT);

/* ---------------------------------------------------------------- what is still open */

export interface SanctionOpenCounts {
  /** Hits of the last run without a valid decision (a stale decision counts as none). */
  open: number;
  /** Decided "zurückgestellt": stay on the task list. */
  deferred: number;
  /** Decided "Treffer bestätigt". */
  confirmed: number;
  /** The run's hit keys were not stored (too many): every hit counts as open. */
  hitsUnknown: boolean;
}

/** A decision counts for a hit only while the party AND the list entry are still what they were (both fingerprints). */
export const decisionFor = (
  s: SanctionsState,
  h: { key: string; fp: string; entryId: string; entryFp: string },
): SanctionDecision | null => {
  const d = s.decisions.find((x) => x.id === `${h.key}|${h.entryId}`);
  return d && d.targetFp === h.fp && d.entryFp === h.entryFp ? d : null;
};

/** The open hits of the last run (pure on the stored state). Without a run: all zero. */
export function openSanctionCounts(s: SanctionsState | undefined): SanctionOpenCounts {
  const out: SanctionOpenCounts = { open: 0, deferred: 0, confirmed: 0, hitsUnknown: false };
  const run = s?.lastRun;
  if (!s || !run) return out;
  if (run.hits === null) {
    out.hitsUnknown = true;
    out.open = run.red + run.yellow;
    return out;
  }
  const byId = new Map(s.decisions.map((d) => [d.id, d]));
  for (const h of run.hits) {
    const d = byId.get(`${h.key}|${h.entryId}`);
    const valid = d && d.targetFp === h.fp && d.entryFp === h.entryFp ? d : null;
    if (!valid) out.open++;
    else if (valid.decision === 'zurueckgestellt') out.deferred++;
    else if (valid.decision === 'bestaetigt') out.confirmed++;
  }
  return out;
}

/**
 * Round 36: the party keys with an UNDECIDED hit in the last run (open, 'veraltet' or deferred); a final decision (false hit, confirmed) is not counted.
 * `null` = the run did not store its hit keys (too many) and had hits: unknown. Derived, nothing stored. Used so that a party of an ended mandate
 * with such a hit stays screened (and decidable) instead of vanishing from the open counters.
 */
export function undecidedHitParties(s: SanctionsState | undefined): Set<string> | null {
  const out = new Set<string>();
  const run = s?.lastRun;
  if (!s || !run) return out;
  if (run.hits === null) return run.red + run.yellow > 0 ? null : out;
  for (const h of run.hits) {
    const d = decisionFor(s, h);
    if (!d || d.decision === 'zurueckgestellt') out.add(h.key);
  }
  return out;
}

/** What blocks "in order" in the yearly audit: open, deferred and confirmed hits. */
export const sanctionBlocking = (s: SanctionsState | undefined): number => {
  const c = openSanctionCounts(s);
  return c.open + c.deferred + c.confirmed;
};
