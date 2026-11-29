import {
  buildPartyKeys,
  classifyMatch,
  classifyMatchAny,
  companyKeyOf,
  acknowledge,
  acknowledgeMany,
  appendAcknowledgeLog,
  similarityFor,
  companyNameSimilarity,
  MAX_ACKNOWLEDGE_LOGS,
  type AcknowledgeLog,
  type ScreeningTarget,
  mergeAcknowledgements,
  buildContextIndex,
  coreRoleOf,
  contextOf,
  contextSignature,
  upsertAcknowledgement,
  MAX_ACKNOWLEDGED,
  decide as decideRaw,
  MAX_CHAIN_DEPTH,
  nameSimilarity,
  naturalPersonsBehind,
  screeningTargets,
  type PartyIdentity,
  type PartyKey,
  buildPersonKeys,
  fingerprintOf,
  isCautionKind,
  MAX_DECISION_FILE_CHARS,
  MAX_DECISIONS,
  makeRule,
  parseDecisions,
  personKeyOf,
  personRoleOf,
  resolveRelations as resolveRaw,
  serializeDecisions,
  staleDecisions,
  withdrawDecision,
  type Acknowledgement,
  type KindRule,
  type PersonIdentity,
  type PersonKey,
  type Relation,
  type RelevanceDecision,
  type Result,
} from '../src/logic/index.ts';

const value = <T>(r: Result<T>): T => {
  if (!r.ok) throw new Error(r.reason);
  return r.value;
};

const TODAY = '2026-11-29';

// Shims for the older tests, which pre-date the environment rule: a decision is made against its own relation only
// (nothing else around it), and rule hits are acknowledged for the current stand. The environment tests at the end
// of this file use `decideRaw` / `resolveRaw` directly.
const decide: typeof decideRaw = (relation, a, b, c, d, e, f, g, relations) =>
  decideRaw(relation, a, b, c, d, e, f, g, relations ?? [relation]);
const ackAll = (relations: readonly Relation[], rules: readonly KindRule[]): Acknowledgement[] =>
  value(acknowledgeMany(relations, relations, TODAY, 'test', rules)).acknowledged;
const resolveRelations: typeof resolveRaw = (relations, identities, decisions, rules, amb, acks) =>
  resolveRaw(
    relations,
    identities,
    decisions,
    rules,
    amb,
    acks ?? (rules.length > 0 ? ackAll(relations, rules) : []),
  );

// invented people: the wife exists only as a relation (no mandate of her own)
const husband: PersonIdentity = { surname: 'Beispiel', firstname: 'Hans', birth: '1970-03-04' };
const wife: PersonIdentity = { surname: 'Beispiel', firstname: 'Berta', birth: '1972-08-15' };
const kid: PersonIdentity = { surname: 'Beispiel', firstname: 'Karl', birth: '2001' };
const kH = personKeyOf({ datevId: '1001', ...husband });
const kW = personKeyOf({ datevId: '1002', ...wife });
const kK = personKeyOf({ ...kid });

const ids = (): Record<PersonKey, PersonIdentity> => ({
  [kH]: { ...husband },
  [kW]: { ...wife },
  [kK]: { ...kid },
});
const rel = (from: PersonKey, to: PersonKey, kind: string): Relation => ({
  from,
  to,
  kind,
  role: personRoleOf(kind),
});

describe('personKeyOf', () => {
  it('uses the DATEV id when there is one', () => {
    expect(personKeyOf({ datevId: ' 42 ', surname: 'A' })).toBe('datev:42');
  });
  it('is stable over case, umlauts and spacing', () => {
    expect(personKeyOf({ surname: 'Müller', firstname: 'Anna', birth: '1980' })).toBe(
      personKeyOf({ surname: ' MUELLER ', firstname: 'anna', birth: '1980' }),
    );
  });
  it('adds the mandate number without a birth date: never merges two people', () => {
    const a = personKeyOf({ surname: 'Meier', firstname: 'Paul', mandateId: '1' });
    const b = personKeyOf({ surname: 'Meier', firstname: 'Paul', mandateId: '2' });
    expect(a).not.toBe(b);
    expect(
      personKeyOf({ surname: 'Meier', firstname: 'Paul', birth: '1990-01-01', mandateId: '1' }),
    ).toBe(
      personKeyOf({ surname: 'Meier', firstname: 'Paul', birth: '1990-01-01', mandateId: '2' }),
    );
  });
});

describe('resolveRelations', () => {
  it('wife only as a relation: unknown role is open, a decision accepts her', () => {
    const r = rel(kH, kW, 'Ehefrau');
    expect(resolveRelations([r], ids(), [], []).open).toEqual([
      { relation: r, reason: 'unbekannte-rolle' },
    ]);
    const d = value(
      decide(r, 'relevant', 'wirtschaftlich-berechtigter', TODAY, 'Mitinhaberin', ids()),
    );
    const res = resolveRelations([r], ids(), [d], []);
    expect(res.accepted).toEqual([
      { relation: r, role: 'wirtschaftlich-berechtigter', by: 'entscheidung' },
    ]);
    expect(res.open).toEqual([]);
  });

  it('the same relation in two mandates is one decision', () => {
    const r = rel(kH, kW, 'Ehefrau');
    const d = value(decide(r, 'nicht-relevant', undefined, TODAY, undefined, ids()));
    const res = resolveRelations([r, { ...r }], ids(), [d], []);
    expect(res.ignored).toHaveLength(2);
    expect(res.open).toEqual([]);
  });

  it('a second role of the same person stays open', () => {
    const r1 = rel(kH, kW, 'Ehefrau');
    const r2 = rel(kH, kW, 'Prokuristin');
    const d = value(
      decide(r1, 'nicht-relevant', undefined, TODAY, undefined, ids(), undefined, false, [r1, r2]),
    );
    const res = resolveRelations([r1, r2], ids(), [d], []);
    expect(res.ignored).toHaveLength(1);
    expect(res.open).toEqual([{ relation: r2, reason: 'unbekannte-rolle' }]);
  });

  it('a core role is always accepted, never ignored by decision or rule', () => {
    const r = rel(kH, kK, 'Gesellschafter');
    expect(r.role).toBe('gesellschafter');
    const forged: RelevanceDecision = {
      from: kH,
      to: kK,
      kind: 'gesellschafter',
      relevance: 'nicht-relevant',
      decidedOn: TODAY,
      fingerprint: value(some(fingerprintOf('Gesellschafter', [kH, kK], ids()))),
      dependsOn: [kH, kK],
    };
    const forgedRule: KindRule = {
      kind: 'gesellschafter',
      relevance: 'nicht-relevant',
      decidedOn: TODAY,
      confirmed: true,
    };
    const res = resolveRelations([r], ids(), [forged], [forgedRule]);
    expect(res.accepted).toEqual([{ relation: r, role: 'gesellschafter', by: 'rolle' }]);
    expect(res.ignored).toEqual([]);
    // role null in the record but the text is a core role: still accepted
    const r2: Relation = { ...rel(kH, kK, 'Geschaeftsfuehrer'), role: null };
    expect(resolveRelations([r2], ids(), [], [forgedRule]).accepted[0]?.role).toBe(
      'gesetzlicher-vertreter',
    );
  });

  it('a missing person is open, never guessed', () => {
    const r = rel(kH, 'datev:999', 'Ehefrau');
    expect(resolveRelations([r], ids(), [], []).open).toEqual([
      { relation: r, reason: 'unbekannte-person' },
    ]);
    expect(
      resolveRelations([rel('constructor', kH, 'Ehefrau')], ids(), [], []).open[0]?.reason,
    ).toBe('unbekannte-person');
  });

  describe('stale decisions', () => {
    const r = rel(kH, kW, 'Ehefrau');
    const make = () => value(decide(r, 'nicht-relevant', undefined, TODAY, undefined, ids()));

    it('stays valid while nothing changes (also with other case/spacing)', () => {
      const i = ids();
      i[kW] = { ...wife, surname: ' BEISPIEL ' };
      expect(resolveRelations([r], i, [make()], []).ignored).toHaveLength(1);
    });
    it('a changed surname makes it stale: open veraltet, decision kept untouched', () => {
      const d = make();
      const i = ids();
      i[kW] = { ...wife, surname: 'Neumann' };
      const res = resolveRelations([r], i, [d], []);
      expect(res.open).toEqual([{ relation: r, reason: 'veraltet' }]);
      expect(res.ignored).toEqual([]);
      expect(staleDecisions([d], i)).toEqual([{ decision: d, why: 'geaendert', persons: [kW] }]);
    });
    it('a changed birth date makes it stale', () => {
      const i = ids();
      i[kH] = { ...husband, birth: '1971-03-04' };
      expect(resolveRelations([r], i, [make()], []).open[0]?.reason).toBe('veraltet');
    });
    it('a changed relation text: the old decision of the pair is orphaned, the relation is open veraltet', () => {
      const res = resolveRelations([rel(kH, kW, 'Lebensgefährtin')], ids(), [make()], []);
      expect(res.open[0]?.reason).toBe('veraltet');
    });
    it('a tampered fingerprint is stale', () => {
      const d = { ...make(), fingerprint: 'v1;ehefrau;x|y|' };
      expect(resolveRelations([r], ids(), [d], []).open[0]?.reason).toBe('veraltet');
    });
    it('chain: a path person changes -> stale, listed with the path person', () => {
      const kP = personKeyOf({
        datevId: '2000',
        surname: 'Pfad',
        firstname: 'Paula',
        birth: '1960-01-01',
      });
      const i = { ...ids(), [kP]: { surname: 'Pfad', firstname: 'Paula', birth: '1960-01-01' } };
      const d = value(
        decide(r, 'relevant', 'wirtschaftlich-berechtigter', TODAY, undefined, i, [kH, kW, kP]),
      );
      expect(resolveRelations([r], i, [d], []).accepted).toHaveLength(1);
      const j = { ...i, [kP]: { surname: 'Pfad', firstname: 'Paula', birth: '1960-01-02' } };
      expect(resolveRelations([r], j, [d], []).open[0]?.reason).toBe('veraltet');
      expect(staleDecisions([d], j)).toEqual([{ decision: d, why: 'geaendert', persons: [kP] }]);
      const k = { ...ids() };
      expect(staleDecisions([d], k)).toEqual([{ decision: d, why: 'person-fehlt', persons: [kP] }]);
      expect(staleDecisions([d], i)).toEqual([]);
    });
  });

  describe('rules', () => {
    it('a rule hides a harmless kind and is counted', () => {
      const rule = value(makeRule('Schwager', TODAY, 'Familie', false));
      const rs = [rel(kH, kK, 'Schwager'), rel(kW, kK, ' schwager ')];
      const res = resolveRelations(rs, ids(), [], [rule]);
      expect(res.ignored.map((x) => x.by)).toEqual(['regel', 'regel']);
      expect(res.ruleCounts).toEqual({ schwager: 2 });
    });
    it('a decision beats a rule', () => {
      const rule = value(makeRule('Schwager', TODAY, undefined, false));
      const r = rel(kH, kK, 'Schwager');
      const d = value(decide(r, 'relevant', 'gesellschafter', TODAY, undefined, ids()));
      expect(resolveRelations([r], ids(), [d], [rule]).accepted[0]?.by).toBe('entscheidung');
    });
    it('a stale decision is not replaced silently by a rule', () => {
      const rule = value(makeRule('Schwager', TODAY, undefined, false));
      const r = rel(kH, kK, 'Schwager');
      const d = value(decide(r, 'relevant', 'gesellschafter', TODAY, undefined, ids()));
      const i = ids();
      i[kK] = { ...kid, birth: '2002' };
      expect(resolveRelations([r], i, [d], [rule]).open[0]?.reason).toBe('veraltet');
    });
    it('caution kinds need a confirmation', () => {
      expect(makeRule('Prokurist', TODAY, undefined, false)).toEqual({
        ok: false,
        reason: 'needs-confirmation',
      });
      expect(makeRule('Gesamtprokura', TODAY, undefined, false).ok).toBe(false); // contains 'Prokura'
      const rule = value(makeRule('Prokurist', TODAY, undefined, true));
      const r = rel(kH, kK, 'Prokurist');
      expect(resolveRelations([r], ids(), [], [rule]).ignored[0]?.by).toBe('regel');
      // an unconfirmed caution rule (e.g. edited file) is never applied
      const loose: KindRule = { ...rule, confirmed: false };
      const res = resolveRelations([r], ids(), [], [loose]);
      expect(res.open[0]?.reason).toBe('unbekannte-rolle');
      expect(res.ruleCounts).toEqual({});
    });
    it('a rule on a core role text is refused', () => {
      for (const t of ['Gesellschafter', 'GES', 'Geschäftsführer', 'Geschaeftsfuehrer', 'wb'])
        expect(makeRule(t, TODAY, undefined, true)).toEqual({
          ok: false,
          reason: 'core-role-rule',
        });
    });
  });

  it('invariant (fuzz): every relation lands in exactly one list', () => {
    let seed = 12345;
    const rnd = (n: number) => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed % n;
    };
    const kinds = [
      'Ehefrau',
      'Gesellschafter',
      'Prokurist',
      'Schwager',
      'WB',
      'Kind',
      '',
      'GV',
      'Beirat',
    ];
    const keys = [kH, kW, kK, 'datev:404'];
    for (let round = 0; round < 200; round++) {
      const i = ids();
      if (rnd(3) === 0) i[kW] = { ...wife, birth: String(1900 + rnd(100)) };
      const relations = Array.from({ length: rnd(15) }, () =>
        rel(keys[rnd(4)] ?? kH, keys[rnd(4)] ?? kH, kinds[rnd(kinds.length)] ?? ''),
      );
      const decisions: RelevanceDecision[] = [];
      const rules: KindRule[] = [];
      for (const r of relations) {
        if (rnd(3) === 0) {
          const d = decide(
            r,
            rnd(2) ? 'relevant' : 'nicht-relevant',
            rnd(2) ? 'gesellschafter' : undefined,
            TODAY,
            undefined,
            ids(),
          );
          if (d.ok) decisions.push(d.value);
        }
        if (rnd(4) === 0) {
          const k = makeRule(r.kind, TODAY, undefined, rnd(2) === 0);
          if (k.ok) rules.push(k.value);
        }
      }
      const res = resolveRelations(relations, i, decisions, rules);
      expect(res.accepted.length + res.ignored.length + res.open.length).toBe(relations.length);
      const seen = new Set<Relation>(
        [...res.accepted, ...res.ignored, ...res.open].map((x) => x.relation),
      );
      expect(seen.size).toBe(new Set(relations).size);
      for (const x of res.ignored) expect(x.relation.role).toBeNull();
      for (const r of relations)
        if (r.role !== null && r.from !== r.to)
          expect(res.accepted.filter((a) => a.relation === r)).toHaveLength(1);
    }
  });
});

