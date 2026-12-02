import {
  SANCTION_THRESHOLDS,
  buildSanctionIndex,
  candidateNames,
  companyNameSimilarity,
  nameSimilarity,
  ratio,
  tokensOf,
} from '../src/logic/index.ts';
import { disturb, makeEntries, randomName, rng } from './sanctionHelpers.ts';

const P = SANCTION_THRESHOLDS.possible;

describe('sanctions index: candidates are a superset of the brute force', () => {
  it('finds every pair at or above the threshold (persons and companies)', async () => {
    const entries = makeEntries(260, 7);
    const index = await buildSanctionIndex(entries, { yieldFn: async () => {} });
    const r = rng(99);
    const targets: { kind: 'person' | 'gesellschaft'; name: string }[] = [];
    for (let i = 0; i < 4800; i++) {
      const e = entries[Math.floor(r() * entries.length)];
      const base = (e?.names[Math.floor(r() * (e?.names.length ?? 1))] ?? 'x') as string;
      const roll = r();
      targets.push({
        kind: r() < 0.4 ? 'gesellschaft' : 'person',
        name: roll < 0.65 ? disturb(base, r) : roll < 0.8 ? base : randomName(r),
      });
    }
    // also some short names
    for (let i = 0; i < 400; i++)
      targets.push({
        kind: 'person',
        name: ['Li', 'Wu', 'Ana', 'Bo Li', 'Ali', 'Lee Ng', 'Xu', 'Jo Ka'][i % 8] as string,
      });
    const stats = {
      pairs: 0,
      hits: 0,
      whole: 0,
      token: 0,
      cjkOrContain: 0,
      company: 0,
      targets: 0,
      missed: 0,
    };
    const sl = undefined;
    void sl;
    for (const t of targets) {
      if (Number.isNaN(nameSimilarity(t.name, t.name))) continue;
      stats.targets++;
      const cands = await candidateNames(index, t);
      for (let n = 0; n < index.names.length; n++) {
        const name = index.names[n] as string;
        const sim =
          t.kind === 'gesellschaft'
            ? companyNameSimilarity(t.name, name)
            : nameSimilarity(t.name, name);
        if (sim >= P) {
          stats.hits++;
          const whole = ratio(
            [...tokensOf(t.name)].sort().join(' '),
            [...tokensOf(name)].sort().join(' '),
          );
          if (whole >= P) stats.whole++;
          else if (nameSimilarity(t.name, name) >= P) stats.token++;
          else stats.company++;
          if (!cands.has(n)) {
            stats.missed++;
            expect.soft(`${t.kind}:${t.name} / ${name}`).toBe('found');
          }
        }
      }
      stats.pairs += index.names.length;
    }
    // the cases really occur
    expect(stats.hits).toBeGreaterThan(1000);
    expect(stats.whole).toBeGreaterThan(200);
    expect(stats.token).toBeGreaterThan(100);
    expect(stats.company).toBeGreaterThan(0);
    expect(stats.missed).toBe(0);
  }, 600_000);
});
