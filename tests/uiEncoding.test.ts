// Round 26 (browser audit): mojibake detection over the whole text, UTF-16 with BOM, the size check before reading, the hard
// block of "Übernehmen". All names are invented. The 'ANSI' helpers encode with the Windows-1252 table of the browser itself.
import { emptyAppState, MAX_IMPORT_BYTES, MAX_IMPORT_CHARS } from '../src/logic/index.ts';
import {
  decodeBytes,
  fileSizeProblem,
  importBlock,
  looksLikeMojibake,
  previewMerge,
  runImport,
  type ImportInput,
} from '../src/ui/viewmodel/importFlow.ts';
import { APPLY_ERROR_TEXTS, IMPORT_REASON_TEXTS, IMPORT_UI } from '../src/ui/texts.ts';
import { TODAY } from './storeHelpers.ts';

const utf8 = (s: string) => new TextEncoder().encode(s);
const dec1252 = new TextDecoder('windows-1252');
/** char -> Windows-1252 byte, built from the decoder (the same table the code under test uses, but built independently here). */
const CP1252 = new Map<string, number>();
for (let b = 0; b < 256; b++) CP1252.set(dec1252.decode(Uint8Array.of(b)), b);
const ansi = (s: string): Uint8Array =>
  Uint8Array.from(
    [...s].map((c) => {
      const b = CP1252.get(c);
      if (b === undefined) throw new Error(`not Windows-1252: ${c}`);
      return b;
    }),
  );
/** What a browser shows for a UTF-8 file read as Windows-1252. */
const asWin = (s: string) => dec1252.decode(utf8(s));
const utf16le = (s: string, bom = true) => {
  const out: number[] = bom ? [0xff, 0xfe] : [];
  for (let i = 0; i < s.length; i++) out.push(s.charCodeAt(i) & 0xff, s.charCodeAt(i) >> 8);
  return Uint8Array.from(out);
};
const utf16be = (s: string) => {
  const out: number[] = [0xfe, 0xff];
  for (let i = 0; i < s.length; i++) out.push(s.charCodeAt(i) >> 8, s.charCodeAt(i) & 0xff);
  return Uint8Array.from(out);
};
const HEADER = 'Mandantennummer;Name;Rechtsform;Status;Mandatsende';
const csv = (...rows: string[]) => [HEADER, ...rows].join('\n');
const input = (bytes: Uint8Array, over: Partial<ImportInput> = {}): ImportInput => ({
  mandates: bytes,
  persons: null,
  encoding: 'utf-8',
  separator: 'auto',
  ...over,
});
const state = emptyAppState(TODAY);

/** Every character a German firm name can hold beyond ASCII, which Windows-1252 also has. */
const GERMAN = 'äöüÄÖÜß€„“”‚‘’–—…•éèàñçÉ';

