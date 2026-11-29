import { useState } from 'react';
import {
  applyImport,
  parseMandatesCsv,
  parsePersonsCsv,
  previewImport,
  sealData,
  sealedFilename,
  openSealed,
  type ImportPreview,
  type Mandate,
  type Person,
  type RejectedRow,
} from '../logic/index.ts';
import { DatevPanel } from './DatevPanel.tsx';
import { Msg, Page, box, btn, download, inp } from './common.tsx';
import { nowIso, useStore } from './store.tsx';

export function DataPage() {
  const { data, today, replace } = useStore();
  const [mand, setMand] = useState<Mandate[]>([]);
  const [pers, setPers] = useState<Person[]>([]);
  const [rejected, setRejected] = useState<RejectedRow[]>([]);
  const [msg, setMsg] = useState<{ error?: string; ok?: string }>({});
  const [pw, setPw] = useState('');
  const [preview, setPreview] = useState<ImportPreview | null>(null);

  const readFile = async (file: File | undefined, kind: 'm' | 'p') => {
    if (!file) return;
    const text = await file.text();
    const r = kind === 'm' ? parseMandatesCsv(text) : parsePersonsCsv(text);
    if (!r.ok) return setMsg({ error: r.reason });
    const rows = r.value.rows;
    const nextM = kind === 'm' ? (rows as Mandate[]) : mand;
    const nextP = kind === 'p' ? (rows as Person[]) : pers;
    setMand(nextM);
    setPers(nextP);
    setRejected((old) => [...old, ...r.value.rejected]);
    setPreview(previewImport(data, nextM, nextP));
    setMsg({ ok: `${rows.length} Zeilen gelesen, ${r.value.rejected.length} abgelehnt.` });
  };
  const apply = () => {
    if (!preview) return;
    replace(applyImport(data, preview, nowIso()));
    setPreview(null);
    setMand([]);
    setPers([]);
    setRejected([]);
    setMsg({ ok: 'Import übernommen.' });
  };
  const backup = async () => {
    const r = await sealData(data, pw);
    if (!r.ok) return setMsg({ error: r.reason });
    download(sealedFilename(today), r.value, 'application/json');
    setMsg({ ok: 'Sicherungsdatei erstellt. Sicher aufbewahren, nicht in öffentliche Ordner.' });
  };
  const restore = async (file: File | undefined) => {
    if (!file) return;
    if (
      !window.confirm('Alle Daten auf diesem Gerät werden durch die Sicherung ersetzt. Fortfahren?')
    )
      return;
    const r = await openSealed(await file.text(), pw);
    if (!r.ok) return setMsg({ error: r.reason });
    replace(r.value);
    setMsg({ ok: 'Sicherung eingespielt.' });
  };

  return (
    <Page title="Daten: Import und Sicherung">
      <DatevPanel />
      <div style={box}>
        <strong>Import aus Tabellendateien (CSV)</strong>
        <p>
          Spaltenköpfe und Formate: Hilfe → „Import“. Die Dateien werden nur gelesen, nichts wird
          gesendet.
        </p>
        <label>
          Mandanten{' '}
          <input
            style={inp}
            type="file"
            accept=".csv,.txt"
            onChange={(e) => void readFile(e.target.files?.[0], 'm')}
          />
        </label>
        <br />
        <label>
          Personen{' '}
          <input
            style={inp}
            type="file"
            accept=".csv,.txt"
            onChange={(e) => void readFile(e.target.files?.[0], 'p')}
          />
        </label>
        {rejected.length > 0 && (
          <details open style={box}>
            <summary>{rejected.length} Zeilen abgelehnt (nichts wird still verworfen)</summary>
            <ul>
              {rejected.map((r, i) => (
                <li key={i}>
                  Datensatz {r.line}: {r.reason} — {r.detail}
                </li>
              ))}
            </ul>
          </details>
        )}
        {preview && (
          <div style={box}>
            <strong>Vorschau</strong>
            <ul>
              <li>Neue Mandanten: {preview.newMandates.length}</li>
              <li>Geänderte Mandanten: {preview.changedMandates.length}</li>
              <li>Unverändert: {preview.unchanged}</li>
              <li>
                In der Datei nicht mehr vorhanden (nur markiert, nie gelöscht):{' '}
                {preview.missing.length}
              </li>
              <li>
                Personen neu / geändert / fehlend: {preview.newPersons.length} /{' '}
                {preview.changedPersons.length} / {preview.missingPersons.length}
              </li>
            </ul>
            <button style={btn} onClick={apply}>
              Übernehmen
            </button>
            <button
              style={btn}
              onClick={() => {
                setPreview(null);
                setMand([]);
                setPers([]);
                setRejected([]);
              }}
            >
              Verwerfen
            </button>
          </div>
        )}
      </div>
      <div style={box}>
        <strong>Sicherungsdatei</strong>
        <p>
          Passwort der Sicherung (mindestens 8 Zeichen; es darf das gleiche wie das Geräte-Passwort
          sein):
        </p>
        <input
          style={inp}
          type="password"
          value={pw}
          onChange={(e) => setPw(e.target.value)}
          aria-label="Passwort der Sicherung"
        />
        <button style={btn} onClick={() => void backup()}>
          Sicherung erstellen
        </button>
        <br />
        <label>
          Sicherung einspielen{' '}
          <input
            style={inp}
            type="file"
            accept=".json"
            onChange={(e) => void restore(e.target.files?.[0])}
          />
        </label>
      </div>
      <Msg error={msg.error} ok={msg.ok} />
    </Page>
  );
}
