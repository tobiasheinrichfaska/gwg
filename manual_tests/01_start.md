# 01 Start

## MT-01: Anwendung startet

**Vorbedingungen:** `dist/index.html` wurde mit `npm run build` erzeugt. Der Browser hat für diese Datei noch nie einen Tresor angelegt (neues Browserprofil oder privates Fenster; ein privates Fenster vergisst alles beim Schließen).

**Schritte:**

1. Doppelklick auf `dist/index.html`.
2. Auf die Seite schauen.
3. Die Browserkonsole öffnen (F12, Reiter „Konsole“) und die Seite neu laden.

**Erwartet:**

- Kurz „Die Daten werden geöffnet …“, dann die Navigation mit den Bereichen „Mandanten“, „Klären“, „Pflege“, „System“ (zwei gekoppelte Zahnräder).
- Nicht offensichtlich: Fast alle Seiten sind Platzhalter und sagen „Noch nicht gebaut“. Das ist derzeit richtig und kein Fehler. Nur „System › Einstellungen / Info“ zeigt Inhalt.
- Die Browserkonsole zeigt keine Fehler (keine roten Einträge).
- Es erscheint keine Fehlermeldung. Es werden keine Daten ins Netz gesendet (Reiter „Netzwerk“: außer der Seite selbst keine Anfragen).
- Alle sichtbaren Texte sind deutsch.

**Hinweis:** Beim Öffnen per Doppelklick (`file://`) können Browser den Tresor (IndexedDB, Web Crypto) einschränken. Zeigt die Seite „Daten nicht geöffnet“, ist das ein Befund für den Bericht (Browser und Adresse notieren), kein Bedienfehler. Den Test dann zusätzlich über `npm run preview` (Adresse `http://localhost:5178`) wiederholen.
