import type {
  IdStatus,
  LegalForm,
  Mandate,
  Person,
  PersonRole,
  RiskClass,
  RiskGroup,
} from './model.ts';

/**
 * Every number and table the rules read. Adding a case = adding data here.
 *
 * SOURCE STATUS: the structure (three risk classes, risk-based review) follows the GwG. The concrete
 * numbers below are a starting proposal, NOT law: the statute names no month counts, dunning days or
 * similarity thresholds. Each firm fixes them in its own risk analysis; see docs/data-model.html.
 */

/** Months until the next periodic review, per risk class. */
export const REVIEW_INTERVAL_MONTHS: Record<RiskClass, number> = {
  niedrig: 36,
  normal: 24,
  hoch: 12,
};

/** Dunning ladder for an incomplete identification: days after the first request. */
export const DUNNING_STEPS = [
  { day: 14, stage: 'erinnerung' },
  { day: 28, stage: 'androhung' },
  { day: 42, stage: 'eskalation' },
] as const;

export type DunningStage = 'keine' | (typeof DUNNING_STEPS)[number]['stage'];

/**
 * Window (days) in which the lists and the task list call a review date or a retention date "due soon" (`fällig`): from this many days
 * before the date up to the day itself. A DISPLAY proposal of the firm's process, not a rule of the statute and not part of the audit
 * exception lists (those only know "overdue").
 */
export const DUE_SOON_DAYS = 30;

/** Years kept after the end of the calendar year in which the mandate ended. */
export const RETENTION_YEARS = 5;

/** Days until the re-check after a discrepancy report to the transparency register. */
export const DISCREPANCY_RECHECK_DAYS = 60;

/** Name similarity thresholds of the sanctions screening (0..1). */
export const SANCTION_THRESHOLDS = { possible: 0.85, strong: 0.9 } as const;

/** A list birth date marked "circa" (EU: `circa="true"`, own formats: a leading `~`, e.g. `~1958`) is approximate: a difference of up to this many YEARS does not clear a name match (yellow, never green by the year). STARTING PROPOSAL of the tool, not law. */
export const CIRCA_TOLERANCE_YEARS = 2;
/** Initials rule of `nameSimilarity` (round 34 audit): when one name has initials ('J.', 'A.') and the first letter fits a word of the other name, every remaining word (the surname) needs at least this word similarity; the name then counts as at least `SANCTION_THRESHOLDS.possible` (yellow, never red by the name alone). STARTING PROPOSAL. */
export const INITIALS_SURNAME_RATIO = 0.9;

/**
 * Partial-name rule (round 35, decision Tobias 2026-12-01, alarm flood): when every word of the shorter name has an equal word or a CLOSE partner in the
 * longer name, the pair counts as at least `SANCTION_THRESHOLDS.possible`. A word is close when its similarity is at least this value (before round 35:
 * 0.66, which let 'Sandra Groß' hit the acronym 'SATRA' and made 28 % of the persons and 60 % of the companies yellow against the real EU list).
 * 0.8 = one edit in a word of five or more letters ('Putn' ~ 'Putin', 'Smith' ~ 'Smyth'). Known limit: a typo in a word of four letters or fewer, or
 * two typos, is no longer found through the partial-name rule when the other name has more words. STARTING PROPOSAL, not law.
 */
export const CONTAINMENT_FUZZY_RATIO = 0.8;
/**
 * WEAK HIT (round 35): a yellow hit that rests only on ONE list word of at most this many letters that is not equal but only close to a word of the party
 * ('Marie-Luise Huber' ~ 'Marine'). It stays a hit and must be decided; it is only ranked after the normal hits and can be filtered. STARTING PROPOSAL.
 */
export const WEAK_SINGLE_WORD_MAX_LENGTH = 6;
/**
 * Weak company words (round 35): generic branch and form words that must never carry a company hit alone ('Immobilienverwaltung', 'Projekt', 'Energie',
 * 'Holding', ...). A company hit whose partial-name match consists only of such words (after the legal-form words are removed) is a WEAK hit (ranked last,
 * filterable, still open). Compared after `normalizeName` as whole words. STARTING PROPOSAL, not law and not complete; the firm's own list belongs in the risk analysis.
 */
export const WEAK_COMPANY_WORDS: readonly string[] = [
  'immobilien',
  'immobilienverwaltung',
  'verwaltung',
  'verwaltungs',
  'beteiligung',
  'beteiligungs',
  'beteiligungen',
  'vermoegensverwaltung',
  'vermoegens',
  'projekt',
  'projekte',
  'projektentwicklung',
  'entwicklung',
  'energie',
  'energy',
  'holding',
  'holdings',
  'consulting',
  'beratung',
  'steuerberatung',
  'handel',
  'handels',
  'trading',
  'trade',
  'bau',
  'service',
  'services',
  'dienstleistungen',
  'group',
  'gruppe',
  'international',
  'invest',
  'investment',
  'investments',
  'management',
  'systems',
  'system',
  'solutions',
  'technik',
  'technologie',
  'technologies',
  'technology',
  'logistik',
  'logistics',
  'transport',
  'finanz',
  'finance',
  'capital',
  'partner',
  'partners',
  'industrie',
  'industries',
  'development',
  'global',
  'media',
  'medien',
  'software',
];

