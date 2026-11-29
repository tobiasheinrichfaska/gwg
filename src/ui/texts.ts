// Every visible text of the UI, in German, in ONE place (the code stays English). Also the texts of local-vault's gate
// (`VAULT_TEXTS_DE`) and of rad-navi's navigation (`WHEEL_TEXTS_DE`), so the app is German throughout.
import type { VaultTexts } from 'local-vault';
import type { WheelTexts } from 'rad-navi';
import type { Reason } from '../logic/index.ts';

export const APP_TITLE = 'GwG-Pflege';

/** local-vault's gate and lock settings in German (every field of `VaultTexts`; a test checks none is left English). */
export const VAULT_TEXTS_DE = {
  title: APP_TITLE,

  opening: 'Die Daten werden geöffnet …',
  lockedTitle: 'Gesperrt',
  passwordLabel: 'Kennwort',
  unlockButton: 'Entsperren',
  unlocking: 'Wird geöffnet …',
  wrongPassword: 'Falsches Kennwort.',
  forgottenHint:
    'Kennwort vergessen? Ohne Kennwort lassen sich die Daten auf diesem Gerät nicht öffnen. ' +
    '„Neu beginnen“ verwirft sie und richtet das Gerät neu ein. Was nur auf diesem Gerät lag, ist dann weg.',
  startAnewButton: 'Neu beginnen',
  startAnewConfirmLocked:
    'Alle Daten auf diesem Gerät verwerfen und das Gerät neu einrichten? Das lässt sich nicht rückgängig machen.',
  errorTitle: 'Daten nicht geöffnet',
  errorHint:
    'Die Daten bleiben unverändert. Nur wenn sie aufgegeben werden sollen: „Neu beginnen“ verwirft sie ' +
    'und richtet das Gerät neu ein.',
  startAnewConfirmError:
    'Die Daten auf diesem Gerät endgültig verwerfen und das Gerät neu einrichten? Das lässt sich nicht rückgängig machen.',
  dismissErrors: 'Gelesen',

  userLabel: 'Benutzer',
  setupTitle: 'Einrichten',
  setupInfo:
    'Die Daten auf diesem Gerät sind verschlüsselt. Wählen Sie den ersten Benutzer und ein Kennwort; ohne Kennwort lassen sie sich nicht öffnen.',
  setupButton: 'Einrichten',
  loginButton: 'Anmelden',
  wrongLogin: 'Falscher Benutzer oder falsches Kennwort.',

  lockTitle: 'App-Sperre',
  lockOnInfo: (minutes: number) =>
    `Die Sperre ist an: Beim Start und nach ${minutes} Minuten im Hintergrund fragt die App nach dem Kennwort.`,
  lockOffInfo:
    'Die Sperre ist aus: Die Daten sind auf diesem Gerät verschlüsselt, aber die App öffnet ohne Kennwort.',
  currentPassword: 'Aktuelles Kennwort',
  newPassword: 'Neues Kennwort',
  repeatPassword: 'Kennwort wiederholen',
  turnOnButton: 'Sperre einschalten',
  changePasswordButton: 'Kennwort ändern',
  turnOffButton: 'Sperre ausschalten',
  lockNowButton: 'Jetzt sperren',
  busy: 'Einen Moment …',
  lockTurnedOn: 'Die Sperre ist an.',
  passwordChanged: 'Das Kennwort wurde geändert.',
  lockTurnedOff: 'Die Sperre ist aus.',

  notStarted: 'Der Tresor wurde nicht gestartet.',
  notOpen: 'Die Daten sind noch nicht geöffnet.',
  slotUnreadable: 'Die gespeicherten Daten konnten nicht geöffnet werden.',
  notSavedUnreadable: 'Nicht gespeichert: Die vorhandenen Daten konnten nicht geöffnet werden.',
  notSaved: (reason: string) => `Nicht gespeichert: ${reason}`,
  dataUnreadable:
    'Die gespeicherten Daten lassen sich mit dem Schlüssel dieses Geräts nicht öffnen (Schlüssel fehlt oder Daten beschädigt). Es wurde nichts überschrieben.',
  keyDamaged: 'Der Schlüssel der Daten ist beschädigt.',
  keyMismatch: 'Der Schlüssel der Daten passt nicht zu diesem Gerät.',
  storageUnreachable: (reason: string) => `Der Speicher ist nicht erreichbar: ${reason}`,
  wrongCurrentPassword: 'Das aktuelle Kennwort ist falsch.',
  passwordTooShort: (min: number) =>
    `Mindestens ${min} Zeichen – ein längeres Kennwort schützt besser als eine kurze PIN.`,
  passwordsDiffer: 'Die beiden Eingaben stimmen nicht überein.',
  indexedDbUnavailable: 'IndexedDB ist nicht verfügbar',
  vaultUnreachable: 'Der Tresor ist nicht erreichbar',
  vaultNotStored: 'Tresor: nicht gespeichert',
  vaultBlocked:
    'Der Speicher wird von einem anderen Tab oder einer älteren Version der App benutzt: Bitte dort schließen und es erneut versuchen.',
  invalidRounds: (min: number, max: number) =>
    `Die Rundenzahl muss eine ganze Zahl von ${min} bis ${max} sein.`,
  ringChanged:
    'Die Benutzer wurden inzwischen woanders geändert: Bitte neu laden und erneut versuchen.',
  notUsersMode: 'Dieser Tresor hat keine Benutzer (er ist nicht im Benutzermodus).',
  notDeviceMode: 'Dieser Tresor ist im Benutzermodus: Es gibt keine Gerätesperre zu ändern.',
  alreadySetUp: 'Der Schlüsselring ist schon eingerichtet.',
  invalidUser: 'Der Benutzername ist ungültig (1 bis 64 Zeichen, keine Steuerzeichen).',
  userExists: 'Es gibt schon einen Benutzer mit diesem Namen.',
  unknownUser: 'Diesen Benutzer gibt es nicht.',
  cannotRemoveSelf: 'Sie können sich nicht selbst entfernen.',
  lastUser: 'Der letzte Benutzer kann nicht entfernt werden.',
  entryUnreadable: 'Der Schlüsseleintrag lässt sich nicht lesen.',
} satisfies VaultTexts;

