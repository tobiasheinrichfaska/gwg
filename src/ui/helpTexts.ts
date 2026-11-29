import {
  DUNNING_STEPS,
  RETENTION_YEARS,
  REVIEW_INTERVAL_MONTHS,
  SANCTION_THRESHOLDS,
} from '../logic/index.ts';
import { SANCTION_LIST_MAX_AGE_DAYS } from '../logic/sanctionList.ts';

/** In-app help as data (German). Numbers come from the config, so help and rules never drift. */
export type HelpBlock = { kind: 'p' | 'h' | 'li' | 'note' | 'warn'; text: string };

export interface HelpTopic {
  id: string;
  title: string;
  blocks: HelpBlock[];
}

const p = (text: string): HelpBlock => ({ kind: 'p', text });
const h = (text: string): HelpBlock => ({ kind: 'h', text });
const li = (text: string): HelpBlock => ({ kind: 'li', text });
const note = (text: string): HelpBlock => ({ kind: 'note', text });
const warn = (text: string): HelpBlock => ({ kind: 'warn', text });

const [stepRemind, stepThreat, stepEscalate] = DUNNING_STEPS;
const pct = (x: number): string => `${Math.round(x * 100)} %`;
const possible = pct(SANCTION_THRESHOLDS.possible);
const strong = pct(SANCTION_THRESHOLDS.strong);
const listAge = `${SANCTION_LIST_MAX_AGE_DAYS} Tage`;

