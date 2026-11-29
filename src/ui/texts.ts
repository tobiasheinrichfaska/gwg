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

export type PlaceholderPageId = Exclude<keyof typeof NAV_TEXTS.pages, 'info'>;

export interface PlaceholderText {
  /** What the page will do. */
  readonly what: string;
  /** Where it leads: what exists already below it. */
  readonly leadsTo: string;
}

/** The honest text of a page that does not exist yet: what it will be and what is already there behind it. */
export const PLACEHOLDER_TEXTS: Readonly<Record<PlaceholderPageId, PlaceholderText>> = {
  liste: {
    what: 'Hier entsteht die Mandantenliste mit Risikoklasse, Identifizierungsstatus und nächstem Prüftermin.',
    leadsTo:
      'Dahinter liegt die fertige und getestete Fachlogik (Prüftyp, Risikoklasse, Prüftermin, Mahnstufe). Der Bildschirm fehlt.',
  },
  import: {
    what: 'Hier entsteht das Einlesen der Mandantenliste (DATEV-Abruf oder CSV) samt Abgleich mit dem gespeicherten Stand.',
    leadsTo:
      'Dahinter liegen Einlesen und Abgleich als getestete Logik. Es gibt noch keinen Abruf beim DATEV-Worker und keinen Bildschirm.',
  },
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
