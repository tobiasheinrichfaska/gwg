import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { MemoryStore, ok } from '../src/logic/index.ts';
import { PageView } from '../src/ui/Pages.tsx';
import { ControllerContext } from '../src/ui/state/context.ts';
import { AppController } from '../src/ui/state/controller.ts';
import { CLARIFY_UI as C, NAV_TEXTS } from '../src/ui/texts.ts';
import { NAV_TREE, PAGES } from '../src/ui/navTree.ts';
import { holding, stateWith } from './clarifyHelpers.ts';
import { TODAY } from './storeHelpers.ts';

const render = async (withSnapshot: boolean) => {
  const c = new AppController(
    () => Promise.resolve(ok({ store: new MemoryStore(), swept: 0 })),
    () => TODAY,
  );
  await c.start();
  if (withSnapshot) await c.commit(stateWith(holding().snapshot));
  return renderToString(
    createElement(
      ControllerContext.Provider,
      { value: c },
      createElement(PageView, { page: 'beziehungen' }),
    ),
  )
    .replace(/<!-- -->/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'");
};

describe('page "Klären › Beziehungen"', () => {
  it('without stored relations it says so and points to the import', async () => {
    const out = await render(false);
    expect(out).toContain(C.noSnapshotTitle);
    expect(out).not.toContain('Noch nicht gebaut');
  });

  it('shows the open count, the warning, the numbers, groups and cards with text, not colour alone', async () => {
    const out = await render(true);
    expect(out).toContain('Offen: 3');
    expect(out).toContain(C.warnNotRelevant);
    expect(out).toContain(C.reasons['unbekannte-rolle']);
    expect(out).toContain('Erika Beispiel');
    expect(out).toContain('Max Beispiel');
    expect(out).toContain('Ehemann');
    expect(out).toContain(C.groupCaution);
    expect(out).toContain('Mandat 10001');
    expect(out).toContain(C.actionNotRelevant);
    expect(out).toContain(C.actionRule);
    expect(out).toContain(C.noise);
  });

  it('the navigation pages of the area are built, not planned', () => {
    expect(PAGES.beziehungen).toEqual({ name: NAV_TEXTS.pages.beziehungen });
    expect(PAGES.rechtsformen).toEqual({ name: NAV_TEXTS.pages.rechtsformen });
    expect(PAGES.offene).toEqual({ name: NAV_TEXTS.pages.offene });
    expect(PAGES.pruefziele).toEqual({ name: NAV_TEXTS.pages.pruefziele });
    expect(NAV_TREE).toBeTruthy();
  });

  it('every visible text is German (no raw reason code leaks)', () => {
    for (const r of Object.keys(C.reasons)) expect(C.reasons[r]).toMatch(/[a-zäöü]{4}/);
    for (const [k, t] of Object.entries(C.panelText)) expect(t.length, k).toBeGreaterThan(20);
    for (const k of Object.keys(C.panelTitle)) expect(C.savedKinds[k], k).toBeTruthy();
  });
});
