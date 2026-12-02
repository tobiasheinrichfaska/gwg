# Übergabe (Stand 2026-12-02)

Für einen neuen Chat: zuerst `CLAUDE.md` lesen (Abschnitt „Known Limitations“, jede Runde hat dort einen Punkt),
dann diese Datei. Die Originalvorgaben (KI-Chatverlauf) und die rechtliche Prüfliste liegen im privaten Begleitrepo
`gwg-privat` unter `docs/privat/` (`vorgaben.md`, `rechtspruefung.md`, `datev-umgebung.md`).

## Was es ist

Hilfsmittel für die GwG-Pflichten einer Steuerberatungskanzlei, eine offline HTML-Datei (React 19/Vite singlefile,
TypeScript). Stufe 1: **nur Listen und Fristen**, keine Schreiben/PDF. Rein lokal: **kein `device-sync`**, kein
Netz (die Sanktionsliste lädt der Mensch als Datei). Speicher `local-vault` (verschlüsselt; Sicherungen, Archive und
Exporte nicht, Entscheidung Tobias), Navigation `rad-navi`. Das Tool entscheidet nichts rechtlich: es verfolgt,
erinnert und dokumentiert, ein Mensch zeichnet ab. Alle Zahlen in `src/logic/config.ts` sind **Startvorschläge,
kein Gesetz**.

## Stand

