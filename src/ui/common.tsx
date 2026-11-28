import type { CSSProperties, ReactNode } from 'react';
import { REASON_TEXT } from './messages.ts';
import type { Reason } from '../logic/index.ts';

export const box: CSSProperties = {
  border: '1px solid #8886',
  borderRadius: 8,
  padding: '0.6rem 0.8rem',
  margin: '0.6rem 0',
};
export const btn: CSSProperties = {
  padding: '0.35rem 0.7rem',
  margin: '0.15rem 0.3rem 0.15rem 0',
  cursor: 'pointer',
};
export const inp: CSSProperties = {
  padding: '0.3rem',
  margin: '0.15rem 0.3rem 0.15rem 0',
  maxWidth: '100%',
};

export function Page(props: { title: string; children: ReactNode }) {
  return (
    <main
      style={{
        fontFamily: 'system-ui, sans-serif',
        padding: '0.5rem 1rem',
        maxWidth: '60rem',
        margin: '0 auto',
      }}
    >
      <h1 style={{ fontSize: '1.4rem' }}>{props.title}</h1>
      {props.children}
    </main>
  );
}

export function Msg(props: {
  error?: Reason | string | null | undefined;
  ok?: string | null | undefined;
}) {
  const e = props.error;
  if (e) {
    const text = e in REASON_TEXT ? REASON_TEXT[e as Reason] : e;
    return (
      <p role="alert" style={{ color: '#b00020', fontWeight: 600 }}>
        {text}
      </p>
    );
  }
  if (props.ok)
    return (
      <p role="status" style={{ color: '#1b6e2d' }}>
        {props.ok}
      </p>
    );
  return null;
}

/** Offer a text as a file download (the file never leaves the device on its own). */
export function download(name: string, text: string, type = 'text/plain;charset=utf-8'): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const fmtDate = (d: string | null): string =>
  d && /^\d{4}-\d{2}-\d{2}$/.test(d)
    ? `${d.slice(8)}.${d.slice(5, 7)}.${d.slice(0, 4)}`
    : (d ?? '–');
