/*
 * MANUAL measurement of the alarm rate against a REAL list file (round 35). Not part of `npm test` (no real file in the repository, no network):
 *
 *   npm run measure-alarm -- <path to the list file>   (EU XML or own CSV / JSON lines)
 *
 * Builds 2 000 invented persons, 1 000 invented companies and 3 000 disturbed names of the list itself (typo, swapped letters, umlaut spelling,
 * dropped/swapped words, initials, titles, legal form change, case), prints the share of parties with a yellow hit per kind, the rules behind the
 * hits with their 15 most frequent example pairs, and the recall of the disturbed names. The file is read, never copied.
 */
import { readFileSync } from 'node:fs';
import { readSanctionList } from '../src/logic/index.ts';
import { makeCompanies, makeDisturbed, makeGenericCompanies, makePersons } from './alarmData.ts';
import { formatAlarm, formatRecall, measureAlarm, measureRecall } from './alarmMeasure.ts';

const path = process.argv[2];
if (!path) {
  console.error('Usage: npm run measure-alarm -- <list file>');
  process.exit(2);
}
const read = await readSanctionList(readFileSync(path, 'utf8'), { yieldFn: async () => {} });
if (!read.ok) {
  console.error(`List not readable: ${read.error} ${read.message}`);
  process.exit(1);
}
const entries = read.list.entries;
console.log(`Liste: ${entries.length} Eintraege, Stand ${read.list.listDate ?? 'unbekannt'}`);
const t0 = Date.now();
console.log(formatAlarm('Personen', await measureAlarm(entries, makePersons(2000, 11))));
console.log(formatAlarm('Firmen', await measureAlarm(entries, makeCompanies(1000, 12))));
console.log(
  formatAlarm(
    'Firmen mit nur generischen Wörtern',
    await measureAlarm(entries, makeGenericCompanies(300, 14)),
  ),
);
console.log(
  formatRecall(
    measureRecall(entries, makeDisturbed(entries, 3000, 13)),
    Number(process.env.GWG_LOSTSHOWN ?? 25),
  ),
);
console.log(`Dauer ${Math.round((Date.now() - t0) / 1000)} s`);
