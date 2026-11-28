import { WheelNav, areaNode, distributor, type PageTable } from 'rad-navi';
import { AccountPage } from './AccountPage.tsx';
import { AuditPage } from './AuditPage.tsx';
import { DataPage } from './DataPage.tsx';
import { VaultGate } from 'local-vault';
import { vault } from './vault.ts';
import { VAULT_TEXTS_DE } from './vaultTexts.ts';
import { HelpPage } from './HelpPage.tsx';
import { MandatesPage } from './MandatesPage.tsx';
import { SanctionsPage } from './SanctionsPage.tsx';
import { TasksPage } from './TasksPage.tsx';
import { SelectProvider, useSelected } from './select.tsx';
import { StoreProvider, useStore } from './store.tsx';

const PAGES: PageTable = {
  aufgaben: { name: 'Aufgaben' },
  mandanten: { name: 'Mandanten' },
  audit: { name: 'Audit' },
  sanktionen: { name: 'Sanktionen' },
  daten: { name: 'Import, Sicherung' },
  konto: { name: 'Benutzer, Passwort' },
  hilfe: { name: 'Hilfe' },
};

/** Areas: Heute · Mandanten · Prüfung · Daten · Hilfe. Pages stand in one area each. */
const TREE = distributor('root', 'GwG-Pflege', [
  areaNode(PAGES, 'heute', 'Heute', ['aufgaben']),
  areaNode(PAGES, 'mand', 'Mandanten', ['mandanten']),
  areaNode(PAGES, 'pruefung', 'Prüfung', ['audit', 'sanktionen']),
  areaNode(PAGES, 'dat', 'Daten', ['daten', 'konto']),
  areaNode(PAGES, 'hil', 'Hilfe', ['hilfe']),
]);

function Pages() {
  const { saveState, lock } = useStore();
  const sel = useSelected();
  return (
    <WheelNav
      tree={TREE}
      pages={PAGES}
      status={`Speicher: ${saveState}`}
      extraAction={{ label: 'Sperren', onActivate: lock }}
      jumpTarget={() => (sel.id ? 'mand/mandanten' : undefined)}
      pageFor={(page) => {
        switch (page) {
          case 'aufgaben':
            return <TasksPage />;
          case 'mandanten':
            return <MandatesPage />;
          case 'audit':
            return <AuditPage />;
          case 'sanktionen':
            return <SanctionsPage />;
          case 'daten':
            return <DataPage />;
          case 'konto':
            return <AccountPage />;
          case 'hilfe':
            return <HelpPage />;
          default:
            return undefined;
        }
      }}
    />
  );
}

export function App() {
  return (
    <VaultGate vault={vault} texts={VAULT_TEXTS_DE}>
      <StoreProvider>
        <SelectProvider>
          <Pages />
        </SelectProvider>
      </StoreProvider>
    </VaultGate>
  );
}
