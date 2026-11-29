# Hilfe

_Erzeugt aus `src/ui/helpTexts.ts`. Nicht von Hand ändern._

## Was das Programm tut

Dieses Programm hilft Ihrer Kanzlei bei den Pflichten nach dem Geldwäschegesetz (GwG).

### Was es tut

- Es merkt sich pro Mandant Risikoklasse, Identifizierungsstatus und Prüftermine.
- Es erinnert an fällige Prüfungen und fehlende Unterlagen.
- Es gleicht Namen mit der Sanktionsliste ab und zeigt eine Ampel.
- Es führt die Ausnahmelisten für das Jahresaudit und die Löschfristen.
- Es protokolliert jede Änderung mit Datum.

### Was es nicht tut

- Es entscheidet nichts rechtlich.
- Es schreibt keine Briefe und verschickt nichts.
- Es ruft keine Daten aus dem Internet ab.

> **Wichtig:** Ein Mensch prüft jeden Fall und zeichnet ihn ab. Das Programm ist nur ein Hilfsmittel.

> Hinweis: Das Programm läuft komplett auf diesem Gerät, auch ohne Internet. Es sendet keine Daten ins Netz.

## Typischer Ablauf

So kann ein Jahr mit dem Programm aussehen.

### Täglich oder wöchentlich

- 1. Bildschirm „Aufgaben“ öffnen und die roten Einträge zuerst bearbeiten.
- 2. Erledigtes im Mandanten eintragen (Status, Prüfung erfasst).
- 3. Neue Mandate: Risikogruppe wählen und Erstanforderung eintragen.

### Monatlich

- 4. Neue Tabellendatei aus Ihrer Buchhaltungssoftware importieren (Vorschau prüfen).
- 5. Aktuelle Sanktionsliste laden und abgleichen. Treffer klären.

### Jährlich

- 6. Im November das Jahresaudit durchführen: Ausnahmelisten leeren, Audit abschließen.
- 7. Mandate prüfen, deren Aufbewahrungsfrist abgelaufen ist (Löschung).
- 8. Sicherungsdatei erstellen und sicher ablegen.

## Bildschirm „Aufgaben“

Hier steht, was heute zu tun ist. Die dringendsten Einträge stehen oben.

### Arten von Aufgaben

- Überfällig: Die Prüfung hätte schon stattfinden müssen.
- Bald fällig: Die Prüfung steht demnächst an.
- Mahnen: Unterlagen fehlen und die nächste Mahnstufe ist erreicht.
- Eskalieren: Die letzte Mahnstufe ist erreicht. Ein Mensch entscheidet, wie es weitergeht.
- Kündigen prüfen: Die Identifizierung fehlt trotz Eskalation. Prüfen Sie, ob das Mandat endet.
- Löschen: Die Aufbewahrungsfrist ist abgelaufen. Daten dürfen gelöscht werden.
- Klassifizieren: Der Mandant hat noch keine Risikogruppe.
- Sanktion klären: Ein Namensabgleich hat einen gelben oder roten Treffer.

### Schweregrade

- Rot: sofort bearbeiten (überfällig, Eskalation, roter Sanktionstreffer).
- Gelb: bald bearbeiten (bald fällig, Mahnung, gelber Treffer).
- Grau: Hinweis ohne Frist (z. B. löschbar, noch nicht klassifiziert).

> Hinweis: Die genaue Einstufung der Einträge kann je nach Programmstand abweichen.

## Mandanten bearbeiten

### Liste, Suche, Filter

Die Liste zeigt alle Mandate. Mit der Suche finden Sie Name oder Mandantennummer. Filter engen die Liste ein, z. B. nach Status oder Risikoklasse.

### Mandant öffnen

Ein Klick auf eine Zeile öffnet den Mandanten mit Status, Fristen, Personen und Protokoll.

### Was Sie dort tun können

- Status setzen: z. B. unvollständig, vollständig, Eskalation, gekündigt.
- Erstanforderung eintragen: Datum, an dem Sie die Unterlagen erstmals angefordert haben. Ab dann läuft die Mahnleiter.
- Prüfung erfasst: Datum der letzten Prüfung. Daraus berechnet das Programm den nächsten Termin.
- Risikogruppe wählen: Das Programm macht einen Vorschlag. Weichen Sie ab, müssen Sie eine Begründung eintragen.
- Mandat beenden: Enddatum eintragen. Damit beginnt die Aufbewahrungsfrist.
- Personen: wirtschaftlich Berechtigte, Gesellschafter und Vertreter erfassen.

