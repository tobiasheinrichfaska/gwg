// Every visible text of the UI, in German, in ONE place (the code stays English). Also the texts of local-vault's gate
// (`VAULT_TEXTS_DE`) and of rad-navi's navigation (`WHEEL_TEXTS_DE`), so the app is German throughout.
import type { VaultTexts } from 'local-vault';
import type { WheelTexts } from 'rad-navi';
import type { Reason } from '../logic/index.ts';
import { SANCTION_CONFIRMED_NOTICE, SANCTION_FORMAT_WARNING } from '../logic/config.ts';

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
    pruefung: 'Prüfung',
    pflege: 'Pflege',
    system: 'System',
  },
  pages: {
    liste: 'Liste',
    import: 'Import',
    beziehungen: 'Beziehungen',
    rechtsformen: 'Rechtsformen',
    offene: 'Offene Fälle',
    pruefziele: 'Prüfziele',
    sanktionsliste: 'Sanktionsliste',
    abgleich: 'Abgleich',
    aufgaben: 'Aufgaben',
    audit: 'Jahresaudit',
    risikogruppen: 'Risikogruppen',
    sicherung: 'Sicherung',
    protokoll: 'Protokoll',
    info: 'Einstellungen / Info',
  },
} as const;

/** Pages that are built (everything else shows a placeholder). */
export const BUILT_PAGES = [
  'info',
  'liste',
  'import',
  'risikogruppen',
  'aufgaben',
  'audit',
  'beziehungen',
  'rechtsformen',
  'offene',
  'pruefziele',
  'sanktionsliste',
  'abgleich',
  'sicherung',
  'protokoll',
] as const;

export type PlaceholderPageId = Exclude<keyof typeof NAV_TEXTS.pages, (typeof BUILT_PAGES)[number]>;

export interface PlaceholderText {
  /** What the page will do. */
  readonly what: string;
  /** Where it leads: what exists already below it. */
  readonly leadsTo: string;
}

/** The honest text of a page that does not exist yet: what it will be and what is already there behind it. */
/** Empty since round 33: every page is built. The mechanism stays (a new planned page adds its text here). */
export const PLACEHOLDER_TEXTS: Readonly<Record<string, PlaceholderText>> = {};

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
  lastBackup: 'Letzte Sicherung',
  lastBackupNever: 'noch nie',
  lastBackupOn: (date: string, days: number) =>
    days <= 0 ? `${date} (heute)` : `${date} (vor ${days} ${days === 1 ? 'Tag' : 'Tagen'})`,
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
    'Der Verweis auf den Stand ist vermutlich lesbar und nur ein Teil der Daten fehlt oder ist beschädigt. Ein leerer Stand ersetzt das nicht; mit einer Sicherungsdatei geht es über „Aus Sicherung wiederherstellen“. Es wurde nichts verändert.',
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
  'field-not-editable': 'Gespeicherte Daten enthalten ein Feld, das sich nicht ändern lässt.',
  'bad-transition': 'Ein gespeicherter Statuswechsel ist nicht erlaubt.',
  'bad-edit-reason': 'Eine gespeicherte Begründung einer Änderung ist ungültig.',
  'bad-risk-group': 'Eine gespeicherte Risikogruppe ist ungültig.',
  'group-in-use': 'Gespeicherte Daten entfernen eine noch benutzte Risikogruppe.',
  'retention-not-reached': 'Ein gespeicherter Löschvermerk steht vor dem Löschtermin.',
  'bad-sanction-list': 'Die gespeicherte Sanktionsliste ist beschädigt oder unlesbar.',
  'bad-sanction-decision': 'Gespeicherte Sanktions-Entscheidungen sind ungültig.',
};

const STORAGE_ACTION =
  'Seite neu laden. Hilft das nicht: Browser neu starten, freien Speicherplatz prüfen und nicht in einem privaten Fenster arbeiten.';
const DAMAGED_ACTION =
  'Nicht weiterarbeiten und nichts überschreiben. Zuerst eine Sicherungsdatei suchen, falls es eine gibt; unten lässt sie sich einspielen („Aus Sicherung wiederherstellen“). Nach dem Neuladen noch einmal versuchen.';
const LOST_POINTER_ACTION =
  'Nicht weiterarbeiten und nichts überschreiben. Zuerst eine Sicherungsdatei suchen, falls es eine gibt; unten lässt sie sich einspielen („Aus Sicherung wiederherstellen“). Nach dem Neuladen noch einmal versuchen. Nur wenn die Daten aufgegeben werden sollen, lässt sich der Speicher unten durch einen leeren Stand ersetzen.';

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
/** A list birth date for display: the circa mark '~1958' reads 'ca. 1958'. */
export const listBirthText = (b: string): string => (b.startsWith('~') ? `ca. ${b.slice(1)}` : b);

const DISPLAY_CONTROLS = new RegExp(
  // eslint-disable-next-line no-misleading-character-class
  '[\\u0080-\\u009F\\u00AD\\u061C\\u115F\\u1160\\u17B4\\u17B5\\u180E\\u200B-\\u200F\\u2028-\\u202E\\u2060-\\u206F\\u3164\\uFE00-\\uFE0F\\uFEFF\\uFFA0\\uFFF9-\\uFFFB]',
  'g',
);

/**
 * Shows invisible and bidirectional control characters of a name (U+202E right-to-left override, isolates, marks, zero-width characters, soft hyphen, BOM, ...)
 * as a visible marker `⟦U+202E⟧` instead of rendering them: such a character can reorder or hide parts of a name on the screen. DISPLAY ONLY: the names that are
 * compared and stored stay unchanged.
 */
export function showControls(text: string): string {
  return text.replace(
    DISPLAY_CONTROLS,
    (c) => `⟦U+${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}⟧`,
  );
}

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
    'Die Rechtsform ist unbekannt. Ordnen Sie sie unter „Klären › Rechtsformen“ zu; bis dahin bleibt die Zeile abgelehnt.',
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
  'field-not-editable': 'Dieses Feld lässt sich nicht ändern.',
  'bad-transition': 'Dieser Statuswechsel ist nicht vorgesehen.',
  'bad-edit-reason': 'Die Begründung fehlt oder ist ungültig.',
  'bad-risk-group': 'Die Risikogruppe ist ungültig.',
  'group-in-use': 'Die Risikogruppe wird noch benutzt.',
  'retention-not-reached':
    'Die Löschfrist ist noch nicht erreicht: ein Vermerk „erledigt“ ist erst ab dem Löschtermin möglich.',
  'stale-state':
    'Der gespeicherte Stand hat sich seit der Vorschau geändert. Nichts wurde gespeichert. Bitte die Datei erneut einlesen.',
  'storage-failed': 'Der Speicher dieses Geräts antwortet nicht. Nichts wurde gespeichert.',
  'storage-full': 'Der Speicher des Browsers ist voll. Nichts wurde gespeichert.',
  'bad-checksum': 'Ein gespeicherter Teil ist beschädigt. Nichts wurde gespeichert.',
  'bad-sanction-list':
    'Die Sanktionsliste ist nicht lesbar oder beschädigt. Nichts wurde gespeichert.',
  'bad-sanction-decision':
    'Die Entscheidung ist ungültig oder unvollständig. Nichts wurde gespeichert.',
};

/** Why the merge could not be applied or saved (falls back to `IMPORT_REASON_TEXTS`). */
export const APPLY_ERROR_TEXTS: Readonly<Partial<Record<Reason, string>>> = {
  'too-large':
    'Zu groß: Das Protokoll (oder die Liste der offenen Fälle) ist voll. Es wurde nichts gespeichert. Das Archivieren des Protokolls hat noch keinen Bildschirm: Den Import in kleineren Teilen einspielen oder den Betreuer der Anwendung fragen.',
  'duplicate-id':
    'Eine Nummer steht mehrfach vor (im gespeicherten Stand oder im Import). Der Import wird nicht übernommen; die Befunde lassen sich speichern.',
};

