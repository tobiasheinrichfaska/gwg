// The flows of the sanctions pages without React: reading a list file, storing it, loading it again, the comparison and the decisions on hits.
// Every rule lives in src/logic/ (sanctionList, sanctionIndex, sanctionStore, sanctionDecisions); this file only joins them to the store and the one central
// save (`AppController.commitChecked`). Nothing here touches the network.
import {
  MAX_SANCTION_FILE_BYTES,
  buildSanctionIndex,
  decideHit,
  fail,
  loadSanctionList,
  ok,
  readSanctionList,
  recordListRemoved,
  recordListSaved,
  recordRun,
  removeSanctionList,
  runResultHash,
  sanctionTargetsOf,
  saveSanctionList,
  screenTargets,
  withdrawSanctionDecision,
  type AbortFlag,
  type AppState,
  type DateKey,
  type DecideRequest,
  type DocumentStore,
  type ListError,
  type ListFormat,
  type ListMeta,
  type ParsedList,
  type Reason,
  type Result,
  type RunResult,
  type SanctionHit,
  type SaveInfo,
} from '../../logic/index.ts';
import { getLoaded, setLastResult, setLoaded, type LoadedList } from '../sanctionSession.ts';
import { decodeBytes } from './importFlow.ts';
import type { Committer } from './importFlow.ts';

export interface SanctionController extends Committer {
  documentStore(): DocumentStore | null;
}

/** Too big to read at all (checked on `file.size` BEFORE the file is read). */
export const listSizeProblem = (size: number): 'too-large' | null =>
  size > MAX_SANCTION_FILE_BYTES ? 'too-large' : null;

const hex = (b: ArrayBuffer): string =>
  [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');

/** SHA-256 of the file bytes (64 hex characters). */
export async function sha256Bytes(bytes: Uint8Array): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new Error('no Web Crypto');
  return hex(await subtle.digest('SHA-256', bytes as unknown as ArrayBuffer));
}

export type ReadProblem = ListError | 'bad-encoding' | 'too-large-file' | 'no-crypto';

export type ReadOutcome =
  | { ok: true; parsed: ParsedList; hash: string; fileName: string }
  | { ok: false; problem: ReadProblem; line?: number | undefined; message: string };

/** Decodes the bytes strictly (UTF-8, UTF-16 with a BOM), hashes them and reads the list in slices. Never throws. */
export async function readListBytes(
  bytes: Uint8Array,
  fileName: string,
  format: ListFormat | 'auto',
  options: { signal?: AbortFlag; yieldFn?: () => Promise<void> } = {},
): Promise<ReadOutcome> {
  if (listSizeProblem(bytes.length) !== null)
    return { ok: false, problem: 'too-large-file', message: 'file too large' };
  let hash: string;
  try {
    hash = await sha256Bytes(bytes);
  } catch {
    return { ok: false, problem: 'no-crypto', message: 'no Web Crypto' };
  }
  const d = decodeBytes(bytes, 'utf-8');
  if (d.invalidUtf8 || d.invalidUtf16)
    return { ok: false, problem: 'bad-encoding', message: 'not UTF-8' };
  const r = await readSanctionList(d.text, {
    ...(format === 'auto' ? {} : { format }),
    ...(options.signal ? { signal: options.signal } : {}),
    ...(options.yieldFn ? { yieldFn: options.yieldFn } : {}),
  });
  if (!r.ok) return { ok: false, problem: r.error, line: r.line, message: r.message };
  return { ok: true, parsed: r.list, hash, fileName };
}

// eslint-disable-next-line no-control-regex
const NAME_CLEAN = /[\u0000-\u001f\u007f]/g;

/** The record of a read list for the stored state. */
export function metaOf(
  p: ParsedList,
  fileName: string,
  hash: string,
  importedOn: DateKey,
): ListMeta {
  return {
    format: p.format,
    fileName: fileName.replace(NAME_CLEAN, ' ').slice(0, 200),
    listDate: p.listDate,
    importedOn,
    entryCount: p.entries.length,
    rejectedCount: p.rejectedCount,
    droppedNames: p.droppedNames,
    droppedBirths: p.droppedBirths,
    hash,
  };
}

