import { useState } from 'react';
import {
  AUDIT_CHECKLIST,
  SANCTION_LIST_MAX_AGE_DAYS,
  auditExceptions,
  auditReportRows,
  auditSummary,
  closeAudit,
  listIsStale,
  setAuditTick,
  toCsv,
  type Mandate,
} from '../logic/index.ts';
import { Msg, Page, box, btn, download, fmtDate, inp } from './common.tsx';
import { useSelected } from './select.tsx';
import { useStore } from './store.tsx';

const Step = (props: { done: boolean; title: string; children: React.ReactNode }) => (
  <div style={{ ...box, borderColor: props.done ? '#1b6e2d' : '#8886' }}>
    <strong>
      {props.done ? '☑' : '☐'} {props.title}
    </strong>
    <div>{props.children}</div>
  </div>
);

/** Guided yearly audit: checklist, sanctions, exception lists, export, closing (the person signs off). */
export function AuditPage() {
  const { data, today, run, index } = useStore();
  const sel = useSelected();
  const [year, setYear] = useState(today.slice(0, 4));
  const [msg, setMsg] = useState<{ error?: string; ok?: string }>({});
  const s = auditSummary(data, today);
  const ex = auditExceptions(data.mandates, today, data.groups);
  const lists: [string, Mandate[]][] = [
    ['Ohne Risikogruppe', ex.unclassified],
    ['Nicht identifiziert (Status leer)', ex.unidentified],
    ['Identifizierung unvollständig oder eskaliert', ex.stalled],
    ['Prüfung überfällig', ex.overdue],
  ];
  const closed = data.auditsClosed[year];
  const ticked = data.auditTicks?.[year] ?? [];
  const tick = (id: string, on: boolean) => {
    const r = run((d, n) => setAuditTick(d, year, id, on, n));
    if (!r.ok) setMsg({ error: r.reason });
  };
  const checklistDone = AUDIT_CHECKLIST.every((i) => ticked.includes(i.id));
  const listsDone = lists.every(([, l]) => l.length === 0);
  const sanctionsDone =
    s.openSanctionChecks === 0 &&
    (data.persons.length === 0 || (index !== null && !listIsStale(index, today)));
  const month = Number(today.slice(5, 7));

  return (
    <Page title="Jahresaudit">
      <p>
        Geführter Ablauf in fünf Schritten. Empfohlener Zeitraum 1.–30. November (Startvorschlag,
        keine gesetzliche Frist){month === 11 ? ': jetzt ist November.' : '.'} Das Programm hakt
        nicht für Sie ab: Die Bestätigung gibt ein Mensch.
      </p>
      <label>
        Jahr{' '}
        <input
          style={{ ...inp, width: '5rem' }}
          value={year}
          onChange={(e) => setYear(e.target.value)}
        />
      </label>
      {closed && (
        <strong> Abgeschlossen am {fmtDate(closed)}; Änderungen am Abschluss sind gesperrt.</strong>
      )}

      <Step done={checklistDone} title="1. Prüfpunkte bestätigen">
        {AUDIT_CHECKLIST.filter((i) => i.id !== 'export').map((i) => (
          <div key={i.id}>
            <label>
              <input
                type="checkbox"
                disabled={closed !== undefined}
                checked={ticked.includes(i.id)}
                onChange={(e) => tick(i.id, e.target.checked)}
              />{' '}
              {i.text}
            </label>
          </div>
        ))}
      </Step>

      <Step done={sanctionsDone} title="2. Sanktionsliste aktuell und alle Treffer geklärt">
        Offene Treffer: {s.openSanctionChecks}.{' '}
        {index === null
          ? 'Noch keine Liste geladen.'
          : listIsStale(index, today)
            ? `Liste veraltet (älter als ${SANCTION_LIST_MAX_AGE_DAYS} Tage).`
            : `Liste vom ${fmtDate(index.listDate)}.`}{' '}
        Bereich „Prüfung“ → „Sanktionen“.
      </Step>

      <Step done={listsDone} title="3. Vier Ausnahmelisten auf null">
        {lists.map(([title, list]) => (
          <details key={title} open={list.length > 0}>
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
      </Step>

      <Step done={ticked.includes('export')} title="4. Stichtags-Export erstellen und ablegen">
        <button
          style={btn}
          onClick={() => {
            download(
              `gwg-audit-${today}.csv`,
              '﻿' + toCsv(auditReportRows(data, today)),
              'text/csv;charset=utf-8',
            );
            download(
              `gwg-audit-${today}-zahlen.json`,
              JSON.stringify(s, null, 2),
              'application/json',
            );
          }}
        >
          Tabelle und Kennzahlen herunterladen
        </button>
        <br />
        <label>
          <input
            type="checkbox"
            disabled={closed !== undefined}
            checked={ticked.includes('export')}
            onChange={(e) => tick('export', e.target.checked)}
          />{' '}
          {AUDIT_CHECKLIST.find((i) => i.id === 'export')?.text}
        </label>
        <br />
        <small>
          Die Dateien enthalten Mandantendaten: sicher ablegen, nicht in öffentliche Ordner.
        </small>
      </Step>

      <Step done={closed !== undefined} title="5. Audit abschließen">
        <button
          style={btn}
          disabled={!(checklistDone && sanctionsDone && listsDone) || closed !== undefined}
          onClick={() => {
            const r = run((d, n) => closeAudit(d, year, today, n));
            setMsg(r.ok ? { ok: `Audit ${year} abgeschlossen.` } : { error: r.reason });
          }}
        >
          Audit {year} abschließen
        </button>
        {!(checklistDone && sanctionsDone && listsDone) && closed === undefined && (
          <small> Erst Schritte 1–4 erledigen.</small>
        )}
        <Msg error={msg.error} ok={msg.ok} />
      </Step>
    </Page>
  );
}
