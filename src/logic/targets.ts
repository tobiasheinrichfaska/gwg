import { clarifyState } from './clarifyActions.ts';
import type { Clarification } from './clarification.ts';
import { MAX_SCREENING_FILE_CHARS } from './config.ts';
import { identityName, originLookup, type TargetOrigin } from './origin.ts';
import { fail, ok, type DateKey, type Result } from './model.ts';
import type { PartyKey } from './relations.ts';
import type { AppState } from './store.ts';
import { isDateKey } from './time.ts';

/*
 * Sanctions-screening targets as a file (round 31): the parties `clarify` says must be screened (and those that cannot be), prepared for
 * the sanctions comparison that is not built yet. Pure; the file is plain JSON, UNENCRYPTED by decision (notice in the file), and holds
 * names and birth dates: protecting it is the job of the downstream process.
 */

export const SCREENING_FILE_FORMAT = 'gwg-screening-targets';
export const SCREENING_FILE_VERSION = 1;

export { identityName, originLookup, type TargetOrigin };

export const SCREENING_FILE_NOTICE =
  'UNVERSCHLÜSSELTE Liste der Beteiligten für die Sanktionsprüfung (enthält Namen, Geburtsdaten und Mandantennummern). Das Tool verschlüsselt diese Datei nicht; Ablage, Zugriff und Löschung sind Aufgabe des nachgelagerten Prozesses. gwg entscheidet nichts rechtlich: die Liste sagt nur, wen die Prüfung nach dem heutigen Stand der Klärung umfassen soll.';

/** `gwg-pruefziele-<date>.gwg.json`; `*.gwg.json` is blocked in .gitignore. */
export const screeningFileName = (createdOn: DateKey): string =>
  `gwg-pruefziele-${createdOn}.gwg.json`;

export interface ScreeningFileTarget {
  name: string;
  kind: 'person' | 'gesellschaft';
  birth: string | null;
  status: 'bestaetigt' | 'vorlaeufig';
  openReasons: string[];
  mandates: string[];
  mandateCount: number;
  isMandate: boolean;
  /** Round 32: the party is no longer in the last import (still screened, provisional) since this day; null = it is in the import. */
  notInImportSince: DateKey | null;
  /** Round 32: a stored mandate the stored relations know nothing about: screened as a client, its shareholders/representatives are missing. */
  mandateWithoutRelationData: boolean;
  /** Round 32: every mandate it hangs on is ended (inactive). Since round 36 such a party is screened only while it has an undecided hit (else it is in `endedNotScreened`), or when `SCREEN_ENDED_MANDATES` is true. */
  onlyEndedMandates: boolean;
}

export interface ScreeningFileData {
  format: typeof SCREENING_FILE_FORMAT;
  version: typeof SCREENING_FILE_VERSION;
  createdOn: DateKey;
  notice: string;
  basedOnGeneration: number;
  relationsImportedOn: DateKey;
  counts: {
    targets: number;
    confirmed: number;
    provisional: number;
    notInImport: number;
    notScreened: number;
    /** Round 36: parties of ended mandates that are not screened by the firm's rule (listed in `endedNotScreened`). */
    endedNotScreened: number;
    onlyIgnored: number;
  };
  targets: ScreeningFileTarget[];
  notScreened: {
    name: string;
    reason: string;
    source: string | null;
    line: number | null;
    rowReason: string | null;
  }[];
  /** Round 36: parties that hang only on ended (inactive) mandates: NOT screened by the firm's rule, listed here so nothing is silent. */
  endedNotScreened: {
    name: string;
    kind: 'person' | 'gesellschaft';
    birth: string | null;
    reason: 'mandat-beendet';
    mandates: string[];
    mandateCount: number;
  }[];
  onlyIgnored: { name: string; kind: 'person' | 'gesellschaft'; birth: string | null }[];
}

export interface ScreeningFile {
  fileName: string;
  json: string;
  data: ScreeningFileData;
}