/** Longest raw name (characters) and most words nameSimilarity compares; beyond that it returns NaN (not comparable, yellow) instead of computing: guards against quadratic run time. */
export const MAX_NAME_LENGTH = 200;
export const MAX_NAME_TOKENS = 20;

/** Legal forms and the review type each one gets. A plain GbR is a company (type C: representatives and beneficial owners are identified) but has no register entry, so no register lookup (Tobias 2026-11-23, to be confirmed with the chamber). eG, SE, GmbH & Co. KG and the non-registered association were added by decision of Tobias 2026-11-29; the non-registered association is classed like the plain GbR (type C, no register lookup). 'Stille Gesellschaft' (a silent partnership, an internal company without register entry) is classed the same way: PROPOSAL by decision of Tobias 2026-11-29, his confirmation of the classification is still open. */
export const LEGAL_FORMS: readonly LegalForm[] = [
  { key: 'natuerliche-person', label: 'Natürliche Person', checkType: 'A', registerLookup: false },
  {
    key: 'einzelunternehmen',
    label: 'Einzelunternehmen (nicht eingetragen)',
    checkType: 'A',
    registerLookup: false,
  },
  { key: 'ek', label: 'Eingetragener Kaufmann (e. K.)', checkType: 'B', registerLookup: true },
  { key: 'gmbh', label: 'GmbH', checkType: 'C', registerLookup: true },
  { key: 'ug', label: 'UG (haftungsbeschränkt)', checkType: 'C', registerLookup: true },
  { key: 'ag', label: 'AG', checkType: 'C', registerLookup: true },
  { key: 'kg', label: 'KG', checkType: 'C', registerLookup: true },
  { key: 'ohg', label: 'OHG', checkType: 'C', registerLookup: true },
  { key: 'partg', label: 'Partnerschaftsgesellschaft', checkType: 'C', registerLookup: true },
  { key: 'egbr', label: 'Eingetragene GbR (eGbR)', checkType: 'C', registerLookup: true },
  { key: 'gbr', label: 'GbR (nicht eingetragen)', checkType: 'C', registerLookup: false },
  { key: 'verein', label: 'Verein', checkType: 'C', registerLookup: true },
  { key: 'stiftung', label: 'Stiftung', checkType: 'C', registerLookup: true },
  { key: 'eg', label: 'eG (Genossenschaft)', checkType: 'C', registerLookup: true },
  { key: 'se', label: 'SE (Europäische Gesellschaft)', checkType: 'C', registerLookup: true },
  { key: 'gmbh-co-kg', label: 'GmbH & Co. KG', checkType: 'C', registerLookup: true },
  {
    key: 'nicht-eingetragener-verein',
    label: 'Nicht eingetragener Verein',
    checkType: 'C',
    registerLookup: false,
  },
  // Internal company without register entry, classed like the plain GbR (proposal of 2026-11-29, CONFIRMED by Tobias 2026-12-01).
  {
    key: 'stille-gesellschaft',
    label: 'Stille Gesellschaft',
    checkType: 'C',
    registerLookup: false,
  },
];

/**
 * Starting risk groups. A PROPOSAL, not law and not a statement of what a risk group of a firm must be: the firm edits, renames,
 * re-classes and removes them (`editRiskGroups`, `edit.ts`); a stored state carries its own list.
 */
export const DEFAULT_RISK_GROUPS: readonly RiskGroup[] = [
  { id: 'N-01', name: 'Arbeitnehmer und Rentner ohne weitere Einkünfte', riskClass: 'niedrig' },
  { id: 'N-02', name: 'Private Vermietung und Verpachtung im Inland', riskClass: 'niedrig' },
  {
    id: 'N-03',
    name: 'Langjährige örtliche Bestandsmandate ohne Bargeld/Ausland',
    riskClass: 'niedrig',
  },
  {
    id: 'M-01',
    name: 'Handwerk, Dienstleistung, Handel (Inland, einfache Struktur)',
    riskClass: 'normal',
  },
  { id: 'M-02', name: 'Freiberufler und Heilberufe', riskClass: 'normal' },
  { id: 'H-01', name: 'Bargeldintensive Betriebe', riskClass: 'hoch' },
  { id: 'H-02', name: 'Komplexe oder verschachtelte Beteiligungsstruktur', riskClass: 'hoch' },
  { id: 'H-03', name: 'Bezug zu Hochrisikoländern', riskClass: 'hoch' },
  { id: 'H-04', name: 'Politisch exponierte Person (PEP)', riskClass: 'hoch' },
  { id: 'H-05', name: 'Bau- und Immobilienbranche', riskClass: 'hoch' },
];

/**
 * Import limits. An import over a limit is refused with the code `too-large` (never cut off silently, never a crash).
 * Starting values, not law.
 */
export const MAX_IMPORT_CHARS = 20_000_000;
/**
 * Largest import FILE in bytes, checked before the file is read (UI). A file of more than 3 bytes per allowed character cannot
 * hold fewer than `MAX_IMPORT_CHARS` characters in ANY supported encoding (UTF-8: at most 3 bytes per UTF-16 unit, 4 bytes
 * make 2 units; Windows-1252: 1 byte per unit; UTF-16: 2 bytes per unit), so it is `too-large` for certain. Smaller files can
 * still be too large by characters; `importMandates` decides that.
 */