> **Wichtig:** Politisch exponierte Personen (PEP) gelten immer als hohes Risiko. Die Gruppe lässt sich dann nicht niedriger setzen.

## Risikoklassen und Gruppen

Jeder Mandant bekommt eine Risikoklasse: niedrig, normal oder hoch. Sie ergibt sich aus der Risikogruppe.

Gruppen sind Beispiele wie „Bargeldintensive Betriebe“ oder „Freiberufler“. Ihre Kanzlei kann die Gruppen anpassen.

### Prüfintervalle (Startvorschlag)

- Niedrig: alle 36 Monate.
- Normal: alle 24 Monate.
- Hoch: alle 12 Monate.

> **Wichtig:** Diese Zahlen sind ein Startvorschlag und kein Gesetz. Das Gesetz nennt keine Monate. Jede Kanzlei legt die Intervalle in ihrer eigenen Risikoanalyse fest.

> Hinweis: Wird die Risikogruppe gegen den Vorschlag gewählt, ist eine Begründung Pflicht.

## Mahnleiter

Fehlen Unterlagen zur Identifizierung, zählt das Programm die Tage seit der Erstanforderung.

### Stufen (Startvorschlag)

- Tag 14: Erinnerung.
- Tag 28: Androhung.
- Tag 42: Eskalation an einen Menschen, der über das weitere Vorgehen entscheidet.

### Was das Programm tut

- Es zeigt in „Aufgaben“, welche Stufe erreicht ist.
- Es protokolliert, wenn Sie einen Schritt erledigt haben.

### Was es nicht tut

- Es schreibt keine Schreiben und verschickt nichts. Das geschieht außerhalb des Programms.
- Es kündigt kein Mandat von selbst.

> **Wichtig:** Die Tage sind ein Vorschlag, kein Gesetz. Jede Kanzlei legt sie in ihrer Risikoanalyse fest.

## Sanktionslisten-Abgleich

Das Programm vergleicht die Namen Ihrer Mandanten und Personen mit der EU-Sanktionsliste.

### Liste in vier Schritten holen (geführter Download)

- 1. Prüfen: Die Seite „Sanktionen“ zeigt das Alter Ihrer Liste. Auf „Heute“ weist ein Hinweis darauf hin, wenn sie fehlt oder veraltet ist.
- 2. Herunterladen: Über den Link die Seite der EU-Kommission öffnen und die vollständige Liste als XML speichern. Das Programm ruft die Seite nicht selbst ab. Die Adresse ist ungeprüft; nehmen Sie nur die Datei der EU.
- 3. Laden: Die gespeicherte Datei im Programm wählen. Sie bleibt auf Ihrem Gerät und kann danach aus dem Downloadordner gelöscht werden.
- 4. Abgleichen: Alle Personen aktiver Mandate werden verglichen. Gelbe und rote Treffer klärt ein Mensch.
- Ist die Liste älter als 7 Tage, wiederholen Sie die Schritte 2 bis 4. Ein automatischer Abruf ist vorerst nicht vorgesehen.

### Ampel

- Grün: kein Treffer.
- Gelb: ähnlicher Name, möglicher Treffer. Ein Mensch klärt den Fall.
- Rot: sehr ähnlicher Name. Ein Mensch klärt den Fall sofort.

Startwerte: ab 85 % Namensähnlichkeit gelb, ab 90 % rot. Ein klar abweichendes Geburtsjahr entlastet einen Treffer.

### Treffer klären

Sie entscheiden: „ausgeschlossen“ (andere Person) oder „bestätigt“. Für „ausgeschlossen“ ist eine Begründung Pflicht.

> **Wichtig:** Bei Rot informieren Sie sofort den Geldwäschebeauftragten.

> Hinweis: Der Abgleich ist ein Hilfsmittel und keine Garantie. Schreibweisen und Listenformate können Treffer verfehlen.

## Jahresaudit

Das Jahresaudit ist ein geführter Ablauf in fünf Schritten (Bereich „Prüfung“ → „Audit“). Empfohlener Zeitraum: 1. bis 30. November (Startvorschlag, keine gesetzliche Frist).

### Die fünf Schritte

