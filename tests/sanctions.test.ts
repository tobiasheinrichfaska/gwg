import {
  COMPANY_FORM_TOKENS,
  classifyMatch,
  classifyMatchAny,
  companyNameSimilarity,
  levenshtein,
  nameSimilarity,
  normalizeName,
} from '../src/logic/index.ts';

describe('name normalization', () => {
  it('folds umlauts, ß, case and punctuation', () => {
    expect(normalizeName('Müller-Lüdenscheidt, Jürgen')).toBe('mueller luedenscheidt juergen');
    expect(normalizeName('Straße')).toBe('strasse');
    expect(normalizeName('José  Álvarez')).toBe('jose alvarez');
  });
  it('removes apostrophes and invisible joiners without a gap, keeps hyphens as gaps', () => {
    expect(normalizeName("O'Brien")).toBe('obrien');
    expect(normalizeName('O\u2019Brien')).toBe('obrien');
    expect(normalizeName('Mo\u200Dha\u200Cmed')).toBe('mohamed');
    expect(nameSimilarity('Mo\u200Dhamed', 'Mohamed')).toBe(1);
    expect(normalizeName('Anna-Lena')).toBe('anna lena');
  });
  it('makes voweled and unvoweled Arabic and Hebrew equal and keeps combining marks of other scripts', () => {
    expect(normalizeName('مُحَمَّد')).toBe('محمد');
    expect(normalizeName('מֹשֶׁה')).toBe('משה');
    expect(normalizeName('राम')).toBe('राम');
    expect(normalizeName('ราม')).toBe('ราม');
    expect(nameSimilarity('राम कुमार', 'रमा कुमार')).toBeLessThan(1);
    expect(nameSimilarity('राम', 'राम')).toBe(1);
  });
});

