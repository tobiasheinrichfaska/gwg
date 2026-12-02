import type { SanctionEntry } from '../src/logic/index.ts';

/** Deterministic random numbers (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SYL = [
  'ka',
  'ri',
  'mo',
  'han',
  'ne',
  'su',
  'al',
  'ber',
  'ni',
  'to',
  'ma',
  'vel',
  'dra',
  'gor',
  'li',
  'sen',
  'ur',
  'ba',
  'ze',
  'ko',
  'mi',
  'ra',
  'sha',
  'dim',
  'fa',
  'lo',
  'pe',
  'ti',
  'wen',
  'yu',
  'chen',
  'ov',
  'sky',
  'ez',
  'ard',
  'ine',
  'ull',
  'ste',
  'ger',
  'mül',
];
const CYR = [
  'Иван',
  'Петров',
  'Сергей',
  'Ахмед',
  'Мария',
  'Козлов',
  'Новиков',
  'Алексей',
  'Белов',
  'Орлов',
  'Юрий',
  'Ёлкин',
];
const CJK = [
  '王小明',
  '李伟',
  '张三',
  '陈大文',
  '刘洋',
  '黄晓',
  '周杰伦',
  '吴京',
  '김민수',
  '박지성',
  '山田太郎',
  '田中',
];
const AR = ['محمد', 'أحمد', 'علي', 'حسن', 'خالد', 'عمر'];
const TITLE = ['Dr.', 'Prof.', 'Herr', 'Frau', 'Mr', 'Ing.'];
const FORMS = ['GmbH', 'AG', 'Ltd', 'LLC', 'Company', 'KG', 'S.A.', 'Holding', 'Trading'];

export function word(r: () => number): string {
  const n = 1 + Math.floor(r() * 3);
  let s = '';
  for (let i = 0; i < n; i++) s += SYL[Math.floor(r() * SYL.length)];
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function randomName(r: () => number): string {
  const x = r();
  if (x < 0.07) return `${CYR[Math.floor(r() * CYR.length)]} ${CYR[Math.floor(r() * CYR.length)]}`;
  if (x < 0.12) return CJK[Math.floor(r() * CJK.length)] as string;
  if (x < 0.15) return `${AR[Math.floor(r() * AR.length)]} ${AR[Math.floor(r() * AR.length)]}`;
  const n = 1 + Math.floor(r() * 4);
  const w: string[] = [];
  for (let i = 0; i < n; i++) w.push(word(r));
  if (r() < 0.2) w.push(FORMS[Math.floor(r() * FORMS.length)] as string);
  return w.join(' ');
}

/** A name disturbed the way real data differs: typo, umlaut, title, partial name, order, case, hyphen, extra word. */
export function disturb(name: string, r: () => number): string {
  const words = name.split(' ');
  const k = Math.floor(r() * 9);
  switch (k) {
    case 0: {
      const i = Math.floor(r() * name.length);
      return name.slice(0, i) + name.slice(i + 1); // deletion
    }
    case 1: {
      const i = Math.floor(r() * name.length);
      return name.slice(0, i) + 'x' + name.slice(i + 1); // substitution
    }
    case 2: {
      const i = Math.floor(r() * name.length);
      return name.slice(0, i) + 'e' + name.slice(i); // insertion
    }
    case 3:
      return `${TITLE[Math.floor(r() * TITLE.length)]} ${name}`;
    case 4:
      return words.length > 1
        ? words.slice(0, 1 + Math.floor(r() * (words.length - 1))).join(' ')
        : name; // partial
    case 5:
      return [...words].reverse().join(' ');
    case 6:
      return words.join('-').toUpperCase();
    case 7:
      return `${name} ${word(r)}`;
    default:
      return name.replace(/a/g, 'ä').replace(/ue/g, 'ü');
  }
}

export function makeEntries(n: number, seed: number): SanctionEntry[] {
  const r = rng(seed);
  const out: SanctionEntry[] = [];
  for (let i = 0; i < n; i++) {
    const main = randomName(r);
    const names = [main];
    if (r() < 0.3) names.push(disturb(main, r));
    if (r() < 0.1) names.push(randomName(r));
    const year = 1940 + Math.floor(r() * 60);
    const births =
      r() < 0.7
        ? [r() < 0.5 ? `${year}-0${1 + Math.floor(r() * 9)}-1${Math.floor(r() * 9)}` : String(year)]
        : [];
    out.push({
      id: `L${i}`,
      kind: r() < 0.5 ? 'person' : 'gesellschaft',
      names: [...new Set(names)],
      births,
      source: 'test',
      program: 'T',
    });
  }
  return out;
}

const CONS = 'bcdfghjklmnprstvwz';
const VOW = 'aeiou';
/** A pseudo word of 4 to 9 letters (a rich vocabulary, unlike `word`). */
export function bigWord(r: () => number): string {
  const n = 4 + Math.floor(r() * 6);
  let s = '';
  for (let i = 0; i < n; i++)
    s += i % 2 === 0 ? CONS[Math.floor(r() * CONS.length)] : VOW[Math.floor(r() * VOW.length)];
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function bigName(r: () => number): string {
  const n = 2 + Math.floor(r() * 2);
  return Array.from({ length: n }, () => bigWord(r)).join(' ');
}

/** A list with a rich vocabulary (like a real list), for the run time test. */
export function makeBigEntries(n: number, seed: number): SanctionEntry[] {
  const r = rng(seed);
  const out: SanctionEntry[] = [];
  for (let i = 0; i < n; i++) {
    const main = bigName(r);
    const names = [main];
    if (r() < 0.25) names.push(disturb(main, r));
    if (r() < 0.1) names.push(bigName(r));
    out.push({
      id: `B${i}`,
      kind: r() < 0.5 ? 'person' : 'gesellschaft',
      names: [...new Set(names)],
      births: r() < 0.6 ? [String(1940 + Math.floor(r() * 60))] : [],
      source: 'test',
      program: 'T',
    });
  }
  return out;
}
