import { BACKUP_WARN_DAYS } from './config.ts';
import { fail, ok, type DateKey, type Reason, type Result } from './model.ts';
import {
  AUDIT_ARCHIVE_FORMAT,
  BACKUP_FORMAT,
  PART_NAMES,
  appendAuditLog,
  auditArchiveFileName,
  auditRecordOf,
  backupFileName,
  diffStates,
  exportAuditArchive,
  exportBackup,
  importAuditArchive,
  importBackup,
  recordEntry,
  type AppState,
  type AuditLogEntry,
  type StateDiff,
} from './store.ts';
import { daysBetween, isDateKey } from './time.ts';

/*
 * Backups and the archiving of the audit log as pure logic (round 33): what a backup file and a restore write into the log, the
 * "last backup" derived from the log, the readable classification of a refused file, the plan of an archive. Nothing here
 * writes or reads a store; the caller saves the returned states through `AppController`. Backups and archives are UNENCRYPTED
 * by decision (Tobias): protecting the files is the job of the downstream process.
 */

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const exactKeys = (o: Record<string, unknown>, keys: readonly string[]) =>
  Object.keys(o).length === keys.length && keys.every((k) => Object.hasOwn(o, k));

/* ---------------------------------------------------------------- numbers of a state */

/** The numbers shown next to a backup, a restore or an archive. */
export interface StateCounts {
  mandates: number;
  decisions: number;
  rules: number;
  forms: number;
  riskGroups: number;
  logs: number;
  issues: number;
  relations: number;
}

export const stateCounts = (s: AppState): StateCounts => ({
  mandates: s.mandates.length,
  decisions: s.decisions.decisions.length,
  rules: s.decisions.rules.length,
  forms: s.legalFormBook.forms.length,
  riskGroups: s.riskGroups.length,
  logs: s.logs.length,
  issues: s.issues.length,
  relations: s.clarification?.relations.length ?? 0,
});

/* ---------------------------------------------------------------- writing a backup */

export interface BackupFile {
  fileName: string;
  text: string;
  /** The checksum written into the file (SHA-256 over the part lengths and hashes). */
  checksum: string;
  createdOn: DateKey;
  counts: StateCounts;
}

/**
 * The backup file of a state. The file is dated TODAY (`exportBackup` dates a file by `savedOn`; a state last saved days ago
 * would otherwise give a misleading name). The file does not contain its own log entry: it shows the stand before the entry.
 */
export async function makeBackup(state: AppState, today: DateKey): Promise<Result<BackupFile>> {
  if (!isDateKey(today)) return fail('bad-date');
  const name = backupFileName(today);
  if (!name.ok) return name;
  const text = await exportBackup({ ...state, savedOn: today });
  if (!text.ok) return text;
  let checksum: unknown;
  try {
    checksum = (JSON.parse(text.value) as { checksum?: unknown }).checksum;
  } catch {
    return fail('bad-response');
  }
  if (typeof checksum !== 'string') return fail('bad-response');
  return ok({
    fileName: name.value,
    text: text.value,
    checksum,
    createdOn: today,
    counts: stateCounts(state),
  });
}

/** The log entry 'backup-exported' for a file made by `makeBackup` appended to the state ('too-large' when the log is full, nothing changes). */
export function withBackupEntry(
  state: AppState,
  file: Pick<BackupFile, 'fileName' | 'checksum' | 'createdOn' | 'counts'>,
  today: DateKey,
): Result<AppState> {
  const entry = recordEntry(
    today,
    'backup-exported',
    `Sicherung geschrieben: ${file.fileName} (${file.counts.mandates} Mandate, Prüfsumme ${file.checksum.slice(0, 12)} …)`,
    {
      fileName: file.fileName,
      createdOn: file.createdOn,
      exportedOn: today,
      checksum: file.checksum,
      generation: state.generation,
      counts: file.counts,
    },
  );
  if (!entry.ok) return entry;
  const logs = appendAuditLog(state.logs, entry.value);
  return logs.ok ? ok({ ...state, logs: logs.value }) : logs;
}