/** rad-navi's navigation texts in German. */
export const WHEEL_TEXTS_DE: WheelTexts = {
  navigation: 'Hauptnavigation',
  path: 'Aktueller Weg',
  jumpToTarget: 'Zum Sprungziel',
  planned: ' (geplant, noch nicht gebaut)',
  neighbour: (name: string) => `Zur Seite ${name}`,
  backTo: (name: string) => `Zurück zu ${name}`,
  placeholderPlanned: 'Diese Seite ist geplant und noch nicht gebaut.',
  placeholder: (name: string) => `${name}: noch nicht gebaut`,
  backButton: (name: string) => `Zurück zu ${name}`,
};

export const LOCK_ACTION_LABEL = 'Sperren';

/** Name of the areas and pages in the navigation. */
export const NAV_TEXTS = {
  areas: {
    mandanten: 'Mandanten',
    klaeren: 'Klären',
    pflege: 'Pflege',
    system: 'System',
  },
  pages: {
    liste: 'Liste',
    import: 'Import',
    beziehungen: 'Beziehungen',
    rechtsformen: 'Rechtsformen',
    offene: 'Offene Fälle',
    aufgaben: 'Aufgaben',
    audit: 'Jahresaudit',
    sicherung: 'Sicherung',
    protokoll: 'Protokoll',
    info: 'Einstellungen / Info',
  },
} as const;

/** Pages that are built (everything else shows a placeholder). */
export const BUILT_PAGES = ['info', 'liste', 'import'] as const;

export type PlaceholderPageId = Exclude<keyof typeof NAV_TEXTS.pages, (typeof BUILT_PAGES)[number]>;

export interface PlaceholderText {
  /** What the page will do. */
  readonly what: string;
  /** Where it leads: what exists already below it. */
  readonly leadsTo: string;
}

/** The honest text of a page that does not exist yet: what it will be and what is already there behind it. */
export const PLACEHOLDER_TEXTS: Readonly<Record<PlaceholderPageId, PlaceholderText>> = {
  beziehungen: {
    what: 'Hier entstehen die Klärung der Beziehungen zwischen Personen und Gesellschaften und die Sanktionsprüfung ihrer Beteiligten.',
    leadsTo:
      'Dahinter liegt die getestete Klärungslogik. Entscheidungen und Regeln werden noch nicht gespeichert; der Bildschirm fehlt.',
  },
  rechtsformen: {
    what: 'Hier entsteht die Verwaltung eigener Rechtsformen und zusätzlicher Schreibweisen sowie die Beantwortung offener Rechtsform-Fragen des Imports.',
    leadsTo:
      'Dahinter liegt die getestete Logik für Rechtsformen. Das Rechtsformbuch wird noch nicht gespeichert; der Bildschirm fehlt.',
  },
  offene: {
    what: 'Hier entsteht die Liste der offenen Fälle: Befunde aus Importabgleichen, unklare Beziehungen, ungeprüfte Treffer.',
    leadsTo:
      'Dahinter liegen die gespeicherten Befunde (Teil „issues“ des Zustands). Kein Bildschirm zeigt sie bisher.',
  },
  aufgaben: {
    what: 'Hier entsteht die Aufgabenliste: Wer ist fällig, wer wird gemahnt, wer wird eskaliert.',
    leadsTo:
      'Dahinter liegen Fälligkeit und Mahnleiter als getestete Regeln. Es gibt noch keinen Arbeitsablauf und keinen Bildschirm.',
  },
  audit: {
    what: 'Hier entsteht der Assistent für das Jahresaudit (1. bis 30. November) mit Ausnahmelisten und Stichtags-Export.',
    leadsTo:
      'Dahinter liegen die Ausnahmelisten als getestete Regel. Assistent, Export und Bildschirm fehlen.',
  },
  sicherung: {
    what: 'Hier entstehen Sicherungsdatei schreiben, Sicherungsdatei lesen, Unterschiede zeigen und übernehmen.',
    leadsTo:
      'Dahinter liegen Export, strenger Import und Vergleich als getestete Logik. Die Sicherungsdatei ist unverschlüsselt (Entscheidung); der Bildschirm fehlt.',
  },
  protokoll: {
    what: 'Hier entsteht die Ansicht des Prüfprotokolls samt Archivierung alter Einträge.',
    leadsTo:
      'Dahinter liegen Protokoll, Rotation und Archivdatei als getestete Logik. Der Bildschirm fehlt.',
  },
};

