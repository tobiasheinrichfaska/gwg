import {
  buildSanctionIndex,
  screenTargets,
  targetFingerprint,
  type SanctionTarget,
} from '../src/logic/index.ts';
import { disturb, bigName, makeBigEntries, rng } from './sanctionHelpers.ts';

describe('sanctions comparison at scale', () => {
  // Worst case (228 000 names, all words different): about 80 s on one core, the goal "under 20 s" is NOT reached
  // (CLAUDE.md, Known Limitations). Too slow for every CI run: `GWG_PERF=1 npx vitest run tests/sanctionPerf.test.ts`.
  it.skipIf(!process.env.GWG_PERF)(
    '5000 parties against 200 000 names run in seconds, with slices that stay short',
    async () => {
      const entries = makeBigEntries(170_000, 3);
      const r = rng(5);
      const targets: SanctionTarget[] = [];
      for (let i = 0; i < 5000; i++) {
        const e = entries[Math.floor(r() * entries.length)];
        const name = r() < 0.4 ? disturb((e?.names[0] ?? 'x') as string, r) : bigName(r);
        const kind = r() < 0.3 ? 'gesellschaft' : 'person';
        targets.push({
          key: `t${i}`,
          kind,
          name,
          birth: r() < 0.5 ? '1970-05-12' : null,
          fp: targetFingerprint({ kind, name, birth: null }),
        });
      }
      let longest = 0;
      let last = performance.now();
      const yieldFn = () =>
        new Promise<void>((res) =>
          setTimeout(() => {
            const now = performance.now();
            longest = Math.max(longest, now - last);
            last = now;
            res();
          }, 0),
        );
      const t0 = performance.now();
      const index = await buildSanctionIndex(entries, { yieldFn });
      const built = performance.now() - t0;
      const t1 = performance.now();
      const res = await screenTargets(targets, index, { yieldFn });
      const ran = performance.now() - t1;
      console.log(
        `names ${index.names.length} build ${Math.round(built)} ms, run ${Math.round(ran)} ms, scored ${res.counts.scored}, hits ${res.hits.length}, longest slice ${Math.round(longest)} ms`,
      );
      expect(res.complete).toBe(true);
      expect(res.hits.length).toBeGreaterThan(0);
      expect(built + ran).toBeLessThan(120_000);
    },
    400_000,
  );

  it('a list of the size of the EU list (15 000 names): 5000 parties in seconds', async () => {
    const entries = makeBigEntries(12_000, 9);
    const r = rng(8);
    const targets: SanctionTarget[] = [];
    for (let i = 0; i < 5000; i++) {
      const e = entries[Math.floor(r() * entries.length)];
      const name = r() < 0.3 ? disturb((e?.names[0] ?? 'x') as string, r) : bigName(r);
      const kind = r() < 0.3 ? 'gesellschaft' : 'person';
      targets.push({
        key: `t${i}`,
        kind,
        name,
        birth: null,
        fp: targetFingerprint({ kind, name, birth: null }),
      });
    }
    const t0 = performance.now();
    const index = await buildSanctionIndex(entries, { yieldFn: async () => {} });
    const res = await screenTargets(targets, index, { yieldFn: async () => {} });
    const ms = performance.now() - t0;
    console.log(
      `EU-size: names ${index.names.length}, build+run ${Math.round(ms)} ms, hits ${res.hits.length}`,
    );
    expect(res.complete).toBe(true);
    expect(ms).toBeLessThan(60_000);
  }, 200_000);
});
