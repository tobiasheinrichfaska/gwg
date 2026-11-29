import type { VaultTexts } from 'local-vault';

/** German texts of the vault (users mode: the gate, the errors the person sees). */
export const VAULT_TEXTS_DE: Partial<VaultTexts> = {
  title: 'GwG-Pflege',
  opening: 'Öffne …',
  lockedTitle: 'Gesperrt',
  passwordLabel: 'Passwort',
  unlockButton: 'Entsperren',
  unlocking: 'Entsperre …',
  wrongPassword: 'Passwort falsch.',
  forgottenHint:
    'Passwort vergessen? Ohne Passwort sind die Daten auf diesem Gerät nicht zu öffnen. „Neu beginnen“ verwirft sie und richtet das Gerät neu ein. Was nur hier lag, ist dann weg (eine Sicherungsdatei kann es zurückbringen).',
  startAnewButton: 'Neu beginnen',
  startAnewConfirmLocked: 'Alle Daten auf diesem Gerät verwerfen und neu einrichten?',
  errorTitle: 'Daten nicht geöffnet',
  errorHint:
    'Die Daten bleiben unverändert. Nur wenn sie aufgegeben werden: „Neu beginnen“ verwirft sie.',
  startAnewConfirmError: 'Die Daten auf diesem Gerät endgültig verwerfen und neu einrichten?',
  dismissErrors: 'Gelesen',
  userLabel: 'Benutzer',
  setupTitle: 'Einrichten',
  setupInfo:
    'Die Daten auf diesem Gerät sind verschlüsselt. Wählen Sie den ersten Benutzer und ein Passwort. Ohne Passwort sind die Daten unwiederbringlich verloren, es gibt keine Hintertür.',
  setupButton: 'Einrichten',
  loginButton: 'Anmelden',
  wrongLogin: 'Benutzer oder Passwort falsch.',
  repeatPassword: 'Passwort wiederholen',
  busy: 'Einen Moment …',
  notSaved: (reason) => `Nicht gespeichert: ${reason}`,
  passwordTooShort: (min) => `Mindestens ${min} Zeichen; ein langes Passwort schützt besser.`,
  passwordsDiffer: 'Die beiden Eingaben sind verschieden.',
};
