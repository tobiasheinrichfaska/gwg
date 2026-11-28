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
  openSealed,
  sealData,
  serializeIndex,
  type AppData,
  type Result,
  type SanctionIndex,
} from '../logic/index.ts';

const VAULT_KEY = 'gwg-vault-v1';
const INDEX_KEY = 'gwg-sanction-index-v1';

/** Local calendar day of this device, 'YYYY-MM-DD'. */
export function todayKey(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
export const nowIso = (): string => new Date().toISOString();

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function write(key: string, value: string): boolean {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

export const hasVault = (): boolean => read(VAULT_KEY) !== null;

/** Decision (2026-11-28): until `local-vault` is wired, the data sits sealed (PBKDF2 + AES-GCM) in this browser's localStorage. */
export async function createVault(data: AppData, password: string): Promise<Result<true>> {
  const sealed = await sealData(data, password);
  if (!sealed.ok) return sealed;
  return write(VAULT_KEY, sealed.value)
    ? { ok: true, value: true }
    : { ok: false, reason: 'bad-backup' };
}
export async function openVault(password: string): Promise<Result<AppData>> {
  const text = read(VAULT_KEY);
  if (text === null) return { ok: false, reason: 'bad-backup' };
  return openSealed(text, password);
}

export function loadIndex(): SanctionIndex | null {
  const t = read(INDEX_KEY);
  if (t === null) return null;
  const r = deserializeIndex(t);
  return r.ok ? r.value : null;
}

interface Store {
  data: AppData;
  today: string;
  /** Apply a logic operation; returns its result so the screen can show the error. */
  run: (op: (d: AppData, now: string) => Result<AppData>) => Result<AppData>;
  replace: (d: AppData) => void;
  index: SanctionIndex | null;
  setIndex: (i: SanctionIndex) => boolean;
  saveState: 'gespeichert' | 'speichert' | 'fehler';
  lock: () => void;
}

const Ctx = createContext<Store | null>(null);
export function useStore(): Store {
  const s = useContext(Ctx);
  if (!s) throw new Error('store missing');
  return s;
}

export function StoreProvider(props: {
  initial: AppData;
  password: string;
  onLock: () => void;
  children: ReactNode;
}) {
  const [data, setData] = useState(props.initial);
  const [index, setIdx] = useState<SanctionIndex | null>(() => loadIndex());
  const [saveState, setSaveState] = useState<Store['saveState']>('gespeichert');
  const dataRef = useRef(data);
  const first = useRef(true);
  const { password } = props;

  useEffect(() => {
    dataRef.current = data;
    if (first.current) {
      first.current = false;
      return;
    }
    setSaveState('speichert');
    const t = setTimeout(() => {
      void sealData(data, password).then((r) => {
        setSaveState(r.ok && write(VAULT_KEY, r.value) ? 'gespeichert' : 'fehler');
      });
    }, 600);
    return () => clearTimeout(t);
  }, [data, password]);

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
      setIndex: (i) => {
        setIdx(i);
        return write(INDEX_KEY, serializeIndex(i));
      },
      saveState,
      lock: props.onLock,
    }),
    [data, run, index, saveState, props],
  );
  return <Ctx.Provider value={value}>{props.children}</Ctx.Provider>;
}
