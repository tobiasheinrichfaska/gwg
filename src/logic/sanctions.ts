import {
  CIRCA_TOLERANCE_YEARS,
  COMPANY_FORM_TOKENS,
  INITIALS_SURNAME_RATIO,
  MAX_NAME_LENGTH,
  MAX_NAME_TOKENS,
  SANCTION_THRESHOLDS,
} from './config.ts';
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
 * Lower-case, umlauts and ß expanded, Latin diacritics, Arabic harakat and Hebrew niqqud removed (voweled
 * and unvoweled spelling compare equal), apostrophes, Ayn/Hamza marks (ʿ ʾ ʼ), tatweel and invisible
 * format characters (ZWJ, ZWNJ, soft hyphen, …) removed without a gap (O'Brien = OBrien, ʿAli = Ali),
 * ZWSP and word joiner turned into a space, other punctuation (hyphen, Hebrew maqaf, comma, …) turned
 * into a space, Hiragana folded to Katakana, whitespace collapsed. Cyrillic й/ё keep their mark. Letters AND combining marks of other scripts (Cyrillic, Devanagari, Thai, kana, …)
 * are KEPT, never dropped or split: they compare as written.
 */
export function normalizeName(name: string): string {
  return (
    name
      .normalize('NFKC')
      .toLowerCase()
      .replace(/ä/g, 'ae')
      .replace(/ö/g, 'oe')
      .replace(/ü/g, 'ue')
      .replace(/ß/g, 'ss')
      .replace(/[øłđæœþıð]/g, (c) => FOLD[c] ?? c)
      // Hiragana → Katakana (same sound, same name in either kana): U+3041–3096 and the iteration marks.
      .replace(/[\u3041-\u3096\u309D\u309E]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60))
      .normalize('NFD')
      // Combining marks go, except behind Cyrillic: й/ё must not collapse into и/е. Arabic harakat and
      // Hebrew niqqud go; the Hebrew maqaf U+05BE is a hyphen and stays for the punctuation rule below.
      .replace(/(?<!\p{Script=Cyrillic}[\u0300-\u036F]*)[\u0300-\u036F]/gu, '')
      .replace(/[\u064B-\u065F\u0670\u05B0-\u05BD\u05BF-\u05C7]/g, '')
      .normalize('NFC')
      // Zero-width space and word joiner separate words; tatweel, soft hyphen and other format characters
      // are removed without a gap, like the apostrophes and the Ayn/Hamza marks (ʿAli = Ali).
      .replace(/[\u200B\u2060]/g, ' ')
      .replace(/[\p{Cf}\u0640'`´\u2018\u2019\u02BB-\u02BF]/gu, '')
      .replace(/[^\p{L}\p{N}\p{M}\s]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  );
}

/** The words of a name as `nameSimilarity` compares them (normalized, titles removed, spelling variants unified). Exported for the sanctions index (round 34). */
export function tokensOf(name: string): string[] {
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

/** 1 - edit distance / longer length (0 for two empty strings). Exported for the sanctions index (round 34). */
export const ratio = (x: string, y: string): number => {
  const longest = Math.max(x.length, y.length);
  return longest === 0 ? 0 : 1 - levenshtein(x, y) / longest;
};

/** An initial: ONE letter ('J.' → 'j'), or the digraph of an umlaut initial ('Ä.' → 'ae', 'Ö.' → 'oe', 'Ü.' → 'ue': `normalizeName` expands umlauts). Not for CJK. */
export const isInitialToken = (t: string): boolean =>
  (t.length === 1 &&
    /^\p{L}$/u.test(t) &&
    !/\p{Script=Han}|\p{Script=Hiragana}|\p{Script=Katakana}|\p{Script=Hangul}/u.test(t)) ||
  t === 'ae' ||
  t === 'oe' ||
  t === 'ue';

/** One direction of the initials rule: `x` has initials and at least one other word, each initial starts a word of `y`, each other word of `x` has a partner in `y` with ratio >= `INITIALS_SURNAME_RATIO`. */
function initialsOneWay(x: string[], y: string[]): boolean {
  const initials = x.filter(isInitialToken);
  const rest = x.filter((t) => !isInitialToken(t));
  if (initials.length === 0 || rest.length === 0) return false;
  return (
    initials.every((i) => y.some((u) => u.startsWith(i))) &&
    rest.every((r) => y.some((u) => ratio(r, u) >= INITIALS_SURNAME_RATIO - 1e-9))
  );
}

/**
 * INITIALS RULE (round 34 audit): 'J. Dupont' against 'Jean Dupont' (or 'A. Hammadou' against 'Ahmed Hammadou'), in either direction. When the words of
 * one name include initials, each initial is the first letter of some word of the other name and every remaining word (the surname) has a partner of
 * similarity >= `INITIALS_SURNAME_RATIO`, the pair counts as at least `SANCTION_THRESHOLDS.possible` (yellow; never red by the name alone, the red rule
 * needs similarity >= 0.9 from the name itself). Words of the other name that no initial and no surname word covers (middle names) do not matter: more hits,
 * never fewer. Exported for the sanctions index, which has a candidate generator with the same predicate.
 */
export function initialsMatch(ta: string[], tb: string[]): boolean {
  return initialsOneWay(ta, tb) || initialsOneWay(tb, ta);
}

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

/** True when more than half of the letters are Han, Hiragana, Katakana or Hangul. */
export function isCjk(tokens: string[]): boolean {
  const letters = [...tokens.join('')];
  const cjk = letters.filter((c) =>
    /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(c),
  );
  return letters.length > 0 && cjk.length * 2 > letters.length;
}

/**
 * 1 = identical after normalization, 0 = nothing in common, NaN = not comparable (a name is empty after
 * normalization: never treat that as "no match"). Word order is ignored; titles are ignored; when every
 * word of the shorter name (2+ letters in total) is contained in the longer one, or has a partner of 66 %
 * similarity (word of 3+ letters), the result is at least the "possible" threshold, so a partial name
 * always gets a human look. Mostly-CJK names: 60 % similarity is enough for that.
 * Also NaN (fail-closed: yellow, never green): a raw name longer than MAX_NAME_LENGTH characters (checked
 * BEFORE normalization, on the raw string) or with more than MAX_NAME_TOKENS words (checked AFTER
 * normalization, on the tokens). Callers must never compare the result directly with >= or <; only
 * classifyMatch/classifyMatchAny, which rate NaN as yellow. normalizeName itself does not truncate.
 */
export function nameSimilarity(a: string, b: string): number {
  if (a.length > MAX_NAME_LENGTH || b.length > MAX_NAME_LENGTH) return Number.NaN;
  const [ta, tb] = [tokensOf(a), tokensOf(b)];
  if (ta.length === 0 || tb.length === 0) return Number.NaN;
  if (ta.length > MAX_NAME_TOKENS || tb.length > MAX_NAME_TOKENS) return Number.NaN;
  const whole = ratio([...ta].sort().join(' '), [...tb].sort().join(' '));
  let best = Math.max(whole, tokenwise(ta, tb));
  const [short, long] = ta.length <= tb.length ? [ta, tb] : [tb, ta];
  const contained = (t: string) => long.includes(t);
  const fuzzyContained = (t: string) => t.length >= 3 && long.some((u) => ratio(t, u) >= 0.66);
  if (
    short.length < long.length &&
    short.join('').length >= 2 &&
    (short.every(contained) || short.every((t) => contained(t) || fuzzyContained(t)))
  ) {
    best = Math.max(best, SANCTION_THRESHOLDS.possible);
  }
  if (best < SANCTION_THRESHOLDS.possible && initialsMatch(ta, tb))
    best = SANCTION_THRESHOLDS.possible;
  // Names without spaces (Han, kana, Hangul) have one token: the threshold does not fit, so a clearly
  // similar spelling already gets a human look.
  if (isCjk(ta) && isCjk(tb) && ratio(ta.join(''), tb.join('')) >= 0.6) {
    best = Math.max(best, SANCTION_THRESHOLDS.possible);
  }
  return best;
}

const COMPANY_FORMS = new Set(COMPANY_FORM_TOKENS.map(normalizeName));

/**
 * Name similarity for COMPANIES: the legal-form words (`COMPANY_FORM_TOKENS`: GmbH, LLC, Ltd, Company, ...) are
 * removed and the core names are compared with the logic of `nameSimilarity` (word order, partial names); the result
 * is max(raw names, core names), so it is never lower than `nameSimilarity`. A name that consists only of such
 * words keeps its raw form. NaN contract as in `nameSimilarity` (too long / too many words / empty = NaN, yellow via
 * `classifyMatch`). Starting heuristic: dotted forms ('G.m.b.H.'), transliteration and translated names are not solved.
 */
export function companyNameSimilarity(a: string, b: string): number {
  const raw = nameSimilarity(a, b);
  if (Number.isNaN(raw)) return raw;
  const core = (n: string) =>
    normalizeName(n)
      .split(' ')
      .filter((t) => t !== '' && !COMPANY_FORMS.has(t))
      .join(' ');
  const [ca, cb] = [core(a), core(b)];
  if (ca === '' || cb === '') return raw;
  const c = nameSimilarity(ca, cb);
  return Number.isNaN(c) ? raw : Math.max(raw, c);
}

const isFull = (d: PartialDate): d is string => d !== null && isDateKey(d);

/** A list birth date can carry a leading `~` = "circa" (approximate). */
export const isCircaBirth = (d: PartialDate): boolean => d !== null && d.startsWith('~');
/** The date without the circa mark. */
export const stripCirca = (d: PartialDate): PartialDate =>
  d !== null && d.startsWith('~') ? d.slice(1) : d;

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
 * A list birth date marked circa (leading `~`) is approximate: a year difference of up to `CIRCA_TOLERANCE_YEARS` does NOT clear the match (yellow).
 * Conservative on purpose: only a clearly different birth YEAR clears a name match automatically.
 */
export function classifyMatch(
  similarity: number,
  clientBirth: PartialDate,
  listBirth: PartialDate,
): SanctionClass {
  if (!Number.isFinite(similarity)) return 'gelb'; // not comparable: a human decides
  if (similarity < SANCTION_THRESHOLDS.possible) return 'gruen';
  const circa = isCircaBirth(listBirth);
  const lb = stripCirca(listBirth);
  if (isFull(clientBirth) && isFull(lb) && clientBirth === lb) {
    return similarity >= SANCTION_THRESHOLDS.strong ? 'rot' : 'gelb';
  }
  const [cy, ly] = [yearOf(clientBirth), yearOf(lb)];
  if (cy !== null && ly !== null && cy !== ly) {
    if (circa && Math.abs(Number(cy) - Number(ly)) <= CIRCA_TOLERANCE_YEARS) return 'gelb';
    return 'gruen';
  }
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
