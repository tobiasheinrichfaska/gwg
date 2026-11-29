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

## Bedienung (noch nicht gebaut)

- [ ] **Mandantenliste einlesen** (Export der Kanzleisoftware) und prüfen — Logik fertig und getestet (`tests/import.test.ts`: CSV, Daten, Zuordnung, Worker-Testdouble), Bildschirm offen
- [ ] **Beziehungen klären** (unbekannte Rollen je Person ODER Gesellschaft entscheiden, Gesellschaften als Gesellschafter anderer Gesellschaften samt Kettenauflösung und Sanktionsprüfung ihrer Beteiligten, Regeln je Beziehungstext, veraltete Entscheidungen; Umfeld-Regel: ändert sich die Umgebung eines Beteiligten, werden seine „nicht relevant“-Beziehungen wieder offen, Regeltreffer nur mit Quittung) — Logik fertig und getestet (`tests/relations.test.ts`), mit dem Import verdrahtet (Runde 16: unbekannte Rollen und Gesellschaften als Beteiligte werden nicht mehr abgelehnt, sondern offene Beziehungen; unbekannte Rechtsformen als Klärungsfrage; `tests/clarification.test.ts`: Ende-zu-Ende und 3000-Fälle-Fuzz; Runde 18: unklare Richtung bleibt offen statt abgelehnt, Beteiligte abgelehnter Zeilen und Mandanten mit unbekannter Rechtsform bleiben in der Sanktionsprüfung sichtbar, 2 × 5000-Fälle-Fuzz), Bildschirm und Speicher offen
- [ ] **Rechtsformen verwalten** (eigene Rechtsformen anlegen und einstellen ohne Programmänderung, Schreibweisen eingebauter Formen ergänzen, Änderung mit Liste der betroffenen Mandate, Entfernen nur ungenutzter Formen, Rechtsform-Fragen des Imports beantworten) — Logik fertig und getestet (`tests/legalforms.test.ts`: Kollisionen, Ende-zu-Ende mit dem Import, Dateiformat, 3000-Fälle-Fuzz; Runde 18: lockerer Vergleich nur für Nutzer-Schreibweisen, jede Frage beantwortbar (5000-Fälle-Fuzz), alte Bezeichnung bleibt reserviert, Dateireihenfolge entscheidet keine Kollision), Bildschirm und Speicher offen; die rechtliche Einordnung einer eigenen Form liegt beim Nutzer
- [ ] **Import abgleichen** (neuen Import mit dem gespeicherten Stand zusammenführen: neu, geändert, verschwunden, nicht gelesen; was gwg selbst pflegt, wird nie überschrieben; kein Mandat wird gelöscht; Rechtsformänderung mit geänderten Prüfpflichten; Reaktivierung und Beendigung; leerer oder unvollständiger Import beweist kein Verschwinden) — Logik fertig und getestet (`tests/merge.test.ts`: Feldzuordnung, Reihenfolge egal, Idempotenz, Ende-zu-Ende mit dem Speicher, 5000-Fälle-Fuzz), Feldzuordnung ist ein Vorschlag bis zum echten Export, Runde 22: alte DATEV-Werte im Protokoll (`import-merge-change`), Umfang des Imports (`nur-aktive` Standard, `notInScope`), gespeicherte Befunde (`AppState.issues`, Teil `issues`, rückwärtskompatibel), Hinweise `aehnliche-nummer` und `endedOn-fehlt`; Bildschirm (Vorschau, Übernahme, Frage nach dem Umfang, Anzeige der Befunde) offen
- [ ] **Aufgabenliste:** wer ist fällig, wer mahnt, wer eskaliert
- [ ] **Navigation** mit `rad-navi`
- [ ] **Jahresaudit-Assistent** 1.–30. November mit Stichtags-Export
- [ ] **Sicherungsdatei schreiben und streng wieder einlesen** — Logik fertig und getestet (`tests/store.test.ts`: `exportBackup`/`importBackup`, Prüfsumme, `__proto__`, Übergröße, `diffStates` vor dem Anwenden, Fuzz; Zustand verschlüsselt über `local-vault`, `tests/io/vaultStore.test.ts`); die Sicherungsdatei selbst ist unverschlüsselt (Entscheidung, Schutz Aufgabe des nachgelagerten Prozesses), Oberfläche (Tresor öffnen, Datei wählen, Unterschiede zeigen, übernehmen) offen. Zwei Tabs: Speichern und Start laufen unter der Sperre `gwg-store` (nur eine Speicherung gewinnt, die andere meldet `stale-state`, kein stiller Verlust; ohne Web Locks nur ein Tab je App, getestet in `tests/store.test.ts` und `tests/io/vaultStore.test.ts`); Rückfall auf die vorige Generation nur bei beschädigtem Inhalt, nie bei einem Lesefehler; Prüfprotokoll mit Größengrenze, `rotateAuditLog` und Archivdatei `exportAuditArchive`/`importAuditArchive` (unverschlüsselt, streng gelesen, Prüfsumme; der Aufrufer legt sie VOR dem Speichern des rotierten Zustands ab; Ende-zu-Ende getestet: Protokoll voll, Merge `too-large`, rotieren, Archiv, Merge ok, Archiv identisch); `expectedGeneration` ist Pflicht (kein „letzter Schreiber gewinnt“), fehlgeschlagene Erstspeicherungen machen den Speicher nicht unladbar (Marke `state/started`, Fuzz `tests/storeFirstSave.test.ts`); sehr großer Abgleich (ab ca. 40 000 geänderte Mandate) wird `too-large` abgelehnt, Ausweg: Protokoll rotieren, Import in Teilen und verlustfreien Protokolleinträgen der Rechtsform- und Entscheidungsmodule

| Path                                         | Impact                              | Audit Check                        |
| -------------------------------------------- | ----------------------------------- | ---------------------------------- |
| Fälligkeit falsch berechnet                  | Prüfung zu spät, Kammerbefund       | `tests/rules.test.ts`              |
| Ähnlicher Name wird als „grün“ durchgelassen | Verstoß gegen Bereitstellungsverbot | `tests/sanctions.test.ts`          |
| Keine Konsolenfehler beim Laden              | App instabil                        | Browser, manuell (`manual_tests/`) |
