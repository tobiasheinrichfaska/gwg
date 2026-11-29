import { readFileSync } from 'node:fs';
import { HELP_TOPICS, helpToMarkdown, searchHelp } from '../src/ui/helpTexts.ts';
import { SANCTION_LIST_MAX_AGE_DAYS } from '../src/logic/sanctionList.ts';
import {
  DUNNING_STEPS,
  RETENTION_YEARS,
  REVIEW_INTERVAL_MONTHS,
  SANCTION_THRESHOLDS,
} from '../src/logic/index.ts';

const text = (id: string): string =>
  (HELP_TOPICS.find((t) => t.id === id)?.blocks ?? []).map((b) => b.text).join('\n');

describe('helpTexts', () => {
  it('has unique, non-empty ids and at least 3 blocks each', () => {
    const ids = HELP_TOPICS.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const t of HELP_TOPICS) {
      expect(t.id).not.toBe('');
      expect(t.title).not.toBe('');
      expect(t.blocks.length).toBeGreaterThanOrEqual(3);
      for (const b of t.blocks) expect(b.text.trim()).not.toBe('');
    }
  });

  it('contains all required topics', () => {
    for (const id of [
      'start',
      'ablauf',
      'aufgaben',
      'mandanten',
      'risiko',
      'mahnung',
      'sanktionen',
      'audit',
      'loeschung',
      'import',
      'sicherung',
      'datenschutz',
      'grenzen',
      'begriffe',
    ])
      expect(HELP_TOPICS.map((t) => t.id)).toContain(id);
  });

  it('quotes the numbers of the config', () => {
    const risk = text('risiko');
    for (const m of Object.values(REVIEW_INTERVAL_MONTHS)) expect(risk).toContain(`${m} Monate`);
    for (const s of DUNNING_STEPS) expect(text('mahnung')).toContain(`Tag ${s.day}`);
    expect(text('loeschung')).toContain(`${RETENTION_YEARS} Jahre`);
    expect(text('loeschung')).toContain(`1. Januar ${2026 + RETENTION_YEARS + 1}`);
    const s = text('sanktionen');
    expect(s).toContain(`${SANCTION_LIST_MAX_AGE_DAYS} Tage`);
    expect(s).toContain(`${Math.round(SANCTION_THRESHOLDS.possible * 100)} %`);
    expect(s).toContain(`${Math.round(SANCTION_THRESHOLDS.strong * 100)} %`);
  });

  it('searchHelp is case- and diacritics-insensitive', () => {
    expect(searchHelp('Mahnleiter').map((t) => t.id)).toContain('mahnung');
    expect(searchHelp('MAHNLEITER').map((t) => t.id)).toContain('mahnung');
    expect(searchHelp('loschung').map((t) => t.id)).toContain('loeschung');
    expect(searchHelp('prüfintervalle').map((t) => t.id)).toContain('risiko');
    expect(searchHelp('  ')).toEqual([]);
    expect(searchHelp('xyzzy-nichts')).toEqual([]);
  });

  it('docs/hilfe.md matches the data', () => {
    const md = readFileSync(new URL('../docs/hilfe.md', import.meta.url), 'utf8');
    expect(md.replace(/\r\n/g, '\n')).toBe(helpToMarkdown());
  });
});
