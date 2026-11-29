# 05 Aufgaben und Jahresaudit

Prüft am Gerät, was ein Browsertest nicht zeigt: Lesbarkeit der Karten, Bedienung mit dem Daumen, Datumsfeld und Dateidownload am Handy, Verhalten über Mitternacht. Alle Daten sind erfunden. **Keine echten Mandantendaten!**

**Vorbedingungen:** Anwendung gebaut und geöffnet (siehe `README.md` hier), neues Browserprofil. Vier erfundene Mandate sind eingelesen (siehe `03_import_und_liste.md`), darunter eines mit Mandatsende. Die Datumsangaben unten sind Beispiele: Rechnen Sie mit dem heutigen Datum.

Alle Zahlen (Mahnleiter 14/28/42 Tage, „fällig“ ab 30 Tagen vor dem Termin, Prüfabstände 36/24/12 Monate, der Zeitraum 1. bis 30. November) sind ein **Startvorschlag**, kein Gesetz. gwg versendet nichts, schreibt keine Briefe und löscht nie selbst: Die Seiten zeigen den Stand, ein Mensch handelt und zeichnet ab.

## MT-18: Aufgabenliste lesen

**Schritte:**

1. „Pflege“, „Aufgaben“ öffnen.
2. Die Hinweise oben lesen, dann die Zähler „Aufgaben je Art“ und die Karten.
3. Eine Karte antippen, dann „Zurück zur Aufgabenliste“.

**Erwartet:**

- Ein Kasten sagt, dass gwg nichts versendet; darunter steht der Startvorschlag mit den Zahlen.
- Die Karten tragen die Art („Identifizierung fehlt“, „Nicht eingestuft“, …), die Nummer, den Namen und eine Textzeile; „überfällig/dringend“ erkennt man am Text und am dicken Rand, nicht nur an der Farbe.
- Die dringendsten Karten stehen oben. Filter „Art der Aufgabe“ und Suche funktionieren; die Zahl über der Liste passt.
- Keine Karte ist abgeschnitten, so dass man sie nicht mehr deuten kann; die Liste lässt sich mit dem Finger scrollen, kein seitliches Wischen.

## MT-19: Mahnleiter und Schnellaktion

**Schritte:**

1. Bei einem Mandat ohne Identifizierung die Aufgabe „Identifizierung fehlt“ antippen, „Erste Anforderung heute“ wählen, die vorbelegte Begründung prüfen, „Eintragen“.
2. Das Gerätedatum um 15, 29 und 43 Tage vorstellen (oder nach so vielen Tagen wiederkommen) und die Aufgaben ansehen.

**Erwartet:**

- Nach dem Eintragen verschwindet „Identifizierung fehlt“; es steht im Protokoll des Mandats.
- Nach 14 Tagen steht „Erinnern: Stufe Erinnerung seit …“, nach 28 Tagen „Mahnen: Stufe Mahnung seit …“, nach 42 Tagen „Eskalieren: Stufe Eskalation seit …“, jeweils mit „nächste Stufe in … Tagen“ beziehungsweise „letzte Stufe“.
- Nirgends steht oder wirkt es so, als sei etwas versendet worden; das Feld sagt „gwg versendet nichts“.
- Wird das Mandat als identifiziert eingetragen, verschwindet die Mahnaufgabe.

## MT-20: Prüfung und Löschfrist

**Erwartet:**

- Ein identifiziertes Mandat mit nahem Prüftermin erscheint als „Periodische Prüfung: FÄLLIG in … Tagen“, nach dem Termin als „ÜBERFÄLLIG seit …“. „Periodische Prüfung heute erledigt“ lässt die Aufgabe verschwinden.
- Ein beendetes Mandat erscheint wenige Wochen vor dem Löschtermin („Löschfrist naht“), danach „Löschfrist erreicht“; die Texte tragen „(Regel der Kanzlei)“, die Seite nennt „Löschfrist: 5 Jahre nach Ende des Beendigungsjahres (Regel der Kanzlei, rechtlich geprüft; …)“, keine gesetzliche Aussage. Die Aufgabe sagt, dass „Prüfen und löschen“ ein Schritt für einen Menschen ist.
- Ab dem Löschtermin bietet die Aufgabe „Löschung/Prüfung erledigt vermerken“ (Begründung Pflicht; der Hinweis sagt: „gwg löscht nichts; dieser Vermerk hält fest, dass Sie die Daten außerhalb des Tools geprüft und gelöscht haben“). Nach dem Vermerk ist die Aufgabe weg, das Mandat bleibt in gwg stehen (sein Protokoll zeigt den Vermerk). Ändert ein neuer Import das Enddatum in ein anderes Jahr, kommt die Aufgabe zurück. Vor dem Löschtermin ist der Vermerk nicht möglich.
- Wird ein identifiziertes Mandat auf „leer“ zurückgesetzt, verschwindet seine Prüfaufgabe; es steht dann nur unter „Identifizierung fehlt“ (wie im Audit). „Identifizierung unvollständig“ erscheint für Mandate, die schon angefordert, aber noch nicht an der ersten Mahnstufe sind.
- Mehrere Aufgaben je Mandat sind gewollt (z. B. „Identifizierung fehlt“ und „Nicht eingestuft“).

