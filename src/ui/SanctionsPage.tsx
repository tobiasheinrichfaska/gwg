import { useState } from 'react';
import {
  decideCheck,
  listAgeDays,
  listIsStale,
  openChecks,
  parseSanctionList,
  screenAll,
  SANCTION_LIST_MAX_AGE_DAYS,
  SANCTION_LIST_SOURCE,
  type SanctionCheck,
} from '../logic/index.ts';
import { Msg, Page, box, btn, fmtDate, inp } from './common.tsx';
import { nowIso, useStore } from './store.tsx';

const COLOR = { gruen: '#1b6e2d', gelb: '#9a6b00', rot: '#b00020' } as const;

export function SanctionsPage() {
  const { data, today, index, setIndex, replace } = useStore();
  const [msg, setMsg] = useState<{ error?: string; ok?: string }>({});
  const [busy, setBusy] = useState(false);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const open = openChecks(data.sanctionChecks);
  const key = (c: SanctionCheck) => `${c.personId}|${c.entryId ?? ''}`;
  const personName = (id: string) => {
    const p = data.persons.find((x) => x.id === id);
    return p ? `${p.firstName} ${p.lastName} (Mandant ${p.mandateId})` : id;
  };

  const load = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    const r = parseSanctionList(await file.text());
    setBusy(false);
    if (!r.ok) return setMsg({ error: r.reason });
    const err = await setIndex(r.value);
    setMsg(err ? { error: err } : { ok: `Liste geladen: ${r.value.entries.length} Einträge.` });
  };
  const screen = () => {
    if (!index) return;
    setBusy(true);
    setTimeout(() => {
      const activeIds = new Set(data.mandates.filter((m) => m.active).map((m) => m.id));
      const persons = data.persons.filter((p) => activeIds.has(p.mandateId));
      const fresh = screenAll(persons, index, today);
      // Keep earlier human decisions for the same person/entry pair.
      const old = new Map(data.sanctionChecks.map((c) => [key(c), c]));
      const merged = fresh.map((c) => {
        const o = old.get(key(c));
        return o && o.decision !== 'offen' && c.result !== 'gruen'
          ? { ...o, checkedOn: today, listDate: c.listDate }
          : c;
      });
      const rest = data.sanctionChecks.filter((c) => !persons.some((p) => p.id === c.personId));
      const n = merged.filter((c) => c.result !== 'gruen').length;
      replace({
        ...data,
        sanctionChecks: [...rest, ...merged],
        log: [
          ...data.log,
          {
            at: nowIso(),
            mandateId: null,
            kind: 'sanction',
            text: `Abgleich: ${persons.length} Personen, ${n} Treffer`,
          },
        ],
      });
      setBusy(false);
      setMsg({ ok: `${persons.length} Personen geprüft, ${n} Treffer zu klären.` });
    }, 20);
  };
  const decide = (c: SanctionCheck, d: 'ausgeschlossen' | 'bestaetigt') => {
    const r = decideCheck(c, d, reasons[key(c)] ?? '');
    if (!r.ok) return setMsg({ error: r.reason });
    const log = {
      at: nowIso(),
      mandateId: data.persons.find((p) => p.id === c.personId)?.mandateId ?? null,
      kind: 'sanction',
      text: `Treffer ${d}`,
    };
    replace({
      ...data,
      sanctionChecks: data.sanctionChecks.map((x) => (key(x) === key(c) ? r.value : x)),
      log: [...data.log, log],
    });
    setMsg({ ok: 'Entscheidung gespeichert.' });
  };

  return (
    <Page title="Sanktionsabgleich">
      <GuidedDownload
        index={index}
        today={today}
        busy={busy}
        onFile={(f) => void load(f)}
        onScreen={screen}
        personCount={
          data.persons.filter((p) => data.mandates.some((m) => m.active && m.id === p.mandateId))
            .length
        }
        checkedToday={data.sanctionChecks.some((c) => c.checkedOn === today)}
      />
      <Msg error={msg.error} ok={msg.ok} />
      <h2 style={{ fontSize: '1.1rem' }}>Offene Treffer ({open.length})</h2>
      {open.length === 0 && <p>Keine offenen Treffer.</p>}
      {open.map((c) => (
        <div key={key(c)} style={{ ...box, borderColor: COLOR[c.result] }}>
          <strong style={{ color: COLOR[c.result] }}>{c.result.toUpperCase()}</strong>{' '}
          {personName(c.personId)}
          <br />
          Listeneintrag: {c.entryName} (Ähnlichkeit {Math.round(c.similarity * 100)} %)
          {c.result === 'rot' && (
            <p>
              <strong>Geldwäschebeauftragten sofort informieren.</strong>
            </p>
          )}
          <br />
          <input
            style={{ ...inp, width: '22rem' }}
            placeholder="Begründung (Pflicht bei „ausgeschlossen“)"
            value={reasons[key(c)] ?? ''}
            onChange={(e) => setReasons({ ...reasons, [key(c)]: e.target.value })}
          />
          <button style={btn} onClick={() => decide(c, 'ausgeschlossen')}>
            Kein Treffer (nicht dieselbe Person)
          </button>
          <button style={btn} onClick={() => decide(c, 'bestaetigt')}>
            Treffer bestätigt
          </button>
        </div>
      ))}
      <details>
        <summary>
          Entschiedene Treffer (
          {data.sanctionChecks.filter((c) => c.result !== 'gruen' && c.decision !== 'offen').length}
          )
        </summary>
        <ul>
          {data.sanctionChecks
            .filter((c) => c.result !== 'gruen' && c.decision !== 'offen')
            .map((c) => (
              <li key={key(c)}>
                {personName(c.personId)} ↔ {c.entryName}: {c.decision} — {c.reason}
              </li>
            ))}
        </ul>
      </details>
    </Page>
  );
}