describe('looksLikeMojibake: a UTF-8 file read as Windows-1252', () => {
  it('the reported cases', () => {
    expect(asWin('Bäckerei Müller')).toBe('BÃ¤ckerei MÃ¼ller');
    expect(looksLikeMojibake(asWin('Bäckerei Müller'))).toBe(true);
    expect(asWin('Österreich Bau GmbH')).toBe('Ã–sterreich Bau GmbH'); // U+2013 was outside the old range
    expect(looksLikeMojibake(asWin('Österreich Bau GmbH'))).toBe(true);
  });

  it('every German character alone, in a name, at the start and at the end', () => {
    for (const c of GERMAN) {
      for (const name of [c, `a${c}b`, `${c} GmbH`, `Firma ${c}`])
        expect(looksLikeMojibake(asWin(name)), `${c} in "${name}"`).toBe(true);
    }
  });

  it('every non-ASCII character of the whole BMP and some beyond it', () => {
    for (let cp = 0x80; cp <= 0xffff; cp++) {
      if (cp >= 0xd800 && cp <= 0xdfff) continue;
      const name = `x${String.fromCodePoint(cp)}y`;
      if (!looksLikeMojibake(asWin(name))) throw new Error(`not detected: U+${cp.toString(16)}`);
    }
    for (const cp of [0x1f600, 0x20ac0, 0x10ffff])
      expect(looksLikeMojibake(asWin(`x${String.fromCodePoint(cp)}y`))).toBe(true);
  });

  it('UTF-8 with a BOM read as Windows-1252', () => {
    const bytes = Uint8Array.from([0xef, 0xbb, 0xbf, ...utf8('Name;Müller')]);
    expect(looksLikeMojibake(dec1252.decode(bytes))).toBe(true);
  });

  it('the five bytes Windows-1252 leaves undefined (81 8D 8F 90 9D) map back like the browser reads them', () => {
    // U+0401 'Ё' is D0 81, U+0441 is D1 81, U+040D is D0 8D, U+040F D0 8F, U+0450 D1 90, U+045D D1 9D
    for (const ch of ['Ё', 'с', 'Ѝ', 'Џ', 'ѐ', 'ѝ'])
      expect(looksLikeMojibake(asWin(`Firma ${ch}`)), ch).toBe(true);
  });

  it('a MIXED file (UTF-8 parts and a single ANSI byte) is found, over the whole file', () => {
    const rows = Array.from({ length: 200 }, (_, i) => `${i};Firma ${i};GmbH;aktiv;`);
    const bytes = [
      ...utf8(csv(...rows, '900;Bäckerei GmbH;GmbH;aktiv;')),
      ...ansi('\n901;Müller\n'),
    ];
    expect(() =>
      new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(bytes)),
    ).toThrow();
    expect(looksLikeMojibake(dec1252.decode(Uint8Array.from(bytes)))).toBe(true);
    // the sequence at the very end of a long file is found too (no sampling)
    const tail = [...ansi('xü'), ...utf8('Straße')];
    expect(looksLikeMojibake('a'.repeat(100_000) + dec1252.decode(Uint8Array.from(tail)))).toBe(
      true,
    );
  });

  it('a real Windows-1252 file with the same characters is NOT mojibake', () => {
    for (const c of GERMAN) {
      for (const name of [c, `a${c}b`, `${c} GmbH`, `Firma ${c}`, `Bäckerei ${c} Müller`])
        expect(looksLikeMojibake(dec1252.decode(ansi(name))), `${c} in "${name}"`).toBe(false);
    }
    const all = 'Bäckerei Müller Größe Österreich Übel Ärger Straße € „Name“ – —';
    expect(looksLikeMojibake(dec1252.decode(ansi(all)))).toBe(false);
  });

  it('single and doubled leads that are not a sequence stay clean (names like "Ã" alone)', () => {
    for (const name of [
      'Ã',
      'Â',
      'â',
      'Ã GmbH',
      'Â & Co',
      'Ãa',
      'aÃ',
      'ÃÃ',
      'ÂÃâ',
      'Ã Ã',
      'Müller Ã',
    ])
      expect(looksLikeMojibake(dec1252.decode(ansi(name))), name).toBe(false);
    expect(looksLikeMojibake('')).toBe(false);
    expect(looksLikeMojibake('nur ASCII; 123')).toBe(false);
  });

  it('every single byte 80..FF in a real ANSI file is clean; pairs only count when they are a UTF-8 pair', () => {
    for (let b = 0x80; b <= 0xff; b++)
      expect(looksLikeMojibake(dec1252.decode(Uint8Array.of(0x78, b, 0x79))), `byte ${b}`).toBe(
        false,
      );
    for (let a = 0x80; a <= 0xff; a++)
      for (let b = 0x80; b <= 0xff; b++) {
        const pair = a >= 0xc2 && a <= 0xdf && b >= 0x80 && b <= 0xbf;
        const got = looksLikeMojibake(dec1252.decode(Uint8Array.of(0x78, a, b, 0x79)));
        if (!pair) expect(got, `${a.toString(16)} ${b.toString(16)}`).toBe(false);
      }
  });

  it('the old flag still answers on decodeBytes', () => {
    expect(decodeBytes(utf8('Müller Straße'), 'windows-1252').looksLikeUtf8).toBe(true);
    expect(decodeBytes(utf8('Österreich'), 'windows-1252').looksLikeUtf8).toBe(true);
    expect(decodeBytes(ansi('Österreich'), 'windows-1252').looksLikeUtf8).toBe(false);
    // UTF-8 chosen: strict, never mojibake
    expect(decodeBytes(utf8('Österreich'), 'utf-8').looksLikeUtf8).toBe(false);
  });

  it('fuzz: 5000 random names, UTF-8 read as Windows-1252 is found, the same name as real ANSI is not', () => {
    let seed = 20261129;
    const rnd = (n: number) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed % n;
    };
    const letters = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789äöüßÄÖÜéèàñç';
    const seps = [' ', ' & ', ' – ', ' — ', ' € ', ' „X“ ', ' - ', ', ', '. ', ' Ã ', ' Â ', ' â '];
    let withHigh = 0;
    for (let i = 0; i < 5000; i++) {
      let name = '';
      const words = 1 + rnd(4);
      for (let w = 0; w < words; w++) {
        const len = 1 + rnd(9);
        for (let k = 0; k < len; k++) name += letters[rnd(letters.length)];
        if (w < words - 1) name += seps[rnd(seps.length)];
      }
      if (!/[^\x20-\x7e]/.test(name)) continue;
      withHigh++;
      // the lone 'Ã' words are separate words: build the UTF-8 file from the same name (they are mojibake there as well)
      expect(looksLikeMojibake(asWin(name)), `utf8->1252 ${name}`).toBe(true);
      expect(looksLikeMojibake(dec1252.decode(ansi(name))), `ansi ${name}`).toBe(false);
    }
    expect(withHigh).toBeGreaterThan(3000);
  });
});

