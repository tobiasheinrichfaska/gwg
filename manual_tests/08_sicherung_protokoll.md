# 08 Sicherung, Wiederherstellung, Protokoll

Prüft am Gerät, was ein Browsertest nicht zeigt: Lesbarkeit der Vorschau und der Warnungen, Bedienung mit dem Daumen, Tastatur, Bildschirmleser, Dateiablage auf dem Handy. Alle Daten sind erfunden. **Keine echten Mandantendaten!**

**Wichtig:** Sicherungsdateien und Archivdateien sind UNVERSCHLÜSSELT (Entscheidung). gwg schützt sie nicht; Ablage, Zugriff und Löschung sind Aufgabe des nachgelagerten Prozesses. Legen Sie die Testdateien nach dem Test wieder weg.

**Vorbedingungen:** Anwendung gebaut und geöffnet (siehe `README.md` hier), neues Browserprofil. Eine erfundene Mandantendatei (Textdatei mit Semikolon): `Mandantennummer;Name;Rechtsform;Status;Mandatsende`, dazu Zeilen wie `40001;Muster 1 GmbH;GmbH;aktiv;` bis `40030;Muster 30 GmbH;GmbH;aktiv;`. Sie wird über „Mandanten › Import“ eingelesen (Umfang „alle“, Vorschau, bestätigen, „Übernehmen“).

## MT-24: Sicherung schreiben

**Schritte:**

1. „System › Sicherung“ öffnen.
2. „Sicherung herunterladen“ drücken. Die Datei an einem Ort ablegen, den Sie wiederfinden.
3. „System › Einstellungen / Info“ öffnen.

**Erwartet:**

- Vor der ersten Sicherung steht „Letzte Sicherung: noch nie“ und ein Hinweiskasten „Es ist keine Sicherung bekannt“. Der Kasten „Sicherungsdateien sind nicht verschlüsselt“ steht ohnehin gut sichtbar da.
- Nach dem Herunterladen meldet die Seite den Dateinamen `gwg-backup-<heutiges Datum>.gwg.json`, die Prüfsumme (Anfang) und „im Protokoll vermerkt“; ein Bildschirmleser liest die Meldung vor.
- „Letzte Sicherung: <heute> (heute)“, der Hinweiskasten ist weg. Die Info-Seite zeigt dieselbe „Letzte Sicherung“.
- Auf dem Handy erscheint die Datei dort, wo der Browser Downloads ablegt (kein Fehler, kein leeres Fenster).

## MT-25: Sicherung einspielen (Wiederherstellung)

**Schritte:**

1. „Mandanten › Liste“: Mandat 40001 öffnen, „Bearbeiten“, Risikogruppe M-01 wählen, Begründung schreiben, speichern.
2. „System › Sicherung“: unter „Sicherung einspielen“ die Datei aus MT-24 wählen.
3. Die Vorschau lesen. „Zuerst aktuellen Stand sichern“ drücken (zweite Datei).
4. Das Kontrollkästchen setzen, ERSETZEN eingeben, „Stand jetzt durch die Sicherung ersetzen“ drücken (oder Enter).
5. Seite neu laden, Mandat 40001 in der Liste ansehen.

**Erwartet:**

- Die Vorschau nennt Datum und Prüfsumme der Datei, den aktuellen Stand und je Liste „neu / nur im aktuellen Stand (gehen verloren) / geändert / gleich“ (Mandate: 1 geändert). Ein roter Kasten sagt deutlich „ERSETZT den gesamten Stand; was nur im aktuellen Stand steht, geht verloren“.
- Der Kasten „Zuerst den aktuellen Stand sichern“ ist hervorgehoben und sagt, dass der Schritt empfohlen, aber nicht erzwungen ist. „Stand jetzt ersetzen“ bleibt gesperrt, bis Kästchen UND das Wort ERSETZEN (Großbuchstaben) da sind.
- Alles ist mit der Tastatur (Tab, Leertaste, Enter) und mit dem Daumen sicher zu bedienen; nichts ist abgeschnitten, kein seitliches Wischen.
- Danach steht der Fokus auf „Sicherung eingespielt“, der Stand ist wie vor der Änderung (40001 ist wieder „nicht eingestuft“), auch nach dem Neuladen. Im Protokoll steht oben „Sicherung eingespielt“; seine Einzelheiten zeigen die Zahlen vorher und nachher.

