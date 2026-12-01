# 09 Sanktionsabgleich

Prüft am Gerät, was ein Browsertest nicht zeigt: ob die ECHTE Liste gelesen wird, ob eine bekannte Person gefunden wird, Lesbarkeit der Trefferkarten auf dem Handy, Bedienung mit dem Daumen, Tastatur, Bildschirmleser. Für den Abgleich selbst werden ERFUNDENE Mandanten benutzt. **Keine echten Mandantendaten!**

**Wichtig:** gwg ruft nichts aus dem Netz ab. Die Liste laden Sie selbst als Datei (EU-Liste, XML) und wählen sie auf der Seite. Der Abgleich ist ein HILFSMITTEL: gwg findet Treffer, ein Mensch klärt sie; gwg entscheidet nichts rechtlich, meldet nichts und sperrt nichts. Das Format der EU-Liste wurde am 2026-11-30 gegen die echte EU-Liste (Stand 2026-11-27: 6303 Einträge, 31 260 Aliase) gelesen: ohne Ablehnung; dieses Tool wurde damit nicht rechtlich abgenommen; ein Probelauf mit einer bekannten Person bleibt Pflicht, und bei Formatänderungen der EU kann das Lesen scheitern (dann wird die Datei abgelehnt, nie still falsch gelesen): **MT-26 bleibt deshalb der wichtigste Test dieser Runde.**

**Vorbedingungen:** Anwendung gebaut und geöffnet (siehe `README.md` hier), neues Browserprofil. Erfundene Mandantendatei und Personen-Datei wie in `08_sicherung_protokoll.md` (Mandanten `40001` bis `40003`) über „Mandanten › Import“ einlesen. Die aktuelle konsolidierte Finanzsanktionsliste der EU als XML-Datei von der amtlichen Seite der EU herunterladen und an einem Ort ablegen, den Sie wiederfinden (die Datei gehört nicht in dieses Repository).

## MT-26: Die ECHTE Liste lesen und eine bekannte Person finden (Pflichttest)

**Schritte:**

1. „Prüfung › Sanktionsliste“ öffnen. Den gelben Kasten „Hinweis zum Format der EU-Liste“ lesen (er nennt, was am 2026-11-30 gegen die echte Liste gelesen wurde und dass der Probelauf Pflicht bleibt).
2. Als Datei die heruntergeladene EU-Liste wählen (Format „automatisch erkennen“). Warten; die Statuszeile zeigt „Wird gelesen …“.
3. Das „Ergebnis des Lesens“ ansehen: Zahl der Einträge, Zahl der Personen und Gesellschaften, abgelehnte Einträge, Stand der Liste, Prüfsumme.
4. Unter „Probe: Name prüfen“ den Namen einer öffentlichen Person eintippen, von der Sie WISSEN, dass sie auf der Liste steht (zum Beispiel eine auf der EU-Seite namentlich genannte Person; Name genau so schreiben, wie die Liste ihn führt). „Probe starten“ drücken. Danach dieselbe Person mit einem Tippfehler (ein Buchstabe falsch) und in anderer Reihenfolge (Nachname zuerst) probieren.
5. Einen frei erfundenen Namen („Zzzz Qqqq“) probieren.

**Erwartet:**

- Die Datei wird gelesen, die Zahl der Einträge liegt in der Größenordnung von Tausenden (nicht 0, nicht 1). „abgelehnt“ ist klein; wenn es groß ist, ist das Format NICHT richtig verstanden: Beispiele ansehen und das **melden** (Auftrag: Auswertung an die echte Datei anpassen).
- Der Stand der Liste ist das Datum der Datei (oder „in der Datei nicht angegeben“).
- Die Probe findet die bekannte Person (mit ihrer Kennung und „Ähnlichkeit 100 %“), auch mit einem Tippfehler und in anderer Reihenfolge (dann gelb, Ähnlichkeit unter 100 %). Findet sie die Person NICHT, ist die Auswertung für diese Datei nicht verlässlich: **nicht benutzen, melden**.
- Der erfundene Name ergibt „Kein Treffer“.
- Der Kasten mit dem Formathinweis steht auch über dem Ergebnis.
- Die Trefferkarte (und die Probe) nennt „Listeneintrag <Kennung>“ und „Treffer auf: <Name>“; weitere Namen und Aliase lassen sich aufklappen. Enthält ein Name ein unsichtbares Steuerzeichen, steht eine Marke wie `⟦U+202E⟧` im Text.
- Eine Person mit nur dem Anfangsbuchstaben des Vornamen („J. Nachname“) gegen einen Eintrag mit ausgeschriebenem Vornamen ergibt einen GELBEN Treffer (nie rot allein durch den Namen). Ein Eintrag mit Geburtsdatum „circa“ erscheint als „ca. 1958“; ein Beteiligter mit einem Geburtsjahr bis zwei Jahre daneben bleibt gelb („Geburtsdatum: Listeneintrag nur ungefähr …“).

