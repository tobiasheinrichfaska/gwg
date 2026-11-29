# Übergabe (Stand 2026-11-29)

Für einen neuen Chat: zuerst `CLAUDE.md`, dann diese Datei, dann `docs/ENTSCHEIDUNGEN_2026-11-28.md` (14 Entscheidungen
mit Rückweg). Die älteren Abschnitte unten (Stand 2026-11-23) sind Hintergrund; wo sie widersprechen, gilt dieser Kopf.

## Stand

- **Gebaut (Branch `ccr-4cb326a6-vubd4i`, PR #2 offen gegen `main`, CI grün zuletzt auf `65c240a`):** Logikschicht
  (Regeln, Änderungen mit Protokoll, Aufgaben, Audit-Bericht, CSV-Import, Sanktionsliste und Abgleich, DATEV-Abruf
  gegen ein Testdouble, Daten-Prüfung, verschlüsselte Sicherung), Oberfläche mit `rad-navi` und `local-vault`
  (Users-Modus): Aufgaben, Mandanten, geführtes Jahresaudit, Sanktionen (geführter Download), Daten (DATEV, CSV,
  Sicherung), Benutzer/Passwort, Hilfe (14 Themen, auch `docs/hilfe.md`). 212 Tests; Typecheck, Lint, Format, Build grün.
- **Nicht gemergt.** `main` ist noch der Stand vom 27.11. Mergen darf nur Tobias.
- **Entschieden (Tobias):** kein Relay vorerst, stattdessen geführter Download der EU-Liste; Speicher `local-vault`
  (nachträglich berichtigt: erst war irrtümlich eigene Verschlüsselung gebaut worden); Rest des Repos umsetzen.

## Audit-Runden (Auftrag 2026-11-27): Runde 1 wurde GESTARTET UND ABGEBROCHEN

Tobias hat die Runde sofort nach dem Start beendet. Sechs schreibgeschützte Audit-Agenten wurden gestoppt, **es liegen
keine Befunde vor, nichts wurde behoben**. Ablauf bei Wiederaufnahme: (1) Audit, (2) Widerlegung jedes Befunds gegen den
Quellcode, (3) Behebung mit Regressionstest, (4) erneutes Audit, (5) Tobias fragen, ob eine weitere Runde folgt.
Geplante Bereiche (je ein kleiner Agent, lesend): Regeln/Änderungen/Aufgaben; CSV- und DATEV-Import; Sanktionen
(Schwerpunkt Falsch-Negative: Transliteration, Vorfilter, Geburtsdatum-Logik, Zusammenführen alter Entscheidungen);
Daten/Krypto/Tresor/Sicherheit (Datenverlust beim Speichern, Schlüssel nie in Sicherung, keine Netzaufrufe in `dist/index.html`);
Oberfläche (Abläufe im Browser, Bestätigungen, 420-px-Breite); Doku gegen Code und Testintegrität (FEATURES_REQUIRED).

## Offen

1. **Audit-Runden** (oben).
2. **Rechtliche Prüfliste** (`gwg-privat/docs/privat/rechtspruefung.md`, 16 Punkte) vor dem Scharfschalten jeder Regel.
   Alle Zahlen in `config.ts` und die Audit-Checkliste (`AUDIT_CHECKLIST`) sind Startvorschläge ohne geprüfte Rechtsgrundlage.
3. **Ungeprüft gegen die Wirklichkeit:** Format der EU-Sanktionsliste (Parser nur mit erfundenen Daten), Adresse
   `SANCTION_LIST_SOURCE` (`config.ts`), Schnittstelle des DATEV-Workers (Worker existiert nicht; Annahmen in
   Entscheidung 13), Gesten und Handy-Layout von `rad-navi` (nur Desktop-Screenshot).
4. **Hilfe-Themen `aufgaben`** gegen die Regeln in `tasks.ts` gegenlesen (vom Hilfe-Agenten aus eigener Lesart).
5. **Nicht gebaut:** PDF-Schreiben, Relay, Rollen/Geheimbereich für Verdachtsmeldungen (nur Verweis, nie Inhalte).
6. **Öffentliches Repo:** vor einer Veröffentlichung des Standes bereinigen: Arbeitspfad `c:\skripte\…` in `CLAUDE.md`
   und `.gitattributes`, Projektname `Zeitstempel` in dieser Datei, Kontaktadresse in Dateien und Commits (Tobias entscheidet).

## Arbeitsregeln für den nächsten Chat

- Vor jedem Weitermachen die ganze Reihe: `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm test`,
  `npm run build`, Ergebnis lesen (nie Zahlen übernehmen).
- Beim Committen **nur eigene Dateien** hinzufügen, nicht blind `git add -A`, solange Agenten arbeiten (so kam es zu
  zwei roten CI-Läufen am 2026-11-28).
- Gebautes Programm per Playwright prüfen: `dist/index.html`, Anlegen mit Benutzer + Passwort, Bereiche per Klick auf
  `svg >> text=<Bereich>` (`force: true`).
- Öffentliches Repo: keine echten Mandantendaten, keine privaten Projektnamen in Dateien und Commit-Texten.

# (Stand 2026-11-23, unten ergänzt)

Für einen neuen Chat: zuerst `CLAUDE.md` lesen, dann diese Datei. Die Originalvorgaben (KI-Chatverlauf) und die
rechtliche Prüfliste liegen im privaten Begleitrepo `gwg-privat` unter `docs/privat/` (lokal auch in diesem
Checkout als ignorierte Kopie `docs/privat/vorgaben.md`).

## Was es ist

Hilfsmittel für die GwG-Pflichten einer Steuerberatungskanzlei, eine offline HTML-Datei (React/Vite singlefile).
Stufe 1: **nur Listen und Fristen**, keine Schreiben/PDF. Rein lokal: **kein `device-sync`**; Speicher
`local-vault` mit Export/Import der Sicherungsdatei; Navigation `rad-navi`.

## Was steht (Commits `b361cbb`, `a237438`)

- Logikschicht `src/logic/` (UI-frei, 37 Tests grün, Typecheck/Lint/Format ohne Befund):
  Rechtsform → Prüftyp A/B/C und `registerLookup`, Risikoklasse (PEP immer hoch), rollierender Prüftermin
  (`addMonths` begrenzt Monatsenden), Mahnleiter 14/28/42 Tage, Löschfälligkeit (1. Januar des
  Beendigungsjahres + 6), vier Ausnahmelisten des Jahresaudits, Sanktions-Ampel.
- Alle Zahlen und Tabellen als Daten in `src/logic/config.ts`. **Startvorschlag, kein Gesetz.**
- `docs/data-model.html` (Test `tests/docs.test.ts` bindet Fehlercodes und Zahlen an den Code),
  `FEATURES_REQUIRED.md`, `manual_tests/`, `CLAUDE.md`, Workspace-Eintrag in beiden `CLAUDE.md`.
- UI ist nur ein Platzhalter; `rad-navi` und `local-vault` sind **noch nicht eingebunden** (`rad-navi` steht
  in `package.json`; `local-vault` fehlt noch dort).
- Beide Repos nur lokal, **kein GitHub-Remote**; anlegen/pushen nur auf Tobias' ausdrückliches OK.

## Entscheidungen (Tobias, 2026-11-23)

1. **Datenquelle:** _Seit 2026-11-27 abgelöst: die Daten kommen über den Worker aus DATEVconnect, CSV bleibt
   Rückfall — siehe [`uebergabe-datev.md`](uebergabe-datev.md) und [`datev-stammdaten.md`](datev-stammdaten.md)._
   Bisher: CSV-Export aus DATEV; die Spalten werden mit dem echten Spaltenkopf (ohne Daten) festgelegt.
   Vorschlag: Tabelle _Mandanten_ (Mandantennummer, Name/Firma, Rechtsform, aktiv, Identifizierungsstatus, Datum
   letzte Identifizierung, Mandatsende, optional Rundschreibenschlüssel) und Tabelle _Personen_ (Mandantennummer,
   Rolle, Name, Vorname, Geburtsdatum auch teilweise, optional Geburtsort/Staatsangehörigkeit). Risikogruppe und
   PEP führt das Programm selbst. Trennzeichen, Kodierung und Datumsformat des Exports sind noch offen.
2. **Speicher:** `local-vault` mit Export/Import. Schutz der Sicherungsdatei (Passwort/Verschlüsselung) noch offen.
3. **Stufe 1:** nur Listen und Fristen.
4. **Sanktionsliste:** tagesaktuell, möglichst direkt durch das Programm. Die EU-Datei (26 MB, Stand im Dateinamen
   und `Last-Modified`) hat **keinen CORS-Header**; ein direkter Abruf aus dem Browser scheitert. Geplant: ein
   **Relay**. Fallback ohne Relay: Datei laden und einlesen, Alter anzeigen und bei veraltetem Stand warnen.
5. **Nicht eingetragene GbR:** Typ C (Vertreter und wirtschaftlich Berechtigte identifizieren), aber **ohne
   Registerabruf**. Bei der Kammer bestätigen lassen (Prüfliste Nr. 11).

## Offen, in dieser Reihenfolge

1. **Relay entscheiden** (Tobias): das Zeitserver-Relay im Repo `Zeitstempel` passt **nicht** (nur Hashes,
   512 Byte rein, 64 KB raus, bewusst „kein offener Proxy“, nicht ausgerollt); das vorhandene Nachrichten-Relay
   der Geräte ebenfalls nicht. Wege: **A** neues kleines Abruf-Relay nach dem Muster des Zeitserver-Relays;
   **B** bunny Pull Zone mit der EU-Adresse als Ursprung und CORS-Header (Test ca. 30 Minuten, kein Code);
   **C** zweite Route im Zeitserver-Relay (verwässert dessen Prinzip). Empfehlung: A, vorher B ausprobieren.
   Ort: neues öffentliches Repo oder Modul im Zeitstempel-Repo.
2. **Schutzmaßnahmen des Relays** (Missbrauch ist ein Kosten-/Überlastrisiko, kein Datenrisiko; Antwort ist
   öffentlich, Mandantendaten gehen nie hindurch): feste Allowlist als Daten, nur HTTPS, keine Weiterleitungen,
   keine Abfragezeichenfolge, Cache mit Mindestabstand 1 Stunde zur EU, Limit je Aufrufer und gesamt,
   Obergrenze der Antwortgröße, CORS nur für die App-Herkunft, kein Protokoll von Anfragen (nur Zähler),
   Kostenobergrenze beim Hoster. Die Zähler des Zeitserver-Relays sind nur global (bekannte Grenze).
3. **DATEV-Import über den Worker** nach [`uebergabe-datev.md`](uebergabe-datev.md) bauen (Logik + Testdouble mit
   erfundenen Daten; der Worker selbst entsteht im Projekt `datev-worker`). Rückfall: Spaltenkopf des DATEV-Exports
   von Tobias holen, dann den CSV-Import bauen (strenger Leser, nicht erkannte
   Zeilen mit Grund anzeigen, nichts still verwerfen).
4. **Bildschirme** mit `rad-navi`: Mandantenliste, Aufgaben (fällig, mahnen, eskalieren), später
   Jahresaudit-Assistent 1.–30. November mit Stichtags-Export. Tresor (`local-vault`) und Sicherungsdatei.
5. **Sanktionsabgleich im Programm:** 26-MB-XML in einen kompakten Index (Name, Alias, Geburtsdaten) umwandeln und
   im Tresor halten; Treffer-Klärungsmaske (nebeneinander, Ausschlussgründe, Pflichtbegründung).
6. **Rechtliche Prüfliste abarbeiten** (`gwg-privat/docs/privat/rechtspruefung.md`, 16 Punkte) vor dem
   Scharfschalten jeder Regel.

## Regeln für diese Arbeit

- Öffentliches Repo: keine echten Mandantendaten, keine Namen privater Projekte (auch nicht in Commit-Texten).
  `.gitignore` sperrt `*.gwg.json`, `*.pdf`, `*.xml`, `*.csv`, `*.xlsx`.
- Rechtsbehauptungen aus den Vorgaben sind ungeprüft; Zahlen nie als gesetzliche Pflicht darstellen.
- Verdachtsmeldungen: ein lokales Programm kann keinen Geheimbereich erzwingen; höchstens ein Verweis, Inhalte
  außerhalb des Programms.
- Vor jedem Weitermachen den ganzen Satz laufen lassen: `npm run typecheck`, `npm run lint`,
  `npm run format:check`, `npm test`, `npm run build`, und das Ergebnis lesen (nie Zahlen übernehmen).
