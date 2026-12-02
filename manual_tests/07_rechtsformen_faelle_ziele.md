# 07 Rechtsformen, offene Fälle, Prüfziele

Prüft am Gerät, was ein Browsertest nicht zeigt: Lesbarkeit der Karten und der Vorschau, Bedienung mit dem Daumen, Tastatur und Bildschirmleser. Alle Daten sind erfunden. **Keine echten Mandantendaten!**

**Vorbedingungen:** Anwendung gebaut und geöffnet (siehe `README.md` hier), neues Browserprofil. Erfundene Dateien (selbst als Textdatei mit Semikolon anlegen):

- Mandanten 1: `Mandantennummer;Name;Rechtsform;Status;Mandatsende`, Zeilen `20001;Muster Holding GmbH;GmbH;aktiv;`, `20002;Fantasia Beispiel;Fantasia-Gesellschaft;aktiv;`, `20003;Verschwindend Handels GmbH;GmbH;aktiv;`
- Mandanten 2: wie 1, aber ohne die Zeile 20003
- Personen: `Mandantennummer;Rolle;Name;Vorname;Geburtsdatum`, Zeilen `20001;Gesellschafter;Beispiel;Max;1970-03-04`, `20001;Ehemann;Beispiel;Erika;1972-08-15`, `20001;Sohn;Beispiel;Paul;2001-05-05`

gwg entscheidet nichts rechtlich: Die Einordnung einer eigenen Rechtsform, jede Entscheidung und jede Begründung trägt ein Mensch.

## MT-23: Rechtsform-Frage beantworten

**Schritte:**

1. „Mandanten › Import“: Mandanten 1 und die Personen-Datei wählen, Vorschau, bestätigen, „Übernehmen“.
2. „Klären › Rechtsformen“ öffnen. Unter „Fragen aus dem Import“ „Neue Form anlegen …“ wählen.
3. Namen „Fantasia-Gesellschaft“ eingeben, eine Prüfart wählen, Registerabruf abwählen, eine Begründung (mindestens 3 Buchstaben) schreiben, speichern.
4. „Mandanten › Import“: dieselben Dateien noch einmal einlesen und übernehmen.

**Erwartet:**

- Die Frage nennt den Text, die Zahl der Datensätze und Beispielnummern. Ein Kasten sagt: „Die rechtliche Einordnung liegt bei Ihnen; gwg prüft sie nicht.“
- Wählen Sie die Prüfart, steht ein Satz in einfachen Worten dazu. „Speichern“ bleibt gesperrt, solange Prüfart oder Begründung fehlen; der Grund steht als Text da.
- Nach dem Speichern steht der Fokus auf der Meldung „Gespeichert“ (ein Bildschirmleser liest sie vor) mit dem Hinweis, dass abgelehnte Zeilen erst nach einem neuen Import aufgenommen werden. Die Frage ist als „Beantwortet“ markiert.
- Nach dem zweiten Import ist 20002 ein Mandat und die Form zeigt „1 Mandat“.
- „Stille Gesellschaft“ trägt KEINE Kennzeichnung „Vorschlag, Bestätigung durch die Kanzlei offen“ mehr (am 2026-12-01 bestätigt); sie steht wie die anderen Formen da (Typ C, ohne Registerabruf).
- Nichts ist abgeschnitten, kein seitliches Wischen, alle Knöpfe sind mit dem Daumen sicher zu treffen.

## MT-24: Rechtsform ändern und entfernen

**Schritte:**

1. Bei „Fantasia-Gesellschaft“ „Ändern …“ wählen, andere Prüfart und Registerabruf einstellen, begründen.
2. Vor dem Speichern die Wirkung lesen, dann speichern.
3. Versuchen, die Form zu entfernen. Danach eine neue Form „Probe Form“ anlegen und wieder entfernen.

**Erwartet:**

- VOR dem Speichern steht „Betroffene Mandate: 1“ mit Nummer 20002, der alten und der neuen Prüfpflicht.
- Nach dem Speichern steht, dass 1 Mandat neu geprüft werden muss.
- Die benutzte Form hat keinen Knopf „Entfernen …“, ein Text nennt den Grund; die unbenutzte lässt sich entfernen.

## MT-25: Offene Fälle

**Schritte:**

1. „Mandanten › Import“: Mandanten 2 wählen, bei „Enthält diese Datei ALLE Mandanten“ „alle“ wählen, Vorschau, bestätigen, übernehmen.
2. „Klären › Offene Fälle“ öffnen, „Mandat öffnen“ und zurück, dann „Als erledigt vermerken …“ mit Begründung.
3. Neu laden. Den Import mit Mandanten 2 (alle) wiederholen.