/**
 * The export of the screening targets of the stored state (`clarifyState`): every target with name, kind, birth date (persons), status
 * ('bestaetigt' / 'vorlaeufig'), the open reasons that make it provisional and its mandates; the parties that cannot be screened; the
 * parties that are NOT screened any more because all their relations are decided "not relevant". Refusals: 'bad-date', 'bad-response' (no
 * stored relations, state of the wrong shape), 'too-large' above `MAX_SCREENING_FILE_CHARS`. No clock.
 */
export function screeningTargetsReport(state: AppState, createdOn: DateKey): Result<ScreeningFile> {
  if (!isDateKey(createdOn)) return fail('bad-date');
  const snap = state?.clarification;
  if (!snap) return fail('bad-response');
  const c = clarifyState(state) as Clarification;
  const origin = originLookup(snap, state.mandates);
  const droppedSince = new Map(snap.dropped.map((d) => [d.key, d.since]));
  const noData = new Set(c.extras.noRelationData);
  const name = (k: PartyKey): string => {
    const id = Object.hasOwn(snap.parties, k) ? snap.parties[k] : undefined;
    return id ? identityName(id) : k;
  };
  const targets: ScreeningFileTarget[] = c.screening.targets.map((t) => {
    const o = origin(t.key);
    return {
      name: t.name,
      kind: t.kind,
      birth: t.birth,
      status: t.status,
      openReasons: [...t.openReasons],
      mandates: o.mandates,
      mandateCount: o.mandateCount,
      isMandate: o.isMandate,
      notInImportSince: c.extras.dropped.includes(t.key) ? (droppedSince.get(t.key) ?? null) : null,
      mandateWithoutRelationData: noData.has(t.key),
      onlyEndedMandates: o.mandateCount > 0 && o.endedCount === o.mandateCount,
    };
  });
  const data: ScreeningFileData = {
    format: SCREENING_FILE_FORMAT,
    version: SCREENING_FILE_VERSION,
    createdOn,
    notice: SCREENING_FILE_NOTICE,
    basedOnGeneration: state.generation,
    relationsImportedOn: snap.importedOn,
    counts: {
      targets: targets.length,
      confirmed: targets.filter((t) => t.status === 'bestaetigt').length,
      provisional: targets.filter((t) => t.status === 'vorlaeufig').length,
      notInImport: targets.filter((t) => t.notInImportSince !== null).length,
      notScreened: c.screening.notScreened.length,
      endedNotScreened: c.screening.endedSkipped.length,
      onlyIgnored: c.onlyIgnored.length,
    },
    targets,
    notScreened: c.screening.notScreened.map((n) => ({
      name: n.identity ? identityName(n.identity) : name(n.party),
      reason: n.reason,
      source: n.source ?? null,
      line: n.line ?? null,
      rowReason: n.rowReason ?? null,
    })),
    endedNotScreened: c.screening.endedSkipped.map((n) => {
      const id = n.identity;
      const o = origin(n.party);
      return {
        name: id ? identityName(id) : name(n.party),
        kind: id?.kind === 'gesellschaft' ? 'gesellschaft' : 'person',
        birth: id && id.kind !== 'gesellschaft' ? (id.birth ?? null) : null,
        reason: 'mandat-beendet',
        mandates: o.mandates,
        mandateCount: o.mandateCount,
      };
    }),
    onlyIgnored: c.onlyIgnored.map((k) => {
      const id = Object.hasOwn(snap.parties, k) ? snap.parties[k] : undefined;
      return {
        name: name(k),
        kind: id?.kind === 'gesellschaft' ? 'gesellschaft' : 'person',
        birth: id && id.kind !== 'gesellschaft' ? (id.birth ?? null) : null,
      };
    }),
  };
  const json = JSON.stringify(data, null, 2);
  if (json.length > MAX_SCREENING_FILE_CHARS) return fail('too-large');
  return ok({ fileName: screeningFileName(createdOn), json, data });
}
