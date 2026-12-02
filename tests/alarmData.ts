import type { SanctionEntry } from '../src/logic/index.ts';
import { rng } from './sanctionHelpers.ts';

/*
 * Invented data for the alarm-flood measurement (round 35). NO real people, NO real clients: the names are made up from tables of common
 * German / European given names and surnames. Used by `tests/sanctionAlarm.test.ts` (invented list, upper limits as regression protection)
 * and `tests/measureAlarm.mts` (manual script against a real list file that is never in the repository).
 */

export const GIVEN = [
  'Anna',
  'Maria',
  'Sandra',
  'Fatima',
  'Julia',
  'Laura',
  'Lena',
  'Sophie',
  'Hannah',
  'Emma',
  'Lea',
  'Mia',
  'Nina',
  'Petra',
  'Sabine',
  'Claudia',
  'Monika',
  'Ursula',
  'Karin',
  'Birgit',
  'Susanne',
  'Andrea',
  'Nicole',
  'Katrin',
  'Heike',
  'Brigitte',
  'Ingrid',
  'Renate',
  'Gisela',
  'Christa',
  'Elke',
  'Silke',
  'Martina',
  'Tanja',
  'Simone',
  'Stefanie',
  'Melanie',
  'Jessica',
  'Vanessa',
  'Carina',
  'Ayşe',
  'Elif',
  'Zeynep',
  'Aleksandra',
  'Katarzyna',
  'Agnieszka',
  'Magdalena',
  'Ioana',
  'Elena',
  'Olga',
  'Natalia',
  'Svetlana',
  'Giulia',
  'Chiara',
  'Francesca',
  'Carmen',
  'Lucia',
  'Sofia',
  'Isabel',
  'Amélie',
  'Chloé',
  'Léa',
  'Marie-Luise',
  'Anne-Kathrin',
  'Hans-Jürgen',
  'Karl-Heinz',
  'Jan',
  'Hans',
  'Peter',
  'Klaus',
  'Jürgen',
  'Thomas',
  'Michael',
  'Andreas',
  'Stefan',
  'Wolfgang',
  'Markus',
  'Martin',
  'Frank',
  'Uwe',
  'Bernd',
  'Dieter',
  'Jens',
  'Sven',
  'Lars',
  'Tobias',
  'Florian',
  'Matthias',
  'Christian',
  'Daniel',
  'Alexander',
  'Sebastian',
  'Dirk',
  'Ralf',
  'Rainer',
  'Horst',
  'Manfred',
  'Helmut',
  'Gerhard',
  'Walter',
  'Werner',
  'Günter',
  'Rolf',
  'Heinz',
  'Jörg',
  'Torsten',
  'Holger',
  'Oliver',
  'Patrick',
  'Kevin',
  'Maximilian',
  'Felix',
  'Lukas',
  'Jonas',
  'Leon',
  'Paul',
  'Niklas',
  'Tim',
  'Moritz',
  'Fabian',
  'Philipp',
  'Benjamin',
  'Johannes',
  'Marco',
  'Giuseppe',
  'Luca',
  'Antonio',
  'Francisco',
  'José',
  'Pierre',
  'Jean-Luc',
  'Mehmet',
  'Mustafa',
  'Ahmet',
  'Murat',
  'Emre',
  'Tomasz',
  'Piotr',
  'Łukasz',
  'Krzysztof',
  'Dmitri',
  'Sergej',
  'Igor',
  'Viktor',
  'Nikolai',
  'Ali',
  'Omar',
  'Yusuf',
  'Dragan',
  'Zoran',
  'Mihai',
  'Gheorghe',
  'Lars-Erik',
  'Björn',
  'Sören',
  'Jörn',
  'Gunnar',
  'Ole',
];