export const MAX_IMPORT_BYTES = MAX_IMPORT_CHARS * 3;
export const MAX_IMPORT_ROWS = 50_000;
export const MAX_IMPORT_PERSON_ROWS = 500_000;
export const MAX_IMPORT_COLUMNS = 100;
export const MAX_FIELD_LENGTH = 1000;

/** Column separators the CSV reader knows (semicolon is the German Excel default). */
export const IMPORT_SEPARATORS = [';', ',', '\t'] as const;
export type Separator = (typeof IMPORT_SEPARATORS)[number];

/**
 * Column name (case and surrounding blanks do not matter) -> field. Starting proposal until the real export
 * header is fixed; a firm passes its own table. Fields not mapped get the defaults of a fresh import
 * (idStatus 'leer', no risk group, no PEP, no dates): gwg keeps those itself.
 */
export const DEFAULT_MANDATE_COLUMNS: Readonly<Record<string, keyof Mandate>> = {
  Mandantennummer: 'id',
  Name: 'name',
  Rechtsform: 'legalForm',
  Status: 'active',
  Mandatsende: 'endedOn',
};

export const DEFAULT_PERSON_COLUMNS: Readonly<Record<string, keyof Person>> = {
  Mandantennummer: 'mandateId',
  Rolle: 'role',
  Name: 'surname',
  Vorname: 'firstname',
  Geburtsdatum: 'birth',
};

/**
 * Spellings of a legal form -> `LEGAL_FORMS` key (case, blanks and dots are ignored when comparing). The key
 * and the label of every legal form count as spellings too. A text not found here is NOT guessed: the row is
 * rejected as 'unknown-legal-form'. Starting proposal; the legal classification stays with the firm.
 */
export const LEGAL_FORM_ALIASES: Readonly<Record<string, readonly string[]>> = {
  'natuerliche-person': ['Natürliche Person', 'Natuerliche Person'],
  einzelunternehmen: ['Einzelunternehmen', 'Einzelunternehmer', 'Einzelfirma'],
  ek: ['e.K.', 'eK', 'e. Kfm.', 'Eingetragener Kaufmann', 'Eingetragene Kauffrau'],
  gmbh: ['GmbH', 'Gesellschaft mit beschränkter Haftung'],
  ug: [
    'UG',
    'UG (haftungsbeschränkt)',
    'Unternehmergesellschaft',
    'Unternehmergesellschaft (haftungsbeschränkt)',
  ],
  ag: ['AG', 'Aktiengesellschaft'],
  kg: ['KG', 'Kommanditgesellschaft'],
  ohg: ['OHG', 'Offene Handelsgesellschaft'],
  partg: ['PartG', 'Partnerschaftsgesellschaft'],
  egbr: ['eGbR', 'Eingetragene GbR'],
  gbr: ['GbR', 'GbR (nicht eingetragen)', 'Gesellschaft bürgerlichen Rechts', 'BGB-Gesellschaft'],
  verein: ['Verein', 'e.V.', 'eV', 'Eingetragener Verein'],
  stiftung: ['Stiftung'],
  eg: ['eG', 'e.G.', 'Genossenschaft', 'Eingetragene Genossenschaft'],
  se: ['SE', 'Europäische Gesellschaft', 'Societas Europaea'],
  // 'UG & Co. KG' is its own spelling on the same form (a UG as general partner is treated like a GmbH & Co. KG).
  'gmbh-co-kg': ['GmbH & Co. KG', 'GmbH&Co.KG', 'GmbH u. Co. KG', 'GmbH und Co. KG', 'UG & Co. KG'],
  // 'e.V.' stays with 'verein': the 'n.e.V.' spelling differs after normalization ('nev' vs 'ev').
  'nicht-eingetragener-verein': [
    'Nicht eingetragener Verein',
    'Nichtrechtsfähiger Verein',
    'nicht rechtsfähiger Verein',
    'n.e.V.',
  ],
  // PROPOSAL like the legal form itself. No alias may hit a second form: 'GmbH & Still' differs from 'GmbH' and 'GmbH & Co. KG' after normalization.
  'stille-gesellschaft': [
    'Stille Gesellschaft',
    'Stille Beteiligung',
    'GmbH & Still',
    'Atypisch stille Gesellschaft',
  ],
};

/** The fixed role list and the spellings (DATEV names and abbreviations included) that map to each role. */
export const PERSON_ROLE_ALIASES: Readonly<Record<PersonRole, readonly string[]>> = {
  betriebsinhaber: ['Betriebsinhaber', 'BTI', 'Inhaber'],
  gesellschafter: ['Gesellschafter', 'GES'],
  'gesetzlicher-vertreter': [
    'Gesetzlicher Vertreter',
    'GV',
    'Geschäftsführer',
    'Gesetzlicher Vertreter des Unternehmens',
    'Gesetzlicher Vertreter der Person',
    'Gesetzlicher Vertreter des Unternehmens / der Person',
  ],
  'wirtschaftlich-berechtigter': [
    'Wirtschaftlich Berechtigter',
    'Wirtschaftlich Berechtigte',
    'WB',
  ],
};