## MT-26: Abgelehnte Dateien

**Schritte:** Eine Kopie der Sicherungsdatei mit einem Texteditor an einer Stelle im Teil `mandates` ändern (ein Zeichen) und wählen. Danach eine beliebige Textdatei, danach eine Archivdatei (MT-28) wählen.

**Erwartet:** Jede Datei wird abgelehnt mit einem eigenen, verständlichen Text („Die Prüfsumme stimmt nicht …“, „… kein JSON“, „Das ist die Archivdatei eines Protokolls, keine Sicherung“) und dem Satz „Es wurde nichts geändert und nichts gespeichert“. Keine Vorschau erscheint, der Stand bleibt wie er war.

## MT-27: Protokoll lesen

**Schritte:** Zweiten Import mit geänderten Namen durchführen (z. B. „Muster 7 Neu GmbH“). „System › Protokoll“ öffnen, Art „Mandat durch Import geändert“ wählen, bei Mandantennummer 40007 eintragen, „Einzelheiten“ drücken.

**Erwartet:** Der Füllstand steht in der Form „Protokoll N von 100.000 Einträgen, x MB von 20 MB“. Die Liste zeigt die neuesten Einträge zuerst, 20 je Seite. Die Suche nach der Nummer findet genau dieses Mandat (200 findet nicht 2001). Die Einzelheiten zeigen alter und neuer Name („Vorher“, „Nachher“) und, wo es sie gibt, die Begründung. Der Knopf „Einzelheiten“ ist mit dem Daumen sicher zu treffen; ein Bildschirmleser nennt Datum und Art des Eintrags.

## MT-28: Protokoll archivieren (zwei Schritte)

**Schritte:**

1. Im Abschnitt „Protokoll archivieren“ bei „Wie viele der neuesten Einträge sollen im Protokoll bleiben?“ 10 eintragen. Den Plan lesen.
2. „Archivdatei erzeugen und herunterladen“. Die Datei ablegen.
3. Das Kontrollkästchen „Die Archivdatei ist gespeichert“ setzen, „Protokoll jetzt kürzen“ drücken.
4. „Archivdatei ansehen“: die Archivdatei wählen.
5. „System › Sicherung“ ansehen.

**Erwartet:**

- Der Plan nennt Zahl, Zeitraum und wie viele Einträge bleiben. Schritt 2 ist erst nach Schritt 1 und nur mit gesetztem Kästchen (nicht vorbelegt) möglich; ändern Sie die Zahl nach Schritt 1, verschwindet Schritt 2 wieder. Nach Schritt 1 ist das Protokoll noch unverändert.
- Nach dem Kürzen: „Protokoll 11 von …“ (10 plus der Eintrag „Protokoll archiviert“ mit Zahl, Zeitraum und Prüfsumme der Archivdatei).
- Die Archivansicht zeigt die ausgelagerten Einträge, schreibgeschützt; es wird nichts gespeichert (die Generation auf der Info-Seite bleibt gleich).
- „Letzte Sicherung“ bleibt richtig, obwohl der Eintrag über die Sicherung im Archiv liegt.

## MT-29: Wiederherstellung nach Beschädigung (nur mit Hilfe)

Ein beschädigter Speicher lässt sich am Gerät nicht gefahrlos herstellen; dieser Fall ist mit Tests über den Speicher abgedeckt. Wer ihn trotzdem sehen will (nur mit erfundenen Daten und einem Testprofil): Im Entwicklerwerkzeug des Browsers die IndexedDB-Datenbank `gwg` beschädigen, die Seite neu laden und entsperren. **Erwartet:** Der Bildschirm „Der gespeicherte Stand konnte nicht geladen werden“ nennt den Grund und bietet „Aus Sicherung wiederherstellen …“ an. Erst nach Wahl einer gültigen Sicherungsdatei erscheint die Warnung „Alte Daten sind dann weg“ mit ihrem Bestätigungsknopf; ohne Bestätigung wird nichts verändert.