export const SURNAMES = [
  'Müller',
  'Schmidt',
  'Schneider',
  'Fischer',
  'Weber',
  'Meyer',
  'Wagner',
  'Becker',
  'Schulz',
  'Hoffmann',
  'Schäfer',
  'Koch',
  'Bauer',
  'Richter',
  'Klein',
  'Wolf',
  'Schröder',
  'Neumann',
  'Schwarz',
  'Zimmermann',
  'Braun',
  'Krüger',
  'Hofmann',
  'Hartmann',
  'Lange',
  'Schmitt',
  'Werner',
  'Krause',
  'Meier',
  'Lehmann',
  'Schmid',
  'Schulze',
  'Maier',
  'Köhler',
  'Herrmann',
  'König',
  'Walter',
  'Mayer',
  'Huber',
  'Kaiser',
  'Fuchs',
  'Peters',
  'Lang',
  'Scholz',
  'Möller',
  'Weiß',
  'Jung',
  'Hahn',
  'Schubert',
  'Vogel',
  'Groß',
  'Sauer',
  'Friedrich',
  'Keller',
  'Günther',
  'Frank',
  'Berger',
  'Winkler',
  'Roth',
  'Beck',
  'Lorenz',
  'Baumann',
  'Franke',
  'Albrecht',
  'Schuster',
  'Simon',
  'Ludwig',
  'Böhm',
  'Winter',
  'Kraus',
  'Martin',
  'Schumacher',
  'Krämer',
  'Vogt',
  'Stein',
  'Jäger',
  'Otto',
  'Sommer',
  'Groß',
  'Seidel',
  'Heinrich',
  'Brandt',
  'Haas',
  'Schreiber',
  'Graf',
  'Schulte',
  'Dietrich',
  'Ziegler',
  'Kuhn',
  'Kühn',
  'Pohl',
  'Engel',
  'Horn',
  'Busch',
  'Bergmann',
  'Thomas',
  'Voigt',
  'Sauer',
  'Arnold',
  'Wolff',
  'Pfeiffer',
  'Rieger',
  'Nowak',
  'Kowalski',
  'Wójcik',
  'Kaczmarek',
  'Petrov',
  'Ivanov',
  'Popescu',
  'Yilmaz',
  'Kaya',
  'Demir',
  'Çelik',
  'Öztürk',
  'Rossi',
  'Russo',
  'Ferrari',
  'Esposito',
  'Bianchi',
  'Romano',
  'Garcia',
  'Martínez',
  'López',
  'Fernández',
  'Dubois',
  'Moreau',
  'Lefèvre',
  'Laurent',
  'Hansen',
  'Andersen',
  'Johansson',
  'Nielsen',
  'Jansen',
  'de Vries',
  'van den Berg',
  'Bakker',
  'Meijer',
  'Novák',
  'Horváth',
  'Kovács',
  'Weiss',
  'Schäffer',
  'Hübner',
  'Böttcher',
  'Köster',
  'Lüdke',
  'Gärtner',
  'Fröhlich',
  'Zöllner',
  'Mühlbauer',
  'Reuß',
  'Strauß',
  'Voß',
  'Krüger-Schmidt',
  'Meier-Lüdenscheidt',
  'Müller-Thurgau',
  'Schulz-Brandt',
  'Hoffmann-Weiß',
  'Becker-Groß',
  'Schmidt-Sauer',
  'Köhler-Bergmann',
  'Fischer-Vogel',
  'Wagner-Stein',
];

/** Industry words: the second word of a made-up company name ('Dietrich Immobilienverwaltung UG'). */
export const INDUSTRY = [
  'Immobilienverwaltung',
  'Immobilien',
  'Projekt',
  'Energie',
  'Beteiligungs',
  'Verwaltungs',
  'Consulting',
  'Holding',
  'Bau',
  'Handels',
  'Transport',
  'Logistik',
  'Maschinenbau',
  'Metallbau',
  'Elektro',
  'Sanitär',
  'Heizung',
  'Gebäudereinigung',
  'Steuerberatung',
  'Ingenieurbüro',
  'Architekten',
  'Software',
  'Systems',
  'Medien',
  'Werbung',
  'Gastronomie',
  'Catering',
  'Hotel',
  'Autohaus',
  'Fahrzeugbau',
  'Lebensmittel',
  'Bäckerei',
  'Getränke',
  'Textil',
  'Mode',
  'Pharma',
  'Medizintechnik',
  'Solar',
  'Windkraft',
  'Umwelttechnik',
  'Recycling',
  'Landwirtschaft',
  'Gartenbau',
  'Vermögensverwaltung',
  'Finanz',
  'Versicherungsmakler',
  'Personal',
  'Service',
  'Trading',
  'International',
  'Technik',
  'Anlagenbau',
  'Dienstleistungen',
  'Entwicklung',
  'Grundbesitz',
];

