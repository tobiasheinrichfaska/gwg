# 03 Import und Liste

Prüft am Gerät, was ein Browsertest nicht zeigt: Dateiauswahl am Handy, Lesbarkeit, Bedienung mit dem Daumen, Verhalten bei großen Listen. Alle Daten sind erfunden. **Keine echten Mandantendaten in die Testdateien!**

**Vorbedingungen:** Anwendung gebaut und geöffnet (siehe `README.md` hier). Neues Browserprofil oder Websitedaten gelöscht. Auf dem Rechner eine kleine Tabelle (Excel oder Editor) mit erfundenen Mandanten anlegen und als CSV speichern, einmal als „CSV UTF-8“, einmal als „CSV (Trennzeichen-getrennt)“ (das ist meist Windows-1252/ANSI). Kopfzeile: `Mandantennummer;Name;Rechtsform;Status;Mandatsende`. Zeilen zum Beispiel:

```
10001;Bäckerei Müller GmbH;GmbH;aktiv;
10002;Schröder & Söhne KG;KG;aktiv;
10003;Anna Größe;natürliche Person;aktiv;
10005;Alte Mühle GmbH;GmbH;inaktiv;31.03.2021
10006;Fantasie AG;Phantasieform;aktiv;
```

Die Datei aufs Handy übertragen (Cloud-Ordner, Kabel, Mail an sich selbst).

## MT-06: Datei wählen und lesen (Handy)

**Schritte:**

1. „Mandanten“ antippen, dann „Import“.
2. Bei „Mandanten-CSV“ die Datei wählen (die ANSI-Datei).
3. Die Seite nach unten lesen.

**Erwartet:**

- Die Dateiauswahl des Handys öffnet sich und die Datei lässt sich wählen; Name und Größe stehen darunter.
- Bei der ANSI-Datei steht ein roter Kasten: „Die Datei ist kein gültiges UTF-8 und sieht nach Windows-1252 aus.“ Es wird nichts gelesen.
- Nach dem Umstellen von „Zeichenkodierung“ auf „Windows-1252“ stehen Umlaute richtig (Zahlen: 4 übernommen, 1 abgelehnt; die Rechtsform „Phantasieform“ steht unter „Rechtsformen-Fragen“).
- Bei der UTF-8-Datei klappt es ohne Umstellen. Stehen dort „Ã¼“ statt „ü“, ist die falsche Kodierung gewählt: ein roter Hinweis sagt „Die Datei sieht in dieser Kodierung kaputt aus“, und „Übernehmen“ bleibt gesperrt (auch mit gesetztem Kästchen). Die Vorschau bleibt sichtbar. Nach dem Umstellen auf „UTF-8“ verschwindet der Hinweis.
- Eine Datei, die in Excel als „Unicode-Text“ (UTF-16) gespeichert wurde, wird erkannt: „als UTF-16 gelesen“, Umlaute stehen richtig, egal was bei „Zeichenkodierung“ steht. UTF-16 ohne Kennung (BOM) wird NICHT erkannt; darauf weist ein Satz unter der Kodierung hin.
- Eine Datei über 60 MB wird sofort mit „zu groß“ abgelehnt, ohne eingelesen zu werden. Eine große erlaubte Datei (z. B. 15 MB) zeigt oben unter der Überschrift „Wird gelesen …“, die Seite bleibt bedienbar.
- Alle Texte sind ohne Zoomen lesbar, nichts ist abgeschnitten, kein seitliches Wischen nötig.

## MT-07: Abgleich, Vorschau und Übernehmen

**Schritte:**

1. Bei „Enthält diese Datei ALLE Mandanten oder nur aktive?“ nichts ändern, „Abgleich berechnen“ antippen.
2. Die Vorschau lesen. „Übernehmen“ antippen, bevor das Kästchen gesetzt ist.
3. „Ich habe die Vorschau geprüft“ ankreuzen, „Übernehmen“ antippen.

**Erwartet:**

- „Nur aktive Mandanten“ ist vorgewählt, „ALLE Mandanten“ nicht.
- Beim ersten Import steht der Hinweis, dass Risikogruppen noch zu setzen sind. Alle Mandate sind „Neu“.
- Vor dem Ankreuzen ist „Übernehmen“ nicht antippbar. Danach erscheint „Import abgeschlossen“ mit „Gespeichert als Generation …“.
- Nach „Übernehmen“ liegt der Fokus auf der Überschrift „Import abgeschlossen“ (Tastatur: Tab geht von dort weiter); ein Bildschirmleser (TalkBack, VoiceOver) liest „Import abgeschlossen. Gespeichert als Generation …“ von selbst vor. Der Fokusring der Rad-Navigation selbst fehlt (Paket `rad-navi`, nicht in dieser App behebbar; nur gemeldet).
- Die Zahlen oben sind immer sichtbar; jede Gruppe lässt sich auf- und zuklappen.

## MT-08: Liste, Suche, Filter, Einzelheiten (Handy)

**Schritte:**