export const PLACEHOLDER_UI = {
  status: 'Noch nicht gebaut',
  whatLabel: 'Was hier entsteht',
  leadsToLabel: 'Was schon dahinter liegt',
  note: 'Diese Seite ist ein Platzhalter. Sie speichert und ändert nichts.',
} as const;

export const INFO_UI = {
  title: 'Einstellungen / Info',
  intro: 'Stand der Anwendung und des gespeicherten Zustands.',
  version: 'Version',
  generation: 'Generation',
  generationNever: 'noch nie gespeichert',
  savedOn: 'Gespeichert am',
  savedOnNever: 'noch nie',
  mandates: 'Anzahl Mandate',
  swept: 'Beim Start aufgeräumte Blöcke',
  tabLock: 'Ein-Tab-Schutz',
  tabLockHeld: 'aktiv',
  tabLockUnavailable: 'nicht verfügbar (Browser ohne Web Locks): bitte nur einen Tab öffnen',
  backupNotice: 'Sicherungen sind nicht verschlüsselt.',
  backupNoticeDetail:
    'Der Zustand liegt verschlüsselt im Tresor dieses Geräts. Eine Sicherungsdatei dagegen ist Klartext; sie zu schützen (Ablage, Zugriff) ist Aufgabe des nachgelagerten Prozesses.',
  emptyTitle: 'Der Speicher ist noch leer',
  emptyText:
    'Es wurde noch nie etwas gespeichert. Die erste Speicherung legt einen leeren Stand an.',
  createButton: 'Leeren Stand jetzt anlegen',
  lockTitle: 'Sperren',
  lockButton: 'Jetzt sperren',
  lockNeedsLock:
    'Es ist keine App-Sperre eingeschaltet: Ohne Kennwort würde die App sofort wieder aufgehen. Schalten Sie unten zuerst die Sperre ein.',
  lockHint:
    'Mit eingeschalteter App-Sperre fragt die App danach wieder nach dem Kennwort. Ohne App-Sperre lässt sich nicht sperren; sie lässt sich unten einschalten.',
} as const;

export const SCREEN_TEXTS = {
  loading: 'Der gespeicherte Stand wird geladen …',
  loadErrorTitle: 'Der gespeicherte Stand konnte nicht geladen werden',
  codeLabel: 'Fehlercode',
  actionLabel: 'Was Sie tun können',
  retry: 'Neu laden',
  noOverwrite: 'Es wurde nichts verändert und nichts überschrieben.',
  replaceStart: 'Gespeicherte Daten ersetzen …',
  replaceTitle: 'Achtung: Die gespeicherten Daten werden ersetzt',
  replaceWarning:
    'Alte Daten sind dann weg. Es wird ein leerer Stand gespeichert; was bisher im Speicher lag, lässt sich danach nicht mehr lesen. Tun Sie das nur, wenn Sie die Daten aufgeben wollen oder eine Sicherungsdatei zum Wiederherstellen haben.',
  replaceConfirm: 'Ja, alte Daten sind dann weg: ersetzen',
  replaceCancel: 'Abbrechen',
  replacing: 'Wird ersetzt …',
  replaceFailed: 'Das Ersetzen war nicht möglich',
  replaceFailedHint:
    'Der Verweis auf den Stand ist vermutlich lesbar und nur ein Teil der Daten fehlt oder ist beschädigt. Dafür gibt es in dieser Version keinen Weg zum Ersetzen. Es wurde nichts verändert.',
  staleTitle: 'Ein anderer Tab hat gespeichert',
  staleText:
    'Der gespeicherte Stand hat sich geändert, seit dieser Tab ihn geladen hat. Damit nichts überschrieben wird, speichert dieser Tab nicht mehr. Bitte neu laden.',
  staleReload: 'Neu laden',
  externalTitle: 'Der Tresor wurde in einem anderen Tab verändert',
  externalStartAnew:
    'In einem anderen Tab wurde der Tresor neu begonnen (Daten verworfen). Dieser Tab hält noch den alten Schlüssel und darf nichts mehr speichern.',
  externalKeys:
    'In einem anderen Tab wurden die Schlüssel oder die App-Sperre geändert. Dieser Tab arbeitet mit dem alten Stand der Schlüssel.',
  externalReload: 'Neu laden',
  externalLock: 'Sperren und neu anmelden',
  tabTakenTitle: 'gwg ist schon in einem anderen Tab geöffnet',
  tabTakenText:
    'Damit kein Stand verloren geht, arbeitet gwg nur in einem Tab. Bitte in dem anderen Tab weiterarbeiten oder ihn schließen.',
  tabTakenRetry: 'Erneut prüfen',
  tabChecking: 'Es wird geprüft, ob gwg schon in einem anderen Tab geöffnet ist …',
  tabUnavailableHint:
    'Hinweis: Dieser Browser kann nicht prüfen, ob gwg in einem anderen Tab offen ist. Bitte nur einen Tab öffnen, sonst kann ein Stand verloren gehen.',
} as const;

export const NOTICE_TEXTS = {
  saving: 'speichert …',
  recoveredTitle: 'Älterer Stand geladen',
  recovered: (generation: number, reasonText: string) =>
    `Der zuletzt gespeicherte Stand (Generation ${generation}) war beschädigt (${reasonText}). Geladen wurde der Stand davor. Änderungen aus der letzten Speicherung können fehlen. Bitte prüfen.`,
  leftoversTitle: 'Aufräumen unvollständig',
  leftovers: (n: number) =>
    `Die Speicherung hat geklappt, aber ${n} alte Speicherstände ließen sich nicht löschen. Die nächste Speicherung versucht es erneut.`,
  saveErrorTitle: 'Nicht gespeichert',
  saveErrorKept: 'Der zuletzt gespeicherte Stand ist unverändert.',
  read: 'Gelesen',
  close: 'Schließen',
  prefixAlert: 'Achtung:',
  prefixError: 'Fehler:',
  prefixInfo: 'Hinweis:',
} as const;