export const FORMS = [
  'GmbH',
  'AG',
  'UG (haftungsbeschränkt)',
  'UG',
  'KG',
  'e.K.',
  'GmbH & Co. KG',
  'OHG',
  'eG',
  'mbH',
];

export interface Party {
  kind: 'person' | 'gesellschaft';
  name: string;
}

/** 2 000-style set of persons: 'Vorname Nachname', some with a second given name or an initial-free double name. */
export function makePersons(n: number, seed: number): Party[] {
  const r = rng(seed);
  const out: Party[] = [];
  for (let i = 0; i < n; i++) {
    const g = GIVEN[Math.floor(r() * GIVEN.length)] as string;
    const s = SURNAMES[Math.floor(r() * SURNAMES.length)] as string;
    const mid = r() < 0.12 ? ` ${GIVEN[Math.floor(r() * GIVEN.length)] as string}` : '';
    out.push({ kind: 'person', name: `${g}${mid} ${s}` });
  }
  return out;
}

/** Made-up companies: '<Nachname> <Branche> [<Branche>] <Rechtsform>'. */
export function makeCompanies(n: number, seed: number): Party[] {
  const r = rng(seed);
  const out: Party[] = [];
  for (let i = 0; i < n; i++) {
    const s = SURNAMES[Math.floor(r() * SURNAMES.length)] as string;
    const a = INDUSTRY[Math.floor(r() * INDUSTRY.length)] as string;
    const b = r() < 0.3 ? ` ${INDUSTRY[Math.floor(r() * INDUSTRY.length)] as string}` : '';
    const f = FORMS[Math.floor(r() * FORMS.length)] as string;
    out.push({ kind: 'gesellschaft', name: `${s} ${a}${b} ${f}` });
  }
  return out;
}

/** Companies named only with generic branch words ('Immobilien Holding GmbH', 'Trading Group AG'): the flood case of the weak company words. */
export function makeGenericCompanies(n: number, seed: number): Party[] {
  const r = rng(seed);
  const generic = [
    'Immobilien',
    'Holding',
    'Trading',
    'Group',
    'International',
    'Energie',
    'Beteiligungs',
    'Verwaltungs',
    'Consulting',
    'Projekt',
    'Invest',
    'Management',
    'Handels',
    'Bau',
    'Service',
    'Technik',
    'Finanz',
    'Global',
    'Medien',
    'Systems',
  ];
  const out: Party[] = [];
  for (let i = 0; i < n; i++) {
    const a = generic[Math.floor(r() * generic.length)] as string;
    const b = generic[Math.floor(r() * generic.length)] as string;
    const f = FORMS[Math.floor(r() * FORMS.length)] as string;
    out.push({ kind: 'gesellschaft', name: a === b ? `${a} ${f}` : `${a} ${b} ${f}` });
  }
  return out;
}

/* ---------------------------------------------------------------- an invented list in the shape of a real one */

