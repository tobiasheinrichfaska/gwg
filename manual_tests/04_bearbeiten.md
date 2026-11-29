# 04 Bearbeiten: Risikogruppen, Identifizierung, PEP, Prüfdaten

Prüft am Gerät, was ein Browsertest nicht zeigt: Bedienung der Formulare mit dem Daumen, Datumsauswahl am Handy, Lesbarkeit der Vorschau, Verhalten bei einem Tageswechsel. Alle Daten sind erfunden. **Keine echten Mandantendaten!**

**Vorbedingungen:** Anwendung gebaut und geöffnet (siehe `README.md` hier), neues Browserprofil. Die Mandanten aus `03_import_und_liste.md` (oder drei andere erfundene) sind eingelesen. Alle fünf Datumsangaben unten sind Beispiele: Rechnen Sie mit dem heutigen Datum.

Die Regeln dahinter (erlaubte Statuswechsel, Pflichtdaten, Mindestbegründung) sind ein **Startvorschlag**, kein Gesetz. Die Anwendung entscheidet nichts rechtlich: Sie trägt ein, zeigt die Folgen und protokolliert; ein Mensch zeichnet ab.

## MT-14: Einen Mandanten einstufen und identifizieren

**Schritte:**

1. „Mandanten“, „Liste“, ein Mandat antippen, „Bearbeiten“ antippen.
2. „Risikogruppe“ wählen (zum Beispiel „M-01“). „Identifizierung“ auf „identifiziert“ stellen.
3. Bei „Letzte Prüfung am“ das Datum über den Kalender des Handys wählen (ein Datum von vor einem Jahr). Danach ein Datum von morgen eintippen oder wählen.
4. „Speichern“ antippen, bevor eine Begründung steht. Dann „ab“ eintragen, dann eine richtige Begründung.

**Erwartet:**

- Die Auswahl der Identifizierung bietet nur sinnvolle Schritte an (von „leer“ aus: „unvollständig“ und „identifiziert“).
- Ohne Datum der letzten Prüfung zeigt die Vorschau einen roten Kasten „Das lässt sich so nicht speichern“ mit Erklärung. Mit Datum steht unter „Wirkung“: Risikoklasse „nicht eingestuft → normal“ und der nächste Prüftermin (24 Monate nach der letzten Prüfung, Startvorschlag).
- Ein Datum nach heute wird in der Vorschau abgelehnt („liegt nach dem heutigen Tag“).
- „Speichern“ bleibt grau, solange keine Begründung mit mindestens 3 Buchstaben oder Ziffern dasteht; darunter steht, was fehlt.
- Nach „Speichern“ steht oben „Änderung gespeichert (Generation …)“, ein Bildschirmleser liest es vor; „Weiter zu den Einzelheiten“ führt zurück. In den Einzelheiten stehen die neuen Werte, der Prüftermin und unter „Protokolleinträge“ der Eintrag mit Begründung und alten und neuen Werten.
- Das Datumsfeld lässt sich auch mit der Tastatur des Handys bedienen; die Schreibweise folgt der Sprache des Browsers.
- Alle Knöpfe lassen sich mit dem Daumen treffen (mindestens 44 px), nichts ist abgeschnitten, kein seitliches Wischen nötig.

## MT-15: PEP und Risikoklasse

**Schritte:**

1. Bei einem Mandat „Bearbeiten“, eine niedrige Gruppe („N-01“) wählen, „Politisch exponierte Person (PEP)“ ankreuzen.

**Erwartet:**

- Unter der Vorschau steht ein gelber Kasten „Bitte beachten“: PEP gesetzt, das Mandat gilt immer als „hoch“; die Gruppe sagt weniger, die PEP-Kennzeichnung gilt vor ihr. Die Wirkung zeigt Risikoklasse „hoch“ und den Termin nach 12 Monaten.
- Nach dem Speichern steht in der Liste „Risiko: hoch (PEP)“.
- Das Entfernen des Kreuzes zeigt den Hinweis „PEP entfernt“ und verlangt wieder eine Begründung.

