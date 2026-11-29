import type { Reason } from '../logic/index.ts';

/** German texts of the error codes, for the person at the screen. */
export const REASON_TEXT: Record<Reason, string> = {
  'bad-date': 'Datum ungültig.',
  'bad-id': 'Nummer oder Name fehlt, oder die Nummer ist unbekannt/doppelt.',
  'unknown-legal-form': 'Rechtsform nicht in der Tabelle.',
  'unknown-risk-group': 'Risikogruppe nicht vorhanden.',
  'bad-risk-reason': 'Begründung fehlt, ist zu lang oder enthält Steuerzeichen.',
  'bad-status': 'Diese Änderung ist im aktuellen Status nicht erlaubt.',
  'bad-end':
    'Mandatsende und Aktiv-Kennzeichen passen nicht zusammen (oder die Aufbewahrungsfrist läuft noch).',
  'bad-person': 'Person ungültig (Name, Rolle, Geburtsdatum oder Zuordnung).',
  'bad-csv': 'Die Tabellendatei ist nicht lesbar (Kopfzeile, Trennzeichen oder Zeilenform).',
  'bad-backup': 'Die Datei ist beschädigt oder von einer unbekannten Version.',
  'wrong-password': 'Passwort falsch (oder Passwort zu kurz).',
  'bad-list': 'Die Sanktionslisten-Datei ist nicht lesbar.',
};