/** What is wrong, per error code. Total over `Reason`: a new code without a text does not compile. */
export const REASON_TEXTS: Readonly<Record<Reason, string>> = {
  'storage-failed':
    'Der Speicher dieses Geräts antwortet nicht oder lässt sich nicht lesen oder schreiben.',
  'storage-full': 'Der Speicher des Browsers ist voll.',
  'bad-response':
    'Der Verweis auf den gespeicherten Stand fehlt oder ist unlesbar, oder ein Teil des Standes fehlt.',
  'bad-checksum':
    'Ein Teil der gespeicherten Daten ist beschädigt (die Prüfsumme stimmt nicht), und es gibt keinen brauchbaren früheren Stand.',
  'stale-state':
    'Der gespeicherte Stand hat sich geändert, seit er geladen wurde (ein anderer Tab hat gespeichert).',
  'bad-date': 'Ein gespeichertes Datum ist ungültig.',
  'bad-id': 'Eine gespeicherte Kennung ist ungültig.',
  'unknown-legal-form': 'Ein gespeichertes Mandat nutzt eine unbekannte Rechtsform.',
  'unknown-risk-group': 'Ein gespeichertes Mandat nutzt eine unbekannte Risikogruppe.',
  'bad-risk-reason': 'Eine gespeicherte Begründung ist ungültig.',
  'bad-status': 'Ein gespeicherter Status ist ungültig.',
  'bad-end': 'Ein gespeichertes Enddatum ist ungültig.',
  'bad-quote': 'Gespeicherte Daten enthalten eine fehlerhafte Anführung.',
  'bad-row-width': 'Gespeicherte Daten enthalten eine Zeile mit falscher Spaltenzahl.',
  'bad-separator': 'Gespeicherte Daten enthalten ein falsches Trennzeichen.',
  'bad-header': 'Gespeicherte Daten enthalten eine fehlerhafte Kopfzeile.',
  'too-large': 'Gespeicherte Daten sind größer als erlaubt.',
  'bad-role': 'Gespeicherte Daten enthalten eine ungültige Rolle.',
  'not-natural-person': 'Gespeicherte Daten enthalten eine ungültige Personenangabe.',
  'unknown-mandate': 'Gespeicherte Daten verweisen auf ein unbekanntes Mandat.',
  'duplicate-id': 'Gespeicherte Daten enthalten eine doppelte Kennung.',
  'fetch-failed': 'Ein Abruf ist fehlgeschlagen.',
  'ambiguous-relationship': 'Gespeicherte Daten enthalten eine mehrdeutige Beziehung.',
  'bad-decision': 'Gespeicherte Entscheidungen sind ungültig.',
  'core-role-rule': 'Gespeicherte Regeln verstoßen gegen die Kernrollen-Sperre.',
  'needs-confirmation': 'Gespeicherte Entscheidungen oder Regeln ohne nötige Bestätigung.',
  'bad-form': 'Das gespeicherte Rechtsformbuch ist ungültig.',
  'bad-form-reason': 'Eine gespeicherte Begründung zu einer Rechtsform ist ungültig.',
  'duplicate-form': 'Das gespeicherte Rechtsformbuch enthält eine Form doppelt.',
  'alias-collision': 'Das gespeicherte Rechtsformbuch enthält eine doppelt belegte Schreibweise.',
  'builtin-form': 'Das gespeicherte Rechtsformbuch ändert eine eingebaute Rechtsform.',
  'form-in-use': 'Das gespeicherte Rechtsformbuch entfernt eine noch benutzte Form.',
};

const STORAGE_ACTION =
  'Seite neu laden. Hilft das nicht: Browser neu starten, freien Speicherplatz prüfen und nicht in einem privaten Fenster arbeiten.';
const DAMAGED_ACTION =
  'Nicht weiterarbeiten und nichts überschreiben. Zuerst eine Sicherungsdatei suchen, falls es eine gibt (das Einspielen ist noch nicht gebaut). Nach dem Neuladen noch einmal versuchen.';
const LOST_POINTER_ACTION =
  'Nicht weiterarbeiten und nichts überschreiben. Zuerst eine Sicherungsdatei suchen, falls es eine gibt. Nach dem Neuladen noch einmal versuchen. Nur wenn die Daten aufgegeben werden sollen, lässt sich der Speicher unten ersetzen.';

/** What to do, per error code. */
export const REASON_ACTIONS: Readonly<Record<Reason, string>> = Object.fromEntries(
  (Object.keys(REASON_TEXTS) as Reason[]).map((r) => [
    r,
    r === 'storage-failed'
      ? STORAGE_ACTION
      : r === 'storage-full'
        ? 'Platz im Browser schaffen (andere Seiten oder Daten löschen), dann neu laden. Es wurde nichts verändert.'
        : r === 'stale-state'
          ? 'Neu laden. Danach arbeiten Sie mit dem Stand, den der andere Tab gespeichert hat.'
          : r === 'bad-response'
            ? LOST_POINTER_ACTION
            : DAMAGED_ACTION,
  ]),
) as Record<Reason, string>;

