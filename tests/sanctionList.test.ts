import {
  MAX_XML_ATTRIBUTES,
  MAX_XML_DEPTH,
  XmlError,
  XmlTokenizer,
  cleanBirth,
  detectListFormat,
  entryLine,
  parseEntryLine,
  readSanctionList,
  type ParsedList,
} from '../src/logic/index.ts';
import { rng } from './sanctionHelpers.ts';

const read = async (text: string, format?: 'eu-xml' | 'gwg-csv' | 'gwg-jsonl') => {
  const r = await readSanctionList(text, format ? { format } : {});
  return r;
};
const okList = async (
  text: string,
  format?: 'eu-xml' | 'gwg-csv' | 'gwg-jsonl',
): Promise<ParsedList> => {
  const r = await read(text, format);
  if (!r.ok) throw new Error(`${r.error}: ${r.message}`);
  return r.list;
};
const yieldNow = async () => {};

const wrap = (inner: string, attrs = 'generationDate="2026-11-27T10:00:00.000+01:00"') =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<export ${attrs}>\n${inner}\n</export>`;
const ent = (id: string, name: string, extra = '', type = 'person') =>
  `<sanctionEntity logicalId="${id}"><subjectType code="${type}"/><nameAlias wholeName="${name}" strong="true"/>${extra}</sanctionEntity>`;

describe('EU XML reader (FSF schema as known, not checked against a real list)', () => {
  it('reads names, aliases, partial birth dates, kind, programme and the list date', async () => {
    const xml = wrap(
      `<sanctionEntity logicalId="7" euReferenceNumber="EU.7.1">
         <regulation programme="SYR" numberTitle="Reg 1/2020" publicationUrl="x"/>
         <subjectType code="person" classificationCode="P"/>
         <nameAlias wholeName="Alias Zwei" strong="false"/>
         <nameAlias wholeName="Hauptname Eins" strong="true"/>
         <nameAlias firstName="Vor" middleName="Mit" lastName="Nach"/>
         <birthdate birthdate="1970-05-12" year="1970" monthOfYear="5" dayOfMonth="12"/>
         <birthdate year="1971" monthOfYear="3"/>
         <birthdate year="1972"/>
         <birthdate birthdate="1999-13-45"/>
       </sanctionEntity>
       ${ent('8', 'Muster Handels AG', '', 'enterprise')}`,
    );
    const l = await okList(xml);
    expect(l.format).toBe('eu-xml');
    expect(l.listDate).toBe('2026-11-27');
    expect(l.entries).toHaveLength(2);
    const e = l.entries[0]!;
    expect(e.id).toBe('7');
    expect(e.names).toEqual(['Hauptname Eins', 'Alias Zwei', 'Vor Mit Nach']);
    expect(e.births).toEqual(['1970-05-12', '1971-03', '1972']);
    expect(l.droppedBirths).toBe(1);
    expect(e.program).toBe('SYR');
    expect(e.source).toBe('Reg 1/2020');
    expect(e.kind).toBe('person');
    expect(l.entries[1]!.kind).toBe('gesellschaft');
    expect(l.kinds).toEqual({ person: 1, gesellschaft: 1, unbekannt: 0 });
  });

  it('tolerates a child element wholeName, namespaces, comments, CDATA and unknown content', async () => {
    const xml = `<ns:export xmlns:ns="urn:x" ns:generationDate="2026-01-02">
      <!-- a comment <with> tags -->
      <ns:sanctionEntity ns:logicalId="1"><ns:subjectType ns:code="enterprise"/>
        <ns:nameAlias><ns:wholeName><![CDATA[Firma & Söhne <GmbH>]]></ns:wholeName></ns:nameAlias>
        <unknown deep="1"><x><y/></x></unknown>
      </ns:sanctionEntity>
    </ns:export>`;
    const l = await okList(xml);
    expect(l.listDate).toBe('2026-01-02');
    expect(l.entries[0]!.names).toEqual(['Firma & Söhne <GmbH>']);
  });

  it('decodes the five entities and numeric references, keeps unknown ones literally (counted)', async () => {
    const l = await okList(
      wrap(
        ent('1', 'A &amp; B &lt;C&gt; &quot;D&quot; &apos;E&apos; &#65;&#x42; &unknown; &#xD800;'),
      ),
    );
    expect(l.entries[0]!.names[0]).toBe('A & B <C> "D" \'E\' AB &unknown; �');
    expect(l.unknownEntities).toBe(1);
  });

  it('handles Unicode names (Cyrillic, CJK, Arabic, emoji)', async () => {
    const l = await okList(
      wrap(
        [
          ent('1', 'Иван Петров'),
          ent('2', '王小明'),
          ent('3', 'محمد علي'),
          ent('4', 'Name 😀 Test'),
        ].join('\n'),
      ),
    );
    expect(l.entries.map((e) => e.names[0])).toEqual([
      'Иван Петров',
      '王小明',
      'محمد علي',
      'Name 😀 Test',
    ]);
  });

  it('counts what it cannot read: no name, duplicate id, unusable names and ids; never silent', async () => {
    const long = 'x'.repeat(201);
    const many = Array.from({ length: 25 }, (_, i) => `w${i}`).join(' ');
    const l = await okList(
      wrap(
        [
          ent('1', 'Gut Eins'),
          `<sanctionEntity logicalId="2"><subjectType code="person"/></sanctionEntity>`,
          ent('1', 'Doppelt'),
          ent('3', long),
          ent('4', many),
          ent('5', 'Dr.'),
          `<sanctionEntity logicalId="6"><nameAlias wholeName="Ok Sechs"/><nameAlias wholeName="${long}"/></sanctionEntity>`,
          `<sanctionEntity><nameAlias wholeName="Ohne Id"/></sanctionEntity>`,
        ].join('\n'),
      ),
    );
    expect(l.entries.map((e) => e.id)).toEqual(['1', '6', 'pos8']);
    expect(l.rejectedCount).toBe(5);
    expect(l.rejected.map((r) => r.reason).sort()).toEqual([
      'duplicate-id',
      'no-name',
      'no-name',
      'no-name',
      'no-name',
    ]);
    expect(l.droppedNames).toBe(4); // 201 chars, 25 words, "Dr." (titles only), and the long alias of entry 6
    expect(l.idless).toBe(1);
    expect(l.entries[1]!.names).toEqual(['Ok Sechs']);
  });

  it('refuses malformed XML as a whole: mismatched, unclosed, second root, text outside, no root, bad names', async () => {
    for (const bad of [
      '<export><a></b></export>',
      '<export><a>',
      '<export/><export/>',
      '<export/>text',
      'plain text <export/>',
      '<export><1bad/></export>',
      '<export a="1" a2></export>',
      '<export><a b="1></a></export>',
    ]) {
      const r = await read(bad, 'eu-xml');
      expect(r.ok, bad).toBe(false);
      if (!r.ok) expect(['xml-malformed', 'no-entries', 'xml-limit']).toContain(r.error);
    }
  });

  it('refuses DOCTYPE and entity declarations (XXE, billion laughs) without expanding anything', async () => {
    const laughs = `<?xml version="1.0"?><!DOCTYPE lolz [<!ENTITY lol "lol"><!ENTITY lol2 "&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;">]><export>&lol2;</export>`;
    const xxe = `<?xml version="1.0"?><!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><export><sanctionEntity logicalId="1"><nameAlias wholeName="&xxe;"/></sanctionEntity></export>`;
    for (const x of [laughs, xxe, '<!DOCTYPE export><export/>', '<!ENTITY a "b"><export/>']) {
      const r = await read(x, 'eu-xml');
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toBe('xml-doctype');
    }
    // a reference to an undeclared entity stays literal: nothing is ever fetched or expanded
    const l = await okList(wrap(ent('1', '&xxe; &lol2;')));
    expect(l.entries[0]!.names[0]).toBe('&xxe; &lol2;');
  });

  it('enforces the limits: depth, attributes per element, long attribute, long text, huge token', async () => {
    const deep = '<a>'.repeat(MAX_XML_DEPTH + 1) + '</a>'.repeat(MAX_XML_DEPTH + 1);
    const okDeep = '<a>'.repeat(MAX_XML_DEPTH) + '</a>'.repeat(MAX_XML_DEPTH);
    const attrs = Array.from({ length: MAX_XML_ATTRIBUTES + 1 }, (_, i) => `a${i}="1"`).join(' ');
    const checks: [string, string][] = [
      [deep, 'xml-limit'],
      [`<export ${attrs}/>`, 'xml-limit'],
      [`<export a="${'x'.repeat(20_001)}"/>`, 'xml-limit'],
      [`<export>${'<!--' + 'x'.repeat(1_100_000) + '-->'}</export>`, 'xml-limit'],
    ];
    for (const [x, code] of checks) {
      const r = await read(x, 'eu-xml');
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toBe(code);
    }
    const r = await read(okDeep, 'eu-xml');
    expect(r.ok === false && r.error === 'xml-limit').toBe(false);
  });

  it('a very large file is read in slices: 20 000 entries, and a file above the text limit is refused', async () => {
    const parts: string[] = [];
    for (let i = 0; i < 20_000; i++)
      parts.push(ent(String(i), `Name ${i} Test`, '<birthdate year="1970"/>'));
    const l = await okList(wrap(parts.join('\n')));
    expect(l.entries).toHaveLength(20_000);
    const r = await readSanctionList('x'.repeat(60_000_001));
    expect(r.ok === false && r.error === 'too-large').toBe(true);
  });

  it('streaming: the tokenizer gives the same events however the text is cut', () => {
    const xml = wrap(
      ent('1', 'A &amp; B', '<birthdate year="1970"/>') +
        '<!-- c --><![CDATA[x]]>'.replace('<![CDATA[x]]>', ''),
    );
    const events = (cuts: number[]): string[] => {
      const out: string[] = [];
      const t = new XmlTokenizer({
        start: (n, a) => out.push(`<${n} ${JSON.stringify(a)}`),
        end: (n) => out.push(`</${n}`),
        text: (x) => out.push(`#${x}`),
      });
      let from = 0;
      for (const c of cuts) {
        t.write(xml.slice(from, c));
        from = c;
      }
      t.write(xml.slice(from));
      t.end();
      return out.filter((e) => !e.startsWith('#') || e.trim() !== '#');
    };
    const whole = events([]);
    const rnd = rng(5);
    for (let k = 0; k < 200; k++) {
      const cuts = Array.from({ length: 1 + Math.floor(rnd() * 6) }, () =>
        Math.floor(rnd() * xml.length),
      ).sort((a, b) => a - b);
      // text events may be split at a cut; compare the joined text
      const join = (e: string[]) => e.join('|').replace(/\|#/g, '#');
      expect(join(events(cuts)).replace(/#/g, '')).toBe(join(whole).replace(/#/g, ''));
    }
    expect(whole.some((e) => e.startsWith('<export'))).toBe(true);
  });

  it('XmlError carries the line', () => {
    const t = new XmlTokenizer({ start() {}, end() {}, text() {} });
    try {
      t.write('<a>\n\n</b>');
      throw new Error('no error');
    } catch (e) {
      expect(e).toBeInstanceOf(XmlError);
      expect((e as XmlError).line).toBe(3);
    }
  });
});