// tiny helper for the forged-fingerprint test
function some<T>(v: T | null): Result<T> {
  return v === null ? { ok: false, reason: 'bad-decision' } : { ok: true, value: v };
}

describe('decide / makeRule validation', () => {
  const r = rel(kH, kW, 'Ehefrau');
  it('relevant without a role is refused; nicht-relevant with a role too', () => {
    expect(decide(r, 'relevant', undefined, TODAY, undefined, ids())).toEqual({
      ok: false,
      reason: 'bad-decision',
    });
    expect(decide(r, 'nicht-relevant', 'gesellschafter', TODAY, undefined, ids())).toEqual({
      ok: false,
      reason: 'bad-decision',
    });
  });
  it('refuses a bad date, unknown person, bad reason, core-role relation, bad dependsOn', () => {
    expect(decide(r, 'nicht-relevant', undefined, '2026-13-01', undefined, ids())).toEqual({
      ok: false,
      reason: 'bad-date',
    });
    expect(
      decide(rel(kH, 'datev:9', 'Ehefrau'), 'nicht-relevant', undefined, TODAY, undefined, ids())
        .ok,
    ).toBe(false);
    expect(decide(r, 'nicht-relevant', undefined, TODAY, 'a\nb', ids()).ok).toBe(false);
    expect(decide(r, 'nicht-relevant', undefined, TODAY, 'x'.repeat(501), ids()).ok).toBe(false);
    expect(
      decide(rel(kH, kW, 'Gesellschafter'), 'nicht-relevant', undefined, TODAY, undefined, ids())
        .ok,
    ).toBe(false);
    expect(decide(r, 'nicht-relevant', undefined, TODAY, undefined, ids(), [kH]).ok).toBe(false);
    expect(decide(r, 'nicht-relevant', undefined, TODAY, undefined, ids(), [kH, kH, kW]).ok).toBe(
      false,
    );
    expect(decide(rel(kH, kW, '  '), 'nicht-relevant', undefined, TODAY, undefined, ids()).ok).toBe(
      false,
    );
  });
  it('makeRule refuses an empty text and a bad date', () => {
    expect(makeRule('', TODAY, undefined, false).ok).toBe(false);
    expect(makeRule('Schwager', 'heute', undefined, false)).toEqual({
      ok: false,
      reason: 'bad-date',
    });
  });
});

describe('serialization', () => {
  const r1 = rel(kH, kW, 'Ehefrau');
  const r2 = rel(kH, kK, 'Kind');
  const build = () => {
    const d1 = value(
      decide(r1, 'relevant', 'wirtschaftlich-berechtigter', TODAY, 'Mitinhaberin', ids()),
    );
    const d2 = value(decide(r2, 'nicht-relevant', undefined, TODAY, undefined, ids()));
    const rule = value(makeRule('Schwager', TODAY, 'Familie', false));
    const rule2 = value(makeRule('Beirat', TODAY, undefined, true));
    return { decisions: [d2, d1], rules: [rule2, rule] };
  };

  it('roundtrips (object and text) and is deterministic', () => {
    const { decisions, rules } = build();
    const text = serializeDecisions(decisions, rules);
    expect(JSON.parse(text).version).toBe(1);
    expect(serializeDecisions([...decisions].reverse(), [...rules].reverse())).toBe(text);
    for (const input of [text, JSON.parse(text) as unknown]) {
      const back = value(parseDecisions(input));
      expect(back.rejected).toEqual([]);
      expect(serializeDecisions(back.decisions, back.rules)).toBe(text);
      expect(back.decisions).toHaveLength(2);
      expect(back.rules).toHaveLength(2);
    }
  });

  it('refuses a broken file as a whole', () => {
    for (const bad of [
      '',
      '{',
      'null',
      '[]',
      42,
      {},
      { version: 2, decisions: [], rules: [] },
      { version: 1, decisions: {}, rules: [] },
      { version: 1, decisions: [], rules: [], extra: 1 },
    ])
      expect(parseDecisions(bad)).toEqual({ ok: false, reason: 'bad-response' });
    expect(parseDecisions(undefined).ok).toBe(false);
  });

  it('puts unreadable entries into rejected and keeps the good ones', () => {
    const { decisions, rules } = build();
    const file = JSON.parse(serializeDecisions(decisions, rules));
    const good = file.decisions[0];
    file.decisions.push(
      null,
      'x',
      { ...good, relevance: 'vielleicht' },
      { ...good, from: '' },
      { ...good, decidedOn: '2026-02-30' },
      { ...good, asRole: 'chef' },
      { ...good, extra: true },
      { ...good, dependsOn: [] },
      { ...good, kind: 'Ehefrau' }, // not normalized
      { ...good }, // duplicate key
    );
    file.rules.push(
      { kind: 'gesellschafter', relevance: 'nicht-relevant', decidedOn: TODAY, confirmed: true },
      { kind: 'x', relevance: 'relevant', decidedOn: TODAY, confirmed: true },
      { ...file.rules[0] },
    );
    const back = value(parseDecisions(file));
    expect(back.decisions).toHaveLength(2);
    expect(back.rules).toHaveLength(2);
    expect(back.rejected).toEqual([
      { section: 'decisions', index: 2, reason: 'bad-decision' },
      { section: 'decisions', index: 3, reason: 'bad-decision' },
      { section: 'decisions', index: 4, reason: 'bad-decision' },
      { section: 'decisions', index: 5, reason: 'bad-decision' },
      { section: 'decisions', index: 6, reason: 'bad-date' },
      { section: 'decisions', index: 7, reason: 'bad-decision' },
      { section: 'decisions', index: 8, reason: 'bad-decision' },
      { section: 'decisions', index: 9, reason: 'bad-decision' },
      { section: 'decisions', index: 10, reason: 'bad-decision' },
      { section: 'decisions', index: 11, reason: 'duplicate-id' },
      { section: 'rules', index: 2, reason: 'core-role-rule' },
      { section: 'rules', index: 3, reason: 'bad-decision' },
      { section: 'rules', index: 4, reason: 'duplicate-id' },
    ]);
  });

  it('refuses a file over the limits and survives hostile keys', () => {
    expect(
      parseDecisions({ version: 1, decisions: new Array(100_001).fill(null), rules: [] }),
    ).toEqual({
      ok: false,
      reason: 'too-large',
    });
    const evil = JSON.parse('{"version":1,"decisions":[{"__proto__":{"x":1}}],"rules":[]}');
    const back = value(parseDecisions(evil));
    expect(back.rejected).toHaveLength(1);
    expect(({} as Record<string, unknown>).x).toBeUndefined();
  });

  it('fuzz: random JSON never throws and never loses an entry', () => {
    let seed = 99;
    const rnd = (n: number) => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed % n;
    };
    const atoms: unknown[] = [
      null,
      1,
      'a',
      true,
      [],
      {},
      'v1;x',
      '2026-11-29',
      'relevant',
      'gesellschafter',
    ];
    const gen = (depth: number): unknown => {
      if (depth === 0 || rnd(3) === 0) return atoms[rnd(atoms.length)];
      if (rnd(2)) return Array.from({ length: rnd(4) }, () => gen(depth - 1));
      const o: Record<string, unknown> = {};
      for (const k of [
        'from',
        'to',
        'kind',
        'relevance',
        'asRole',
        'decidedOn',
        'fingerprint',
        'dependsOn',
        'confirmed',
        'reason',
      ])
        if (rnd(2)) o[k] = gen(depth - 1);
      return o;
    };
    for (let i = 0; i < 500; i++) {
      const decisions = Array.from({ length: rnd(4) }, () => gen(3));
      const rules = Array.from({ length: rnd(4) }, () => gen(3));
      const res = parseDecisions({ version: 1, decisions, rules });
      expect(res.ok).toBe(true);
      if (res.ok)
        expect(
          res.value.decisions.length + res.value.rules.length + res.value.rejected.length,
        ).toBe(decisions.length + rules.length);
    }
  });
});

describe('audit round: caution texts', () => {
  const risky = [
    'Gesellschafterin',
    'Nicht Gesellschafter',
    'Ehegatte und Gesellschafter',
    'Mitgesellschafter',
    'Gesellschafter 50%',
    'Inhaberin',
    'Wirtschaftlich berechtigte Person',
    'Wirtschaftlich Berechtigter (WB)',
    'Gesetzl. Vertreter',
    'Kommanditist',
    'Komplementär',
    'Treuhänder',
    'GV Stellvertreter',
  ];
  it('a rule on a role-like text needs the confirmation', () => {
    for (const k of risky) {
      expect(isCautionKind(k), k).toBe(true);
      expect(makeRule(k, TODAY, undefined, false), k).toEqual({
        ok: false,
        reason: 'needs-confirmation',
      });
      expect(makeRule(k, TODAY, undefined, true).ok, k).toBe(true);
    }
  });
  it('spaces inside a stem do not hide it', () => {
    expect(isCautionKind('Treu händer')).toBe(true);
    expect(isCautionKind('Kommandit ist')).toBe(true);
  });
  it('real non-core texts stay hideable without confirmation', () => {
    for (const k of ['Ehefrau', 'Bekannter', 'Rechtsanwalt', 'Schwager', 'Angestellter']) {
      expect(isCautionKind(k), k).toBe(false);
      expect(makeRule(k, TODAY, undefined, false).ok, k).toBe(true);
    }
  });
  it('an unconfirmed rule record is never applied to a caution text', () => {
    const r = rel(kH, kW, 'Gesellschafterin');
    const rule: KindRule = {
      kind: 'gesellschafterin',
      relevance: 'nicht-relevant',
      decidedOn: TODAY,
      confirmed: false,
    };
    expect(resolveRelations([r], ids(), [], [rule]).open[0]?.reason).toBe('unbekannte-rolle');
    expect(resolveRelations([r], ids(), [], [{ ...rule, confirmed: true }]).ignored).toHaveLength(
      1,
    );
  });
  it('decide() with nicht-relevant on a caution text needs the confirmation', () => {
    const r = rel(kH, kW, 'Kommanditist');
    expect(decide(r, 'nicht-relevant', undefined, TODAY, undefined, ids())).toEqual({
      ok: false,
      reason: 'needs-confirmation',
    });
    const d = value(
      decide(r, 'nicht-relevant', undefined, TODAY, undefined, ids(), undefined, true),
    );
    expect(d.confirmed).toBe(true);
    expect(resolveRelations([r], ids(), [d], []).ignored).toHaveLength(1);
    // relevant needs none
    expect(decide(r, 'relevant', 'gesellschafter', TODAY, undefined, ids()).ok).toBe(true);
  });
  it('resolve never applies an unconfirmed decision record on a caution text', () => {
    const r = rel(kH, kW, 'Kommanditist');
    const d = value(
      decide(r, 'nicht-relevant', undefined, TODAY, undefined, ids(), undefined, true),
    );
    const bare: RelevanceDecision = { ...d };
    delete bare.confirmed;
    const res = resolveRelations([r], ids(), [bare], []);
    expect(res.ignored).toEqual([]);
    expect(res.open[0]?.reason).toBe('unbestaetigt');
  });
  it('the confirmation survives the file round trip', () => {
    const r = rel(kH, kW, 'Kommanditist');
    const d = value(
      decide(r, 'nicht-relevant', undefined, TODAY, undefined, ids(), undefined, true),
    );
    const back = value(parseDecisions(serializeDecisions([d], [])));
    expect(back.decisions[0]?.confirmed).toBe(true);
  });
  it('a plain decision on Ehefrau needs no confirmation', () => {
    const r = rel(kH, kW, 'Bekannter');
    expect(decide(r, 'nicht-relevant', undefined, TODAY, undefined, ids()).ok).toBe(true);
  });
});

