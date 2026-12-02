import { createElement, type ReactElement } from 'react';
import { renderToString } from 'react-dom/server';
import { DEFAULT_TEXTS, createVault, memoryEnvironment } from 'local-vault';
import { DEFAULT_TEXTS as WHEEL_DEFAULTS } from 'rad-navi';
import {
  ExternalChangeScreen,
  LoadErrorScreen,
  LoadingScreen,
  StaleScreen,
  TabTakenScreen,
  type LoadErrorScreenProps,
} from '../src/ui/Screens.tsx';
import { Notices } from '../src/ui/Notices.tsx';
import { PageView } from '../src/ui/Pages.tsx';
import { SessionContext } from '../src/ui/session.ts';
import { ControllerContext } from '../src/ui/state/context.ts';
import { AppController, type Snapshot } from '../src/ui/state/controller.ts';
import { NAV_TREE, PAGES } from '../src/ui/navTree.ts';
import {
  BUILT_PAGES,
  NAV_TEXTS,
  PLACEHOLDER_TEXTS,
  REASON_ACTIONS,
  REASON_TEXTS,
  REPLACEABLE_REASONS,
  VAULT_TEXTS_DE,
  WHEEL_TEXTS_DE,
  formatDateDe,
} from '../src/ui/texts.ts';
import { GWG_VAULT_CONFIG } from '../src/io/vaultStore.ts';
import { ok, type Reason } from '../src/logic/index.ts';
import { MemoryStore } from '../src/logic/index.ts';
import { pagesIn } from 'rad-navi';
import { TODAY } from './storeHelpers.ts';

const html = (e: ReactElement) => renderToString(e).replace(/<!-- -->/g, '');
const decode = (s: string) =>
  s
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'");

const REASONS = Object.keys(REASON_TEXTS) as Reason[];

const errorProps = (over: Partial<LoadErrorScreenProps> = {}): LoadErrorScreenProps => ({
  reason: 'storage-failed',
  canReplace: true,
  replacing: false,
  replaceError: null,
  onReload: () => undefined,
  onReplace: () => undefined,
  ...over,
});

describe('texts', () => {
  it("every field of local-vault's texts is translated (none left as the English default)", () => {
    for (const [key, english] of Object.entries(DEFAULT_TEXTS)) {
      const german = (VAULT_TEXTS_DE as Record<string, unknown>)[key];
      expect(german, key).toBeDefined();
      if (typeof english === 'function') {
        expect(typeof german, key).toBe('function');
        const f = german as (a: number, b: number) => string;
        const e = english as (a: number, b: number) => string;
        expect(f(7, 9), key).not.toBe(e(7, 9));
      } else {
        expect(german, key).not.toBe(english);
        expect(String(german).length, key).toBeGreaterThan(0);
      }
    }
    expect(Object.keys(VAULT_TEXTS_DE).sort()).toEqual(Object.keys(DEFAULT_TEXTS).sort());
  });

  it("every field of rad-navi's texts is translated", () => {
    for (const [key, english] of Object.entries(WHEEL_DEFAULTS)) {
      const german = (WHEEL_TEXTS_DE as unknown as Record<string, unknown>)[key];
      if (typeof english === 'function') {
        expect((german as (n: string) => string)('X')).not.toBe(
          (english as (n: string) => string)('X'),
        );
      } else expect(german, key).not.toBe(english);
    }
  });

  it('every error code has a what-is-wrong text and a what-to-do text', () => {
    expect(REASONS.length).toBeGreaterThan(30);
    for (const r of REASONS) {
      expect(REASON_TEXTS[r].length, r).toBeGreaterThan(10);
      expect(REASON_ACTIONS[r].length, r).toBeGreaterThan(10);
    }
  });

  it('formats a day for display', () => {
    expect(formatDateDe('2026-11-29')).toBe('29.11.2026');
    expect(formatDateDe('kaputt')).toBe('kaputt');
  });
});

