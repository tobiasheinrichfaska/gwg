# Critical User Paths — gwg

**Purpose:** Core workflows that must not break. Audit validates these end-to-end.

## Logik (Fundament)

- [x] **Rechtsform → Prüftyp A/B/C** — `checkTypeOf` (`tests/rules.test.ts`)
- [x] **Risikoklasse je Gruppe, PEP immer hoch** — `effectiveRiskClass`
- [x] **Nächster Prüftermin rollierend nach Klasse** — `nextReviewDate`
- [x] **Mahnleiter 14/28/42 Tage** — `dunningStage`
- [x] **Löschfälligkeit 5 Jahre nach Ende des Beendigungsjahres** — `retentionDueFrom`
- [x] **Ausnahmelisten des Jahresaudits** — `auditExceptions`
- [x] **Sanktions-Ampel, nur anderes Geburtsjahr entlastet automatisch** — `classifyMatch`

## Bedienung (gebaut 2026-11-28, Logik getestet, Oberfläche noch nicht gründlich geprüft)

- [x] **Passwort-Tor, verschlüsselter Speicher** — `local-vault` (`src/ui/vault.ts`, `store.tsx`)
- [x] **Mandanten- und Personenliste einlesen** (CSV) mit Vorschau — `parseMandatesCsv`, `previewImport`
- [x] **Aufgabenliste:** wer ist fällig, wer mahnt, wer eskaliert — `buildTasks`
- [x] **Navigation** mit `rad-navi` — `src/ui/App.tsx` (Gesten nur am Gerät prüfbar)
- [x] **Jahresaudit als geführter Assistent** (5 Schritte, Prüfpunkt-Checkliste, Abschluss gesperrt bis alles erledigt) mit Stichtags-Export — `closeAudit`, `auditReportRows`
- [x] **Sicherungsdatei** schreiben und streng wieder einlesen — `sealData`, `openSealed`
- [x] **Sanktionsabgleich** mit manuell geladener Liste und Klärungsmaske — `screenAll`, `decideCheck`
- [x] **Hilfe** im Programm — `src/ui/helpTexts.ts`, `docs/hilfe.md`
- [x] **DATEV-Abruf über den Worker** — Logik und Oberfläche gebaut, nur gegen ein Testdouble geprüft (`src/logic/datev*.ts`, `DatevPanel.tsx`); der Worker selbst existiert noch nicht
- [x] **Sanktionsliste: geführter Download** in 4 Schritten (Relay vorerst nicht, Entscheidung 2026-11-28)
- [x] **Benutzer und Passwort ändern** — `src/ui/AccountPage.tsx` (`local-vault`)

| Path                                         | Impact                              | Audit Check                        |
| -------------------------------------------- | ----------------------------------- | ---------------------------------- |
| Fälligkeit falsch berechnet                  | Prüfung zu spät, Kammerbefund       | `tests/rules.test.ts`              |
| Ähnlicher Name wird als „grün“ durchgelassen | Verstoß gegen Bereitstellungsverbot | `tests/sanctions.test.ts`          |
| Keine Konsolenfehler beim Laden              | App instabil                        | Browser, manuell (`manual_tests/`) |
