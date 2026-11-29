/** Dates are calendar days as 'YYYY-MM-DD' (no time zone); "today" is always a parameter. */
export type DateKey = string;

export type RiskClass = 'niedrig' | 'normal' | 'hoch';

/** Identification status as kept in the DATEV master data, plus the two states only this tool sets. */
export type IdStatus = 'leer' | 'unvollstaendig' | 'vollstaendig' | 'eskalation' | 'gekuendigt';

/** Kind of review a client needs: A natural person / sole trader, B registered sole trader, C company. */
export type CheckType = 'A' | 'B' | 'C';

export interface LegalForm {
  key: string;
  label: string;
  checkType: CheckType;
  /** The register lookup (commercial/transparency register) belongs to the review. */
  registerLookup: boolean;
}

export interface RiskGroup {
  /** e.g. 'N-01'. */
  id: string;
  name: string;
  riskClass: RiskClass;
}

export interface Mandate {
  /** DATEV client number. */
  id: string;
  name: string;
  /** Key of a `LegalForm`. */
  legalForm: string;
  /** Active in DATEV. */
  active: boolean;
  idStatus: IdStatus;
  /** Key of a `RiskGroup`; null = not classified yet (an exception in the yearly audit). */
  riskGroupId: string | null;
  /** Mandatory when the group was chosen against the suggestion. */
  riskReason: string;
  isPep: boolean;
  /** First request for documents was sent; starts the dunning clock. */
  firstRequestOn: DateKey | null;
  /** Last completed review (identification or periodic). */
  lastCheckOn: DateKey | null;
  /** Mandate ended (DATEV inactive); starts the retention clock. */
  endedOn: DateKey | null;
}

export type SanctionClass = 'gruen' | 'gelb' | 'rot';

/** Error codes; the data-model page lists every one (checked by a test). */
export type Reason =
  | 'bad-date'
  | 'bad-id'
  | 'unknown-legal-form'
  | 'unknown-risk-group'
  | 'bad-risk-reason'
  | 'bad-status'
  | 'bad-end'
  | 'bad-person'
  | 'bad-csv'
  | 'bad-backup'
  | 'wrong-password'
  | 'bad-list';

export type Result<T> = { ok: true; value: T } | { ok: false; reason: Reason };

export const ok = <T>(value: T): Result<T> => ({ ok: true, value });
export const fail = (reason: Reason): Result<never> => ({ ok: false, reason });

export type PersonRole =
  | 'wirtschaftlich-berechtigter'
  | 'gesellschafter'
  | 'gesetzlicher-vertreter'
  | 'inhaber'
  | 'sonstige';

/** A person tied to a mandate (representative, beneficial owner, owner …). */
export interface Person {
  /** Unique within the data, e.g. '10001-1'. */
  id: string;
  mandateId: string;
  role: PersonRole;
  lastName: string;
  firstName: string;
  /** Birth date as far as known: 'YYYY', 'YYYY-MM' or 'YYYY-MM-DD'; null = unknown. */
  birth: string | null;
  birthPlace: string;
  nationality: string;
}

/** One line of the change log (who/what changed, with a time stamp). Append-only. */
export interface LogEntry {
  /** ISO time stamp, e.g. '2026-11-28T09:30:00Z'. */
  at: string;
  /** null = not tied to one mandate (import, audit, backup …). */
  mandateId: string | null;
  /** Short machine key, e.g. 'status', 'check', 'import', 'sanction', 'audit-close'. */
  kind: string;
  text: string;
}

export type SanctionDecision = 'offen' | 'ausgeschlossen' | 'bestaetigt';

/** Result of screening one person against one sanctions list; a human decides every yellow/red one. */
export interface SanctionCheck {
  personId: string;
  checkedOn: DateKey;
  /** Date of the list used (from the file); null if unknown. */
  listDate: DateKey | null;
  /** Id of the list entry that matched; null for a clean (green) result. */
  entryId: string | null;
  entryName: string;
  similarity: number;
  result: SanctionClass;
  decision: SanctionDecision;
  /** Mandatory when `decision` is 'ausgeschlossen' (why it is not the same person). */
  reason: string;
}

/** The whole stored data (what the vault and the backup file hold). */
export interface AppData {
  version: 1;
  mandates: Mandate[];
  persons: Person[];
  groups: RiskGroup[];
  sanctionChecks: SanctionCheck[];
  log: LogEntry[];
  /** Closed yearly audits: year -> day of closing. */
  auditsClosed: Record<string, DateKey>;
  /** Ticked checklist items of a yearly audit: year -> item ids (see `AUDIT_CHECKLIST`). Absent = none. */
  auditTicks?: Record<string, string[]>;
}