/** Yes/no spellings for the status and PEP columns (compared in lower case). Anything else is rejected. */
export const IMPORT_BOOLEAN_ALIASES = {
  true: ['aktiv', 'active', 'ja', 'true', '1'],
  false: ['inaktiv', 'inactive', 'nein', 'false', '0'],
} as const;

/**
 * Worker interface v1 (docs/uebergabe-datev.md): ASSUMPTION, not measured. The value of
 * `has_addressee_type` / `is_addressee_type` that marks a natural person is not documented; any other value
 * is reported as 'not-natural-person' instead of being taken over.
 */
export const WORKER_NATURAL_PERSON_TYPES: readonly string[] = ['natural_person'];

/**
 * Legal forms whose mandate is treated as a PERSON (not a company) when the mandate itself becomes a party of the
 * clarification list (`ImportResult.parties`). SIMPLIFICATION: the person is named as the mandate is named (or by the
 * addressee's name when the worker delivers one); a sole proprietorship is kept apart from its owner only by what
 * DATEV delivers. Every other legal form (also 'ek') is a company.
 */
export const PERSON_LIKE_LEGAL_FORMS: readonly string[] = [
  'natuerliche-person',
  'einzelunternehmen',
];

/** Most example mandate numbers kept per legal-form question (`ImportResult.legalFormQuestions`); `count` stays exact. */
export const MAX_LEGAL_FORM_QUESTION_EXAMPLES = 20;

/** ASSUMPTION: a client that points to a natural person and has no legal form id gets this legal form. */
export const WORKER_NATURAL_PERSON_LEGAL_FORM = 'natuerliche-person';

/**
 * Relations clarification list (`relations.ts`). STARTING PROPOSAL, not law: role stems for which a rule
 * "this kind of relation is not relevant" (or a single "not relevant" decision) is only applied after an
 * explicit confirmation (`confirmed`), because such a person may be a partner, owner, representative or have
 * real influence. Compared after `normalizeName` (NFKC, umlauts, case) as a SUBSTRING of the normalized relation
 * text, also with the spaces removed ('Gesell schafter'). On top of this list `isCautionKind` also checks every
 * alias of the core roles (`PERSON_ROLE_ALIASES`); short terms and aliases (up to 3 letters, 'GV', 'GES', 'BTI', 'GF',
 * 'UBO') only as a whole word. Texts that map exactly to a core role never get a rule at all.
 */
export const RULE_CAUTION_KINDS: readonly string[] = [
  'Prokurist',
  'Prokura',
  'Handlungsbevollmächtigter',
  'Bevollmächtigter',
  'Vorstand',
  'Geschäftsführ',
  'Geschäftsleit',
  'Beirat',
  'Aufsichtsrat',
  'Verwaltungsrat',
  'Gesellschaft',
  'Gesellschaf',
  'Inhaber',
  'Berechtigt',
  'Wirtschaftlich',
  'Vertret',
  'Kommandit',
  'Komplement',
  'Treuhand',
  'Treuhänd',
  'Eigentümer',
  'Beteilig',
  'Anteil',
  'Bevollmächtig',
  // stems and abbreviations (audit 2026-11-29); up to 3 letters ('GF', 'UBO') only as a whole word
  'Beneficial',
  'UBO',
  'Teilhaber',
  'Mitunternehmer',
  'Treugeber',
  'Stifter',
  'Begünstigt',
  // DECISION: 'Partner' also catches 'Geschäftspartner' / 'Ansprechpartner'; that costs only a confirmation
  // (never a hidden relation), while a miss on 'Partner' (partnership) would hide a real owner.
  'Partner',
  'Gründer',
  'Aktionär',
  'Shareholder',
  'Director',
  'Owner',
  'Liquidator',
  'GF',
  'Gesch fuehr',
  'Geschäftsf',
  'Gesetzl',
  'Vorst',
  'Bevollm',
  'Gesellsch',
];

/** Limits of the decision file and of a decision (a file over a limit is refused or its entries rejected, never cut silently). */
export const MAX_DECISIONS = 100_000;
/** Longest decision file text (characters) `parseDecisions` reads: fits MAX_DECISIONS entries of up to about 10 dependsOn persons each (measured pretty-printed: 36 MB with 2, 42 MB with 4, 54 MB with 8 persons), plus the environment signatures of 'not relevant' decisions and `MAX_ACKNOWLEDGED` acknowledgements; more = 'too-large'. */
export const MAX_DECISION_FILE_CHARS = 80_000_000;
/** Most acknowledgements (`acknowledge`, rule hits confirmed for one environment) a decision file holds; more = 'too-large'. */
export const MAX_ACKNOWLEDGED = 50_000;
/** Most collective logs (`AcknowledgeLog` of `acknowledgeMany`) a decision file holds; more = 'too-large'. */
export const MAX_ACKNOWLEDGE_LOGS = 5_000;
export const MAX_KIND_RULES = 5_000;
export const MAX_KIND_LENGTH = 200;
export const MAX_DEPENDS_ON = 50;
export const MAX_PERSON_KEY_LENGTH = 500;
export const MAX_FINGERPRINT_LENGTH = 20_000;