## MT-16: Schnellaktionen

**Schritte:**

1. In den Einzelheiten eines Mandats ohne Identifizierung „Als identifiziert eintragen (heute)“ antippen.
2. Die vorbelegte Begründung ändern, dann „Eintragen“.
3. Bei einem anderen Mandat „Erste Anforderung heute“ und bei einem identifizierten „Periodische Prüfung heute erledigt“ ausprobieren.

**Erwartet:**

- Jede Schnellaktion zeigt ihre Wirkung (alte und neue Werte, Prüftermin) und verlangt eine Begründung; sie ist vorbelegt, ohne Begründung bleibt „Eintragen“ grau.
- Eine Schnellaktion, die gerade nichts bewirken würde („Schon erledigt“) oder nicht passt („Jetzt nicht möglich“, z. B. Prüfung bei einem nicht identifizierten Mandat), ist grau und sagt warum.
- „Erste Anforderung heute“ setzt aus „leer“ die Identifizierung auf „unvollständig“; nach 14 Tagen erscheint in der Liste die Mahnstufe „Erinnerung“ (Startvorschlag), nach der Identifizierung verschwindet sie.

## MT-17: Fristenkennzeichen bei laufender Zeit

**Schritte:**

1. Bei einem Mandat die letzte Prüfung so setzen, dass der Prüftermin in etwa 3 Wochen liegt (Gruppe „normal“: letzte Prüfung vor 23 Monaten und 1 Woche). Liste öffnen.
2. Die Seite offen lassen (oder das Datum des Geräts über Nacht verstellen) und nach dem Tageswechsel die Liste ansehen.

**Erwartet:**

- Das Mandat steht mit „FÄLLIG in … Tagen“, ab dem Tag danach mit „ÜBERFÄLLIG seit … Tagen“; das Kennzeichen steht als Text und als farbiger Rand. Der Filter „Überfällig“ und die Audit-Liste „Prüfung überfällig“ zählen es mit.
- „Fällig“ erscheint 30 Tage vor dem Termin (Anzeigevorschlag, kein Gesetz).

## MT-18: Risikogruppen verwalten

**Schritte:**

1. „Pflege“, „Risikogruppen“. Die Liste lesen.
2. Bei einer benutzten Gruppe „Bearbeiten“ antippen und die Klasse ändern.
3. Eine neue Gruppe anlegen: erst mit Kennung „x1“, dann mit „X-01“.
4. Eine benutzte Gruppe „Entfernen“, dann eine ungenutzte.

**Erwartet:**

- Jede Gruppe zeigt, von wie vielen Mandaten sie benutzt wird. „Entfernen“ ist bei einer benutzten Gruppe grau und nennt die Mandantennummern; eine ungenutzte lässt sich nach Begründung entfernen.
- Eine Klassenänderung zeigt in der Vorschau die betroffenen aktiven Mandate mit altem und neuem Prüftermin und einen gelben Warnkasten; ohne Begründung bleibt „Speichern“ grau.
- „x1“ wird in der Vorschau abgelehnt (Kennung wie „X-01“), „X-01“ geht.
- Die Liste der Mandate zeigt danach die neue Klasse und die verschobenen Prüftermine. Die Änderung steht im Protokoll (Anzeige des Protokolls folgt, nicht gebaut).
- Alles ohne seitliches Wischen und mit dem Daumen bedienbar.

## Grenzen, die so gewollt sind

- Name, Rechtsform, Status und Mandatsende lassen sich nicht ändern: Sie kommen aus DATEV.
- Eine Änderung gilt für ein Mandat oder eine Gruppe; Mehrfachbearbeitung gibt es nicht.
- Für die Risikogruppe gibt es keinen Vorschlagswert; die „Begründung zur Risikogruppe“ ist freiwillig.
