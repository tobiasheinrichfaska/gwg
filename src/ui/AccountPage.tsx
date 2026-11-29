import { useState } from 'react';
import { MIN_PASSWORD } from 'local-vault';
import { Msg, Page, box, btn, inp } from './common.tsx';
import { vault } from './vault.ts';

/** Users of this device (local-vault users mode): change own passphrase, add and remove users. */
export function AccountPage() {
  const me = vault.currentUser() ?? '';
  const [users, setUsers] = useState<readonly string[]>(() => vault.users());
  const [msg, setMsg] = useState<{ error?: string; ok?: string }>({});
  const [busy, setBusy] = useState(false);
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');
  const [next2, setNext2] = useState('');
  const [nu, setNu] = useState('');
  const [npw, setNpw] = useState('');

  const guard = async (job: () => Promise<string | undefined>, ok: string) => {
    setBusy(true);
    setMsg({});
    try {
      const reason = await job();
      setMsg(reason ? { error: reason } : { ok });
      setUsers(vault.users());
    } catch (e) {
      setMsg({ error: e instanceof Error ? e.message : String(e) });
    }
    setBusy(false);
  };

  const change = () => {
    if (next !== next2) return setMsg({ error: 'Die beiden neuen Passwörter sind verschieden.' });
    void guard(() => vault.changeUserPassphrase(me, cur, next), 'Passwort geändert.').then(() => {
      setCur('');
      setNext('');
      setNext2('');
    });
  };
  const add = () =>
    void guard(async () => {
      if ([...npw].length < MIN_PASSWORD) return `Mindestens ${MIN_PASSWORD} Zeichen.`;
      if (cur === '') return 'Zur Bestätigung Ihr aktuelles Passwort oben eintragen.';
      return vault.addUser(nu.trim(), npw, { user: me, passphrase: cur });
    }, `Benutzer ${nu.trim()} angelegt.`).then(() => {
      setNu('');
      setNpw('');
    });
  const remove = (u: string) => {
    if (!window.confirm(`Benutzer „${u}“ entfernen? Die Daten bleiben für die anderen erhalten.`))
      return;
    void guard(() => vault.removeUser(u), `Benutzer ${u} entfernt.`);
  };

  return (
    <Page title="Benutzer und Passwort">
      <p>
        Angemeldet als <strong>{me}</strong>. Jeder Benutzer hat ein eigenes Passwort; alle öffnen
        dieselben Daten dieses Geräts. Es gibt kein Zurücksetzen: ohne Passwort bleibt nur die
        Sicherungsdatei.
      </p>
      <div style={box}>
        <strong>Eigenes Passwort ändern</strong>
        <br />
        <input
          style={inp}
          type="password"
          placeholder="Aktuelles Passwort"
          value={cur}
          onChange={(e) => setCur(e.target.value)}
          aria-label="Aktuelles Passwort"
        />
        <input
          style={inp}
          type="password"
          placeholder="Neues Passwort"
          value={next}
          onChange={(e) => setNext(e.target.value)}
          aria-label="Neues Passwort"
        />
        <input
          style={inp}
          type="password"
          placeholder="Neues Passwort wiederholen"
          value={next2}
          onChange={(e) => setNext2(e.target.value)}
          aria-label="Neues Passwort wiederholen"
        />
        <button style={btn} disabled={busy} onClick={change}>
          Passwort ändern
        </button>
      </div>
      <div style={box}>
        <strong>Benutzer ({users.length})</strong>
        <ul>
          {users.map((u) => (
            <li key={u}>
              {u}{' '}
              {u === me ? (
                '(Sie)'
              ) : (
                <button onClick={() => remove(u)} disabled={busy}>
                  entfernen
                </button>
              )}
            </li>
          ))}
        </ul>
        <p>Neuen Benutzer anlegen (dafür oben Ihr aktuelles Passwort eintragen):</p>
        <input
          style={inp}
          placeholder="Name"
          value={nu}
          onChange={(e) => setNu(e.target.value)}
          aria-label="Neuer Benutzer"
        />
        <input
          style={inp}
          type="password"
          placeholder="Passwort des Benutzers"
          value={npw}
          onChange={(e) => setNpw(e.target.value)}
          aria-label="Passwort des neuen Benutzers"
        />
        <button style={btn} disabled={busy || nu.trim() === ''} onClick={add}>
          Anlegen
        </button>
      </div>
      <Msg error={msg.error} ok={msg.ok} />
    </Page>
  );
}