/**
 * Codes for which "replace the stored data" is offered (after a double confirmation, never automatically): only
 * 'bad-response' (pointer lost or unreadable), the one case `saveState` with `replaceBroken` can replace. A damaged part behind a
 * readable pointer ('bad-checksum') cannot be replaced that way.
 */
export const REPLACEABLE_REASONS: readonly Reason[] = ['bad-response'];

/** 'YYYY-MM-DD' as 'TT.MM.JJJJ' (display only; anything else is shown as it is). */
export function formatDateDe(key: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  return m ? `${m[3]}.${m[2]}.${m[1]}` : key;
}

/** Import page: what a rejected row or a failed read means (total over `Reason`; the storage texts above do not fit here). */
export const IMPORT_REASON_TEXTS: Readonly<Record<Reason, string>> = {
  'bad-date':
    'Ein Datum ist ungültig (erlaubt: TT.MM.JJJJ oder JJJJ-MM-TT, nur echte Kalendertage).',
  'bad-id': 'Nummer oder Name fehlt oder ist unbrauchbar.',
  'unknown-legal-form':
    'Die Rechtsform ist unbekannt. Die Rechtsformen-Verwaltung folgt; bis dahin bleibt die Zeile abgelehnt.',
  'unknown-risk-group': 'Die Risikogruppe ist unbekannt.',
  'bad-risk-reason': 'Die Begründung der Risikogruppe ist ungültig.',
  'bad-status': 'Der Status (aktiv/inaktiv) ist nicht lesbar.',
  'bad-end': 'Das Mandatsende passt nicht zum Status.',
  'bad-quote': 'Anführungszeichen fehlerhaft oder nicht geschlossen.',
  'bad-row-width': 'Die Zeile hat eine andere Spaltenzahl als die Kopfzeile.',
  'bad-separator': 'Das Trennzeichen ist nicht erkennbar. Bitte unten eines wählen.',
  'bad-header':
    'Die Kopfzeile fehlt, ist doppelt belegt oder enthält nicht die erwarteten Spalten.',
  'too-large': 'Die Datei oder ein Feld ist größer als erlaubt.',
  'bad-role': 'Die Rolle der Person ist leer oder unbrauchbar.',
  'not-natural-person': 'Die Angabe passt nicht zu einer natürlichen Person.',
  'unknown-mandate': 'Die Mandantennummer kommt in der Mandantenliste nicht vor.',
  'duplicate-id': 'Die Nummer steht mehrfach vor; keine der Zeilen wird übernommen.',
  'fetch-failed': 'Ein Abruf ist fehlgeschlagen.',
  'bad-response': 'Die Antwort ist unlesbar oder unvollständig.',
  'ambiguous-relationship': 'Die Beziehung ist mehrdeutig.',
  'bad-decision': 'Eine Entscheidung ist ungültig.',
  'core-role-rule': 'Eine Regel verstößt gegen die Kernrollen-Sperre.',
  'needs-confirmation': 'Es fehlt eine Bestätigung.',
  'bad-form': 'Die Rechtsform ist ungültig.',
  'bad-form-reason': 'Die Begründung zur Rechtsform ist ungültig.',
  'duplicate-form': 'Die Rechtsform kommt doppelt vor.',
  'alias-collision': 'Die Schreibweise gehört schon zu einer anderen Rechtsform.',
  'builtin-form': 'Eine eingebaute Rechtsform lässt sich nicht ändern.',
  'form-in-use': 'Die Rechtsform wird noch benutzt.',
  'stale-state':
    'Der gespeicherte Stand hat sich seit der Vorschau geändert. Nichts wurde gespeichert. Bitte die Datei erneut einlesen.',
  'storage-failed': 'Der Speicher dieses Geräts antwortet nicht. Nichts wurde gespeichert.',
  'storage-full': 'Der Speicher des Browsers ist voll. Nichts wurde gespeichert.',
  'bad-checksum': 'Ein gespeicherter Teil ist beschädigt. Nichts wurde gespeichert.',
};

/** Why the merge could not be applied or saved (falls back to `IMPORT_REASON_TEXTS`). */
export const APPLY_ERROR_TEXTS: Readonly<Partial<Record<Reason, string>>> = {
  'too-large':
    'Zu groß: Das Protokoll (oder die Liste der offenen Fälle) ist voll. Es wurde nichts gespeichert. Das Archivieren des Protokolls hat noch keinen Bildschirm: Den Import in kleineren Teilen einspielen oder den Betreuer der Anwendung fragen.',
  'duplicate-id':
    'Eine Nummer steht mehrfach vor (im gespeicherten Stand oder im Import). Der Import wird nicht übernommen; die Befunde lassen sich speichern.',
};

