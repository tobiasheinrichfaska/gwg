import { normalizeName } from './sanctions.ts';
import type { SanctionEntry } from './sanctionList.ts';

/** 64-bit hash of a text as 16 hex characters (two 32-bit mixes). Detects changes; it is no security measure. */
export function hash64(s: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x1b873593;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619);
    h2 = Math.imul(h2 ^ c, 2246822519) + (h2 >>> 13);
    h2 |= 0;
  }
  const fin = (h: number, k: number) => {
    let x = (h ^ k) >>> 0;
    x ^= x >>> 16;
    x = Math.imul(x, 2246822507);
    x ^= x >>> 13;
    x = Math.imul(x, 3266489909);
    x ^= x >>> 16;
    return (x >>> 0).toString(16).padStart(8, '0');
  };
  return fin(h1, s.length) + fin(h2, h1);
}

/** Fingerprint of a list entry: its names (as written, order-free) and birth dates. A change of any of them gives another value. */
export function entryFingerprint(e: Pick<SanctionEntry, 'names' | 'births' | 'kind'>): string {
  const names = e.names.map((n) => normalizeName(n)).sort();
  const births = [...e.births].sort();
  return `e1:${hash64(JSON.stringify([e.kind, names, births]))}`;
}
