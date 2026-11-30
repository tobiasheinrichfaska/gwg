import {
  MAX_SANCTION_CHUNKS,
  MAX_SANCTION_ENTRIES,
  SANCTION_CHUNK_CHARS,
  SANCTION_LOCK_NAME,
} from './config.ts';
import { fail, ok, type Reason, type Result } from './model.ts';
import { createSlicer, type SliceOptions } from './slicer.ts';
import { checkListMeta } from './sanctionState.ts';
import { entryLine, parseEntryLine, type ListMeta, type SanctionEntry } from './sanctionList.ts';
import { StoreError, sha256Hex, type DocumentStore } from './store.ts';

/*
 * The sanctions list in the store (round 34), OUTSIDE the main state: its own keys, `sanctions/current` (pointer: generation, meta, size and SHA-256 of every
 * block) and `sanctions/list/g<generation>/p<n>` (blocks of compact entry lines, about 2 million characters each, up to 60 million in all). Same pattern as
 * `saveState`: all blocks of a NEW generation first, then the pointer, then the old generation is deleted; an error at any write leaves the old list
 * readable. No fallback generation is kept (the list is public data the user can load again); a damaged list is an error ('bad-sanction-list' or
 * 'bad-checksum'), never a partial list. Under its own exclusive lock (not the state lock: a big write must not hold up saving the state).
 */

const POINTER = 'sanctions/current';
const blockKey = (gen: number, n: number) => `sanctions/list/g${gen}/p${n}`;
const GEN = /^sanctions\/list\/g(\d+)\//;
const HEX64 = /^[0-9a-f]{64}$/;

interface Block {
  chars: number;
  sha256: string;
}
interface Pointer {
  generation: number;
  meta: ListMeta;
  blocks: Block[];
}

export interface StoredList {
  meta: ListMeta;
  entries: SanctionEntry[];
  generation: number;
}

const reasonOf = (e: unknown): Reason => (e instanceof StoreError ? e.reason : 'storage-failed');

function parsePointer(text: string): Result<Pointer> {
  let d: unknown;
  try {
    d = JSON.parse(text) as unknown;
  } catch {
    return fail('bad-sanction-list');
  }
  if (typeof d !== 'object' || d === null || Array.isArray(d)) return fail('bad-sanction-list');
  const o = d as Record<string, unknown>;
  const keys = ['format', 'version', 'generation', 'meta', 'blocks'];
  if (Object.keys(o).length !== keys.length || !keys.every((k) => Object.hasOwn(o, k)))
    return fail('bad-sanction-list');
  if (o.format !== 'gwg-sanctions' || o.version !== 1) return fail('bad-sanction-list');
  if (typeof o.generation !== 'number' || !Number.isSafeInteger(o.generation) || o.generation < 1)
    return fail('bad-sanction-list');
  const meta = checkListMeta(o.meta);
  if (!meta.ok) return fail('bad-sanction-list');
  if (!Array.isArray(o.blocks) || o.blocks.length > MAX_SANCTION_CHUNKS)
    return fail('bad-sanction-list');
  const blocks: Block[] = [];
  for (const b of o.blocks as unknown[]) {
    if (typeof b !== 'object' || b === null) return fail('bad-sanction-list');
    const x = b as Record<string, unknown>;
    if (
      Object.keys(x).length !== 2 ||
      typeof x.chars !== 'number' ||
      !Number.isSafeInteger(x.chars) ||
      x.chars < 1
    )
      return fail('bad-sanction-list');
    if (typeof x.sha256 !== 'string' || !HEX64.test(x.sha256)) return fail('bad-sanction-list');
    blocks.push({ chars: x.chars, sha256: x.sha256 });
  }
  return ok({ generation: o.generation, meta: meta.value, blocks });
}

async function safe<T>(f: () => Promise<T>): Promise<Result<T>> {
  try {
    return ok(await f());
  } catch (e) {
    return fail(reasonOf(e));
  }
}

/** The pointer's generation and meta (cheap: no block is read); `ok(null)` = no list stored; an unreadable pointer is 'bad-sanction-list'. */
export async function readSanctionPointer(
  store: DocumentStore,
): Promise<Result<{ generation: number; meta: ListMeta } | null>> {
  const p = await safe(() => store.get(POINTER));
  if (!p.ok) return p;
  if (p.value === null) return ok(null);
  const ptr = parsePointer(p.value);
  return ptr.ok ? ok({ generation: ptr.value.generation, meta: ptr.value.meta }) : ptr;
}

/** Compact lines in blocks of about `SANCTION_CHUNK_CHARS` characters, every block ending with a line break. 'too-large' above `MAX_SANCTION_CHUNKS` blocks. */
export async function chunkEntries(
  entries: readonly SanctionEntry[],
  options: SliceOptions = {},
): Promise<Result<string[]>> {
  const sl = createSlicer(options);
  if (entries.length > MAX_SANCTION_ENTRIES) return fail('too-large');
  const blocks: string[] = [];
  let cur: string[] = [];
  let size = 0;
  for (let i = 0; i < entries.length; i++) {
    const l = entryLine(entries[i] as SanctionEntry);
    cur.push(l);
    size += l.length + 1;
    if (size >= SANCTION_CHUNK_CHARS) {
      blocks.push(cur.join('\n') + '\n');
      cur = [];
      size = 0;
    }
    if ((i & 255) === 0) await sl.tick();
  }
  if (cur.length > 0) blocks.push(cur.join('\n') + '\n');
  if (blocks.length > MAX_SANCTION_CHUNKS) return fail('too-large');
  return ok(blocks);
}

