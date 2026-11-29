import { LEGAL_FORMS } from './config.ts';
import { applyImport, previewImport, type ImportPreview } from './importCsv.ts';
import type { AppData, LogEntry, Mandate, Person, PersonRole, Reason } from './model.ts';
import { checkMandate } from './rules.ts';
import { isDateKey } from './time.ts';

/**
 * DATEV import, mapping half (pure, UI-free). Input is what `datevClient.fetchAll` collected through the
 * worker (interface v1, docs/uebergabe-datev.md). The field names follow docs/datev-stammdaten.md. Where
 * the docs leave a shape open, the interfaces below state the ASSUMED DATEVconnect shape; every such
 * place is marked UNVERIFIED against the live API (the official OpenAPI description is not reachable yet).
 */

// ---------------------------------------------------------------------------------------------
// Assumed DATEVconnect shapes (UNVERIFIED unless the docs name the field)
// ---------------------------------------------------------------------------------------------

/** `clients` list entry. Field names from datev-stammdaten.md; value types are assumed. */
export interface DatevClient {
  number?: string | number;
  name?: string;
  /** 'active' | 'inactive' (documented). */
  status?: string;
  client_since?: string | null;
  /** Real date; empty = running (documented). */
  client_to?: string | null;
  natural_person_id?: string | null;
  legal_person_id?: string | null;
  /** Last change (documented as `timestamp`); assumed ISO 8601 string, UNVERIFIED format. */
  timestamp?: string;
}

/** `addressees/{id}?expand=*` (documented field names; types assumed). */
export interface DatevAddressee {
  id?: string;
  current_surname?: string;
  firstname?: string;
  current_legal_form_id?: string | number | null;
  /** Assumed 'YYYY-MM-DD' optionally followed by a time part, UNVERIFIED. */
  date_of_birth?: string | null;
  detail?: {
    place_of_birth?: string | null;
    country_of_birth?: string | null;
    /** Assumed to be a plain string (name or code), UNVERIFIED. */
    nationality?: string | null;
    date_of_death?: string | null;
  } | null;
  timestamp?: string;
}

/**
 * `relationships` entry. The doc names the filter fields and the type fields; their VALUES
 * ('natural_person' / 'legal_person') are assumed, UNVERIFIED: any string containing "natural"
 * counts as a natural person.
 */
export interface DatevRelationship {
  id?: string | number;
  type_id?: string | number;
  name?: string;
  abbreviation?: string;
  has_addressee_id?: string;
  is_addressee_id?: string;
  has_addressee_type?: string;
  is_addressee_type?: string;
  timestamp?: string;
}

/** `legal-forms` catalog entry; `id` + a name and/or abbreviation assumed, UNVERIFIED. */
export interface DatevLegalForm {
  id?: string | number;
  name?: string;
  abbreviation?: string;
}

/** `relationship-types` catalog entry (documented: name, abbreviation, id). */
export interface DatevRelationshipType {
  id?: string | number;
  name?: string;
  abbreviation?: string;
}

/** One thing that needs a human's eye. */
export interface DatevProblem {
  where: string;
  reason: Reason;
  detail: string;
}

/** A problem found while fetching; `addresseeId` ties it to the affected data. */
export interface FetchProblem extends DatevProblem {
  addresseeId?: string;
  /** The addressee was fetched without `expand` (406): data is incomplete. */
  incomplete?: boolean;
}

/** Everything one fetch collected (raw DATEV objects plus the problems met on the way). */
export interface DatevFetch {
  /** ISO time of the fetch (the "Stand" of the DATEV fields). */
  fetchedAt: string;
  /** true = the whole client list was fetched, so absent mandates can be flagged missing. */
  complete: boolean;
  clients: DatevClient[];
  addressees: Record<string, DatevAddressee>;
  relationships: DatevRelationship[];
  legalForms: DatevLegalForm[];
  relationshipTypes: DatevRelationshipType[];
  /** Fetched but not used so far; kept for later (country names). */
  countryCodes: unknown[];
  /** Addressees fetched WITHOUT `expand` after 406 (no identity/birth place/nationality data). */
  incompleteAddressees: string[];
  problems: FetchProblem[];
}