/* ---------------------------------------------------------------- last backup */

export interface LastBackup {
  /** The day of the backup (the day it was written; for a restore the date of the file used; for an archived entry the last one that was archived). */
  on: DateKey;
  /** Checksum of the backup file; null when only an archived note remembers the day. */
  checksum: string | null;
  source: 'exported' | 'restored' | 'archived';
}

const dateOf = (v: unknown): DateKey | null => (typeof v === 'string' && isDateKey(v) ? v : null);

/**
 * The last backup, derived from the log (no extra stored field): the newest day among the entries 'backup-exported',
 * 'backup-restored' (the file used counts: its stand is the one now stored) and 'audit-archived' (it remembers the last backup of the
 * entries it took over, so archiving never makes a backup "disappear"). On the same day the later entry wins. `null` = none known.
 * One pass; only these three kinds are parsed.
 */
export function lastBackup(state: { logs: readonly AuditLogEntry[] }): LastBackup | null {
  let best: LastBackup | null = null;
  for (const e of state.logs) {
    if (e.kind !== 'backup-exported' && e.kind !== 'backup-restored' && e.kind !== 'audit-archived')
      continue;
    const r = auditRecordOf(e);
    const rec = r.ok && isRecord(r.value) ? r.value : null;
    if (rec === null) continue;
    let cand: LastBackup | null = null;
    if (e.kind === 'backup-exported') {
      const on = dateOf(rec.exportedOn);
      if (on)
        cand = {
          on,
          checksum: typeof rec.checksum === 'string' ? rec.checksum : null,
          source: 'exported',
        };
    } else if (e.kind === 'backup-restored') {
      const on = dateOf(rec.backupCreatedOn);
      if (on)
        cand = {
          on,
          checksum: typeof rec.checksum === 'string' ? rec.checksum : null,
          source: 'restored',
        };
    } else {
      const on = dateOf(rec.lastBackupOn);
      if (on) cand = { on, checksum: null, source: 'archived' };
    }
    if (cand !== null && (best === null || cand.on >= best.on)) best = cand;
  }
  return best;
}

export type BackupWarning = { kind: 'never' } | { kind: 'old'; days: number };

/**
 * A hint when there is no known backup or the last one is more than `BACKUP_WARN_DAYS` days old (a starting proposal, not law).
 * A backup dated in the future (the clock was set back) gives no warning. `null` = fine.
 */
export function backupWarning(last: LastBackup | null, today: DateKey): BackupWarning | null {
  if (last === null) return { kind: 'never' };
  if (!isDateKey(today)) return null;
  const days = daysBetween(last.on, today);
  return days > BACKUP_WARN_DAYS ? { kind: 'old', days } : null;
}

/* ---------------------------------------------------------------- reading a file: why it was refused */

/**
 * Why a backup or archive file was refused, in terms a person can act on. 'is-other-file' = a gwg file of the OTHER kind (an archive
 * on the backup page and the other way round); 'bad-content' = the frame is right but a part does not read (damage or a file from a
 * different version of the tool).
 */
export type FileProblem =
  | 'not-json'
  | 'not-object'
  | 'wrong-format'
  | 'is-other-file'
  | 'wrong-version'
  | 'unknown-keys'
  | 'bad-checksum'
  | 'too-large'
  | 'bad-date'
  | 'bad-content'
  | 'storage-failed';

