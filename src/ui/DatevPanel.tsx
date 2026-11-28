import { useEffect, useRef, useState } from 'react';
import {
  applyDatevImport,
  fetchAll,
  mapDatev,
  previewDatev,
  type DatevMapped,
  type DatevPreview,
  type FetchFn,
  type Progress,
} from '../logic/index.ts';
import { Msg, box, btn, inp } from './common.tsx';
import { nowIso, useStore } from './store.tsx';
import { vault } from './vault.ts';

const SETTINGS_BLOB = 'datev-settings';
const browserFetch: FetchFn = (url, init) => fetch(url, init);

const STEP_TEXT: Record<string, string> = {
  status: 'Verbindung prüfen',
  catalogs: 'Kataloge laden',
  clients: 'Mandanten laden',
  addressees: 'Adressaten laden',
  relationships: 'Beziehungen laden',
  persons: 'Personen laden',
  done: 'Fertig',
  aborted: 'Abgebrochen',
};

/** DATEV import via the local worker (draft interface v1). The key lives only in the vault, never in a backup. */
export function DatevPanel() {
  const { data, replace } = useStore();
  const [url, setUrl] = useState('http://127.0.0.1:');
  const [key, setKey] = useState('');
  const [progress, setProgress] = useState<Progress | null>(null);
  const [busy, setBusy] = useState(false);
  const [mapped, setMapped] = useState<DatevMapped | null>(null);
  const [preview, setPreview] = useState<DatevPreview | null>(null);
  const [msg, setMsg] = useState<{ error?: string; ok?: string }>({});
  const abort = useRef<AbortController | null>(null);

  useEffect(() => {
    void vault
      .getBytes(SETTINGS_BLOB)
      .then((bytes) => {
        if (!bytes) return;
        const s = JSON.parse(new TextDecoder().decode(bytes)) as { url?: string; key?: string };
        if (typeof s.url === 'string') setUrl(s.url);
        if (typeof s.key === 'string') setKey(s.key);
      })
      .catch(() => undefined);
  }, []);

  const save = async () => {
    try {
      await vault.putBytes(SETTINGS_BLOB, new TextEncoder().encode(JSON.stringify({ url, key })));
      setMsg({ ok: 'Einstellungen im Tresor gespeichert.' });
    } catch (e) {
      setMsg({ error: e instanceof Error ? e.message : String(e) });
    }
  };

  const run = async () => {
    setMsg({});
    setPreview(null);
    setMapped(null);
    setBusy(true);
    abort.current = new AbortController();
    const r = await fetchAll({
      baseUrl: url.trim(),
      key,
      fetchFn: browserFetch,
      onProgress: setProgress,
      signal: abort.current.signal,
    });
    setBusy(false);
    if (!r.ok) {
      return setMsg({
        error: r.reason === 'bad-status' ? 'Abruf nicht möglich (siehe Meldung oben).' : r.reason,
      });
    }
    const m = mapDatev(r.value);
    setMapped(m);
    setPreview(previewDatev(data, m));
  };

  const apply = () => {
    if (!preview) return;
    replace(applyDatevImport(data, preview, nowIso()));
    setPreview(null);
    setMapped(null);
    setMsg({ ok: 'DATEV-Abruf übernommen.' });
  };

  return (
    <div style={box}>
      <strong>Abruf aus DATEV (über den Worker)</strong>
      <p>
        Der Worker (<code>datev-worker</code>) läuft auf einem Rechner in der DATEV-Umgebung und
        antwortet nur auf diesem Rechner (<code>127.0.0.1</code>). Er existiert noch nicht; die
        Schnittstelle ist ein Entwurf (v1), der Abruf ist bisher nur gegen ein Testdouble mit
        erfundenen Daten geprüft. Die Daten aus DATEV sind nur lesend; was das Programm selbst
        pflegt, wird nie überschrieben.
      </p>
      <label>
        Adresse{' '}
        <input
          style={{ ...inp, width: '14rem' }}
          value={url}
          onChange={(e) => setUrl(e.target.value)}
        />
      </label>
      <label>
        Schlüssel{' '}
        <input
          style={inp}
          type="password"
          autoComplete="off"
          value={key}
          onChange={(e) => setKey(e.target.value)}
        />
      </label>
      <button style={btn} onClick={() => void save()}>
        Speichern
      </button>
      <br />
      <button style={btn} disabled={busy || key === ''} onClick={() => void run()}>
        Aus DATEV abrufen
      </button>
      {busy && (
        <button style={btn} onClick={() => abort.current?.abort()}>
          Abbrechen
        </button>
      )}
      {progress && (
        <p role="status">
          {STEP_TEXT[progress.step] ?? progress.step}
          {progress.total > 0 && ` (${progress.done}/${progress.total})`}
          {progress.message && `: ${progress.message}`}
        </p>
      )}
      <Msg error={msg.error} ok={msg.ok} />
      {mapped && mapped.problems.length > 0 && (
        <details open style={box}>
          <summary>
            {mapped.problems.length} nicht abgerufen oder nicht zugeordnet (nichts wird still
            übernommen)
          </summary>
          <ul>
            {mapped.problems.map((p, i) => (
              <li key={i}>
                {p.where}: {p.reason} — {p.detail}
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
              In DATEV nicht mehr vorhanden (nur markiert, nie gelöscht): {preview.missing.length}
            </li>
            <li>Wieder aufgetaucht: {preview.reappeared.length}</li>
            <li>
              Personen neu / geändert / fehlend: {preview.newPersons.length} /{' '}
              {preview.changedPersons.length} / {preview.missingPersons.length}
            </li>
          </ul>
          {mapped && !mapped.complete && (
            <p>
              <strong>Der Abruf war unvollständig:</strong> fehlende Mandanten werden nicht
              markiert.
            </p>
          )}
          <button style={btn} onClick={apply}>
            Übernehmen
          </button>
          <button
            style={btn}
            onClick={() => {
              setPreview(null);
              setMapped(null);
            }}
          >
            Verwerfen
          </button>
        </div>
      )}
    </div>
  );
}
