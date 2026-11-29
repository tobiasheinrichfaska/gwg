import { buildTasks, listIsStale, type TaskKind } from '../logic/index.ts';
import { Page, box, fmtDate } from './common.tsx';
import { useSelected } from './select.tsx';
import { useStore } from './store.tsx';

const LABEL: Record<TaskKind, string> = {
  ueberfaellig: 'Prüfung überfällig',
  'bald-faellig': 'Prüfung bald fällig',
  mahnen: 'Mahnen',
  eskalieren: 'Eskalieren',
  kuendigen: 'Kündigung prüfen',
  loeschen: 'Löschen',
  klassifizieren: 'Risikogruppe wählen',
  'sanktion-klaeren': 'Sanktionstreffer klären',
};
const MARK = { 1: '●', 2: '●●', 3: '●●●' } as const;

export function TasksPage() {
  const { data, today, index } = useStore();
  const listStale = data.persons.length > 0 && (index === null || listIsStale(index, today));
  const sel = useSelected();
  const tasks = buildTasks(data, today);
  const name = (id: string) => data.mandates.find((m) => m.id === id)?.name ?? id;
  return (
    <Page title="Aufgaben">
      <p>
        Stand {fmtDate(today)}. Das Programm erinnert nur; über jeden Schritt entscheidet ein
        Mensch.
      </p>
      {listStale && (
        <div style={box} role="status">
          <strong>Sanktionsliste {index === null ? 'fehlt' : 'veraltet'}.</strong> Bereich „Prüfung“
          → „Sanktionen“: Liste in 4 Schritten holen.
        </div>
      )}
      {tasks.length === 0 && (
        <p>
          Nichts zu tun.{' '}
          {data.mandates.length === 0 &&
            'Es sind noch keine Mandanten vorhanden (Bereich „Daten“ → Import, oder Bereich „Mandanten“).'}
        </p>
      )}
      {tasks.map((t, i) => (
        <div key={`${t.kind}-${t.mandateId}-${i}`} style={box}>
          <strong>{LABEL[t.kind]}</strong> <span title="Dringlichkeit">{MARK[t.severity]}</span>
          <br />
          {t.mandateId} {name(t.mandateId)} — {t.text}
          {t.dueOn && <> (Termin {fmtDate(t.dueOn)})</>}
          <br />
          <button onClick={() => sel.set(t.mandateId)} aria-pressed={sel.id === t.mandateId}>
            {sel.id === t.mandateId
              ? 'Vorgemerkt: unteres Rad springt zum Mandanten'
              : 'Mandant vormerken'}
          </button>
        </div>
      ))}
    </Page>
  );
}
