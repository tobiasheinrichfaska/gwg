import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ReactNode } from 'react';
import {
  deserializeIndex,
  emptyAppData,
  serializeIndex,
  validateAppData,
  type AppData,
  type Result,
  type SanctionIndex,
} from '../logic/index.ts';
import { Msg, Page } from './common.tsx';
import { INDEX_BLOB, vault } from './vault.ts';

/** Local calendar day of this device, 'YYYY-MM-DD'. */
export function todayKey(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
export const nowIso = (): string => new Date().toISOString();

interface Store {
  data: AppData;
  today: string;
  /** Apply a logic operation; returns its result so the screen can show the error. */
  run: (op: (d: AppData, now: string) => Result<AppData>) => Result<AppData>;
  replace: (d: AppData) => void;
  index: SanctionIndex | null;
  /** Keeps the list encrypted in the vault; resolves to an error text or null. */
  setIndex: (i: SanctionIndex) => Promise<string | null>;
  saveState: 'gespeichert' | 'speichert' | 'fehler';
  lock: () => void;
}

const Ctx = createContext<Store | null>(null);
export function useStore(): Store {
  const s = useContext(Ctx);
  if (!s) throw new Error('store missing');
  return s;
}

/** Reads the opened vault: slot `data` (never overwritten when unreadable) and the sanctions blob. */
export function StoreProvider(props: { children: ReactNode }) {
  const [state, setState] = useState<
    | { kind: 'loading' }
    | { kind: 'error'; text: string }
    | { kind: 'ready'; data: AppData; index: SanctionIndex | null }
  >({ kind: 'loading' });

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const raw = vault.readSlot('data');
        let data = emptyAppData();
        if (raw !== null) {
          let parsed: unknown;
          try {
            parsed = JSON.parse(raw);
          } catch {
            parsed = null;
          }
          const v = validateAppData(parsed);
          if (!v.ok)
            return (
              alive &&
              setState({
                kind: 'error',
                text: 'Die gespeicherten Daten sind nicht lesbar (bad-backup). Es wird nichts überschrieben; Sicherung einspielen oder Hilfe holen.',
              })
            );
          data = v.value;
        }
        let index: SanctionIndex | null = null;
        const bytes = await vault.getBytes(INDEX_BLOB);
        if (bytes) {
          const r = deserializeIndex(new TextDecoder().decode(bytes));
          if (r.ok) index = r.value;
        }
        if (alive) setState({ kind: 'ready', data, index });
      } catch (e) {
        if (alive) setState({ kind: 'error', text: String(e) });
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  if (state.kind === 'loading')
    return (
      <Page title="GwG-Pflege">
        <p>Lade …</p>
      </Page>
    );
  if (state.kind === 'error')
    return (
      <Page title="GwG-Pflege">
        <Msg error={state.text} />
      </Page>
    );
  return (
    <Ready initial={state.data} initialIndex={state.index}>
      {props.children}
    </Ready>
  );
}

function Ready(props: {
  initial: AppData;
  initialIndex: SanctionIndex | null;
  children: ReactNode;
}) {
  const [data, setData] = useState(props.initial);
  const [index, setIdx] = useState(props.initialIndex);
  const [saveState, setSaveState] = useState<Store['saveState']>('gespeichert');
  const dataRef = useRef(data);
  const first = useRef(true);

  useEffect(() => vault.onError(() => setSaveState('fehler')), []);

  useEffect(() => {
    dataRef.current = data;
    if (first.current) {
      first.current = false;
      return;
    }
    let alive = true;
    void (async () => {
      await Promise.resolve(); // state is set from a callback, not synchronously inside the effect
      if (!alive) return;
      setSaveState('speichert');
      if (vault.writeSlot('data', JSON.stringify(data)) !== undefined)
        return setSaveState('fehler');
      await vault.saved();
      if (alive) setSaveState((s) => (s === 'fehler' ? s : 'gespeichert'));
    })();
    return () => {
      alive = false;
    };
  }, [data]);

  const run = useCallback<Store['run']>((op) => {
    const r = op(dataRef.current, nowIso());
    if (r.ok) {
      dataRef.current = r.value;
      setData(r.value);
    }
    return r;
  }, []);

  const value = useMemo<Store>(
    () => ({
      data,
      today: todayKey(),
      run,
      replace: (d) => {
        dataRef.current = d;
        setData(d);
      },
      index,
      setIndex: async (i) => {
        try {
          await vault.putBytes(INDEX_BLOB, new TextEncoder().encode(serializeIndex(i)));
          setIdx(i);
          return null;
        } catch (e) {
          return `Liste nicht speicherbar: ${e instanceof Error ? e.message : String(e)}`;
        }
      },
      saveState,
      lock: () => vault.lockNow(),
    }),
    [data, run, index, saveState],
  );
  return <Ctx.Provider value={value}>{props.children}</Ctx.Provider>;
}