describe('audit round: decisions lost on rename or text change', () => {
  const eva = { surname: 'Meier', firstname: 'Eva', birth: null };
  const boss = { surname: 'Chef', firstname: 'Max', birth: '1970' };
  const rule: KindRule = {
    kind: 'bekannter',
    relevance: 'nicht-relevant',
    decidedOn: TODAY,
    confirmed: false,
  };
  it('a renamed person: the relation is not hidden by the rule, the old decision is reported', () => {
    const k1 = personKeyOf({ ...eva, mandateId: '1' });
    const kb = personKeyOf(boss);
    const d = value(
      decide(
        { from: k1, to: kb, kind: 'Bekannter', role: null },
        'relevant',
        'gesellschafter',
        TODAY,
        undefined,
        { [k1]: eva, [kb]: boss },
      ),
    );
    const eva2 = { ...eva, surname: 'Schmidt' };
    const k2 = personKeyOf({ ...eva2, mandateId: '1' });
    const res = resolveRelations(
      [{ from: k2, to: kb, kind: 'Bekannter', role: null }],
      { [k2]: eva2, [kb]: boss },
      [d],
      [rule],
    );
    expect(res.ignored).toEqual([]);
    expect(res.open[0]?.reason).toBe('veraltet');
    expect(res.stale).toEqual([{ decision: d, why: 'person-fehlt', persons: [k1] }]);
  });
  it('a changed relation text does not fall through to a rule on the new text', () => {
    const k1 = personKeyOf({ ...eva, mandateId: '1' });
    const kb = personKeyOf(boss);
    const i = { [k1]: eva, [kb]: boss };
    const d = value(
      decide(
        { from: k1, to: kb, kind: 'Bekannter', role: null },
        'relevant',
        'gesellschafter',
        TODAY,
        undefined,
        i,
      ),
    );
    const res = resolveRelations(
      [{ from: k1, to: kb, kind: 'Bekannter2', role: null }],
      i,
      [d],
      [{ ...rule, kind: 'bekannter2' }],
    );
    expect(res.ignored).toEqual([]);
    expect(res.open[0]?.reason).toBe('veraltet');
  });
  it('a second relation of the pair with another still-present text keeps its rule', () => {
    const k1 = personKeyOf({ ...eva, mandateId: '1' });
    const kb = personKeyOf(boss);
    const i = { [k1]: eva, [kb]: boss };
    const rA = { from: k1, to: kb, kind: 'Bekannter', role: null };
    const rB = { from: k1, to: kb, kind: 'Nachbar', role: null };
    const d = value(decide(rA, 'relevant', 'gesellschafter', TODAY, undefined, i));
    const res = resolveRelations([rA, rB], i, [d], [{ ...rule, kind: 'nachbar' }]);
    expect(res.accepted).toHaveLength(1);
    expect(res.ignored).toHaveLength(1);
  });
  it('stale lists changed decisions too', () => {
    const d = value(
      decide(rel(kH, kW, 'Bekannter'), 'nicht-relevant', undefined, TODAY, undefined, ids()),
    );
    const i = ids();
    i[kW] = { ...wife, surname: 'Neumann' };
    expect(resolveRelations([], i, [d], []).stale[0]?.why).toBe('geaendert');
  });
});

describe('audit round: person keys', () => {
  it('father and son without birth date in one mandate collide and are reported', () => {
    const { keys, ambiguous } = buildPersonKeys([
      { surname: 'Muster', firstname: 'Paul', mandateId: '1', recordId: 'a' },
      { surname: 'Muster', firstname: 'Paul', mandateId: '1', recordId: 'b' },
      { surname: 'Muster', firstname: 'Paul', mandateId: '2', recordId: 'c' },
    ]);
    expect(keys[0]).toBe(keys[1]);
    expect(ambiguous.has(keys[0]!)).toBe(true);
    expect(ambiguous.has(keys[2]!)).toBe(false);
  });
  it('same name and birth year: ambiguous; complete birth date or the same record: not', () => {
    const y = buildPersonKeys([
      { surname: 'Muster', firstname: 'Paul', birth: '1990' },
      { surname: 'Muster', firstname: 'Paul', birth: '1990' },
    ]);
    expect(y.ambiguous.size).toBe(1);
    const full = buildPersonKeys([
      { surname: 'Muster', firstname: 'Paul', birth: '1990-02-03', mandateId: '1' },
      { surname: 'Muster', firstname: 'Paul', birth: '1990-02-03', mandateId: '2' },
    ]);
    expect(full.ambiguous.size).toBe(0);
    const same = buildPersonKeys([
      { surname: 'Muster', firstname: 'Paul', mandateId: '1', recordId: 'x' },
      { surname: 'Muster', firstname: 'Paul', mandateId: '1', recordId: 'x' },
    ]);
    expect(same.ambiguous.size).toBe(0);
  });
  it('one DATEV id with two different names is ambiguous', () => {
    const { ambiguous } = buildPersonKeys([
      { datevId: '7', surname: 'A', firstname: 'B' },
      { datevId: '7', surname: 'A', firstname: 'B' },
      { datevId: '8', surname: 'C', firstname: 'D' },
      { datevId: '8', surname: 'X', firstname: 'D' },
    ]);
    expect([...ambiguous]).toEqual(['datev:8']);
  });
  it('relations on an ambiguous person stay open, never accepted or ignored', () => {
    const rules: KindRule[] = [
      { kind: 'bekannter', relevance: 'nicht-relevant', decidedOn: TODAY, confirmed: true },
    ];
    const res = resolveRelations(
      [rel(kH, kW, 'Bekannter'), rel(kH, kW, 'Ehefrau')],
      ids(),
      [],
      rules,
      new Set([kW]),
    );
    expect(res.open.map((o) => o.reason)).toEqual(['mehrdeutige-person', 'mehrdeutige-person']);
    expect(res.ignored).toEqual([]);
    expect(res.accepted).toEqual([]);
  });
});

describe('audit round: smaller points', () => {
  it('ruleCounts has no prototype: a text called constructor counts as a number', () => {
    const rule: KindRule = {
      kind: 'constructor',
      relevance: 'nicht-relevant',
      decidedOn: TODAY,
      confirmed: false,
    };
    const res = resolveRelations([rel(kH, kW, 'constructor')], ids(), [], [rule]);
    expect(res.ruleCounts['constructor']).toBe(1);
    expect(res.ruleCounts['toString']).toBeUndefined();
  });
  it('a relation of a person to itself is refused and stays open', () => {
    expect(
      decide(rel(kH, kH, 'Bekannter'), 'nicht-relevant', undefined, TODAY, undefined, ids()),
    ).toEqual({
      ok: false,
      reason: 'bad-decision',
    });
    const res = resolveRelations([rel(kH, kH, 'Ehefrau')], ids(), [], []);
    expect(res.open).toEqual([{ relation: rel(kH, kH, 'Ehefrau'), reason: 'selbstbeziehung' }]);
  });
  it('a decision file with the maximum number of typical decisions is readable', () => {
    const path = Array.from({ length: 4 }, (_, i) =>
      personKeyOf({ datevId: String(i), surname: '' }),
    );
    const i: Record<PersonKey, PersonIdentity> = {};
    path.forEach((k, n) => (i[k] = { surname: `S${n}`, firstname: 'F', birth: '1970' }));
    const base = value(
      decide(
        { from: path[0]!, to: path[1]!, kind: 'Bekannter', role: null },
        'relevant',
        'gesellschafter',
        TODAY,
        undefined,
        i,
        path,
      ),
    );
    const list: RelevanceDecision[] = Array.from({ length: MAX_DECISIONS }, (_, n) => ({
      ...base,
      kind: `k${n}`,
    }));
    const text = serializeDecisions(list, []);
    expect(text.length).toBeLessThanOrEqual(MAX_DECISION_FILE_CHARS);
    expect(
      value(parseDecisions(text)).decisions.length + value(parseDecisions(text)).rejected.length,
    ).toBe(MAX_DECISIONS);
    expect(parseDecisions(' '.repeat(MAX_DECISION_FILE_CHARS + 1))).toEqual({
      ok: false,
      reason: 'too-large',
    });
  });
  it('100 000 relations over 42-person paths resolve in a few seconds', () => {
    const path = Array.from({ length: 42 }, (_, i) =>
      personKeyOf({ datevId: String(i), surname: '' }),
    );
    const i: Record<PersonKey, PersonIdentity> = {};
    path.forEach((k, n) => (i[k] = { surname: `S${n}`, firstname: 'F', birth: '1970' }));
    const rels = Array.from({ length: 100_000 }, (_, n) => rel(path[0]!, path[1]!, `Rel${n}`));
    const decs = rels.map((r) =>
      value(decide(r, 'relevant', 'gesellschafter', TODAY, undefined, i, path)),
    );
    const t0 = Date.now();
    const res = resolveRelations(rels, i, decs, []);
    expect(res.accepted).toHaveLength(100_000);
    expect(Date.now() - t0).toBeLessThan(30_000);
  }, 60_000);
});