describe('navigation tree', () => {
  it('has the five areas with the agreed pages, every page has a placeholder or is the info page', () => {
    expect(NAV_TREE.children?.map((a) => a.name)).toEqual([
      'Mandanten',
      'Klären',
      'Prüfung',
      'Pflege',
      'System',
    ]);
    const names = (i: number) => NAV_TREE.children?.[i]?.children?.map((p) => p.name);
    expect(names(0)).toEqual(['Liste', 'Import']);
    expect(names(1)).toEqual(['Beziehungen', 'Rechtsformen', 'Offene Fälle', 'Prüfziele']);
    expect(names(2)).toEqual(['Sanktionsliste', 'Abgleich']);
    expect(names(3)).toEqual(['Aufgaben', 'Jahresaudit', 'Risikogruppen']);
    expect(names(4)).toEqual(['Sicherung', 'Protokoll', 'Einstellungen / Info']);
    for (const page of pagesIn(NAV_TREE)) {
      expect(BUILT_PAGES.includes(page as never) || page in PLACEHOLDER_TEXTS, page).toBe(true);
      expect(PAGES[page]?.name).toBeTruthy();
    }
  });
});

describe('screens', () => {
  it('loading', () => {
    expect(html(createElement(LoadingScreen))).toContain('wird geladen');
  });

  it.each(REASONS)('load error %s shows its text, its code and an action', (reason) => {
    const out = decode(html(createElement(LoadErrorScreen, errorProps({ reason }))));
    expect(out).toContain(REASON_TEXTS[reason]);
    expect(out).toContain(REASON_ACTIONS[reason]);
    expect(out).toContain(`<code>${reason}</code>`);
    expect(out).toContain('Es wurde nichts verändert und nichts überschrieben.');
    expect(out).toContain('role="alert"');
  });

  it('replacing the data is offered only for a lost pointer, first as a plain button, never as the warning at once', () => {
    expect(REPLACEABLE_REASONS).toEqual(['bad-response']);
    for (const reason of REASONS) {
      const out = decode(html(createElement(LoadErrorScreen, errorProps({ reason }))));
      expect(out.includes('Gespeicherte Daten ersetzen'), reason).toBe(reason === 'bad-response');
      expect(out).not.toContain('Alte Daten sind dann weg');
      expect(out).not.toContain('Ja, alte Daten');
    }
  });

  it('no replace without a known store', () => {
    const out = html(
      createElement(LoadErrorScreen, errorProps({ reason: 'bad-response', canReplace: false })),
    );
    expect(out).not.toContain('Gespeicherte Daten ersetzen');
  });

  it('second stage: warning "alte Daten sind dann weg", a cancel and a confirm button', () => {
    const out = decode(
      html(
        createElement(
          LoadErrorScreen,
          errorProps({ reason: 'bad-response', initialStage: 'confirm' }),
        ),
      ),
    );
    expect(out).toContain('Alte Daten sind dann weg');
    expect(out).toContain('Ja, alte Daten sind dann weg: ersetzen');
    expect(out).toContain('Abbrechen');
    expect(out).toContain('role="alertdialog"');
  });

  it('a failed replace shows its code and the explanation', () => {
    const out = decode(
      html(
        createElement(
          LoadErrorScreen,
          errorProps({ reason: 'bad-checksum', replaceError: 'stale-state' }),
        ),
      ),
    );
    expect(out).toContain('Das Ersetzen war nicht möglich');
    expect(out).toContain('<code>stale-state</code>');
  });

  it('stale state: asks to reload, says another tab saved', () => {
    const out = html(createElement(StaleScreen, { onReload: () => undefined }));
    expect(out).toContain('Ein anderer Tab hat gespeichert');
    expect(out).toContain('Neu laden');
  });

  it('second tab: "gwg ist schon in einem anderen Tab geöffnet"', () => {
    const out = html(createElement(TabTakenScreen, { onRetry: () => undefined }));
    expect(out).toContain('gwg ist schon in einem anderen Tab geöffnet');
  });

  it('external change: start anew only offers reload, keys also offers locking', () => {
    const a = html(
      createElement(ExternalChangeScreen, {
        kind: 'startAnew',
        onReload: () => undefined,
        onLock: () => undefined,
      }),
    );
    expect(a).toContain('neu begonnen');
    expect(a).not.toContain('Sperren und neu anmelden');
    const b = html(
      createElement(ExternalChangeScreen, {
        kind: 'keys',
        onReload: () => undefined,
        onLock: () => undefined,
      }),
    );
    expect(b).toContain('Sperren und neu anmelden');
  });
});