const stepStyle = { margin: '0.4rem 0' } as const;

/** The list is fetched by hand: four steps, each shows whether it is done (no relay, decision 2026-11-28). */
function GuidedDownload(props: {
  index: ReturnType<typeof useStore>['index'];
  today: string;
  busy: boolean;
  onFile: (f: File | undefined) => void;
  onScreen: () => void;
  personCount: number;
  checkedToday: boolean;
}) {
  const { index, today } = props;
  const stale = index === null || listIsStale(index, today);
  return (
    <div style={box}>
      <strong>Liste holen in 4 Schritten</strong>
      <div style={stepStyle}>
        {stale ? '☐' : '☑'} <strong>1. Prüfen:</strong>{' '}
        {index ? (
          <>
            Ihre Liste ist vom {fmtDate(index.listDate)} (Alter {listAgeDays(index, today) ?? '?'}{' '}
            Tage, {index.entries.length} Einträge).{' '}
            {stale ? (
              <strong style={{ color: COLOR.rot }}>
                Veraltet (älter als {SANCTION_LIST_MAX_AGE_DAYS} Tage oder ohne Datum): neu holen.
              </strong>
            ) : (
              'Aktuell genug, Sie können mit Schritt 4 weitermachen.'
            )}
          </>
        ) : (
          <strong style={{ color: COLOR.rot }}>Noch keine Liste geladen.</strong>
        )}
      </div>
      <div style={stepStyle}>
        <strong>2. Herunterladen:</strong> Die Seite der EU öffnen (neuer Tab), dort die
        vollständige Liste als XML speichern.{' '}
        <a href={SANCTION_LIST_SOURCE.url} target="_blank" rel="noopener noreferrer">
          {SANCTION_LIST_SOURCE.label}
        </a>
        <br />
        <small>
          Das Programm ruft die Seite nicht selbst ab. Die Adresse ist ungeprüft; stimmt sie nicht
          mehr, über die offizielle EU-Seite suchen und der Kanzlei-IT melden. Nur die Datei der EU
          nehmen. Die Datei ist groß (etwa 26 MB).
        </small>
      </div>
      <div style={stepStyle}>
        <strong>3. Laden:</strong>{' '}
        <label>
          Gespeicherte XML-Datei wählen{' '}
          <input
            style={inp}
            type="file"
            accept=".xml,text/xml,application/xml"
            disabled={props.busy}
            onChange={(e) => props.onFile(e.target.files?.[0])}
          />
        </label>
        <br />
        <small>
          Die Datei bleibt auf diesem Gerät. Danach können Sie sie aus dem Downloadordner löschen.
        </small>
      </div>
      <div style={stepStyle}>
        {props.checkedToday ? '☑' : '☐'} <strong>4. Abgleichen:</strong>{' '}
        <button style={btn} disabled={!index || props.busy} onClick={props.onScreen}>
          Alle {props.personCount} Personen aktiver Mandate abgleichen
        </button>
        <br />
        <small>
          Treffer erscheinen unten; gelb und rot muss ein Mensch klären, bevor das Audit
          abgeschlossen werden kann.
        </small>
      </div>
    </div>
  );
}