describe('audit round 2: lost decisions, direction, caution stems, record ids, withdrawal', () => {
  const A = { surname: 'Alpha', firstname: 'Anna', birth: '1970-01-01' };
  const B = { surname: 'Beta', firstname: 'Bert', birth: '1970-02-02' };
  const A2 = { ...A, surname: 'Alpha2' };
  const B2 = { ...B, surname: 'Beta2' };
  const key = (p: PersonIdentity) => personKeyOf({ ...p, mandateId: '1' });
  const [kA, kB, kA2, kB2] = [key(A), key(B), key(A2), key(B2)];
  const nachbarRule: KindRule = {
    kind: 'nachbar',
    relevance: 'nicht-relevant',
    decidedOn: TODAY,
    confirmed: false,
  };
  const relevant = (
    from: PersonKey,
    to: PersonKey,
    kind: string,
    i: Record<PersonKey, PersonIdentity>,
  ) =>
    value(
      decide({ from, to, kind, role: null }, 'relevant', 'gesellschafter', TODAY, undefined, i),
    );

  it('both persons renamed at once: a rule on the same text does not hide the relation', () => {
    const d = relevant(kA, kB, 'Nachbar', { [kA]: A, [kB]: B });
    const res = resolveRelations(
      [{ from: kA2, to: kB2, kind: 'Nachbar', role: null }],
      { [kA2]: A2, [kB2]: B2 },
      [d],
      [nachbarRule],
    );
    expect(res.ignored).toEqual([]);
    expect(res.open[0]?.reason).toBe('veraltet');
    expect(res.stale).toHaveLength(1);
  });
  it('text changed AND one person renamed: the shared person keeps it open', () => {
    const d = relevant(kA, kB, 'Teilhaber', { [kA]: A, [kB]: B });
    const res = resolveRelations(
      [{ from: kA2, to: kB, kind: 'Nachbar', role: null }],
      { [kA2]: A2, [kB]: B },
      [d],
      [nachbarRule],
    );
    expect(res.ignored).toEqual([]);
    expect(res.open[0]?.reason).toBe('veraltet');
  });
  it('an unrelated relation with another text and persons keeps its rule', () => {
    const d = relevant(kA, kB, 'Teilhaber', { [kA]: A, [kB]: B });
    const C = { surname: 'Gamma', firstname: 'Gil', birth: '1980-01-01' };
    const D = { surname: 'Delta', firstname: 'Dora', birth: '1981-01-01' };
    const [kC, kD] = [key(C), key(D)];
    const res = resolveRelations(
      [{ from: kC, to: kD, kind: 'Nachbar', role: null }],
      { [kC]: C, [kD]: D },
      [d],
      [nachbarRule],
    );
    expect(res.ignored).toHaveLength(1);
  });
  it('direction change: the decision of A->B is not carried over to B->A, a rule does not hide it', () => {
    const i = { [kA]: A, [kB]: B };
    const d = relevant(kA, kB, 'Teilhaber', i);
    const rule: KindRule = { ...nachbarRule, kind: 'teilhaber', confirmed: true };
    const rev = resolveRelations(
      [{ from: kB, to: kA, kind: 'Teilhaber', role: null }],
      i,
      [d],
      [rule],
    );
    expect(rev.ignored).toEqual([]);
    expect(rev.accepted).toEqual([]);
    expect(rev.open[0]?.reason).toBe('veraltet');
    // both directions present: the decision counts for its own direction only, the reverse stays open
    const both = resolveRelations(
      [
        { from: kA, to: kB, kind: 'Teilhaber', role: null },
        { from: kB, to: kA, kind: 'Teilhaber', role: null },
      ],
      i,
      [d],
      [rule],
    );
    expect(both.accepted).toHaveLength(1);
    expect(both.ignored).toEqual([]);
    expect(both.open.map((o) => o.reason)).toEqual(['veraltet']);
  });
  it('caution stems and abbreviations need the confirmation', () => {
    for (const t of [
      'Beneficial Owner',
      'UBO',
      'Teilhaber',
      'Mitunternehmer',
      'Treugeber',
      'Stifter',
      'Begünstigter',
      'Partner',
      'Geschäftspartner',
      'Ansprechpartner',
      'Gründer',
      'Aktionär',
      'Shareholder',
      'Director',
      'Owner',
      'Liquidator',
      'GF',
      'Gesch.führer',
      'Geschäftsf.',
      'gesetzl. Vertreter',
      'Vorst.',
      'Bevollm.',
      'Gesellsch.',
    ])
      expect(isCautionKind(t), t).toBe(true);
    for (const t of ['Nachbar', 'Bekannter', 'Gfeller', 'Tubo'])
      expect(isCautionKind(t), t).toBe(false);
    expect(makeRule('Ansprechpartner', TODAY, undefined, false)).toEqual({
      ok: false,
      reason: 'needs-confirmation',
    });
  });
  it('record ids: role rows of one person with the same recordId are not ambiguous', () => {
    const row = { surname: 'Muster', firstname: 'Max', mandateId: '1' };
    const same = buildPersonKeys([
      { ...row, recordId: 'p1' },
      { ...row, recordId: 'p1' },
    ]);
    expect(same.ambiguous.size).toBe(0);
    expect(same.keys[0]).toBe(same.keys[1]);
    // without recordId and without a complete birth date every row is its own record: ambiguous
    expect(buildPersonKeys([row, row]).ambiguous.size).toBe(1);
    // a complete birth date clears the ambiguity
    expect(
      buildPersonKeys([
        { ...row, birth: '1970-01-01' },
        { ...row, birth: '1970-01-01' },
      ]).ambiguous.size,
    ).toBe(0);
  });
  it('withdrawDecision removes an orphaned decision with a log and frees the pair', () => {
    const i = { [kA]: A, [kB]: B };
    const orphan = relevant(kA, kB, 'Teilhaber', i);
    const C = { surname: 'Gamma', firstname: 'Gil', birth: '1980-01-01' };
    const kC = key(C);
    const other = relevant(kA, kC, 'Bekannter', { ...i, [kC]: C });
    const rel3 = { from: kA, to: kB, kind: 'Nachbar', role: null };
    expect(resolveRelations([rel3], i, [orphan], [nachbarRule]).open[0]?.reason).toBe('veraltet');
    const w = value(
      withdrawDecision(
        [orphan, other],
        { from: kA, to: kB, kind: ' TEILHABER ' },
        '2026-12-01',
        'Relation in DATEV gelöscht',
      ),
    );
    expect(w.decisions).toEqual([other]);
    expect(w.log).toEqual({
      decidedOn: '2026-12-01',
      reason: 'Relation in DATEV gelöscht',
      removed: orphan,
    });
    expect(
      resolveRelations([rel3], { ...i, [kC]: C }, w.decisions, [nachbarRule]).ignored,
    ).toHaveLength(1);
  });
  it('withdrawDecision refuses unknown target, empty reason, bad date', () => {
    const d = relevant(kA, kB, 'Teilhaber', { [kA]: A, [kB]: B });
    const t = { from: kA, to: kB, kind: 'Teilhaber' };
    expect(withdrawDecision([d], { ...t, kind: 'Nachbar' }, TODAY, 'x')).toEqual({
      ok: false,
      reason: 'bad-decision',
    });
    expect(withdrawDecision([d], { from: kB, to: kA, kind: 'Teilhaber' }, TODAY, 'x').ok).toBe(
      false,
    );
    expect(withdrawDecision([d], t, TODAY, '  ')).toEqual({ ok: false, reason: 'bad-decision' });
    expect(withdrawDecision([d], t, '2026-13-01', 'x')).toEqual({ ok: false, reason: 'bad-date' });
    expect([d]).toHaveLength(1);
  });
});

