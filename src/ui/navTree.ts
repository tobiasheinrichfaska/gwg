// The navigation tree (rad-navi): four areas with placeholder pages. Node ids are `<area>/<page>`.
import { areaNode, distributor, type NavNode, type PageTable } from 'rad-navi';
import { NAV_TEXTS as N } from './texts.ts';

/** Every page but 'info', 'liste', 'import' and 'risikogruppen' is `planned` (not built); rad-navi marks those pieces as planned for screen readers. */
export const PAGES: PageTable = {
  liste: { name: N.pages.liste },
  import: { name: N.pages.import },
  beziehungen: { name: N.pages.beziehungen, planned: true },
  rechtsformen: { name: N.pages.rechtsformen, planned: true },
  offene: { name: N.pages.offene, planned: true },
  aufgaben: { name: N.pages.aufgaben, planned: true },
  audit: { name: N.pages.audit, planned: true },
  risikogruppen: { name: N.pages.risikogruppen },
  sicherung: { name: N.pages.sicherung, planned: true },
  protokoll: { name: N.pages.protokoll, planned: true },
  info: { name: N.pages.info },
};

export const NAV_TREE: NavNode = distributor('root', 'gwg', [
  areaNode(PAGES, 'mandanten', N.areas.mandanten, ['liste', 'import']),
  areaNode(PAGES, 'klaeren', N.areas.klaeren, ['beziehungen', 'rechtsformen', 'offene']),
  areaNode(PAGES, 'pflege', N.areas.pflege, ['aufgaben', 'audit', 'risikogruppen']),
  areaNode(PAGES, 'system', N.areas.system, ['sicherung', 'protokoll', 'info']),
]);
