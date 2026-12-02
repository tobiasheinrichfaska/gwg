import {
  DEFAULT_RISK_GROUPS,
  MemoryStore,
  StoreError,
  acknowledgeMany,
  addAlias,
  addCustomForm,
  appendAcknowledgeLog,
  decide,
  emptyAppState,
  makeRule,
  personKeyOf,
  personRoleOf,
  type AppState,
  type AuditLogEntry,
  type KindRule,
  type Mandate,
  type PersonIdentity,
  type PersonKey,
  type Relation,
  type RelevanceDecision,
  type Result,
  type SaveOptions,
  type DocumentStore,
  saveState,
} from '../src/logic/index.ts';

export const TODAY = '2026-11-29';

export const value = <T>(r: Result<T>): T => {
  if (!r.ok) throw new Error(`unexpected failure: ${r.reason}`);
  return r.value;
};

/** Deterministic random numbers (mulberry32): returns a function giving [0, 1). */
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

/** A store that fails at the n-th write (put, counted from 0): before writing, or after the text landed. */
export class FailingStore extends MemoryStore {
  puts = 0;
  deletes = 0;
  failPutAt = -1;
  failDeleteAt = -1;
  /** 'after': the write lands, then the call still throws (an ambiguous failure). */
  mode: 'before' | 'after' = 'before';
  override async put(key: string, text: string): Promise<void> {
    const n = this.puts++;
    if (n === this.failPutAt) {
      if (this.mode === 'after') await super.put(key, text);
      throw new StoreError('storage-failed', `put #${n} failed`);
    }
    await super.put(key, text);
  }
  override async delete(key: string): Promise<void> {
    const n = this.deletes++;
    if (n === this.failDeleteAt) throw new StoreError('storage-failed', `delete #${n} failed`);
    await super.delete(key);
  }
}

const GROUP_IDS = DEFAULT_RISK_GROUPS.map((g) => g.id);
const STATUSES = ['leer', 'unvollstaendig', 'vollstaendig', 'eskalation', 'gekuendigt'] as const;
const day = (rnd: () => number): string =>
  `${2020 + Math.floor(rnd() * 7)}-${String(1 + Math.floor(rnd() * 12)).padStart(2, '0')}-${String(
    1 + Math.floor(rnd() * 28),
  ).padStart(2, '0')}`;

/** An invented, valid mandate. `forms` are the legal-form keys it may use. */
export function randomMandate(
  rnd: () => number,
  i: number,
  forms: readonly string[] = ['gmbh', 'ug', 'einzelunternehmen'],
): Mandate {
  const status = STATUSES[Math.floor(rnd() * STATUSES.length)]!;
  const active = status !== 'gekuendigt' && rnd() < 0.9;
  const lastCheckOn = status === 'vollstaendig' || rnd() < 0.5 ? day(rnd) : null;
  return {
    id: String(10000 + i),
    name: `Muster ${i} Beispiel "Ü" ${rnd() < 0.2 ? 'GmbH & Co. KG' : 'GmbH'}`,
    legalForm: forms[Math.floor(rnd() * forms.length)]!,
    active,
    idStatus: status,
    riskGroupId: rnd() < 0.2 ? null : GROUP_IDS[Math.floor(rnd() * GROUP_IDS.length)]!,
    riskReason: rnd() < 0.3 ? 'Begründung für die Gruppe' : '',
    isPep: rnd() < 0.05,
    firstRequestOn: rnd() < 0.4 ? day(rnd) : null,
    lastCheckOn,
    endedOn: !active && rnd() < 0.7 ? day(rnd) : null,
  };
}

const people: Record<string, PersonIdentity> = {};
const keys: PersonKey[] = [];
for (const [n, first, birth] of [
  ['Beispiel', 'Hans', '1970-03-04'],
  ['Beispiel', 'Berta', '1972-08-15'],
  ['Beispiel', 'Karl', '2001'],
  ['Muster', 'Mia', '1985-01-31'],
] as const) {
  const id: PersonIdentity = { surname: n, firstname: first, birth };
  const k = personKeyOf(id);
  people[k] = id;
  keys.push(k);
}
const KINDS = ['Ehefrau', 'Schwager', 'Nachbar', 'Kind', 'Freund', 'Onkel'];