describe('parties: companies in relations', () => {
  const muster: PartyIdentity = {
    kind: 'gesellschaft',
    name: 'Muster Holding GmbH',
    legalForm: 'gmbh',
    registerNumber: 'HRB 1001',
  };
  const verw: PartyIdentity = {
    kind: 'gesellschaft',
    name: 'Beispiel Verwaltungs GmbH',
    legalForm: 'gmbh',
    registerNumber: 'HRB 2002',
  };
  const erika: PartyIdentity = {
    kind: 'person',
    surname: 'Beispiel',
    firstname: 'Erika',
    birth: '1975-05-05',
  };
  const kM = companyKeyOf(muster);
  const kV = companyKeyOf(verw);
  const kE = personKeyOf({ ...erika });
  const pid = (): Record<PartyKey, PartyIdentity> => ({
    [kM]: { ...muster },
    [kV]: { ...verw },
    [kE]: { ...erika },
  });
  const acc = (
    from: PartyKey,
    to: PartyKey,
    role: 'gesellschafter' | 'betriebsinhaber' = 'gesellschafter',
  ) => ({
    relation: rel(from, to, 'Gesellschafter'),
    role,
    by: 'rolle' as const,
  });

  it('company keys: id first, else name + legal form + register', () => {
    expect(companyKeyOf({ datevId: '77', name: 'X' })).toBe('datev:77');
    expect(
      companyKeyOf({ name: 'Muster Holding GmbH', legalForm: 'gmbh', registerNumber: 'HRB 1001' }),
    ).toBe(
      companyKeyOf({ name: ' MUSTER  holding gmbh', legalForm: 'GmbH', registerNumber: 'hrb1001' }),
    );
    expect(kM.startsWith('org:')).toBe(true);
  });

  it('same name and legal form without register or id in two records is ambiguous, never merged', () => {
    const c = { kind: 'gesellschaft' as const, name: 'Muster Holding GmbH', legalForm: 'gmbh' };
    const r = buildPartyKeys([
      { ...c, recordId: 'a' },
      { ...c, recordId: 'b' },
      { ...c, recordId: 'c', registerNumber: 'HRB 5' },
      { ...c, recordId: 'd', registerNumber: 'HRB 5' },
      { surname: 'Beispiel', firstname: 'Erika', birth: '1975-05-05', recordId: 'e' },
    ]);
    expect(r.ambiguous.size).toBe(1);
    expect(r.ambiguous.has(r.keys[0] as string)).toBe(true);
    expect(r.keys[2]).toBe(r.keys[3]);
    // the same record twice (two role rows) is one record
    expect(
      buildPartyKeys([
        { ...c, recordId: 'a' },
        { ...c, recordId: 'a' },
      ]).ambiguous.size,
    ).toBe(0);
    // the same DATEV id with a different company is ambiguous
    expect(
      buildPartyKeys([
        { ...c, datevId: '9' },
        { ...c, name: 'Anders GmbH', datevId: '9' },
      ]).ambiguous.has('datev:9'),
    ).toBe(true);
  });

  it('resolves person -> company, company -> company and company -> person like persons', () => {
    const rs = [
      rel(kE, kM, 'Gesellschafter'),
      rel(kV, kM, 'Gesellschafter'),
      rel(kM, kE, 'Nachbar'),
    ];
    const res = resolveRelations(rs, pid(), [], []);
    expect(res.accepted).toHaveLength(2);
    expect(res.open).toEqual([{ relation: rs[2], reason: 'unbekannte-rolle' }]);
    const d = value(
      decide(rs[2] as Relation, 'relevant', 'wirtschaftlich-berechtigter', TODAY, undefined, pid()),
    );
    expect(resolveRelations(rs, pid(), [d], []).accepted).toHaveLength(3);
    expect(parseDecisions(serializeDecisions([d], [])).ok).toBe(true);
    expect(
      decide(rel(kM, kM, 'Nachbar'), 'relevant', 'gesellschafter', TODAY, undefined, pid()).ok,
    ).toBe(false);
    expect(resolveRelations([rel(kM, kM, 'Gesellschafter')], pid(), [], []).open[0]?.reason).toBe(
      'selbstbeziehung',
    );
  });

  it('a core role is never hidden by a rule or decision, also when the shareholder is a company', () => {
    const r = rel(kV, kM, 'Gesellschafter');
    expect(makeRule('Gesellschafter', TODAY, undefined, true)).toEqual({
      ok: false,
      reason: 'core-role-rule',
    });
    expect(
      decide(r, 'nicht-relevant', undefined, TODAY, undefined, pid(), undefined, true).ok,
    ).toBe(false);
    const forged: RelevanceDecision = {
      from: kV,
      to: kM,
      kind: 'gesellschafter',
      relevance: 'nicht-relevant',
      decidedOn: TODAY,
      fingerprint: fingerprintOf('Gesellschafter', [kV, kM], pid()) ?? '',
      confirmed: true,
      dependsOn: [kV, kM],
    };
    expect(resolveRelations([r], pid(), [forged], []).accepted).toHaveLength(1);
  });

  it.each([
    ['name', { name: 'Muster Beteiligungs GmbH' }],
    ['legal form', { legalForm: 'ag' }],
    ['register number', { registerNumber: 'HRB 9999' }],
  ])('a change of the company %s makes the decision stale', (_n, change) => {
    const r = rel(kM, kE, 'Nachbar');
    const d = value(decide(r, 'relevant', 'gesellschafter', TODAY, undefined, pid()));
    expect(resolveRelations([r], pid(), [d], []).accepted).toHaveLength(1);
    const changed = { ...pid(), [kM]: { ...muster, ...change } as PartyIdentity };
    const res = resolveRelations([r], changed, [d], []);
    expect(res.open).toEqual([{ relation: r, reason: 'veraltet' }]);
    expect(staleDecisions([d], changed)).toEqual([
      { decision: d, why: 'geaendert', persons: [kM] },
    ]);
    // a different case or spacing is no change
    const same = {
      ...pid(),
      [kM]: { ...muster, name: 'MUSTER holding  GmbH', registerNumber: 'hrb1001' },
    };
    expect(staleDecisions([d], same)).toEqual([]);
  });

  it('naturalPersonsBehind: company shareholder of a company, path usable as dependsOn', () => {
    const a = [acc(kV, kM), acc(kE, kV)];
    const r = naturalPersonsBehind(kM, a, pid());
    expect(r.persons).toEqual([{ key: kE, identity: erika, path: [kM, kV, kE] }]);
    expect(r.truncated).toEqual([]);
    expect(r.cycles).toEqual([]);
    const rn = rel(kE, kM, 'Nachbar');
    const d = value(
      decide(rn, 'relevant', 'gesellschafter', TODAY, undefined, pid(), r.persons[0]?.path),
    );
    expect(d.dependsOn).toEqual([kM, kV, kE]);
    // another role does not count
    expect(naturalPersonsBehind(kM, [acc(kE, kM, 'betriebsinhaber')], pid()).persons).toHaveLength(
      1,
    );
    expect(
      naturalPersonsBehind(kM, [{ ...acc(kE, kM), role: 'gesetzlicher-vertreter' }], pid()).persons,
    ).toEqual([]);
    expect(naturalPersonsBehind(kE, [], pid()).persons[0]?.path).toEqual([kE]);
    expect(naturalPersonsBehind('datev:x', [], pid()).unknown).toEqual(['datev:x']);
  });

  it('naturalPersonsBehind: cycle (A holds B holds A) terminates and is reported', () => {
    const r = naturalPersonsBehind(kM, [acc(kV, kM), acc(kM, kV), acc(kE, kV)], pid());
    expect(r.cycles).toEqual([[kM, kV, kM]]);
    expect(r.persons.map((p) => p.key)).toEqual([kE]);
    expect(naturalPersonsBehind(kM, [acc(kV, kM), acc(kM, kV)], pid()).persons).toEqual([]);
  });

  it('naturalPersonsBehind: depth limit is reported, never cut silently', () => {
    expect(MAX_CHAIN_DEPTH).toBe(10);
    const n = 14;
    const idn: Record<PartyKey, PartyIdentity> = { [kE]: erika };
    const keys = Array.from({ length: n }, (_, i) => `datev:c${i}`);
    keys.forEach((k, i) => (idn[k] = { ...muster, name: `Firma ${i} GmbH` }));
    const a = keys.slice(1).map((k, i) => acc(k, keys[i] as string));
    a.push(acc(kE, keys[n - 1] as string));
    const full = naturalPersonsBehind(keys[0] as string, a, idn, { maxDepth: 20 });
    expect(full.persons).toHaveLength(1);
    expect(full.truncated).toEqual([]);
    const cut = naturalPersonsBehind(keys[0] as string, a, idn);
    expect(cut.persons).toEqual([]);
    expect(cut.truncated).toHaveLength(1);
    expect(cut.truncated[0]).toHaveLength(MAX_CHAIN_DEPTH + 2);
    // exactly at the limit still works; an invalid limit counts as 0 (everything reported)
    expect(naturalPersonsBehind(keys[0] as string, a, idn, { maxDepth: n }).persons).toHaveLength(
      1,
    );
    expect(
      naturalPersonsBehind(keys[0] as string, a, idn, { maxDepth: n - 1 }).truncated,
    ).toHaveLength(1);
    expect(
      naturalPersonsBehind(keys[0] as string, a, idn, { maxDepth: NaN }).truncated,
    ).toHaveLength(1);
  });

  it('screeningTargets: persons and companies, no duplicates, company without birth date', () => {
    const a = [acc(kV, kM), acc(kE, kV), acc(kE, kM)];
    const t = screeningTargets(a, [], pid());
    expect(t.notScreened).toEqual([]);
    expect(t.targets.map((x) => x.key).sort()).toEqual([kE, kM, kV].sort());
    const m = t.targets.find((x) => x.key === kM);
    expect(m).toMatchObject({
      kind: 'gesellschaft',
      name: 'Muster Holding GmbH',
      birth: null,
      paths: [[kM]],
    });
    const e = t.targets.find((x) => x.key === kE);
    expect(e).toMatchObject({ kind: 'person', name: 'Erika Beispiel', birth: '1975-05-05' });
    expect(e?.paths).toEqual([[kE, kM]]);
    expect(t.targets.find((x) => x.key === kV)?.paths).toEqual([[kV, kM]]);
    expect(screeningTargets([acc(kE, 'datev:zz')], [], pid()).notScreened).toEqual([
      { party: 'datev:zz', reason: 'keine-identitaet' },
    ]);
    // a loop has no sink: the target keeps at least its own path
    expect(
      screeningTargets([acc(kM, kV), acc(kV, kM)], [], pid()).targets.every(
        (x) => x.paths.length > 0,
      ),
    ).toBe(true);
  });

  it('a company without birth date is never green by date (yellow at name >= 0.85)', () => {
    const s = nameSimilarity('Muster Holding GmbH', 'Muster Holding GmbH');
    expect(s).toBeGreaterThanOrEqual(0.85);
    expect(classifyMatch(s, null, null)).toBe('gelb');
    expect(classifyMatch(s, null, '1960-01-01')).toBe('gelb');
    expect(classifyMatchAny(s, null, ['1960-01-01', '1970'])).toBe('gelb');
    const close = nameSimilarity('Muster Holdingg GmbH', 'Muster Holding GmbH');
    expect(close).toBeGreaterThanOrEqual(0.85);
    expect(classifyMatch(close, null, null)).toBe('gelb');
  });

  it('fuzz (5000 cases): every relation lands in exactly one list with mixed parties', () => {
    let seed = 987;
    const rnd = (n: number) => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed % n;
    };
    const kinds = ['Gesellschafter', 'Nachbar', 'Prokurist', 'WB', '', 'Beirat', 'Betriebsinhaber'];
    const keys = [kM, kV, kE, kH, 'datev:404'];
    for (let round = 0; round < 5000; round++) {
      const i: Record<PartyKey, PartyIdentity> = { ...pid(), [kH]: { ...husband } };
      if (rnd(3) === 0) i[kM] = { ...muster, registerNumber: `HRB ${rnd(5)}` };
      const relations = Array.from({ length: rnd(12) }, () =>
        rel(keys[rnd(5)] ?? kM, keys[rnd(5)] ?? kM, kinds[rnd(kinds.length)] ?? ''),
      );
      const decisions: RelevanceDecision[] = [];
      const rules: KindRule[] = [];
      for (const r of relations) {
        if (rnd(3) === 0) {
          const d = decide(
            r,
            rnd(2) ? 'relevant' : 'nicht-relevant',
            rnd(2) ? 'gesellschafter' : undefined,
            TODAY,
            undefined,
            pid(),
            undefined,
            rnd(2) === 0,
          );
          if (d.ok) decisions.push(d.value);
        }
        if (rnd(4) === 0) {
          const k = makeRule(r.kind, TODAY, undefined, rnd(2) === 0);
          if (k.ok) rules.push(k.value);
        }
      }
      const amb = new Set<PartyKey>(rnd(4) === 0 ? [keys[rnd(5)] as string] : []);
      const res = resolveRelations(relations, i, decisions, rules, amb);
      expect(res.accepted.length + res.ignored.length + res.open.length).toBe(relations.length);
      for (const x of res.ignored) expect(x.relation.role).toBeNull();
      const chain = naturalPersonsBehind(kM, res.accepted, i, { maxDepth: rnd(4) });
      for (const p of chain.persons) expect(p.path[0]).toBe(kM);
      const st = screeningTargets(res.accepted, res.open, i);
      expect(new Set(st.targets.map((x) => x.key)).size).toBe(st.targets.length);
    }
  });
});

/* ------------------------------------------------------------ environment (Umfeld) rule */

describe('environment rule: contextOf / decide / resolveRelations', () => {
  const company: PartyIdentity = {
    kind: 'gesellschaft',
    name: 'Muster GmbH',
    legalForm: 'gmbh',
    registerNumber: 'HRB 1',
  };
  const kC = companyKeyOf({ datevId: '2001', ...company });
  const idsC = (): Record<PartyKey, PartyIdentity> => ({ ...ids(), [kC]: { ...company } });
  const wifeRel = rel(kH, kW, 'Ehefrau');
  const stakeRel = rel(kH, kC, 'Gesellschafter'); // core role: the husband holds the company

  const decideNR = (r: Relation, all: readonly Relation[], dependsOn?: PersonKey[]) =>
    value(
      decideRaw(r, 'nicht-relevant', undefined, TODAY, undefined, idsC(), dependsOn, false, all),
    );

  it('contextOf is a sorted distinct list, independent of input order, direction and core aware', () => {
    const a = [wifeRel, stakeRel, { ...stakeRel }];
    const c = contextOf(kH, a);
    expect(c).toEqual([...c].sort());
    expect(c).toHaveLength(2); // the duplicate (same relation in a second mandate) counts once
    expect(contextOf(kH, [...a].reverse())).toEqual(c);
    expect(contextOf(kW, a)).toHaveLength(1);
    expect(contextOf(kK, a)).toEqual([]);
    // direction, text and core flag are part of it
    expect(contextOf(kH, [rel(kW, kH, 'Ehefrau')])).not.toEqual(contextOf(kH, [wifeRel]));
    expect(contextOf(kH, [rel(kH, kW, 'Ehemann')])).not.toEqual(contextOf(kH, [wifeRel]));
    expect(contextOf(kH, [{ ...wifeRel, role: 'gesellschafter' }])).not.toEqual(
      contextOf(kH, [wifeRel]),
    );
    expect(contextSignature(kH, a)).toMatch(/^c2:2:[0-9a-f]{16}$/);
    expect(contextSignature(kH, a, wifeRel)).toBe(contextSignature(kH, [stakeRel]));
  });

  it('wife not relevant; the husband becomes beneficial owner of a new company: the wife relation is open again', () => {
    const d = decideNR(wifeRel, [wifeRel]);
    expect(Object.keys(d.context ?? {}).sort()).toEqual([kH, kW].sort());
    const same = resolveRaw([wifeRel], idsC(), [d], []);
    expect(same.ignored).toHaveLength(1);
    expect(same.stale).toEqual([]); // the decision does not reopen itself
    const now = [wifeRel, stakeRel];
    const res = resolveRaw(now, idsC(), [d], []);
    expect(res.open).toEqual([{ relation: wifeRel, reason: 'umfeld-geaendert' }]);
    expect(res.accepted.map((a) => a.relation)).toEqual([stakeRel]); // core role untouched
    expect(res.ignored).toEqual([]);
    expect(res.stale).toEqual([{ decision: d, why: 'umfeld-geaendert', persons: [kH] }]);
    expect(staleDecisions([d], idsC(), undefined, now)).toEqual(res.stale);
    // deciding again with the new stand makes it quiet
    const d2 = decideNR(wifeRel, now);
    expect(resolveRaw(now, idsC(), [d2], []).ignored).toHaveLength(1);
  });

  it('a new relation at the counterpart reopens, too; unrelated relations and a duplicate do not', () => {
    const d = decideNR(wifeRel, [wifeRel]);
    const viaWife = [wifeRel, rel(kW, kC, 'Gesellschafter')];
    const r1 = resolveRaw(viaWife, idsC(), [d], []);
    expect(r1.open).toEqual([{ relation: wifeRel, reason: 'umfeld-geaendert' }]);
    expect(r1.stale[0]?.persons).toEqual([kW]);
    const unrelated = [wifeRel, rel(kK, kC, 'Gesellschafter'), { ...wifeRel }];
    const r2 = resolveRaw(unrelated, idsC(), [d], []);
    expect(r2.ignored).toHaveLength(2);
    expect(r2.open).toEqual([]);
  });

  it('a removed or changed relation of a party changes the environment', () => {
    const base = [wifeRel, stakeRel];
    const d = decideNR(wifeRel, base);
    expect(resolveRaw(base, idsC(), [d], []).ignored).toHaveLength(1);
    expect(resolveRaw([wifeRel], idsC(), [d], []).open[0]?.reason).toBe('umfeld-geaendert');
    const changed = [wifeRel, rel(kH, kC, 'Kommanditist')];
    expect(resolveRaw(changed, idsC(), [d], []).open[0]?.reason).toBe('umfeld-geaendert');
    const flipped = [wifeRel, rel(kC, kH, 'Gesellschafter')];
    expect(resolveRaw(flipped, idsC(), [d], []).open[0]?.reason).toBe('umfeld-geaendert');
  });

  it("a 'relevant' decision and core roles are never touched", () => {
    const rr = decideRaw(wifeRel, 'relevant', 'gesellschafter', TODAY, undefined, idsC());
    const d = value(rr);
    expect(d.context).toBeUndefined();
    const res = resolveRaw([wifeRel, stakeRel, rel(kW, kC, 'Gesellschafter')], idsC(), [d], []);
    expect(res.accepted).toHaveLength(3);
    expect(res.open).toEqual([]);
    expect(res.stale).toEqual([]);
  });

  it('a decision without relations has no environment: open once, then fine after a new decision', () => {
    const d = value(decideRaw(wifeRel, 'nicht-relevant', undefined, TODAY, undefined, idsC()));
    expect(d.context).toBeUndefined();
    const res = resolveRaw([wifeRel], idsC(), [d], []);
    expect(res.open).toEqual([{ relation: wifeRel, reason: 'umfeld-unbekannt' }]);
    expect(res.stale).toEqual([{ decision: d, why: 'umfeld-unbekannt', persons: [kH, kW] }]);
    const d2 = decideNR(wifeRel, [wifeRel]);
    expect(resolveRaw([wifeRel], idsC(), [d2], []).open).toEqual([]);
  });

  it('a decision with a missing signature for one party is unknown, not silently used', () => {
    const d = decideNR(wifeRel, [wifeRel]);
    const broken = { ...d, context: { [kH]: d.context?.[kH] ?? '' } };
    expect(resolveRaw([wifeRel], idsC(), [broken], []).open[0]?.reason).toBe('umfeld-unbekannt');
  });

  it('chain A-B-C: a change at the middle party reopens a decision that depends on it', () => {
    const chainRel = rel(kH, kK, 'Bekannter');
    const deps = [kH, kW, kK];
    const base = [chainRel, rel(kH, kW, 'Ehefrau')];
    const d = decideNR(chainRel, base, deps);
    expect(Object.keys(d.context ?? {}).sort()).toEqual([...deps].sort());
    expect(resolveRaw(base, idsC(), [d], []).ignored).toHaveLength(1);
    const res = resolveRaw([...base, rel(kW, kC, 'Gesellschafter')], idsC(), [d], []);
    expect(res.open).toEqual(
      expect.arrayContaining([{ relation: chainRel, reason: 'umfeld-geaendert' }]),
    );
    expect(res.stale[0]?.persons).toEqual([kW]);
  });

  it('an environment record in a decision of a missing person: the person rule still comes first', () => {
    const d = decideNR(wifeRel, [wifeRel]);
    const { [kW]: _gone, ...i } = idsC();
    void _gone;
    expect(resolveRaw([wifeRel], i, [d], []).open[0]?.reason).toBe('unbekannte-person');
  });
});