/**
 * Stores the list as the next generation. `meta.entryCount` must equal the number of entries. Codes: 'bad-sanction-list' (meta or entries unusable),
 * 'too-large', 'stale-state' (another tab changed the pointer meanwhile), 'storage-full', 'storage-failed'. Never leaves a half list readable.
 */
export async function saveSanctionList(
  store: DocumentStore,
  entries: readonly SanctionEntry[],
  meta: ListMeta,
  options: SliceOptions = {},
): Promise<Result<{ generation: number; leftovers: number }>> {
  const m = checkListMeta(meta);
  if (!m.ok || meta.entryCount !== entries.length) return fail('bad-sanction-list');
  const chunks = await chunkEntries(entries, options);
  if (!chunks.ok) return chunks;
  const sums: Block[] = [];
  try {
    for (const c of chunks.value) sums.push({ chars: c.length, sha256: await sha256Hex(c) });
  } catch (e) {
    return fail(reasonOf(e));
  }
  const run = () => writeLocked(store, chunks.value, sums, meta);
  if (typeof store.withExclusive !== 'function') return run();
  try {
    return await store.withExclusive(SANCTION_LOCK_NAME, run);
  } catch (e) {
    return fail(reasonOf(e));
  }
}

async function writeLocked(
  store: DocumentStore,
  chunks: string[],
  sums: Block[],
  meta: ListMeta,
): Promise<Result<{ generation: number; leftovers: number }>> {
  const p = await safe(() => store.get(POINTER));
  if (!p.ok) return p;
  let stored = 0;
  if (p.value !== null) {
    const ptr = parsePointer(p.value);
    if (ptr.ok) stored = ptr.value.generation; // an unreadable pointer is simply replaced: the list is public data
  }
  const keys = await safe(() => store.keys('sanctions/list/'));
  if (!keys.ok) return keys;
  let top = stored;
  for (const k of keys.value) {
    const g = GEN.exec(k);
    if (g) top = Math.max(top, Number(g[1]));
  }
  const generation = top + 1;
  try {
    for (let i = 0; i < chunks.length; i++)
      await store.put(blockKey(generation, i), chunks[i] as string);
    const again = await store.get(POINTER);
    if (again !== p.value) return fail('stale-state');
    await store.put(
      POINTER,
      JSON.stringify({ format: 'gwg-sanctions', version: 1, generation, meta, blocks: sums }),
    );
  } catch (e) {
    return fail(reasonOf(e));
  }
  let leftovers = 0;
  try {
    for (const k of await store.keys('sanctions/list/')) {
      const g = GEN.exec(k);
      if (g && Number(g[1]) !== generation) {
        try {
          await store.delete(k);
        } catch {
          leftovers++;
        }
      }
    }
  } catch {
    leftovers++;
  }
  return ok({ generation, leftovers });
}

/**
 * Reads the stored list: pointer, every block against its size and SHA-256, every line strictly, the number of entries against the meta, ids once.
 * `ok(null)` = no list. A missing block, a wrong checksum or a bad line is an error (no partial list); a failing read is 'storage-failed'.
 */
export async function loadSanctionList(
  store: DocumentStore,
  options: SliceOptions = {},
): Promise<Result<StoredList | null>> {
  const sl = createSlicer(options);
  const p = await safe(() => store.get(POINTER));
  if (!p.ok) return p;
  if (p.value === null) return ok(null);
  const ptr = parsePointer(p.value);
  if (!ptr.ok) return ptr;
  const entries: SanctionEntry[] = [];
  const ids = new Set<string>();
  for (let i = 0; i < ptr.value.blocks.length; i++) {
    const b = ptr.value.blocks[i] as Block;
    const t = await safe(() => store.get(blockKey(ptr.value.generation, i)));
    if (!t.ok) return t;
    if (t.value === null) return fail('bad-sanction-list');
    if (t.value.length !== b.chars) return fail('bad-checksum');
    let sum: string;
    try {
      sum = await sha256Hex(t.value);
    } catch (e) {
      return fail(reasonOf(e));
    }
    if (sum !== b.sha256) return fail('bad-checksum');
    if (!t.value.endsWith('\n')) return fail('bad-sanction-list');
    let from = 0;
    let n = 0;
    while (from < t.value.length) {
      const nl = t.value.indexOf('\n', from);
      const line = t.value.slice(from, nl);
      from = nl + 1;
      const e = parseEntryLine(line);
      if (e === null || ids.has(e.id)) return fail('bad-sanction-list');
      ids.add(e.id);
      entries.push(e);
      if ((++n & 255) === 0) await sl.tick();
    }
    await sl.tick();
  }
  if (entries.length !== ptr.value.meta.entryCount) return fail('bad-sanction-list');
  return ok({ meta: ptr.value.meta, entries, generation: ptr.value.generation });
}

/** Removes the stored list: the pointer first (then there is no list), then the blocks (a failing delete is reported as `leftovers`). */
export async function removeSanctionList(
  store: DocumentStore,
): Promise<Result<{ leftovers: number }>> {
  const run = async (): Promise<Result<{ leftovers: number }>> => {
    const d = await safe(() => store.delete(POINTER));
    if (!d.ok) return d;
    let leftovers = 0;
    try {
      for (const k of await store.keys('sanctions/')) {
        try {
          await store.delete(k);
        } catch {
          leftovers++;
        }
      }
    } catch {
      leftovers++;
    }
    return ok({ leftovers });
  };
  if (typeof store.withExclusive !== 'function') return run();
  try {
    return await store.withExclusive(SANCTION_LOCK_NAME, run);
  } catch (e) {
    return fail(reasonOf(e));
  }
}
