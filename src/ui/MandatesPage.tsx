import { useState } from 'react';
import {
  LEGAL_FORMS,
  auditExceptions,
  checkTypeOf,
  classify,
  deleteDueMandate,
  effectiveRiskClass,
  endMandate,
  nextReviewDate,
  reactivate,
  recordCheck,
  recordFirstRequest,
  removePerson,
  retentionDueFrom,
  setIdStatus,
  setPep,
  terminateRelationship,
  upsertMandate,
  upsertPerson,
  type IdStatus,
  type Mandate,
  type PersonRole,
  type Result,
  type AppData,
} from '../logic/index.ts';
import { Msg, Page, box, btn, fmtDate, inp } from './common.tsx';
import { useSelected } from './select.tsx';
import { useStore } from './store.tsx';

const STATUS: IdStatus[] = ['leer', 'unvollstaendig', 'vollstaendig', 'eskalation', 'gekuendigt'];
const ROLES: PersonRole[] = [
  'wirtschaftlich-berechtigter',
  'gesellschafter',
  'gesetzlicher-vertreter',
  'inhaber',
  'sonstige',
];

export function MandatesPage() {
  const { data, run } = useStore();
  const sel = useSelected();
  const [q, setQ] = useState('');
  const [onlyActive, setOnlyActive] = useState(true);
  const [adding, setAdding] = useState(false);
  const list = data.mandates
    .filter(
      (m) =>
        (!onlyActive || m.active) && `${m.id} ${m.name}`.toLowerCase().includes(q.toLowerCase()),
    )
    .sort((a, b) => a.id.localeCompare(b.id, 'de', { numeric: true }));
  const current = data.mandates.find((m) => m.id === sel.id) ?? null;

  if (adding) return <NewMandate onDone={() => setAdding(false)} run={run} />;
  if (current) return <Detail m={current} onBack={() => sel.set(null)} />;
  return (
    <Page title="Mandanten">
      <input
        style={inp}
        type="search"
        placeholder="Suchen (Nummer oder Name)"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        aria-label="Suchen"
      />
      <label>
        <input
          type="checkbox"
          checked={onlyActive}
          onChange={(e) => setOnlyActive(e.target.checked)}
        />{' '}
        nur aktive
      </label>
      <button style={btn} onClick={() => setAdding(true)}>
        Neuer Mandant
      </button>
      <p>
        {list.length} von {data.mandates.length}
      </p>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ borderCollapse: 'collapse', width: '100%' }}>
          <thead>
            <tr>
              <th align="left">Nr.</th>
              <th align="left">Name</th>
              <th align="left">Status</th>
              <th align="left">Risiko</th>
              <th align="left">Nächste Prüfung</th>
            </tr>
          </thead>
          <tbody>
            {list.map((m) => (
              <tr key={m.id} style={{ borderTop: '1px solid #8884' }}>
                <td>
                  <button onClick={() => sel.set(m.id)}>{m.id}</button>
                </td>
                <td>{m.name}</td>
                <td>{m.idStatus}</td>
                <td>{effectiveRiskClass(m, data.groups) ?? '–'}</td>
                <td>{fmtDate(nextReviewDate(m, data.groups))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Page>
  );
}

function NewMandate(props: { onDone: () => void; run: ReturnType<typeof useStore>['run'] }) {
  const [id, setId] = useState('');
  const [name, setName] = useState('');
  const [form, setForm] = useState(LEGAL_FORMS[0]?.key ?? '');
  const [err, setErr] = useState<string | null>(null);
  const { data } = useStore();
  const save = () => {
    if (data.mandates.some((m) => m.id === id.trim())) return setErr('bad-id');
    const m: Mandate = {
      id: id.trim(),
      name: name.trim(),
      legalForm: form,
      active: true,
      idStatus: 'leer',
      riskGroupId: null,
      riskReason: '',
      isPep: false,
      firstRequestOn: null,
      lastCheckOn: null,
      endedOn: null,
    };
    const r = props.run((d, now) => upsertMandate(d, m, now));
    if (r.ok) props.onDone();
    else setErr(r.reason);
  };
  return (
    <Page title="Neuer Mandant">
      <label>
        Mandantennummer <input style={inp} value={id} onChange={(e) => setId(e.target.value)} />
      </label>
      <br />
      <label>
        Name / Firma <input style={inp} value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <br />
      <label>
        Rechtsform{' '}
        <select style={inp} value={form} onChange={(e) => setForm(e.target.value)}>
          {LEGAL_FORMS.map((f) => (
            <option key={f.key} value={f.key}>
              {f.label}
            </option>
          ))}
        </select>
      </label>
      <br />
      <Msg error={err} />
      <button style={btn} onClick={save}>
        Anlegen
      </button>
      <button style={btn} onClick={props.onDone}>
        Abbrechen
      </button>
    </Page>
  );
}

function Detail(props: { m: Mandate; onBack: () => void }) {
  const { data, run, today } = useStore();
  const { m } = props;
  const [msg, setMsg] = useState<{ error?: string; ok?: string }>({});
  const [day, setDay] = useState(today);
  const [group, setGroup] = useState(m.riskGroupId ?? '');
  const [reason, setReason] = useState(m.riskReason);
  const [pf, setPf] = useState({
    last: '',
    first: '',
    role: 'wirtschaftlich-berechtigter' as PersonRole,
    birth: '',
    place: '',
    nat: '',
  });
  const act = (label: string, op: (d: AppData, now: string) => Result<AppData>) => {
    const r = run(op);
    setMsg(r.ok ? { ok: `${label}: gespeichert.` } : { error: r.reason });
  };
  const persons = data.persons.filter((p) => p.mandateId === m.id);
  const ex = auditExceptions([m], today, data.groups);
  const flags = Object.entries(ex)
    .filter(([, l]) => l.length > 0)
    .map(([k]) => k);
  const due = retentionDueFrom(m.endedOn);
  const addPerson = () => {
    const n = persons.length + 1;
    let id = `${m.id}-${n}`;
    for (let k = n; data.persons.some((p) => p.id === id); k++) id = `${m.id}-${k + 1}`;
    act('Person', (d, now) =>
      upsertPerson(
        d,
        {
          id,
          mandateId: m.id,
          role: pf.role,
          lastName: pf.last.trim(),
          firstName: pf.first.trim(),
          birth: pf.birth.trim() || null,
          birthPlace: pf.place.trim(),
          nationality: pf.nat.trim(),
        },
        now,
      ),
    );
  };
  return (
    <Page title={`${m.id} ${m.name}`}>
      <button style={btn} onClick={props.onBack}>
        ← Liste
      </button>
      <div style={box}>
        Rechtsform: {LEGAL_FORMS.find((f) => f.key === m.legalForm)?.label} (Typ{' '}
        {checkTypeOf(m.legalForm)}) · {m.active ? 'aktiv' : `beendet ${fmtDate(m.endedOn)}`}
        <br />
        Identifizierung: <strong>{m.idStatus}</strong> · letzte Prüfung {fmtDate(m.lastCheckOn)} ·
        nächste {fmtDate(nextReviewDate(m, data.groups))}
        <br />
        Risiko: {effectiveRiskClass(m, data.groups) ?? 'nicht eingestuft'}
        {m.isPep ? ' (PEP)' : ''} · Erstanforderung {fmtDate(m.firstRequestOn)}
        <br />
        {flags.length > 0 && <>Auffällig im Audit: {flags.join(', ')}</>}
      </div>
      <Msg error={msg.error} ok={msg.ok} />
      <div style={box}>
        <strong>Identifizierung</strong>
        <br />
        <label>
          Datum{' '}
          <input style={inp} type="date" value={day} onChange={(e) => setDay(e.target.value)} />
        </label>
        <button
          style={btn}
          onClick={() => act('Erstanforderung', (d, n) => recordFirstRequest(d, m.id, day, n))}
        >
          Erstanforderung versendet
        </button>
        <button style={btn} onClick={() => act('Prüfung', (d, n) => recordCheck(d, m.id, day, n))}>
          Prüfung / Identifizierung erledigt
        </button>
        <br />
        <label>
          Status{' '}
          <select
            style={inp}
            value={m.idStatus}
            onChange={(e) =>
              act('Status', (d, n) => setIdStatus(d, m.id, e.target.value as IdStatus, n))
            }
          >
            {STATUS.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        {m.idStatus === 'eskalation' && (
          <button
            style={btn}
            onClick={() => act('Kündigung', (d, n) => terminateRelationship(d, m.id, n))}
          >
            Mandat als gekündigt markieren
          </button>
        )}
      </div>
      <div style={box}>
        <strong>Risiko</strong>
        <br />
        <label>
          Gruppe{' '}
          <select style={inp} value={group} onChange={(e) => setGroup(e.target.value)}>
            <option value="">– keine –</option>
            {data.groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.id} {g.name} ({g.riskClass})
              </option>
            ))}
          </select>
        </label>
        <br />
        <label>
          Begründung{' '}
          <input
            style={{ ...inp, width: '24rem' }}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </label>
        <button
          style={btn}
          disabled={group === ''}
          onClick={() => act('Risikogruppe', (d, n) => classify(d, m.id, group, reason, null, n))}
        >
          Speichern
        </button>
        <br />
        <label>
          <input
            type="checkbox"
            checked={m.isPep}
            onChange={(e) => act('PEP', (d, n) => setPep(d, m.id, e.target.checked, n))}
          />{' '}
          Politisch exponierte Person (immer hohes Risiko)
        </label>
      </div>
      <div style={box}>
        <strong>Mandat</strong>
        <br />
        {m.active ? (
          <button style={btn} onClick={() => act('Ende', (d, n) => endMandate(d, m.id, day, n))}>
            Mandat beendet am {fmtDate(day)}
          </button>
        ) : (
          <>
            <button
              style={btn}
              onClick={() => act('Reaktiviert', (d, n) => reactivate(d, m.id, n))}
            >
              Wieder aktivieren
            </button>
            Löschbar ab {fmtDate(due)}.
            <button
              style={btn}
              disabled={due === null || due > today}
              onClick={() => {
                act('Gelöscht', (d, n) => deleteDueMandate(d, m.id, today, n));
                props.onBack();
              }}
            >
              Mandat endgültig löschen
            </button>
          </>
        )}
      </div>
      <div style={box}>
        <strong>Personen ({persons.length})</strong>
        <ul>
          {persons.map((p) => (
            <li key={p.id}>
              {p.role}: {p.firstName} {p.lastName}, geb. {p.birth ?? 'unbekannt'} {p.birthPlace}{' '}
              {p.nationality}{' '}
              <button onClick={() => act('Person entfernt', (d, n) => removePerson(d, p.id, n))}>
                entfernen
              </button>
            </li>
          ))}
        </ul>
        <select
          style={inp}
          value={pf.role}
          onChange={(e) => setPf({ ...pf, role: e.target.value as PersonRole })}
        >
          {ROLES.map((r) => (
            <option key={r}>{r}</option>
          ))}
        </select>
        <input
          style={inp}
          placeholder="Vorname"
          value={pf.first}
          onChange={(e) => setPf({ ...pf, first: e.target.value })}
        />
        <input
          style={inp}
          placeholder="Nachname"
          value={pf.last}
          onChange={(e) => setPf({ ...pf, last: e.target.value })}
        />
        <input
          style={inp}
          placeholder="Geburtsdatum (JJJJ, JJJJ-MM, JJJJ-MM-TT)"
          value={pf.birth}
          onChange={(e) => setPf({ ...pf, birth: e.target.value })}
        />
        <input
          style={inp}
          placeholder="Geburtsort"
          value={pf.place}
          onChange={(e) => setPf({ ...pf, place: e.target.value })}
        />
        <input
          style={inp}
          placeholder="Staatsangehörigkeit"
          value={pf.nat}
          onChange={(e) => setPf({ ...pf, nat: e.target.value })}
        />
        <button style={btn} onClick={addPerson}>
          Person hinzufügen
        </button>
      </div>
      <details style={box}>
        <summary>Protokoll dieses Mandanten</summary>
        <ul>
          {data.log
            .filter((l) => l.mandateId === m.id)
            .slice(-30)
            .reverse()
            .map((l, i) => (
              <li key={i}>
                {l.at.slice(0, 16).replace('T', ' ')} {l.kind}: {l.text}
              </li>
            ))}
        </ul>
      </details>
    </Page>
  );
}