describe('environment rule: rules and acknowledgements', () => {
  const rule = value(makeRule('Schwager', TODAY, 'Familie', false));
  const r = rel(kH, kW, 'Schwager');
  const extra = rel(kH, kK, 'Gesellschafter');

  it('a rule hit needs an acknowledgement of this environment; none = open once', () => {
    const res = resolveRaw([r], ids(), [], [rule]);
    expect(res.open).toEqual([{ relation: r, reason: 'umfeld-unbekannt' }]);
    expect(res.ruleCounts).toEqual({});
    const a = value(acknowledge(r, [r], TODAY, 'gesehen', [rule]));
    expect(Object.keys(a.context).sort()).toEqual([kH, kW].sort());
    const ok1 = resolveRaw([r], ids(), [], [rule], new Set(), [a]);
    expect(ok1.ignored).toEqual([{ relation: r, by: 'regel', kind: 'schwager' }]);
    expect(ok1.ruleCounts).toEqual({ schwager: 1 });
  });

  it('a changed environment reopens the rule hit until it is acknowledged anew; then the rule applies again', () => {
    const a = value(acknowledge(r, [r], TODAY, 'gesehen', [rule]));
    const now = [r, extra];
    const res = resolveRaw(now, ids(), [], [rule], new Set(), [a]);
    expect(res.open).toEqual([{ relation: r, reason: 'umfeld-geaendert' }]);
    expect(res.ruleCounts).toEqual({});
    const a2 = value(acknowledge(r, now, TODAY, 'neu gesehen', [rule]));
    const list = value(upsertAcknowledgement([a], a2));
    expect(list).toEqual([a2]); // replaced, not duplicated
    expect(resolveRaw(now, ids(), [], [rule], new Set(), list).ignored).toHaveLength(1);
    // the old acknowledgement does not match any more and the rule applies only for the acknowledged environment
    expect(resolveRaw([r], ids(), [], [rule], new Set(), list).open[0]?.reason).toBe(
      'umfeld-geaendert',
    );
  });

  it('acknowledge refuses core roles, self relations, empty reasons and bad dates', () => {
    expect(acknowledge(rel(kH, kK, 'Gesellschafter'), [], TODAY, 'gesehen', [rule])).toEqual({
      ok: false,
      reason: 'bad-decision',
    });
    expect(acknowledge(rel(kH, kH, 'Schwager'), [], TODAY, 'gesehen', [rule]).ok).toBe(false);
    expect(acknowledge(r, [], TODAY, '  ', [rule]).ok).toBe(false);
    expect(acknowledge(r, [], '2026-02-30', 'gesehen', [rule])).toEqual({
      ok: false,
      reason: 'bad-date',
    });
  });

  it('acknowledgeMany acknowledges distinct hits in one pass and reports what it skipped', () => {
    const all = [r, { ...r }, extra];
    const res = value(acknowledgeMany(all, all, TODAY, 'Erstquittierung', [rule]));
    expect(res.acknowledged).toHaveLength(1);
    expect(res.skipped).toEqual([{ relation: extra, reason: 'bad-decision' }]);
    expect(res.log).toEqual({
      decidedOn: TODAY,
      reason: 'Erstquittierung',
      count: 1,
      kinds: ['schwager'],
    });
    expect(acknowledgeMany(all, all, TODAY, '', [rule]).ok).toBe(false);
  });

  it('upsertAcknowledgement refuses more than MAX_ACKNOWLEDGED', () => {
    const a = value(acknowledge(r, [r], TODAY, 'gesehen', [rule]));
    const many = Array.from({ length: MAX_ACKNOWLEDGED }, (_, i) => ({ ...a, kind: `k${i}` }));
    expect(upsertAcknowledgement(many, a)).toEqual({ ok: false, reason: 'too-large' });
  });
});

describe('environment rule: decision file', () => {
  const wifeRel = rel(kH, kW, 'Ehefrau');
  const rule = value(makeRule('Schwager', TODAY, undefined, false));
  const sw = rel(kH, kK, 'Schwager');
  const d = value(
    decideRaw(wifeRel, 'nicht-relevant', undefined, TODAY, undefined, ids(), undefined, false, [
      wifeRel,
    ]),
  );
  const a = value(acknowledge(sw, [sw], TODAY, 'gesehen', [rule]));

  it('roundtrips decisions with context and acknowledgements', () => {
    const text = serializeDecisions([d], [rule], [a]);
    expect(text).toBe(serializeDecisions([d], [rule], [a])); // deterministic
    const back = value(parseDecisions(text));
    expect(back.rejected).toEqual([]);
    expect(back.decisions).toEqual([d]);
    expect(back.acknowledged).toEqual([a]);
    expect(serializeDecisions(back.decisions, back.rules, back.acknowledged)).toBe(text);
  });

  it('an old file without context and acknowledged stays valid: open once, never used silently', () => {
    const { context: _c, ...old } = d;
    void _c;
    const text = JSON.stringify({ version: 1, decisions: [old], rules: [] });
    const f = value(parseDecisions(text));
    expect(f.acknowledged).toEqual([]);
    expect(f.rejected).toEqual([]);
    const res = resolveRaw([wifeRel], ids(), f.decisions, f.rules, new Set(), f.acknowledged);
    expect(res.open).toEqual([{ relation: wifeRel, reason: 'umfeld-unbekannt' }]);
    // a file without acknowledgements serializes without the field (byte-identical to the old format)
    expect(serializeDecisions([old], [])).not.toContain('acknowledged');
    expect(serializeDecisions([old], [])).not.toContain('context');
  });

  it('parses strictly: bad context, context on a relevant decision, bad acknowledgements', () => {
    const wrap = (dec: unknown[], acks?: unknown[]) =>
      JSON.stringify({
        version: 1,
        decisions: dec,
        rules: [],
        ...(acks && { acknowledged: acks }),
      });
    const sig = 'c1:0:0000000000000000';
    const bad: unknown[] = [
      { ...d, context: { [kH]: sig } }, // one party missing
      { ...d, context: { [kH]: sig, [kW]: sig, [kK]: sig } }, // extra party
      { ...d, context: { [kH]: sig, [kW]: 'abc' } }, // bad signature
      { ...d, context: [] },
      { ...d, relevance: 'relevant', asRole: 'gesellschafter', context: { [kH]: sig, [kW]: sig } },
    ];
    const f = value(parseDecisions(wrap(bad)));
    expect(f.decisions).toEqual([]);
    expect(f.rejected.map((x) => x.reason)).toEqual(bad.map(() => 'bad-decision'));
    const badAcks: unknown[] = [
      { ...a, reason: '' },
      { ...a, context: { [kH]: sig } },
      { ...a, kind: 'Schwager' }, // not normalized
      { ...a, extra: 1 },
      a,
      a, // duplicate
    ];
    const g = value(parseDecisions(wrap([], badAcks)));
    expect(g.acknowledged).toEqual([a]);
    expect(g.rejected.map((x) => [x.section, x.index, x.reason])).toEqual([
      ['acknowledged', 0, 'bad-decision'],
      ['acknowledged', 1, 'bad-decision'],
      ['acknowledged', 2, 'bad-decision'],
      ['acknowledged', 3, 'bad-decision'],
      ['acknowledged', 5, 'duplicate-id'],
    ]);
    expect(parseDecisions('{"version":1,"decisions":[],"rules":[],"acknowledged":{}}').ok).toBe(
      false,
    );
    const huge = JSON.stringify({
      version: 1,
      decisions: [],
      rules: [],
      acknowledged: new Array(MAX_ACKNOWLEDGED + 1).fill(0),
    });
    expect(parseDecisions(huge)).toEqual({ ok: false, reason: 'too-large' });
  });

  it('a party key like __proto__ stays an ordinary context key through a roundtrip', () => {
    const p = '__proto__';
    const i = {
      ...ids(),
      [p]: { surname: 'Proto', firstname: 'P', birth: '1960' } as PersonIdentity,
    };
    const r = rel(kH, p, 'Ehefrau');
    const x = value(
      decideRaw(r, 'nicht-relevant', undefined, TODAY, undefined, i, undefined, false, [r]),
    );
    const back = value(parseDecisions(serializeDecisions([x], [])));
    expect(Object.keys(back.decisions[0]?.context ?? {}).sort()).toEqual([kH, p].sort());
    expect(resolveRaw([r], i, back.decisions, []).ignored).toHaveLength(1);
  });

  it('withdrawDecision keeps the context in its log', () => {
    const w = value(withdrawDecision([d], d, TODAY, 'zurueckgenommen'));
    expect(w.log.removed.context).toEqual(d.context);
  });
});