/** An invented valid state: random mandates, decisions, rules, acknowledgements, own forms and log entries. */
export function randomState(rnd: () => number, nMandates = Math.floor(rnd() * 8)): AppState {
  const s = emptyAppState(day(rnd));
  let book = s.legalFormBook;
  const formKeys = ['gmbh', 'ug', 'einzelunternehmen'];
  if (rnd() < 0.5) {
    const r = addCustomForm(
      book,
      {
        key: 'eigene-form',
        label: 'Eigene Form',
        checkType: 'C',
        registerLookup: false,
        reason: 'Test',
      },
      TODAY,
    );
    if (r.ok) {
      book = r.value;
      formKeys.push('eigene-form');
    }
  }
  const a = addAlias(book, 'gmbh', 'Gesellschaft mbH', TODAY, 'Schreibweise');
  if (rnd() < 0.5 && a.ok) book = a.value;
  s.legalFormBook = book;
  s.mandates = Array.from({ length: nMandates }, (_, i) => randomMandate(rnd, i, formKeys));

  const relations: Relation[] = [];
  for (let i = 0; i < Math.floor(rnd() * 5); i++) {
    const from = keys[Math.floor(rnd() * keys.length)]!;
    const to = keys[Math.floor(rnd() * keys.length)]!;
    const kind = KINDS[Math.floor(rnd() * KINDS.length)]!;
    if (from !== to) relations.push({ from, to, kind, role: personRoleOf(kind) });
  }
  const decisions: RelevanceDecision[] = [];
  const seen = new Set<string>();
  for (const r of relations) {
    const id = JSON.stringify([r.from, r.to, r.kind]);
    if (seen.has(id)) continue;
    seen.add(id);
    const d = value(
      decide(
        r,
        'nicht-relevant',
        undefined,
        TODAY,
        rnd() < 0.5 ? 'kein Bezug' : undefined,
        people,
        undefined,
        true,
        relations,
      ),
    );
    decisions.push(d);
  }
  const rules: KindRule[] = [];
  if (rnd() < 0.5) {
    const k = makeRule('Nachbar', TODAY, 'kein Bezug', false);
    if (k.ok) rules.push(k.value);
  }
  let acknowledged: ReturnType<typeof acknowledgeMany> | null = null;
  if (rules.length > 0 && relations.length > 0)
    acknowledged = acknowledgeMany(relations, relations, TODAY, 'erste Prüfung', rules);
  s.decisions = {
    decisions,
    rules,
    acknowledged: acknowledged?.ok ? acknowledged.value.acknowledged : [],
    acknowledgeLogs:
      acknowledged?.ok && acknowledged.value.log.count > 0
        ? value(appendAcknowledgeLog([], acknowledged.value.log))
        : [],
  };
  const logs: AuditLogEntry[] = [];
  for (let i = 0; i < Math.floor(rnd() * 5); i++) {
    logs.push({
      at: day(rnd),
      kind: 'import',
      text: `Import ${i}: ${Math.floor(rnd() * 100)} Mandate`,
      ...(rnd() < 0.5 && { data: { count: i, ok: true, note: 'x', none: null } }),
    });
  }
  s.logs = logs;
  const kinds = ['ungueltig', 'verschwunden', 'doppelt', 'nicht-gelesen'] as const;
  s.issues = Array.from({ length: Math.floor(rnd() * 4) }, (_, i) => {
    const since = day(rnd);
    return {
      id: String(20000 + i),
      kind: kinds[Math.floor(rnd() * kinds.length)]!,
      since,
      lastSeen: since,
      text: `Befund ${i}`,
    };
  });
  return s;
}

/** The generation the stored pointer names (0 when there is none or it cannot be read): what a caller that loaded just now would pass. */
export async function currentGeneration(store: DocumentStore): Promise<number> {
  try {
    const t = await store.get('state/current');
    if (t === null) return 0;
    const g = (JSON.parse(t) as { current?: { generation?: unknown } }).current?.generation;
    return typeof g === 'number' ? g : 0;
  } catch {
    return 0;
  }
}

/**
 * `saveState` for tests that are not about concurrency: the caller "just loaded", so `expectedGeneration` is the stored one.
 * (Production code passes `state.generation` of its own load; there is no default any more.)
 */
export async function saveNow(
  store: DocumentStore,
  state: AppState,
  options: Partial<SaveOptions> = {},
) {
  return saveState(store, state, {
    expectedGeneration: await currentGeneration(store),
    ...options,
  });
}