function fileProblem(
  text: string,
  reason: Reason,
  format: string,
  other: string,
  topKeys: readonly string[],
  partsKey: string | null,
): FileProblem {
  if (reason === 'too-large') return 'too-large';
  if (reason === 'bad-checksum') return 'bad-checksum';
  if (reason === 'storage-failed' || reason === 'storage-full') return 'storage-failed';
  let d: unknown;
  try {
    d = JSON.parse(text);
  } catch {
    return 'not-json';
  }
  if (!isRecord(d)) return 'not-object';
  if (d.format === other) return 'is-other-file';
  if (d.format !== format) return 'wrong-format';
  if (d.version !== 1) return 'wrong-version';
  if (!exactKeys(d, topKeys)) return 'unknown-keys';
  if (partsKey !== null && isRecord(d[partsKey])) {
    if (Object.keys(d[partsKey]).some((k) => !(PART_NAMES as readonly string[]).includes(k)))
      return 'unknown-keys';
  }
  // the date of the file itself is wrong; a bad date INSIDE a part is damaged content
  if (reason === 'bad-date' && dateOf(d.createdOn) === null) return 'bad-date';
  return 'bad-content';
}

const BACKUP_TOP_KEYS = ['format', 'version', 'createdOn', 'notice', 'parts', 'checksum'] as const;
const ARCHIVE_TOP_KEYS = [
  'format',
  'version',
  'createdOn',
  'notice',
  'entries',
  'checksum',
] as const;

export interface BackupRead {
  /** The stand of the file (generation 0, `savedOn` = the file's day). */
  state: AppState;
  createdOn: DateKey;
  checksum: string;
  counts: StateCounts;
}

export type ReadResult<T> =
  { ok: true; value: T } | { ok: false; problem: FileProblem; reason: Reason };

/** `importBackup` plus the readable problem of a refused file and the checksum of an accepted one. Replaces nothing. */
export async function readBackupFile(text: string): Promise<ReadResult<BackupRead>> {
  const r = await importBackup(text);
  if (!r.ok)
    return {
      ok: false,
      problem: fileProblem(
        String(text),
        r.reason,
        BACKUP_FORMAT,
        AUDIT_ARCHIVE_FORMAT,
        BACKUP_TOP_KEYS,
        'parts',
      ),
      reason: r.reason,
    };
  const checksum = (JSON.parse(text) as { checksum: string }).checksum;
  return {
    ok: true,
    value: { state: r.value, createdOn: r.value.savedOn, checksum, counts: stateCounts(r.value) },
  };
}

export interface ArchiveRead {
  createdOn: DateKey;
  entries: AuditLogEntry[];
  checksum: string;
}

/** `importAuditArchive` plus the readable problem of a refused file and the checksum of an accepted one. Changes nothing. */
export async function readArchiveFile(text: string): Promise<ReadResult<ArchiveRead>> {
  const r = await importAuditArchive(text);
  if (!r.ok)
    return {
      ok: false,
      problem: fileProblem(
        String(text),
        r.reason,
        AUDIT_ARCHIVE_FORMAT,
        BACKUP_FORMAT,
        ARCHIVE_TOP_KEYS,
        null,
      ),
      reason: r.reason,
    };
  const checksum = (JSON.parse(text) as { checksum: string }).checksum;
  return { ok: true, value: { ...r.value, checksum } };
}

/* ---------------------------------------------------------------- restoring */

/**
 * Load error codes for which "restore from a backup" is offered on the load error screen: every CONTENT error of the stored stand (a
 * damaged or missing part, a lost or unreadable pointer, a part that does not read). A failing read of the store itself
 * ('storage-failed', 'storage-full') and 'stale-state' are not: there the stored data may be fine and must not be replaced.
 */
export const isRestorableLoadError = (r: Reason): boolean =>
  r !== 'storage-failed' && r !== 'storage-full' && r !== 'stale-state';

export interface RestorePlan {
  createdOn: DateKey;
  checksum: string;
  /** What replacing would change, per list (the current stand against the file). Null when there is no readable current stand. */
  diff: StateDiff | null;
  /** Numbers of the stand that gets replaced; null when it cannot be read. */
  before: StateCounts | null;
  after: StateCounts;
  currentGeneration: number | null;
  currentSavedOn: DateKey | null;
}