describe('environment rule: fuzz and speed', () => {
  it('5000 random stands: every relation in exactly one list, core roles accepted, 3 partys', () => {
    let seed = 20261129;
    const rnd = (n: number) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return (seed >>> 8) % n;
    };
    const keys = [kH, kW, kK, 'datev:3001'];
    const i = { ...ids(), 'datev:3001': { surname: 'Dritte', firstname: 'D', birth: '1950' } };
    const kinds = ['Ehefrau', 'Gesellschafter', 'Bekannter', 'Schwager', 'Beirat', 'Prokurist'];
    let reopened = 0;
    for (let n = 0; n < 5000; n++) {
      const mk = () => rel(keys[rnd(4)] ?? kH, keys[rnd(4)] ?? kH, kinds[rnd(kinds.length)] ?? '');
      const before = Array.from({ length: rnd(10) }, mk);
      const decisions: RelevanceDecision[] = [];
      const rules: KindRule[] = [];
      for (const r of before) {
        if (rnd(2) === 0) {
          const dd = decideRaw(
            r,
            rnd(2) ? 'relevant' : 'nicht-relevant',
            rnd(2) ? 'gesellschafter' : undefined,
            TODAY,
            undefined,
            i,
            undefined,
            true,
            before,
          );
          if (dd.ok) decisions.push(dd.value);
        }
        if (rnd(4) === 0) {
          const k = makeRule(r.kind, TODAY, undefined, true);
          if (k.ok) rules.push(k.value);
        }
      }
      const acks = value(acknowledgeMany(before, before, TODAY, 'xxx', rules)).acknowledged;
      const after = rnd(2)
        ? before
        : [...before.filter(() => rnd(4) !== 0), ...Array.from({ length: rnd(3) }, mk)];
      const res = resolveRaw(after, i, decisions, rules, new Set(), acks);
      expect(res.accepted.length + res.ignored.length + res.open.length).toBe(after.length);
      for (const x of res.ignored) expect(x.relation.role).toBeNull();
      for (const x of res.accepted.filter((y) => y.by === 'rolle'))
        expect(coreRoleOf(x.relation.kind) ?? x.relation.role).not.toBeNull();
      // an unchanged stand never reopens by environment
      const same = resolveRaw(before, i, decisions, rules, new Set(), acks);
      expect(same.open.filter((o) => o.reason.startsWith('umfeld'))).toEqual([]);
      reopened += res.open.filter((o) => o.reason === 'umfeld-geaendert').length;
    }
    expect(reopened).toBeGreaterThan(0);
  });

  it('100 000 isolated relations with their decisions resolve in linear time (under 20 seconds, even on a loaded machine)', () => {
    const idm: Record<PartyKey, PartyIdentity> = {};
    const rels: Relation[] = [];
    const decs: RelevanceDecision[] = [];
    for (let n = 0; n < 100_000; n++) {
      const a = `datev:a${n}`;
      const b = `datev:b${n}`;
      idm[a] = { surname: `A${n}`, firstname: 'X', birth: '1970' };
      idm[b] = { surname: `B${n}`, firstname: 'Y', birth: '1971' };
      const r = rel(a, b, 'Bekannter');
      rels.push(r);
      decs.push(
        value(
          decideRaw(r, 'nicht-relevant', undefined, TODAY, undefined, idm, undefined, true, [r]),
        ),
      );
    }
    const t0 = Date.now();
    const res = resolveRaw(rels, idm, decs, []);
    expect(Date.now() - t0).toBeLessThan(20_000); // generous: only a quadratic regression (minutes) must fail, not a loaded machine
    expect(res.ignored).toHaveLength(100_000);
    expect(res.open).toEqual([]);
  });
});

/* ------------------------------------------------------------ audit round 2026-11-29 (screening, ack, index) */

describe('audit: screening targets include open relations', () => {
  const co: PartyIdentity = {
    kind: 'gesellschaft',
    name: 'Muster Handels GmbH',
    legalForm: 'gmbh',
    registerNumber: 'HRB 7',
  };
  const kC = companyKeyOf(co);
  const idm = (): Record<PartyKey, PartyIdentity> => ({
    [kC]: { ...co },
    [kH]: { ...husband },
    [kW]: { ...wife },
    [kK]: { ...kid },
  });

  it('a core role with an ambiguous person is open, and the party is still a target (provisional)', () => {
    const r = rel(kH, kC, 'Gesellschafter');
    const res = resolveRaw([r], idm(), [], [], new Set([kH]));
    expect(res.open.map((o) => o.reason)).toEqual(['mehrdeutige-person']);
    expect(res.accepted).toEqual([]);
    const t = screeningTargets(res.accepted, res.open, idm());
    expect(t.targets.map((x) => [x.key, x.status, x.kind]).sort()).toEqual(
      [
        [kC, 'vorlaeufig', 'gesellschaft'],
        [kH, 'vorlaeufig', 'person'],
      ].sort(),
    );
    expect(t.targets.find((x) => x.key === kH)?.openReasons).toEqual(['mehrdeutige-person']);
    expect(t.notScreened).toEqual([]);
  });

  it('a relation of a party to itself with a core role is screened (provisional)', () => {
    const r = rel(kH, kH, 'Gesellschafter');
    const res = resolveRaw([r], idm(), [], []);
    expect(res.open[0]?.reason).toBe('selbstbeziehung');
    const t = screeningTargets(res.accepted, res.open, idm());
    expect(t.targets).toHaveLength(1);
    expect(t.targets[0]).toMatchObject({ key: kH, status: 'vorlaeufig', paths: [[kH]] });
  });

  it('unknown role, stale and unknown person count; accepted wins over open; unknown identity is reported', () => {
    const rs = [
      rel(kH, kC, 'Gesellschafter'), // accepted
      rel(kH, kW, 'Bekannter'), // open: unbekannte-rolle
      rel(kK, 'datev:ghost', 'Bekannter'), // open: unbekannte-person
    ];
    const res = resolveRaw(rs, idm(), [], []);
    const t = screeningTargets(res.accepted, res.open, idm());
    const by = (k: PartyKey) => t.targets.find((x) => x.key === k);
    expect(by(kH)?.status).toBe('bestaetigt');
    expect(by(kC)?.status).toBe('bestaetigt');
    expect(by(kW)).toMatchObject({ status: 'vorlaeufig', openReasons: ['unbekannte-rolle'] });
    expect(by(kK)).toMatchObject({ status: 'vorlaeufig', openReasons: ['unbekannte-person'] });
    expect(t.notScreened).toEqual([{ party: 'datev:ghost', reason: 'keine-identitaet' }]);
  });

  it('only a party that occurs exclusively in ignored relations is not screened', () => {
    const rule = value(makeRule('Bekannter', TODAY, undefined, false));
    const rs = [rel(kH, kC, 'Gesellschafter'), rel(kH, kK, 'Bekannter'), rel(kW, kC, 'Bekannter')];
    const res = resolveRelations(rs, idm(), [], [rule]);
    expect(res.ignored).toHaveLength(2);
    const keys = screeningTargets(res.accepted, res.open, idm()).targets.map((x) => x.key);
    expect(keys.sort()).toEqual([kC, kH].sort()); // kid and wife only via ignored relations
  });
});

describe('audit: naturalPersonsBehind reverseHints', () => {
  const co: PartyIdentity = {
    kind: 'gesellschaft',
    name: 'Muster Handels GmbH',
    legalForm: 'gmbh',
    registerNumber: 'HRB 7',
  };
  const kC = companyKeyOf(co);
  const idm = { [kC]: co, [kH]: { ...husband } } as Record<PartyKey, PartyIdentity>;

  it('the right direction has no hints; the reversed assumption is not silent', () => {
    const right = [
      {
        relation: rel(kH, kC, 'Gesellschafter'),
        role: 'gesellschafter' as const,
        by: 'rolle' as const,
      },
    ];
    const ok1 = naturalPersonsBehind(kC, right, idm);
    expect(ok1.persons.map((p) => p.key)).toEqual([kH]);
    expect(ok1.reverseHints).toEqual([]);
    const reversed = [
      {
        relation: rel(kC, kH, 'Gesellschafter'),
        role: 'gesellschafter' as const,
        by: 'rolle' as const,
      },
    ];
    const bad = naturalPersonsBehind(kC, reversed, idm);
    expect(bad.persons).toEqual([]);
    expect(bad.reverseHints).toEqual([kH]);
    // a person as start never has hints
    expect(naturalPersonsBehind(kH, right, idm).reverseHints).toEqual([]);
  });
});

describe('audit: acknowledgements need a rule, a real reason and leave a log', () => {
  const rule = value(makeRule('Schwager', TODAY, undefined, false));
  const r = rel(kH, kW, 'Schwager');

  it('no rule for the text: refused (a pre-acknowledgement would hide the relation as soon as a rule exists)', () => {
    expect(acknowledge(r, [r], TODAY, 'gesehen', [])).toEqual({
      ok: false,
      reason: 'bad-decision',
    });
    const other = value(makeRule('Nachbar', TODAY, undefined, false));
    expect(acknowledge(r, [r], TODAY, 'gesehen', [other]).ok).toBe(false);
    // a caution text rule that is not confirmed is no rule in force
    const caution = { ...value(makeRule('Beirat', TODAY, undefined, true)), confirmed: false };
    expect(acknowledge(rel(kH, kW, 'Beirat'), [], TODAY, 'gesehen', [caution]).ok).toBe(false);
    expect(acknowledge(r, [r], TODAY, 'gesehen', [rule]).ok).toBe(true);
  });

  it('a reason of fewer than 3 letters or digits is refused, a too long one is an explicit error', () => {
    for (const bad of ['.', '..', 'ok', ' x ', '...', '- - -'])
      expect(acknowledge(r, [r], TODAY, bad, [rule])).toEqual({
        ok: false,
        reason: 'bad-decision',
      });
    expect(acknowledge(r, [r], TODAY, 'in Ordnung', [rule]).ok).toBe(true);
    expect(acknowledge(r, [r], TODAY, 'x'.repeat(501), [rule])).toEqual({
      ok: false,
      reason: 'bad-risk-reason',
    });
    expect(acknowledge(r, [r], TODAY, 'x'.repeat(500), [rule]).ok).toBe(true);
    const many = acknowledgeMany([r], [r], TODAY, 'x'.repeat(501), [rule]);
    expect(many).toEqual({ ok: false, reason: 'bad-risk-reason' }); // not "ok with 0 acknowledgements"
    expect(acknowledgeMany([r], [r], TODAY, '.', [rule])).toEqual({
      ok: false,
      reason: 'bad-decision',
    });
  });

  it('acknowledgeMany returns the collective log and a reason code for every skipped relation', () => {
    const a = rel(kH, kW, 'Schwager');
    const b = rel(kH, kK, 'Schwager');
    const core = rel(kH, kK, 'Gesellschafter');
    const norule = rel(kW, kK, 'Bekannter');
    const self = rel(kH, kH, 'Schwager');
    const all = [a, b, core, norule, self];
    const res = value(acknowledgeMany(all, all, TODAY, 'Erstquittierung', [rule]));
    expect(res.acknowledged).toHaveLength(2);
    expect(res.log).toEqual({
      decidedOn: TODAY,
      reason: 'Erstquittierung',
      count: 2,
      kinds: ['schwager'],
    });
    expect(res.skipped).toEqual([
      { relation: core, reason: 'bad-decision' },
      { relation: norule, reason: 'bad-decision' },
      { relation: self, reason: 'bad-decision' },
    ]);
    expect(acknowledgeMany(all, all, '2026-02-30', 'Erstquittierung', [rule])).toEqual({
      ok: false,
      reason: 'bad-date',
    });
  });

  it('mergeAcknowledgements: one entry per key, later wins, 50 000 entries in under a second', () => {
    const a = value(acknowledge(r, [r], TODAY, 'gesehen', [rule]));
    const mk = (i: number, reason = 'gesehen'): Acknowledgement => ({
      ...a,
      kind: `k${i}`,
      reason,
    });
    const first = Array.from({ length: 50_000 }, (_, i) => mk(i));
    const t0 = Date.now();
    const merged = value(mergeAcknowledgements(first.slice(0, 25_000), first.slice(10_000)));
    expect(Date.now() - t0).toBeLessThan(10_000);
    expect(merged).toHaveLength(50_000);
    const replaced = value(mergeAcknowledgements(merged, [mk(5, 'neu gesehen')]));
    expect(replaced).toHaveLength(50_000);
    expect(replaced.find((x) => x.kind === 'k5')?.reason).toBe('neu gesehen');
    expect(mergeAcknowledgements(merged, [mk(50_000)])).toEqual({ ok: false, reason: 'too-large' });
    expect(value(upsertAcknowledgement([a], { ...a, reason: 'zweimal' }))).toEqual([
      { ...a, reason: 'zweimal' },
    ]);
  });
});