const CONS = 'bcdfghjklmnprstvwz';
const VOWELS = 'aeiou';
const LATIN_SYL = [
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
  'ov',
  'sky',
  'ez',
  'ard',
  'ine',
  'ull',
  'ste',
  'ger',
  'sa',
  'an',
  'dar',
  'in',
  'ha',
  'med',
  'ib',
  'rah',
  'im',
  'kha',
  'lid',
  'ul',
  'ay',
  'ish',
  'nor',
  'ak',
  'tov',
  'ian',
  'bek',
  'zul',
  'kar',
  'esh',
];
const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const pickFrom = <T>(a: readonly T[], r: () => number): T => a[Math.floor(r() * a.length)] as T;
function syllables(r: () => number, min: number, max: number): string {
  const n = min + Math.floor(r() * (max - min + 1));
  let s = '';
  for (let i = 0; i < n; i++) s += LATIN_SYL[Math.floor(r() * LATIN_SYL.length)];
  return cap(s);
}
function acronym(r: () => number, len: number): string {
  let s = '';
  for (let i = 0; i < len; i++)
    s += (i % 2 === 0 ? CONS : VOWELS + CONS)
      .charAt(Math.floor(r() * (i % 2 === 0 ? CONS.length : VOWELS.length + CONS.length)))
      .toUpperCase();
  return s;
}
const CYR_NAMES = [
  'Иван Петров',
  'Сергей Козлов',
  'Ахмед Белов',
  'Мария Новикова',
  'Юрий Орлов',
  'Алексей Смирнов',
  'Ольга Волкова',
  'Виктор Морозов',
];
const AR_NAMES = ['محمد علي', 'أحمد حسن', 'خالد عمر', 'علي حسين', 'عمر خالد'];
const CJK_NAMES = [
  '王小明',
  '李伟',
  '张三',
  '陈大文',
  '刘洋',
  '金正日',
  '김민수',
  '박지성',
  '山田太郎',
  '周杰伦',
];
/** Fixed entries engineered to match what the audit measured (acronyms and short single words that the real list holds). */
const FIXED_SHORT = [
  'SATRA',
  'FATSA',
  'UGC',
  'Energiya',
  'Rostek',
  'Sovcom',
  'Tekhnika',
  'MIRA',
  'Alfa',
  'Vostok',
  'ZAO Zarya',
  'OJSC Neftegaz',
  'Marine',
  'Saber',
  'Sadra',
  'Omari',
  'Chrisla',
  'Solange',
  'Yusuf',
  'Mustafa',
  'Ahmed',
];

/**
 * An invented list that mimics the SHAPE of the real EU list: many short single-word company names and acronyms, transliterated persons with
 * several aliases (also initial forms and Cyrillic / Arabic / CJK spellings), companies with legal-form words. About `n` entries.
 */
export function makeRealisticList(n: number, seed: number): SanctionEntry[] {
  const r = rng(seed);
  const out: SanctionEntry[] = [];
  const push = (kind: SanctionEntry['kind'], names: string[]): void =>
    void out.push({
      id: `R${out.length}`,
      kind,
      names: [...new Set(names)],
      births: kind === 'person' && r() < 0.7 ? [String(1940 + Math.floor(r() * 60))] : [],
      source: 'test',
      program: 'T',
    });
  for (const s of FIXED_SHORT) push('gesellschaft', [s]);
  // The real list holds many short single words that LOOK like common given names and surnames (mononyms, acronyms, short company names). Invented here:
  // a given name or surname with one to three edits, 3 % of the list. This is what made the old partial-name rule flood.
  const nearCount = Math.floor(n * 0.03);
  for (let i = 0; i < nearCount; i++) {
    const src = r() < 0.5 ? pickFrom(GIVEN, r) : pickFrom(SURNAMES, r);
    const w = [...(src.split(/[ -]/)[0] as string)];
    for (let k = r() < 0.2 ? 1 : 2 + Math.floor(r() * 2); k > 0 && w.length > 3; k--) {
      const at = Math.floor(r() * w.length);
      const t = r();
      if (t < 0.4) w.splice(at, 1);
      else if (t < 0.8) w[at] = 'abcdefghijklmnoprstuvz'.charAt(Math.floor(r() * 22));
      else w.splice(at, 0, 'aeiou'.charAt(Math.floor(r() * 5)));
    }
    const word = w.join('');
    const shout = r() < 0.4;
    push(r() < 0.5 ? 'gesellschaft' : 'person', [shout ? word.toUpperCase() : cap(word)]);
  }
  while (out.length < n) {
    const x = r();
    if (x < 0.4) {
      const g = syllables(r, 1, 2);
      const s = syllables(r, 2, 3);
      const names = [`${g} ${s}`];
      if (r() < 0.5) names.push(`${s} ${g}`);
      if (r() < 0.4) names.push(`${g.charAt(0)}. ${s}`);
      if (r() < 0.3) names.push(`${g} ${syllables(r, 1, 2)} ${s}`);
      if (r() < 0.2) names.push(pickFrom(CYR_NAMES, r));
      if (r() < 0.08) names.push(pickFrom(AR_NAMES, r));
      if (r() < 0.05) names.push(pickFrom(CJK_NAMES, r));
      push('person', names);
    } else if (x < 0.5)
      push('person', [pickFrom(CYR_NAMES, r) + (r() < 0.5 ? '' : ` ${syllables(r, 1, 2)}`)]);
    else if (x < 0.55)
      push('person', [pickFrom(AR_NAMES, r), `${syllables(r, 1, 2)} ${syllables(r, 2, 3)}`]);
    else if (x < 0.58) push('person', [pickFrom(CJK_NAMES, r)]);
    else if (x < 0.75)
      push('gesellschaft', [acronym(r, 3 + Math.floor(r() * 4))]); // acronyms of 3 to 6 letters
    else if (x < 0.85)
      push('gesellschaft', [syllables(r, 2, 4)]); // single-word company names
    else {
      const core = `${syllables(r, 1, 3)}${r() < 0.5 ? ` ${syllables(r, 1, 3)}` : ''}`;
      const form = pickFrom(
        ['LLC', 'Ltd', 'JSC', 'OOO', 'Company', 'Trading Company', 'Holding', 'GmbH'],
        r,
      );
      push('gesellschaft', [`${core} ${form}`, core]);
    }
  }
  return out;
}