## MT-26a: Speicherbedarf beim Lesen der großen Datei (nur am Telefon)

Beim Lesen der 26-MB-Datei wurden im Test etwa 340 MB Heap gemessen (Lesen und Aufbereiten etwa 3 s am Rechner; bei sechsfacher Prozessor-Drosselung dauert der Abgleich etwa 28 s und das Laden der gespeicherten Liste etwa 11 s). Auf einem Telefon mit wenig Arbeitsspeicher ist das ein Risiko.

**Schritte:** Auf dem Telefon die echte EU-Liste wählen, lesen und speichern, danach „Prüfung › Abgleich“ öffnen (die gespeicherte Liste wird geladen) und den Abgleich starten.

**Erwartet:** Die Seite lädt die Datei, ohne dass der Browser die Seite neu startet oder „Speicher voll“ meldet; Lesen, Laden und Abgleich enden mit Ergebnis. Bricht die Seite ab oder startet neu: **melden** (Gerät, Browser, Zeitpunkt); der Abgleich ist dann auf diesem Gerät nicht benutzbar, am Rechner schon.

## MT-27: Liste speichern, abgleichen, Treffer klären

**Schritte:**

1. „Liste speichern“ drücken. Die Meldung „Liste mit N Einträgen gespeichert“ abwarten.
2. „Prüfung › Abgleich“ öffnen. „Abgleich starten“ drücken. Fortschritt „Abgleich läuft: x von y Beteiligten“ beobachten; währenddessen die Seite scrollen (sie muss bedienbar bleiben). Einmal „Abbrechen“ drücken und neu starten.
3. Das Ergebnis lesen. Wenn es Treffer gibt: eine Trefferkarte ansehen (Beteiligter und Listeneintrag mit Beschriftung, Ähnlichkeit in Prozent, Geburtsdatum-Zeile).
4. Bei einem gelben Treffer „Falschtreffer“ wählen: Ausschlussgrund wählen, Begründung schreiben, speichern. Danach „Treffer bestätigt“ bei einem anderen ansehen (der Hinweiskasten „gwg meldet nichts“ erscheint) und OHNE zu speichern abbrechen. Bei einem dritten „Zurückstellen“.
5. Seite neu laden („Prüfung › Abgleich“).

**Erwartet:**

- Nach dem Abbrechen steht „Der Abgleich wurde abgebrochen … nicht als Prüfung vermerkt“; „Keine Treffer“ wird dann NIE behauptet.
- Ohne Treffer und mit vollständigem Lauf steht „Keine Treffer, der Lauf war vollständig, die Liste ist vorhanden und alle Beteiligten wurden verglichen“, aber NUR, solange das stimmt: Importieren Sie danach ein neues Mandat und öffnen Sie „Prüfung › Abgleich“ wieder: die Zusage ist weg, ein gelber Kasten sagt „N Beteiligte seit dem Lauf neu oder geändert: bitte neu abgleichen“; nach erneutem Abgleich ist sie wieder da. Das Gleiche gilt, wenn die Liste älter als 7 Tage wird oder keinen Stand nennt. Gibt es Beteiligte ohne Prüfung, steht die Einschränkung „N Beteiligte wurden NICHT geprüft“.
- Auf dem Handy stehen Beteiligter und Listeneintrag untereinander, jede Aktion ist mit dem Daumen gut zu treffen (mindestens 44 px), nichts läuft nach rechts aus dem Bild.
- Ein ROTER Treffer lässt sich als Falschtreffer nur nach dem zweiten Kontrollkästchen „Mir ist bewusst: Name UND Geburtsdatum stimmen überein“ speichern. Ohne Begründung ist „Entscheidung speichern“ gesperrt.
- Nach dem Neuladen: Liste und Entscheidungen sind noch da, die Trefferkarten sind weg (neu abgleichen zeigt sie wieder, entschiedene mit ihrem Status). Auf „Klären › Prüfziele“ steht je Beteiligtem „geprüft am … gegen Liste vom …“.