/**
 * Longest chain of companies `naturalPersonsBehind` / `screeningTargets` follow (shareholder of a shareholder ...).
 * Starting proposal, not law; a longer chain is REPORTED (`truncated`), never cut silently.
 */
export const MAX_CHAIN_DEPTH = 10;

/**
 * Legal-form and generic company words that `companyNameSimilarity` removes before it compares the CORE name
 * ('Alpha Trading GmbH' and 'Alpha Trading LLC' have the same core). Compared after `normalizeName` as whole words.
 * STARTING PROPOSAL, not law and not complete: dotted spellings ('G.m.b.H.', 'S.A.') normalize to single letters and
 * are NOT recognized, transliteration between scripts is not done. 'holding' is deliberately NOT in the list (it is
 * part of a name: 'Muster Holding' must not collapse to 'Muster' on one side only).
 */
export const COMPANY_FORM_TOKENS: readonly string[] = [
  'gmbh',
  'ag',
  'kg',
  'ohg',
  'ug',
  'se',
  'mbh',
  'co',
  'kgaa',
  'ev',
  'llc',
  'ltd',
  'limited',
  'inc',
  'corp',
  'corporation',
  'plc',
  'sa',
  'sarl',
  'srl',
  'spa',
  'bv',
  'nv',
  'ab',
  'as',
  'oy',
  'oyj',
  'ooo',
  'zao',
  'oao',
  'ojsc',
  'pjsc',
  'jsc',
  'cjsc',
  'fze',
  'fzc',
  'llp',
  'lp',
  'company',
  'gesellschaft',
];

/**
 * Own legal forms (`legalforms.ts`, Tobias 2026-11-29): limits of the legal-form book. A request over a limit is
 * refused with a code, a file over a limit is refused or its entries rejected, never cut silently. Starting values, not law.
 */
export const MAX_CUSTOM_FORMS = 200;
/** Most spellings a form carries on top of the built-in table: own aliases plus added spellings (`addAlias`). */
export const MAX_ALIASES_PER_FORM = 50;
/** Longest alias and longest label of an own form (characters). */
export const MAX_ALIAS_LENGTH = 100;
/** Longest key of an own form (characters; the key syntax is a-z, 0-9 and single hyphens). */
export const MAX_FORM_KEY_LENGTH = 40;
/** Longest reason of an own form, a changed form or an added spelling (characters). */
export const MAX_FORM_REASON_LENGTH = 500;
/** Longest legal-form file text (characters) `parseLegalFormBook` reads; more = 'too-large'. */
export const MAX_LEGAL_FORM_FILE_CHARS = 10_000_000;

/* ---------------------------------------------------------------- storage (store.ts), starting proposals */

/** Longest key of the document store: the blob-name limit of `local-vault` (a-z 0-9 . _ : / -). */
export const MAX_STORE_KEY_LENGTH = 200;
/** Most mandates in a stored state or backup (same order of magnitude as one import). */
export const MAX_STATE_MANDATES = 50_000;
/** Most risk groups in a stored state. */
export const MAX_RISK_GROUPS = 200;
/** Most audit-log entries; a full log refuses new entries (`too-large`), it never drops old ones. */
export const MAX_AUDIT_LOG = 100_000;
/** Longest text of an audit-log entry (characters). */
export const MAX_AUDIT_LOG_TEXT = 300;
/** Longest string value in the `data` of an audit-log entry (characters), except the field `json`. */
export const MAX_AUDIT_LOG_DATA_TEXT = 200;
/** Longest `json` field (a record of another module, canonically serialized) in the `data` of an entry (characters). */
export const MAX_AUDIT_LOG_JSON = 20_000;
/** Most fields in the optional `data` of an audit-log entry. */
export const MAX_AUDIT_LOG_DATA_KEYS = 20;
/**
 * Most characters of the whole audit log (sum of the serialized entries). Far below `MAX_STATE_PART_CHARS`, so a full log
 * never blocks saving the state: `appendAuditLog` refuses first, `rotateAuditLog` moves the oldest entries to an archive.
 */
export const MAX_AUDIT_LOG_CHARS = 20_000_000;
/**
 * Most open merge issues in a stored state (`AppState.issues`, kinds in `MERGE_ISSUE_KINDS`, one entry per mandate number and
 * kind). A merge that would exceed it refuses with `too-large` and is not applied: no issue is ever dropped silently.
 */
export const MAX_ISSUES = 100_000;
/** Longest text of a merge issue (characters). */
export const MAX_ISSUE_TEXT = 300;
/** Kinds of a stored merge issue: what a merge found that a human has to clear up in the source. */
export const MERGE_ISSUE_KINDS = ['ungueltig', 'verschwunden', 'doppelt', 'nicht-gelesen'] as const;
export type MergeIssueKind = (typeof MERGE_ISSUE_KINDS)[number];
/**
 * What an import covers (`mergeImport`, option `scope`): 'vollstaendig' = the whole client base (a stored mandate the import
 * did not show can be `vanished`); 'nur-aktive' = only active clients (e.g. an export of the active mandates): only a stored
 * ACTIVE mandate can be `vanished`, a missing inactive one is `notInScope` (no alarm). Conservative default: 'nur-aktive'.
 */
