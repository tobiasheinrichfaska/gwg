import {
  CIRCA_TOLERANCE_YEARS,
  COMPANY_FORM_TOKENS,
  MAX_NAME_LENGTH,
  MAX_NAME_TOKENS,
  MAX_SANCTION_RUN_HITS,
  SANCTION_THRESHOLDS,
} from './config.ts';
import { entryFingerprint } from './sanctionFp.ts';
import type { SanctionEntry } from './sanctionList.ts';
import {
  classifyMatchAny,
  companyNameSimilarity,
  initialsMatch,
  isCjk,
  isWeakMatch,
  isInitialToken,
  levenshtein,
  nameSimilarity,
  normalizeName,
  ratio,
  tokensOf,
  type PartialDate,
} from './sanctions.ts';
import { Aborted, createSlicer, type SliceOptions, type Slicer } from './slicer.ts';

/*
 * The index of a sanctions list and the comparison (round 34).
 *
 * GOAL: 5 000 parties against 200 000 names in seconds, WITHOUT a false negative against the full comparison: the candidate set contains EVERY
 * (target, list name) pair whose `nameSimilarity` / `companyNameSimilarity` is at least `SANCTION_THRESHOLDS.possible`. Candidates are then scored
 * with the REAL functions, so the index changes which pairs are looked at, never what a similarity is.
 *
 * Why nothing is missed. `nameSimilarity(a, b)` is the maximum of four things; each gets a generator whose candidate set is a SUPERSET of the pairs that
 * reach the threshold by that thing (arguments below; `tests/sanctionIndex.test.ts` checks them against brute force with thousands of disturbed names):
 *  (1) WHOLE: ratio of the sorted, joined words >= 0.85, i.e. edit distance <= floor(0.15 L) with L the longer length. Count lemma (Gravano et al.):
 *      edit distance k leaves at least max(nx, ny) - 3k of the trigrams in common (nx = |x| - 2). With L >= 6 that is >= 1 (k = 0 for L <= 6; 0.55 L - 2 > 0
 *      beyond). So a pair shares trigrams; the PREFIX filter probes only the rarest kn - tau + 1 of the query's known trigrams (a pair sharing tau of them
 *      must share one of those), then the exact count is checked per candidate. Names shorter than 6 characters are compared by length bucket (ratio >= 0.85
 *      forces a length within [0.85 L, L / 0.85]; a name of 6+ and one below 6 can never reach 0.85, so the two worlds do not meet).
 *  (2) TOKENWISE: min of the length-weighted average of each word's best partner ratio, in both directions, >= 0.85. If NO word of a set S with more than
 *      44.12 % of the total word length has a partner at ratio >= 0.66, the average is below 0.85 (those words add < 0.66 each, the rest at most 1). So the
 *      neighbours (>= 0.66) of S's words, or, from the list side, of the signature words of the list name, find every pair. The neighbours of a word are found
 *      EXACTLY: equal, or bigram count lemma for pairs with L >= 4 (edit distance k leaves >= max(n) - 2k >= 1 bigrams, n = length - 1), or a scan of the
 *      words of 3 characters or fewer. The candidates are then cut by an UPPER BOUND of both directions (unknown partners count at most 0.66).
 *  (3) CONTAINMENT: every word of the shorter name (fewer words) has an equal word or a close partner in the longer one. Since round 35 the SCORER calls a
 *      partner close at ratio >= `CONTAINMENT_FUZZY_RATIO` (0.8), or, with several words on the shorter side and one of them equal to a word of the longer name
 *      (the anchor), at one edit (ratio >= 0.66 for words of 3+ letters). The generator below keeps the wider test ratio >= 0.66 on purpose: a stricter scorer needs
 *      a SUPERSET of its pairs as candidates, and every pair the scorer accepts has ratio >= 0.66, so nothing the new rule accepts can be missed
 *      (`tests/sanctionAlarm.test.ts` checks that against the brute force and fails when the scorer is looser than the generator, mutation-checked with 0.5). So every word of the shorter
 *      one is a neighbour: if the query is the shorter, the neighbours of its rarest word list the names; if the list name is the shorter, ALL its words
 *      are neighbours of query words, so its rarest word is (list of names by rarest word).
 *  (4) CJK: both names mostly CJK and the ratio of the words joined WITHOUT blanks >= 0.6: scan of the CJK names by length window (exact).
 * Companies: `companyNameSimilarity` is max(raw, core) with the legal-form words removed: a second index over the cores finds the core pairs.
 * Where a guarantee would not hold the case falls back to a full scan (nothing here needs it: documented in docs/data-model.html 5i).
 * WEAK hits (round 35) are a property of a SCORED pair (`isWeakMatch`, derived, not stored): they change the rank of a hit, never the candidate set or the
 * threshold, so the guarantee above covers them unchanged.
 * NaN (a name that cannot be compared) never gets into the index: the list reader drops such names with a count; a party with such a name is
 * reported as not comparable, never as "no hit".
 */

const EPS = 1e-9;
const POSSIBLE = SANCTION_THRESHOLDS.possible;

export interface SanctionTarget {
  key: string;
  kind: 'person' | 'gesellschaft';
  name: string;
  birth: PartialDate;
  /** Fingerprint of the party (name, birth date, legal form / register number); set by the caller. */
  fp: string;
}