## MT-21: Jahresaudit

**Schritte:**

1. „Pflege“, „Jahresaudit“ öffnen. Das Datumsfeld „Stichtag“ per Kalender des Handys ändern (nicht nach heute).
2. Zwischen den fünf Listen wechseln, bei einem Eintrag „Mandat … öffnen“ antippen und zurückgehen.
3. Begründungen eintragen: erst „ab“, dann echte; „In leere Felder eintragen“ ausprobieren. „Audit abgeschlossen“ antippen.
4. „Export herunterladen“ antippen und die Datei am Gerät ansehen (nur lesen, nicht weitergeben).

**Erwartet:**

- Der Zeitraum 1. bis 30. November wird als Vorschlag genannt; außerhalb davon geht alles trotzdem.
- „Audit abgeschlossen“ bleibt grau, bis jede Ausnahme eine Begründung von mindestens 3 Buchstaben oder Ziffern hat; darüber steht, wie viele fehlen. Die Begründungen bleiben beim Sprung in ein Mandat erhalten.
- Sind alle Listen leer und gibt es keine offenen Fälle, steht „Keine Ausnahmen, keine offenen Fälle“ (mit dem Hinweis, dass das kein Beweis für richtige Daten ist); sonst „Nicht alles in Ordnung“. Ohne Mandate steht nie „in Ordnung“.
- Nach dem Abschluss steht die Meldung mit der Generation; „Frühere Audits“ zeigt Datum, Zahlen und „Ausnahmen begründet: n“. Nach dem Neuladen ist es noch da. Ein zweiter Lauf legt einen zweiten Eintrag an.
- Die Exportdatei heißt `gwg-audit-<Stichtag>.gwg.json`, ist unverschlüsselt (Hinweis steht auf der Seite und in der Datei) und enthält Listen, Zahlen und die abgeschlossenen Audits mit Begründungen. Es gibt weder CSV noch PDF.
- Alle Knöpfe lassen sich mit dem Daumen treffen, nichts ist abgeschnitten, kein seitliches Wischen.
- Angefangene Begründungen bleiben beim Seitenwechsel (z. B. zu „Aufgaben“ und zurück) erhalten; ein Hinweis „Entwurf: geht beim Neuladen verloren“ mit „Entwürfe verwerfen“ ist sichtbar. Beim Neuladen mit angefangenen Begründungen fragt der Browser nach. Nach Abschluss oder „Sperren“ sind die Entwürfe weg. (Bei der automatischen Sperre nach Inaktivität kann diese Rückfrage das Neuladen aufhalten, bis Sie antworten.)
- Mit dem Screenreader: nach „Mandat … öffnen“ liest er die Überschrift des Mandats, nach „Zurück“ steht der Fokus wieder auf dem Knopf, der das Mandat geöffnet hat.

## MT-21b: Stichtag in der Vergangenheit

**Schritte:** Im Jahresaudit einen Stichtag vor heute wählen, alle Ausnahmen begründen, „Audit abgeschlossen“ ansehen, dann das Kontrollkästchen ankreuzen und abschließen. Export herunterladen.

**Erwartet:**

- Ein Kasten „Stichtag liegt in der Vergangenheit“ sagt, dass mit dem heute gespeicherten Stand gerechnet wird. „Audit abgeschlossen“ bleibt grau, bis das Kontrollkästchen „Mir ist klar: gerechnet wird mit dem heute gespeicherten Stand, nicht mit dem Stand am Stichtag“ angekreuzt ist; ein anderer Stichtag löscht das Häkchen.
- Nach dem Abschluss und in „Frühere Audits“ steht „Stichtag 01.06.2019, gerechnet am 29.11.2026“; die Exportdatei trägt `computedOn`, `pastStichtag` und einen Hinweis. Ein Mandat, dessen letzte Prüfung nach dem Stichtag, aber vor heute liegt, ist nicht „ungültig“.

## MT-22: Tageswechsel bei offener Seite

**Schritte:** Die Aufgabenseite offen lassen, das Gerätedatum über Mitternacht stellen (oder über Nacht offen lassen).

**Erwartet:** Nach spätestens einer Minute oder beim Zurückkehren in den Tab folgen die Aufgaben dem neuen Tag (Stufen, „fällig/überfällig“).

## Bekannte Grenzen (nur dokumentiert)

- Die Vorschau eines Imports geht beim Seitenwechsel verloren (die Datei muss neu gewählt werden).
- Nach „Zurück zur Aufgabenliste“ steht der Fokus nicht wieder auf der Karte (die Liste ist gefenstert).
