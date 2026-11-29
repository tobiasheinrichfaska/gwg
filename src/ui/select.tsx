import { createContext, useContext, useState } from 'react';
import type { ReactNode } from 'react';

interface Sel {
  id: string | null;
  set: (id: string | null) => void;
}
const C = createContext<Sel>({ id: null, set: () => undefined });
export const useSelected = (): Sel => useContext(C);
export function SelectProvider(props: { children: ReactNode }) {
  const [id, set] = useState<string | null>(null);
  return <C.Provider value={{ id, set }}>{props.children}</C.Provider>;
}