export const MERGE_SCOPES = ['vollstaendig', 'nur-aktive'] as const;
export type MergeScope = (typeof MERGE_SCOPES)[number];
export const DEFAULT_MERGE_SCOPE: MergeScope = 'nur-aktive';
/**
 * Limits of the stored relation snapshot (`AppState.clarification`, round 30). The snapshot is what an import with persons file (or
 * worker data) derived: parties, relations, ambiguous keys, legal form questions, parties of rejected rows. More than a limit =
 * `too-large` (the import is not applied, nothing is cut). Starting proposals, sized so the part stays below `MAX_STATE_PART_CHARS`.
 */
export const MAX_CLARIFICATION_PARTIES = 300_000;
export const MAX_CLARIFICATION_RELATIONS = 300_000;
/** Mandate parties (accepted and pending mandates each). */
export const MAX_CLARIFICATION_MANDATE_PARTIES = 50_000;
export const MAX_CLARIFICATION_UNSCREENED = 100_000;
export const MAX_CLARIFICATION_QUESTIONS = 20_000;
/** Parties that dropped out of the last import but are still screened until the user confirms they are gone (`ClarificationSnapshot.dropped`, round 32). */
export const MAX_CLARIFICATION_DROPPED = 100_000;
/** Last relations kept per dropped party (for the names in the preview and on the targets page). */
export const MAX_DROPPED_RELATIONS = 10;
/** Longest party key and relation text the snapshot reader accepts (characters); a key longer than `MAX_PERSON_KEY_LENGTH` cannot be decided on. */
export const MAX_CLARIFICATION_KEY_LENGTH = 4_000;
/** Relations shown per page of the clarification list. */
export const CLARIFY_PAGE_SIZE = 20;
/** Name of the exclusive lock (`DocumentStore.withExclusive`) around `saveState` and `startStore`. */
export const STORE_LOCK_NAME = 'store';
/** Longest single part of the stored state (characters); more = `too-large`. */
export const MAX_STATE_PART_CHARS = 100_000_000;
/** Longest backup text `importBackup` reads (characters); more = `too-large`. */
export const MAX_BACKUP_CHARS = 250_000_000;
/** Longest audit archive text (`exportAuditArchive`/`importAuditArchive`, characters): a full log (`MAX_AUDIT_LOG_CHARS`) plus the frame. */
export const MAX_AUDIT_ARCHIVE_CHARS = 21_000_000;
/**
 * Largest FILE (bytes) the backup page reads before it reads anything: UTF-8 takes at most 3 bytes per UTF-16 unit, so a backup with
 * at most `MAX_BACKUP_CHARS` characters is never larger. Above it the file is refused without reading (round 33).
 */
export const MAX_BACKUP_BYTES = MAX_BACKUP_CHARS * 3;
/** Same for an audit archive file. */
export const MAX_AUDIT_ARCHIVE_BYTES = MAX_AUDIT_ARCHIVE_CHARS * 3;
/**
 * Days after which the last backup counts as old and the backup page and the info page say so (round 33). A STARTING PROPOSAL of
 * the tool, not law: the firm fixes its backup rhythm itself.
 */
export const BACKUP_WARN_DAYS = 30;
/** From this share of the entries or characters of the audit log on, the log page warns that it is filling up (round 33, starting proposal). */
export const LOG_WARN_FRACTION = 0.8;
/** Entry kinds of round 33: a backup written, a backup restored, the log shortened after an archive file was made. */
export const BACKUP_ENTRY_KINDS = ['backup-exported', 'backup-restored', 'audit-archived'] as const;

/**
 * Who owns which field of a `Mandate` when a new import is merged with the stored stand (`mergeImport`, `merge.ts`).
 * 'key' = the mandate number (match key); 'datev' = comes from the source and a new import overwrites it; 'gwg' = kept by
 * gwg itself, a new import NEVER overwrites it (rule of docs/uebergabe-datev.md section 1: "was gwg selbst pflegt, liegt
 * daneben und wird von einem neuen Abruf nie überschrieben").
 *
 * Derived from docs/datev-stammdaten.md ("Mandanten": number, name, status, client_to, legal form) and
 * docs/uebergabe-datev.md section 1 (what gwg keeps itself: identification as a process, risk group, PEP, sanctions
 * check, dunning state). STARTING PROPOSAL until the real export is known; a field that is unclear is 'gwg' (kept).
 * Fields DATEV delivers but the model does not hold (client_since, industry, seat, register, VAT id) are not carried.
 */
export const MANDATE_FIELD_OWNER: Record<keyof Mandate, 'key' | 'datev' | 'gwg'> = {
  id: 'key', // clients.number
  name: 'datev', // clients.name
  legalForm: 'datev', // addressee current_legal_form_id -> legal-forms
  active: 'datev', // clients.status (active/inactive)
  endedOn: 'datev', // clients.client_to (empty = running)
  idStatus: 'gwg', // identification as a process: DATEV has no field
  riskGroupId: 'gwg', // risk group: not in DATEV
  riskReason: 'gwg',
  isPep: 'gwg', // PEP flag: not in DATEV
  firstRequestOn: 'gwg', // dunning state: not in DATEV
  lastCheckOn: 'gwg', // last completed review: not in DATEV
};