describe('similarity', () => {
  it('knows the distance', () => {
    expect(levenshtein('kitten', 'sitting')).toBe(3);
    expect(levenshtein('', 'abc')).toBe(3);
  });
  it('is 1 for the same name in another spelling of umlauts and order', () => {
    expect(nameSimilarity('Müller', 'Mueller')).toBe(1);
    expect(nameSimilarity('Jürgen Müller', 'Mueller Juergen')).toBe(1);
  });
  it('is high for transliteration variants and low for different names', () => {
    expect(nameSimilarity('Alexander Ivanov', 'Aleksandr Ivanov')).toBeGreaterThan(0.8);
    expect(nameSimilarity('Thomas Weber', 'Sergej Iwanow')).toBeLessThan(0.5);
  });
  it('is NaN (not comparable) for empty names, and that is never green', () => {
    expect(nameSimilarity('', '')).toBeNaN();
    expect(nameSimilarity('Dr.', 'Hans')).toBeNaN();
    expect(classifyMatch(nameSimilarity('', ''), '1974-05-12', '1980-01-01')).toBe('gelb');
  });
  it('boundary: exactly 200 characters comparable, 201 NaN; exactly 20 words comparable, 21 NaN', () => {
    expect(nameSimilarity('a'.repeat(200), 'a'.repeat(200))).toBe(1);
    expect(nameSimilarity('a'.repeat(201), 'a'.repeat(201))).toBeNaN();
    const words = (n: number) =>
      Array.from({ length: n }, (_, i) => 'wort' + 'abcdefghijklmnopqrstu'[i]).join(' ');
    expect(nameSimilarity(words(20), words(20))).toBe(1);
    expect(nameSimilarity(words(21), words(21))).toBeNaN();
  });
  it('classifyMatchAny rates NaN yellow, also with [null] and mixed with green', () => {
    expect(classifyMatchAny(Number.NaN, null, [])).toBe('gelb');
    expect(classifyMatchAny(Number.NaN, '1974-05-12', [null])).toBe('gelb');
    expect(classifyMatchAny(Number.NaN, '1974-05-12', ['1980-01-01', null])).toBe('gelb');
    expect(classifyMatchAny(0.95, '1974-05-12', ['1980-01-01', '1974-01-01'])).toBe('gelb');
  });
  it('is NaN at once for over-long or too many-word names (fail-closed, yellow)', () => {
    const t0 = Date.now();
    expect(nameSimilarity('a'.repeat(10_000), 'b'.repeat(10_000))).toBeNaN();
    expect(nameSimilarity('Hans Müller', 'a\u0301'.repeat(100_000))).toBeNaN();
    expect(nameSimilarity('x '.repeat(21), 'x')).toBeNaN();
    expect(nameSimilarity('x '.repeat(20), 'x')).not.toBeNaN();
    expect(Date.now() - t0).toBeLessThan(10_000);
    expect(classifyMatch(nameSimilarity('a'.repeat(10_000), 'Hans'), null, null)).toBe('gelb');
  });
  it('compares other scripts as written instead of dropping them', () => {
    expect(nameSimilarity('Иванов', 'Иванов')).toBe(1);
    expect(nameSimilarity('Иванов', 'Петров')).toBeLessThan(0.5);
  });
  it('folds letters without decomposition', () => {
    expect(normalizeName('Łukasz Ørsted Đorđe Æsir')).toBe('lukasz orsted dorde aesir');
    expect(nameSimilarity('Łukasz Nowak', 'Lukasz Nowak')).toBe(1);
  });
  it('ignores titles and flags contained partial names for a human', () => {
    expect(nameSimilarity('Prof. Dr. Hans Müller', 'Hans Müller')).toBe(1);
    expect(nameSimilarity('Vladimir Putin', 'Putin')).toBeGreaterThanOrEqual(0.85);
    expect(nameSimilarity('Hans Müller', 'Müller')).toBeGreaterThanOrEqual(0.85);
  });
  it('flags short and fuzzy partial names for a human', () => {
    expect(nameSimilarity('Kim Jong', 'Kim Jong Un')).toBeGreaterThanOrEqual(0.85);
    expect(nameSimilarity('Ali Omar', 'Ali Omar Khan')).toBeGreaterThanOrEqual(0.85);
    expect(nameSimilarity('Wang Wei', 'Wang Wei Ming')).toBeGreaterThanOrEqual(0.85);
    expect(nameSimilarity('Putn', 'Wladimir Putin')).toBeGreaterThanOrEqual(0.85);
    expect(nameSimilarity('Smith', 'John Smyth Jones')).toBeGreaterThanOrEqual(0.85);
  });
  it('does not flood: unrelated names stay green', () => {
    for (const [a, b] of [
      ['Thomas Weber', 'Sergej Iwanow'],
      ['Anna Schmidt', 'Kim Jong Un'],
      ['Hans Meier', 'Wladimir Putin'],
      ['Li', 'Lisa Berger'],
    ] as const) {
      expect(classifyMatch(nameSimilarity(a, b), null, null)).toBe('gruen');
    }
  });
  it('gives names without spaces (Han) a human look at 60 % similarity', () => {
    expect(nameSimilarity('王小明', '王小民')).toBeGreaterThanOrEqual(0.85);
    expect(nameSimilarity('王小明', '李大伟')).toBeLessThan(0.85);
  });
  it('catches known spelling variants', () => {
    expect(nameSimilarity('Mohamed Ali', 'Muhammad Ali')).toBeGreaterThanOrEqual(0.85);
    expect(nameSimilarity('Muammar Gaddafi', 'Muammar Qadhafi')).toBeGreaterThanOrEqual(0.85);
    expect(nameSimilarity('Alexander Ivanov', 'Aleksandr Ivanov')).toBeGreaterThanOrEqual(0.85);
  });
});

