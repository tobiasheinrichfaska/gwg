import { createElement, type ReactElement } from 'react';
import { renderToString } from 'react-dom/server';
import { MemoryStore, ok } from '../src/logic/index.ts';
import { PageView } from '../src/ui/Pages.tsx';
import { ControllerContext } from '../src/ui/state/context.ts';
import { AppController } from '../src/ui/state/controller.ts';
import { IMPORT_UI, LIST_UI } from '../src/ui/texts.ts';
import { mandate } from './helpers.ts';
import { TODAY } from './storeHelpers.ts';

const html = (e: ReactElement) =>
  renderToString(e)
    .replace(/<!-- -->/g, '')
    .replace(/&amp;/g, '&');

async function render(page: string, withMandates: boolean): Promise<string> {
  const c = new AppController(
    () => Promise.resolve(ok({ store: new MemoryStore(), swept: 0 })),
    () => TODAY,
  );
  await c.start();
  if (withMandates)
    await c.commit((s) => ({
      ...s,
      mandates: [
        mandate({ id: '1', name: 'Alt GmbH', lastCheckOn: '2020-01-01' }),
        mandate({
          id: '2',
          name: 'Neu GmbH',
          riskGroupId: null,
          idStatus: 'leer',
          lastCheckOn: null,
        }),
      ],
      issues: [{ id: '1', kind: 'verschwunden', since: TODAY, lastSeen: TODAY, text: 'x' }],
    }));
  return html(
    createElement(ControllerContext.Provider, { value: c }, createElement(PageView, { page })),
  );
}

describe('pages "Liste" and "Import"', () => {
  it('the list of an empty store says so', async () => {
    const out = await render('liste', false);
    expect(out).toContain(LIST_UI.emptyTitle);
    expect(out).not.toContain('Noch nicht gebaut');
  });

  it('the list shows mandates with text flags (not colour alone) and the open-issue count', async () => {
    const out = await render('liste', true);
    expect(out).toContain('1 · Alt GmbH');
    expect(out).toContain('ÜBERFÄLLIG seit');
    expect(out).toContain('Risiko: nicht eingestuft');
    expect(out).toContain(LIST_UI.issuesHint(1));
    expect(out).toContain('2 Mandate');
  });

  it('the import page starts with the file choice, the DATEV hint and no preview', async () => {
    const out = await render('import', false);
    expect(out).toContain(IMPORT_UI.title);
    expect(out).toContain(IMPORT_UI.noFetch);
    expect(out).toContain(IMPORT_UI.mandatesFile);
    expect(out).not.toContain(IMPORT_UI.previewButton);
  });
});
