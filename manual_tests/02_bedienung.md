# 02 Bedienung

Alle Daten sind erfunden. Beispiel-CSV: siehe Hilfe → „Import“ (Spaltenköpfe).

## MT-02: Import mit Vorschau

1. Bereich „Daten“ öffnen (Rad drehen, oberes Rad auf die Seite „Import, Sicherung“ tippen).
2. Eine Mandantendatei mit zwei Zeilen und einer fehlerhaften Rechtsform wählen.
3. **Erwartet:** Vorschau mit „Neue Mandanten: 2“, darüber „1 Zeilen abgelehnt“ mit Zeilennummer und Grund. „Übernehmen“ übernimmt; die abgelehnte Zeile taucht nirgends still auf oder fehlt unbemerkt.

## MT-03: Aufgaben

1. Mandanten mit Status „leer“ und einen mit zu alter letzter Prüfung importieren.
2. Bereich „Heute“ öffnen.
3. **Erwartet:** Aufgaben „Risikogruppe wählen“, „Prüfung überfällig“ mit Dringlichkeitspunkten; Text nennt „prüfen“, nie „muss gekündigt werden“.

## MT-04: Mandant bearbeiten

1. Mandanten öffnen, Risikogruppe wählen, speichern; „Erstanforderung versendet“ drücken.
2. **Erwartet:** Meldung „gespeichert“; Protokoll des Mandanten zeigt beide Schritte. PEP anhaken → Risiko „hoch“.

## MT-05: Audit

1. Bereich „Prüfung“ → „Audit“.
2. **Erwartet:** Vier Listen; „Audit abschließen“ ist gesperrt, solange eine Liste nicht leer oder ein Treffer offen ist. „Stichtags-Export“ lädt eine Tabelle herunter.

## MT-06: Sicherung

1. Passwort eintragen, „Sicherung erstellen“.
2. Datei in einem Editor öffnen.
3. **Erwartet:** Nur Chiffre-Text, keine Namen lesbar. Einspielen mit falschem Passwort scheitert mit Meldung; mit richtigem stellt es den Stand wieder her.

## MT-07: Sanktionsabgleich

1. Eine kleine erfundene Listendatei (XML) laden, Person mit ähnlichem Namen anlegen, „abgleichen“.
2. **Erwartet:** Gelber/roter Treffer; „Kein Treffer“ ohne Begründung wird abgelehnt; bei rot der Hinweis auf den Geldwäschebeauftragten.

## MT-08: Hilfe

1. Bereich „Hilfe“, in der Suche „Mahnleiter“ eingeben.
2. **Erwartet:** Thema „Mahnung“ erscheint mit den Tagen 14/28/42 als Startvorschlag.

## MT-09: Gesten (nur am Gerät)

Wischen zur Nachbarseite, Zurückgeste, Sperren-Knopf (Mitte). Das kann nur ein Mensch am Gerät prüfen.