**Erwartet:**

- Der Fall „Verschwunden“ zu Mandat 20003 steht mit Erklärung, Handlungsvorschlag und „Seit … offen, zuletzt gesehen …“ da.
- Nach dem Vermerk ist die Liste leer, ein Satz sagt, dass der Fall beim nächsten Abgleich wiederkommt, wenn er weiter besteht; nach dem Neuladen bleibt er weg.
- Nach dem wiederholten Import ist der Fall wieder da (nichts wurde unterdrückt).

## MT-26: Prüfziele und Datei

**Schritte:**

1. „Klären › Prüfziele“ öffnen. Zähler und Liste lesen, „Prüfziele als Datei“ wählen.
2. Unter „Klären › Beziehungen“ eine Regel für „Ehemann“ anlegen, dann wieder „Prüfziele“ öffnen, Liste „Nicht mehr geprüft“ wählen, „Entscheidung ansehen“.
3. Unter „Beziehungen“ im Bereich „Regeln“ „Regel entfernen …“, begründen, Wirkung lesen, speichern.

**Erwartet:**

- Zähler: bestätigt, vorläufig, nicht geprüft, nicht mehr geprüft. Jede Zeile nennt Namen, Person oder Gesellschaft, Geburtsdatum, Status und Mandat, als Text.
- Die Datei heißt `gwg-pruefziele-<Datum>.gwg.json` und trägt den Hinweis „UNVERSCHLÜSSELT“ (auch auf der Seite). Sie enthält Namen und Geburtsdaten: nach dem Test löschen.
- Erika steht unter „Nicht mehr geprüft“ mit dem Satz „Wird nicht geprüft, weil alle Beziehungen als nicht relevant entschieden sind“ und der Regel dahinter.
- Vor dem Entfernen der Regel steht „1 Beziehung wird wieder offen“ und „Erika Beispiel wird wieder geprüft“; danach ist die Beziehung offen und Erika nicht mehr unter „Nicht mehr geprüft“.

## MT-27: Import nur mit Mandanten-Datei (Runde 32)

**Schritte:**

1. Nach einem Import mit Personen-Datei eine Mandanten-Datei mit einem NEUEN Mandat und einem Mandat mit unbekannter Rechtsform importieren, OHNE Personen-Datei (Vorschau lesen, übernehmen).
2. „Klären › Rechtsformen“, „Klären › Offene Fälle“ und „Klären › Prüfziele“ ansehen.
3. Die Frage der Rechtsform beantworten (neue Form) und dieselbe Datei noch einmal importieren.

**Erwartet:**

- Die Vorschau sagt „N neue Mandate haben noch KEINE Beziehungsdaten“ (mit Nummer und Name), dass sie als Mandant geprüft werden und ihre Gesellschafter fehlen, und zählt die abgelehnte Nummer.
- Rechtsformen zeigt die Frage und „1 Mandat wartet auf eine Antwort“, KEINEN Satz „noch keine Beziehungen gespeichert“.
- Offene Fälle zeigt „Nicht gelesen“ mit „abgelehnt: unbekannte Rechtsform …“.
- Prüfziele: das neue Mandat steht bestätigt mit dem Hinweis „Mandat ohne Beziehungsdaten“, das wartende Mandat vorläufig. Beteiligte, die nur an beendeten Mandaten hängen, stehen NICHT mehr bei den Prüfzielen, sondern unter „Nicht mehr geprüft“ mit „Mandat beendet, nach Kanzlei-Regel nicht geprüft“ (Regel der Kanzlei, kein Gesetz). Ein Beteiligter an einem aktiven UND einem beendeten Mandat bleibt Prüfziel. Wird das Mandat im nächsten Import wieder aktiv, ist er wieder Prüfziel. Die Prüfziele-Datei nennt sie unter „endedNotScreened“, und der Abgleich schreibt „N Beteiligte beendeter Mandate nicht geprüft“.
- Nach Antwort und neuem Import: Frage, wartendes Mandat und offener Fall sind weg, das Mandat ist gespeichert.
- Änderung einer eigenen Form mit anderen Prüfpflichten: die Vorschau nennt neben den Mandaten auch „Gesellschaften in den gespeicherten Beziehungen mit dieser Form“ und „Wartende Mandate“, getrennt.
