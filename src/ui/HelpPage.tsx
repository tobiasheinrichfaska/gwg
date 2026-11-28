import { useState } from 'react';
import { HELP_TOPICS, searchHelp } from './helpTexts.ts';
import { Page, box, inp } from './common.tsx';

export function HelpPage(props: { topic?: string }) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string | null>(props.topic ?? 'start');
  const list = q.trim() ? searchHelp(q) : HELP_TOPICS;
  return (
    <Page title="Hilfe">
      <input
        style={inp}
        type="search"
        placeholder="In der Hilfe suchen"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        aria-label="In der Hilfe suchen"
      />
      {list.length === 0 && <p>Nichts gefunden.</p>}
      {list.map((t) => (
        <details
          key={t.id}
          style={box}
          open={q.trim() !== '' || open === t.id}
          onToggle={(e) => {
            if ((e.target as HTMLDetailsElement).open) setOpen(t.id);
          }}
        >
          <summary>
            <strong>{t.title}</strong>
          </summary>
          {t.blocks.map((b, i) => {
            if (b.kind === 'h')
              return (
                <h3 key={i} style={{ fontSize: '1rem' }}>
                  {b.text}
                </h3>
              );
            if (b.kind === 'li')
              return (
                <ul key={i} style={{ margin: '0.2rem 0' }}>
                  <li>{b.text}</li>
                </ul>
              );
            if (b.kind === 'note')
              return (
                <p key={i} style={{ background: '#8882', padding: '0.4rem' }}>
                  Hinweis: {b.text}
                </p>
              );
            if (b.kind === 'warn')
              return (
                <p key={i} style={{ background: '#b0002022', padding: '0.4rem' }}>
                  <strong>Achtung:</strong> {b.text}
                </p>
              );
            return <p key={i}>{b.text}</p>;
          })}
        </details>
      ))}
    </Page>
  );
}
