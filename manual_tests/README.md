# Manuelle Tests — GwG-Pflege

Für Menschen am Bildschirm, ohne Programmierkenntnisse. Sie ergänzen die automatischen Tests und prüfen
nur, was eine Person sehen muss.

## Vorbereitung

1. Die Datei `dist/index.html` ist die ganze Anwendung (Entwicklung: `npm run build`).
2. Doppelklick öffnet sie im Browser. Es werden keine Daten ins Netz gesendet.
3. Alle Testdaten sind erfunden. Echte Mandantendaten gehören nicht in diese Tests.

## Stand

Das Gerüst der Oberfläche steht (Tresor, Navigation, Infoseite); dazu seit Runde 25 „Mandanten › Import“ und „Mandanten › Liste“, seit Runde 27 das Bearbeiten der gwg-Felder und „Pflege › Risikogruppen“, seit Runde 28 „Pflege › Aufgaben“ und „Pflege › Jahresaudit“, seit Runde 30 „Klären › Beziehungen“, seit Runde 31 „Klären › Rechtsformen“, „Klären › Offene Fälle“ und „Klären › Prüfziele“, seit Runde 33 „System › Sicherung“ und „System › Protokoll“, seit Runde 34 „Prüfung › Sanktionsliste“ und „Prüfung › Abgleich“; es gibt keine Platzhalterseiten mehr. Neue Fälle
kommen mit den Bildschirmen (Mandantenliste, Aufgaben, Audit, Sicherung). Der Browsertest `node tests/e2e/smoke.mjs`
prüft vieles davon automatisch (Chromium); die Tests hier prüfen, was nur ein Mensch am Gerät sieht (Gesten, Handy).

## Dateien

| Datei                             | Inhalt                                                         |
| --------------------------------- | -------------------------------------------------------------- |
| `01_start.md`                     | Start der Anwendung                                            |
| `02_tresor_und_navigation.md`     | Tresor, Sperre, Neustart, zweiter Tab, Seitenwechsel per Geste |
| `03_import_und_liste.md`          | CSV einlesen, Abgleich mit Vorschau, Mandantenliste, Handy     |
| `04_bearbeiten.md`                | gwg-Felder bearbeiten, Schnellaktionen, Risikogruppen, Fristen |
| `05_aufgaben_und_audit.md`        | Aufgabenliste, Jahresaudit, Stichtags-Export, Handy            |
| `06_beziehungen.md`               | Beziehungen klären, Regeln, Entscheidungen, Umfeld, Handy      |
| `07_rechtsformen_faelle_ziele.md` | Rechtsformen, offene Fälle, Prüfziele, Regel entfernen, Handy  |
| `08_sicherung_protokoll.md`       | Sicherung schreiben und einspielen, Protokoll, Archiv, Handy   |
| `09_sanktionsabgleich.md`         | Sanktionsliste laden, ECHTE Probe, Abgleich, Klärung, Handy    |