/** Why an edit of the gwg fields or of the risk groups was refused or not saved (falls back to `IMPORT_REASON_TEXTS`, which covers every code). */
export const EDIT_REASON_TEXTS: Readonly<Partial<Record<Reason, string>>> = {
  'field-not-editable': 'Dieses Feld kommt aus DATEV und lässt sich hier nicht ändern.',
  'bad-transition':
    'Dieser Wechsel der Identifizierung ist nicht vorgesehen. Erlaubt sind nur die Schritte, die die Auswahl anbietet.',
  'bad-edit-reason':
    'Die Begründung fehlt oder ist ungültig (mindestens 3 Buchstaben oder Ziffern, höchstens 500 Zeichen, keine Steuerzeichen).',
  'bad-risk-group':
    'Die Risikogruppe ist ungültig: Kennung wie „X-01“ (ein bis drei Großbuchstaben, Bindestrich, ein bis vier Ziffern), Name nicht leer und höchstens 200 Zeichen, Klasse niedrig, normal oder hoch.',
  'group-in-use': 'Die Risikogruppe wird noch von Mandaten benutzt und lässt sich nicht entfernen.',
  'duplicate-id': 'Diese Kennung gibt es schon, oder die Mandantennummer steht mehrfach im Stand.',
  'unknown-risk-group': 'Die gewählte Risikogruppe gibt es nicht.',
  'bad-status':
    'Der Status passt nicht zu den Daten: „unvollständig“ und „eskaliert“ brauchen das Datum der ersten Anforderung, „identifiziert“ das Datum der letzten Prüfung; die Schnellaktion passt nicht zum jetzigen Status.',
  'bad-date': 'Ein Datum ist ungültig oder liegt nach dem heutigen Tag.',
  'bad-risk-reason': 'Die Begründung zur Risikogruppe ist zu lang oder enthält Steuerzeichen.',
  'unknown-mandate': 'Dieses Mandat gibt es nicht (mehr).',
  'bad-end':
    'Für diesen Vermerk muss das Mandat beendet sein und ein gültiges Enddatum haben (Enddatum kommt aus DATEV).',
  'too-large':
    'Zu groß: Das Protokoll ist voll (oder die Liste zu lang). Es wurde nichts gespeichert. Das Archivieren des Protokolls hat noch keinen Bildschirm.',
  'stale-state':
    'Der Stand hat sich geändert, seit das Formular geöffnet wurde. Nichts wurde gespeichert. Bitte das Formular neu öffnen.',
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
    'Diese Schreibweisen von Rechtsformen sind unbekannt. Die Zeilen sind abgelehnt, bis die Schreibweise zugeordnet ist (Klären › Rechtsformen) und neu importiert wurde.',
  questionLine: (text: string, count: number, examples: string[]) =>
    `„${text === '' ? '(leer)' : text}“: ${count}×, z. B. Mandat ${examples.join(', ')}`,
  unscreenedTitle: 'Beteiligte ohne Sanktionsprüfung',
  unscreenedText: (n: number) =>
    `${n} ${n === 1 ? 'Beteiligter' : 'Beteiligte'} aus abgelehnten Zeilen ${n === 1 ? 'wird' : 'werden'} noch nicht geprüft. Die Zeilen in der Quelle korrigieren und neu einlesen.`,
  personsInfo: (n: number) =>
    `Personen-Datei: ${n} Beziehungen gelesen. Beim Übernehmen ersetzen sie die gespeicherten Beziehungen (Klären › Beziehungen); Entscheidungen und Regeln bleiben erhalten.`,
  relationsReplace: (n: number, parties: number, before: string) =>
    `Beziehungen ersetzen: ${n} Beziehungen, ${parties} Beteiligte (vorher: ${before}).`,
  relationsBeforeNone: 'keine gespeichert',
  relationsBefore: (n: number, parties: number) => `${n} Beziehungen, ${parties} Beteiligte`,
  relationsAfterOpen: (
    open: number,
    before: number | null,
    stale: number,
    staleBefore: number | null,
  ) =>
    `Danach offen: ${open}${before === null ? '' : ` (vorher ${before})`}; veraltete Entscheidungen: ${stale}${staleBefore === null ? '' : ` (vorher ${staleBefore})`}. Gespeicherte Entscheidungen und Regeln werden gegen den neuen Stand geprüft (Fingerabdruck, Umfeld).`,
  relationsKept:
    'Keine Personen-Datei gewählt: Die bisher gespeicherten Beziehungen bleiben unverändert. Rechtsformen-Fragen, wartende Mandate und abgelehnte Zeilen werden aus diesem Import aktualisiert.',
  newNoRelationsTitle: (n: number) =>
    `${n} ${n === 1 ? 'neues Mandat hat' : 'neue Mandate haben'} noch KEINE Beziehungsdaten`,
  newNoRelationsText:
    'Sie werden als Mandant geprüft; ihre Gesellschafter und Vertreter fehlen bis zum Import mit Personen-Datei.',
  goneTitle: (n: number) => `Nicht mehr im Import: ${n}`,
  goneWarn:
    'Diese Beteiligten werden weiter geprüft, bis Sie bestätigen, dass sie ausgeschieden sind (Klären › Prüfziele, „Als ausgeschieden bestätigen“).',
  goneLine: (name: string, kind: string, mandates: string[], relations: string) =>
    `${name} (${kind})${mandates.length > 0 ? `, Mandat ${mandates.slice(0, 5).join(', ')}${mandates.length > 5 ? ' …' : ''}` : ''}${relations === '' ? '' : `, bisher: ${relations}`}`,
  goneRelation: (kind: string, other: string, outgoing: boolean) =>
    outgoing ? `${kind} bei ${other}` : `${other} als ${kind}`,
  appearedTitle: (n: number) => `Neu im Import: ${n}`,
  reappearedTitle: (n: number) =>
    `Wieder im Import (waren als „nicht mehr im Import“ vermerkt): ${n}`,
  staleTitle: (n: number) => `Entscheidungen, die dadurch veralten: ${n}`,
  staleLine: (kind: string, from: string, to: string) => `„${kind}“: ${from} → ${to}`,
  personKind: 'Person',
  companyKind: 'Gesellschaft',
  groupRejectedNew: 'Abgelehnt, nicht gespeichert (als offener Fall vermerkt)',
  doneRelationsUpdated: 'Fragen und abgelehnte Zeilen aktualisiert',
  doneRelationsUpdatedText:
    'Rechtsformen-Fragen und wartende Mandate stehen unter Klären › Rechtsformen, abgelehnte Nummern unter Klären › Offene Fälle.',
  doneGone: 'nicht mehr im Import (bleiben Prüfziel)',
  doneRelations: 'Beziehungen ersetzt',
  doneRelationsText: 'Die Beziehungen stehen jetzt unter Klären › Beziehungen zur Klärung.',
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
    'Alle Mandate sind neu. Identifizierung steht auf „leer“, Risikogruppen sind noch nicht gesetzt: Die Liste zeigt sie als „nicht eingestuft“. Risikogruppe, PEP und Identifizierung setzen Sie in der Einzelansicht eines Mandats mit „Bearbeiten“.',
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
    rejectedNew:
      'Diese Nummern kamen im Import nur in einer abgelehnten Zeile vor und sind nicht gespeichert. Sie werden als offener Fall vermerkt und lösen sich, sobald eine spätere Datei die Nummer als gültiges Mandat enthält.',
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
    n === 0 ? 'Keine offenen Fälle.' : `Offene Fälle: ${n} (siehe „Klären › Offene Fälle“)`,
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
    due ? `LÖSCHFÄLLIG seit ${date} (Regel der Kanzlei)` : `Löschen ab ${date} (Regel der Kanzlei)`,
  openRow: (id: string, name: string) => `Mandat ${id} ${name}: Einzelheiten öffnen`,
  editHint:
    'Name, Rechtsform, Status und Mandatsende kommen aus DATEV und lassen sich hier nicht ändern. Die Felder, die gwg selbst pflegt, ändert „Bearbeiten“.',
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

/** Edit form, quick actions and the saved message of the mandate detail (round 27). */
export const EDIT_UI = {
  button: 'Bearbeiten',
  title: (id: string) => `Mandat ${id} bearbeiten`,
  intro:
    'Hier ändern Sie nur, was gwg selbst pflegt. Name, Rechtsform, Status und Mandatsende kommen aus DATEV und lassen sich hier nicht ändern. Jede Änderung braucht eine Begründung und steht im Protokoll.',
  groupLabel: 'Risikogruppe',
  groupNone: '– nicht eingestuft –',
  groupOption: (id: string, name: string, cls: string) => `${id} – ${name} (${cls})`,
  groupMissing: (id: string) => `${id} – Gruppe gibt es nicht mehr`,
  riskReasonLabel: 'Begründung zur Risikogruppe (freiwillig)',
  pepLabel: 'Politisch exponierte Person (PEP)',
  pepHint:
    'Eine PEP gilt immer als „hoch“, egal welche Gruppe gewählt ist: Der Prüftermin richtet sich dann nach „hoch“.',
  idStatusLabel: 'Identifizierung',
  idStatusHint:
    'Angeboten werden nur Wechsel, die vorgesehen sind. Ein Schritt zurück ist erlaubt, wird aber hervorgehoben.',
  firstRequestLabel: 'Erste Anforderung am',
  lastCheckLabel: 'Letzte Prüfung am',
  dateHint:
    'Datum tippen oder aus dem Kalender wählen (die Schreibweise folgt der Sprache des Browsers); nicht nach heute.',
  reasonLabel: 'Begründung der Änderung (Pflicht)',
  reasonHint: 'Mindestens 3 Buchstaben oder Ziffern, zum Beispiel „Ausweis am Schalter geprüft“.',
  reasonMissing: 'Es fehlt noch eine Begründung (mindestens 3 Buchstaben oder Ziffern).',
  previewTitle: 'Wirkung (Vorschau)',
  nothingChanged: 'Noch nichts geändert.',
  changesTitle: 'Geändert wird',
  changeLine: (field: string, before: string, after: string) => `${field}: ${before} → ${after}`,
  effectsTitle: 'Folgen für die Fristen',
  effectRiskClass: 'Risikoklasse',
  effectNextReview: 'Nächster Prüftermin',
  effectDunning: 'Mahnstufe',
  effectLine: (before: string, after: string) =>
    before === after ? `${after} (unverändert)` : `${before} → ${after}`,
  noValue: 'keiner',
  notClassified: 'nicht eingestuft',
  previewError: 'Das lässt sich so nicht speichern',
  save: 'Speichern',
  saving: 'Wird gespeichert …',
  cancel: 'Abbrechen',
  saveFailed: 'Nicht gespeichert',
  savedTitle: 'Änderung gespeichert',
  savedText: (generation: number) =>
    `Änderung gespeichert (Generation ${generation}). Sie steht im Protokoll.`,
  savedNothing: 'Es gab nichts zu ändern; nichts wurde gespeichert.',
  backToDetail: 'Weiter zu den Einzelheiten',
  fieldLabels: {
    idStatus: 'Identifizierung',
    riskGroupId: 'Risikogruppe',
    riskReason: 'Begründung zur Risikogruppe',
    isPep: 'PEP',
    firstRequestOn: 'Erste Anforderung',
    lastCheckOn: 'Letzte Prüfung',
  } as Record<string, string>,
  valueNone: 'leer',
  valueYes: 'ja',
  valueNo: 'nein',
  notes: {
    'pep-gesetzt':
      'PEP gesetzt: Das Mandat gilt jetzt immer als „hoch“, der Prüftermin richtet sich nach 12 Monaten (Startvorschlag).',
    'pep-entfernt':
      'PEP entfernt: Die Risikoklasse richtet sich wieder nach der Risikogruppe. Das ist eine fachliche Entscheidung und steht mit der Begründung im Protokoll.',
    'pep-ueberschreibt-gruppe':
      'Die Risikogruppe sagt weniger als „hoch“, aber die PEP-Kennzeichnung gilt vor ihr: Das Mandat bleibt „hoch“.',
    'gruppe-gewechselt':
      'Risikogruppe gewechselt: Risikoklasse und Prüftermin können sich ändern, der Wechsel steht im Protokoll.',
    rueckschritt:
      'Schritt zurück bei der Identifizierung: erlaubt, aber hervorgehoben und im Protokoll vermerkt.',
    'ohne-gruppe-kein-termin':
      'Ohne Risikogruppe (und ohne PEP) gibt es keine Risikoklasse und damit keinen Prüftermin.',
  } as Record<string, string>,
  noteTitle: 'Bitte beachten',
  quickTitle: 'Schnellaktionen',
  quickIntro:
    'Jede Schnellaktion braucht eine Begründung; sie ist vorbelegt und lässt sich ändern.',
  quick: {
    identified: {
      label: 'Als identifiziert eintragen (heute)',
      reason: 'Identifizierung abgeschlossen, Unterlagen liegen vor',
    },
    firstRequest: {
      label: 'Erste Anforderung heute',
      reason: 'Erste Anforderung der Unterlagen heute versendet',
    },
    reviewed: {
      label: 'Periodische Prüfung heute erledigt',
      reason: 'Periodische Prüfung durchgeführt',
    },
  } as Record<string, { label: string; reason: string }>,
  quickAlready: 'Schon erledigt: Das ergäbe keine Änderung.',
  quickWhy: (text: string) => `Jetzt nicht möglich: ${text}`,
  quickReasonLabel: 'Begründung (vorbelegt, bitte prüfen)',
  quickConfirm: 'Eintragen',
  logReason: (reason: string) => `Begründung: ${reason}`,
  groupsLogLine: (id: string, kind: string) => `${kind} ${id}`,
} as const;

/** Page "Pflege > Risikogruppen" (round 27). */
export const RISK_UI = {
  title: 'Risikogruppen',
  intro:
    'Die Gruppen sind ein Startvorschlag, keine gesetzliche Vorgabe: Jede Kanzlei legt in ihrer Risikoanalyse fest, welche Gruppen sie führt und welche Klasse sie jeweils hat. Hier legen Sie Gruppen an, benennen sie um, ändern die Klasse oder entfernen ungenutzte. Jede Änderung braucht eine Begründung und steht im Protokoll.',
  classHint:
    'Die Klasse bestimmt den Prüfrhythmus (Startvorschlag: niedrig 36, normal 24, hoch 12 Monate). Eine Klassenänderung verschiebt die Prüftermine aller aktiven Mandate dieser Gruppe.',
  listTitle: 'Gruppen',
  count: (n: number) => (n === 1 ? '1 Gruppe' : `${n} Gruppen`),
  usedBy: (n: number) => (n === 0 ? 'kein Mandat' : n === 1 ? '1 Mandat' : `${n} Mandate`),
  classNames: { niedrig: 'niedrig', normal: 'normal', hoch: 'hoch' } as Record<string, string>,
  classLine: (cls: string) => `Klasse: ${cls}`,
  edit: 'Bearbeiten',
  editFor: (id: string) => `Gruppe ${id} bearbeiten`,
  remove: 'Entfernen',
  removeFor: (id: string) => `Gruppe ${id} entfernen`,
  removeBlocked: (n: number, sample: string) =>
    `Wird noch von ${n} ${n === 1 ? 'Mandat' : 'Mandaten'} benutzt (${sample}) und lässt sich nicht entfernen.`,
  newGroup: 'Neue Gruppe',
  idLabel: 'Kennung (zum Beispiel X-01)',
  idHint:
    'Ein bis drei Großbuchstaben, Bindestrich, ein bis vier Ziffern. Sie lässt sich später nicht mehr ändern.',
  nameLabel: 'Name',
  classLabel: 'Risikoklasse',
  reasonLabel: 'Begründung der Änderung (Pflicht)',
  reasonHint: 'Mindestens 3 Buchstaben oder Ziffern.',
  reasonMissing: 'Es fehlt noch eine Begründung (mindestens 3 Buchstaben oder Ziffern).',
  previewTitle: 'Wirkung (Vorschau)',
  nothingChanged: 'Noch nichts geändert.',
  changeAdded: (id: string, name: string, cls: string) => `Neu: ${id} – ${name} (Klasse ${cls})`,
  changeRemoved: (id: string, name: string) => `Entfernt: ${id} – ${name}`,
  changeChanged: (id: string, before: string, after: string) =>
    `Geändert: ${id}: ${before} → ${after}`,
  groupSummary: (name: string, cls: string) => `${name} (Klasse ${cls})`,
  affectedTitle: (n: number) =>
    n === 0
      ? 'Betroffene Mandate: keine'
      : `Betroffene Mandate: ${n} (aktive Mandate, deren Klasse oder Prüftermin sich ändert)`,
  affectedWarn:
    'Achtung: Die Klassenänderung verschiebt Prüftermine. Das ist eine fachliche Entscheidung der Kanzlei und steht mit der Begründung im Protokoll.',
  affectedLine: (id: string, cls: string, before: string, after: string) =>
    `${id}: ${cls}, Prüftermin ${before} → ${after}`,
  affectedMore: (n: number) => `… und ${n} weitere`,
  noDate: 'keiner',
  save: 'Speichern',
  saving: 'Wird gespeichert …',
  cancel: 'Abbrechen',
  savedTitle: 'Risikogruppen gespeichert',
  savedText: (generation: number) =>
    `Risikogruppen gespeichert (Generation ${generation}). Die Änderung steht im Protokoll.`,
  back: 'Zurück zur Liste der Gruppen',
  saveFailed: 'Nicht gespeichert',
  previewError: 'Das lässt sich so nicht speichern',
  inUseLine: (id: string, sample: string) => `${id}: ${sample}`,
} as const;

/** Page "Pflege > Aufgaben" (round 28). All numbers come from config.ts through the arguments: they are a starting proposal of the firm, never law. */
export const TASK_UI = {
  title: 'Aufgaben',
  intro:
    'Hier steht, wer heute dran ist: fehlende und unvollständige Identifizierungen, Erinnerungen, Mahnstufen, Prüfungen, Löschfristen, nicht eingestufte Mandate und offene Fälle. Die dringendsten stehen oben.',
  noSend:
    'gwg versendet nichts und schreibt keine Briefe: Die Liste zeigt nur den Stand. Erinnern, Mahnen und Eskalieren geschieht außerhalb von gwg; hier tragen Sie danach ein, was geschehen ist.',
  proposal: (steps: string, dueSoon: number, months: string) =>
    `Startvorschlag der Kanzlei, keine gesetzliche Vorgabe: Mahnleiter ${steps} Tage nach der ersten Anforderung; „fällig“ heißt höchstens ${dueSoon} Tage vor dem Termin; Prüfabstände ${months} Monate (niedrig, normal, hoch). Jede Kanzlei legt diese Zahlen in ihrer Risikoanalyse fest.`,
  searchLabel: 'Suche (Nummer oder Name)',
  filterLabel: 'Art der Aufgabe',
  all: 'Alle Aufgaben',
  count: (shown: number, total: number) =>
    shown === total
      ? `${total} ${total === 1 ? 'Aufgabe' : 'Aufgaben'}`
      : `${shown} von ${total} Aufgaben`,
  countsTitle: 'Aufgaben je Art',
  noMandatesTitle: 'Noch keine Mandate',
  noMandates:
    'Der Stand enthält noch keine Mandate, also gibt es auch keine Aufgaben. Mandate kommen über „Mandanten › Import“.',
  emptyTitle: 'Keine Aufgaben',
  empty:
    'Nach den gespeicherten Daten und den Fristen der Kanzlei steht heute nichts an. Das sagt nur, was diese Regeln aus den Daten ablesen; ob die Daten stimmen, prüft gwg nicht.',
  noMatch: 'Keine Aufgabe passt zu Filter und Suche.',
  kinds: {
    escalate: 'Eskalieren',
    warn: 'Mahnen',
    remind: 'Erinnern',
    review: 'Periodische Prüfung',
    retention: 'Löschfrist',
    'id-missing': 'Identifizierung fehlt',
    incomplete: 'Identifizierung unvollständig',
    unclassified: 'Nicht eingestuft',
    invalid: 'Datensatz ungültig',
    sanctions: 'Sanktionsabgleich fällig',
    issue: 'Offener Fall',
  } as Record<string, string>,
  urgency: {
    ueberfaellig: 'dringend',
    faellig: 'fällig',
    offen: 'offen',
  } as Record<string, string>,
  stageNames: {
    erinnerung: 'Erinnerung',
    androhung: 'Mahnung',
    eskalation: 'Eskalation',
  } as Record<string, string>,
  stageLine: (stage: string, daysSince: number) =>
    daysSince === 0
      ? `Stufe ${stage} heute erreicht`
      : `Stufe ${stage} seit ${daysSince} ${daysSince === 1 ? 'Tag' : 'Tagen'}`,
  sinceFirst: (days: number) =>
    `${days} ${days === 1 ? 'Tag' : 'Tage'} seit der ersten Anforderung`,
  nextStage: (stage: string, days: number) =>
    `nächste Stufe (${stage}) in ${days} ${days === 1 ? 'Tag' : 'Tagen'}`,
  lastStage: 'letzte Stufe der Mahnleiter erreicht',
  reviewOverdue: (date: string, days: number) =>
    `Prüftermin ${date}: ÜBERFÄLLIG seit ${days} ${days === 1 ? 'Tag' : 'Tagen'}`,
  reviewToday: (date: string) => `Prüftermin ${date}: FÄLLIG heute`,
  reviewSoon: (date: string, days: number) =>
    `Prüftermin ${date}: FÄLLIG in ${days} ${days === 1 ? 'Tag' : 'Tagen'}`,
  retentionReached: (date: string, days: number) =>
    days === 0
      ? `Löschfrist heute erreicht (${date}; Regel der Kanzlei)`
      : `Löschfrist erreicht seit ${days} ${days === 1 ? 'Tag' : 'Tagen'} (${date}; Regel der Kanzlei)`,
  retentionSoon: (date: string, days: number) =>
    `Löschfrist naht: ab ${date}, in ${days} ${days === 1 ? 'Tag' : 'Tagen'} (Regel der Kanzlei)`,
  retentionHuman:
    'Prüfen und löschen ist ein Schritt für einen Menschen: gwg löscht nie selbst. Prüfen Sie, ob noch eine Aufbewahrungspflicht besteht, und löschen Sie in DATEV und in der Ablage. Danach können Sie hier vermerken, dass das erledigt ist; das Mandat bleibt in gwg bestehen.',
  retentionRule: (years: number) =>
    `Löschfrist: ${years} Jahre nach Ende des Beendigungsjahres (Regel der Kanzlei, rechtlich geprüft; weitere Aufbewahrungspflichten bleiben Sache der Kanzlei).`,
  retentionNotYet:
    'Die Löschfrist ist noch nicht erreicht: ein Vermerk „erledigt“ ist erst ab dem Löschtermin möglich.',
  retentionActionTitle: 'Löschung/Prüfung erledigt vermerken',
  retentionActionButton: 'Löschung/Prüfung erledigt vermerken',
  retentionActionWarn:
    'gwg löscht nichts; dieser Vermerk hält fest, dass Sie die Daten außerhalb des Tools geprüft und gelöscht haben.',
  retentionReasonLabel: 'Begründung (mindestens 3 Buchstaben oder Ziffern)',
  retentionReasonDefault: 'Daten geprüft und außerhalb von gwg gelöscht',
  retentionConfirm: 'Vermerk speichern',
  retentionSaving: 'Wird gespeichert …',
  retentionFailed: 'Vermerk nicht gespeichert',
  retentionSavedTitle: 'Löschung vermerkt',
  retentionSaved: (generation: number, id: string) =>
    `Vermerk zu Mandat ${id} im Protokoll gespeichert (Generation ${generation}). Die Aufgabe ist weg; das Mandat bleibt in gwg bestehen. Ändert sich sein Enddatum, erscheint die Aufgabe wieder.`,
  retentionAlready: 'Zu dieser Nummer und diesem Löschtermin gibt es schon einen Vermerk.',
  sanctionLine: (d: {
    listMissing: boolean;
    listOld: boolean;
    unscreened: number;
    openHits: number;
    deferredHits: number;
  }) =>
    [
      d.listMissing ? 'Keine Sanktionsliste geladen' : null,
      d.listOld ? 'Sanktionsliste ist älter als die Frist der Kanzlei' : null,
      d.unscreened > 0 ? `${d.unscreened} Beteiligte ohne gültige Prüfung` : null,
      d.openHits > 0 ? `${d.openHits} offene Treffer` : null,
      d.deferredHits > 0 ? `${d.deferredHits} zurückgestellte Treffer` : null,
    ]
      .filter((x) => x !== null)
      .join('; '),
  sanctionHint:
    'Weiter unter „Prüfung › Sanktionsliste“ und „Prüfung › Abgleich“. gwg entscheidet nichts: es findet Treffer, ein Mensch klärt sie.',
  idMissing: 'Identifizierung fehlt (Status „leer“)',
  idMissingNoRequest: 'Identifizierung offen, aber ohne Datum der ersten Anforderung',
  incomplete: 'Identifizierung unvollständig oder eskaliert, noch keine Mahnstufe erreicht',
  unclassified: 'Keine Risikogruppe gewählt: ohne Gruppe gibt es keinen Prüftermin',
  invalid: 'Datensatz ungültig: für ihn werden keine Fristen berechnet',
  issue: (kind: string, since: string, text: string) => `${kind} seit ${since}: ${text}`,
  noMandateForIssue: 'Zu dieser Nummer ist kein Mandat gespeichert.',
  statusLine: (idStatus: string, cls: string) => `${idStatus} · ${cls}`,
  open: 'Aufgabe öffnen',
  openRow: (kind: string, id: string, name: string) => `${kind}, Mandat ${id} ${name}: öffnen`,
  back: 'Zurück zur Aufgabenliste',
  openMandate: 'Mandat mit allen Einzelheiten öffnen',
  taskTitle: (kind: string, id: string) => `${kind}: Mandat ${id}`,
  quickTitle: 'Passende Schnellaktion',
  noQuick: 'Dafür gibt es keine Schnellaktion; öffnen Sie das Mandat und wählen Sie „Bearbeiten“.',
  mandateHeading: 'Mandat',
  savedBack: 'Zurück zur Aufgabenliste',
  nothingSent:
    'Hinweis: Mit der Schnellaktion tragen Sie nur ein, was Sie selbst getan haben. gwg versendet nichts.',
} as const;

/** Page "Pflege > Jahresaudit" (round 28). */
export const AUDIT_UI = {
  title: 'Jahresaudit',
  intro:
    'Das Jahresaudit zeigt die Ausnahmelisten für einen Stichtag. Es schließt erst, wenn jede Ausnahme einzeln begründet ist. Der Abschluss steht unveränderlich im Protokoll und ist der Nachweis; ein neuer Lauf legt einen neuen Eintrag an.',
  period: (inside: boolean) =>
    inside
      ? 'Zeitraum: Heute liegt im vorgeschlagenen Zeitraum 1. bis 30. November. Das ist ein Startvorschlag aus den Vorgaben; gwg erzwingt ihn nicht.'
      : 'Zeitraum: Der Vorschlag ist 1. bis 30. November; heute liegt außerhalb. Das ist ein Startvorschlag, gwg erzwingt ihn nicht: Sie können jederzeit auswerten und abschließen.',
  stichtagLabel: 'Stichtag',
  stichtagHint:
    'Nicht nach heute. Gerechnet wird mit dem heute gespeicherten Stand der Mandate für diesen Tag; ein früherer Stand wird nicht wiederhergestellt.',
  stichtagBad: 'Der Stichtag ist kein gültiges Datum oder liegt nach heute.',
  pastTitle: 'Stichtag liegt in der Vergangenheit',
  pastWarn: (stichtag: string, today: string) =>
    `Der Stichtag ${stichtag} liegt vor heute (${today}). gwg kann den Stand am Stichtag nicht wiederherstellen: Gerechnet wird mit dem heute gespeicherten Stand der Mandate. Der Nachweis sagt das ausdrücklich.`,
  pastCheckbox:
    'Mir ist klar: gerechnet wird mit dem heute gespeicherten Stand, nicht mit dem Stand am Stichtag',
  pastNeedsConfirm:
    'Der Stichtag liegt vor heute: bitte zuerst das Kontrollkästchen ankreuzen (gerechnet wird mit dem heute gespeicherten Stand). Es wurde nichts gespeichert.',
  pastNeedsBox:
    'Zum Abschließen fehlt noch das Kontrollkästchen zum Stichtag in der Vergangenheit.',
  pastLine: (stichtag: string, computedOn: string) =>
    `Stichtag ${stichtag}, gerechnet am ${computedOn}`,
  pastClosedNote: (computedOn: string) =>
    `Gerechnet mit dem am ${computedOn} gespeicherten Stand, nicht mit dem Stand am Stichtag.`,
  draftsNote: 'Entwurf: geht beim Neuladen verloren',
  draftsDiscard: 'Entwürfe verwerfen',
  draftsCount: (n: number) => `${n} angefangene ${n === 1 ? 'Begründung' : 'Begründungen'}`,
  countsTitle: 'Ausnahmelisten',
  lists: {
    unclassified: 'Ohne Risikogruppe',
    unidentified: 'Identifizierung leer',
    stalled: 'Identifizierung offen',
    overdue: 'Prüfung überfällig',
    invalid: 'Ungültiger Datensatz',
  } as Record<string, string>,
  listHelp: {
    unclassified: 'Aktive Mandate ohne Risikogruppe.',
    unidentified: 'Aktive Mandate, deren Identifizierung noch „leer“ ist.',
    stalled: 'Aktive Mandate mit unvollständiger oder eskalierter Identifizierung.',
    overdue: 'Aktive, identifizierte Mandate, deren Prüftermin am Stichtag überschritten ist.',
    invalid:
      'Aktive Mandate, deren Datensatz nicht stimmt (unbekannte Gruppe, Datum nach heute (bzw. nach dem Stichtag, wenn der später liegt), kein Prüftermin berechenbar …): für sie werden keine Fristen berechnet.',
  } as Record<string, string>,
  listCount: (label: string, n: number) => `${label} (${n})`,
  openIssues: (n: number) =>
    n === 0
      ? 'Offene Fälle aus Importabgleichen: keine.'
      : `Offene Fälle aus Importabgleichen: ${n} (die Seite „Klären › Offene Fälle“ fehlt noch; die Fälle stehen in den Aufgaben und im Export).`,
  mandates: (n: number) => `Gespeicherte Mandate: ${n}`,
  noMandatesTitle: 'Keine Mandate gespeichert',
  noMandates:
    'Es gibt nichts zu prüfen, und ein Audit lässt sich nicht abschließen. Das ist kein „in Ordnung“.',
  cleanTitle: 'Keine Ausnahmen, keine offenen Fälle',
  clean:
    'Die Listen sind leer und es gibt keine offenen Fälle. Das ist das Ergebnis dieser Regeln gegen die gespeicherten Daten, kein Nachweis, dass die Daten selbst stimmen.',
  notCleanTitle: 'Nicht alles in Ordnung',
  notClean: (exceptions: number, issues: number) =>
    `${exceptions} ${exceptions === 1 ? 'Ausnahme' : 'Ausnahmen'} und ${issues} offene ${issues === 1 ? 'Fall' : 'Fälle'}. Jede Ausnahme braucht eine eigene Begründung, bevor das Audit abgeschlossen werden kann.`,
  invalidWarn:
    'Achtung: Ungültige Datensätze sind kein „in Ordnung“: gwg kann für sie keine Fristen berechnen. Bitte in DATEV oder hier korrigieren.',
  issuesWarn:
    'Offene Fälle bleiben nach dem Abschluss offen. Der Abschluss vermerkt ihre Zahl, löst sie aber nicht.',
  listTitle: (label: string) => `Liste: ${label}`,
  listEmpty: 'Diese Liste ist leer.',
  page: (from: number, to: number, total: number) => `Einträge ${from} bis ${to} von ${total}`,
  prev: 'Vorherige Seite',
  next: 'Nächste Seite',
  reasonLabel: (id: string) => `Begründung für Mandat ${id}`,
  reasonPlaceholder: 'Mindestens 3 Buchstaben oder Ziffern',
  fillTitle: 'Dieselbe Begründung in alle leeren Felder dieser Liste',
  fillButton: 'In leere Felder eintragen',
  fillHint:
    'Jede Ausnahme behält ihre eigene Begründung im Protokoll; prüfen Sie bitte jede einzeln, bevor Sie abschließen.',
  openMandate: (id: string) => `Mandat ${id} öffnen`,
  back: 'Zurück zum Jahresaudit',
  idLine: (idStatus: string, group: string) => `${idStatus} · ${group}`,
  noGroup: 'nicht eingestuft',
  reviewLine: (date: string) => `Prüftermin ${date}`,
  invalidWhy: {
    'future-date':
      'Datum der ersten Anforderung oder letzten Prüfung liegt nach heute (bzw. nach dem Stichtag, wenn der später liegt)',
    'no-review-date': 'identifiziert, aber kein Prüftermin berechenbar',
  } as Record<string, string>,
  closeTitle: 'Abschließen',
  closeMissing: (n: number) =>
    n === 1
      ? 'Es fehlt noch 1 Begründung. Erst wenn jede Ausnahme begründet ist, lässt sich das Audit abschließen.'
      : `Es fehlen noch ${n} Begründungen. Erst wenn jede Ausnahme begründet ist, lässt sich das Audit abschließen.`,
  closeReady: 'Alle Ausnahmen sind begründet (oder es gibt keine).',
  closeNote:
    'Der Abschluss schreibt einen Eintrag ins Protokoll (Stichtag, Zahlen, Ausnahmen mit Begründung, Prüfsumme der Mandatsliste). Er lässt sich nicht ändern; ein neuer Lauf legt einen neuen Eintrag an.',
  closeButton: 'Audit abgeschlossen',
  closing: 'Wird gespeichert …',
  closeFailed: 'Nicht abgeschlossen',
  closedTitle: 'Audit abgeschlossen',
  closedText: (generation: number, stichtag: string, n: number) =>
    `Audit für den Stichtag ${stichtag} abgeschlossen und im Protokoll gespeichert (Generation ${generation}). Ausnahmen begründet: ${n}.`,
  closedClean: 'Keine Ausnahmen und keine offenen Fälle.',
  closedNotClean: (issues: number) =>
    `Mit Ausnahmen abgeschlossen; offene Fälle: ${issues}. Das ist nicht „alles in Ordnung“.`,
  closedBack: 'Zurück zum Jahresaudit',
  exportTitle: 'Stichtags-Export',
  exportText:
    'Die Datei enthält die Listen, Zahlen, offenen Fälle und die für diesen Stichtag schon abgeschlossenen Audits mit ihren Begründungen. Es gibt weder CSV noch PDF.',
  exportWarn:
    'Die Datei ist UNVERSCHLÜSSELT (Entscheidung) und enthält Mandantennummern und -namen. Für ihren Schutz (Ablage, Sicherung, Weitergabe) ist der nachgelagerte Prozess zuständig.',
  exportButton: (file: string) => `Export herunterladen (${file})`,
  exportFailed: 'Der Export ist nicht möglich',
  exported: (file: string) => `Datei ${file} wurde zum Herunterladen angeboten.`,
  earlierTitle: 'Frühere Audits',
  earlierNone: 'Noch kein Audit abgeschlossen.',
  earlierUnreadable: (n: number) =>
    `${n} Protokolleintrag${n === 1 ? '' : 'e'} zu Audits ließ${n === 1 ? '' : 'en'} sich nicht lesen.`,
  earlierLine: (closedOn: string, stichtag: string) =>
    `Audit vom ${closedOn} (Stichtag ${stichtag})`,
  earlierPast: (stichtag: string, computedOn: string) =>
    `Stichtag ${stichtag}, gerechnet am ${computedOn} (Stand von heute, nicht vom Stichtag)`,
  earlierNumbers: (counts: string) => `Zahlen: ${counts}`,
  earlierReasoned: (n: number) => `Ausnahmen begründet: ${n}`,
  earlierIssues: (n: number) => `offene Fälle: ${n}`,
  earlierClean: 'ohne Ausnahmen und offene Fälle',
  earlierNotClean: 'mit Ausnahmen oder offenen Fällen',
  earlierIncomplete: 'Die Ausnahmen sind nicht vollständig lesbar (Teile archiviert).',
  earlierNoMandates: 'ohne Mandate',
  countShort: {
    unclassified: 'ohne Gruppe',
    unidentified: 'leer',
    stalled: 'offen',
    overdue: 'überfällig',
    invalid: 'ungültig',
  } as Record<string, string>,
  staleState:
    'Der Stand hat sich geändert, seit die Listen berechnet wurden. Es wurde nichts gespeichert. Bitte die Listen neu ansehen und die Begründungen prüfen.',
} as const;

/** Error texts that read differently on the audit page than in the edit form. */
export const AUDIT_ERROR_TEXTS: Readonly<Partial<Record<Reason, string>>> = {
  'stale-state': AUDIT_UI.staleState,
  'bad-date': 'Der Stichtag ist ungültig oder liegt nach heute.',
  'needs-confirmation': AUDIT_UI.pastNeedsConfirm,
};

/** "Klären › Beziehungen" (round 30): the clarification list of the stored relations. */
export const CLARIFY_UI = {
  title: 'Beziehungen klären',
  openHeader: (n: number) => `Offen: ${n}`,
  intro:
    'Hier stehen die Beziehungen zwischen Personen und Gesellschaften aus dem letzten Import mit Personen-Datei. Beziehungen mit einer Kernrolle (Gesellschafter, gesetzlicher Vertreter, wirtschaftlich Berechtigter, Betriebsinhaber) gelten immer. Bei allen anderen Texten entscheiden Sie, ob die Beziehung für die Pflichten nach dem GwG eine Rolle spielt.',
  warnNotRelevant:
    '„Nicht relevant“ beendet die Sanktionsprüfung dieser Person AUS dieser Beziehung: Kommt die Person in keiner anderen Beziehung vor, wird sie nicht mehr geprüft. Die Entscheidung kann jederzeit zurückgenommen werden (Liste „Entschieden“ oder „Veraltete Entscheidungen“, Knopf „Entscheidung zurückziehen“). gwg entscheidet nichts rechtlich: Sie tragen die Entscheidung.',
  noSnapshotTitle: 'Noch keine Beziehungen gespeichert',
  noSnapshot:
    'Beziehungen werden beim Import gespeichert, wenn neben der Mandanten-Datei eine Personen-Datei gewählt wird (Mandanten › Import).',
  standLine: (date: string, source: string, relations: number, parties: number, age: number) =>
    `Stand: Import vom ${date} (${source}, vor ${age} ${age === 1 ? 'Tag' : 'Tagen'}): ${relations} Beziehungen, ${parties} Beteiligte.`,
  sources: { csv: 'CSV', worker: 'DATEV-Abruf' } as Record<string, string>,
  countsTitle: 'Zahlen',
  counts: {
    open: 'Offen',
    ignoredByDecision: 'Entschieden: nicht relevant',
    ignoredByRule: 'Durch Regel ausgeblendet (quittiert)',
    accepted: 'Angenommen (Kernrolle oder „relevant“)',
    staleDecisions: 'Veraltete Entscheidungen',
    rules: 'Regeln',
    targets: 'Beteiligte in der Sanktionsprüfung',
    notScreened: 'Beteiligte, die nicht geprüft werden können',
    onlyIgnored: 'Beteiligte, die nicht mehr geprüft werden (nur „nicht relevant“)',
  } as Record<string, string>,
  reasonsTitle: 'Offen nach Grund',
  reasons: {
    'unbekannte-rolle': 'Unbekannter Beziehungstext: noch nicht entschieden',
    veraltet: 'Veraltet: Person oder Text hat sich seit der Entscheidung geändert',
    'umfeld-geaendert': 'Umfeld geändert: eine neue oder geänderte Beziehung der Person',
    'umfeld-unbekannt': 'Umfeld unbekannt: Regeltreffer noch nicht quittiert',
    'mehrdeutige-person': 'Mehrdeutige Person: ein Schlüssel für mehrere Personen',
    'richtung-unklar': 'Richtung unklar: die Quelle sagt nicht, wer die Rolle hat',
    unbestaetigt: 'Unbestätigt: „nicht relevant“ auf einen Vorsicht-Text ohne Bestätigung',
    selbstbeziehung: 'Selbstbeziehung: eine Person steht in Beziehung zu sich selbst',
    'unbekannte-person': 'Unbekannte Person: keine Angaben zur Person gespeichert',
  } as Record<string, string>,
  reasonHelp: {
    'mehrdeutige-person':
      'Die Quelle muss ergänzt werden (z. B. Geburtsdatum), dann neu importieren. Hier lässt sich nichts entscheiden.',
    'richtung-unklar':
      'Die Quelle muss korrigiert werden, dann neu importieren. Beide Beteiligte werden bis dahin vorläufig geprüft.',
    selbstbeziehung: 'Die Quelle muss korrigiert werden. Hier lässt sich nichts entscheiden.',
    'unbekannte-person': 'Die Quelle muss ergänzt werden, dann neu importieren.',
  } as Record<string, string>,
  groupsTitle: 'Regelvorschläge: gleiche Beziehungstexte',
  groupsText:
    'Viele Beziehungen tragen denselben Text (z. B. „Ehemann“). Eine Regel erklärt ALLE Beziehungen mit diesem Text für nicht relevant; beim Anlegen wird jeder Treffer einmal für sein heutiges Umfeld quittiert. Ändert sich das Umfeld einer Person später, öffnet sich ihr Treffer wieder.',
  groupLine: (kind: string, count: number) => `„${kind}“: ${count} Beziehungen`,
  groupCaution: 'Vorsicht-Text: könnte eine wichtige Rolle sein, Bestätigung nötig',
  groupExamples: 'Beispiele',
  groupRule: 'Regel für diesen Text …',
  moreGroups: (n: number) => `Weitere ${n} Texte anzeigen`,
  listsTitle: 'Beziehungen',
  listLabel: 'Liste',
  lists: {
    offen: 'Offen',
    entschieden: 'Entschieden: nicht relevant',
    regel: 'Durch Regel ausgeblendet',
    angenommen: 'Angenommen',
  } as Record<string, string>,
  reasonFilter: 'Grund',
  reasonAll: 'Alle Gründe',
  searchLabel: 'Suche (Name, Beziehungstext)',
  count: (shown: number, total: number) =>
    shown === total ? `${total} Beziehungen` : `${shown} von ${total} Beziehungen`,
  empty: 'In dieser Liste steht nichts.',
  emptyOpen: 'Nichts offen: alle gespeicherten Beziehungen sind geklärt.',
  page: (p: number, n: number) => `Seite ${p} von ${n}`,
  prev: 'Zurück',
  next: 'Weiter',
  cardTitle: (from: string, kind: string, to: string) => `${from} · ${kind} · ${to}`,
  person: 'Person',
  company: 'Gesellschaft',
  unknownParty: 'ohne gespeicherte Angaben',
  born: (d: string) => `geboren ${d}`,
  mandatesOf: (ids: string[], total: number) =>
    `Mandat${total === 1 ? '' : 'e'} ${ids.join(', ')}${total > ids.length ? ` und ${total - ids.length} weitere` : ''}`,
  noMandate: 'ohne Mandat',
  textLabel: 'Beziehungstext',
  directionNote: (from: string, to: string) =>
    `${from} hat die Rolle bei ${to} (Richtung der Quelle)`,
  reasonLabel: 'Grund',
  status: {
    'ignored-decision': 'Entschieden: nicht relevant',
    'ignored-rule': 'Durch Regel ausgeblendet',
    'accepted-role': 'Kernrolle, gilt immer',
    'accepted-decision': 'Als relevant entschieden',
  } as Record<string, string>,
  roleAs: (role: string) => `zählt als: ${role}`,
  roles: {
    betriebsinhaber: 'Betriebsinhaber',
    gesellschafter: 'Gesellschafter',
    'gesetzlicher-vertreter': 'Gesetzlicher Vertreter',
    'wirtschaftlich-berechtigter': 'Wirtschaftlich Berechtigter',
  } as Record<string, string>,
  staleNext: 'Alte Entscheidung daneben',
  staleNextLine: (kind: string, relevance: string, on: string) =>
    `${relevance} vom ${on} für „${kind}“`,
  relevance: { relevant: 'relevant', 'nicht-relevant': 'nicht relevant' } as Record<string, string>,
  cautionNote: 'Vorsicht-Text: könnte eine wichtige Rolle sein.',
  ruleNote: 'Für diesen Text gibt es eine Regel.',
  actionRelevant: 'Relevant …',
  actionNotRelevant: 'Nicht relevant …',
  actionRule: 'Regel für diesen Beziehungstext …',
  actionAcknowledge: 'Quittieren …',
  actionWithdraw: 'Entscheidung zurückziehen …',
  actionLabel: (action: string, title: string) => `${action} (${title})`,
  panelTitle: {
    relevant: 'Als relevant entscheiden',
    'nicht-relevant': 'Als nicht relevant entscheiden',
    rule: 'Regel für den Beziehungstext anlegen',
    acknowledge: 'Regeltreffer quittieren',
    withdraw: 'Entscheidung zurückziehen',
    'remove-rule': 'Regel entfernen',
  } as Record<string, string>,
  panelText: {
    relevant:
      'Die Beziehung zählt dann wie die gewählte Rolle; die Beteiligten bleiben in der Sanktionsprüfung.',
    'nicht-relevant':
      'Die Beziehung wird für die Pflichten nicht berücksichtigt. Wird die Person dadurch in keiner Beziehung mehr gebraucht, ENDET ihre Sanktionsprüfung.',
    rule: 'Alle Beziehungen mit diesem Text gelten als nicht relevant. Jeder Treffer wird jetzt einmal für sein heutiges Umfeld quittiert (Sammelprotokoll).',
    acknowledge:
      'Sie bestätigen: Der Treffer der Regel ist im heutigen Umfeld beider Beteiligten weiterhin nicht relevant.',
    'remove-rule':
      'Die Regel und die Quittungen ihrer Treffer werden entfernt und im Protokoll festgehalten. Die betroffenen Beziehungen sind danach wieder offen.',
    withdraw:
      'Die Entscheidung wird aus dem Bestand genommen und im Protokoll festgehalten. Die Beziehung ist danach wieder offen (oder von einer Regel erfasst).',
  } as Record<string, string>,
  roleLabel: 'Rolle, als die die Beziehung zählt',
  roleNone: 'Bitte wählen …',
  confirmCaution:
    'Ich bestätige: dieser Text kann eine wichtige Rolle sein, und ich habe das geprüft.',
  confirmNeeded:
    'Gesperrt, solange die Bestätigung fehlt: Der Text steht auf der Vorsichtliste (z. B. Prokurist, Bevollmächtigter) oder enthält eine Kernrolle.',
  reasonInputLabel: 'Begründung (Pflicht, mindestens 3 Buchstaben oder Ziffern)',
  reasonInvalid: 'Die Begründung fehlt oder ist ungültig.',
  draftNote: 'Entwurf: geht beim Neuladen verloren',
  previewTitle: 'Wirkung',
  previewNone: 'Wirkung wird berechnet, sobald die Eingaben vollständig sind.',
  previewRelations: (n: number) =>
    `${n} ${n === 1 ? 'Beziehung wechselt' : 'Beziehungen wechseln'} die Liste.`,
  previewOpen: (before: number, after: number) => `Offen: ${before} → ${after}`,
  previewIgnored: (before: number, after: number) =>
    `Nicht relevant (ausgeblendet): ${before} → ${after}`,
  previewAck: (n: number) => `${n} Regeltreffer werden quittiert.`,
  previewNotScreened: (name: string, kind: string) =>
    `${kind === 'gesellschaft' ? 'Gesellschaft' : 'Person'} ${name} wird nicht mehr geprüft.`,
  previewScreenedAgain: (name: string, kind: string) =>
    `${kind === 'gesellschaft' ? 'Gesellschaft' : 'Person'} ${name} wird wieder geprüft.`,
  previewMoreTargets: (n: number) => `… und ${n} weitere`,
  previewNoScreenChange: 'Die Sanktionsprüfung ändert sich nicht.',
  previewFailed: 'Die Wirkung lässt sich nicht berechnen',
  save: 'Speichern',
  saving: 'Wird gespeichert …',
  cancel: 'Abbrechen',
  failed: 'Nicht gespeichert',
  savedTitle: 'Gespeichert',
  savedText: (generation: number) =>
    `Gespeichert (Generation ${generation}). Die Aktion steht im Protokoll.`,
  savedKinds: {
    relevant: 'Entscheidung „relevant“ gespeichert.',
    'nicht-relevant': 'Entscheidung „nicht relevant“ gespeichert.',
    rule: 'Regel gespeichert.',
    acknowledge: 'Regeltreffer quittiert.',
    withdraw: 'Entscheidung zurückgezogen.',
    'remove-rule': 'Regel entfernt.',
  } as Record<string, string>,
  savedAcks: (n: number) => `${n} Regeltreffer quittiert (Sammelprotokoll).`,
  dismiss: 'Meldung schließen',
  discardDrafts: 'Entwürfe verwerfen',
  staleTitle: 'Veraltete Entscheidungen',
  staleText:
    'Diese Entscheidungen passen nicht mehr zu den gespeicherten Angaben (Person umbenannt, Text geändert, Person fehlt) oder ihr Umfeld hat sich geändert. Sie gelten nicht; die Beziehung ist offen. Sie lassen sich nur ausdrücklich zurückziehen.',
  staleWhy: {
    'person-fehlt': 'Person nicht mehr gespeichert',
    geaendert: 'Name, Geburtsdatum oder Text geändert',
    'umfeld-geaendert': 'Umfeld geändert',
    'umfeld-unbekannt': 'Umfeld nie festgehalten',
  } as Record<string, string>,
  staleLine: (from: string, kind: string, to: string) => `${from} · ${kind} · ${to}`,
  onlyIgnoredTitle: 'Nicht mehr geprüft',
  onlyIgnoredText:
    'Diese Beteiligten kommen nur noch in Beziehungen vor, die als „nicht relevant“ entschieden sind. Sie werden nicht auf Sanktionslisten geprüft.',
  notScreenedTitle: 'Nicht prüfbar',
  notScreenedText:
    'Für diese Beteiligten fehlt der Name (keine Angaben gespeichert) oder sie stammen aus abgelehnten Zeilen des Imports. Sie lassen sich nicht prüfen: Quelle korrigieren und neu importieren.',
  notScreenedLine: (name: string, why: string) => `${name}: ${why}`,
  notScreenedWhy: {
    'keine-identitaet': 'keine Angaben gespeichert',
    'zeile-abgelehnt': 'aus abgelehnter Zeile des Imports',
  } as Record<string, string>,
  showMore: (n: number) => `Weitere ${n} anzeigen`,
  noise:
    'Hinweis: Das Umfeld zählt JEDE Beziehung einer Person. Bei Personen mit vielen Beziehungen (z. B. eine Holding) öffnet jede neue Beziehung alle ihre „nicht relevant“-Einträge wieder; das ist gewollt, kann die Liste aber füllen.',
  ruleNoRemove:
    'Eine Regel lässt sich unten im Bereich „Regeln“ entfernen. Einzelne Treffer lassen sich auch über „Relevant …“ gesondert entscheiden.',
  rulesTitle: 'Regeln',
  rulesText:
    'Jede Regel erklärt alle Beziehungen mit einem Text für nicht relevant. Entfernen Sie eine Regel, sind ihre Treffer wieder offen („Unbekannter Beziehungstext“) und die Beteiligten, die nur noch durch diese Regel ausgeblendet waren, werden wieder geprüft. Einzelentscheidungen bleiben.',
  rulesEmpty: 'Es gibt keine Regeln.',
  ruleLine: (kind: string, hits: number) =>
    `„${kind}“: ${hits} ${hits === 1 ? 'Treffer' : 'Treffer'} (quittiert)`,
  ruleSince: (on: string) => `angelegt am ${on}`,
  ruleReason: 'Begründung',
  ruleRemove: 'Regel entfernen …',
  rulesShowMore: (n: number) => `Weitere ${n} Regeln anzeigen`,
  panelTitleRemoveRule: 'Regel entfernen',
  panelTextRemoveRule:
    'Die Regel und die Quittungen ihrer Treffer werden entfernt und im Protokoll festgehalten. Die betroffenen Beziehungen sind danach wieder offen.',
  removeRuleReopened: (n: number) =>
    `${n} ${n === 1 ? 'Beziehung wird' : 'Beziehungen werden'} wieder offen.`,
  removeRuleAcks: (n: number) => `${n} Quittungen werden entfernt.`,
  savedRuleRemoved: 'Regel entfernt.',
  staleBannerLead: 'Der gespeicherte Stand hat sich geändert, seit die Maske geöffnet wurde.',
} as const;

/** Why an action of the clarification list was refused (falls back to the edit texts and `IMPORT_REASON_TEXTS`). */
export const CLARIFY_ERROR_TEXTS: Readonly<Partial<Record<Reason, string>>> = {
  'bad-decision':
    'Diese Aktion ist für die Beziehung nicht möglich (Beziehung nicht mehr gespeichert, Richtung unklar, Person mehrdeutig, Kernrolle, keine Regel oder keine Entscheidung vorhanden).',
  'needs-confirmation':
    'Der Text steht auf der Vorsichtliste: Die ausdrückliche Bestätigung fehlt.',
  'core-role-rule': 'Für einen Text, der eine Kernrolle ist, gibt es keine Regel.',
  'duplicate-id': 'Für diesen Beziehungstext gibt es schon eine Regel.',
  'bad-response': 'Es sind keine Beziehungen gespeichert.',
  'too-large':
    'Zu groß: Das Protokoll oder eine Liste (Entscheidungen, Regeln, Quittungen) ist voll. Es wurde nichts gespeichert.',
};

/** "Klären > Rechtsformen" (round 31). The legal classification of an own form is the firm's responsibility; gwg checks none of it. */
export const FORMS_UI = {
  title: 'Rechtsformen verwalten',
  intro:
    'Hier stehen alle Rechtsformen, die gwg kennt: die eingebauten und Ihre eigenen. Rechtsformen, die der Import nicht erkennt, beantworten Sie unten. Eine abgelehnte Zeile kommt erst durch einen neuen Import ins System.',
  responsibility: 'Die rechtliche Einordnung liegt bei Ihnen; gwg prüft sie nicht.',
  typesTitle: 'Was die Prüfart bedeutet',
  typesText:
    'Die Prüfart sagt, welche Art Prüfung ein Mandat dieser Form braucht, und wird in der Mandatsliste und im Abgleich mit angezeigt. gwg führt die Prüfung nicht selbst durch und wertet nichts neu aus; ändern Sie die Prüfart einer Form, müssen Sie die betroffenen Mandate selbst neu prüfen.',
  checkTypes: {
    A: 'Prüfart A: natürliche Person oder nicht eingetragener Einzelunternehmer',
    B: 'Prüfart B: eingetragener Einzelkaufmann',
    C: 'Prüfart C: Gesellschaft oder Verein (mit wirtschaftlich Berechtigten)',
  } as Record<string, string>,
  checkTypeShort: { A: 'A', B: 'B', C: 'C' } as Record<string, string>,
  checkTypeConsequence: {
    A: 'Folge: Das Mandat gilt als Einzelperson; es gibt keine Gesellschafter oder wirtschaftlich Berechtigten zu klären.',
    B: 'Folge: Das Mandat gilt als eingetragener Einzelkaufmann; der Registerabruf gehört je nach Einstellung dazu.',
    C: 'Folge: Das Mandat gilt als Gesellschaft; Gesellschafter und wirtschaftlich Berechtigte gehören zur Prüfung.',
  } as Record<string, string>,
  registerLabel: 'Registerabruf gehört zur Prüfung',
  registerYes: 'Registerabruf: ja',
  registerNo: 'Registerabruf: nein',
  registerHelp:
    'Ja heißt: zur Prüfung gehört der Abruf aus dem Handels- oder Transparenzregister. Im Zweifel „ja“ wählen (gwg rechnet bei unbekannten Formen auch so).',
  listTitle: 'Alle Rechtsformen',
  searchLabel: 'Suche (Name, Schreibweise)',
  count: (shown: number, total: number) =>
    shown === total
      ? `${total} ${total === 1 ? 'Rechtsform' : 'Rechtsformen'}`
      : `${shown} von ${total} Rechtsformen`,
  builtin: 'eingebaut',
  own: 'eigene Form',
  mandates: (n: number) => `${n} ${n === 1 ? 'Mandat' : 'Mandate'}`,
  spellings: 'Schreibweisen',
  moreSpellings: (n: number) => `… und ${n} weitere`,
  createdLine: (on: string, reason: string) => `Angelegt am ${on}: ${reason}`,
  none: 'keine',
  actionAlias: 'Schreibweise ergänzen …',
  actionChange: 'Ändern …',
  actionRemove: 'Entfernen …',
  actionLabel: (action: string, name: string) => `${action} (${name})`,
  removeBlocked: (n: number) =>
    n > 0
      ? `Kann nicht entfernt werden: ${n} ${n === 1 ? 'Mandat nutzt' : 'Mandate nutzen'} die Form.`
      : 'Kann nicht entfernt werden: ein gespeicherter Beteiligter nutzt die Form.',
  builtinNote: 'Eingebaute Formen lassen sich nicht ändern; Schreibweisen können Sie ergänzen.',
  newFormButton: 'Neue Rechtsform anlegen …',
  more: (n: number) => `Weitere ${n} anzeigen`,
  page: (p: number, n: number) => `Seite ${p} von ${n}`,
  prev: 'Zurück',
  next: 'Weiter',
  questionsTitle: 'Fragen aus dem Import',
  questionsText:
    'Diese Rechtsformen hat der Import nicht erkannt. Die zugehörigen Mandatszeilen wurden abgelehnt. Ordnen Sie den Text einer vorhandenen Form als Schreibweise zu oder legen Sie eine neue Form an.',
  questionsNote:
    'Die Fragen stammen aus dem letzten gespeicherten Import (mit oder ohne Personen-Datei). Fehlt hier eine Frage, ergänzen Sie die Schreibweise von Hand (Knopf „Schreibweise ergänzen“ bei der passenden Form), den Text sehen Sie auf der Import-Seite.',
  questionsEmpty: 'Der letzte gespeicherte Import hatte keine unbekannten Rechtsformen.',
  questionsNone:
    'Es ist noch kein Import gespeichert (Mandanten › Import), daher gibt es keine Fragen.',
  pendingLine: (n: number) =>
    `${n} ${n === 1 ? 'Mandat wartet' : 'Mandate warten'} auf eine Antwort (nicht gespeichert, aber als Beteiligte schon vorläufig geprüft).`,
  affectedPartiesTitle: (n: number) =>
    `Gesellschaften in den gespeicherten Beziehungen mit dieser Form (keine Mandate, ihre Prüfpflichten ändern sich ebenfalls): ${n}`,
  affectedPartyLine: (name: string, register: string | null) =>
    `${name}${register ? `, Register ${register}` : ''}`,
  affectedPendingTitle: (mandates: number, questions: number) =>
    `Wartende Mandate (noch nicht gespeichert), deren Rechtsform-Frage diese Form beantwortet: ${mandates} Mandate in ${questions} ${questions === 1 ? 'Frage' : 'Fragen'}. Sie kommen beim nächsten Import mit den neuen Pflichten.`,
  affectedPendingLine: (text: string, count: number) =>
    `„${text}“: ${count} ${count === 1 ? 'Datensatz' : 'Datensätze'}`,
  questionLine: (text: string, count: number) =>
    `„${text === '' ? '(keine Angabe)' : text}“: ${count} ${count === 1 ? 'Datensatz' : 'Datensätze'}`,
  questionExamples: (ids: readonly string[]) => `Mandate, zum Beispiel: ${ids.join(', ')}`,
  questionNotAnswerable:
    'Dazu lässt sich keine Schreibweise anlegen (keine Angabe in der Quelle oder eine Kennung ohne Namen im Katalog): die Quelle muss ergänzt werden.',
  questionAnswered: (label: string) =>
    `Beantwortet: zählt als „${label}“. Die abgelehnten Zeilen werden erst nach einem neuen Import aufgenommen.`,
  questionAssign: 'Als Schreibweise einer vorhandenen Form zuordnen …',
  questionNew: 'Neue Form anlegen …',
  panelTitle: {
    'question-assign': 'Als Schreibweise zuordnen',
    'question-new': 'Neue Rechtsform anlegen',
    alias: 'Schreibweise ergänzen',
    change: 'Eigene Rechtsform ändern',
    remove: 'Eigene Rechtsform entfernen',
    create: 'Neue Rechtsform anlegen',
  } as Record<string, string>,
  panelText: {
    'question-assign':
      'Der Text wird als zusätzliche Schreibweise der gewählten Form gespeichert. Die Form selbst und ihre Pflichten ändern sich nicht. Bestehende Mandate behalten ihre Form.',
    'question-new':
      'Der Text wird die erste Schreibweise der neuen Form. Mandate dieser Form werden mit der gewählten Prüfart geprüft.',
    alias:
      'Die Schreibweise bestimmt nur, wie künftige Importzeilen gelesen werden. Bestehende Mandate behalten ihre Form, ihre Pflichten ändern sich nicht.',
    change:
      'Sie ändern die Bezeichnung und/oder die Einordnung. Ändert sich die Prüfart oder der Registerabruf, ändern sich die Prüfpflichten aller Mandate dieser Form: Sie müssen sie danach selbst neu prüfen.',
    remove:
      'Die Form und die ihr ergänzten Schreibweisen werden entfernt. Das geht nur, wenn kein Mandat und kein gespeicherter Beteiligter sie nutzt.',
    create:
      'Legen Sie eine eigene Form an, wenn keine vorhandene passt. Der Schlüssel wird aus dem Namen gebildet (a bis z, Ziffern, Bindestriche) und lässt sich später nicht ändern.',
  } as Record<string, string>,
  formPickLabel: 'Zu welcher Form gehört der Text?',
  formPickNone: 'Bitte wählen …',
  nameLabel: 'Name der neuen Form',
  keyLabel: 'Schlüssel (a bis z, Ziffern, Bindestriche; später nicht änderbar)',
  checkTypeLabel: 'Prüfart',
  aliasesLabel: 'Weitere Schreibweisen (eine je Zeile, freiwillig)',
  aliasLabel: 'Neue Schreibweise',
  labelLabel: 'Bezeichnung',
  reasonInputLabel: 'Begründung (Pflicht, mindestens 3 Buchstaben oder Ziffern)',
  reasonInvalid: 'Die Begründung fehlt oder ist ungültig.',
  draftNote: 'Entwurf: geht beim Neuladen verloren',
  previewTitle: 'Wirkung',
  previewNone: 'Die Wirkung wird berechnet, sobald die Eingaben vollständig sind.',
  previewFailed: 'Das ist so nicht möglich',
  previewAssign: (text: string, label: string) =>
    `Der Text „${text}“ wird eine Schreibweise von „${label}“.`,
  previewAssignNoop:
    'Der Text ist dieser Form schon als Schreibweise zugeordnet: nur ein Protokolleintrag, das Buch bleibt gleich.',
  previewNewForm: (label: string, type: string, reg: boolean) =>
    `Neue Form „${label}“ mit Prüfart ${type}, Registerabruf ${reg ? 'ja' : 'nein'}.`,
  previewAlias: (alias: string, label: string) =>
    `Die Schreibweise „${alias}“ wird bei „${label}“ ergänzt.`,
  previewLater: 'Abgelehnte Zeilen werden erst nach einem neuen Import aufgenommen.',
  previewChangeLines: {
    label: (a: string, b: string) =>
      `Bezeichnung: „${a}“ → „${b}“ (die alte bleibt als Schreibweise reserviert)`,
    checkType: (a: string, b: string) => `Prüfart: ${a} → ${b}`,
    registerLookup: (a: boolean, b: boolean) =>
      `Registerabruf: ${a ? 'ja' : 'nein'} → ${b ? 'ja' : 'nein'}`,
  },
  affectedTitle: (n: number) =>
    n === 0
      ? 'Kein gespeichertes Mandat nutzt diese Form: keine Prüfpflichten ändern sich.'
      : `Betroffene Mandate: ${n}. Ihre Prüfpflichten ändern sich, Sie müssen sie neu prüfen.`,
  affectedDuties: (oldT: string, oldR: boolean, newT: string, newR: boolean) =>
    `Alte Prüfpflicht: Prüfart ${oldT}, Registerabruf ${oldR ? 'ja' : 'nein'}. Neue Prüfpflicht: Prüfart ${newT}, Registerabruf ${newR ? 'ja' : 'nein'}.`,
  affectedLine: (id: string, name: string, active: boolean) =>
    `${id} · ${name}${active ? '' : ' (inaktiv)'}`,
  affectedMore: (n: number) => `… und ${n} weitere Mandate`,
  previewRemove: (label: string, freed: number) =>
    `Die Form „${label}“ wird entfernt; ${freed} Schreibweisen werden wieder frei.`,
  save: 'Speichern',
  saving: 'Wird gespeichert …',
  cancel: 'Abbrechen',
  failed: 'Nicht gespeichert',
  savedTitle: 'Gespeichert',
  savedText: (generation: number) =>
    `Gespeichert (Generation ${generation}). Die Aktion steht im Protokoll.`,
  savedKinds: {
    'question-assign': 'Die Schreibweise wurde der Form zugeordnet.',
    'question-new': 'Die neue Rechtsform wurde angelegt.',
    create: 'Die neue Rechtsform wurde angelegt.',
    alias: 'Die Schreibweise wurde ergänzt.',
    change: 'Die Rechtsform wurde geändert.',
    remove: 'Die Rechtsform wurde entfernt.',
  } as Record<string, string>,
  savedNextImport:
    'Die abgelehnten Zeilen werden erst nach einem neuen Import aufgenommen. Gehen Sie dazu zur Seite Mandanten › Import und lesen Sie die Dateien noch einmal ein.',
  savedAffected: (n: number) =>
    `${n} ${n === 1 ? 'Mandat muss' : 'Mandate müssen'} neu geprüft werden (Prüfpflichten geändert).`,
  dismiss: 'Meldung schließen',
  discardDrafts: 'Entwürfe verwerfen',
} as const;

/** Why a legal-form action was refused (falls back to the edit texts and `IMPORT_REASON_TEXTS`). */
export const FORMS_ERROR_TEXTS: Readonly<Partial<Record<Reason, string>>> = {
  'bad-form':
    'Die Angabe ist ungültig: Name, Schlüssel (a bis z, Ziffern, Bindestriche), Prüfart oder Schreibweise fehlt oder ist unbrauchbar, oder es hat sich nichts geändert.',
  'bad-form-reason': 'Die Begründung fehlt oder ist ungültig.',
  'duplicate-form': 'Es gibt schon eine eigene Form mit diesem Schlüssel.',
  'alias-collision':
    'Der Name oder eine Schreibweise gehört schon zu einer anderen Rechtsform (auch eingebaute und frühere Bezeichnungen zählen). Wählen Sie einen anderen Text.',
  'builtin-form': 'Eine eingebaute Rechtsform lässt sich nicht ändern oder entfernen.',
  'form-in-use':
    'Die Form wird noch von einem Mandat oder einem gespeicherten Beteiligten benutzt und lässt sich nicht entfernen.',
  'unknown-legal-form': 'Diese Rechtsform gibt es nicht (mehr).',
  'too-large':
    'Zu groß: Das Protokoll oder die Liste der Formen oder Schreibweisen ist voll. Es wurde nichts gespeichert.',
};

/** "Klären > Offene Fälle" (round 31): the stored findings of the import comparisons. */
export const ISSUES_UI = {
  title: 'Offene Fälle',
  intro:
    'Hier stehen die Befunde der Importabgleiche, die noch offen sind. Ein Befund löst sich von selbst, sobald ein späterer Abgleich ihn nicht mehr findet. gwg löscht und ändert dabei keine Mandate.',
  openHeader: (n: number) => `Offen: ${n}`,
  empty: 'Keine offenen Fälle.',
  emptyFiltered: 'Kein offener Fall passt zu Filter und Suche.',
  countsTitle: 'Zahlen',
  kindLabel: 'Art',
  kindAll: 'Alle Arten',
  searchLabel: 'Suche (Nummer, Name, Text)',
  count: (shown: number, total: number) =>
    shown === total
      ? `${total} ${total === 1 ? 'offener Fall' : 'offene Fälle'}`
      : `${shown} von ${total} offenen Fällen`,
  kinds: {
    ungueltig: 'Ungültig nach Abgleich',
    verschwunden: 'Verschwunden',
    doppelt: 'Nummer doppelt',
    'nicht-gelesen': 'Nicht gelesen',
  } as Record<string, string>,
  explain: {
    ungueltig:
      'Der Abgleich hätte das Mandat ungültig gemacht (zum Beispiel ein Widerspruch zwischen Status und Mandatsende). Es wurde NICHT übernommen; das gespeicherte Mandat gilt unverändert weiter.',
    verschwunden:
      'Das Mandat stand in einem Import, der als vollständig gemeldet war, nicht mehr. Es bleibt gespeichert (Aufbewahrung), nichts wurde gelöscht.',
    doppelt:
      'Die Nummer steht mehrfach im gespeicherten Stand oder im Import. Solche Nummern werden nie abgeglichen.',
    'nicht-gelesen':
      'Die Nummer kam im Import nur in einer abgelehnten, wartenden oder doppelten Zeile vor und konnte nicht gelesen werden.',
  } as Record<string, string>,
  advice: {
    ungueltig:
      'Vorschlag: Status und Mandatsende in der Quelle prüfen und neu importieren. Ist das Mandat im nächsten Import gültig, löst sich der Fall von selbst.',
    verschwunden:
      'Vorschlag: Kommt das Mandat im nächsten vollständigen Import wieder vor? Dann löst sich der Fall von selbst. Wurde es beendet, sollte die Quelle es als inaktiv mit Mandatsende zeigen; sonst die Quelle klären.',
    doppelt: 'Vorschlag: Die doppelte Nummer in der Quelle bereinigen und neu importieren.',
    'nicht-gelesen':
      'Vorschlag: Die abgelehnte Zeile auf der Import-Seite ansehen (bei einer unbekannten Rechtsform: Klären › Rechtsformen beantworten) und neu importieren.',
  } as Record<string, string>,
  since: (since: string, last: string, days: number) =>
    `Seit ${since} offen (vor ${days} ${days === 1 ? 'Tag' : 'Tagen'}), zuletzt gesehen ${last}.`,
  mandateLine: (id: string, name: string | null) =>
    name === null ? `Mandat ${id}` : `Mandat ${id} · ${name}`,
  notStored: 'Das Mandat ist nicht gespeichert.',
  openMandate: 'Mandat öffnen',
  openMandateLabel: (id: string) => `Mandat ${id} öffnen`,
  back: 'Zurück zu den offenen Fällen',
  page: (p: number, n: number) => `Seite ${p} von ${n}`,
  prev: 'Zurück',
  next: 'Weiter',
  dismiss: 'Als erledigt vermerken …',
  dismissLabel: (kind: string, id: string) => `Als erledigt vermerken (${kind}, Mandat ${id})`,
  dismissTitle: 'Zur Kenntnis genommen und erledigt',
  dismissText:
    'Der Fall verschwindet aus dieser Liste und der Vermerk steht mit Ihrer Begründung im Protokoll. Das unterdrückt NICHTS: Besteht der Befund beim nächsten Abgleich weiter, kommt der Fall wieder.',
  reasonInputLabel: 'Begründung (Pflicht, mindestens 3 Buchstaben oder Ziffern)',
  reasonInvalid: 'Die Begründung fehlt oder ist ungültig.',
  draftNote: 'Entwurf: geht beim Neuladen verloren',
  save: 'Als erledigt vermerken',
  saving: 'Wird gespeichert …',
  cancel: 'Abbrechen',
  failed: 'Nicht gespeichert',
  savedTitle: 'Gespeichert',
  savedText: (generation: number, id: string, kind: string) =>
    `Der Fall „${kind}“ zu Mandat ${id} ist als erledigt vermerkt (Generation ${generation}). Er kommt beim nächsten Abgleich wieder, wenn er weiter besteht.`,
  dismissAgain: 'Meldung schließen',
} as const;

export const ISSUES_ERROR_TEXTS: Readonly<Partial<Record<Reason, string>>> = {
  'bad-id': 'Diesen offenen Fall gibt es nicht mehr (ein Abgleich hat ihn inzwischen gelöst).',
  'too-large': 'Zu groß: Das Protokoll ist voll. Es wurde nichts gespeichert.',
};

/** "Klären > Prüfziele" (round 31): who the sanctions screening has to cover. */
export const TARGETS_UI = {
  title: 'Prüfziele der Sanktionsprüfung',
  intro:
    'Hier steht, wen die Sanktionsprüfung nach dem heutigen Stand der Klärung umfassen soll: Personen und Gesellschaften aus den gespeicherten Beziehungen und die Beteiligten der Mandate. Der Abgleich mit der Liste ist noch nicht gebaut; die Datei unten bereitet ihn vor.',
  noSnapshotTitle: 'Noch nichts gespeichert',
  noSnapshot:
    'Die Prüfziele ergeben sich aus den gespeicherten Mandaten und Beziehungen. Es sind noch keine Mandate gespeichert (Mandanten › Import); Beziehungen kommen mit einer Personen-Datei neben der Mandanten-Datei.',
  extraReasons: {
    'nicht-mehr-im-import': 'nicht mehr im Import (wird weiter geprüft)',
  } as Record<string, string>,
  droppedNote: (since: string) =>
    `Nicht mehr im Import seit ${since}: wird weiter geprüft, bis Sie bestätigen, dass die Person oder Gesellschaft ausgeschieden ist.`,
  droppedRelation: (kind: string, other: string, outgoing: boolean) =>
    outgoing ? `${kind} bei ${other}` : `${other} als ${kind}`,
  droppedBefore: (list: string) => `Bisherige Beziehungen: ${list}`,
  noRelationNote:
    'Mandat ohne Beziehungsdaten: wird als Mandant geprüft; Gesellschafter und Vertreter fehlen bis zum Import mit Personen-Datei.',
  endedNote:
    'Mandat beendet: wird weiter geprüft (Kanzlei-Regel; hier wegen eines offenen Treffers oder weil die Regel „beendete Mandate prüfen“ gilt).',
  endedSkippedNote: 'Mandat beendet, nach Kanzlei-Regel nicht geprüft.',
  endedSkippedExplain:
    'Dieser Beteiligte hängt nur an beendeten Mandaten und wird nicht auf Sanktionslisten geprüft (Regel der Kanzlei, kein Gesetz). Er wird wieder geprüft, sobald eines seiner Mandate wieder aktiv ist. Ein offener Treffer hält ihn in der Prüfung, bis er entschieden ist.',
  dropOpen: 'Als ausgeschieden bestätigen',
  dropOpenLabel: (name: string) => `Als ausgeschieden bestätigen: ${name}`,
  dropTitle: 'Als ausgeschieden bestätigen',
  dropText: (name: string) =>
    `${name} wird danach nicht mehr geprüft. Gespeicherte Entscheidungen zu den früheren Beziehungen bleiben als „veraltet“ stehen. Taucht die Person oder Gesellschaft in einem späteren Import wieder auf, wird sie wieder geprüft. Der Grund wird im Protokoll festgehalten.`,
  dropReasonLabel: 'Begründung (mindestens 3 Buchstaben oder Ziffern, Pflicht)',
  dropReasonInvalid: 'Die Begründung ist zu kurz oder enthält unzulässige Zeichen.',
  dropDraftNote: 'Entwurf: geht beim Neuladen verloren.',
  dropSave: 'Bestätigen und speichern',
  dropSaving: 'Wird gespeichert …',
  dropCancel: 'Abbrechen',
  dropFailed: 'Nicht gespeichert',
  dropSaved: (name: string, generation: number) =>
    `${name} wird nicht mehr geprüft (als ausgeschieden bestätigt, Stand ${generation}).`,
  countsTitle: 'Zahlen',
  lists: {
    bestaetigt: 'Bestätigt',
    vorlaeufig: 'Vorläufig',
    'nicht-geprueft': 'Nicht geprüft',
    ignoriert: 'Nicht mehr geprüft',
  } as Record<string, string>,
  listHelp: {
    bestaetigt:
      'Teil einer angenommenen Beziehung (Kernrolle oder „relevant“) oder Beteiligter eines Mandats: wird geprüft.',
    vorlaeufig:
      'Bisher nur über offene Beziehungen bekannt (Klärung steht aus) oder nicht mehr im Import (Bestätigung steht aus): wird vorsichtshalber trotzdem geprüft.',
    'nicht-geprueft':
      'Kann nicht geprüft werden: keine Angaben gespeichert oder aus einer abgelehnten Zeile des Imports. Quelle korrigieren und neu importieren.',
    ignoriert:
      'Wird nicht geprüft: alle Beziehungen sind als nicht relevant entschieden, oder der Beteiligte hängt nur an beendeten Mandaten (Regel der Kanzlei).',
  } as Record<string, string>,
  listLabel: 'Liste',
  searchLabel: 'Suche (Name, Geburtsdatum)',
  count: (shown: number, total: number) =>
    shown === total
      ? `${total} ${total === 1 ? 'Eintrag' : 'Einträge'}`
      : `${shown} von ${total} Einträgen`,
  empty: 'In dieser Liste steht nichts.',
  person: 'Person',
  company: 'Gesellschaft',
  born: (d: string) => `geboren ${d}`,
  noBirth: 'ohne Geburtsdatum',
  statusLine: (s: string) => `Status: ${s}`,
  statuses: {
    bestaetigt: 'bestätigt',
    vorlaeufig: 'vorläufig',
    'nicht-geprueft': 'nicht geprüft',
    ignoriert: 'nicht mehr geprüft',
  } as Record<string, string>,
  originMandate: 'Ist selbst ein Mandat',
  originMandates: (ids: readonly string[], total: number) =>
    `${total === 1 ? 'Mandat' : 'Mandate'} ${ids.join(', ')}${total > ids.length ? ` und ${total - ids.length} weitere` : ''}`,
  originNone: 'ohne Mandat',
  openReasons: (reasons: readonly string[]) => `Offen wegen: ${reasons.join('; ')}`,
  notScreenedWhy: {
    'keine-identitaet': 'keine Angaben zur Person oder Gesellschaft gespeichert',
    'zeile-abgelehnt': 'stammt aus einer abgelehnten Zeile des Imports',
  } as Record<string, string>,
  rejectedRow: (source: string, line: number, reason: string) =>
    `Quelle ${source}, Zeile ${line}${reason === '' ? '' : `, abgelehnt wegen ${reason}`}`,
  ignoredNote: 'Wird nicht geprüft, weil alle Beziehungen als nicht relevant entschieden sind.',
  ignoredShow: 'Entscheidung ansehen',
  ignoredHide: 'Entscheidung ausblenden',
  ignoredBy: {
    entscheidung: 'Einzelentscheidung',
    regel: 'Regel für den Beziehungstext',
  } as Record<string, string>,
  ignoredLine: (by: string, kind: string, other: string) => `${by}: „${kind}“ mit ${other}`,
  ignoredDecidedOn: (on: string, reason: string) => `am ${on}: ${reason}`,
  ignoredWhere:
    'Zurücknehmen können Sie das unter Klären › Beziehungen (Liste „Entschieden“ oder „Durch Regel ausgeblendet“, Knopf „Entscheidung zurückziehen“ oder „Regel entfernen“).',
  page: (p: number, n: number) => `Seite ${p} von ${n}`,
  prev: 'Zurück',
  next: 'Weiter',
  exportTitle: 'Prüfziele als Datei',
  exportText:
    'Schreibt die Prüfziele, die nicht prüfbaren und die nicht mehr geprüften Beteiligten in eine Datei, als Vorbereitung für den Sanktionsabgleich.',
  exportWarn:
    'Die Datei ist UNVERSCHLÜSSELT und enthält Namen, Geburtsdaten und Mandantennummern. gwg schützt sie nicht; Ablage, Zugriff und Löschung sind Aufgabe des nachgelagerten Prozesses.',
  exportButton: 'Prüfziele als Datei',
  exported: (name: string) => `Datei „${name}“ wurde zum Speichern angeboten.`,
  exportFailed: 'Die Datei konnte nicht geschrieben werden',
  standLine: (date: string, source: string) =>
    `Stand der Beziehungen: Import vom ${date} (${source}).`,
} as const;

/* ---------------------------------------------------------------- round 33: backup, restore, audit log */

/** The words each refused backup or archive file is explained with (one text per `FileProblem`). */
export const FILE_PROBLEM_TEXTS = {
  backup: {
    'not-json': 'Die Datei ist keine gwg-Datei: Sie lässt sich nicht als JSON lesen.',
    'not-object': 'Die Datei hat nicht den Aufbau einer gwg-Sicherung (kein JSON-Objekt).',
    'wrong-format': 'Das ist keine gwg-Sicherung: Das Format in der Datei ist ein anderes.',
    'is-other-file':
      'Das ist die Archivdatei eines Protokolls, keine Sicherung. Archivdateien lassen sich unter System › Protokoll ansehen.',
    'wrong-version':
      'Die Datei hat eine andere Version des Formats, als diese gwg-Fassung kennt. Sie wurde nicht gelesen.',
    'unknown-keys':
      'Die Datei enthält Felder, die gwg nicht kennt, oder es fehlen Felder. Eine solche Datei wird nicht gelesen.',
    'bad-checksum':
      'Die Prüfsumme stimmt nicht: Die Datei ist beschädigt oder wurde verändert. Bitte eine andere Sicherung nehmen.',
    'too-large': 'Die Datei ist größer als erlaubt. Sie wurde nicht gelesen.',
    'bad-date': 'Das Datum in der Datei ist ungültig.',
    'bad-content':
      'Der Rahmen der Datei stimmt, aber ein Teil ihres Inhalts ist nicht lesbar (beschädigt oder aus einer anderen Fassung von gwg).',
    'storage-failed':
      'Die Prüfsumme konnte in diesem Browser nicht berechnet werden. Die Datei wurde nicht gelesen.',
  },
  archive: {
    'not-json': 'Die Datei ist keine gwg-Datei: Sie lässt sich nicht als JSON lesen.',
    'not-object': 'Die Datei hat nicht den Aufbau einer Archivdatei (kein JSON-Objekt).',
    'wrong-format':
      'Das ist keine Archivdatei des Protokolls: Das Format in der Datei ist ein anderes.',
    'is-other-file':
      'Das ist eine Sicherung, keine Archivdatei des Protokolls. Sicherungen lassen sich unter System › Sicherung einspielen.',
    'wrong-version':
      'Die Datei hat eine andere Version des Formats, als diese gwg-Fassung kennt. Sie wurde nicht gelesen.',
    'unknown-keys':
      'Die Datei enthält Felder, die gwg nicht kennt, oder es fehlen Felder. Eine solche Datei wird nicht gelesen.',
    'bad-checksum': 'Die Prüfsumme stimmt nicht: Die Datei ist beschädigt oder wurde verändert.',
    'too-large': 'Die Datei ist größer als erlaubt. Sie wurde nicht gelesen.',
    'bad-date': 'Das Datum in der Datei ist ungültig.',
    'bad-content':
      'Der Rahmen der Datei stimmt, aber ein Eintrag ist nicht lesbar (beschädigt oder aus einer anderen Fassung von gwg).',
    'storage-failed':
      'Die Prüfsumme konnte in diesem Browser nicht berechnet werden. Die Datei wurde nicht gelesen.',
  },
} as const;

export const FILE_UI = {
  refused: 'Die Datei wurde abgelehnt',
  unchanged: 'Es wurde nichts geändert und nichts gespeichert.',
  codeLabel: 'Grund',
  readFailed: 'Die Datei konnte nicht gelesen werden.',
  tooLargeFile: (size: string, limit: string) =>
    `Die Datei ist ${size} groß; erlaubt sind höchstens ${limit}. Sie wurde nicht gelesen.`,
  reading: 'Die Datei wird gelesen und geprüft …',
} as const;

/** Sizes in MB for the file messages, German decimal comma. */
export function formatMegabytes(bytesOrChars: number): string {
  const mb = bytesOrChars / 1_000_000;
  const shown =
    mb >= 10 ? Math.round(mb) : Math.max(bytesOrChars > 0 ? 0.1 : 0, Math.round(mb * 10) / 10);
  return `${shown.toLocaleString('de-DE')} MB`;
}

/** A whole number with the German thousands separator. */
export const formatCount = (n: number): string => n.toLocaleString('de-DE');

export const BACKUP_UI = {
  title: 'Sicherung',
  intro:
    'Hier schreiben Sie eine Sicherungsdatei des gesamten gespeicherten Standes und spielen eine Sicherung wieder ein.',
  unencryptedTitle: 'Sicherungsdateien sind nicht verschlüsselt',
  unencrypted:
    'Die Datei ist UNVERSCHLÜSSELT und enthält Mandantennummern, Namen und alle Entscheidungen im Klartext. gwg schützt sie nicht; Ablage, Zugriff und Löschung sind Aufgabe des nachgelagerten Prozesses (Speicherort, Zugriffsrechte, Datensicherung der Kanzlei).',
  lastTitle: 'Letzte Sicherung',
  lastLine: (date: string, days: number) =>
    days <= 0
      ? `Letzte Sicherung: ${date} (heute)`
      : `Letzte Sicherung: ${date} (vor ${days} ${days === 1 ? 'Tag' : 'Tagen'})`,
  lastNever: 'Letzte Sicherung: noch nie',
  lastSource: {
    exported: 'Die Sicherungsdatei wurde an diesem Tag geschrieben.',
    restored: 'An diesem Tag wurde die Sicherung eingespielt, die dieser Stand jetzt wiedergibt.',
    archived: 'Der Tag steht in einem Vermerk zu archivierten Protokolleinträgen.',
  } as Record<string, string>,
  warnNever:
    'Es ist keine Sicherung bekannt. Bitte jetzt eine Sicherungsdatei schreiben und an einem geschützten Ort ablegen.',
  warnOld: (days: number, limit: number) =>
    `Die letzte Sicherung ist ${days} Tage alt (Hinweis ab ${limit} Tagen; der Wert ist ein Startvorschlag des Tools, kein Gesetz). Bitte eine neue Sicherungsdatei schreiben.`,
  exportTitle: 'Sicherungsdatei schreiben',
  exportText:
    'Schreibt den gesamten Stand in eine Datei, die Sie auf dem Gerät speichern. Jede Sicherung wird im Protokoll vermerkt (Datum, Prüfsumme, Zahlen).',
  exportButton: 'Sicherung herunterladen',
  exporting: 'Wird geschrieben …',
  exported: (name: string, checksum: string) =>
    `Die Datei „${name}“ wurde zum Speichern angeboten und im Protokoll vermerkt (Prüfsumme ${checksum} …). Die Datei ist unverschlüsselt.`,
  exportedNotLogged: (name: string, reason: string) =>
    `Die Datei „${name}“ wurde zum Speichern angeboten, konnte aber NICHT im Protokoll vermerkt werden (${reason}). Die letzte Sicherung bleibt deshalb unverändert.`,
  exportFailed: 'Die Sicherung konnte nicht geschrieben werden',
  restoreTitle: 'Sicherung einspielen',
  restoreText:
    'Wählen Sie eine Sicherungsdatei. Sie wird streng geprüft. Danach sehen Sie, was sich ändern würde, bevor irgendetwas ersetzt wird.',
  fileLabel: 'Sicherungsdatei (.gwg.json)',
  previewTitle: 'Vorschau: Was das Einspielen ändert',
  previewFile: (date: string, checksum: string) =>
    `Sicherung vom ${date}, Prüfsumme ${checksum} … (in Ordnung)`,
  previewCurrent: (generation: number, savedOn: string) =>
    `Aktueller Stand: Generation ${generation}, gespeichert am ${savedOn}.`,
  previewNumbers: (before: number, after: number) =>
    `Mandate: ${before} im aktuellen Stand, ${after} in der Sicherung.`,
  diffLists: {
    mandates: 'Mandate',
    decisions: 'Entscheidungen',
    rules: 'Regeln',
    acknowledged: 'Bestätigungen',
    acknowledgeLogs: 'Sammelprotokolle',
    forms: 'Eigene Rechtsformen',
    aliasAdditions: 'Hinzugefügte Schreibweisen',
    riskGroups: 'Risikogruppen',
    logs: 'Protokolleinträge',
    issues: 'Offene Fälle',
    clarification: 'Gespeicherte Beziehungen (Snapshot)',
  } as Record<string, string>,
  diffLine: (added: number, removed: number, changed: number, same: number) =>
    `${added} neu in der Sicherung, ${removed} nur im aktuellen Stand (gehen verloren), ${changed} geändert, ${same} gleich`,
  identical:
    'Die Sicherung enthält denselben Stand wie der aktuelle. Ersetzen würde nichts ändern; es ist nicht nötig.',
  replaceWarnTitle: 'Achtung: Das Einspielen ERSETZT den gesamten Stand',
  replaceWarn:
    'Der aktuelle Stand wird durch den Inhalt der Datei ersetzt. Was nur im aktuellen Stand steht, geht verloren. Es wird nichts zusammengeführt. Das Einspielen wird im Protokoll vermerkt, die bisherigen Zahlen bleiben im Eintrag sichtbar.',
  safetyTitle: 'Zuerst den aktuellen Stand sichern',
  safetyText:
    'Pflichtschritt vor dem Ersetzen (nicht erzwungen, aber dringend empfohlen): Laden Sie zuerst eine Sicherung des aktuellen Standes, damit er sich zurückholen lässt.',
  safetyButton: 'Zuerst aktuellen Stand sichern',
  safetyDone: (name: string) => `Der aktuelle Stand wurde gesichert („${name}“).`,
  safetyNotDone: 'Der aktuelle Stand ist in dieser Sitzung noch nicht gesichert worden.',
  confirmTick:
    'Ich habe verstanden: Der aktuelle Stand wird ersetzt und was nur dort steht, geht verloren.',
  confirmWordLabel: 'Zur Bestätigung das Wort ERSETZEN eingeben',
  confirmWord: 'ERSETZEN',
  replaceButton: 'Stand jetzt durch die Sicherung ersetzen',
  replacing: 'Wird ersetzt …',
  cancel: 'Vorschau verwerfen',
  doneTitle: 'Sicherung eingespielt',
  done: (date: string, generation: number) =>
    `Die Sicherung vom ${date} ist eingespielt (neue Generation ${generation}). Der Stand wurde ersetzt und im Protokoll vermerkt.`,
  failed: 'Das Einspielen ist fehlgeschlagen',
  failedKept: 'Der gespeicherte Stand ist unverändert.',
  staleText:
    'Der gespeicherte Stand hat sich seit der Vorschau geändert. Bitte die Datei noch einmal wählen und die neue Vorschau prüfen.',
  tooLargeLog:
    'Das Protokoll in der Sicherung ist voll; es ist kein Platz für den Vermerk über das Einspielen.',
} as const;

/** The load error screen: restore from a backup. */
export const RESTORE_SCREEN_UI = {
  start: 'Aus Sicherung wiederherstellen …',
  title: 'Aus einer Sicherungsdatei wiederherstellen',
  intro:
    'Wählen Sie eine Sicherungsdatei. Sie wird streng geprüft; erst danach folgt die Bestätigung. Die gespeicherten Daten, die sich nicht laden lassen, werden dabei ersetzt.',
  fileLabel: 'Sicherungsdatei (.gwg.json)',
  summary: (date: string, mandates: number) =>
    `Sicherung vom ${date} mit ${mandates} Mandaten (Prüfsumme in Ordnung).`,
  warnTitle: 'Achtung: Alte Daten sind dann weg',
  warn: 'Alte Daten sind dann weg. Die beschädigten gespeicherten Daten werden durch den Inhalt der Sicherung ersetzt und lassen sich danach nicht mehr lesen. Wenn etwas schiefgeht, bleibt der alte (beschädigte) Zustand liegen.',
  confirm: 'Ja, alte Daten sind dann weg: Sicherung einspielen',
  cancel: 'Abbrechen',
  restoring: 'Wird eingespielt …',
  failed: 'Das Einspielen war nicht möglich',
  failedHint: 'Der gespeicherte Zustand wurde nicht verändert.',
} as const;

export const LOG_UI = {
  title: 'Protokoll',
  intro:
    'Das Prüfprotokoll hält fest, was in gwg geändert wurde: wer was wann und mit welcher Begründung. Einträge werden nie still gelöscht; ältere lassen sich in eine Archivdatei auslagern.',
  fillTitle: 'Füllstand',
  fill: (count: number, maxCount: number, mb: string, maxMb: string) =>
    `Protokoll ${formatCount(count)} von ${formatCount(maxCount)} Einträgen, ${mb} von ${maxMb}`,
  fillWarn: (percent: number) =>
    `Das Protokoll ist zu ${percent} % gefüllt. Ist es voll, lehnt gwg neue Einträge ab und damit auch Änderungen, die einen Eintrag brauchen. Bitte ältere Einträge archivieren (unten).`,
  fillWarnLimit: (percent: number) => `Hinweis ab ${percent} % (Startvorschlag des Tools).`,
  listTitle: 'Einträge (neueste zuerst)',
  searchLabel: 'Suche im Text und in den Einzelheiten',
  kindLabel: 'Art des Eintrags',
  kindAll: 'Alle Arten',
  partyLabel: 'Mandantennummer oder Beteiligter',
  partyHint:
    'Eine Nummer wird als ganze Zahl gesucht (200 findet nicht 2001); Namen als Teil des Namens.',
  count: (shown: number, total: number) =>
    shown === total
      ? `${formatCount(total)} Einträge`
      : `${formatCount(shown)} von ${formatCount(total)} Einträgen`,
  empty: 'Das Protokoll ist leer.',
  emptyFiltered: 'Kein Eintrag passt zu Suche und Filtern.',
  page: (p: number, n: number) => `Seite ${p} von ${n}`,
  prev: 'Neuere',
  next: 'Ältere',
  showDetails: 'Einzelheiten',
  hideDetails: 'Einzelheiten ausblenden',
  detailsNone: 'Dieser Eintrag hat keine weiteren Einzelheiten.',
  detailsUnreadable: 'Die Einzelheiten dieses Eintrags lassen sich nicht lesen.',
  reasonLabel: 'Begründung',
  more: (n: number) => `… und ${n} weitere`,
  entryLabel: (at: string, kind: string) => `${at}, ${kind}`,
  kinds: {
    'import-merge': 'Import abgeglichen',
    'import-merge-form': 'Rechtsform beim Import',
    'import-merge-change': 'Mandat durch Import geändert',
    'import-merge-issues': 'Befunde gespeichert',
    'mandate-edit': 'Mandat bearbeitet',
    'risk-groups-edit': 'Risikogruppen bearbeitet',
    'audit-closed': 'Jahresaudit abgeschlossen',
    'audit-exceptions': 'Jahresaudit (Fortsetzung)',
    'retention-handled': 'Löschvermerk',
    'decision-made': 'Entscheidung zu einer Beziehung',
    'decision-withdrawn': 'Entscheidung zurückgenommen',
    'rule-made': 'Regel angelegt',
    'rule-removed': 'Regel entfernt',
    acknowledged: 'Umfeld bestätigt',
    'relations-replaced': 'Beziehungen ersetzt',
    'relations-updated': 'Beziehungen aktualisiert',
    'form-question': 'Rechtsform-Frage beantwortet',
    'form-created': 'Rechtsform angelegt',
    'form-alias': 'Schreibweise hinzugefügt',
    'form-change': 'Rechtsform geändert',
    'form-removed': 'Rechtsform entfernt',
    'issue-dismissed': 'Offener Fall erledigt',
    'party-dropped-dismissed': 'Ausgeschiedener Beteiligter bestätigt',
    'backup-exported': 'Sicherung geschrieben',
    'backup-restored': 'Sicherung eingespielt',
    'audit-archived': 'Protokoll archiviert',
  } as Record<string, string>,
  fieldLabels: {
    reason: 'Begründung',
    before: 'Vorher',
    after: 'Nachher',
    old: 'Alt',
    new: 'Neu',
    changes: 'Änderungen',
    effects: 'Folgen',
    changed: 'Geändert',
    fields: 'Felder',
    field: 'Feld',
    mandateId: 'Mandantennummer',
    id: 'Nummer',
    name: 'Name',
    checksum: 'Prüfsumme',
    fileName: 'Dateiname',
    createdOn: 'Datei vom',
    exportedOn: 'Geschrieben am',
    restoredOn: 'Eingespielt am',
    backupCreatedOn: 'Sicherung vom',
    counts: 'Zahlen',
    mandates: 'Mandate',
    decisions: 'Entscheidungen',
    rules: 'Regeln',
    forms: 'Rechtsformen',
    riskGroups: 'Risikogruppen',
    logs: 'Protokolleinträge',
    issues: 'Offene Fälle',
    relations: 'Beziehungen',
    replacedGeneration: 'Ersetzte Generation',
    generation: 'Generation',
    archivedCount: 'Archivierte Einträge',
    keptCount: 'Verbliebene Einträge',
    from: 'Von',
    to: 'Bis',
    lastBackupOn: 'Letzte Sicherung darin',
    kinds: 'Arten',
    stichtag: 'Stichtag',
    closedOn: 'Abgeschlossen am',
    handledOn: 'Vermerkt am',
    endedOn: 'Mandatsende',
    retentionDue: 'Löschtermin',
  } as Record<string, string>,
  archiveTitle: 'Protokoll archivieren',
  archiveIntro:
    'Lagert die ältesten Einträge in eine Archivdatei aus und kürzt das Protokoll. Das geht in zwei Schritten: erst die Datei erzeugen und speichern, dann (nur nach Ihrer Bestätigung) das Protokoll kürzen. Nach dem Kürzen gibt es die ausgelagerten Einträge nur noch in der Datei.',
  archiveWarn:
    'Die Archivdatei ist UNVERSCHLÜSSELT und kann Mandantennummern und Namen enthalten. gwg schützt sie nicht; Ablage, Zugriff und Löschung sind Aufgabe des nachgelagerten Prozesses.',
  keepLabel: 'Wie viele der neuesten Einträge sollen im Protokoll bleiben?',
  keepInvalid: 'Bitte eine ganze Zahl ab 0 eingeben.',
  planNothing: 'Bei dieser Zahl gibt es nichts zu archivieren.',
  plan: (archive: number, keep: number, from: string, to: string) =>
    `${formatCount(archive)} Einträge kommen ins Archiv (Zeitraum ${from} bis ${to}); ${formatCount(keep)} bleiben im Protokoll.`,
  planMoved: (n: number) =>
    `Davon ${n} zusätzlich, damit ein Jahresaudit und seine Fortsetzungseinträge zusammenbleiben (kein Audit-Eintrag wird ohne seine Fortsetzung archiviert).`,
  planBackup: (date: string) =>
    `Die Archivierung merkt sich als letzte Sicherung den ${date}; die Anzeige „Letzte Sicherung“ bleibt richtig.`,
  step1Title: 'Schritt 1: Archivdatei erzeugen und speichern',
  step1Button: 'Archivdatei erzeugen und herunterladen',
  step1Done: (name: string, count: number, checksum: string) =>
    `Die Archivdatei „${name}“ mit ${formatCount(count)} Einträgen (Prüfsumme ${checksum} …) wurde zum Speichern angeboten. Das Protokoll ist noch unverändert.`,
  step1Failed: 'Die Archivdatei konnte nicht erzeugt werden',
  step2Title: 'Schritt 2: Protokoll kürzen',
  step2Text:
    'Erst wenn die Archivdatei sicher gespeichert ist. Danach stehen die ausgelagerten Einträge nur noch in der Datei.',
  step2Tick: 'Die Archivdatei ist gespeichert.',
  step2Button: 'Protokoll jetzt kürzen',
  step2Working: 'Wird gekürzt …',
  step2Needs:
    'Zuerst Schritt 1 ausführen; die Zahl der bleibenden Einträge darf sich danach nicht mehr ändern.',
  archived: (count: number, generation: number) =>
    `Das Protokoll wurde um ${formatCount(count)} Einträge gekürzt (neue Generation ${generation}); ein Eintrag „Protokoll archiviert“ hält das fest.`,
  archivedTitle: 'Protokoll gekürzt',
  archiveFailed: 'Das Protokoll konnte nicht gekürzt werden',
  archiveStale:
    'Das Protokoll hat sich seit Schritt 1 geändert (die ausgelagerten Einträge stimmen nicht mehr mit der Datei überein). Es wurde nichts gekürzt. Bitte Schritt 1 wiederholen.',
  viewTitle: 'Archivdatei ansehen',
  viewText:
    'Liest eine Archivdatei streng und zeigt ihre Einträge. Es wird nichts gespeichert und nichts zurück ins Protokoll geschrieben.',
  viewFileLabel: 'Archivdatei (.gwg.json)',
  viewHeading: (date: string, count: number) =>
    `Archivdatei vom ${date}: ${formatCount(count)} Einträge (Prüfsumme in Ordnung, schreibgeschützt)`,
  viewClose: 'Archivansicht schließen',
} as const;

/* ---------------------------------------------------------------- round 34: sanctions comparison */

const pct = (x: number) => `${Math.round(x * 100)} %`;

export const SANCTION_UI = {
  title: 'Sanktionsliste',
  intro:
    'Hier laden Sie die Sanktionsliste als Datei. gwg ruft nichts aus dem Netz ab; die Liste stammt von Ihnen und bleibt verschlüsselt auf diesem Gerät. Der Abgleich ist ein Hilfsmittel: gwg findet Treffer, ein Mensch klärt sie. gwg entscheidet nichts rechtlich.',
  formatWarning: SANCTION_FORMAT_WARNING,
  formatWarningTitle: 'Hinweis zum Format der EU-Liste',
  trialNeed:
    'Machen Sie nach dem Laden einen Probelauf mit dem Namen einer Person, von der Sie wissen, dass sie auf der Liste steht (Probe weiter unten). Findet die Probe sie nicht, ist die Auswertung für Ihre Datei nicht verlässlich.',
  storedTitle: 'Gespeicherte Liste',
  none: 'Es ist keine Liste gespeichert.',
  stored: (m: {
    entryCount: number;
    listDate: string | null;
    importedOn: string;
    fileName: string;
  }) =>
    `${m.entryCount} Einträge, Stand der Liste: ${m.listDate ? formatDateDe(m.listDate) : 'unbekannt (Ladetag zählt)'}, geladen am ${formatDateDe(m.importedOn)}${m.fileName ? `, Datei ${m.fileName}` : ''}`,
  storedHash: (h: string) => `Prüfsumme (SHA-256) der Datei: ${h}`,
  age: (days: number, max: number) =>
    `Alter der Liste: ${days} ${days === 1 ? 'Tag' : 'Tage'} (Frist der Kanzlei: ${max} Tage, ein Startvorschlag und kein Gesetz)`,
  old: 'Die Liste ist älter als die Frist der Kanzlei: neue Liste laden.',
  fileLabel: 'Listendatei (XML, CSV oder JSON-Zeilen)',
  formatLabel: 'Format',
  formats: {
    auto: 'automatisch erkennen',
    'eu-xml': 'EU-Liste (XML, FSF)',
    'gwg-csv': 'eigenes Format (CSV)',
    'gwg-jsonl': 'eigenes Format (JSON-Zeilen)',
  } as Record<string, string>,
  ownFormatHelp:
    'Eigenes Format: CSV mit der Kopfzeile id;art;name;aliase;geburtsdaten;quelle;programm (art: person oder gesellschaft, mehrere Aliase und Geburtsdaten mit | getrennt, Geburtsdaten als JJJJ, JJJJ-MM oder JJJJ-MM-TT), optional davor eine Zeile #stand;JJJJ-MM-TT; oder JSON-Zeilen mit denselben Feldern.',
  reading: (name: string) => `Wird gelesen: ${name} …`,
  tooLarge: (name: string, mb: number) =>
    `Die Datei ${name} ist größer als ${mb} MB und wird nicht gelesen.`,
  resultTitle: 'Ergebnis des Lesens',
  entries: (n: number) => `${n} ${n === 1 ? 'Eintrag' : 'Einträge'} gelesen`,
  rejected: (n: number) =>
    `${n} ${n === 1 ? 'Eintrag' : 'Einträge'} abgelehnt (nicht lesbar, siehe unten)`,
  kinds: (p: number, g: number, u: number) =>
    `${p} Personen, ${g} Gesellschaften${u > 0 ? `, ${u} ohne Art` : ''}`,
  listDate: (d: string | null) =>
    `Stand der Liste: ${d ? formatDateDe(d) : 'in der Datei nicht angegeben'}`,
  dropped: (n: number, b: number) =>
    `${n} Namen und ${b} Geburtsdaten konnten nicht verwendet werden und fehlen im Abgleich (zu lang, leer oder ungültig).`,
  idless: (n: number) =>
    `${n} Einträge haben keine eigene Kennung (Ersatz: Zeilenzahl); Klärungen zu ihnen überstehen keine neue Liste.`,
  unknownEntities: (n: number) => `${n} unbekannte &…;-Zeichen im XML blieben unverändert stehen.`,
  rejectedTitle: 'Abgelehnte Einträge (Beispiele)',
  rejectedLine: (at: number, reason: string, sample: string) =>
    `Nr. ${at}: ${reason}${sample ? ` („${sample}“)` : ''}`,
  rejectReasons: {
    'no-name': 'kein brauchbarer Name',
    'no-id': 'ohne Kennung',
    'duplicate-id': 'Kennung kommt doppelt vor',
    'bad-line': 'Zeile nicht lesbar',
    'bad-field': 'Feld ungültig oder zu lang',
    'too-many-entries': 'zu viele Einträge',
    'bad-kind': 'Art ist weder person noch gesellschaft',
  } as Record<string, string>,
  problems: {
    'too-large': 'Die Datei ist zu groß.',
    'too-large-file': 'Die Datei ist zu groß.',
    empty: 'Die Datei ist leer.',
    'xml-doctype':
      'Das XML enthält eine DOCTYPE- oder Entity-Deklaration und wird aus Sicherheitsgründen nicht gelesen.',
    'xml-malformed': 'Das XML ist fehlerhaft aufgebaut.',
    'xml-limit': 'Das XML überschreitet die Grenzen (Tiefe, Größe, Zahl der Elemente).',
    'bad-header': 'Die Kopfzeile passt nicht zum eigenen Format.',
    'no-entries':
      'Die Datei enthält keinen Listeneintrag. Format gewählt, das nicht zur Datei passt?',
    'bad-format': 'Die Datei hat nicht das gewählte Format.',
    'bad-encoding':
      'Die Datei ist weder gültiges UTF-8 noch UTF-16 mit Kennung (BOM). Bitte als UTF-8 speichern.',
    'no-crypto': 'Dieser Browser kann keine Prüfsumme bilden.',
  } as Record<string, string>,
  problemAt: (line: number) => `(Zeile ${line})`,
  saveTitle: 'Liste speichern',
  saveText:
    'Erst das Speichern macht die Liste für den Abgleich verfügbar. Sie liegt verschlüsselt im Tresor, getrennt vom übrigen Stand. Eine bisherige Liste wird ersetzt; Entscheidungen bleiben, nur Treffer mit geändertem Listeneintrag werden wieder offen.',
  saveButton: 'Liste speichern',
  saving: 'Wird gespeichert …',
  saved: (n: number, g: number) =>
    `Liste mit ${n} Einträgen gespeichert (Generation des Standes ${g}).`,
  saveFailed: 'Liste nicht gespeichert',
  removeButton: 'Liste entfernen',
  removeConfirm: 'Ja, Liste entfernen',
  removeText:
    'Die Liste wird gelöscht. Entscheidungen und der Vermerk des letzten Abgleichs bleiben; ohne Liste gilt kein Beteiligter als geprüft.',
  removed: 'Die Liste ist entfernt.',
  cancel: 'Abbrechen',
  probeTitle: 'Probe: Name prüfen',
  probeText:
    'Tippen Sie einen Namen ein, um zu sehen, welche Einträge der Liste er trifft. Das ist der Selbsttest für Format und Abgleich; nichts wird gespeichert.',
  retry: 'Erneut versuchen',
  probePreparing: 'Die Probe wird vorbereitet (Liste wird aufbereitet) …',
  probeNeedList: 'Die Probe braucht eine gelesene oder gespeicherte Liste.',
  probeName: 'Name',
  probeKind: 'Art',
  probeBirth: 'Geburtsdatum (optional, JJJJ, JJJJ-MM oder JJJJ-MM-TT)',
  kindPerson: 'Person',
  kindCompany: 'Gesellschaft',
  probeButton: 'Probe starten',
  probing: 'Wird verglichen …',
  probeNone: 'Kein Treffer: kein Listenname erreicht 85 % Ähnlichkeit mit diesem Namen.',
  probeNotComparable: 'Dieser Name lässt sich nicht vergleichen (leer oder zu lang).',
  probeHits: (n: number) => `${n} ${n === 1 ? 'Treffer' : 'Treffer'}`,
  loadingStored: (p: number) =>
    `Gespeicherte Liste wird geladen und aufbereitet … ${Math.round(p * 100)} %`,
  loadFailed: 'Die gespeicherte Liste lässt sich nicht laden',
  loadMismatch:
    'Die gespeicherte Liste passt nicht zum Vermerk im Stand (zum Beispiel nach einer Wiederherstellung aus einer Sicherung): Liste neu laden.',
  backupNote:
    'Sicherungen enthalten die Meta-Angaben und die Entscheidungen, aber nicht die Liste (zu groß, öffentliche Daten). Nach einer Wiederherstellung die Liste neu laden.',
  listMissing: 'Es ist keine Sanktionsliste gespeichert: bitte neu laden.',
} as const;

export const CHECK_UI = {
  title: 'Sanktionsabgleich',
  intro:
    'Vergleicht jeden Beteiligten der Prüfziele mit der gespeicherten Sanktionsliste. Im Zweifel gibt es lieber mehr Treffer (gelb) als weniger. gwg entscheidet nichts rechtlich: es findet Treffer und hält fest, wer sie mit welcher Begründung geklärt hat.',
  formatWarning: SANCTION_FORMAT_WARNING,
  noListTitle: 'Keine Liste',
  noList:
    'Es ist keine Sanktionsliste gespeichert. Laden Sie sie unter „Prüfung › Sanktionsliste“.',
  loading: (p: number) => `Liste wird geladen und aufbereitet … ${Math.round(p * 100)} %`,
  loadFailed: 'Die Liste lässt sich nicht laden',
  stand: (n: number, names: number, d: string | null, imported: string) =>
    `Liste: ${n} Einträge (${names} Namen), Stand ${d ? formatDateDe(d) : `unbekannt, geladen am ${formatDateDe(imported)}`}`,
  targets: (n: number) => `${n} ${n === 1 ? 'Beteiligter' : 'Beteiligte'} zu prüfen`,
  runButton: 'Abgleich starten',
  running: (done: number, total: number) => `Abgleich läuft: ${done} von ${total} Beteiligten`,
  abortButton: 'Abbrechen',
  aborted:
    'Der Abgleich wurde abgebrochen. Das Zwischenergebnis ist unvollständig und wird nicht als Prüfung vermerkt.',
  truncated:
    'Es gab mehr Treffer als die Obergrenze: der Abgleich wurde angehalten und gilt als unvollständig.',
  resultTitle: 'Ergebnis des Abgleichs',
  counts: (c: {
    targets: number;
    pairs: number;
    scored: number;
    red: number;
    yellow: number;
    greenNotStored: number;
  }) =>
    `${c.targets} Beteiligte gegen die Liste verglichen (${c.pairs.toLocaleString('de-DE')} Paare, davon ${c.scored.toLocaleString('de-DE')} genau berechnet): ${c.red} rot, ${c.yellow} gelb. ${c.greenNotStored} Paare mit ähnlichem Namen, aber klar anderem Geburtsjahr (grün) werden nicht gespeichert.`,
  duration: (ms: number) =>
    `Dauer: ${(ms / 1000).toLocaleString('de-DE', { maximumFractionDigits: 1 })} s`,
  recorded: 'Der Lauf ist im Stand und im Protokoll vermerkt.',
  notRecorded: 'Der Lauf wurde nicht vermerkt',
  noHits: 'Keine Treffer.',
  claimNoBox: 'Hinweis: die Zusage „Keine Treffer, alles verglichen“ gilt gerade nicht.',
  claimBlocked: (code: string, n: number): string =>
    (
      ({
        'no-targets': 'Es gibt keine Beteiligten zu prüfen.',
        incomplete: 'Der Lauf war nicht vollständig.',
        hits: `${n} Treffer im Lauf.`,
        'list-missing': 'Es ist keine Sanktionsliste gespeichert: bitte neu laden.',
        'list-not-loaded': 'Die gespeicherte Liste ist noch nicht geladen.',
        'list-changed':
          'Die Liste wurde seit dem Lauf ersetzt oder passt nicht zu ihm: bitte neu abgleichen.',
        'list-unknown-date':
          'Der Stand der Liste ist unbekannt (die Datei nennt kein Datum): keine Zusage möglich.',
        'list-old':
          'Die Liste ist älter als die Frist der Kanzlei: neue Liste laden und abgleichen.',
        'not-recorded': 'Der Lauf ist nicht als Prüfung vermerkt.',
        'no-run': 'Es gibt keinen vermerkten Lauf: bitte abgleichen.',
        'new-or-changed': `${n} ${n === 1 ? 'Beteiligter' : 'Beteiligte'} seit dem Lauf neu oder geändert: bitte neu abgleichen.`,
        'not-comparable': `${n} ${n === 1 ? 'Beteiligter' : 'Beteiligte'} mit nicht vergleichbarem Namen.`,
        'not-screened': `${n} ${n === 1 ? 'Beteiligter konnte' : 'Beteiligte konnten'} nicht als Prüfziel bestimmt werden.`,
      }) as Record<string, string>
    )[code] ?? code,
  noHitsOnly:
    'Keine Treffer, der Lauf war vollständig, die Liste ist vorhanden und alle Beteiligten wurden verglichen.',
  limited: (n: number) =>
    `Einschränkung: ${n} ${n === 1 ? 'Beteiligter wurde' : 'Beteiligte wurden'} NICHT geprüft. „Keine Treffer“ gilt nur für die übrigen.`,
  limitedIncomplete: 'Einschränkung: der Lauf war nicht vollständig.',
  notComparable: (n: number) =>
    `${n} ${n === 1 ? 'Beteiligter hat' : 'Beteiligte haben'} einen Namen, der sich nicht vergleichen lässt (leer oder zu lang).`,
  notScreened: (n: number) =>
    `${n} Beteiligte konnten gar nicht erst als Prüfziel bestimmt werden (siehe „Klären › Prüfziele“, Liste „nicht geprüft“).`,
  endedSkipped: (n: number) =>
    `${n} ${n === 1 ? 'Beteiligter' : 'Beteiligte'} beendeter Mandate nicht geprüft (Regel der Kanzlei, siehe „Klären › Prüfziele“, Liste „Nicht mehr geprüft“).`,
  notScreenedNames: 'Nicht geprüft:',
  afterReload:
    'Nach dem Neuladen der Seite sind die Trefferkarten weg: der Stand merkt sich die Zähler und die Klärungen. Starten Sie den Abgleich neu, um die Karten zu sehen.',
  lastRun: (d: string, listD: string | null, red: number, yellow: number, open: number) =>
    `Letzter vermerkter Abgleich: ${formatDateDe(d)} gegen die Liste ${listD ? `vom ${formatDateDe(listD)}` : '(Stand unbekannt)'}: ${red} rot, ${yellow} gelb, davon ${open} offen.`,
  neverRun: 'Es gibt noch keinen vermerkten Abgleich.',
  filterLabel: 'Anzeige',
  filters: {
    offen: 'Offene Treffer',
    rot: 'Rot',
    gelb: 'Gelb',
    schwach: 'Schwache Treffer',
    entschieden: 'Entschiedene',
    alle: 'Alle',
  } as Record<string, string>,
  weakBadge: 'SCHWACHER TREFFER',
  weakExplain:
    'Schwacher Treffer: er beruht nur auf einem einzigen kurzen Listenwort, das dem Namen des Beteiligten bloß ähnlich ist (kein gleiches Wort), oder bei einer Gesellschaft nur auf allgemeinen Firmenwörtern wie Holding, Projekt oder Energie. Es bleibt ein Treffer: er ist offen, bis er entschieden ist, und zählt für „Keine Treffer“ mit. Er steht nur hinter den normalen Treffern.',
  weakCount: (n: number) =>
    n === 0
      ? ''
      : `Davon ${n} ${n === 1 ? 'schwacher Treffer' : 'schwache Treffer'} (stehen hinter den normalen; Anzeige „Schwache Treffer“ zeigt nur sie).`,
  searchLabel: 'Suche (Name oder Kennung)',
  count: (shown: number, total: number) =>
    shown === total
      ? `${total} ${total === 1 ? 'Treffer' : 'Treffer'}`
      : `${shown} von ${total} Treffern`,
  empty: 'Kein Treffer passt zur Anzeige.',
  prev: 'Zurück',
  next: 'Weiter',
  page: (p: number, n: number) => `Seite ${p} von ${n}`,
  left: 'Beteiligter',
  right: 'Listeneintrag',
  cls: { rot: 'ROT', gelb: 'GELB' } as Record<string, string>,
  clsExplain: {
    rot: 'Name stark ähnlich und das volle Geburtsdatum stimmt überein.',
    gelb: 'Name ähnlich; ein Mensch entscheidet.',
  } as Record<string, string>,
  similarity: (s: number, via: 'name' | 'alias', name: string) =>
    `Ähnlichkeit ${pct(s)} (${via === 'alias' ? 'Alias' : 'Name'}: ${name})`,
  birthLine: (b: string) =>
    (
      ({
        gleich: 'Geburtsdatum: gleich',
        'jahr-gleich': 'Geburtsdatum: nur das Jahr stimmt überein',
        ungefaehr:
          'Geburtsdatum: Listeneintrag nur ungefähr (circa), das Jahr liegt innerhalb von ±2 Jahren: kein Ausschluss',
        abweichend: 'Geburtsdatum: abweichend',
        fehlt: 'Geburtsdatum: nicht vergleichbar (fehlt auf einer Seite)',
      }) as Record<string, string>
    )[b] ?? b,
  born: (b: string | null) => (b ? `geboren ${b}` : 'kein Geburtsdatum'),
  entryTitle: (id: string) => `Listeneintrag ${id}`,
  matchedOn: (name: string) => `Treffer auf: ${name}`,
  otherAliases: (n: number) => `Weitere Namen und Aliase (${n})`,
  kindMismatch: 'Hinweis: Person gegen Gesellschaft (oder umgekehrt); es bleibt ein Treffer.',
  entryKinds: {
    person: 'Person',
    gesellschaft: 'Gesellschaft',
    unbekannt: 'Art unbekannt',
  } as Record<string, string>,
  source: (s: string, p: string) => [s, p].filter((x) => x !== '').join(' · '),
  moreNames: (n: number) => `und ${n} weitere Namen`,
  status: {
    offen: 'offen',
    veraltet: 'offen (frühere Entscheidung gilt nicht mehr)',
    zurueckgestellt: 'zurückgestellt (bleibt auf der Aufgabenliste)',
    bestaetigt: 'Treffer bestätigt',
    falschtreffer: 'Falschtreffer',
  } as Record<string, string>,
  staleNote:
    'Der Beteiligte oder der Listeneintrag hat sich seit der früheren Entscheidung geändert: der Treffer ist wieder offen.',
  decidedLine: (day: string, reason: string, ex: string | null) =>
    `Entschieden am ${formatDateDe(day)}${ex ? ` (${ex})` : ''}: ${reason}`,
  actions: {
    falschtreffer: 'Falschtreffer',
    bestaetigt: 'Treffer bestätigt',
    zurueckgestellt: 'Zurückstellen',
  } as Record<string, string>,
  openAction: (what: string, name: string) => `${what}: ${name}`,
  formTitle: (what: string) => `Entscheidung: ${what}`,
  exclusionLabel: 'Grund für den Ausschluss',
  exclusions: {
    geburtsdatum: 'anderes Geburtsdatum',
    vorname: 'anderer Vorname',
    staatsangehoerigkeit: 'andere Staatsangehörigkeit oder anderes Land',
    unternehmen: 'anderes Unternehmen oder andere Branche',
    sonstiges: 'sonstiges (Begründung unten)',
  } as Record<string, string>,
  reasonLabel: 'Begründung (Pflicht, mindestens 3 Buchstaben oder Ziffern)',
  redConfirm: 'Mir ist bewusst: Name UND Geburtsdatum stimmen überein',
  redNeeds:
    'Ein roter Treffer lässt sich nur mit dieser zweiten Bestätigung als Falschtreffer entscheiden.',
  confirmedNotice: SANCTION_CONFIRMED_NOTICE,
  save: 'Entscheidung speichern',
  saving: 'Wird gespeichert …',
  cancel: 'Abbrechen',
  saved: (what: string, name: string, g: number) =>
    `Entscheidung „${what}“ zu ${name} gespeichert (Generation ${g}).`,
  failed: 'Entscheidung nicht gespeichert',
  withdraw: 'Entscheidung zurücknehmen',
  withdrawReason: 'Begründung der Rücknahme',
  withdrawSave: 'Rücknahme speichern',
  withdrawn: (name: string) =>
    `Entscheidung zu ${name} zurückgenommen: der Treffer ist wieder offen.`,
  draftNote: 'Entwurf: geht beim Neuladen verloren',
  listMismatch: 'Die geladene Liste passt nicht zum Stand: Liste neu laden.',
} as const;

export const STATUS_UI = {
  geprueft: (ran: string, listD: string | null) =>
    `geprüft am ${formatDateDe(ran)} gegen Liste ${listD ? `vom ${formatDateDe(listD)}` : '(Stand unbekannt)'}`,
  'nicht-geprueft': 'nicht geprüft',
  veraltet: 'veraltet',
  reasons: {
    'liste-fehlt': 'Liste fehlt: keine Sanktionsliste gespeichert',
    'kein-lauf': 'noch kein Abgleich',
    'neu-oder-geaendert': 'neu oder geändert seit dem letzten Abgleich',
    'liste-alt': 'Liste ist älter als die Frist der Kanzlei',
    'andere-liste': 'die Liste wurde seit dem Abgleich ersetzt',
  } as Record<string, string>,
  label: 'Sanktionsprüfung',
  infoTitle: 'Sanktionsabgleich',
  infoDue: (line: string) => `Sanktionsabgleich fällig: ${line}`,
  infoOk: 'Sanktionsabgleich: nichts fällig.',
} as const;
