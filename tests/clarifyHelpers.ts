import {
  companyKeyOf,
  emptyAppState,
  personKeyOf,
  personRoleOf,
  type AppState,
  type ClarificationSnapshot,
  type PartyIdentity,
  type PartyKey,
  type Relation,
} from '../src/logic/index.ts';
import { TODAY } from './storeHelpers.ts';

/** Invented people and companies with their keys. */
export interface Party {
  key: PartyKey;
  id: PartyIdentity;
}
export const person = (surname: string, firstname: string, birth: string | null = null): Party => {
  const id: PartyIdentity = { surname, firstname, birth };
  return { key: personKeyOf({ surname, firstname, birth, mandateId: 'm' }), id };
};
export const company = (name: string, legalForm: string | null = 'gmbh'): Party => {
  const id: PartyIdentity = { kind: 'gesellschaft', name, legalForm, registerNumber: null };
  return { key: companyKeyOf({ name, legalForm, registerNumber: null }), id };
};
export const rel = (from: Party | string, to: Party | string, kind: string): Relation => {
  const k = (x: Party | string) => (typeof x === 'string' ? x : x.key);
  return { from: k(from), to: k(to), kind, role: personRoleOf(kind) };
};

export function snapshotWith(
  parties: readonly Party[],
  relations: readonly Relation[],
  over: Partial<ClarificationSnapshot> = {},
): ClarificationSnapshot {
  const map = Object.create(null) as Record<string, PartyIdentity>;
  for (const p of parties) map[p.key] = p.id;
  return {
    importedOn: TODAY,
    source: 'csv',
    parties: map,
    mandateParties: Object.create(null) as Record<string, PartyKey>,
    pendingMandateParties: Object.create(null) as Record<string, PartyKey>,
    relations: [...relations],
    ambiguous: [],
    legalFormQuestions: [],
    unscreened: [],
    dropped: [],
    ...over,
  };
}

export const stateWith = (
  snapshot: ClarificationSnapshot | null,
  over: Partial<AppState> = {},
): AppState => ({
  ...emptyAppState(TODAY),
  clarification: snapshot,
  ...over,
});

/** The Holding scenario of the browser test: a mandate (company), a husband, wife, son and a Prokurist. */
export function holding() {
  const mandate = company('Muster Holding GmbH');
  const max = person('Beispiel', 'Max', '1970-03-04');
  const erika = person('Beispiel', 'Erika', '1972-08-15');
  const paul = person('Beispiel', 'Paul', '2001-05-05');
  const hans = person('Muster', 'Hans', '1965-01-01');
  const parties = [mandate, max, erika, paul, hans];
  const relations = [
    rel(max, mandate, 'Gesellschafter'),
    rel(erika, max, 'Ehemann'),
    rel(paul, max, 'Sohn'),
    rel(hans, mandate, 'Prokurist'),
  ];
  const snapshot = snapshotWith(parties, relations, {
    mandateParties: Object.assign(Object.create(null) as Record<string, PartyKey>, {
      '10001': mandate.key,
    }),
  });
  return { mandate, max, erika, paul, hans, parties, relations, snapshot };
}