/** 'ungefaehr': the list date is marked circa and its year lies within `CIRCA_TOLERANCE_YEARS` of the party's (not a refutation). */
export type BirthRelation = 'gleich' | 'jahr-gleich' | 'ungefaehr' | 'abweichend' | 'fehlt';

export interface SanctionHit {
  target: SanctionTarget;
  entry: SanctionEntry;
  entryFp: string;
  /** 0..1, never NaN (not comparable parties are not hits). */
  similarity: number;
  /** The list name with the best similarity and whether it is the main name or an alias. */
  matchedName: string;
  via: 'name' | 'alias';
  cls: 'rot' | 'gelb';
  birth: BirthRelation;
  /** A person against a company entry (or the other way round): a hint only, it stays a hit. */
  kindMismatch: boolean;
  /**
   * WEAK hit (round 35): every list name of the entry that reaches the threshold does so only through one close short list word or (companies) only through
   * generic company words. It stays a hit, must be decided and counts as open; the lists only rank it after the normal hits. Derived, not stored.
   */
  weak: boolean;
}

/** `ratio` with the guard of the callers (never NaN). */
const R = ratio;

/* ---------------------------------------------------------------- neighbours of a word (ratio >= 0.66) */

/**
 * Words (a subset of the view's words) searchable for neighbours: all words whose `ratio` to a given word is at least 0.66 (and the equal word),
 * EXACT: equal, or the bigram count lemma for pairs with L >= 4 (edit distance k leaves >= max(n) - 2k >= 1 bigrams, n = length - 1; k = floor(0.34 L)),
 * or a scan of the words of 2 to 3 characters for pairs with L <= 3. Cheap cuts before the edit distance: the bigram count per word length, the letter
 * histogram (k edits leave at least L - k letters in common).
 */
class TokenIndex {
  private readonly bigramPost = new Map<number, Int32Array>();
  private tokLen = new Uint8Array(0);
  private hist = new Uint8Array(0);
  /** Presence mask of the letters (code & 31) per word: the words differ in at most k letters, so at most k letters of one are missing from the other. */
  private mask = new Int32Array(0);
  private count = new Uint8Array(0);
  private touched = new Int32Array(0);
  private readonly shortTok: number[][] = [[], [], [], []];
  private readonly exact = new Map<string, number>();
  private readonly cache = new Map<string, Map<number, number>>();
  constructor(
    private readonly strs: string[],
    /** Global word id of each local word. */
    private readonly gids: number[],
  ) {}

  async build(sl: Slicer): Promise<void> {
    const n = this.strs.length;
    this.tokLen = Uint8Array.from(this.strs, (t) => Math.min(255, t.length));
    this.hist = new Uint8Array(n * 32);
    this.mask = new Int32Array(n);
    this.count = new Uint8Array(n);
    this.touched = new Int32Array(n);
    const tmp = new Map<number, number[]>();
    for (let t = 0; t < n; t++) {
      const str = this.strs[t] as string;
      this.exact.set(str, t);
      if (str.length >= 2 && str.length <= 3) (this.shortTok[str.length] as number[]).push(t);
      for (let k = 0; k < str.length; k++) {
        const at = t * 32 + (str.charCodeAt(k) & 31);
        if ((this.hist[at] as number) < 255) (this.hist[at] as number)++;
        this.mask[t] = (this.mask[t] as number) | (1 << (str.charCodeAt(k) & 31));
      }
      let prev = -1;
      const seen = new Set<number>();
      for (let k = 0; k + 2 <= str.length; k++) {
        const code = str.charCodeAt(k) * 65536 + str.charCodeAt(k + 1);
        if (code === prev || seen.has(code)) continue;
        prev = code;
        seen.add(code);
        const l = tmp.get(code);
        if (l) l.push(t);
        else tmp.set(code, [t]);
      }
      if ((t & 1023) === 0) await sl.tick();
    }
    for (const [code, list] of tmp) this.bigramPost.set(code, Int32Array.from(list));
  }