describe('own formats', () => {
  const CSV = [
    '#stand;2026-11-20',
    'id;art;name;aliase;geburtsdaten;quelle;programm',
    '1;person;Erika Beispiel;E. Beispiel|Erika B.;1970-05-12|1971|1972-03;Test;TST',
    '2;gesellschaft;"Muster; Holding AG";;;;',
    '3;mensch;Falsche Art;;;;',
    '4;person;;;;;',
    '1;person;Doppelt;;;;',
    '5;person;"Zeile mit ""Anführung"" Name";;1970-02-30;;',
    '6;person;Zu wenig',
  ].join('\n');

  it('reads the CSV: partial dates, several values, quotes, date of the list; counts every rejection', async () => {
    const l = await okList(CSV);
    expect(l.format).toBe('gwg-csv');
    expect(l.listDate).toBe('2026-11-20');
    expect(l.entries.map((e) => e.id)).toEqual(['1', '2', '5']);
    expect(l.entries[0]!.names).toEqual(['Erika Beispiel', 'E. Beispiel', 'Erika B.']);
    expect(l.entries[0]!.births).toEqual(['1970-05-12', '1971', '1972-03']);
    expect(l.entries[1]!.names[0]).toBe('Muster; Holding AG');
    expect(l.entries[2]!.names[0]).toBe('Zeile mit "Anführung" Name');
    expect(l.droppedBirths).toBe(1);
    expect(l.rejected.map((r) => [r.at, r.reason])).toEqual([
      [5, 'bad-kind'],
      [6, 'no-name'],
      [7, 'duplicate-id'],
      [9, 'bad-line'],
    ]);
    expect(l.rejectedCount).toBe(4);
  });

  it('reads JSON lines with a header; rejects unknown keys, wrong types and bad lines', async () => {
    const lines = [
      '{"format":"gwg-sanktionsliste","version":1,"stand":"2026-11-21"}',
      '{"id":"a","art":"person","name":"Hans Muster","aliase":["H. Muster"],"geburtsdaten":["1960"]}',
      '{"id":"b","art":"gesellschaft","name":"Muster AG"}',
      '{"id":"c","art":"person","name":"X","extra":1}',
      '{"id":"d","art":"person","name":5}',
      'not json',
      '{"__proto__":{"x":1},"id":"e","art":"person","name":"Proto"}',
      '[1,2]',
    ].join('\n');
    const l = await okList(lines);
    expect(l.format).toBe('gwg-jsonl');
    expect(l.listDate).toBe('2026-11-21');
    expect(l.entries.map((e) => e.id)).toEqual(['a', 'b']);
    expect(l.rejectedCount).toBe(5);
    expect(({} as { x?: number }).x).toBeUndefined();
  });

  it('refuses a wrong header, an unknown format header and an empty file', async () => {
    expect(await read('a;b;c\n1;2;3', 'gwg-csv')).toMatchObject({ ok: false, error: 'bad-header' });
    expect(await read('{"format":"other","version":1}', 'gwg-jsonl')).toMatchObject({
      ok: false,
      error: 'bad-header',
    });
    expect(await read('   \n ')).toMatchObject({ ok: false, error: 'empty' });
    expect(
      await read('id;art;name;aliase;geburtsdaten;quelle;programm\n"open;quote', 'gwg-csv'),
    ).toMatchObject({ ok: false, error: 'bad-format' });
  });

  it('detects the format and reads the right one by default', async () => {
    expect(detectListFormat('﻿<?xml version="1.0"?><export/>')).toBe('eu-xml');
    expect(detectListFormat('  {"id":1}')).toBe('gwg-jsonl');
    expect(detectListFormat('id;art')).toBe('gwg-csv');
    expect((await okList('﻿' + CSV)).format).toBe('gwg-csv');
  });

  it('the compact stored line round-trips and the strict line reader rejects everything else', async () => {
    const l = await okList(CSV);
    for (const e of l.entries) expect(parseEntryLine(entryLine(e))).toEqual(e);
    for (const bad of [
      '',
      'x',
      '[]',
      '["a","p",[],[],"",""]',
      '["a","q",["n"],[],"",""]',
      '["a","p",["n"],["1999-99"],"",""]',
      '["","p",["n"],[],"",""]',
      '["a","p",["n"],[],1,""]',
      '["a","p",["n"],[],"","",1]',
    ]) {
      expect(parseEntryLine(bad), bad).toBeNull();
    }
  });

  it('cleanBirth accepts real partial dates only', () => {
    expect(cleanBirth('1970')).toBe('1970');
    expect(cleanBirth('1970-5')).toBe('1970-05');
    expect(cleanBirth('1970-05-12')).toBe('1970-05-12');
    for (const bad of [
      '',
      'abc',
      '1970-13',
      '1970-02-30',
      '70',
      '1970-05-12T10:00',
      '0999',
      '2300',
    ])
      expect(cleanBirth(bad), bad).toBeNull();
  });

  it('fuzz: random garbage never throws and always answers', async () => {
    const rnd = rng(77);
    const pieces = [
      '<',
      '>',
      '</',
      '/>',
      '<a>',
      '</a>',
      '<!--',
      '-->',
      '<![CDATA[',
      ']]>',
      '&',
      ';',
      '"',
      "'",
      '=',
      ' x="y"',
      '<sanctionEntity>',
      '<nameAlias wholeName="N"/>',
      '\n',
      '\u0000',
      'text',
      ';',
      '|',
      '{',
      '}',
    ];
    for (let i = 0; i < 3000; i++) {
      let s = '';
      for (let k = 0; k < 1 + Math.floor(rnd() * 12); k++)
        s += pieces[Math.floor(rnd() * pieces.length)];
      for (const f of ['eu-xml', 'gwg-csv', 'gwg-jsonl'] as const) {
        const r = await readSanctionList(s || ' x', { format: f, yieldFn: yieldNow });
        expect(typeof r.ok).toBe('boolean');
      }
    }
  });
});