export const HELP_TOPICS: HelpTopic[] = [
  {
    id: 'start',
    title: 'Was das Programm tut',
    blocks: [
      p('Dieses Programm hilft Ihrer Kanzlei bei den Pflichten nach dem Geldwäschegesetz (GwG).'),
      h('Was es tut'),
      li('Es merkt sich pro Mandant Risikoklasse, Identifizierungsstatus und Prüftermine.'),
      li('Es erinnert an fällige Prüfungen und fehlende Unterlagen.'),
      li('Es gleicht Namen mit der Sanktionsliste ab und zeigt eine Ampel.'),
      li('Es führt die Ausnahmelisten für das Jahresaudit und die Löschfristen.'),
      li('Es protokolliert jede Änderung mit Datum.'),
      h('Was es nicht tut'),
      li('Es entscheidet nichts rechtlich.'),
      li('Es schreibt keine Briefe und verschickt nichts.'),
      li('Es ruft keine Daten aus dem Internet ab.'),
      warn(
        'Ein Mensch prüft jeden Fall und zeichnet ihn ab. Das Programm ist nur ein Hilfsmittel.',
      ),
      note(
        'Das Programm läuft komplett auf diesem Gerät, auch ohne Internet. Es sendet keine Daten ins Netz.',
      ),
    ],
  },
  {
    id: 'ablauf',
    title: 'Typischer Ablauf',
    blocks: [
      p('So kann ein Jahr mit dem Programm aussehen.'),
      h('Täglich oder wöchentlich'),
      li('1. Bildschirm „Aufgaben“ öffnen und die roten Einträge zuerst bearbeiten.'),
      li('2. Erledigtes im Mandanten eintragen (Status, Prüfung erfasst).'),
      li('3. Neue Mandate: Risikogruppe wählen und Erstanforderung eintragen.'),
      h('Monatlich'),
      li('4. Neue Tabellendatei aus Ihrer Buchhaltungssoftware importieren (Vorschau prüfen).'),
      li('5. Aktuelle Sanktionsliste laden und abgleichen. Treffer klären.'),
      h('Jährlich'),
      li('6. Im November das Jahresaudit durchführen: Ausnahmelisten leeren, Audit abschließen.'),
      li('7. Mandate prüfen, deren Aufbewahrungsfrist abgelaufen ist (Löschung).'),
      li('8. Sicherungsdatei erstellen und sicher ablegen.'),
    ],
  },
  {
    id: 'aufgaben',
    title: 'Bildschirm „Aufgaben“',
    blocks: [
      p('Hier steht, was heute zu tun ist. Die dringendsten Einträge stehen oben.'),
      h('Arten von Aufgaben'),
      li('Überfällig: Die Prüfung hätte schon stattfinden müssen.'),
      li('Bald fällig: Die Prüfung steht demnächst an.'),
      li('Mahnen: Unterlagen fehlen und die nächste Mahnstufe ist erreicht.'),
      li(
        'Eskalieren: Die letzte Mahnstufe ist erreicht. Ein Mensch entscheidet, wie es weitergeht.',
      ),
      li(
        'Kündigen prüfen: Die Identifizierung fehlt trotz Eskalation. Prüfen Sie, ob das Mandat endet.',
      ),
      li('Löschen: Die Aufbewahrungsfrist ist abgelaufen. Daten dürfen gelöscht werden.'),
      li('Klassifizieren: Der Mandant hat noch keine Risikogruppe.'),
      li('Sanktion klären: Ein Namensabgleich hat einen gelben oder roten Treffer.'),
      h('Schweregrade'),
      li('Rot: sofort bearbeiten (überfällig, Eskalation, roter Sanktionstreffer).'),
      li('Gelb: bald bearbeiten (bald fällig, Mahnung, gelber Treffer).'),
      li('Grau: Hinweis ohne Frist (z. B. löschbar, noch nicht klassifiziert).'),
      note('Die genaue Einstufung der Einträge kann je nach Programmstand abweichen.'),
    ],
  },
  {
    id: 'mandanten',
    title: 'Mandanten bearbeiten',
    blocks: [
      h('Liste, Suche, Filter'),
      p(
        'Die Liste zeigt alle Mandate. Mit der Suche finden Sie Name oder Mandantennummer. Filter engen die Liste ein, z. B. nach Status oder Risikoklasse.',
      ),
      h('Mandant öffnen'),
      p(
        'Ein Klick auf eine Zeile öffnet den Mandanten mit Status, Fristen, Personen und Protokoll.',
      ),
      h('Was Sie dort tun können'),
      li('Status setzen: z. B. unvollständig, vollständig, Eskalation, gekündigt.'),
      li(
        'Erstanforderung eintragen: Datum, an dem Sie die Unterlagen erstmals angefordert haben. Ab dann läuft die Mahnleiter.',
      ),
      li(
        'Prüfung erfasst: Datum der letzten Prüfung. Daraus berechnet das Programm den nächsten Termin.',
      ),
      li(
        'Risikogruppe wählen: Das Programm macht einen Vorschlag. Weichen Sie ab, müssen Sie eine Begründung eintragen.',
      ),
      li('Mandat beenden: Enddatum eintragen. Damit beginnt die Aufbewahrungsfrist.'),
      li('Personen: wirtschaftlich Berechtigte, Gesellschafter und Vertreter erfassen.'),
      warn(
        'Politisch exponierte Personen (PEP) gelten immer als hohes Risiko. Die Gruppe lässt sich dann nicht niedriger setzen.',
      ),
    ],
  },
  {
    id: 'risiko',
    title: 'Risikoklassen und Gruppen',
    blocks: [
      p(
        'Jeder Mandant bekommt eine Risikoklasse: niedrig, normal oder hoch. Sie ergibt sich aus der Risikogruppe.',
      ),
      p(
        'Gruppen sind Beispiele wie „Bargeldintensive Betriebe“ oder „Freiberufler“. Ihre Kanzlei kann die Gruppen anpassen.',
      ),
      h('Prüfintervalle (Startvorschlag)'),
      li(`Niedrig: alle ${REVIEW_INTERVAL_MONTHS.niedrig} Monate.`),
      li(`Normal: alle ${REVIEW_INTERVAL_MONTHS.normal} Monate.`),
      li(`Hoch: alle ${REVIEW_INTERVAL_MONTHS.hoch} Monate.`),
      warn(
        'Diese Zahlen sind ein Startvorschlag und kein Gesetz. Das Gesetz nennt keine Monate. Jede Kanzlei legt die Intervalle in ihrer eigenen Risikoanalyse fest.',
      ),
      note('Wird die Risikogruppe gegen den Vorschlag gewählt, ist eine Begründung Pflicht.'),
    ],
  },
  {
    id: 'mahnung',
    title: 'Mahnleiter',
    blocks: [
      p(
        'Fehlen Unterlagen zur Identifizierung, zählt das Programm die Tage seit der Erstanforderung.',
      ),
      h('Stufen (Startvorschlag)'),
      li(`Tag ${stepRemind.day}: Erinnerung.`),
      li(`Tag ${stepThreat.day}: Androhung.`),
      li(
        `Tag ${stepEscalate.day}: Eskalation an einen Menschen, der über das weitere Vorgehen entscheidet.`,
      ),
      h('Was das Programm tut'),
      li('Es zeigt in „Aufgaben“, welche Stufe erreicht ist.'),
      li('Es protokolliert, wenn Sie einen Schritt erledigt haben.'),
      h('Was es nicht tut'),
      li(
        'Es schreibt keine Schreiben und verschickt nichts. Das geschieht außerhalb des Programms.',
      ),
      li('Es kündigt kein Mandat von selbst.'),
      warn(
        'Die Tage sind ein Vorschlag, kein Gesetz. Jede Kanzlei legt sie in ihrer Risikoanalyse fest.',
      ),
    ],
  },
  {
    id: 'sanktionen',
    title: 'Sanktionslisten-Abgleich',
    blocks: [
      p(
        'Das Programm vergleicht die Namen Ihrer Mandanten und Personen mit der EU-Sanktionsliste.',
      ),
      h('Liste in vier Schritten holen (geführter Download)'),
      li(
        '1. Prüfen: Die Seite „Sanktionen“ zeigt das Alter Ihrer Liste. Auf „Heute“ weist ein Hinweis darauf hin, wenn sie fehlt oder veraltet ist.',
      ),
      li(
        '2. Herunterladen: Über den Link die Seite der EU-Kommission öffnen und die vollständige Liste als XML speichern. Das Programm ruft die Seite nicht selbst ab. Die Adresse ist ungeprüft; nehmen Sie nur die Datei der EU.',
      ),
      li(
        '3. Laden: Die gespeicherte Datei im Programm wählen. Sie bleibt auf Ihrem Gerät und kann danach aus dem Downloadordner gelöscht werden.',
      ),
      li(
        '4. Abgleichen: Alle Personen aktiver Mandate werden verglichen. Gelbe und rote Treffer klärt ein Mensch.',
      ),
      li(
        `Ist die Liste älter als ${listAge}, wiederholen Sie die Schritte 2 bis 4. Ein automatischer Abruf ist vorerst nicht vorgesehen.`,
      ),
      h('Ampel'),
      li('Grün: kein Treffer.'),
      li('Gelb: ähnlicher Name, möglicher Treffer. Ein Mensch klärt den Fall.'),
      li('Rot: sehr ähnlicher Name. Ein Mensch klärt den Fall sofort.'),
      p(
        `Startwerte: ab ${possible} Namensähnlichkeit gelb, ab ${strong} rot. Ein klar abweichendes Geburtsjahr entlastet einen Treffer.`,
      ),
      h('Treffer klären'),
      p(
        'Sie entscheiden: „ausgeschlossen“ (andere Person) oder „bestätigt“. Für „ausgeschlossen“ ist eine Begründung Pflicht.',
      ),
      warn('Bei Rot informieren Sie sofort den Geldwäschebeauftragten.'),
      note(
        'Der Abgleich ist ein Hilfsmittel und keine Garantie. Schreibweisen und Listenformate können Treffer verfehlen.',
      ),
    ],
  },
  {
    id: 'audit',
    title: 'Jahresaudit',
    blocks: [
      p(
        'Das Jahresaudit ist ein geführter Ablauf in fünf Schritten (Bereich „Prüfung“ → „Audit“). Empfohlener Zeitraum: 1. bis 30. November (Startvorschlag, keine gesetzliche Frist).',
      ),
      h('Die fünf Schritte'),
      li(
        '1. Prüfpunkte bestätigen: Regelwerk geprüft, Risikoanalyse der Kanzlei geprüft, Hochrisikoländer abgeglichen. Das hakt ein Mensch ab, das Programm kann es nicht prüfen.',
      ),
      li(
        '2. Sanktionsliste aktuell und alle gelben/roten Treffer geklärt (siehe Thema „Sanktionsabgleich“).',
      ),
      li('3. Vier Ausnahmelisten auf null.'),
      li(
        '4. Stichtags-Export erstellen (Tabelle und Kennzahlen) und sicher ablegen, dann den Punkt abhaken.',
      ),
      li(
        '5. Audit abschließen. Der Knopf ist gesperrt, bis die Schritte 1 bis 4 erledigt sind. Das Datum wird protokolliert; danach lassen sich die Prüfpunkte dieses Jahres nicht mehr ändern.',
      ),
      h('Die vier Ausnahmelisten'),
      li('Aktive Mandate ohne Risikogruppe.'),
      li('Aktive Mandate ohne Identifizierung (Status „leer“).'),
      li('Aktive Mandate mit unvollständiger oder eskalierter Identifizierung.'),
      li(
        'Aktive Mandate mit überfälliger Prüfung (Identifizierung vollständig, nächster Termin überschritten).',
      ),
      p(
        'Alle vier Listen müssen leer sein. Über „vormerken“ springt das untere Rad zum Mandanten.',
      ),
      note(
        'Der Export enthält Mandantendaten. Ihre Kanzlei kann zusätzliche Prüfpunkte festlegen; die Liste der Prüfpunkte ist ein Startvorschlag, ihre rechtliche Grundlage ist ungeprüft.',
      ),
    ],
  },
  {
    id: 'loeschung',
    title: 'Aufbewahrung und Löschung',
    blocks: [
      p('Nach dem Ende eines Mandats müssen Daten eine Zeit lang aufbewahrt werden.'),
      li(
        `Startvorschlag: ${RETENTION_YEARS} Jahre nach dem Ende des Kalenderjahres, in dem das Mandat endete.`,
      ),
      li(`Beispiel: Mandat endet 2026. Löschbar ab dem 1. Januar ${2026 + RETENTION_YEARS + 1}.`),
      p('Ab diesem Tag erscheint das Mandat in „Aufgaben“ als „Löschen“.'),
      warn('Gelöscht wird nur durch einen Menschen. Das Programm löscht nichts von selbst.'),
      note('Das Protokoll bleibt auch nach dem Löschen eines Mandanten erhalten.'),
      note(
        'Die Frist ist ein Startvorschlag. Ihre Kanzlei prüft, ob andere Aufbewahrungspflichten gelten.',
      ),
    ],
  },
  {
    id: 'import',
    title: 'Import von Tabellendateien',
    blocks: [
      p(
        'Mandanten und Personen kommen als Tabellendateien (CSV, Trennzeichen Semikolon) ins Programm. Alternativ ruft das Programm sie über den DATEV-Worker ab (siehe unten).',
      ),
      h('Spaltenköpfe Mandanten'),
      li(
        'Mandantennummer;Name;Rechtsform;Aktiv;Identifizierungsstatus;LetztePruefung;Mandatsende;ErsteAnforderung;Risikogruppe;PEP;Begruendung',
      ),
      h('Spaltenköpfe Personen'),
      li('Mandantennummer;Rolle;Name;Vorname;Geburtsdatum;Geburtsort;Staatsangehoerigkeit'),
      p('Die Spaltenköpfe müssen genau so geschrieben sein.'),
      h('Datumsformate'),
      p(
        'Erlaubt sind TT.MM.JJJJ und JJJJ-MM-TT. Bei Geburtsdaten genügen auch Monat und Jahr oder nur das Jahr.',
      ),
      h('Ablauf'),
      li('Datei wählen. Das Programm zeigt eine Vorschau, bevor etwas übernommen wird.'),
      li('Fehlerhafte Zeilen werden mit Grund angezeigt. Sie werden nie still verworfen.'),
      li('Mandanten, die in der Datei fehlen, werden markiert. Sie werden nie gelöscht.'),
      li(
        'Was das Programm selbst pflegt (z. B. Risikogruppe, Prüfdaten, Protokoll), wird beim Import nicht überschrieben.',
      ),
      warn(
        'Tabellendateien enthalten Mandantendaten. Legen Sie sie nicht in öffentliche Verzeichnisse.',
      ),
      h('Abruf aus DATEV über den Worker'),
      li(
        'Bereich „Daten“, Feld „Abruf aus DATEV“: Adresse des Workers (nur dieser Rechner, 127.0.0.1) und Schlüssel eintragen, „Speichern“, „Aus DATEV abrufen“. Der Schlüssel liegt nur im verschlüsselten Tresor, nie in einer Sicherungsdatei.',
      ),
      li(
        'Das Programm zeigt den Fortschritt, dann eine Vorschau (neu, geändert, in DATEV nicht mehr vorhanden). Erst „Übernehmen“ ändert Daten. Alles, was nicht abgerufen oder zugeordnet werden konnte, steht mit Grund in einer Liste; nichts wird still übernommen.',
      ),
      li(
        'Mandanten, die in DATEV nicht mehr vorkommen, werden nur markiert, nie gelöscht (Aufbewahrungsfristen). Bei einem unvollständigen Abruf wird nichts als fehlend markiert.',
      ),
      li(
        'Identifizierungsstatus und Datum der letzten Prüfung pflegt das Programm selbst und werden vom Abruf nie überschrieben.',
      ),
      warn(
        'Der Worker existiert noch nicht. Die Schnittstelle ist ein Entwurf; der Abruf ist bisher nur gegen ein Testdouble mit erfundenen Daten geprüft. Bis dahin: Tabellendateien.',
      ),
    ],
  },
  {
    id: 'sicherung',
    title: 'Passwort und Sicherung',
    blocks: [
      p(
        'Beim ersten Start legen Sie Benutzer und Passwort fest. Die Daten liegen verschlüsselt im Browser dieses Geräts (Speicherbibliothek local-vault).',
      ),
      h('Benutzer und Passwort ändern'),
      li(
        'Bereich „Daten“, Seite „Benutzer, Passwort“: eigenes Passwort ändern, weitere Benutzer anlegen oder entfernen.',
      ),
      li(
        'Jeder Benutzer hat ein eigenes Passwort; alle öffnen dieselben Daten dieses Geräts. Zum Anlegen tragen Sie Ihr aktuelles Passwort ein.',
      ),
      h('Sicherungsdatei'),
      li('Erstellen: Das Programm speichert alle Daten in einer verschlüsselten Datei.'),
      li('Einspielen: Mit der Datei und dem Passwort stellen Sie den Stand wieder her.'),
      li('Sichern Sie regelmäßig, z. B. nach jedem Audit und nach größeren Importen.'),
      warn(
        'Passwort vergessen heißt: Die Daten sind unwiederbringlich weg. Es gibt keine Hintertür.',
      ),
      warn(
        'Die Sicherungsdatei gehört nicht in ein öffentliches Verzeichnis und nicht in ein öffentliches Repository.',
      ),
      note('Löschen Sie die Browserdaten dieses Geräts, sind die Daten ohne Sicherung verloren.'),
    ],
  },
  {
    id: 'datenschutz',
    title: 'Datenschutz',
    blocks: [
      li('Alle Daten bleiben lokal auf diesem Gerät.'),
      li('Das Programm hat kein Tracking und sendet nichts ins Netz.'),
      li(
        'Verdachtsmeldungen gehören nicht ins Programm. Tragen Sie höchstens einen Verweis (z. B. ein Aktenzeichen) ein.',
      ),
      warn(
        'Es gilt das Verbot der Informationsweitergabe (Tipping-off): Betroffene dürfen nicht erfahren, dass eine Meldung geprüft oder erstattet wird.',
      ),
      note(
        'Eine lokale Datei kann Zugriffsrechte nicht erzwingen. Jeder mit Zugang zum Gerät und Passwort sieht alles.',
      ),
    ],
  },
  {
    id: 'grenzen',
    title: 'Bekannte Grenzen',
    blocks: [
      p('Das Programm ist ein Werkzeug im Aufbau. Bitte beachten Sie:'),
      li(
        'Rechtliche Aussagen in den Regeln sind noch nicht geprüft. Prüfen Sie sie vor dem Einsatz.',
      ),
      li('Alle Zahlen (Monate, Tage, Fristen, Schwellwerte) sind Vorschläge, kein Gesetz.'),
      li('Das Format der EU-Sanktionsliste wurde noch nicht gegen eine echte Datei geprüft.'),
      li('Die Schwellwerte des Namensabgleichs sind nicht an echten Listen getestet.'),
      li(
        'Es gibt keinen Direktabruf aus der Buchhaltungssoftware. Daten kommen über Tabellendateien.',
      ),
      li(
        'Eine einfache, nicht eingetragene GbR wird nur mit Vorbehalt wie eine Gesellschaft (Typ C) behandelt.',
      ),
      note('Im Zweifel gilt: Fragen Sie Ihren Geldwäschebeauftragten oder die Kammer.'),
    ],
  },
  {
    id: 'begriffe',
    title: 'Begriffe',
    blocks: [
      li(
        'Risikoklasse: Einstufung des Mandanten als niedrig, normal oder hoch. Sie bestimmt, wie oft geprüft wird.',
      ),
      li(
        'Prüftyp A, B, C: Art der Prüfung. A: natürliche Person oder nicht eingetragener Einzelunternehmer. B: eingetragener Kaufmann. C: Gesellschaft, Verein oder Stiftung.',
      ),
      li(
        'Identifizierung: Feststellen, wer der Mandant ist, anhand von Ausweis oder Registerauszug.',
      ),
      li(
        'Wirtschaftlich Berechtigter: Person, die hinter einer Gesellschaft steht und sie kontrolliert oder von ihr profitiert.',
      ),
      li('PEP: politisch exponierte Person, z. B. Amtsträger. Gilt immer als hohes Risiko.'),
      li('Ausnahmeliste: Liste der Fälle, die im Jahresaudit nicht in Ordnung sind.'),
      li('Mahnleiter: Stufen, in denen fehlende Unterlagen angemahnt werden.'),
      li('Stichtag: Datum, zu dem ein Stand festgehalten wird, z. B. beim Audit-Export.'),
      li(
        'Geldwäschebeauftragter: Person in der Kanzlei, die für die Geldwäsche-Pflichten zuständig ist und bei Treffern informiert wird.',
      ),
    ],
  },
];