// ---------------------------------------------------------------------------------------------
// Mapping tables (data, not code)
// ---------------------------------------------------------------------------------------------

/** Lower case, umlauts transliterated, everything but letters/digits removed. */
export function normDatev(s: string): string {
  return s
    .toLowerCase()
    .replaceAll('ä', 'ae')
    .replaceAll('ö', 'oe')
    .replaceAll('ü', 'ue')
    .replaceAll('ß', 'ss')
    .replace(/[^a-z0-9]/g, '');
}

/**
 * DATEV legal-form name or abbreviation (normalised by `normDatev`) -> key of `LEGAL_FORMS`.
 * A key of the form `id:<DATEV id>` maps a catalog id directly (none known yet). The names are assumed
 * catalog texts, UNVERIFIED; anything not listed is reported ('unknown-legal-form'), never guessed.
 */
export const DATEV_LEGAL_FORM_MAP: Readonly<Record<string, string>> = {
  gmbh: 'gmbh',
  gesellschaftmitbeschraenkterhaftung: 'gmbh',
  ug: 'ug',
  ughaftungsbeschraenkt: 'ug',
  unternehmergesellschafthaftungsbeschraenkt: 'ug',
  ag: 'ag',
  aktiengesellschaft: 'ag',
  kg: 'kg',
  kommanditgesellschaft: 'kg',
  gmbhcokg: 'kg', // a KG in law; its general partner is the GmbH
  ohg: 'ohg',
  offenehandelsgesellschaft: 'ohg',
  ek: 'ek',
  ekfr: 'ek',
  eingetragenerkaufmann: 'ek',
  eingetragenekauffrau: 'ek',
  einzelunternehmen: 'einzelunternehmen',
  einzelunternehmer: 'einzelunternehmen',
  partg: 'partg',
  partnerschaftsgesellschaft: 'partg',
  partgmbb: 'partg',
  gbr: 'gbr',
  gesellschaftbuergerlichenrechts: 'gbr',
  egbr: 'egbr',
  eingetragenegesellschaftbuergerlichenrechts: 'egbr',
  verein: 'verein',
  ev: 'verein',
  eingetragenerverein: 'verein',
  stiftung: 'stiftung',
  natuerlichepersonen: 'natuerliche-person',
  natuerlicheperson: 'natuerliche-person',
};

/** Legal form of a client whose addressee is a natural person without a legal-form id. */
export const DATEV_NATURAL_PERSON_FORM = 'natuerliche-person';

/**
 * DATEV role (relationship `name` or `abbreviation`, normalised) -> gwg role. Names/abbreviations from the
 * role catalog in datev-stammdaten.md. 'Geschäftsführer' stands as "Gesetzlicher Vertreter des Unternehmens".
 */
export const DATEV_ROLE_MAP: Readonly<Record<string, PersonRole>> = {
  wirtschaftlichberechtigter: 'wirtschaftlich-berechtigter',
  wb: 'wirtschaftlich-berechtigter',
  gesellschafter: 'gesellschafter',
  ges: 'gesellschafter',
  gesetzlichervertreterdesunternehmens: 'gesetzlicher-vertreter',
  gesetzlichervertreterderperson: 'gesetzlicher-vertreter',
  gesetzlichervertreterdesunternehmensderperson: 'gesetzlicher-vertreter',
  gv: 'gesetzlicher-vertreter',
  betriebsinhaber: 'inhaber',
  bti: 'inhaber',
};

/** Catalog roles that are no GwG role: skipped silently (everything else unknown is reported). */
export const DATEV_IGNORED_ROLES: ReadonlySet<string> = new Set([
  'ehefraulebenspartner',
  'eheaehnlicherlebenspartner',
  'kind',
  'betriebsstaette',
  'empfangsbevollmaechtigter',
  'vertretungsbevollmaechtigter',
  'mitwirkungsbevollmaechtigter',
  'vermoegensverwalter',
  'rechtsanwalt',
  'parteikraftamtes',
  'ansprechpartner',
]);