describe('UTF-16 with a byte order mark', () => {
  it('LE and BE are read strictly as UTF-16, whatever encoding was chosen', () => {
    const text = 'Name;Müller Größe €';
    for (const encoding of ['utf-8', 'windows-1252'] as const) {
      expect(decodeBytes(utf16le(text), encoding)).toMatchObject({ text, encoding: 'utf-16le' });
      expect(decodeBytes(utf16be(text), encoding)).toMatchObject({ text, encoding: 'utf-16be' });
    }
    expect(decodeBytes(utf16le(text), 'windows-1252').looksLikeUtf8).toBe(false);
  });

  it('a broken UTF-16 file (odd length, lone surrogate, UTF-32 BOM) is refused, nothing is read', () => {
    const odd = Uint8Array.from([...utf16le('ab'), 0x41]);
    const lone = Uint8Array.from([0xff, 0xfe, 0x00, 0xd8, 0x41, 0x00]); // high surrogate then 'A'
    const utf32 = Uint8Array.from([0xff, 0xfe, 0, 0, 0x41, 0, 0, 0]);
    for (const b of [odd, lone, utf32])
      expect(decodeBytes(b, 'utf-8')).toMatchObject({ text: '', invalidUtf16: true });
    const r = runImport(input(odd), state);
    expect(r).toEqual({ ok: false, error: { kind: 'utf16', file: 'mandanten' } });
    expect(runImport(input(utf16le(csv('1;A GmbH;GmbH;aktiv;')), { persons: odd }), state)).toEqual(
      {
        ok: false,
        error: { kind: 'utf16', file: 'personen' },
      },
    );
  });

  it('without a BOM nothing is guessed (UTF-16 stays unrecognised; the page says so)', () => {
    const d = decodeBytes(utf16le('Name;Müller', false), 'utf-8');
    expect(d.encoding).toBe('utf-8');
    expect(IMPORT_UI.encodingNote).toMatch(/BOM/);
  });

  it('a whole import from a UTF-16 file: read as UTF-16, umlauts right, no warning', () => {
    const rows = csv('1;Bäckerei Müller GmbH;GmbH;aktiv;', '2;Österreich Bau GmbH;GmbH;aktiv;');
    for (const bytes of [utf16le(rows), utf16be(rows)]) {
      const r = runImport(input(bytes, { encoding: 'windows-1252' }), state);
      if (!r.ok) throw new Error(JSON.stringify(r.error));
      expect(r.value.result.mandates.map((m) => m.name)).toEqual([
        'Bäckerei Müller GmbH',
        'Österreich Bau GmbH',
      ]);
      expect(r.value.readAs.mandanten).toMatch(/^utf-16/);
      expect(r.value.readAs.personen).toBeNull();
      expect(importBlock(r.value)).toBeNull();
    }
  });
});