  /** Global word id -> ratio, for every word with ratio >= 0.66 to `t` (the equal word has 1). Cached; the cache is bounded. */
  async neighbours(t: string, sl: Slicer): Promise<Map<number, number>> {
    const hit = this.cache.get(t);
    if (hit) return hit;
    const res = new Map<number, number>();
    const len = t.length;
    const eq = this.exact.get(t);
    if (eq !== undefined) res.set(this.gids[eq] as number, 1);
    if (len >= 2) {
      const lo = Math.ceil(0.66 * len - EPS);
      const hi = Math.floor(len / 0.66 + EPS);
      const { count, touched, tokLen, hist, mask } = this;
      let qmask = 0;
      for (let k = 0; k < len; k++) qmask |= 1 << (t.charCodeAt(k) & 31);
      const kBy = new Int16Array(hi + 2);
      const needBy = new Int16Array(hi + 2);
      for (let ul = lo; ul <= hi; ul++) {
        const L = Math.max(len, ul);
        kBy[ul] = Math.floor(0.34 * L + EPS);
        needBy[ul] = L < 4 ? 32767 : L - 1 - 2 * (kBy[ul] as number);
      }
      const hq = new Uint8Array(32);
      for (let k = 0; k < len; k++) {
        const b = t.charCodeAt(k) & 31;
        hq[b] = Math.min(255, (hq[b] as number) + 1);
      }
      let nt = 0;
      const cand: number[] = [];
      // no awaits while the shared counters are in use
      for (let k = 0; k + 2 <= len; k++) {
        const post = this.bigramPost.get(t.charCodeAt(k) * 65536 + t.charCodeAt(k + 1));
        if (!post) continue;
        for (let p = 0; p < post.length; p++) {
          const u = post[p] as number;
          const ul = tokLen[u] as number;
          if (ul < lo || ul > hi) continue;
          const c = count[u] as number;
          if (c === 0) touched[nt++] = u;
          count[u] = c + 1;
          if (c + 1 === needBy[ul]) cand.push(u);
        }
      }
      for (let q = 0; q < nt; q++) count[touched[q] as number] = 0;
      for (const u of cand) {
        if (u === eq) continue;
        const ul = tokLen[u] as number;
        const L = Math.max(len, ul);
        const k = kBy[ul] as number;
        const mu = mask[u] as number;
        if (popcount(qmask & ~mu) > k || popcount(mu & ~qmask) > k) continue;
        let shared = 0;
        const base = u * 32;
        for (let b = 0; b < 32; b++) shared += Math.min(hq[b] as number, hist[base + b] as number);
        if (shared < L - k) continue;
        const d = levWithin(t, this.strs[u] as string, k);
        if (d > k) continue;
        const r = 1 - d / L;
        if (r >= 0.66) res.set(this.gids[u] as number, r);
      }
      if (len <= 3) {
        for (let ul = Math.max(2, lo); ul <= Math.min(3, hi); ul++)
          for (const u of this.shortTok[ul] as number[]) {
            if (u === eq) continue;
            const r = R(t, this.strs[u] as string);
            if (r >= 0.66) res.set(this.gids[u] as number, r);
          }
      }
    }
    if (this.cache.size >= 4000) this.cache.clear();
    this.cache.set(t, res);
    if (sl.due()) await sl.yieldNow();
    return res;
  }
}

