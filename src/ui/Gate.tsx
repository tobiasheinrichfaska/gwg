import { useState } from 'react';
import type { ReactNode } from 'react';
import { emptyAppData, MIN_PASSWORD_LENGTH, openSealed, type AppData } from '../logic/index.ts';
import { Msg, Page, btn, inp } from './common.tsx';
import { createVault, hasVault, openVault, StoreProvider } from './store.tsx';

/** Password gate: create the vault on first start, unlock it afterwards. */
export function Gate(props: { children: ReactNode }) {
  const [session, setSession] = useState<{ data: AppData; password: string } | null>(null);
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [exists, setExists] = useState(hasVault());

  if (session) {
    return (
      <StoreProvider
        initial={session.data}
        password={session.password}
        onLock={() => {
          setSession(null);
          setPw('');
          setPw2('');
        }}
      >
        {props.children}
      </StoreProvider>
    );
  }

  const create = async () => {
    if (pw !== pw2) return setErr('Die Passwörter sind nicht gleich.');
    setBusy(true);
    const data = emptyAppData();
    const r = await createVault(data, pw);
    setBusy(false);
    if (!r.ok) return setErr(r.reason);
    setExists(true);
    setSession({ data, password: pw });
  };
  const unlock = async () => {
    setBusy(true);
    const r = await openVault(pw);
    setBusy(false);
    if (!r.ok) return setErr(r.reason);
    setSession({ data: r.value, password: pw });
  };
  const restore = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    const r = await openSealed(await file.text(), pw);
    if (!r.ok) {
      setBusy(false);
      return setErr(r.reason);
    }
    const c = await createVault(r.value, pw);
    setBusy(false);
    if (!c.ok) return setErr(c.reason);
    setExists(true);
    setSession({ data: r.value, password: pw });
  };

  return (
    <Page title="GwG-Pflege">
      <p>
        Die Daten liegen verschlüsselt auf diesem Gerät und werden nie ins Netz gesendet.
        {exists
          ? ' Bitte entsperren.'
          : ` Beim ersten Start legen Sie ein Passwort fest (mindestens ${MIN_PASSWORD_LENGTH} Zeichen).`}
      </p>
      <p>
        <strong>Ohne das Passwort sind die Daten unwiederbringlich verloren.</strong> Es gibt keine
        Hintertür.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setErr(null);
          void (exists ? unlock() : create());
        }}
      >
        <label>
          Passwort{' '}
          <input
            style={inp}
            type="password"
            autoComplete={exists ? 'current-password' : 'new-password'}
            value={pw}
            onChange={(e) => setPw(e.target.value)}
          />
        </label>
        {!exists && (
          <label>
            {' '}
            Wiederholen{' '}
            <input
              style={inp}
              type="password"
              autoComplete="new-password"
              value={pw2}
              onChange={(e) => setPw2(e.target.value)}
            />
          </label>
        )}
        <button style={btn} disabled={busy} type="submit">
          {exists ? 'Entsperren' : 'Anlegen'}
        </button>
      </form>
      <Msg error={err} />
      <details>
        <summary>Sicherungsdatei einspielen</summary>
        <p>
          Passwort oben eintragen (das der Sicherung; es wird auch das neue Passwort dieses Geräts),
          dann die Datei wählen. Vorhandene Daten dieses Geräts werden ersetzt.
        </p>
        <input
          type="file"
          accept=".json"
          disabled={busy}
          onChange={(e) => void restore(e.target.files?.[0])}
        />
      </details>
    </Page>
  );
}