// ---------------------------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------------------------

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

/** 'YYYY-MM-DD' (a time part is cut off) -> key; '' -> null; invalid -> undefined. */
function dateOf(v: unknown): string | null | undefined {
  const s = str(v);
  if (s === '') return null;
  const day = s.slice(0, 10);
  return isDateKey(day) ? day : undefined;
}

export function isNaturalType(t: string | undefined): boolean {
  return typeof t === 'string' && /natural/i.test(t);
}

function legalFormOf(
  addr: DatevAddressee,
  isNatural: boolean,
  catalog: readonly DatevLegalForm[],
): string | null {
  const id = addr.current_legal_form_id;
  if (id === undefined || id === null || id === '')
    return isNatural ? DATEV_NATURAL_PERSON_FORM : null;
  const direct = DATEV_LEGAL_FORM_MAP[`id:${String(id)}`];
  if (direct) return direct;
  const entry = catalog.find((f) => f.id !== undefined && String(f.id) === String(id));
  if (!entry) return null;
  for (const text of [entry.name, entry.abbreviation]) {
    const key = text ? DATEV_LEGAL_FORM_MAP[normDatev(text)] : undefined;
    if (key && LEGAL_FORMS.some((f) => f.key === key)) return key;
  }
  return null;
}

function roleNameOf(r: DatevRelationship, types: readonly DatevRelationshipType[]): string[] {
  const names = [r.name, r.abbreviation];
  const t = types.find((x) => x.id !== undefined && String(x.id) === String(r.type_id));
  if (t) names.push(t.name, t.abbreviation);
  return names.filter((n): n is string => typeof n === 'string' && n !== '').map(normDatev);
}

// ---------------------------------------------------------------------------------------------
// Mapping
// ---------------------------------------------------------------------------------------------

export interface DatevMapped {
  /** Mapped mandates (skipped-unchanged and failed ones are not in here). */
  mandates: Mandate[];
  persons: Person[];
  problems: DatevProblem[];
  /** Every client number DATEV listed (also skipped/failed ones): the rest of the data is "missing". */
  seenIds: string[];
  /** Mandates left out because nothing changed since `since`. */
  skipped: number;
  /** Mandates whose fetch was partial: their persons must not be flagged missing. */
  incompleteIds: string[];
  complete: boolean;
}

export interface MapOptions {
  /** Previous fetch time (ISO); objects whose `timestamp` is not newer are skipped. */
  since?: string;
}

/**
 * DATEV objects -> mandates and persons. Tool-maintained mandate fields stay at their empty values
 * (idStatus 'leer', no group, no PEP, no dates) so the CSV merge rule keeps what is stored.
 * Unknown legal form or role is never guessed; it ends up in `problems`.
 */