/* ---------------------------------------------------------------- disturbances of real list names */

export type Disturbance =
  | 'tippfehler'
  | 'buchstabendreher'
  | 'umlaut'
  | 'wort-weg'
  | 'woerter-vertauscht'
  | 'initiale'
  | 'titel'
  | 'rechtsform'
  | 'gross-klein'
  | 'teilname-tippfehler'
  | 'zusatzwort-tippfehler';

export const DISTURBANCES: readonly Disturbance[] = [
  'tippfehler',
  'buchstabendreher',
  'umlaut',
  'wort-weg',
  'woerter-vertauscht',
  'initiale',
  'titel',
  'rechtsform',
  'gross-klein',
  'teilname-tippfehler',
  'zusatzwort-tippfehler',
];

export interface Disturbed {
  kind: 'person' | 'gesellschaft';
  how: Disturbance;
  /** The entry the human must find. */
  entryIndex: number;
  base: string;
  name: string;
}

const LEGAL = ['GmbH', 'AG', 'LLC', 'Ltd', 'JSC', 'OOO', 'Company', 'S.A.', 'Inc.'];
const TITLES_USED = ['Dr.', 'Prof.', 'Herr', 'Frau', 'Mr', 'Ing.'];

/** One disturbance of `name`, or null when it does not apply to this name (too short, no second word, ...). */
export function disturbOne(
  name: string,
  how: Disturbance,
  kind: 'person' | 'gesellschaft',
  r: () => number,
): string | null {
  const words = name.split(/\s+/).filter((w) => w !== '');
  const letterIdx = (w: string): number[] =>
    [...w].map((c, i) => (/\p{L}/u.test(c) ? i : -1)).filter((i) => i >= 0);
  switch (how) {
    case 'tippfehler': {
      const w = Math.floor(r() * words.length);
      const word = words[w] as string;
      const idx = letterIdx(word);
      if (idx.length < 3) return null;
      const i = idx[Math.floor(r() * idx.length)] as number;
      const t = Math.floor(r() * 3);
      const repl = t === 0 ? '' : t === 1 ? 'x' : `${word.charAt(i)}${word.charAt(i)}`;
      const nw = word.slice(0, i) + repl + word.slice(i + 1);
      return words.map((x, k) => (k === w ? nw : x)).join(' ');
    }
    case 'buchstabendreher': {
      const w = Math.floor(r() * words.length);
      const word = [...(words[w] as string)];
      if (word.length < 4) return null;
      const i = Math.floor(r() * (word.length - 1));
      [word[i], word[i + 1]] = [word[i + 1] as string, word[i] as string];
      return words.map((x, k) => (k === w ? word.join('') : x)).join(' ');
    }
    case 'umlaut': {
      const out = name
        .replace(/ä/g, 'ae')
        .replace(/ö/g, 'oe')
        .replace(/ü/g, 'ue')
        .replace(/ß/g, 'ss')
        .replace(/ae/g, 'ä')
        .replace(/oe/g, 'ö')
        .replace(/ue/g, 'ü');
      if (out !== name) return out;
      // transcription variants of common letters: the same sound spelled another way
      const alt = name
        .replace(/kh/g, 'h')
        .replace(/sh/g, 's')
        .replace(/ov\b/g, 'off')
        .replace(/y/g, 'i')
        .replace(/ya/g, 'ja');
      return alt !== name ? alt : null;
    }
    case 'wort-weg':
      if (words.length < 3) return null;
      return words.filter((_, k) => k !== Math.floor(r() * words.length)).join(' ');
    case 'woerter-vertauscht':
      return words.length >= 2 ? [...words].reverse().join(' ') : null;
    case 'initiale': {
      if (kind !== 'person' || words.length < 2) return null;
      const first = words[0] as string;
      if (!/^\p{L}/u.test(first) || first.length < 3) return null;
      return `${first.charAt(0)}. ${words.slice(1).join(' ')}`;
    }
    case 'titel':
      return `${TITLES_USED[Math.floor(r() * TITLES_USED.length)] as string} ${name}`;
    case 'rechtsform': {
      if (kind !== 'gesellschaft') return null;
      const formRe = /\b(LLC|Ltd|JSC|OOO|Company|GmbH|AG|S\.A\.|Inc\.?|PJSC|OJSC|ZAO|OAO)\b/i;
      const f = LEGAL[Math.floor(r() * LEGAL.length)] as string;
      return formRe.test(name) ? name.replace(formRe, f) : `${name} ${f}`;
    }
    case 'gross-klein':
      return name === name.toUpperCase() ? name.toLowerCase() : name.toUpperCase();
    case 'teilname-tippfehler': {
      // a partial name (one word fewer) in which one remaining word of 5+ letters has a typo: the typical "name half remembered"
      if (words.length < 3) return null;
      const drop = Math.floor(r() * words.length);
      const rest = words.filter((_, k) => k !== drop);
      const cand = rest.map((w, k) => (letterIdx(w).length >= 5 ? k : -1)).filter((k) => k >= 0);
      if (cand.length === 0) return null;
      const k = cand[Math.floor(r() * cand.length)] as number;
      const w = rest[k] as string;
      const idx = letterIdx(w);
      const i = idx[Math.floor(r() * idx.length)] as number;
      rest[k] = w.slice(0, i) + (r() < 0.5 ? '' : 'x') + w.slice(i + 1);
      return rest.join(' ');
    }
    case 'zusatzwort-tippfehler': {
      // a single-word list name with a typo, written in a party name with an extra word (a given name, or a branch word and a legal form)
      if (words.length !== 1) return null;
      const w = words[0] as string;
      const idx = letterIdx(w);
      if (idx.length < 4) return null;
      const i = idx[Math.floor(r() * idx.length)] as number;
      const typo = w.slice(0, i) + (r() < 0.5 ? '' : 'x') + w.slice(i + 1);
      return kind === 'person'
        ? `${GIVEN[Math.floor(r() * GIVEN.length)] as string} ${typo}`
        : `${typo} ${INDUSTRY[Math.floor(r() * INDUSTRY.length)] as string} GmbH`;
    }
  }
}

/** `n` disturbed names of the entries (round robin over the disturbances, entries chosen at random), each one a name a human MUST recognise. */
export function makeDisturbed(
  entries: readonly SanctionEntry[],
  n: number,
  seed: number,
): Disturbed[] {
  const r = rng(seed);
  const out: Disturbed[] = [];
  let guard = 0;
  while (out.length < n && guard++ < n * 50) {
    const how = DISTURBANCES[out.length % DISTURBANCES.length] as Disturbance;
    const ei = Math.floor(r() * entries.length);
    const e = entries[ei] as SanctionEntry;
    if (e.kind === 'unbekannt') continue;
    const base = e.names[Math.floor(r() * e.names.length)] as string;
    if (base.length > 80) continue;
    const name = disturbOne(base, how, e.kind, r);
    if (name === null || name === base) continue;
    out.push({ kind: e.kind, how, entryIndex: ei, base, name });
  }
  return out;
}