export const IMPORT_UI = {
  title: 'Mandanten einlesen',
  intro:
    'Mandantenliste aus einer CSV-Datei einlesen und mit dem gespeicherten Stand abgleichen. Die Datei bleibt auf diesem Gerät; es wird nichts gesendet.',
  noFetch: 'DATEV-Abruf folgt. Bis dahin ist die CSV-Datei der Weg.',
  stepFile: '1. Datei wählen',
  stepResult: '2. Was wurde gelesen?',
  stepScope: '3. Abgleich',
  stepPreview: '4. Vorschau prüfen',
  mandatesFile: 'Mandanten-CSV',
  personsFile: 'Personen-CSV (optional)',
  noFile: 'Keine Datei gewählt',
  fileChosen: (name: string, bytes: number) => `${name} (${bytes.toLocaleString('de-DE')} Bytes)`,
  encodingLabel: 'Zeichenkodierung',
  encodingUtf8: 'UTF-8 (Standard, BOM wird erkannt)',
  encodingAnsi: 'Windows-1252 (ANSI, häufig bei DATEV-Exporten)',
  separatorLabel: 'Trennzeichen',
  separatorAuto: 'automatisch',
  separatorNames: { ';': 'Semikolon ;', ',': 'Komma ,', '\t': 'Tabulator' } as Record<
    string,
    string
  >,
  separatorDetected: (name: string) => `Erkannt: ${name}`,
  separatorNone: 'Kein Trennzeichen erkannt: bitte eines wählen.',
  encodingInvalid: (file: string) =>
    `${file}: Die Datei ist kein gültiges UTF-8 und sieht nach Windows-1252 aus. Bitte oben „Windows-1252“ wählen. Es wurde nichts gelesen.`,
  looksUtf8: (file: string) =>
    `${file}: Die Datei sieht in dieser Kodierung kaputt aus (z. B. Ã¤ statt ä). Bitte die Kodierung ändern (vermutlich „UTF-8“).`,
  mojibakeBlocked:
    'Übernehmen ist gesperrt, solange die Kodierung kaputt aussieht. Die Vorschau zeigt nur, was daraus würde.',
  utf16Invalid: (file: string) =>
    `${file}: Die Datei beginnt wie UTF-16, ist aber kein gültiges UTF-16 (oder UTF-32). Bitte als CSV in UTF-8 oder Windows-1252 speichern. Es wurde nichts gelesen.`,
  readAsUtf16: (file: string, order: string) => `${file}: als UTF-16 gelesen (${order}).`,
  utf16Orders: { 'utf-16le': 'Little Endian', 'utf-16be': 'Big Endian' } as Record<string, string>,
  encodingNote:
    'UTF-16 wird nur erkannt, wenn die Datei mit der Kennung (BOM) beginnt; ohne Kennung bitte als UTF-8 oder Windows-1252 speichern.',
  fileTooLarge: (name: string, limitMb: number) =>
    `${name}: Die Datei ist zu groß (mehr als ${limitMb} MB). Sie wurde nicht eingelesen.`,
  fileMandates: 'Mandanten-Datei',
  filePersons: 'Personen-Datei',
  readFailed: 'Die Datei lässt sich nicht lesen',
  readButton: 'Datei einlesen',
  reading: 'Wird gelesen …',
  numbersTitle: 'Zahlen',
  taken: 'übernommen',
  rejected: 'abgelehnt',
  duplicates: 'doppelt (Nummern)',
  unread: 'nicht gelesen (Zeilen ohne lesbare Nummer)',
  emptyBanner: 'KEINE MANDATE GELESEN',
  emptyText:
    '0 Mandate gelesen: das heißt NICHT, dass alle verschwunden sind. Die Datei war leer, falsch oder nicht lesbar. Es gibt nichts zu übernehmen.',
  incompleteBanner: 'DATEI UNVOLLSTÄNDIG GELESEN',
  incompleteQuote: (line: number, lines: number) =>
    `Offenes Anführungszeichen ab Zeile ${line}, ${lines} ${lines === 1 ? 'Zeile' : 'Zeilen'} verschluckt.`,
  incompleteText:
    'Der Stand ist nicht vollständig. Er beweist nicht, dass etwas verschwunden ist, und ist nicht der ganze Bestand. Besser: Datei in der Quelle korrigieren und neu einlesen.',
  unreadWarn: (n: number) =>
    `${n} ${n === 1 ? 'Zeile hat' : 'Zeilen haben'} keine lesbare Nummer: Es kann nicht festgestellt werden, ob ein Mandat verschwunden ist.`,
  rejectedTitle: 'Abgelehnte Zeilen',
  rejectedLine: (line: number, source: string) => `Zeile ${line} (${source})`,
  sources: { mandates: 'Mandanten', persons: 'Personen', worker: 'Abruf' } as Record<
    string,
    string
  >,
  showMore: (n: number) => `weitere anzeigen (${n} übrig)`,
  duplicatesTitle: 'Doppelte Nummern',
  duplicateLine: (id: string, lines: number[]) => `${id}: Zeilen ${lines.join(', ')}`,
  questionsTitle: 'Rechtsformen-Fragen',
  questionsText:
    'Diese Schreibweisen von Rechtsformen sind unbekannt. Die Zeilen sind abgelehnt, bis die Schreibweise zugeordnet ist. Rechtsformen-Verwaltung folgt.',
  questionLine: (text: string, count: number, examples: string[]) =>
    `„${text === '' ? '(leer)' : text}“: ${count}×, z. B. Mandat ${examples.join(', ')}`,
  unscreenedTitle: 'Beteiligte ohne Sanktionsprüfung',
  unscreenedText: (n: number) =>
    `${n} ${n === 1 ? 'Beteiligter' : 'Beteiligte'} aus abgelehnten Zeilen ${n === 1 ? 'wird' : 'werden'} noch nicht geprüft. Die Zeilen in der Quelle korrigieren und neu einlesen.`,
  personsInfo: (n: number) =>
    `Personen-Datei: ${n} Beziehungen gelesen. Sie werden noch nicht gespeichert (Klärliste folgt); gespeichert werden nur die Mandate.`,
  scopeTitle: 'Enthält diese Datei ALLE Mandanten oder nur aktive?',
  scopeOnlyActive: 'Nur aktive Mandanten (Standard, vorsichtig)',
  scopeOnlyActiveHelp:
    'Ein gespeichertes, inaktives Mandat, das in der Datei fehlt, löst keinen Alarm aus.',
  scopeAll: 'ALLE Mandanten (die Datei ist der ganze Bestand)',
  scopeAllHelp:
    'Nur wählen, wenn es sicher ist: Jedes gespeicherte Mandat, das in der Datei fehlt, gilt als verschwunden und wird als offener Fall gemerkt (gelöscht wird nie etwas).',
  previewButton: 'Abgleich berechnen',
  firstImportTitle: 'Erster Import in einen leeren Stand',
  firstImportText:
    'Alle Mandate sind neu. Identifizierung steht auf „leer“, Risikogruppen sind noch nicht gesetzt: Die Liste zeigt sie als „nicht eingestuft“. Risikogruppe, PEP und Identifizierung müssen noch gesetzt werden (Bearbeiten folgt).',
  previewTitle: 'Vorschau: Das würde passieren',
  previewNote: 'Es wurde noch nichts gespeichert.',
  unchangedLine: (n: number) => `Unverändert: ${n}`,
  groupAdded: 'Neu',
  groupChanged: 'Geändert',
  groupVanished: 'Verschwunden (nicht gesehen im vollständigen Import)',
  groupNotInScope: 'Nicht im Umfang (inaktiv, nicht in der Datei, kein Alarm)',
  groupNotRead: 'Nicht gelesen (nur in abgelehnter Zeile gesehen)',
  groupUnconfirmed: 'Unbestätigt (Datei leer oder unvollständig)',
  groupInvalid: 'Ungültig nach Abgleich (nicht übernommen)',
  groupConflicts: 'Konflikte (Nummer mehrfach, nicht abgeglichen)',
  groupNotes: 'Hinweise',
  groupHelp: {
    vanished: 'Bleiben gespeichert (Aufbewahrungsfristen). Es wird ein offener Fall vermerkt.',
    notInScope: 'Bleiben unverändert gespeichert.',
    notRead: 'Bleiben unverändert gespeichert. Die Quelle klären.',
    unconfirmed: 'Ob sie verschwunden sind, ist unbekannt. Es bleibt alles gespeichert.',
    invalid: 'Der gespeicherte Stand bleibt; der Vorschlag wird als offener Fall vermerkt.',
    conflicts: 'Solange eine Nummer mehrfach vorkommt, kann der Import nicht übernommen werden.',
  },
  dutyChanged: 'Prüfpflichten ändern sich: Mandat prüfen',
  dutyDetail: (oldType: string, newType: string, oldReg: boolean, newReg: boolean) =>
    `Prüftyp ${oldType} → ${newType}; Registerabruf ${oldReg ? 'ja' : 'nein'} → ${newReg ? 'ja' : 'nein'}`,
  dutyTypeUnknown: 'unbekannt',
  fieldLabels: {
    name: 'Name',
    legalForm: 'Rechtsform',
    active: 'Status',
    endedOn: 'Mandatsende',
  } as Record<string, string>,
  valueNone: '(leer)',
  valueActive: 'aktiv',
  valueInactive: 'inaktiv',
  effects: {
    'rechtsform-geaendert': 'Rechtsform geändert',
    reaktiviert: 'Reaktiviert',
    beendet: 'Beendet',
    'name-geaendert': 'Name geändert',
  } as Record<string, string>,
  retentionChange: (before: string, after: string) => `Löschfälligkeit: ${before} → ${after}`,
  retentionNone: 'keine',
  confirmLabel: 'Ich habe die Vorschau geprüft',
  applyButton: 'Übernehmen',
  applying: 'Wird gespeichert …',
  applyBlockedEmpty: 'Es gibt nichts zu übernehmen (keine Mandate gelesen).',
  applyBlockedConflicts: 'Übernehmen nicht möglich: Eine Nummer kommt mehrfach vor.',
  issuesButton: 'Nur Befunde speichern (Import nicht übernehmen)',
  applyFailed: 'Nicht gespeichert',
  restart: 'Neue Datei einlesen',
  doneTitle: 'Import abgeschlossen',
  doneIssuesTitle: 'Befunde gespeichert, Mandate unverändert',
  doneText: (generation: number) => `Gespeichert als Generation ${generation}.`,
  doneAdded: 'neu übernommen',
  doneChanged: 'geändert',
  doneVanished: 'als verschwunden vermerkt',
  doneNotRead: 'als nicht gelesen vermerkt',
  doneInvalid: 'nicht übernommen (ungültig)',
  doneDuties: 'mit geänderten Prüfpflichten (bitte prüfen)',
  doneToList: 'Die Mandate stehen jetzt unter „Mandanten › Liste“.',
  doneLogged: 'Jede Änderung ist im Protokoll vermerkt (alter und neuer Wert).',
} as const;