export function mapDatev(data: DatevFetch, opts: MapOptions = {}): DatevMapped {
  const out: DatevMapped = {
    mandates: [],
    persons: [],
    problems: data.problems.map(({ where, reason, detail }) => ({ where, reason, detail })),
    seenIds: [],
    skipped: 0,
    incompleteIds: [],
    complete: data.complete,
  };
  const problem = (where: string, reason: Reason, detail: string): void => {
    out.problems.push({ where, reason, detail });
  };
  const numbers = new Set<string>();

  for (const client of data.clients) {
    const number = typeof client.number === 'number' ? String(client.number) : str(client.number);
    const where = `client:${number || '?'}`;
    if (number === '') {
      problem(where, 'bad-id', 'client without number');
      continue;
    }
    if (numbers.has(number)) {
      problem(where, 'bad-id', `duplicate client number "${number}" in DATEV list`);
      continue;
    }
    numbers.add(number);
    out.seenIds.push(number);

    const natural = str(client.natural_person_id);
    const addrId = natural || str(client.legal_person_id);
    const addr = addrId === '' ? undefined : data.addressees[addrId];
    if (!addr) {
      out.incompleteIds.push(number);
      problem(
        where,
        'bad-id',
        addrId === '' ? 'client has no addressee id' : 'addressee not fetched',
      );
      continue;
    }

    // Relationships touching this mandate's addressee (both filters may deliver one twice).
    const rels = new Map<string, DatevRelationship>();
    for (const r of data.relationships) {
      if (r.has_addressee_id !== addrId && r.is_addressee_id !== addrId) continue;
      rels.set(
        r.id !== undefined
          ? String(r.id)
          : `${r.has_addressee_id}|${r.is_addressee_id}|${r.type_id}|${r.name}`,
        r,
      );
    }
    const counterpartOf = (r: DatevRelationship): { id: string; type: string | undefined } =>
      r.has_addressee_id === addrId
        ? { id: str(r.is_addressee_id), type: r.is_addressee_type }
        : { id: str(r.has_addressee_id), type: r.has_addressee_type };

    if (opts.since !== undefined) {
      const stamps = [client.timestamp, addr.timestamp];
      for (const r of rels.values()) {
        stamps.push(r.timestamp, data.addressees[counterpartOf(r).id]?.timestamp);
      }
      // ISO strings compare chronologically; one missing stamp counts as "changed".
      if (stamps.every((t) => typeof t === 'string' && t <= (opts.since ?? ''))) {
        out.skipped++;
        continue;
      }
    }

    // Mandate
    const form = legalFormOf(addr, natural !== '', data.legalForms);
    if (form === null) {
      problem(
        where,
        'unknown-legal-form',
        `DATEV legal form id "${String(addr.current_legal_form_id ?? '')}" has no mapping`,
      );
      continue;
    }
    const ended = dateOf(client.client_to);
    if (ended === undefined)
      problem(
        where,
        'bad-date',
        `client_to "${str(client.client_to)}" is not a date; read as running`,
      );
    const endedOn = ended ?? null;
    const statusActive = str(client.status) === 'active';
    if (statusActive && endedOn !== null) {
      problem(where, 'bad-end', 'status active but client_to set; treated as ended');
    } else if (!statusActive && endedOn === null) {
      problem(where, 'bad-end', 'status not active but no client_to; retention clock cannot start');
    }
    const m: Mandate = {
      id: number,
      name: str(client.name),
      legalForm: form,
      active: statusActive && endedOn === null,
      idStatus: 'leer',
      riskGroupId: null,
      riskReason: '',
      isPep: false,
      firstRequestOn: null,
      lastCheckOn: null,
      endedOn,
    };
    const checked = checkMandate(m);
    if (!checked.ok) {
      problem(where, checked.reason, 'mandate failed checkMandate');
      continue;
    }
    out.mandates.push(m);

    // Persons
    let n = 0;
    const seen = new Set<string>();
    const add = (addressee: DatevAddressee, addressId: string, role: PersonRole): void => {
      const lastName = str(addressee.current_surname);
      const personWhere = `person:${number}/${addressId}`;
      if (lastName === '') {
        problem(personWhere, 'bad-person', 'person without surname');
        return;
      }
      const key = `${addressId}|${role}`;
      if (seen.has(key)) return;
      seen.add(key);
      const birth = dateOf(addressee.date_of_birth);
      if (birth === undefined)
        problem(
          personWhere,
          'bad-date',
          `date_of_birth "${str(addressee.date_of_birth)}" is not a date`,
        );
      if (data.incompleteAddressees.includes(addressId)) {
        problem(personWhere, 'bad-person', 'unvollständig abgerufen (without identity data)');
      }
      out.persons.push({
        id: `${number}-${++n}`,
        mandateId: number,
        role,
        lastName,
        firstName: str(addressee.firstname),
        birth: birth ?? null,
        birthPlace: str(addressee.detail?.place_of_birth),
        nationality: str(addressee.detail?.nationality),
      });
    };

    for (const r of rels.values()) {
      const names = roleNameOf(r, data.relationshipTypes);
      const label = r.name ?? r.abbreviation ?? String(r.type_id ?? '?');
      if (names.some((x) => DATEV_IGNORED_ROLES.has(x))) continue;
      const role = names.map((x) => DATEV_ROLE_MAP[x]).find((x) => x !== undefined);
      const c = counterpartOf(r);
      if (!role) {
        problem(
          `relationship:${number}/${c.id}`,
          'bad-person',
          `unknown DATEV role "${label}"; not mapped`,
        );
        continue;
      }
      if (c.type !== undefined && !isNaturalType(c.type)) {
        problem(
          `relationship:${number}/${c.id}`,
          'bad-person',
          `role "${label}" held by a legal person; not mapped (persons are natural persons)`,
        );
        continue;
      }
      const other = data.addressees[c.id];
      if (!other) {
        if (!out.incompleteIds.includes(number)) out.incompleteIds.push(number);
        problem(`person:${number}/${c.id}`, 'bad-person', 'addressee not fetched');
        continue;
      }
      add(other, c.id, role);
    }
    // A natural person as client is her own owner.
    if (natural !== '') add(addr, natural, 'inhaber');
    // A failed relationship fetch of the mandate's own addressee leaves its person list incomplete.
    if (
      data.problems.some((p) => p.addresseeId === addrId && p.where.startsWith('relationships:')) &&
      !out.incompleteIds.includes(number)
    ) {
      out.incompleteIds.push(number);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Preview and apply (reuse of the CSV merge)
// ---------------------------------------------------------------------------------------------

export interface DatevPreview extends ImportPreview {
  /** Stored mandates that are back in DATEV after having been flagged missing. */
  reappeared: Mandate[];
}

function lastDatevKind(log: readonly LogEntry[], id: string): string | null {
  for (let i = log.length - 1; i >= 0; i--) {
    const e = log[i];
    if (e && e.mandateId === id && (e.kind === 'datev-missing' || e.kind === 'datev-back'))
      return e.kind;
  }
  return null;
}

/**
 * Feeds the mapped DATEV data through `previewImport`. Corrections on top of the CSV rules:
 * the tool-maintained idStatus/lastCheckOn of stored mandates are carried over (DATEV does not know them);
 * "missing" counts only clients DATEV did not list at all (not skipped/failed ones) and only after a
 * complete fetch; persons of mandates fetched only partly are not flagged missing.
 */
export function previewDatev(current: AppData, mapped: DatevMapped): DatevPreview {
  const stored = new Map(current.mandates.map((m) => [m.id, m]));
  const mandates = mapped.mandates.map((m) => {
    const s = stored.get(m.id);
    return s ? { ...m, idStatus: s.idStatus, lastCheckOn: s.lastCheckOn } : m;
  });
  const base = previewImport(current, mandates, mapped.persons);
  const seen = new Set(mapped.seenIds);
  const incomplete = new Set(mapped.incompleteIds);
  return {
    ...base,
    missing: mapped.complete ? current.mandates.filter((m) => !seen.has(m.id)) : [],
    missingPersons: base.missingPersons.filter((p) => !incomplete.has(p.mandateId)),
    reappeared: current.mandates.filter(
      (m) => seen.has(m.id) && lastDatevKind(current.log, m.id) === 'datev-missing',
    ),
  };
}

/**
 * Applies the preview (new and changed rows only) and writes the "missing"/"back" marks into the change
 * log: one entry per mandate when its state flips. Nothing is ever deleted.
 */
export function applyDatevImport(current: AppData, preview: DatevPreview, nowIso: string): AppData {
  const applied = applyImport(current, preview, nowIso);
  const last = applied.log[applied.log.length - 1];
  const log = applied.log.slice(0, -1);
  if (last)
    log.push({ ...last, kind: 'import', text: last.text.replace(/^CSV import/, 'DATEV import') });
  for (const m of preview.missing) {
    if (lastDatevKind(current.log, m.id) === 'datev-missing') continue;
    log.push({
      at: nowIso,
      mandateId: m.id,
      kind: 'datev-missing',
      text: 'Nicht mehr in DATEV vorhanden (nur markiert, nicht gelöscht)',
    });
  }
  for (const m of preview.reappeared) {
    log.push({
      at: nowIso,
      mandateId: m.id,
      kind: 'datev-back',
      text: 'Wieder in DATEV vorhanden',
    });
  }
  return { ...applied, log };
}