- 1. Prüfpunkte bestätigen: Regelwerk geprüft, Risikoanalyse der Kanzlei geprüft, Hochrisikoländer abgeglichen. Das hakt ein Mensch ab, das Programm kann es nicht prüfen.
- 2. Sanktionsliste aktuell und alle gelben/roten Treffer geklärt (siehe Thema „Sanktionsabgleich“).
- 3. Vier Ausnahmelisten auf null.
- 4. Stichtags-Export erstellen (Tabelle und Kennzahlen) und sicher ablegen, dann den Punkt abhaken.
- 5. Audit abschließen. Der Knopf ist gesperrt, bis die Schritte 1 bis 4 erledigt sind. Das Datum wird protokolliert; danach lassen sich die Prüfpunkte dieses Jahres nicht mehr ändern.

### Die vier Ausnahmelisten

- Aktive Mandate ohne Risikogruppe.
- Aktive Mandate ohne Identifizierung (Status „leer“).
- Aktive Mandate mit unvollständiger oder eskalierter Identifizierung.
- Aktive Mandate mit überfälliger Prüfung (Identifizierung vollständig, nächster Termin überschritten).

Alle vier Listen müssen leer sein. Über „vormerken“ springt das untere Rad zum Mandanten.

> Hinweis: Der Export enthält Mandantendaten. Ihre Kanzlei kann zusätzliche Prüfpunkte festlegen; die Liste der Prüfpunkte ist ein Startvorschlag, ihre rechtliche Grundlage ist ungeprüft.

## Aufbewahrung und Löschung

Nach dem Ende eines Mandats müssen Daten eine Zeit lang aufbewahrt werden.

- Startvorschlag: 5 Jahre nach dem Ende des Kalenderjahres, in dem das Mandat endete.
- Beispiel: Mandat endet 2026. Löschbar ab dem 1. Januar 2032.

Ab diesem Tag erscheint das Mandat in „Aufgaben“ als „Löschen“.

> **Wichtig:** Gelöscht wird nur durch einen Menschen. Das Programm löscht nichts von selbst.

> Hinweis: Das Protokoll bleibt auch nach dem Löschen eines Mandanten erhalten.

> Hinweis: Die Frist ist ein Startvorschlag. Ihre Kanzlei prüft, ob andere Aufbewahrungspflichten gelten.

## Import von Tabellendateien

Mandanten und Personen kommen als Tabellendateien (CSV, Trennzeichen Semikolon) ins Programm. Alternativ ruft das Programm sie über den DATEV-Worker ab (siehe unten).

### Spaltenköpfe Mandanten

- Mandantennummer;Name;Rechtsform;Aktiv;Identifizierungsstatus;LetztePruefung;Mandatsende;ErsteAnforderung;Risikogruppe;PEP;Begruendung

### Spaltenköpfe Personen

- Mandantennummer;Rolle;Name;Vorname;Geburtsdatum;Geburtsort;Staatsangehoerigkeit

Die Spaltenköpfe müssen genau so geschrieben sein.

### Datumsformate

Erlaubt sind TT.MM.JJJJ und JJJJ-MM-TT. Bei Geburtsdaten genügen auch Monat und Jahr oder nur das Jahr.

### Ablauf

- Datei wählen. Das Programm zeigt eine Vorschau, bevor etwas übernommen wird.
- Fehlerhafte Zeilen werden mit Grund angezeigt. Sie werden nie still verworfen.
- Mandanten, die in der Datei fehlen, werden markiert. Sie werden nie gelöscht.
- Was das Programm selbst pflegt (z. B. Risikogruppe, Prüfdaten, Protokoll), wird beim Import nicht überschrieben.

> **Wichtig:** Tabellendateien enthalten Mandantendaten. Legen Sie sie nicht in öffentliche Verzeichnisse.

### Abruf aus DATEV über den Worker

- Bereich „Daten“, Feld „Abruf aus DATEV“: Adresse des Workers (nur dieser Rechner, 127.0.0.1) und Schlüssel eintragen, „Speichern“, „Aus DATEV abrufen“. Der Schlüssel liegt nur im verschlüsselten Tresor, nie in einer Sicherungsdatei.
- Das Programm zeigt den Fortschritt, dann eine Vorschau (neu, geändert, in DATEV nicht mehr vorhanden). Erst „Übernehmen“ ändert Daten. Alles, was nicht abgerufen oder zugeordnet werden konnte, steht mit Grund in einer Liste; nichts wird still übernommen.
- Mandanten, die in DATEV nicht mehr vorkommen, werden nur markiert, nie gelöscht (Aufbewahrungsfristen). Bei einem unvollständigen Abruf wird nichts als fehlend markiert.
- Identifizierungsstatus und Datum der letzten Prüfung pflegt das Programm selbst und werden vom Abruf nie überschrieben.