## MT-28: Frische und Aufgabe

**Schritte:**

1. „Pflege › Aufgaben“ öffnen.
2. Optional: das Datum des Geräts um 8 Tage vorstellen und die Seite neu laden.

**Erwartet:**

- Solange es offene oder zurückgestellte Treffer gibt oder die Liste fehlt, steht die Aufgabe „Sanktionsabgleich fällig“ mit dem Grund. Nach 8 Tagen ohne neue Liste: „Sanktionsliste ist älter als die Frist der Kanzlei“ (7 Tage sind ein Startvorschlag der Kanzlei, kein Gesetz); „Klären › Prüfziele“ zeigt „veraltet“.
- „Pflege › Jahresaudit“: bei offenen, zurückgestellten oder bestätigten Treffern steht das Ergebnis nicht auf „in Ordnung“.

## MT-29: Sicherung

**Schritte:** Sicherung schreiben (siehe MT-24), Anwendung mit leerem Profil neu öffnen, Sicherung einspielen, „Prüfung › Sanktionsliste“ öffnen.

**Erwartet:** Die Entscheidungen sind wieder da, die Liste selbst NICHT: die Seite sagt „Es ist keine Sanktionsliste gespeichert: bitte neu laden“ (nicht „beschädigt“), die Frische zeigt „Liste fehlt“ statt „geprüft am …“, es gibt keine Zusage „Keine Treffer“, und die Aufgabe „Sanktionsabgleich fällig“ steht auf der Aufgabenseite. Nach dem Laden derselben Datei zählen frühere Prüfungen wieder.

## MT-30: Trefferquote mit echten Mandantennamen (Runde 35, Alarmflut)

Gemessen wurde die Quote nur mit ERFUNDENEN Namen (Messskript `npm run measure-alarm -- <Listendatei>`). Ob sie für den Bestand der Kanzlei stimmt, kann nur ein Mensch mit echten Namen prüfen.

**Schritte:** Die echte EU-Liste laden und speichern. Mit etwa 100 echten Mandantennamen (Personen und Gesellschaften gemischt) den Abgleich laufen lassen. Die Namen kommen aus dem Echtbestand und werden NICHT in Berichte, Tickets oder das Repository kopiert. „Prüfung › Abgleich“: Anzeige „Offene Treffer“, danach „Schwache Treffer“ durchsehen.

**Erwartet:**

- Weniger als etwa jeder zehnte Beteiligte hat überhaupt einen gelben Treffer; normale (nicht schwache) gelbe Treffer sind selten (gemessen mit erfundenen Namen: Personen 2,5 %, Gesellschaften 1,1 %). Notieren Sie die Zahl „Beteiligte mit Treffer“ und „davon nur schwach“ für Ihre 100 Namen: liegt sie deutlich höher, **melden** (Beispielpaare ohne Klarnamen beschreiben).
- Schwache Treffer tragen das Etikett „SCHWACHER TREFFER“ mit Erklärung, stehen hinter den normalen und sind OFFEN: solange einer offen ist, gibt es keine Zusage „Keine Treffer“. Die Anzeige „Schwache Treffer“ zeigt nur sie.
- Gegenprobe (Pflicht): zwei Namen tippen, die ein Mensch als Treffer erkennen muss (ein Tippfehler im Nachnamen einer bekannten Listenperson mit Vor- und Nachname, ein halber Name), in der Probe: beide erscheinen als Treffer. Bekannte Grenze: ein Tippfehler in einem sehr kurzen Listenwort (bis vier Buchstaben, z. B. Kürzel) innerhalb eines längeren Beteiligten-Namens wird nicht mehr gefunden.