function popcount(x: number): number {
  let v = x - ((x >>> 1) & 0x55555555);
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  return Math.imul((v + (v >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24;
}

/** Do two words count as close for the containment rule: equal, or ratio >= 0.66 (a superset of "equal, or >= 0.66 with 3+ letters"). */
function close(a: string, b: string): boolean {
  if (a === b) return true;
  const L = Math.max(a.length, b.length);
  const k = Math.floor(0.34 * L + EPS);
  return levWithin(a, b, k) <= k;
}

/** The exact ratio of two words (same value as `ratio`). */
function tokRatio(a: string, b: string): number {
  const L = Math.max(a.length, b.length);
  if (L === 0) return 0;
  return 1 - levWithin(a, b, L) / L;
}

/* ---------------------------------------------------------------- one view (raw names or company cores) */

class View {
  strs: string[] = [];
  /** Global name index of each view name. */
  nameOf: number[] = [];
  joined: string[] = [];
  tokStart: number[] = [0];
  tokIds: number[] = [];
  tokMap = new Map<string, number>();
  tokStr: string[] = [];
  tokDf: number[] = [];
  cjkStr: (string | null)[] = [];
  // built in `finish`
  tokPost: number[][] = [];
  rareList: number[][] = [];
  full: TokenIndex | null = null;
  /** Word indexes over the words of names with at most m words (m = 1, 2), built when a query needs them. */
  sub: (TokenIndex | null)[] = [null, null, null];
  gramMap = new Map<string, number>();
  gramPost: number[][] = [];
  nameGrams: Int32Array[] = [];
  private stamp = new Uint32Array(0);
  private stampGen = 0;
  shortByLen = new Map<number, number[]>();
  /** Names with initials and at least one other word, by their rarest NON-initial word (word id): the initials rule, list name as the side with initials. */
  initKey = new Map<number, number[]>();
  cjkByLen = new Map<number, number[]>();

  add(str: string, nameIdx: number, toks: string[]): void {
    this.strs.push(str);
    this.nameOf.push(nameIdx);
    for (const t of toks) {
      let id = this.tokMap.get(t);
      if (id === undefined) {
        id = this.tokStr.length;
        this.tokMap.set(t, id);
        this.tokStr.push(t);
        this.tokDf.push(0);
      }
      this.tokIds.push(id);
    }
    this.tokStart.push(this.tokIds.length);
    this.joined.push([...toks].sort().join(' '));
    this.cjkStr.push(isCjk(toks) ? toks.join('') : null);
  }

  size(): number {
    return this.strs.length;
  }

  /** The words of view name i, as strings. */
  tokensOfName(i: number): string[] {
    const out: string[] = [];
    for (let p = this.tokStart[i] as number; p < (this.tokStart[i + 1] as number); p++)
      out.push(this.tokStr[this.tokIds[p] as number] as string);
    return out;
  }

  private ntok(i: number): number {
    return (this.tokStart[i + 1] as number) - (this.tokStart[i] as number);
  }

  async finish(sl: Slicer): Promise<void> {
    const n = this.size();
    // word document frequency (distinct per name), posting lists, the rarest word of every name
    this.tokPost = [];
    for (let t = 0; t < this.tokStr.length; t++) {
      this.tokPost.push([]);
      if ((t & 4095) === 0) await sl.tick();
    }
    for (let i = 0; i < n; i++) {
      const seen = new Set<number>();
      for (let p = this.tokStart[i] as number; p < (this.tokStart[i + 1] as number); p++) {
        const t = this.tokIds[p] as number;
        if (seen.has(t)) continue;
        seen.add(t);
        (this.tokPost[t] as number[]).push(i);
      }
      if ((i & 255) === 0) await sl.tick();
    }
    for (let t = 0; t < this.tokStr.length; t++)
      this.tokDf[t] = (this.tokPost[t] as number[]).length;
    this.rareList = [];
    for (let t = 0; t < this.tokStr.length; t++) {
      this.rareList.push([]);
      if ((t & 4095) === 0) await sl.tick();
    }
    for (let i = 0; i < n; i++) {
      let best = this.tokIds[this.tokStart[i] as number] as number;
      for (let p = this.tokStart[i] as number; p < (this.tokStart[i + 1] as number); p++) {
        const t = this.tokIds[p] as number;
        const df = this.tokDf[t] as number;
        const bd = this.tokDf[best] as number;
        if (df < bd || (df === bd && t < best)) best = t;
      }
      (this.rareList[best] as number[]).push(i);
      if ((i & 255) === 0) await sl.tick();
    }
    for (let i = 0; i < n; i++) {
      let key = -1;
      let hasInitial = false;
      for (let p = this.tokStart[i] as number; p < (this.tokStart[i + 1] as number); p++) {
        const t = this.tokIds[p] as number;
        if (isInitialToken(this.tokStr[t] as string)) {
          hasInitial = true;
          continue;
        }
        if (
          key === -1 ||
          (this.tokDf[t] as number) < (this.tokDf[key] as number) ||
          ((this.tokDf[t] as number) === (this.tokDf[key] as number) && t < key)
        )
          key = t;
      }
      if (hasInitial && key !== -1) {
        const l = this.initKey.get(key);
        if (l) l.push(i);
        else this.initKey.set(key, [i]);
      }
      if ((i & 255) === 0) await sl.tick();
    }
    const allIds: number[] = [];
    for (let t = 0; t < this.tokStr.length; t++) {
      allIds.push(t);
      if ((t & 4095) === 0) await sl.tick();
    }
    this.full = new TokenIndex(this.tokStr, allIds);
    await this.full.build(sl);
    // trigrams of the joined strings (names of 6+ characters), short names by length, CJK names by length
    this.stamp = new Uint32Array(n);
    this.nameGrams = new Array<Int32Array>(n);
    for (let i = 0; i < n; i++) {
      const j = this.joined[i] as string;
      if (j.length < 6) {
        const l = this.shortByLen.get(j.length);
        if (l) l.push(i);
        else this.shortByLen.set(j.length, [i]);
        this.nameGrams[i] = new Int32Array(0);
      } else {
        const ids: number[] = [];
        for (let k = 0; k + 3 <= j.length; k++) {
          const g = j.slice(k, k + 3);
          let id = this.gramMap.get(g);
          if (id === undefined) {
            id = this.gramPost.length;
            this.gramMap.set(g, id);
            this.gramPost.push([]);
          }
          ids.push(id);
        }
        ids.sort((a, b) => a - b);
        this.nameGrams[i] = Int32Array.from(ids);
        let prev = -1;
        for (const id of ids) {
          if (id !== prev) (this.gramPost[id] as number[]).push(i);
          prev = id;
        }
      }
      const c = this.cjkStr[i];
      if (c !== null && c !== undefined) {
        const l = this.cjkByLen.get(c.length);
        if (l) l.push(i);
        else this.cjkByLen.set(c.length, [i]);
      }
      if ((i & 255) === 0) await sl.tick();
    }
  }

  /** The word index for names with at most m words (m = 1 or 2); the full one for more. */
  private async indexFor(m: number, sl: Slicer): Promise<TokenIndex> {
    if (m >= 3) return this.full as TokenIndex;
    const have = this.sub[m];
    if (have) return have;
    const keep = new Set<number>();
    for (let i = 0; i < this.size(); i++) {
      if (this.ntok(i) <= m)
        for (let p = this.tokStart[i] as number; p < (this.tokStart[i + 1] as number); p++)
          keep.add(this.tokIds[p] as number);
      if ((i & 4095) === 0) await sl.tick();
    }
    const ids = Int32Array.from(keep).sort();
    const strs: string[] = [];
    for (let k = 0; k < ids.length; k++) {
      strs.push(this.tokStr[ids[k] as number] as string);
      if ((k & 4095) === 0) await sl.tick();
    }
    const ti = new TokenIndex(strs, Array.from(ids));
    await ti.build(sl);
    this.sub[m] = ti;
    return ti;
  }

  /** Does the list name i (as words) reach 0.85 in the tokenwise average, in both directions? Exact (the same arithmetic as `nameSimilarity`'s `tokenwise`). */
  private tokenwiseReaches(
    i: number,
    tq: string[],
    mass: number,
    known: Map<string, Map<number, number>>,
  ): boolean {
    const s = this.tokStart[i] as number;
    const n = this.tokStart[i + 1] as number;
    let sum = 0;
    for (const t of tq) {
      const m = known.get(t);
      let best = 0;
      for (let p = s; p < n; p++) {
        const u = this.tokIds[p] as number;
        const r = m ? m.get(u) : undefined;
        const v = r !== undefined ? r : tokRatio(t, this.tokStr[u] as string);
        if (v > best) best = v;
        if (best === 1) break;
      }
      sum += t.length * best;
    }
    if (sum / mass < POSSIBLE - EPS) return false;
    let wy = 0;
    let sy = 0;
    const memo = new Map<number, number>();
    for (let p = s; p < n; p++) {
      const u = this.tokIds[p] as number;
      const us = this.tokStr[u] as string;
      let best = memo.get(u);
      if (best === undefined) {
        best = 0;
        for (const t of tq) {
          const r = tokRatio(t, us);
          if (r > best) best = r;
        }
        memo.set(u, best);
      }
      wy += us.length;
      sy += us.length * best;
    }
    return wy === 0 || sy / wy >= POSSIBLE - EPS;
  }

  /**
   * View names that may reach 0.85 with the query (a superset). `qs` is the query string of THIS view (raw name or core).
   * Returns view indices.
   */
  async candidates(qs: string, sl: Slicer): Promise<Set<number>> {
    const out = new Set<number>();
    const tq = tokensOf(qs);
    if (tq.length === 0) return out;
    const X = [...tq].sort().join(' ');
    const Lx = X.length;
    // (1) whole
    if (Lx < 6) {
      const lo = Math.ceil(POSSIBLE * Lx - EPS);
      const hi = Math.floor(Lx / POSSIBLE + EPS);
      for (let l = Math.max(1, lo); l <= Math.min(5, hi); l++)
        for (const i of this.shortByLen.get(l) ?? [])
          if (R(X, this.joined[i] as string) >= POSSIBLE - EPS) out.add(i);
    } else {
      const lo = Math.max(6, Math.ceil(POSSIBLE * Lx - EPS));
      const hi = Math.floor(Lx / POSSIBLE + EPS);
      let tauMin = Infinity;
      for (let ly = lo; ly <= hi; ly++) {
        const L = Math.max(Lx, ly);
        tauMin = Math.min(tauMin, L - 2 - 3 * Math.floor(0.15 * L + EPS));
      }
      if (!Number.isFinite(tauMin)) tauMin = 1;
      tauMin = Math.max(1, tauMin);
      const known: number[] = [];
      for (let k = 0; k + 3 <= Lx; k++) {
        const id = this.gramMap.get(X.slice(k, k + 3));
        if (id !== undefined) known.push(id);
      }
      if (known.length >= tauMin) {
        const sortedQ = Int32Array.from(known).sort();
        known.sort(
          (a, b) => (this.gramPost[a] as number[]).length - (this.gramPost[b] as number[]).length,
        );
        const probe = new Set(known.slice(0, known.length - tauMin + 1));
        const gen = ++this.stampGen;
        let n = 0;
        for (const g of probe) {
          for (const i of this.gramPost[g] as number[]) {
            const ly = (this.joined[i] as string).length;
            if (ly < lo || ly > hi || this.stamp[i] === gen) continue;
            this.stamp[i] = gen;
            const L = Math.max(Lx, ly);
            const tau = L - 2 - 3 * Math.floor(0.15 * L + EPS);
            if (sharedCount(sortedQ, this.nameGrams[i] as Int32Array) >= tau) out.add(i);
          }
          if ((++n & 3) === 0 && sl.due()) await sl.yieldNow();
        }
      }
    }
    // (2) / (3) word level
    const full = this.full as TokenIndex;
    const distinct = [...new Set(tq)].sort((a, b) => b.length - a.length || (a < b ? -1 : 1));
    const mass = tq.reduce((s, t) => s + t.length, 0);
    // S: the longest words until they hold more than 44.12 % of the total word length. If NO word of S has a partner >= 0.66, the tokenwise average
    // stays below 0.85 (those words add less than 0.66 each, the rest at most 1), so the neighbours of S's words list every such pair.
    const S: string[] = [];
    let sMass = 0;
    for (const t of distinct) {
      S.push(t);
      sMass += t.length * tq.filter((x) => x === t).length;
      if (sMass >= 0.4412 * mass) break;
    }
    const nbs = new Map<string, Map<number, number>>();
    for (const t of S) nbs.set(t, await full.neighbours(t, sl));
    const unionPost = (maps: Iterable<Map<number, number>>): Set<number> => {
      const s = new Set<number>();
      for (const m of maps)
        for (const u of m.keys()) for (const i of this.tokPost[u] as number[]) s.add(i);
      return s;
    };
    {
      let w = 0;
      for (const i of unionPost(nbs.values())) {
        if ((++w & 127) === 0 && sl.due()) await sl.yieldNow();
        if (out.has(i)) continue;
        if (this.tokenwiseReaches(i, tq, mass, nbs)) out.add(i);
      }
    }
    // (3a) the query is the shorter name: every query word has a partner; the longest word's neighbours list the names
    {
      const tStar = S[0] as string;
      let w = 0;
      for (const i of unionPost([nbs.get(tStar) as Map<number, number>])) {
        if ((++w & 127) === 0 && sl.due()) await sl.yieldNow();
        if (out.has(i) || this.ntok(i) <= tq.length) continue;
        const s = this.tokStart[i] as number;
        const n = this.tokStart[i + 1] as number;
        let all = true;
        for (const t of distinct) {
          if (t === tStar) continue;
          let found = false;
          for (let p = s; p < n && !found; p++)
            found = close(t, this.tokStr[this.tokIds[p] as number] as string);
          if (!found) {
            all = false;
            break;
          }
        }
        if (all) out.add(i);
      }
    }
    // (3b) the list name is the shorter one: every one of its words is a neighbour of a query word; its rarest word is too
    if (tq.length >= 2) {
      const m = tq.length - 1;
      const ti = await this.indexFor(m, sl);
      const near = new Set<number>();
      for (const t of distinct) for (const u of (await ti.neighbours(t, sl)).keys()) near.add(u);
      let w = 0;
      for (const u of near)
        for (const i of this.rareList[u] as number[]) {
          if ((++w & 127) === 0 && sl.due()) await sl.yieldNow();
          if (out.has(i) || this.ntok(i) > m) continue;
          let all = true;
          for (let p = this.tokStart[i] as number; p < (this.tokStart[i + 1] as number); p++)
            if (!near.has(this.tokIds[p] as number)) {
              all = false;
              break;
            }
          if (all) out.add(i);
        }
    }
    // (5) initials rule (`initialsMatch`: 'J. Dupont' ~ 'Jean Dupont'). The pair needs every non-initial word of the side WITH initials to have a partner of
    // ratio >= 0.9 (so >= 0.66) in the other name. (5a) the query has initials: its longest non-initial word has a neighbour in the list name, so the
    // names holding a neighbour of it are a superset. (5b) the list name has initials: its rarest non-initial word (`initKey`) is a neighbour of some query word.
    // Candidates are cut by the real predicate, so only pairs that satisfy the rule are added.
    {
      const rest = tq.filter((t) => !isInitialToken(t));
      if (rest.length > 0 && rest.length < tq.length) {
        const star = [...rest].sort((a, b) => b.length - a.length || (a < b ? -1 : 1))[0] as string;
        let w = 0;
        for (const i of unionPost([await full.neighbours(star, sl)])) {
          if ((++w & 127) === 0 && sl.due()) await sl.yieldNow();
          if (!out.has(i) && initialsMatch(tq, this.tokensOfName(i))) out.add(i);
        }
      }
      let w = 0;
      for (const t of distinct) {
        for (const u of (await full.neighbours(t, sl)).keys())
          for (const i of this.initKey.get(u) ?? []) {
            if ((++w & 127) === 0 && sl.due()) await sl.yieldNow();
            if (!out.has(i) && initialsMatch(tq, this.tokensOfName(i))) out.add(i);
          }
      }
    }
    // (4) CJK
    const cq = isCjk(tq) ? tq.join('') : null;
    if (cq !== null) {
      const lo = Math.ceil(0.6 * cq.length - EPS);
      const hi = Math.floor(cq.length / 0.6 + EPS);
      for (let l = Math.max(1, lo); l <= hi; l++)
        for (const i of this.cjkByLen.get(l) ?? [])
          if (R(cq, this.cjkStr[i] as string) >= 0.6 - EPS) out.add(i);
    }
    return out;
  }
}

const rowA = new Int32Array(1024);
const rowB = new Int32Array(1024);

/** Edit distance of a and b when it is at most k, else k + 1 (stops early). Same distance as `levenshtein` where it answers. */
export function levWithin(a: string, b: string, k: number): number {
  const n = a.length;
  const m = b.length;
  if (Math.abs(n - m) > k) return k + 1;
  if (n === 0) return m <= k ? m : k + 1;
  if (m === 0) return n <= k ? n : k + 1;
  if (m + 1 > rowA.length) return levFallback(a, b, k);
  let prev = rowA;
  let cur = rowB;
  for (let j = 0; j <= m; j++) prev[j] = j;
  for (let i = 1; i <= n; i++) {
    cur[0] = i;
    let min = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= m; j++) {
      const v = Math.min(
        (prev[j] as number) + 1,
        (cur[j - 1] as number) + 1,
        (prev[j - 1] as number) + (ca === b.charCodeAt(j - 1) ? 0 : 1),
      );
      cur[j] = v;
      if (v < min) min = v;
    }
    if (min > k) return k + 1;
    const x = prev;
    prev = cur;
    cur = x;
  }
  const d = prev[m] as number;
  return d > k ? k + 1 : d;
}

function levFallback(a: string, b: string, k: number): number {
  const d = levenshtein(a, b);
  return d > k ? k + 1 : d;
}

function sharedCount(a: Int32Array, b: Int32Array): number {
  let i = 0;
  let j = 0;
  let c = 0;
  while (i < a.length && j < b.length) {
    const x = a[i] as number;
    const y = b[j] as number;
    if (x === y) {
      c++;
      i++;
      j++;
    } else if (x < y) i++;
    else j++;
  }
  return c;
}

/* ---------------------------------------------------------------- the index */

const COMPANY_FORMS = new Set(COMPANY_FORM_TOKENS.map(normalizeName));

/** The name without legal-form words, as `companyNameSimilarity` builds it (normalized, joined by blanks). */
export const companyCore = (name: string): string =>
  normalizeName(name)
    .split(' ')
    .filter((t) => t !== '' && !COMPANY_FORMS.has(t))
    .join(' ');

export interface SanctionIndex {
  entries: readonly SanctionEntry[];
  /** Every usable name of every entry, flattened; `entryOf[i]` is the entry of name i. */
  names: string[];
  entryOf: Int32Array;
  raw: View;
  /** The index over the company cores; built when the first company is compared (`ensureCore`). */
  core: View | null;
  /** Hidden: where the core view is built from. */
  coreBuilt: boolean;
  /** Names that could not be compared and were left out of the index (the list reader prevents this; > 0 only for lists built by hand). */
  skipped: number;
  /** Build time in milliseconds. */
  buildMs: number;
}

export interface BuildOptions extends SliceOptions {
  /** Progress 0..1. */
  onProgress?: (fraction: number) => void;
}

/** Builds the index in slices. Rejects with `Aborted` when the signal is set. Companies need the core view: built here too (cheap). */
export async function buildSanctionIndex(
  entries: readonly SanctionEntry[],
  options: BuildOptions = {},
): Promise<SanctionIndex> {
  const sl = createSlicer(options);
  const t0 = Date.now();
  const names: string[] = [];
  const owner: number[] = [];
  const raw = new View();
  let skipped = 0;
  for (let e = 0; e < entries.length; e++) {
    for (const n of (entries[e] as SanctionEntry).names) {
      // usable = comparable: the cases in which `nameSimilarity` answers NaN (too long, no words, too many words) are left out
      const toks = n.length > MAX_NAME_LENGTH ? [] : tokensOf(n);
      if (toks.length === 0 || toks.length > MAX_NAME_TOKENS) {
        skipped++; // the list reader never lets such a name in; defensive
        continue;
      }
      const idx = names.length;
      names.push(n);
      owner.push(e);
      raw.add(n, idx, toks);
    }
    if ((e & 127) === 0) {
      options.onProgress?.((e / Math.max(1, entries.length)) * 0.6);
      await sl.tick();
    }
  }
  await raw.finish(sl);
  options.onProgress?.(1);
  return {
    entries,
    names,
    entryOf: Int32Array.from(owner),
    raw,
    core: null,
    coreBuilt: false,
    skipped,
    buildMs: Date.now() - t0,
  };
}

/** Builds the core view (names without legal-form words) once; the first company that is compared needs it. */
export async function ensureCore(index: SanctionIndex, sl: Slicer = createSlicer()): Promise<void> {
  if (index.coreBuilt) return;
  const core = new View();
  for (let i = 0; i < index.names.length; i++) {
    const c = companyCore(index.names[i] as string);
    if (c !== '' && c.length <= MAX_NAME_LENGTH) {
      const toks = tokensOf(c);
      if (toks.length > 0 && toks.length <= MAX_NAME_TOKENS) core.add(c, i, toks);
    }
    if ((i & 255) === 0) await sl.tick();
  }
  await core.finish(sl);
  index.core = core;
  index.coreBuilt = true;
}

/** True when the party's name can be compared at all (not empty after normalization, within the length and word limits). */
export const targetComparable = (name: string): boolean =>
  !Number.isNaN(nameSimilarity(name, name));

/** Global name indices that may reach the threshold against the target: a superset of every pair with similarity >= 0.85. */
export async function candidateNames(
  index: SanctionIndex,
  target: Pick<SanctionTarget, 'kind' | 'name'>,
  sl: Slicer = createSlicer(),
): Promise<Set<number>> {
  const out = new Set<number>();
  for (const i of await index.raw.candidates(target.name, sl))
    out.add(index.raw.nameOf[i] as number);
  if (target.kind === 'gesellschaft') {
    await ensureCore(index, sl);
    const core = index.core as View;
    const c = companyCore(target.name);
    if (c !== '' && !Number.isNaN(nameSimilarity(c, c)))
      for (const i of await core.candidates(c, sl)) out.add(core.nameOf[i] as number);
  }
  return out;
}

/* ---------------------------------------------------------------- comparison */

const yearOf = (d: string): string => d.slice(0, 4);

export function birthRelation(
  targetBirth: PartialDate,
  entryBirths: readonly string[],
): BirthRelation {
  if (targetBirth === null || targetBirth === '' || entryBirths.length === 0) return 'fehlt';
  const ty = yearOf(targetBirth);
  if (!/^\d{4}/.test(targetBirth)) return 'fehlt';
  const plain = entryBirths.map((b) => (b.startsWith('~') ? b.slice(1) : b));
  if (plain.some((b) => b === targetBirth)) return 'gleich';
  if (plain.some((b) => yearOf(b) === ty)) return 'jahr-gleich';
  if (
    entryBirths.some(
      (b) =>
        b.startsWith('~') &&
        Math.abs(Number(yearOf(b.slice(1))) - Number(ty)) <= CIRCA_TOLERANCE_YEARS,
    )
  )
    return 'ungefaehr';
  return 'abweichend';
}

const simFor = (t: Pick<SanctionTarget, 'kind' | 'name'>, listName: string): number =>
  t.kind === 'gesellschaft'
    ? companyNameSimilarity(t.name, listName)
    : nameSimilarity(t.name, listName);

export interface RunCounts {
  targets: number;
  /** Names of the list x parties, as if every pair had been compared. */
  pairs: number;
  /** Pairs the index passed on and that were scored with the real similarity. */
  scored: number;
  red: number;
  yellow: number;
  /** Pairs at or above the threshold that the birth year cleared (green): not stored. */
  greenNotStored: number;
  notComparable: number;
}

export interface RunResult {
  hits: SanctionHit[];
  counts: RunCounts;
  /** Parties whose name cannot be compared: NOT screened. */
  notComparable: SanctionTarget[];
  /** Fingerprints of the parties that were screened completely. */
  screened: string[];
  complete: boolean;
  aborted: boolean;
  /** The hit limit `MAX_SANCTION_RUN_HITS` was reached: the run stops, `complete` is false. */
  truncated: boolean;
  durationMs: number;
  listEntries: number;
  listNames: number;
}

export interface ScreenOptions extends SliceOptions {
  onProgress?: (done: number, total: number) => void;
}

/** Compares one target with the list: its hits (red/yellow) and counts. Pure apart from the slicing. */
export async function screenTarget(
  target: SanctionTarget,
  index: SanctionIndex,
  sl: Slicer = createSlicer(),
): Promise<{ hits: SanctionHit[]; scored: number; greenNotStored: number }> {
  const cands = await candidateNames(index, target, sl);
  const best = new Map<number, { sim: number; name: number; weak: boolean }>();
  let scored = 0;
  for (const n of cands) {
    const sim = simFor(target, index.names[n] as string);
    scored++;
    if (!(sim >= POSSIBLE)) continue; // NaN cannot happen (names are usable); below the threshold is green
    const e = index.entryOf[n] as number;
    const weak = isWeakMatch(target.kind, target.name, index.names[n] as string);
    const cur = best.get(e);
    // an entry is weak only when EVERY name of it that reaches the threshold is weak
    if (!cur) best.set(e, { sim, name: n, weak });
    else {
      cur.weak = cur.weak && weak;
      if (sim > cur.sim) {
        cur.sim = sim;
        cur.name = n;
      }
    }
    if ((scored & 63) === 0 && sl.due()) await sl.yieldNow();
  }
  const hits: SanctionHit[] = [];
  let greenNotStored = 0;
  for (const [e, b] of best) {
    const entry = index.entries[e] as SanctionEntry;
    const cls = classifyMatchAny(b.sim, target.birth, entry.births);
    if (cls === 'gruen') {
      greenNotStored++;
      continue;
    }
    hits.push({
      target,
      entry,
      entryFp: entryFingerprint(entry),
      similarity: b.sim,
      matchedName: index.names[b.name] as string,
      via: entry.names[0] === index.names[b.name] ? 'name' : 'alias',
      cls,
      birth: birthRelation(target.birth, entry.births),
      kindMismatch: entry.kind !== 'unbekannt' && entry.kind !== target.kind,
      weak: b.weak,
    });
  }
  return { hits, scored, greenNotStored };
}

/**
 * The whole comparison, in slices, with progress and abort. A party whose name cannot be compared (NaN) is listed in `notComparable`, never as
 * "no hit". Hits are sorted red before yellow, then by similarity (descending), then by party and entry. `complete` only when every party was
 * handled and nothing was cut off.
 */
export async function screenTargets(
  targets: readonly SanctionTarget[],
  index: SanctionIndex,
  options: ScreenOptions = {},
): Promise<RunResult> {
  const sl = createSlicer(options);
  const t0 = Date.now();
  const hits: SanctionHit[] = [];
  const notComparable: SanctionTarget[] = [];
  const screened: string[] = [];
  const counts: RunCounts = {
    targets: targets.length,
    pairs: targets.length * index.names.length,
    scored: 0,
    red: 0,
    yellow: 0,
    greenNotStored: 0,
    notComparable: 0,
  };
  let aborted = false;
  let truncated = false;
  try {
    for (let i = 0; i < targets.length; i++) {
      const t = targets[i] as SanctionTarget;
      if (!targetComparable(t.name)) {
        notComparable.push(t);
        counts.notComparable++;
      } else {
        const r = await screenTarget(t, index, sl);
        counts.scored += r.scored;
        counts.greenNotStored += r.greenNotStored;
        for (const h of r.hits) {
          if (hits.length >= MAX_SANCTION_RUN_HITS) {
            truncated = true;
            break;
          }
          hits.push(h);
          if (h.cls === 'rot') counts.red++;
          else counts.yellow++;
        }
        if (truncated) break;
        screened.push(t.fp);
      }
      options.onProgress?.(i + 1, targets.length);
      await sl.tick();
    }
  } catch (e) {
    if (e instanceof Aborted) aborted = true;
    else throw e;
  }
  hits.sort(
    (a, b) =>
      (a.cls === b.cls ? 0 : a.cls === 'rot' ? -1 : 1) ||
      b.similarity - a.similarity ||
      (a.target.key < b.target.key ? -1 : a.target.key > b.target.key ? 1 : 0) ||
      (a.entry.id < b.entry.id ? -1 : a.entry.id > b.entry.id ? 1 : 0),
  );
  return {
    hits,
    counts,
    notComparable,
    screened,
    complete: !aborted && !truncated,
    aborted,
    truncated,
    durationMs: Date.now() - t0,
    listEntries: index.entries.length,
    listNames: index.names.length,
  };
}

/** The sample test of the "Probe": one made-up party against the list; hits only. */
export async function probeName(
  index: SanctionIndex,
  input: { name: string; kind: 'person' | 'gesellschaft'; birth: PartialDate },
  options: SliceOptions = {},
): Promise<{ comparable: boolean; hits: SanctionHit[] }> {
  if (!targetComparable(input.name)) return { comparable: false, hits: [] };
  const sl = createSlicer(options);
  const r = await screenTarget({ key: 'probe', fp: 'probe', ...input }, index, sl);
  r.hits.sort((a, b) => b.similarity - a.similarity);
  return { comparable: true, hits: r.hits };
}