/** Stores the list under its own keys, records it in the state (one entry), and makes it the loaded list of the page. */
export async function saveListFlow(
  c: SanctionController,
  parsed: ParsedList,
  meta: ListMeta,
  onProgress?: (f: number) => void,
): Promise<Result<{ info: SaveInfo; leftovers: number }>> {
  const store = c.documentStore();
  if (store === null) return fail('storage-failed');
  const saved = await saveSanctionList(store, parsed.entries, meta);
  if (!saved.ok) return saved;
  const index = await buildSanctionIndex(parsed.entries, onProgress ? { onProgress } : {});
  setLoaded({ hash: meta.hash, meta, entries: parsed.entries, index });
  const r = await c.commitChecked((cur) => recordListSaved(cur, meta, c.todayKey()));
  if (!r.ok) return r;
  return ok({ info: r.value, leftovers: saved.value.leftovers });
}

/** Removes the stored list and its record in the state (decisions and the record of the last run stay). */
export async function removeListFlow(c: SanctionController): Promise<Result<SaveInfo>> {
  const store = c.documentStore();
  if (store === null) return fail('storage-failed');
  const r = await removeSanctionList(store);
  if (!r.ok) return r;
  setLoaded(null);
  return c.commitChecked((cur) => recordListRemoved(cur, c.todayKey()));
}

/** Reads the stored list back and builds its index (slices, progress). 'bad-sanction-list' / 'bad-checksum' for a damaged list; `ok(null)` = none stored. */
export async function loadStoredListFlow(
  store: DocumentStore,
  state: AppState,
  options: { onProgress?: (f: number) => void; signal?: AbortFlag } = {},
): Promise<Result<LoadedList | null>> {
  const have = getLoaded();
  if (have && state.sanctions.list && have.hash === state.sanctions.list.hash) return ok(have);
  const sig = options.signal ? { signal: options.signal } : {};
  const stored = await loadSanctionList(store, sig);
  if (!stored.ok) return stored;
  if (stored.value === null) return ok(null);
  if (state.sanctions.list === null || state.sanctions.list.hash !== stored.value.meta.hash)
    return fail('stale-state');
  const index = await buildSanctionIndex(stored.value.entries, {
    ...sig,
    ...(options.onProgress ? { onProgress: options.onProgress } : {}),
  });
  const l: LoadedList = {
    hash: stored.value.meta.hash,
    meta: stored.value.meta,
    entries: stored.value.entries,
    index,
  };
  setLoaded(l);
  return ok(l);
}

export interface RunOutcome {
  result: RunResult;
  recorded: boolean;
  recordError: Reason | null;
  notScreened: number;
}

/** The comparison of every screening target with the loaded list; a COMPLETE run is recorded in the state (and logged). */
export async function runFlow(
  c: SanctionController,
  state: AppState,
  loaded: LoadedList,
  options: { onProgress?: (done: number, total: number) => void; signal?: AbortFlag } = {},
): Promise<RunOutcome> {
  const t = sanctionTargetsOf(state);
  const result = await screenTargets(t.targets, loaded.index, {
    ...(options.onProgress ? { onProgress: options.onProgress } : {}),
    ...(options.signal ? { signal: options.signal } : {}),
  });
  let recorded = false;
  let recordError: Reason | null = null;
  if (result.complete) {
    const resultHash = await runResultHash(result.hits);
    const r = await c.commitChecked((cur) =>
      recordRun(cur, {
        run: result,
        list: loaded.meta,
        today: c.todayKey(),
        notScreened: t.notScreened,
        resultHash,
      }),
    );
    recorded = r.ok;
    recordError = r.ok ? null : r.reason;
  }
  setLastResult({ result, listHash: loaded.hash, ranOn: c.todayKey(), recorded });
  return { result, recorded, recordError, notScreened: t.notScreened };
}

/** Saves a decision on a hit on the state that is current when its turn comes. */
export function decideFlow(
  c: SanctionController,
  loaded: LoadedList,
  hit: SanctionHit,
  req: DecideRequest,
): Promise<Result<SaveInfo>> {
  return c.commitChecked((cur) => {
    const r = decideHit(
      cur,
      hit,
      req,
      { listDate: loaded.meta.listDate, listHash: loaded.hash },
      c.todayKey(),
    );
    return r.ok ? ok(r.value.state) : r;
  });
}

export function withdrawFlow(
  c: SanctionController,
  id: string,
  reason: string,
): Promise<Result<SaveInfo>> {
  return c.commitChecked((cur) => {
    const r = withdrawSanctionDecision(cur, id, reason, c.todayKey());
    return r.ok ? ok(r.value.state) : r;
  });
}