describe('traffic light', () => {
  it('is green below the possible threshold, whatever the birth date', () => {
    expect(classifyMatch(0.84, '1974-05-12', '1974-05-12')).toBe('gruen');
  });
  it('is red for a strong name match with the exact birth date', () => {
    expect(classifyMatch(0.9, '1974-05-12', '1974-05-12')).toBe('rot');
    expect(classifyMatch(1, '1974-05-12', '1974-05-12')).toBe('rot');
  });
  it('is only yellow for a possible (not strong) name match with the exact date', () => {
    expect(classifyMatch(0.87, '1974-05-12', '1974-05-12')).toBe('gelb');
  });
  it('is yellow when a birth date is missing on either side', () => {
    expect(classifyMatch(0.95, null, '1974-00-00'.slice(0, 4))).toBe('gelb');
    expect(classifyMatch(0.95, '1974-05-12', null)).toBe('gelb');
    expect(classifyMatch(0.95, null, null)).toBe('gelb');
  });
  it('is yellow when the list has only the year and it matches', () => {
    expect(classifyMatch(0.95, '1974-05-12', '1974')).toBe('gelb');
  });
  it('is yellow for swapped day and month (same year): a human must look', () => {
    expect(classifyMatch(0.95, '1974-04-08', '1974-08-04')).toBe('gelb');
  });
  it('is green only when both birth years are known and differ', () => {
    expect(classifyMatch(0.95, '1980-05-12', '1974-05-12')).toBe('gruen');
    expect(classifyMatch(0.95, '1980-05-12', '1974')).toBe('gruen');
  });
  it('does not clear on implausible or impossible birth years', () => {
    expect(classifyMatch(0.95, '1980-05-12', '0000')).toBe('gelb');
    expect(classifyMatch(0.95, '0000-01-01', '1980')).toBe('gelb');
    expect(classifyMatch(0.95, '1980-13-45', '1974')).toBe('gelb');
  });
  it('is exact at the threshold', () => {
    expect(classifyMatch(0.85, null, null)).toBe('gelb');
    expect(classifyMatch(0.8499, null, null)).toBe('gruen');
    expect(classifyMatch(0.9, '1974-05-12', '1975-05-12')).toBe('gruen');
  });
  it('takes the worst light over several list birth dates', () => {
    expect(classifyMatchAny(0.95, '1980-05-12', ['1974', '1980-05-12'])).toBe('rot');
    expect(classifyMatchAny(0.95, '1980-05-12', ['1974', '1975'])).toBe('gruen');
    expect(classifyMatchAny(0.95, '1980-05-12', [])).toBe('gelb');
  });
});

describe('round-3 audit: normalization and containment', () => {
  it('removes Ayn/Hamza marks, tatweel and soft hyphen without a gap', () => {
    expect(normalizeName('ʿAli')).toBe(normalizeName('Ali'));
    expect(normalizeName('ʿAbd al-Rahman')).toBe(normalizeName('Abd al-Rahman'));
    expect(normalizeName('Aʾli')).toBe('ali');
    expect(normalizeName('Alـi')).toBe('ali');
    expect(normalizeName('Al­i')).toBe('ali');
  });
  it('treats ZWSP, word joiner and Hebrew maqaf as word boundaries', () => {
    expect(normalizeName('Li​Wei')).toBe('li wei');
    expect(normalizeName('Li⁠Wei')).toBe('li wei');
    expect(normalizeName('שמואל־דוד')).toBe('שמואל דוד');
  });
  it('keeps Cyrillic й and ё distinct from и and е, still strips Latin diacritics', () => {
    expect(normalizeName('Йод')).not.toBe(normalizeName('Иод'));
    expect(normalizeName('Ёж')).not.toBe(normalizeName('Еж'));
    expect(normalizeName('Йод')).toBe('йод');
    expect(normalizeName('José Ñandú')).toBe('jose nandu');
  });
  it('folds Hiragana into Katakana', () => {
    expect(nameSimilarity('やまだ たろう', 'ヤマダ タロウ')).toBe(1);
  });
  it('flags two-letter partial names and 3-letter fuzzy partners as possible', () => {
    expect(nameSimilarity('Li', 'Li Wei')).toBeGreaterThanOrEqual(0.85);
    expect(nameSimilarity('Xi', 'Xi Jinping')).toBeGreaterThanOrEqual(0.85);
    expect(nameSimilarity('Jan Ali', 'Jon Ali Baba')).toBeGreaterThanOrEqual(0.85);
  });
  it('does not flood: unrelated names stay green', () => {
    expect(classifyMatch(nameSimilarity('Li', 'Lisa Berger'), null, null)).toBe('gruen');
    expect(classifyMatch(nameSimilarity('Jo', 'Joe Smith'), null, null)).toBe('gruen');
    expect(classifyMatch(nameSimilarity('Anna Li', 'Anna Lisa Berger'), null, null)).toBe('gruen');
  });
  it('keeps the known conservative flood on middle names yellow (intended)', () => {
    expect(classifyMatch(nameSimilarity('Hans Müller', 'Hans Peter Müller'), null, null)).toBe(
      'gelb',
    );
    expect(classifyMatch(nameSimilarity('Max', 'Max Mustermann'), null, null)).toBe('gelb');
  });
});