/** The preview of a restore: the numbers and the per-list difference. Pure; nothing is applied. */
export function planRestore(current: AppState | null, read: BackupRead): RestorePlan {
  return {
    createdOn: read.createdOn,
    checksum: read.checksum,
    diff: current === null ? null : diffStates(current, read.state),
    before: current === null ? null : stateCounts(current),
    after: read.counts,
    currentGeneration: current === null ? null : current.generation,
    currentSavedOn: current === null ? null : current.savedOn,
  };
}

/**
 * The stand a restore stores: EXACTLY the file's stand (nothing is merged: what only the current stand holds is gone) plus ONE
 * entry 'backup-restored' with the date and checksum of the file and the numbers BEFORE (the replaced stand; null when it could not
 * be read) and AFTER. 'too-large' when the file's own log is full (nothing changes). `generation` of the result is not meaningful:
 * the save sets it.
 */
export function restoredState(
  current: AppState | null,
  read: BackupRead,
  today: DateKey,
  unreadable: Reason | null = null,
): Result<AppState> {
  if (!isDateKey(today)) return fail('bad-date');
  const entry = recordEntry(
    today,
    'backup-restored',
    `Sicherung vom ${read.createdOn} eingespielt (${read.counts.mandates} Mandate; vorher ${current === null ? 'nicht lesbar' : `${current.mandates.length} Mandate`})`,
    {
      backupCreatedOn: read.createdOn,
      checksum: read.checksum,
      restoredOn: today,
      before: current === null ? null : stateCounts(current),
      after: read.counts,
      replacedGeneration: current === null ? null : current.generation,
      unreadable,
      sanctionListForgotten: read.state.sanctions.list !== null,
    },
  );
  if (!entry.ok) return entry;
  const logs = appendAuditLog(read.state.logs, entry.value);
  if (!logs.ok) return logs;
  // A backup never holds the sanctions list itself (round 34), so after a restore no list is stored: the record of it is forgotten too. Freshness then says
  // 'Liste fehlt' instead of 'geprüft am ...' and the task "Sanktionsabgleich fällig" appears until the list is loaded again. Decisions and the record of the
  // last run stay: loading the same file again (same checksum) makes the earlier checks count again.
  const sanctions =
    read.state.sanctions.list === null
      ? read.state.sanctions
      : { ...read.state.sanctions, list: null };
  return ok({ ...read.state, sanctions, logs: logs.value, savedOn: today, generation: 0 });
}

/* ---------------------------------------------------------------- archiving the audit log */

export interface ArchivePlan {
  /** The number of newest entries the caller asked to keep. */
  keep: number;
  /** The entries that go into the archive file (oldest first). */
  archived: AuditLogEntry[];
  archiveCount: number;
  /** Entries that stay (always at least `keep`... except when an audit group is completed into the archive: then fewer). */
  keepCount: number;
  from: DateKey | null;
  to: DateKey | null;
  /** Entries added to the archive beyond the plain cut so that an audit and its continuation entries stay together. */
  moved: number;
  /** Archived entries per kind. */
  kinds: Record<string, number>;
  /** The last backup the archived entries remember (written into 'audit-archived'). */
  lastBackupOn: DateKey | null;
}

const isAuditPart = (e: AuditLogEntry | undefined): boolean =>
  e !== undefined && (e.kind === 'audit-closed' || e.kind === 'audit-exceptions');

/** Would a cut before index `cut` separate an 'audit-closed' entry from its continuation 'audit-exceptions' entries? */
const splitsAuditGroup = (logs: readonly AuditLogEntry[], cut: number): boolean =>
  cut > 0 &&
  cut < logs.length &&
  logs[cut]?.kind === 'audit-exceptions' &&
  isAuditPart(logs[cut - 1]);

/**
 * Which entries would go into an archive when the newest `keep` stay. The oldest entries go first; a cut that would separate an audit
 * ('audit-closed') from its continuation entries ('audit-exceptions') moves forward until the whole audit is in the archive, so
 * no continuation is ever left without its main entry (and no main entry without its continuation). Pure; deletes nothing.
 * `bad-response` for a `keep` that is not a whole number from 0.
 */
