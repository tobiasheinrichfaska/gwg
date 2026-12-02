# 06 Beziehungen klären

Prüft am Gerät, was ein Browsertest nicht zeigt: Lesbarkeit der Karten und der Wirkungsvorschau, Bedienung mit dem Daumen, Tastatur und Bildschirmleser. Alle Daten sind erfunden. **Keine echten Mandantendaten!**

**Vorbedingungen:** Anwendung gebaut und geöffnet (siehe `README.md` hier), neues Browserprofil. Zwei erfundene Dateien (selbst als Textdatei mit Semikolon anlegen):

- Mandanten: `Mandantennummer;Name;Rechtsform;Status;Mandatsende`, Zeilen `10001;Muster Holding GmbH;GmbH;aktiv;` und `10002;Beispiel Verwaltungs GmbH;GmbH;aktiv;`
- Personen: `Mandantennummer;Rolle;Name;Vorname;Geburtsdatum`, Zeilen `10001;Gesellschafter;Beispiel;Max;1970-03-04`, `10001;Ehemann;Beispiel;Max;1970-03-04`, `10001;Sohn;Beispiel;Paul;2001-05-05`, `10001;Prokurist;Muster;Hans;1965-01-01`, `10002;Gesellschafter;Beispiel;Erika;1972-08-15`, `10002;Ehemann;Muster;Karl;1960-06-06`

Die Entscheidungen hier sind Übungen. gwg entscheidet nichts rechtlich: Ein Mensch trägt jede Entscheidung und begründet sie. Die Liste der Vorsicht-Texte (Prokurist, Bevollmächtigter, …) ist ein Startvorschlag.

## MT-21: Beziehungen importieren und lesen

**Schritte:**

1. „Mandanten“, „Import“: beide Dateien wählen, „Vorschau“ ansehen, bestätigen, „Übernehmen“.
2. „Klären“, „Beziehungen“ öffnen.

**Erwartet:**

- In der Vorschau steht ein gelber Kasten „Beziehungen ersetzen: 6 Beziehungen, 7 Beteiligte (vorher: keine gespeichert)“ und „Danach offen: 4“.
- Die Seite zeigt „Offen: 4“, einen Warnkasten („Nicht relevant“ beendet die Sanktionsprüfung dieser Person AUS dieser Beziehung, jederzeit zurücknehmbar), die Zahlen und die Gründe in Worten.
- Jede Karte nennt beide Beteiligten (Person oder Gesellschaft, Mandat), den Beziehungstext und den Grund; der Grund ist Text, nicht nur Farbe. Nichts ist abgeschnitten, kein seitliches Wischen.
- Alle Knöpfe sind mit dem Daumen sicher zu treffen (mindestens 44 Pixel hoch).

## MT-22: Regel, Entscheidung, Vorsicht-Text

**Schritte:**

1. Bei „Ehemann“ „Regel für diesen Text …“ wählen. Ohne Begründung ist „Speichern“ gesperrt; mit einer Begründung (mindestens 3 Buchstaben) lesen Sie die Wirkung. Speichern.
2. Bei „Sohn“ „Nicht relevant …“ wählen, begründen, die Wirkung lesen, speichern.
3. Bei „Prokurist“ „Nicht relevant …“ wählen: Das Kontrollkästchen „Ich bestätige …“ ist nötig; ohne es bleibt „Speichern“ gesperrt und ein Text erklärt warum.

**Erwartet:**

- Die Wirkung nennt, was sich ändert (Zahl der Beziehungen, offen vorher/nachher) und in einem eigenen Kasten jeden Beteiligten, der **nicht mehr geprüft** wird („Person Karl Muster wird nicht mehr geprüft“).
- Nach dem Speichern steht der Fokus auf der grünen/blauen Meldung „Gespeichert“; ein Bildschirmleser liest sie vor.
- „Offen“ sinkt auf 0. Unter „Nicht mehr geprüft“ stehen die betroffenen Beteiligten.
- Nach „Neuladen“ ist alles noch da.

## MT-23: Neuer Import, Umfeld, Rücknahme

**Schritte:**

1. Die Personen-Datei um die Zeile `10001;Freund;Beispiel;Max;1970-03-04` ergänzen und wie in MT-21 importieren: Die Vorschau zeigt „7 Beziehungen (vorher: 6 …)“ und „Danach offen: 4 (vorher 0)“.
2. „Klären“, „Beziehungen“: Die Entscheidungen für „Sohn“ und „Prokurist“ und ein Regeltreffer „Ehemann“ sind wieder offen („Umfeld geändert“), dazu die neue Beziehung „Freund“.
3. Den Regeltreffer „Quittieren …“, die Entscheidung „Sohn“ „Entscheidung zurückziehen …“, jeweils mit Begründung.

**Erwartet:**

- Die wieder geöffnete Entscheidung zeigt ihre alte Begründung und den Tag; für Entscheidungen gibt es kein „Quittieren“, sie werden neu entschieden oder zurückgezogen.
- Nach dem Zurückziehen ist die Beziehung offen als „Unbekannter Beziehungstext“.
- Ohne Personen-Datei beim nächsten Import bleiben die gespeicherten Beziehungen; die Vorschau sagt das.
- Eine Regel lässt sich in dieser Version nicht entfernen (steht auf der Seite); einzelne Treffer lassen sich über „Relevant …“ entscheiden.

## MT-24: Tastatur und Bildschirmleser

**Erwartet:** Alle Knöpfe sind per Tab erreichbar; Enter öffnet die Eingabe, der Fokus steht auf deren Überschrift, Tab führt zur Begründung. Die Knöpfe nennen die Beziehung („Nicht relevant … (Max Beispiel · Ehemann · …)“). Ein Entwurf der Begründung geht beim Neuladen verloren (Hinweis auf der Seite, der Browser fragt vorher nach).

## MT-27: Ein Beteiligter fällt aus dem Import (Runde 32)

**Schritte:**

1. Mandanten 1 und Personen 1 importieren (wie MT-21). Danach die Personen-Datei um EINE Zeile kürzen, in der ein Gesellschafter steht (z. B. Erika Beispiel, Gesellschafterin von 10002), Mandanten-Datei unverändert. Beides wählen, „Abgleich berechnen“.
2. In der Vorschau den Kasten „Nicht mehr im Import“ lesen. Übernehmen.
3. „Klären › Prüfziele“, Liste „Vorläufig“: die Zeile der Person öffnen, „Als ausgeschieden bestätigen“, mit Begründung speichern. Neu laden.
4. Die ursprüngliche Personen-Datei erneut importieren.

**Erwartet:**

- Die Vorschau nennt die Person mit NAMEN, Mandat und bisheriger Beziehung („Gesellschafter bei …“) und sagt, dass sie weiter geprüft wird, bis Sie bestätigen, dass sie ausgeschieden ist; „Neu im Import“ ist aufklappbar.
- Nach dem Übernehmen steht die Person unter „Vorläufig“ mit „Nicht mehr im Import seit …“ und ihren früheren Beziehungen; sie ist NICHT verschwunden.
- Nach dem Bestätigen sagt die Meldung „… wird nicht mehr geprüft“, die Zeile ist weg, auch nach dem Neuladen.
- Beim erneuten Import erscheint die Person unter „Neu im Import“ und ist wieder bestätigtes Prüfziel.
- Gespeicherte Entscheidungen zu ihren früheren Beziehungen stehen als „veraltet“ da (Vorschau nennt sie mit Namen).
- Mit Bildschirmleser: der Knopf nennt den Namen („Als ausgeschieden bestätigen: …“); nach dem Öffnen steht der Fokus auf der Überschrift des Feldes.
