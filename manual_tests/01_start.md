# 01 Start

## MT-01: Anwendung startet und legt den Tresor an

**Vorbedingungen:** `dist/index.html` wurde mit `npm run build` erzeugt. Ein frisches Browserprofil (oder eine Privatsitzung).

**Schritte:**

1. Doppelklick auf `dist/index.html`.
2. Benutzernamen und zweimal dasselbe Passwort eingeben, „Einrichten“.
3. Oben rechts „Speicher: gespeichert“ abwarten.
4. Seite neu laden, Benutzer und Passwort eingeben, „Anmelden“.

**Erwartet:**

- Beim ersten Start die Einrichten-Maske mit dem Hinweis „Ohne das Passwort sind die Daten unwiederbringlich verloren“.
- Danach die Räder (Heute, Mandanten, Prüfung, Daten, Hilfe). Nach dem Neuladen fragt das Programm nach dem Passwort; ein falsches wird mit „Benutzer oder Passwort falsch“ abgelehnt.
- Es erscheint keine Fehlermeldung. Es werden keine Daten ins Netz gesendet.