export function archivePlan(
  state: { logs: readonly AuditLogEntry[] },
  keep: number,
): Result<ArchivePlan> {
  if (!Number.isSafeInteger(keep) || keep < 0 || !Array.isArray(state?.logs))
    return fail('bad-response');
  const logs = state.logs;
  const first = Math.max(0, logs.length - keep);
  let cut = first;
  while (splitsAuditGroup(logs, cut)) cut++;
  const archived = logs.slice(0, cut);
  const kinds: Record<string, number> = {};
  for (const e of archived) kinds[e.kind] = (kinds[e.kind] ?? 0) + 1;
  return ok({
    keep,
    archived,
    archiveCount: archived.length,
    keepCount: logs.length - cut,
    from: archived[0]?.at ?? null,
    to: archived[archived.length - 1]?.at ?? null,
    moved: cut - first,
    kinds,
    lastBackupOn: lastBackup({ logs: archived })?.on ?? null,
  });
}

export interface ArchiveFile {
  fileName: string;
  text: string;
  checksum: string;
  createdOn: DateKey;
  count: number;
}

/** Step 1: the archive file of the plan (named `gwg-audit-archive-<today>.gwg.json`). Writes nothing into the state. */
export async function makeArchive(plan: ArchivePlan, today: DateKey): Promise<Result<ArchiveFile>> {
  if (plan.archiveCount === 0) return fail('bad-response');
  const name = auditArchiveFileName(today);
  if (!name.ok) return name;
  const text = await exportAuditArchive(plan.archived, today);
  if (!text.ok) return text;
  let checksum: unknown;
  try {
    checksum = (JSON.parse(text.value) as { checksum?: unknown }).checksum;
  } catch {
    return fail('bad-response');
  }
  if (typeof checksum !== 'string') return fail('bad-response');
  return ok({
    fileName: name.value,
    text: text.value,
    checksum,
    createdOn: today,
    count: plan.archiveCount,
  });
}

/**
 * Step 2, only after the caller knows the file is stored: the log without the archived entries, plus ONE entry 'audit-archived'
 * (number, period, checksum and name of the file, the last backup the entries remembered). The first `archiveCount` entries of the
 * CURRENT log must be exactly the planned ones ('stale-state' otherwise, nothing changes) and the cut must not separate an audit from
 * its continuation entries ('bad-response').
 */
export function applyArchive(
  state: AppState,
  plan: ArchivePlan,
  file: Pick<ArchiveFile, 'fileName' | 'checksum' | 'createdOn' | 'count'>,
  today: DateKey,
): Result<AppState> {
  const n = plan.archiveCount;
  if (!isDateKey(today)) return fail('bad-date');
  if (n === 0 || file.count !== n || state.logs.length < n) return fail('stale-state');
  for (let i = 0; i < n; i++)
    if (JSON.stringify(state.logs[i]) !== JSON.stringify(plan.archived[i]))
      return fail('stale-state');
  if (splitsAuditGroup(state.logs, n)) return fail('bad-response');
  const kept = state.logs.slice(n);
  const entry = recordEntry(
    today,
    'audit-archived',
    `Protokoll archiviert: ${n} Einträge (${plan.from ?? '?'} bis ${plan.to ?? '?'}) in ${file.fileName}`,
    {
      archivedCount: n,
      from: plan.from,
      to: plan.to,
      fileName: file.fileName,
      createdOn: file.createdOn,
      checksum: file.checksum,
      keptCount: kept.length,
      lastBackupOn: plan.lastBackupOn,
      kinds: plan.kinds,
    },
  );
  if (!entry.ok) return entry;
  const logs = appendAuditLog(kept, entry.value);
  return logs.ok ? ok({ ...state, logs: logs.value }) : logs;
}