1. Im Rad oder über „Liste ›“ zur Liste wechseln.
2. Im Suchfeld einen Namensteil eintippen, dann löschen. Filter „Aktive“ wählen, Sortierung auf „Name“ stellen.
3. Eine Zeile antippen. Danach „Zurück zur Liste“.
4. Die Seite neu laden.

**Erwartet:**

- Jede Zeile ist eine Karte mit Nummer, Name, Rechtsform, Status, Risiko („nicht eingestuft“), Identifizierung und Prüftermin; beendete Mandate zeigen „Löschen ab …“ oder „LÖSCHFÄLLIG seit …“ als Text.
- Die Tastatur verdeckt beim Tippen das Suchfeld nicht; die Zahl „x von y Mandaten“ ändert sich.
- Die Einzelheiten zeigen alle Felder, Fristen, offene Fälle und Protokolleinträge dieser Nummer und die Schaltfläche „Bearbeiten“ (siehe `04_bearbeiten.md`).
- Nach dem Neuladen sind die Mandate noch da.
- Das schwebende Rad verdeckt nur den Rand; am Seitenende lässt sich bis unter das Rad scrollen.

## MT-09: Zweiter Import mit Änderungen

**Schritte:**

1. Die Datei ändern: bei 10002 die Rechtsform auf „GmbH & Co. KG“, bei 10003 Status „inaktiv“ und Mandatsende „31.10.2026“, bei 10001 den Namen ändern, 10005 weglassen, eine neue Zeile 10008 anfügen.
2. Importieren wie oben, Umfang „Nur aktive“, Vorschau ansehen.
3. Umfang auf „ALLE“ stellen und erneut die Vorschau berechnen. Danach zurück auf „Nur aktive“.
4. Bestätigen und übernehmen. In der Liste eine geänderte Nummer öffnen.

**Erwartet:**

- Vorschau mit „Nur aktive“: 1 neu, geänderte Mandate mit altem und neuem Wert, das Enddatum mit „Löschfälligkeit: keine → 01.01.2032“, 10005 steht unter „Nicht im Umfang“ (kein Alarm, 0 verschwunden).
- Ändert sich die Rechtsform so, dass sich die Prüfpflichten ändern (z. B. Einzelunternehmen → GmbH), steht ein auffälliger Kasten „Prüfpflichten ändern sich: Mandat prüfen“.
- Mit „ALLE“ steht 10005 unter „Verschwunden“. Nach der Übernahme mit „Nur aktive“ gibt es keinen offenen Fall dazu.
- In den Einzelheiten steht das Protokoll „DATEV-Felder durch Import geändert“ mit altem und neuem Wert.

## MT-10: Defekte und leere Dateien

**Schritte:**

1. Eine Datei mit einem offenen Anführungszeichen in einer Zeile einlesen (`10002;"Offen GmbH;GmbH;aktiv;`).
2. Eine Datei nur mit der Kopfzeile einlesen.

**Erwartet:**

- Erst: roter Kasten „DATEI UNVOLLSTÄNDIG GELESEN“ mit „Offenes Anführungszeichen ab Zeile N, M Zeilen verschluckt“.
- Dann: roter Kasten „KEINE MANDATE GELESEN“ mit dem Satz, dass das NICHT heißt, dass alle verschwunden sind; es gibt kein „Abgleich berechnen“.

## MT-11: Große Liste

**Schritte:**

1. Eine Datei mit mehreren Tausend erfundenen Zeilen einlesen und übernehmen (Tabellenkalkulation, Zeilen füllen).
2. In der Liste schnell bis ans Ende wischen, Sortierung und Filter wechseln.

**Erwartet:**

- Die Liste ruckelt nicht merklich; am Ende steht die letzte Nummer; nach einem Filterwechsel beginnt die Liste wieder oben.

## MT-12: Seite über Mitternacht offen lassen

**Schritte:**

1. Einen beendeten Mandanten importieren, dessen Löschfälligkeit auf morgen fällt (z. B. Mandatsende 31.12. vor 5 Jahren, heute ist der 31.12. des Folgejahres), und die Liste öffnen: „Löschen ab …“.
2. Die Seite über Mitternacht offen lassen (oder das Gerätedatum vorstellen und in die App zurückwechseln).

**Erwartet:**

- Spätestens eine Minute nach Mitternacht (oder sofort beim Zurückwechseln in den Tab) steht „LÖSCHFÄLLIG seit …“, ohne Neuladen.

## MT-13: Zweiter Tab ohne Web Locks (nur Hinweis, kein Codefehler)

Ein Browser ohne `navigator.locks` (sehr alte Versionen, manche eingebettete Ansichten) kann einen zweiten Tab nicht sperren. Dort gilt: **EIN Tab je App.** Die App zeigt nur einen verwerfbaren Hinweis und blockiert nicht; speichern zwei Tabs gleichzeitig, kann der Stand des einen verloren gehen (in `CLAUDE.md` „Limit without Web Locks“, durch einen Test festgehalten). Nach einem Wechsel des Browsers/der Ansicht prüfen, ob der Hinweis zu fehlenden Web Locks (Text „bitte nur einen Tab öffnen“) erscheint, und dann nur einen Tab benutzen.