> **Wichtig:** Der Worker existiert noch nicht. Die Schnittstelle ist ein Entwurf; der Abruf ist bisher nur gegen ein Testdouble mit erfundenen Daten geprüft. Bis dahin: Tabellendateien.

## Passwort und Sicherung

Beim ersten Start legen Sie Benutzer und Passwort fest. Die Daten liegen verschlüsselt im Browser dieses Geräts (Speicherbibliothek local-vault).

### Benutzer und Passwort ändern

- Bereich „Daten“, Seite „Benutzer, Passwort“: eigenes Passwort ändern, weitere Benutzer anlegen oder entfernen.
- Jeder Benutzer hat ein eigenes Passwort; alle öffnen dieselben Daten dieses Geräts. Zum Anlegen tragen Sie Ihr aktuelles Passwort ein.

### Sicherungsdatei

- Erstellen: Das Programm speichert alle Daten in einer verschlüsselten Datei.
- Einspielen: Mit der Datei und dem Passwort stellen Sie den Stand wieder her.
- Sichern Sie regelmäßig, z. B. nach jedem Audit und nach größeren Importen.

> **Wichtig:** Passwort vergessen heißt: Die Daten sind unwiederbringlich weg. Es gibt keine Hintertür.

> **Wichtig:** Die Sicherungsdatei gehört nicht in ein öffentliches Verzeichnis und nicht in ein öffentliches Repository.

> Hinweis: Löschen Sie die Browserdaten dieses Geräts, sind die Daten ohne Sicherung verloren.

## Datenschutz

- Alle Daten bleiben lokal auf diesem Gerät.
- Das Programm hat kein Tracking und sendet nichts ins Netz.
- Verdachtsmeldungen gehören nicht ins Programm. Tragen Sie höchstens einen Verweis (z. B. ein Aktenzeichen) ein.

> **Wichtig:** Es gilt das Verbot der Informationsweitergabe (Tipping-off): Betroffene dürfen nicht erfahren, dass eine Meldung geprüft oder erstattet wird.

> Hinweis: Eine lokale Datei kann Zugriffsrechte nicht erzwingen. Jeder mit Zugang zum Gerät und Passwort sieht alles.

## Bekannte Grenzen

Das Programm ist ein Werkzeug im Aufbau. Bitte beachten Sie:

- Rechtliche Aussagen in den Regeln sind noch nicht geprüft. Prüfen Sie sie vor dem Einsatz.
- Alle Zahlen (Monate, Tage, Fristen, Schwellwerte) sind Vorschläge, kein Gesetz.
- Das Format der EU-Sanktionsliste wurde noch nicht gegen eine echte Datei geprüft.
- Die Schwellwerte des Namensabgleichs sind nicht an echten Listen getestet.
- Es gibt keinen Direktabruf aus der Buchhaltungssoftware. Daten kommen über Tabellendateien.
- Eine einfache, nicht eingetragene GbR wird nur mit Vorbehalt wie eine Gesellschaft (Typ C) behandelt.

> Hinweis: Im Zweifel gilt: Fragen Sie Ihren Geldwäschebeauftragten oder die Kammer.

## Begriffe

- Risikoklasse: Einstufung des Mandanten als niedrig, normal oder hoch. Sie bestimmt, wie oft geprüft wird.
- Prüftyp A, B, C: Art der Prüfung. A: natürliche Person oder nicht eingetragener Einzelunternehmer. B: eingetragener Kaufmann. C: Gesellschaft, Verein oder Stiftung.
- Identifizierung: Feststellen, wer der Mandant ist, anhand von Ausweis oder Registerauszug.
- Wirtschaftlich Berechtigter: Person, die hinter einer Gesellschaft steht und sie kontrolliert oder von ihr profitiert.
- PEP: politisch exponierte Person, z. B. Amtsträger. Gilt immer als hohes Risiko.
- Ausnahmeliste: Liste der Fälle, die im Jahresaudit nicht in Ordnung sind.
- Mahnleiter: Stufen, in denen fehlende Unterlagen angemahnt werden.
- Stichtag: Datum, zu dem ein Stand festgehalten wird, z. B. beim Audit-Export.
- Geldwäschebeauftragter: Person in der Kanzlei, die für die Geldwäsche-Pflichten zuständig ist und bei Treffern informiert wird.