describe('notices', () => {
  const base: Snapshot = {
    phase: 'ready',
    state: null,
    loadError: null,
    recoveredFrom: null,
    leftovers: 0,
    swept: 0,
    saving: false,
    saveError: null,
    replacing: false,
    replaceError: null,
    canReplace: true,
  };
  const notices = (s: Partial<Snapshot>, tabLockUnavailable = false) =>
    decode(
      html(
        createElement(Notices, {
          snapshot: { ...base, ...s },
          tabLockUnavailable,
          onDismissSaveError: () => undefined,
          onDismissRecovered: () => undefined,
          onDismissLeftovers: () => undefined,
        }),
      ),
    );

  it('nothing to say: nothing shown', () => {
    expect(notices({})).toBe('');
  });
  it('recovery is never silent: generation and reason are named, with a prefix word besides colour', () => {
    const out = notices({ recoveredFrom: { generation: 4, reason: 'bad-checksum' } });
    expect(out).toContain('Älterer Stand geladen');
    expect(out).toContain('Generation 4');
    expect(out).toContain(REASON_TEXTS['bad-checksum']);
    expect(out).toContain('Achtung:');
  });
  it('a save error says what failed and that the stored state is unchanged', () => {
    const out = notices({ saveError: 'storage-full' });
    expect(out).toContain('Nicht gespeichert');
    expect(out).toContain(REASON_TEXTS['storage-full']);
    expect(out).toContain('unverändert');
    expect(out).toContain('Fehler:');
  });
  it('leftovers and a missing tab lock are shown', () => {
    expect(notices({ leftovers: 2 })).toContain('2 alte Speicherstände');
    expect(notices({}, true)).toContain('nicht prüfen');
  });
});

describe('pages', () => {
  it('every placeholder page says honestly that it is not built and where it leads', () => {
    for (const id of Object.keys(PLACEHOLDER_TEXTS) as (keyof typeof NAV_TEXTS.pages)[]) {
      const out = decode(html(createElement(PageView, { page: id })));
      expect(out).toContain(NAV_TEXTS.pages[id]);
      expect(out).toContain('Noch nicht gebaut');
      expect(out).toContain(PLACEHOLDER_TEXTS[id]!.what);
      expect(out).toContain(PLACEHOLDER_TEXTS[id]!.leadsTo);
    }
  });

  it('the info page shows version, generation, saved day, mandate count and the backup notice', async () => {
    const vault = createVault(GWG_VAULT_CONFIG, memoryEnvironment());
    await vault.startVault();
    const controller = new AppController(
      () => Promise.resolve(ok({ store: new MemoryStore(), swept: 3 })),
      () => TODAY,
    );
    await controller.start();
    await controller.commit((s) => ({ ...s, mandates: [] }));
    const out = decode(
      html(
        createElement(
          SessionContext.Provider,
          { value: { vault, lock: () => undefined, tabLock: 'held' } },
          createElement(
            ControllerContext.Provider,
            { value: controller },
            createElement(PageView, { page: 'info' }),
          ),
        ),
      ),
    );
    expect(out).toContain('0.1.0');
    expect(out).toContain('data-testid="info-generation">1<');
    expect(out).toContain('29.11.2026');
    expect(out).toContain('data-testid="info-mandates">0<');
    expect(out).toContain('Sicherungen sind nicht verschlüsselt.');
    expect(out).toContain('aktiv');
    expect(out).not.toContain('Leeren Stand jetzt anlegen'); // saved already
    // the lock settings come in German
    expect(out).toContain('App-Sperre');
  });
});