- Branch `ccr-70eea3a2-l97nk9` (PR #3 in `gwg`, PR #2 in `gwg-privat`), letzter Commit siehe `git log`; CI grün.
- Gebaut sind alle Seiten (Runden 24-36): Mandanten (Liste, Import), Pflege (Aufgaben, Jahresaudit, Risikogruppen),
  Klären (Beziehungen, Rechtsformen, Offene Fälle, Prüfziele), Prüfung (Sanktionsliste, Abgleich), System
  (Sicherung, Protokoll), dazu Tresor-Gate, ein Tab pro App, Sperre.
- Sanktionsabgleich (Runden 34-36): EU-Liste (FSF-XML) gegen die echte Liste vom 2026-11-27 gelesen (6303 Einträge,
  ohne Ablehnung); Index mit Garantie gegen den Vollvergleich; „Keine Treffer“ nur, solange es jetzt stimmt
  (`claimOutcome`). **Alarm-Flut eingedämmt (2026-12-01):** Personen mit Treffer 30,8 % → 7,7 %, Firmen 51,2 % → 4,3 %,
  Wiedererkennung gestörter echter Namen 98,2 % → 96,1 % (gemessen mit erfundenen Beteiligten gegen die echte
  Liste; Regeln und benannte Verluste: CLAUDE.md Runde 35, `docs/data-model.html` 5i). Schwache Treffer sind eine
  eigene Rangstufe, nie still weg.
- **Beendete Mandate (Entscheidung Tobias 2026-12-01):** Beteiligte, die nur an beendeten Mandaten hängen, werden
  nicht mehr geprüft, bleiben aber gelistet („Mandat beendet, nach Kanzlei-Regel nicht geprüft“);
  `SCREEN_ENDED_MANDATES` in `config.ts` kehrt es um (Runde 36). Offene Treffer halten den Beteiligten im Abgleich.
- **Stille Gesellschaft** ist bestätigt (Typ C, ohne Registerabruf).
- Test-Kette vor jedem Commit: Typecheck, Lint, Format, Build, Vitest unter Node 22 UND 24 (CI nutzt 24), alle
  `tests/e2e/*.mjs` (Chromium, Playwright), keine verbotenen Dateitypen. Stand: 1127 Tests, 8 Browser-Dateien grün.

## Offen, in dieser Reihenfolge

1. **`local-vault` hat nur den Tag `v0.1.0` auf dem ersten Commit `42066f7`** (2026-11-21, ohne Blöcke, `close()`,
   `sweepBlobs()` u. a.). gwg hängt an Commit `68dc586201b5f184fbc4f6609c72914b3f24da13` (`package.json`). Ein neuer
   Tag auf `68dc586` (Vorschlag `v0.1.1`; `package.json` dort sagt noch 0.1.0) konnte aus der Cloud-Sitzung nicht
   gesetzt werden (Proxy: 403 bei Push und API). Tobias setzt ihn selbst:
   `git tag -a v0.1.1 68dc586 -m "..." && git push origin v0.1.1`, danach den Pin in `package.json` und
   `package-lock.json` auf den Tag stellen, `npm ci`, ganze Test-Kette, CLAUDE.md-Punkt „Dependency pinned to a COMMIT“ anpassen.
2. **Handprüfung der echten Trefferquote** (`manual_tests/09`, MT-30): etwa 100 echte Mandantennamen gegen die
   echte Liste. Alle Quoten oben stammen von erfundenen Namen. Schwellen 0,85 / 0,9 / 0,8, 6 Buchstaben und die
   Firmenwortliste (`WEAK_COMPANY_WORDS`) sind Startvorschläge.
3. **Echtes DATEV-Exportformat und Worker** (`uebergabe-datev.md`): Spaltenkopf des Exports, Worker-Schema (neun
   Annahmen a-h in CLAUDE.md), **Richtung der Beziehungen** (angenommen: `from` hält die Rolle an `to`), kein
   Abruf-Layer gebaut, CSV ist der Weg. Relay-Frage (CORS/Zeitserver-Relay) ungeklärt.
4. **Rechtliche Prüfliste** (`gwg-privat/docs/privat/rechtspruefung.md`): Punkt 17 (Transparenzregister) am Wortlaut
   von § 20 Abs. 1 Satz 1 und § 21 Abs. 2 GwG gelesen (einfache Lesart, keine Rechtsberatung: nicht eingetragene
   GbR und nicht rechtsfähiger Verein nicht genannt, eGbR ja); offen: § 21 Abs. 2 Nr. 2, Frage e.V., § 20a,
   Bestätigung durch Tobias/Kammer. Übrige Punkte vor dem Scharfschalten jeder Regel; bestätigt ist bisher nur Nr. 7
   (Aufbewahrung).
5. **Handtests auf Geräten** (nur dort prüfbar): `manual_tests/02`-`09` (Telefon, Wischgesten, Screenreader,
   zweiter Tab, Safari, Firefox; Browsertests laufen nur in Chromium headless).
6. **Bekannte Lücken, bewusst offen:** Übersetzung zwischen Schriften und Firmennamen in anderer Sprache beim
   Abgleich; Kürzel bis 4 Buchstaben mit Tippfehler und Zusatzwörtern werden nicht mehr gefunden (Runde 35);
   Richtung-unklar-Beziehungen lassen sich nur in der Quelle korrigieren; kein „Mandat aus gwg entfernen“ nach
   der Löschfrist-Notiz; Prüfziele-Datei ohne Leser und Prüfsumme.

## Regeln für diese Arbeit (Tobias)

- Aktueller Stand zuerst: vorher alles committen. Kleine Agenten, kleine Aufgaben, schlanker Hauptchat.
  Rückfragen erst nach drei Runden, dann fragt der Assistent, ob die nächsten drei starten sollen. Jeder Chat
  arbeitet nur an einem Repo (plus Begleitrepo).
- Öffentliches Repo: keine echten Mandantendaten, keine Namen privater Projekte (auch nicht in Commit-Texten, Tests,
  Dokus). `.gitignore` sperrt `*.gwg.json`, `*.pdf`, `*.xml`, `*.csv`, `*.xlsx`; die echte EU-Liste kommt nie ins
  Repo (nur Argument des Mess-Skripts `npm run measure-alarm -- <Datei>`).
- Nichts committen, bevor die ganze Kette grün ist; CI über Check-Runs lesen (`gh api repos/{owner}/{repo}/commits/{sha}/check-runs`).
- Rechtsbehauptungen aus den Vorgaben sind ungeprüft; Zahlen nie als gesetzliche Pflicht darstellen; Verdachtsmeldungen
  gehören nicht ins Tool (höchstens ein Verweis).
- Nichts veröffentlichen oder taggen, was Tobias nicht freigegeben hat (gilt für `local-vault` und `rad-navi`).
