import { clarifyState } from './clarifyActions.ts';
import type { Clarification } from './clarification.ts';
import { MAX_CHAIN_DEPTH, MAX_SCREENING_FILE_CHARS, SCREENING_ORIGIN_SAMPLE } from './config.ts';
import { fail, ok, type DateKey, type Result } from './model.ts';
import type { PartyIdentity, PartyKey } from './relations.ts';
import type { ClarificationSnapshot } from './snapshot.ts';
import type { AppState } from './store.ts';
import { isDateKey } from './time.ts';

/*
 * Sanctions-screening targets as a file (round 31): the parties `clarify` says must be screened (and those that cannot be), prepared for
 * the sanctions comparison that is not built yet. Pure; the file is plain JSON, UNENCRYPTED by decision (notice in the file), and holds
 * names and birth dates: protecting it is the job of the downstream process.
 */

export const SCREENING_FILE_FORMAT = 'gwg-screening-targets';
export const SCREENING_FILE_VERSION = 1;

export const SCREENING_FILE_NOTICE =
  'UNVERSCHLÜSSELTE Liste der Beteiligten für die Sanktionsprüfung (enthält Namen, Geburtsdaten und Mandantennummern). Das Tool verschlüsselt diese Datei nicht; Ablage, Zugriff und Löschung sind Aufgabe des nachgelagerten Prozesses. gwg entscheidet nichts rechtlich: die Liste sagt nur, wen die Prüfung nach dem heutigen Stand der Klärung umfassen soll.';

/** `gwg-pruefziele-<date>.gwg.json`; `*.gwg.json` is blocked in .gitignore. */
export const screeningFileName = (createdOn: DateKey): string =>
  `gwg-pruefziele-${createdOn}.gwg.json`;

export interface TargetOrigin {
  /** Mandate numbers the party stands for or hangs on (over the relations), sorted, at most `SCREENING_ORIGIN_SAMPLE`. */
  mandates: string[];
  /** All of them. */
  mandateCount: number;
  /** The party IS a mandate itself (accepted or pending). */
  isMandate: boolean;
}

/** Origin lookup over a snapshot: built once, then one call per party (walks up the relations like `naturalPersonsBehind`, bounded by `MAX_CHAIN_DEPTH`). */
export function originLookup(snapshot: ClarificationSnapshot): (key: PartyKey) => TargetOrigin {
  const up = new Map<PartyKey, PartyKey[]>();
  for (const r of snapshot.relations) {
    const l = up.get(r.from);
    if (l) l.push(r.to);
    else up.set(r.from, [r.to]);
  }
  const mandatesOf = new Map<PartyKey, string[]>();
  for (const map of [snapshot.mandateParties, snapshot.pendingMandateParties])
    for (const id of Object.keys(map)) {
      const key = map[id] as PartyKey;
      const l = mandatesOf.get(key);
      if (l) l.push(id);
      else mandatesOf.set(key, [id]);
    }
  return (key) => {
    const out = new Set<string>();
    const seen = new Set<PartyKey>([key]);
    let level: PartyKey[] = [key];
    for (let depth = 0; depth <= MAX_CHAIN_DEPTH && level.length > 0; depth++) {
      const next: PartyKey[] = [];
      for (const k of level) {
        for (const m of mandatesOf.get(k) ?? []) out.add(m);
        for (const t of up.get(k) ?? []) {
          if (seen.has(t)) continue;
          seen.add(t);
          next.push(t);
        }
      }
      level = next;
    }
    const all = [...out].sort();
    return {
      mandates: all.slice(0, SCREENING_ORIGIN_SAMPLE),
      mandateCount: all.length,
      isMandate: mandatesOf.has(key),
    };
  };
}

export interface ScreeningFileTarget {
  name: string;
  kind: 'person' | 'gesellschaft';
  birth: string | null;
  status: 'bestaetigt' | 'vorlaeufig';
  openReasons: string[];
  mandates: string[];
  mandateCount: number;
  isMandate: boolean;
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
    notScreened: number;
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
  onlyIgnored: { name: string; kind: 'person' | 'gesellschaft'; birth: string | null }[];
}

export interface ScreeningFile {
  fileName: string;
  json: string;
  data: ScreeningFileData;
}

export const identityName = (p: PartyIdentity): string =>
  p.kind === 'gesellschaft' ? p.name : `${p.firstname} ${p.surname}`.trim();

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
  const origin = originLookup(snap);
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
      notScreened: c.screening.notScreened.length,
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