export const LIST_UI = {
  title: 'Mandantenliste',
  emptyTitle: 'Noch keine Mandate',
  emptyText: 'Der Stand enthält noch keine Mandate. Sie kommen über „Mandanten › Import“.',
  issuesHint: (n: number) =>
    n === 0
      ? 'Keine offenen Fälle.'
      : `Offene Fälle: ${n} (Anzeige unter „Klären › Offene Fälle“ folgt)`,
  searchLabel: 'Suche (Nummer oder Name)',
  filterLabel: 'Anzeigen',
  sortLabel: 'Sortieren nach',
  directionAsc: 'aufsteigend',
  directionDesc: 'absteigend',
  filters: {
    alle: 'Alle',
    aktiv: 'Aktive',
    ueberfaellig: 'Überfällig',
    'nicht-eingestuft': 'Nicht eingestuft',
    'nicht-identifiziert': 'Nicht identifiziert',
    'audit-unclassified': 'Audit: ohne Risikogruppe',
    'audit-unidentified': 'Audit: Identifizierung leer',
    'audit-stalled': 'Audit: Identifizierung offen',
    'audit-overdue': 'Audit: Prüfung überfällig',
    'audit-invalid': 'Audit: ungültiger Datensatz',
  } as Record<string, string>,
  sorts: {
    nummer: 'Nummer',
    name: 'Name',
    pruefung: 'Prüftermin',
    loeschung: 'Löschfälligkeit',
  } as Record<string, string>,
  count: (shown: number, total: number) =>
    shown === total ? `${total} Mandate` : `${shown} von ${total} Mandaten`,
  noMatch: 'Kein Mandat passt zu Filter und Suche.',
  status: { aktiv: 'aktiv', inaktiv: 'inaktiv', beendet: 'beendet' } as Record<string, string>,
  idStatus: {
    leer: 'Identifizierung leer',
    unvollstaendig: 'Identifizierung unvollständig',
    vollstaendig: 'identifiziert',
    eskalation: 'Identifizierung eskaliert',
    gekuendigt: 'gekündigt',
  } as Record<string, string>,
  risk: (cls: string | null, pep: boolean) =>
    cls === null ? 'Risiko: nicht eingestuft' : `Risiko: ${cls}${pep ? ' (PEP)' : ''}`,
  noReview: 'Prüftermin: keiner',
  reviewDate: (date: string) => `Prüftermin ${date}`,
  dueOverdue: (days: number) =>
    `ÜBERFÄLLIG seit ${Math.abs(days)} ${Math.abs(days) === 1 ? 'Tag' : 'Tagen'}`,
  dueToday: 'FÄLLIG heute',
  dueSoon: (days: number) => `FÄLLIG in ${days} ${days === 1 ? 'Tag' : 'Tagen'}`,
  invalidRecord: 'Datensatz ungültig',
  dunning: {
    keine: 'keine',
    erinnerung: 'Erinnerung',
    androhung: 'Androhung',
    eskalation: 'Eskalation',
  } as Record<string, string>,
  dunningLabel: (stage: string) => `Mahnung: ${stage}`,
  retention: (date: string, due: boolean) =>
    due ? `LÖSCHFÄLLIG seit ${date}` : `Löschen ab ${date}`,
  openRow: (id: string, name: string) => `Mandat ${id} ${name}: Einzelheiten öffnen`,
  editHint:
    'Bearbeiten folgt: Risikogruppe, PEP und Identifizierung lassen sich hier noch nicht ändern.',
  back: 'Zurück zur Liste',
  detailTitle: (id: string) => `Mandat ${id}`,
  detailDuplicate:
    'Achtung: Diese Nummer steht mehrfach im gespeicherten Stand. Gezeigt wird der erste Eintrag.',
  fields: {
    id: 'Nummer',
    name: 'Name',
    legalForm: 'Rechtsform',
    status: 'Status',
    active: 'In DATEV aktiv',
    idStatus: 'Identifizierung',
    riskGroup: 'Risikogruppe',
    riskClass: 'Risikoklasse',
    riskReason: 'Begründung zur Risikogruppe',
    isPep: 'PEP',
    firstRequestOn: 'Erste Anforderung',
    lastCheckOn: 'Letzte Prüfung',
    endedOn: 'Mandatsende',
  } as Record<string, string>,
  yes: 'ja',
  no: 'nein',
  none: '–',
  notClassified: 'nicht eingestuft',
  deadlinesTitle: 'Fristen',
  nextReview: 'Nächster Prüftermin',
  dunningStage: 'Mahnstufe',
  retentionFrom: 'Löschfälligkeit',
  auditTitle: 'Jahresaudit',
  auditNone: 'In keiner Ausnahmeliste.',
  auditLists: {
    unclassified: 'ohne Risikogruppe',
    unidentified: 'Identifizierung leer',
    stalled: 'Identifizierung offen',
    overdue: 'Prüfung überfällig',
    invalid: 'ungültiger Datensatz',
  } as Record<string, string>,
  issuesTitle: 'Offene Fälle zu dieser Nummer',
  issuesNone: 'Keine.',
  issueKinds: {
    ungueltig: 'ungültig',
    verschwunden: 'verschwunden',
    doppelt: 'doppelt',
    'nicht-gelesen': 'nicht gelesen',
  } as Record<string, string>,
  issueLine: (kind: string, since: string, text: string) => `${kind} seit ${since}: ${text}`,
  logTitle: 'Protokolleinträge zu dieser Nummer',
  logNone: 'Keine.',
  logChange: (field: string, before: string, after: string) => `${field}: ${before} → ${after}`,
} as const;