describe('companyNameSimilarity', () => {
  it.each([
    ['Alpha Trading GmbH', 'Alpha Trading LLC'],
    ['Rosneft GmbH', 'Rosneft Oil Company'],
    ['Muster Handels AG', 'Muster Handels Ltd.'],
    ['Gazprom Neft OJSC', 'Gazprom Neft Company Limited'],
    ['Nordwind Reederei GmbH & Co. KG', 'Nordwind Reederei LLC'],
  ])('legal-form words do not hide %s vs %s (yellow at least)', (a, b) => {
    expect(nameSimilarity(a, b)).toBeLessThan(0.9); // the problem of the plain function (some are < 0.85)
    const s = companyNameSimilarity(a, b);
    expect(s).toBeGreaterThanOrEqual(0.85);
    expect(classifyMatch(s, null, null)).toBe('gelb');
    expect(companyNameSimilarity(b, a)).toBe(s);
  });
  it('independent companies stay green and the result is never below nameSimilarity', () => {
    const s = companyNameSimilarity('Alpha Trading GmbH', 'Beta Logistik AG');
    expect(classifyMatch(s, null, null)).toBe('gruen');
    for (const [a, b] of [
      ['Muster Holding GmbH', 'Muster Holdingg GmbH'],
      ['Alpha Trading GmbH', 'Beta Logistik AG'],
      ['Hans Müller', 'Hans Peter Müller'],
    ] as const)
      expect(companyNameSimilarity(a, b)).toBeGreaterThanOrEqual(nameSimilarity(a, b));
  });
  it('holding is not a legal form; a name made only of form words keeps its raw form', () => {
    expect(COMPANY_FORM_TOKENS).not.toContain('holding');
    expect(
      classifyMatch(companyNameSimilarity('Muster Holding', 'Muster Trading'), null, null),
    ).toBe('gruen');
    expect(companyNameSimilarity('GmbH', 'GmbH')).toBe(1);
    expect(classifyMatch(companyNameSimilarity('GmbH', 'AG'), null, null)).toBe('gruen');
  });
  it('keeps the NaN contract (empty, too long, too many words)', () => {
    expect(companyNameSimilarity('', 'Alpha GmbH')).toBeNaN();
    expect(companyNameSimilarity('x'.repeat(5000) + ' GmbH', 'Alpha GmbH')).toBeNaN();
    expect(
      companyNameSimilarity(
        'a b c d e f g h i j k l m n o p q r s t u v w x y z '.repeat(3),
        'Alpha',
      ),
    ).toBeNaN();
    expect(classifyMatch(companyNameSimilarity('', 'Alpha GmbH'), null, null)).toBe('gelb');
  });
});