describe('audit: precomputed environment index', () => {
  it('decide, acknowledge and acknowledgeMany give the same result with an index as with the stand', () => {
    const stand = [rel(kH, kW, 'Ehefrau'), rel(kH, kK, 'Gesellschafter'), rel(kW, kK, 'Schwager')];
    const index = buildContextIndex(stand);
    const rule = value(makeRule('Schwager', TODAY, undefined, false));
    for (const r of stand.filter((x) => coreRoleOf(x.kind) === null)) {
      expect(
        decideRaw(r, 'nicht-relevant', undefined, TODAY, 'ok', ids(), undefined, false, index),
      ).toEqual(
        decideRaw(r, 'nicht-relevant', undefined, TODAY, 'ok', ids(), undefined, false, stand),
      );
    }
    const s = rel(kW, kK, 'Schwager');
    expect(acknowledge(s, index, TODAY, 'gesehen', [rule])).toEqual(
      acknowledge(s, stand, TODAY, 'gesehen', [rule]),
    );
    expect(acknowledgeMany([s], index, TODAY, 'gesehen', [rule])).toEqual(
      acknowledgeMany([s], stand, TODAY, 'gesehen', [rule]),
    );
    expect(
      decideRaw(
        stand[0] as Relation,
        'nicht-relevant',
        undefined,
        TODAY,
        undefined,
        ids(),
        undefined,
        false,
        5 as never,
      ).ok,
    ).toBe(false);
  });

  it('20 000 decisions on one stand of 20 000 relations with one index', () => {
    const idm: Record<PartyKey, PartyIdentity> = {};
    const rels: Relation[] = [];
    for (let n = 0; n < 20_000; n++) {
      idm[`datev:a${n}`] = { surname: `A${n}`, firstname: 'X', birth: '1970' };
      idm[`datev:b${n}`] = { surname: `B${n}`, firstname: 'Y', birth: '1971' };
      rels.push(rel(`datev:a${n}`, `datev:b${n}`, 'Bekannter'));
    }
    const index = buildContextIndex(rels);
    const t0 = Date.now();
    for (const r of rels)
      value(
        decideRaw(r, 'nicht-relevant', undefined, TODAY, undefined, idm, undefined, true, index),
      );
    expect(Date.now() - t0).toBeLessThan(20_000); // generous: only a quadratic regression (minutes) must fail, not a loaded machine
  });
});

describe('audit: the environment signature contains the role', () => {
  const wifeRel = rel(kH, kW, 'Ehefrau');
  const stake = (role: 'gesellschafter' | 'gesetzlicher-vertreter'): Relation => ({
    from: kH,
    to: kK,
    kind: 'Beteiligung',
    role,
  });
  const dec = (stand: Relation[]) =>
    value(
      decideRaw(
        wifeRel,
        'nicht-relevant',
        undefined,
        TODAY,
        undefined,
        ids(),
        undefined,
        false,
        stand,
      ),
    );

  it('a changed core role at the SAME text reopens the decision', () => {
    const d = dec([wifeRel, stake('gesellschafter')]);
    expect(resolveRaw([wifeRel, stake('gesellschafter')], ids(), [d], []).ignored).toHaveLength(1);
    const res = resolveRaw([wifeRel, stake('gesetzlicher-vertreter')], ids(), [d], []);
    expect(res.open).toEqual([{ relation: wifeRel, reason: 'umfeld-geaendert' }]);
    expect(contextOf(kH, [stake('gesellschafter')])).not.toEqual(
      contextOf(kH, [stake('gesetzlicher-vertreter')]),
    );
  });

  it('an old c1 signature is open once as umfeld-unbekannt, never used silently (decision, file and acknowledgement)', () => {
    const d = dec([wifeRel]);
    expect(Object.values(d.context ?? {}).every((x) => x.startsWith('c2:'))).toBe(true);
    const old = { ...d, context: { [kH]: 'c1:1:0123456789abcdef', [kW]: 'c1:1:0123456789abcdef' } };
    const res = resolveRaw([wifeRel], ids(), [old], []);
    expect(res.open).toEqual([{ relation: wifeRel, reason: 'umfeld-unbekannt' }]);
    expect(res.stale[0]?.why).toBe('umfeld-unbekannt');
    // the file reader keeps it (readable), the resolver still does not use it
    const f = value(parseDecisions(serializeDecisions([old], [])));
    expect(f.rejected).toEqual([]);
    expect(resolveRaw([wifeRel], ids(), f.decisions, []).open[0]?.reason).toBe('umfeld-unbekannt');
    // an old acknowledgement of a rule hit
    const rule = value(makeRule('Schwager', TODAY, undefined, false));
    const sw = rel(kH, kW, 'Schwager');
    const a = value(acknowledge(sw, [sw], TODAY, 'gesehen', [rule]));
    const oldAck = {
      ...a,
      context: { [kH]: 'c1:1:0123456789abcdef', [kW]: 'c1:1:0123456789abcdef' },
    };
    expect(resolveRaw([sw], ids(), [], [rule], new Set(), [a]).ignored).toHaveLength(1);
    expect(resolveRaw([sw], ids(), [], [rule], new Set(), [oldAck]).open).toEqual([
      { relation: sw, reason: 'umfeld-unbekannt' },
    ]);
  });
});

describe('audit: rule hits without an acknowledgement (no shim)', () => {
  it('every rule hit is open as umfeld-unbekannt until acknowledged: 1 000 relations = 1 000 open', () => {
    const idm: Record<PartyKey, PartyIdentity> = {};
    const rels: Relation[] = [];
    for (let n = 0; n < 1000; n++) {
      idm[`datev:a${n}`] = { surname: `A${n}`, firstname: 'X', birth: '1970' };
      idm[`datev:b${n}`] = { surname: `B${n}`, firstname: 'Y', birth: '1971' };
      rels.push(rel(`datev:a${n}`, `datev:b${n}`, 'Schwager'));
    }
    const rule = value(makeRule('Schwager', TODAY, undefined, false));
    // resolveRaw: NO shim, no acknowledgements
    const res = resolveRaw(rels, idm, [], [rule]);
    expect(res.open).toHaveLength(1000);
    expect(res.open.every((o) => o.reason === 'umfeld-unbekannt')).toBe(true);
    expect(res.ignored).toEqual([]);
    expect(res.ruleCounts).toEqual({});
    // one bulk acknowledgement (with its log) quiets all of them
    const bulk = value(acknowledgeMany(rels, rels, TODAY, 'Erstquittierung', [rule]));
    expect(bulk.log.count).toBe(1000);
    const quiet = resolveRaw(rels, idm, [], [rule], new Set(), bulk.acknowledged);
    expect(quiet.open).toEqual([]);
    expect(quiet.ignored).toHaveLength(1000);
  });
});

describe('similarityFor', () => {
  const base = {
    key: 'k',
    birth: null,
    status: 'bestaetigt' as const,
    openReasons: [],
    paths: [['k']],
    truncated: false,
  };
  it('picks the person or the company similarity by target.kind', () => {
    const person: ScreeningTarget = { ...base, kind: 'person', name: 'Co Ab' };
    const company: ScreeningTarget = { ...base, kind: 'gesellschaft', name: 'Co Ab' };
    expect(similarityFor(person, 'Ab Co')).toBe(nameSimilarity('Co Ab', 'Ab Co'));
    expect(similarityFor(company, 'Ab Co')).toBe(companyNameSimilarity('Co Ab', 'Ab Co'));
    // legal-form words count for a person, not for a company
    const form = 'Alpha Trading LLC';
    const pf = { ...person, name: 'Alpha Trading GmbH' };
    const cf = { ...company, name: 'Alpha Trading GmbH' };
    expect(similarityFor(pf, form)).toBe(nameSimilarity('Alpha Trading GmbH', form));
    expect(similarityFor(cf, form)).toBe(companyNameSimilarity('Alpha Trading GmbH', form));
    expect(similarityFor(cf, form)).toBeGreaterThan(similarityFor(pf, form));
  });
  it('keeps the NaN contract', () => {
    const t: ScreeningTarget = { ...base, kind: 'person', name: '' };
    expect(similarityFor(t, 'Alpha')).toBeNaN();
  });
});

describe('acknowledge logs in the decision file', () => {
  const log: AcknowledgeLog = {
    decidedOn: TODAY,
    reason: 'Erstquittierung',
    count: 2,
    kinds: ['schwager'],
  };
  const log2: AcknowledgeLog = {
    decidedOn: '2026-12-01',
    reason: 'neue Regel',
    count: 1,
    kinds: ['bekannter'],
  };

  it('appendAcknowledgeLog appends, refuses identical, bad and too many logs', () => {
    const one = value(appendAcknowledgeLog([], log));
    expect(one).toEqual([log]);
    const two = value(appendAcknowledgeLog(one, log2));
    expect(two).toEqual([log, log2]);
    expect(one).toEqual([log]); // input untouched
    expect(appendAcknowledgeLog(two, log)).toEqual({ ok: false, reason: 'duplicate-id' });
    expect(appendAcknowledgeLog([], { ...log, decidedOn: '2026-02-30' })).toEqual({
      ok: false,
      reason: 'bad-date',
    });
    expect(appendAcknowledgeLog([], { ...log, reason: ' ' }).ok).toBe(false);
    expect(appendAcknowledgeLog([], { ...log, kinds: ['b', 'a'] }).ok).toBe(false);
    const full = Array.from({ length: MAX_ACKNOWLEDGE_LOGS }, (_, i) => ({
      ...log,
      count: 2 + (i % 5),
      reason: `r${i}`,
    }));
    expect(appendAcknowledgeLog(full, log2)).toEqual({ ok: false, reason: 'too-large' });
  });

  it('roundtrips, is optional and is not written when empty', () => {
    const text = serializeDecisions([], [], [], [log, log2]);
    expect(text).toBe(serializeDecisions([], [], [], [log, log2]));
    const back = value(parseDecisions(text));
    expect(back.rejected).toEqual([]);
    expect(back.acknowledgeLogs).toEqual([log, log2]);
    expect(
      serializeDecisions(back.decisions, back.rules, back.acknowledged, back.acknowledgeLogs),
    ).toBe(text);
    expect(serializeDecisions([], [])).not.toContain('acknowledgeLogs');
    expect(value(parseDecisions(serializeDecisions([], []))).acknowledgeLogs).toEqual([]);
  });

  it('reads strictly: unreadable and duplicate entries are rejected, the rest is kept', () => {
    const file = {
      version: 1,
      decisions: [],
      rules: [],
      acknowledgeLogs: [
        log,
        log,
        { ...log, count: -1 },
        { ...log, extra: 1 },
        { ...log, decidedOn: '2026-13-01' },
        { ...log, kinds: ['b', 'a'] },
        { ...log, kinds: ['x', 'y', 'z'] },
        null,
        log2,
      ],
    };
    const back = value(parseDecisions(JSON.stringify(file)));
    expect(back.acknowledgeLogs).toEqual([log, log2]);
    expect(back.rejected.map((x) => [x.section, x.index, x.reason])).toEqual([
      ['acknowledgeLogs', 1, 'duplicate-id'],
      ['acknowledgeLogs', 2, 'bad-decision'],
      ['acknowledgeLogs', 3, 'bad-decision'],
      ['acknowledgeLogs', 4, 'bad-date'],
      ['acknowledgeLogs', 5, 'bad-decision'],
      ['acknowledgeLogs', 6, 'bad-decision'],
      ['acknowledgeLogs', 7, 'bad-decision'],
    ]);
  });

  it('refuses a non-list, __proto__ fields and too many logs', () => {
    expect(parseDecisions({ version: 1, decisions: [], rules: [], acknowledgeLogs: {} })).toEqual({
      ok: false,
      reason: 'bad-response',
    });
    const evil = JSON.parse(
      '{"version":1,"decisions":[],"rules":[],"acknowledgeLogs":[{"__proto__":{"x":1}}]}',
    );
    const back = value(parseDecisions(evil));
    expect(back.acknowledgeLogs).toEqual([]);
    expect(back.rejected).toEqual([
      { section: 'acknowledgeLogs', index: 0, reason: 'bad-decision' },
    ]);
    expect(({} as Record<string, unknown>).x).toBeUndefined();
    const many = {
      version: 1,
      decisions: [],
      rules: [],
      acknowledgeLogs: new Array(MAX_ACKNOWLEDGE_LOGS + 1).fill(log),
    };
    expect(parseDecisions(many)).toEqual({ ok: false, reason: 'too-large' });
  });

  it('stores the log of acknowledgeMany through the file', () => {
    const rule = value(makeRule('Schwager', TODAY, undefined, false));
    const a = rel(kH, kW, 'Schwager');
    const res = value(acknowledgeMany([a], [a], TODAY, 'Erstquittierung', [rule]));
    const logs = value(appendAcknowledgeLog([], res.log));
    const back = value(parseDecisions(serializeDecisions([], [rule], res.acknowledged, logs)));
    expect(back.acknowledgeLogs).toEqual([res.log]);
  });
});