describe('Mojibake blocks applying, the preview stays', () => {
  const rows = csv('1;Bäckerei Müller GmbH;GmbH;aktiv;', '2;Österreich Bau GmbH;GmbH;aktiv;');

  it('UTF-8 file read as Windows-1252: preview works, importBlock says no', () => {
    const r = runImport(input(utf8(rows), { encoding: 'windows-1252' }), state);
    if (!r.ok) throw new Error('should be readable');
    expect(r.value.result.mandates.map((m) => m.name)).toContain('Ã–sterreich Bau GmbH');
    expect(r.value.warnings.map((w) => w.file)).toEqual(['mandanten']);
    expect(importBlock(r.value)).toBe('kodierung-kaputt');
    expect(previewMerge(state, r.value.result, 'nur-aktive').added).toHaveLength(2);
  });

  it('the same file as UTF-8 and the real ANSI file as Windows-1252 are not blocked', () => {
    const a = runImport(input(utf8(rows)), state);
    const b = runImport(input(ansi(rows), { encoding: 'windows-1252' }), state);
    for (const r of [a, b]) {
      if (!r.ok) throw new Error('should be readable');
      expect(importBlock(r.value)).toBeNull();
    }
    expect(runImport(input(ansi(rows)), state)).toMatchObject({ ok: false });
  });

  it('a mixed file under Windows-1252 is blocked; so is a bad persons file next to a good mandates file', () => {
    const mixed = Uint8Array.from([
      ...utf8(csv('1;Bäckerei GmbH;GmbH;aktiv;')),
      ...ansi('\n2;Müller GmbH;GmbH;aktiv;'),
    ]);
    const m = runImport(input(mixed, { encoding: 'windows-1252' }), state);
    if (!m.ok) throw new Error('readable');
    expect(importBlock(m.value)).toBe('kodierung-kaputt');
    const persons = utf8(
      'Mandantennummer;Rolle;Name;Vorname;Geburtsdatum\n1;Gesellschafter;Müller;Karl;1970-04-12',
    );
    const p = runImport(
      input(ansi(csv('1;Eins GmbH;GmbH;aktiv;')), { persons, encoding: 'windows-1252' }),
      state,
    );
    if (!p.ok) throw new Error('readable');
    expect(p.value.warnings.map((w) => w.file)).toEqual(['personen']);
    expect(importBlock(p.value)).toBe('kodierung-kaputt');
  });

  it('texts: the hint and the block say what to do', () => {
    expect(IMPORT_UI.looksUtf8('Mandanten-Datei')).toContain('Ã¤ statt ä');
    expect(IMPORT_UI.looksUtf8('Mandanten-Datei')).toContain('Bitte die Kodierung ändern');
    expect(IMPORT_UI.mojibakeBlocked).toMatch(/gesperrt/);
  });
});

describe('file size before reading', () => {
  it('the byte limit follows from the character limit and cannot reject a file that fits', () => {
    expect(MAX_IMPORT_BYTES).toBe(MAX_IMPORT_CHARS * 3);
    expect(fileSizeProblem(0)).toBeNull();
    expect(fileSizeProblem(25_000_000)).toBeNull(); // too many characters maybe, but the logic says so after reading
    expect(fileSizeProblem(MAX_IMPORT_BYTES)).toBeNull();
    expect(fileSizeProblem(MAX_IMPORT_BYTES + 1)).toBe('too-large');
    expect(fileSizeProblem(Number.MAX_SAFE_INTEGER)).toBe('too-large');
  });

  it('above the limit no encoding gives fewer characters than allowed (why 3 bytes per character is the bound)', () => {
    // UTF-8: the densest text is 3 bytes per UTF-16 unit (BMP characters from U+0800); 4-byte characters are 2 units
    expect(utf8('€').length).toBe(3);
    expect(utf8('\u{1F600}').length).toBe(4);
    expect('\u{1F600}'.length).toBe(2);
    expect(utf16le('a', false).length).toBe(2); // UTF-16: 2 bytes per unit
  });
});

describe('honest texts (round 26)', () => {
  it('no page that does not exist is named, no function without a screen is advised', () => {
    expect(IMPORT_REASON_TEXTS['unknown-legal-form']).toContain('Rechtsformen-Verwaltung folgt');
    expect(IMPORT_REASON_TEXTS['unknown-legal-form']).not.toContain('Rechtsformen-Fragen');
    const big = APPLY_ERROR_TEXTS['too-large'] ?? '';
    expect(big).toContain('hat noch keinen Bildschirm');
    expect(big).toContain('kleineren Teilen');
    expect(big).toContain('Betreuer');
    expect(big).not.toContain('Ausweg: Protokoll archivieren');
  });
});
