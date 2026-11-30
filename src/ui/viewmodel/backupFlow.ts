// Actions of "System > Sicherung" and "System > Protokoll" (round 33) without React: write a backup (file + log entry), read a file,
// restore, archive. Saving goes through the one central save (`AppController.commitChecked`); the rules are in src/logic/backup.ts.
import {
  MAX_AUDIT_ARCHIVE_BYTES,
  MAX_BACKUP_BYTES,
  applyArchive,
  diffStates,
  fail,
  makeBackup,
  ok,
  restoredState,
  withBackupEntry,
  type ArchiveFile,
  type ArchivePlan,
  type BackupFile,
  type BackupRead,
  type FileProblem,
  type Reason,
  type RestorePlan,
  type Result,
  type SaveInfo,
} from '../../logic/index.ts';
import type { Committer } from './importFlow.ts';
import type { Snapshot } from '../state/controller.ts';

/** The part of the state container the backup and log pages need (`AppController` has it). */
export interface BackupHost extends Committer {
  getSnapshot(): Snapshot;
}

export interface BackupWritten {
  file: BackupFile;
  /** The log entry; when it failed (log full, another tab saved) the file is still good, but the last backup stays as it was. */
  logged: Result<SaveInfo>;
}

/** Makes the backup file of the CURRENT state and writes the entry 'backup-exported' (one save). Never throws. */
export async function writeBackup(host: BackupHost): Promise<Result<BackupWritten>> {
  const state = host.getSnapshot().state;
  if (state === null) return fail('storage-failed');
  const today = host.todayKey();
  const file = await makeBackup(state, today);
  if (!file.ok) return file;
  const logged = await host.commitChecked((cur) => withBackupEntry(cur, file.value, today));
  return ok({ file: file.value, logged });
}

/** Applies a previewed restore: the stand of the file replaces the CURRENT stand when its turn comes (a changed stand = 'stale-state', nothing saved). */
export function applyRestore(
  host: BackupHost,
  read: BackupRead,
  plan: RestorePlan,
): Promise<Result<SaveInfo>> {
  const today = host.todayKey();
  return host.commitChecked((cur) => {
    if (JSON.stringify(diffStates(cur, read.state)) !== JSON.stringify(plan.diff))
      return fail('stale-state');
    return restoredState(cur, read, today);
  });
}

/** Shortens the log by the archived entries after the file was stored (the caller made sure of that). */
export function applyArchiveFlow(
  host: BackupHost,
  plan: ArchivePlan,
  file: ArchiveFile,
): Promise<Result<SaveInfo>> {
  const today = host.todayKey();
  return host.commitChecked((cur) => applyArchive(cur, plan, file, today));
}

export type FileText =
  | { ok: true; text: string }
  | { ok: false; problem: Extract<FileProblem, 'too-large'> | 'unreadable'; size: number };

/** Reads a chosen file as text, but refuses by its size BEFORE reading anything ('too-large', immediately). */
export async function readFileText(
  file: Pick<File, 'size' | 'text'>,
  kind: 'backup' | 'archive',
): Promise<FileText> {
  const limit = kind === 'backup' ? MAX_BACKUP_BYTES : MAX_AUDIT_ARCHIVE_BYTES;
  if (file.size > limit) return { ok: false, problem: 'too-large', size: file.size };
  try {
    return { ok: true, text: await file.text() };
  } catch {
    return { ok: false, problem: 'unreadable', size: file.size };
  }
}

/** Text of the failure of a save (reason codes of the storage layer are shown by the page's own text table). */
export const isStale = (r: Reason): boolean => r === 'stale-state';
