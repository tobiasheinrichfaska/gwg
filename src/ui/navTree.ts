// The navigation tree (rad-navi): five areas with placeholder pages. Node ids are `<area>/<page>`.
import { areaNode, distributor, type NavNode, type PageTable } from 'rad-navi';
import { NAV_TEXTS as N } from './texts.ts';

/** Every page is built since round 33; a page that is not built yet is marked `planned` (rad-navi marks those pieces as planned for screen readers). */
export const PAGES: PageTable = {
  liste: { name: N.pages.liste },
  import: { name: N.pages.import },
  beziehungen: { name: N.pages.beziehungen },
  rechtsformen: { name: N.pages.rechtsformen },
  offene: { name: N.pages.offene },
  pruefziele: { name: N.pages.pruefziele },
  sanktionsliste: { name: N.pages.sanktionsliste },
  abgleich: { name: N.pages.abgleich },
  aufgaben: { name: N.pages.aufgaben },
  audit: { name: N.pages.audit },
  risikogruppen: { name: N.pages.risikogruppen },
  sicherung: { name: N.pages.sicherung },
  protokoll: { name: N.pages.protokoll },
  info: { name: N.pages.info },
};

export const NAV_TREE: NavNode = distributor('root', 'gwg', [
  areaNode(PAGES, 'mandanten', N.areas.mandanten, ['liste', 'import']),
  areaNode(PAGES, 'klaeren', N.areas.klaeren, [
    'beziehungen',
    'rechtsformen',
    'offene',
    'pruefziele',
  ]),
  areaNode(PAGES, 'pruefung', N.areas.pruefung, ['sanktionsliste', 'abgleich']),
  areaNode(PAGES, 'pflege', N.areas.pflege, ['aufgaben', 'audit', 'risikogruppen']),
  areaNode(PAGES, 'system', N.areas.system, ['sicherung', 'protokoll', 'info']),
]);