/** Fields a new import overwrites (`MANDATE_FIELD_OWNER` = 'datev'), in comparison order. */
export const DATEV_MANDATE_FIELDS = [
  'name',
  'legalForm',
  'active',
  'endedOn',
] as const satisfies readonly (keyof Mandate)[];
export type DatevMandateField = (typeof DATEV_MANDATE_FIELDS)[number];

/** Fields only gwg changes (`MANDATE_FIELD_OWNER` = 'gwg'); the import's defaults for them are 'leer', null, '', false. */
export const GWG_MANDATE_FIELDS = [
  'idStatus',
  'riskGroupId',
  'riskReason',
  'isPep',
  'firstRequestOn',
  'lastCheckOn',
] as const satisfies readonly (keyof Mandate)[];
export type GwgMandateField = (typeof GWG_MANDATE_FIELDS)[number];

/* ---------------------------------------------------------------- editing the gwg fields (edit.ts, round 27), starting proposals */

/**
 * Allowed changes of the identification status (`editMandate`). A change that is not listed is refused with 'bad-transition'.
 * STARTING PROPOSAL of the firm's process, not law: leer -> unvollstaendig (first request sent) -> vollstaendig (identified);
 * 'eskalation' after the dunning ladder; 'gekuendigt' only for an INACTIVE mandate (`ID_STATUS_NEEDS_INACTIVE`). A direct
 * leer -> vollstaendig is allowed (identified on the spot, no request needed). Every change needs a reason anyway; the
 * steps back (`ID_STATUS_REGRESSIONS`) are only highlighted in the result.
 */
export const ID_STATUS_TRANSITIONS: Readonly<Record<IdStatus, readonly IdStatus[]>> = {
  leer: ['unvollstaendig', 'vollstaendig'],
  unvollstaendig: ['leer', 'vollstaendig', 'eskalation', 'gekuendigt'],
  vollstaendig: ['unvollstaendig', 'leer'],
  eskalation: ['leer', 'unvollstaendig', 'vollstaendig', 'gekuendigt'],
  gekuendigt: ['leer', 'unvollstaendig'],
};

/** The steps BACK in the table above (from, to): allowed, highlighted in the result and in the log entry. */
export const ID_STATUS_REGRESSIONS: readonly (readonly [IdStatus, IdStatus])[] = [
  ['vollstaendig', 'unvollstaendig'],
  ['vollstaendig', 'leer'],
  ['unvollstaendig', 'leer'],
  ['eskalation', 'leer'],
  ['gekuendigt', 'leer'],
  ['gekuendigt', 'unvollstaendig'],
];

/** Status values that only an INACTIVE mandate may have. */
export const ID_STATUS_NEEDS_INACTIVE: readonly IdStatus[] = ['gekuendigt'];
/** Status values that need `firstRequestOn` (the dunning clock runs from it). */
export const ID_STATUS_NEEDS_FIRST_REQUEST: readonly IdStatus[] = ['unvollstaendig', 'eskalation'];
/** Status values that need `lastCheckOn` (also enforced by `checkMandate`). */
export const ID_STATUS_NEEDS_LAST_CHECK: readonly IdStatus[] = ['vollstaendig'];
/** Status values in which the dunning ladder is shown and a first request can be recorded (a identified or cancelled mandate has nothing to remind). */
export const DUNNING_ID_STATUSES: readonly IdStatus[] = ['leer', 'unvollstaendig', 'eskalation'];

/** A reason for a change of the gwg fields or the risk groups needs at least this many letters or digits (the longest allowed is `MAX_REASON_LENGTH`). */
export const EDIT_REASON_MIN_ALNUM = 3;

/** Longest name of a risk group (characters). */
export const MAX_RISK_GROUP_NAME_LENGTH = 200;
/** Longest id of a risk group (characters; the same limit the stored state reads). */
export const MAX_RISK_GROUP_ID_LENGTH = 40;
/** Syntax of the id of a NEW risk group: one to three capital letters, a hyphen, one to four digits ('X-01', 'HR-120'). An id already stored stays as it is. */
export const RISK_GROUP_ID_PATTERN = /^[A-Z]{1,3}-[0-9]{1,4}$/;
/** Most mandate numbers a log entry of a risk group edit lists as a sample (the whole list is in the result). */
export const MAX_AUDIT_AFFECTED_SAMPLE = 30;

/**
 * The five exception lists of the yearly audit, in the order the audit page shows them (the keys of `AuditExceptions`).
 */
export const AUDIT_LISTS = [
  'unclassified',
  'unidentified',
  'stalled',
  'overdue',
  'invalid',
] as const;
export type AuditListKey = (typeof AUDIT_LISTS)[number];

/**
 * Period in which the yearly audit is planned: 1 to 30 November (from the requirements text, a STARTING PROPOSAL, not law and not
 * enforced: gwg only shows whether today lies inside, `inAuditPeriod`).
 */
export const AUDIT_PERIOD = { fromMonth: 11, fromDay: 1, toMonth: 11, toDay: 30 } as const;

