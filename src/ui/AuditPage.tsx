import { useState } from 'react';
import {
  auditExceptions,
  auditReportRows,
  auditSummary,
  closeAudit,
  toCsv,
  type Mandate,
} from '../logic/index.ts';
import { Msg, Page, box, btn, download, fmtDate, inp } from './common.tsx';
import { useSelected } from './select.tsx';
import { useStore } from './store.tsx';

export function AuditPage() {
  const { data, today, run } = useStore();
  const sel = useSelected();
  const [year, setYear] = useState(today.slice(0, 4));
  const [msg, setMsg] = useState<{ error?: string; ok?: string }>({});
  const s = auditSummary(data, today);
  const ex = auditExceptions(data.mandates, today, data.groups);
  const lists: [string, string, Mandate[]][] = [
    ['Ohne Risikogruppe', 'unclassified', ex.unclassified],
    ['Nicht identifiziert (Status leer)', 'unidentified', ex.unidentified],
    ['Identifizierung unvollständig oder eskaliert', 'stalled', ex.stalled],
    ['Prüfung überfällig', 'overdue', ex.overdue],
  ];
  const closed = data.auditsClosed[year];
  return (
    <Page title="Jahresaudit">
      <p>
        Vier Ausnahmelisten müssen leer sein und es darf kein Sanktionstreffer offen sein, bevor das
        Audit abgeschlossen werden kann. Empfohlener Zeitraum: 1.–30. November (Startvorschlag,
        keine gesetzliche Frist).
      </p>
      <div style={box}>
        {s.activeMandates} aktive Mandate · offene Sanktionstreffer: {s.openSanctionChecks} ·{' '}
        <strong>{s.clean ? 'alles in Ordnung' : 'nicht abschlussreif'}</strong>
      </div>
      {lists.map(([title, key, list]) => (
        <details key={key} style={box} open={list.length > 0}>
          <summary>
            {title}: {list.length}
          </summary>
          <ul>
            {list.map((m) => (
              <li key={m.id}>
                {m.id} {m.name} <button onClick={() => sel.set(m.id)}>vormerken</button>
              </li>
            ))}
          </ul>
        </details>
      ))}
      <div style={box}>
        <label>
          Jahr{' '}
          <input
            style={{ ...inp, width: '5rem' }}
            value={year}
            onChange={(e) => setYear(e.target.value)}
          />
        </label>
        <button
          style={btn}
          disabled={!s.clean || closed !== undefined}
          onClick={() => {
            const r = run((d, n) => closeAudit(d, year, today, n));
            setMsg(r.ok ? { ok: `Audit ${year} abgeschlossen.` } : { error: r.reason });
          }}
        >
          Audit {year} abschließen
        </button>
        {closed && <> Abgeschlossen am {fmtDate(closed)}.</>}
        <br />
        <button
          style={btn}
          onClick={() =>
            download(
              `gwg-audit-${today}.csv`,
              '﻿' + toCsv(auditReportRows(data, today)),
              'text/csv;charset=utf-8',
            )
          }
        >
          Stichtags-Export (Tabelle)
        </button>
        <button
          style={btn}
          onClick={() =>
            download(
              `gwg-audit-${today}-zahlen.json`,
              JSON.stringify(s, null, 2),
              'application/json',
            )
          }
        >
          Kennzahlen und verwendete Fristen (Datei)
        </button>
        <Msg error={msg.error} ok={msg.ok} />
      </div>
      <p>Die Exportdatei enthält Mandantendaten: sicher ablegen, nicht in öffentliche Ordner.</p>
    </Page>
  );
}