const fold = (s: string): string =>
  s.normalize('NFD').replace(/\p{M}/gu, '').replace(/ß/g, 'ss').toLowerCase();

/** Topics containing every word of the query (case- and diacritics-insensitive). */
export function searchHelp(query: string): HelpTopic[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  return HELP_TOPICS.filter((t) => {
    const hay = fold([t.title, ...t.blocks.map((b) => b.text)].join('\n'));
    return words.every((w) => hay.includes(w));
  });
}

/** The same content as Markdown (docs/hilfe.md). */
export function helpToMarkdown(): string {
  const out: string[] = [
    '# Hilfe',
    '',
    '_Erzeugt aus `src/ui/helpTexts.ts`. Nicht von Hand ändern._',
    '',
  ];
  for (const t of HELP_TOPICS) {
    out.push(`## ${t.title}`, '');
    let inList = false;
    for (const b of t.blocks) {
      if (b.kind !== 'li' && inList) {
        out.push('');
        inList = false;
      }
      if (b.kind === 'li') {
        out.push(`- ${b.text}`);
        inList = true;
      } else if (b.kind === 'h') out.push(`### ${b.text}`, '');
      else if (b.kind === 'note') out.push(`> Hinweis: ${b.text}`, '');
      else if (b.kind === 'warn') out.push(`> **Wichtig:** ${b.text}`, '');
      else out.push(b.text, '');
    }
    if (inList) out.push('');
  }
  return out.join('\n');
}