/** Longest text of a reference-date export (`auditReport`, characters): 50 million, above that `too-large` instead of an unusable file. */
export const MAX_AUDIT_REPORT_CHARS = 50_000_000;

/** Largest file of the screening targets export (`screeningTargetsReport`, characters); above it the export is refused 'too-large'. */
export const MAX_SCREENING_FILE_CHARS = 100_000_000;
/** How many mandate numbers a screening target carries as its origin in the export and in the page. */
export const SCREENING_ORIGIN_SAMPLE = 20;

/**
 * Round 36 (decision Tobias 2026-12-01): are parties that hang ONLY on ended (inactive) mandates screened against the sanctions list?
 * `false` (starting proposal of the firm, a firm rule and NO statute): they are not screened, but never silently: they are listed as
 * 'mandat-beendet' (screening targets page, file, counts); they are screened again as soon as one of their mandates is active again.
 * `true` restores the behaviour of round 32 (everything stays screened, marked "Mandat beendet").
 * A party with an UNDECIDED stored hit of the last run stays screened (and decidable) until the hit is decided.
 */
export const SCREEN_ENDED_MANDATES = false;

/* ---------------------------------------------------------------- sanctions comparison (round 34) */

/**
 * A list (and with it every check against it) counts as old after this many days (measured from the list's own date, or from the day it
 * was loaded when the file has none). STARTING PROPOSAL of the firm, NOT a legal period; the statute names none.
 */
export const SANCTION_LIST_MAX_AGE_DAYS = 7;
/** Largest list file in bytes (checked BEFORE reading) and in characters of text; the compact stored form is far smaller. */
export const MAX_SANCTION_FILE_BYTES = 180_000_000;
export const MAX_SANCTION_FILE_CHARS = 60_000_000;
/** Most entries, names (entry names + aliases) per entry and birth dates per entry of a list. */
export const MAX_SANCTION_ENTRIES = 300_000;
export const MAX_SANCTION_ALIASES = 200;
export const MAX_SANCTION_BIRTHS = 50;
/** Longest id, source text and programme text of an entry (characters). */
export const MAX_SANCTION_ID_LENGTH = 100;
export const MAX_SANCTION_TEXT_LENGTH = 300;
/** Most rejected entries kept as examples (the count is exact). */
export const MAX_SANCTION_REJECTED_SAMPLE = 200;
/** XML limits of the list reader: nesting depth, elements, attributes per element, longest attribute value and text node, longest single token. */
export const MAX_XML_DEPTH = 64;
export const MAX_XML_ELEMENTS = 10_000_000;
export const MAX_XML_ATTRIBUTES = 60;
export const MAX_XML_ATTRIBUTE_CHARS = 20_000;
export const MAX_XML_TEXT_CHARS = 200_000;
export const MAX_XML_TOKEN_CHARS = 1_000_000;
/** Stored list: characters per block and most blocks (60 million characters of compact text at most). */
export const SANCTION_CHUNK_CHARS = 2_000_000;
export const MAX_SANCTION_CHUNKS = 64;
/** Name of the exclusive lock of the list store (separate from the state lock: writing a big list must not block saving the state). */
export const SANCTION_LOCK_NAME = 'sanctions';
/** Most stored decisions, most stored hits of the last run (above: the hits are not stored and the run counts as open) and most screened fingerprints. */
export const MAX_SANCTION_DECISIONS = 100_000;
export const MAX_SANCTION_STORED_HITS = 20_000;
export const MAX_SANCTION_SCREENED = 200_000;
/** Most hits held in memory during a run; above it the run stops as incomplete. */
export const MAX_SANCTION_RUN_HITS = 200_000;
/** Time slice (milliseconds) after which long work gives the thread back to the interface; the browser test measures that nothing blocks longer than ~100 ms. */
export const SANCTION_SLICE_MS = 12;
/** The fixed reasons for "false hit" (the free text of 'sonstiges' goes into the reason). */
export const SANCTION_EXCLUSIONS = [
  'geburtsdatum',
  'vorname',
  'staatsangehoerigkeit',
  'unternehmen',
  'sonstiges',
] as const;
export const SANCTION_DECISIONS = ['falschtreffer', 'bestaetigt', 'zurueckgestellt'] as const;
/** The text stored with a confirmed hit and shown to the user; gwg reports nothing and blocks nothing. */
export const SANCTION_CONFIRMED_NOTICE =
  'Mögliche Folgen (keine Rechtsberatung): Sperre, keine Leistung und keine Bereitstellung, Meldung an die zuständige Stelle. Die Beurteilung und Meldung liegen bei der verantwortlichen Person; gwg meldet nichts.';
/** The note that stands wherever the EU list is read: what was actually checked against the real list, and what was not. */
export const SANCTION_FORMAT_WARNING =
  'Das Format wurde am 2026-11-30 gegen die echte EU-Liste (Stand 2026-11-27: 6303 Einträge, 31 260 Aliase) gelesen: ohne Ablehnung; dieses Tool wurde damit nicht rechtlich abgenommen; Probelauf mit einer bekannten Person bleibt Pflicht, bei Formatänderungen der EU kann das Lesen scheitern (dann wird die Datei abgelehnt, nie still falsch gelesen).';
