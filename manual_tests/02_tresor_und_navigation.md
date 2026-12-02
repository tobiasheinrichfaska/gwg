# 02 Tresor und Navigation

Prüft, was nur auf einem echten Gerät sichtbar ist: Einrichtung und Sperre des Tresors, Neustart, zweiter Tab, Gesten. Alle Daten sind erfunden; es gibt noch keine Eingabe echter Mandantendaten.

**Vorbedingungen:** `npm run build`, dann `npm run preview` (Adresse `http://localhost:5178`, am Handy die Adresse des Rechners im selben Netz oder die ausgelieferte `dist/index.html`). Neues Browserprofil oder Websitedaten der Adresse gelöscht.

## MT-02: Tresor einrichten (ohne App-Sperre)

**Schritte:**

1. Adresse öffnen.
2. In der Navigation „System“ antippen, dann „Einstellungen / Info“.
3. Auf „Leeren Stand jetzt anlegen“ tippen.

**Erwartet:**

- Es erscheint keine Einrichtungsabfrage: Ohne App-Sperre öffnet sich der Tresor von selbst.
- Die Infoseite zeigt zuerst „Generation: 0 (noch nie gespeichert)“, nach dem Antippen „Generation: 1“ und das heutige Datum als „Gespeichert am“.
- „Anzahl Mandate: 0“. Der Kasten „Sicherungen sind nicht verschlüsselt.“ ist zu lesen.
- Oben kurz „speichert …“ (kann zu schnell sein, um es zu sehen).

## MT-03: Neustart behält den Stand

**Schritte:**

1. Seite neu laden (oder den Browser ganz schließen und die Adresse wieder öffnen).

**Erwartet:**

- Die App öffnet wieder auf der Infoseite (letzte Seite wird gemerkt) und zeigt weiter „Generation: 1“.

## MT-04: App-Sperre einschalten, sperren, entsperren

**Schritte:**

1. Auf der Infoseite nach unten zu „App-Sperre“ blättern. Ein Kennwort (mindestens die angezeigte Länge) zweimal eintragen, „Sperre einschalten“.
2. Auf „Jetzt sperren“ (im Abschnitt „Sperren“) tippen.
3. Ein falsches Kennwort eintragen, „Entsperren“.
4. Das richtige Kennwort eintragen, „Entsperren“.
5. Mit eingeschalteter Sperre die App ein paar Minuten in den Hintergrund legen (anderes Programm, Bildschirm aus), dann zurückkehren.

**Erwartet:**

- Nach 2: Die Seite „Gesperrt“ mit Kennwortfeld; von der App ist nichts mehr zu sehen.
- Nach 3: „Falsches Kennwort.“
- Nach 4: Die App ist wieder da, „Generation: 1“.
- Nach 5: Die Seite fragt wieder nach dem Kennwort.
- Vor dem Einschalten der Sperre sagt „Jetzt sperren“: „Es ist keine App-Sperre eingeschaltet …“ und sperrt nicht.

## MT-05: Zweiter Tab

**Schritte:**

1. Die App in einem Tab geöffnet lassen.
2. Dieselbe Adresse in einem zweiten Tab (oder Fenster) des gleichen Browsers öffnen.

**Erwartet:**

- Der zweite Tab zeigt „gwg ist schon in einem anderen Tab geöffnet“ und arbeitet nicht.
- Den ersten Tab schließen, im zweiten „Erneut prüfen“: Jetzt öffnet die App.
- Browser ohne diese Prüfung (sehr alt) zeigen stattdessen einen Hinweis in der Hinweisleiste oben; das ist kein Fehler.

## MT-06: Seitenwechsel per Geste (Handy)

**Schritte:**

1. Auf dem Handy die Navigation öffnen. Das untere kleine Rad drehen (Bereiche), eine Seite antippen.
2. Auf der Seite nach links und rechts wischen.
3. Die Zurück-Geste des Handys benutzen; dann das kleine Rad unten rechts antippen.

**Erwartet:**

- Das Wischen wechselt zur Nachbarseite (links/rechts steht als „‹ Name“ und „Name ›“ am Rand).
- Die Zurück-Geste geht eine Ebene zurück (von der Seite zur Navigation), das kleine Rad ebenso.
- Jede Platzhalterseite sagt „Noch nicht gebaut“, was hier entstehen soll und was dahinter schon liegt.
- Nichts muss waagerecht gescrollt werden (360 Pixel Breite). Die Schaltflächen der App lassen sich ohne Fehltreffer antippen; die kleinen Wegweiser oben („gwg › System …“) gehören zum Paket `rad-navi` und sind knapper bemessen: Eindruck notieren.
- Hell/Dunkel: Das Gerät auf Dunkel stellen und neu laden: Texte bleiben lesbar (die Seiten stehen auf einem hellen Blatt, das ist so gewollt).

## MT-07: Fehlerfälle (nur mit Entwicklerwerkzeugen)

**Schritte:** Im Browser unter „Anwendung › IndexedDB“ die Datenbank `gwg-vault` löschen, während die App offen ist, dann die Seite neu laden.

**Erwartet:** Der Tresor beginnt leer (die alten Daten sind weg; das ist hier gewollt). Eine Fehlermeldung mit deutschem Text und Handlungsvorschlag erscheint nur, wenn der Speicher wirklich nicht lesbar ist; nie wird ohne ausdrückliche, zweistufige Bestätigung etwas ersetzt.
