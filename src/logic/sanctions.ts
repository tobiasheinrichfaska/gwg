import { SANCTION_THRESHOLDS } from './config.ts';
import type { SanctionClass } from './model.ts';
import { isDateKey } from './time.ts';

/** A birth date as far as known: a list entry often has only the year. Strings 'YYYY', 'YYYY-MM' or 'YYYY-MM-DD'. */
export type PartialDate = string | null;

/** Letters that do not decompose under NFD: folded by hand (list is not complete, see Known Limitations). */
const FOLD: Record<string, string> = {
  ø: 'o',
  ł: 'l',
  đ: 'd',
  æ: 'ae',
  œ: 'oe',
  þ: 'th',
  ı: 'i',
  ð: 'd',
};

/** Spellings of the same first name that edit distance alone does not catch. Starting list, not complete. */
const VARIANTS: Record<string, string> = {
  muhammad: 'mohamed',
  mohammed: 'mohamed',
  mohammad: 'mohamed',
  muhammed: 'mohamed',
  mohamad: 'mohamed',
  aleksandr: 'alexander',
  aleksander: 'alexander',
  alexandr: 'alexander',
  qadhafi: 'gaddafi',
  kadhafi: 'gaddafi',
  khadafi: 'gaddafi',
};

/** Titles and forms of address that are no part of the name. */
const TITLES = new Set([
  'dr',
  'prof',
  'herr',
  'frau',
  'mr',
  'mrs',
  'ms',
  'mag',
  'dipl',
  'ing',
  'sr',
  'jr',
]);

/**
 * Lower-case, umlauts and ß expanded, diacritics removed, punctuation removed, whitespace collapsed.
 * Letters of other scripts (Cyrillic, Arabic, …) are KEPT, never dropped: they compare as written.
 */
export function normalizeName(name: string): string {
  return name
    .normalize('NFKC')
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/[øłđæœþıð]/g, (c) => FOLD[c] ?? c)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokensOf(name: string): string[] {
  return normalizeName(name)
    .split(' ')
    .filter((t) => t !== '' && !TITLES.has(t))
    .map((t) => VARIANTS[t] ?? t);
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min((prev[j] ?? 0) + 1, (cur[j - 1] ?? 0) + 1, (prev[j - 1] ?? 0) + cost);
    }
    prev = cur;
  }
  return prev[b.length] ?? 0;
}

const ratio = (x: string, y: string): number => {
  const longest = Math.max(x.length, y.length);
  return longest === 0 ? 0 : 1 - levenshtein(x, y) / longest;
};

/** Longest-token weighted average of each token's best partner on the other side. */
function tokenwise(a: string[], b: string[]): number {
  const side = (from: string[], to: string[]) => {
    let sum = 0;
    let weight = 0;
    for (const t of from) {
      sum += t.length * Math.max(...to.map((u) => ratio(t, u)));
      weight += t.length;
    }
    return weight === 0 ? 0 : sum / weight;
  };
  return Math.min(side(a, b), side(b, a));
}

/**
 * 1 = identical after normalization, 0 = nothing in common, NaN = not comparable (a name is empty after
 * normalization: never treat that as "no match"). Word order is ignored; titles are ignored; when every
 * word of the shorter name (at least one of 5+ letters) is contained in the longer one, the result is at
 * least the "possible" threshold, so a partial name always gets a human look.
 */
export function nameSimilarity(a: string, b: string): number {
  const [ta, tb] = [tokensOf(a), tokensOf(b)];
  if (ta.length === 0 || tb.length === 0) return Number.NaN;
  const whole = ratio([...ta].sort().join(' '), [...tb].sort().join(' '));
  let best = Math.max(whole, tokenwise(ta, tb));
  const [short, long] = ta.length <= tb.length ? [ta, tb] : [tb, ta];
  if (
    short.length < long.length &&
    short.some((t) => t.length >= 5) &&
    short.every((t) => long.includes(t))
  ) {
    best = Math.max(best, SANCTION_THRESHOLDS.possible);
  }
  return best;
}

const isFull = (d: PartialDate): d is string => d !== null && isDateKey(d);

/** Year of a plausible partial date ('YYYY', 'YYYY-MM', 'YYYY-MM-DD', real calendar values), else null = unknown. */
function yearOf(d: PartialDate): string | null {
  if (d === null) return null;
  const m = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/.exec(d);
  if (!m) return null;
  const [year, month] = [Number(m[1]), m[2] === undefined ? 1 : Number(m[2])];
  if (year < 1900 || year > 2200 || month < 1 || month > 12) return null;
  if (m[3] !== undefined && !isDateKey(d)) return null;
  return m[1] ?? null;
}

/**
 * Traffic light of one client person against one list entry.
 * - rot: name ≥ strong threshold and the exact birth date matches (block + alert the officer);
 * - gruen: name below the possible threshold, or both birth YEARS are known and differ;
 * - gelb: everything else — a human decides (birth date missing, same year, only month/day differs).
 * Conservative on purpose: only a clearly different birth YEAR clears a name match automatically.
 */
export function classifyMatch(
  similarity: number,
  clientBirth: PartialDate,
  listBirth: PartialDate,
): SanctionClass {
  if (!Number.isFinite(similarity)) return 'gelb'; // not comparable: a human decides
  if (similarity < SANCTION_THRESHOLDS.possible) return 'gruen';
  if (isFull(clientBirth) && isFull(listBirth) && clientBirth === listBirth) {
    return similarity >= SANCTION_THRESHOLDS.strong ? 'rot' : 'gelb';
  }
  const [cy, ly] = [yearOf(clientBirth), yearOf(listBirth)];
  if (cy !== null && ly !== null && cy !== ly) return 'gruen';
  return 'gelb';
}

const SEVERITY: Record<SanctionClass, number> = { gruen: 0, gelb: 1, rot: 2 };

/** A list entry can carry several birth dates: the worst light over all of them counts (none = unknown). */
export function classifyMatchAny(
  similarity: number,
  clientBirth: PartialDate,
  listBirths: readonly PartialDate[],
): SanctionClass {
  const dates = listBirths.length === 0 ? [null] : listBirths;
  return dates
    .map((d) => classifyMatch(similarity, clientBirth, d))
    .reduce((worst, c) => (SEVERITY[c] > SEVERITY[worst] ? c : worst), 'gruen' as SanctionClass);
}
