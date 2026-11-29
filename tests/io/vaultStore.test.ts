import { vi } from 'vitest';
import { createVault, memoryEnvironment, type Vault, type VaultEnvironment } from 'local-vault';
import { GWG_VAULT_CONFIG, startStore, vaultDocumentStore } from '../../src/io/vaultStore.ts';
import {
  PART_NAMES,
  StoreError,
  isStoreKey,
  loadState,
  saveState,
  type AppState,
  type DocumentStore,
} from '../../src/logic/index.ts';
import { randomMandate, randomState, rng, value } from '../storeHelpers.ts';

async function openVault(env: VaultEnvironment = memoryEnvironment()): Promise<Vault> {
  const vault = createVault(GWG_VAULT_CONFIG, env);
  const started = await vault.startVault();
  expect(started.kind).toBe('open');
  return vault;
}

const quotaError = () => Object.assign(new Error('full'), { name: 'QuotaExceededError' });

describe('GWG_VAULT_CONFIG', () => {
  it('is blobs only under the prefix "gwg" (never change the prefix)', () => {
    expect(GWG_VAULT_CONFIG.prefix).toBe('gwg');
    expect(GWG_VAULT_CONFIG.slots).toEqual([]);
    expect(Object.isFrozen(GWG_VAULT_CONFIG)).toBe(true);
  });
});

describe('vaultDocumentStore', () => {
  it('round trip of text incl. umlauts, emoji and an empty text; missing key is null', async () => {
    const store = vaultDocumentStore(await openVault());
    for (const text of ['', 'Müller & Söhne GmbH – ß ✓ 😀', 'x'.repeat(5_000_000)]) {
      await store.put('doc/a', text);
      expect(await store.get('doc/a')).toBe(text);
    }
    expect(await store.get('doc/missing')).toBeNull();
  });
  it('keys with and without prefix, sorted; delete removes, deleting a missing key is fine', async () => {
    const store = vaultDocumentStore(await openVault());
    for (const k of ['state/b', 'state/a', 'other/x']) await store.put(k, k);
    expect(await store.keys()).toEqual(['other/x', 'state/a', 'state/b']);
    expect(await store.keys('state/')).toEqual(['state/a', 'state/b']);
    await store.delete('state/a');
    await store.delete('state/never');
    expect(await store.keys('state/')).toEqual(['state/b']);
  });
  it('an invalid key or prefix rejects with a StoreError, nothing is thrown synchronously', async () => {
    const vault = await openVault();
    const store = vaultDocumentStore(vault);
    for (const key of ['', 'Upper', '/x', 'a b', 'x'.repeat(201)]) {
      let p: Promise<unknown> | undefined;
      expect(() => (p = store.get(key))).not.toThrow();
      await expect(p).rejects.toBeInstanceOf(StoreError);
      await expect(store.put(key, 'x')).rejects.toMatchObject({ reason: 'storage-failed' });
      await expect(store.delete(key)).rejects.toBeInstanceOf(StoreError);
    }
    await expect(store.keys('Upper')).rejects.toBeInstanceOf(StoreError);
    expect(await vault.listBytes()).toEqual([]);
  });
  it('a closed vault: every call rejects with storage-failed, the state functions return the code', async () => {
    const vault = createVault(GWG_VAULT_CONFIG, memoryEnvironment()); // never started
    const store = vaultDocumentStore(vault);
    await expect(store.get('a')).rejects.toMatchObject({ reason: 'storage-failed' });
    await expect(store.put('a', 'x')).rejects.toMatchObject({ reason: 'storage-failed' });
    expect(await loadState(store)).toEqual({ ok: false, reason: 'storage-failed' });
    expect(await saveState(store, randomState(rng(1), 2))).toEqual({
      ok: false,
      reason: 'storage-failed',
    });
    expect(await startStore(vault)).toEqual({ ok: false, reason: 'storage-failed' });
  });
  it('closing the vault later stops reads and writes the same way', async () => {
    const vault = await openVault();
    const store = vaultDocumentStore(vault);
    await store.put('a', 'x');
    await vault.close();
    await expect(store.get('a')).rejects.toMatchObject({ reason: 'storage-failed' });
  });
  it('a blob that cannot be opened is storage-failed (not a silent null)', async () => {
    const env = memoryEnvironment();
    const store = vaultDocumentStore(await openVault(env));
    await store.put('doc/a', 'hello');
    for (const [k, rec] of env.blobs)
      env.blobs.set(k, { ...rec, ct: new Uint8Array(rec.ct.length) });
    await expect(store.get('doc/a')).rejects.toMatchObject({ reason: 'storage-failed' });
  });
  it('a full storage (quota) is storage-full, the old content stays', async () => {
    const env = memoryEnvironment();
    let full = false;
    const flaky: VaultEnvironment = {
      ...env,
      writeBlob: async (k, r) => {
        if (full) throw quotaError();
        return env.writeBlob(k, r);
      },
    };
    const store = vaultDocumentStore(await openVault(flaky));
    await store.put('doc/a', 'old');
    full = true;
    await expect(store.put('doc/a', 'new')).rejects.toMatchObject({ reason: 'storage-full' });
    full = false;
    expect(await store.get('doc/a')).toBe('old');
  });
  it('saveState on a full storage returns storage-full and the old state stays readable', async () => {
    const env = memoryEnvironment();
    let failAfter = Infinity;
    let writes = 0;
    const flaky: VaultEnvironment = {
      ...env,
      writeBlob: async (k, r) => {
        if (writes++ >= failAfter) throw quotaError();
        return env.writeBlob(k, r);
      },
    };
    const store = vaultDocumentStore(await openVault(flaky));
    const A = randomState(rng(7), 20);
    value(await saveState(store, A));
    for (let k = 0; k <= PART_NAMES.length; k++) {
      writes = 0;
      failAfter = k; // the (k+1)-th blob write of the save runs into the quota
      const r = await saveState(store, randomState(rng(8), 20));
      expect(r).toEqual({ ok: false, reason: 'storage-full' });
      const l = value(await loadState(store));
      expect(l?.recoveredFrom).toBeNull();
      expect(l?.state.mandates).toEqual(A.mandates);
    }
  });
});

describe('startStore', () => {
  it('sweeps the leftovers of an interrupted write and hands out a working store', async () => {
    const env = memoryEnvironment();
    const vault = await openVault(env);
    await vault.putBytes('doc/a', new Uint8Array([1, 2, 3]));
    // a block without a head: what a tab closed in the middle of a write leaves behind
    const [, record] = [...env.blobs.entries()][0]!;
    env.blobs.set('~doc/gone#00000000000000a1#0', { ...record });
    const started = value(await startStore(vault));
    expect(started.swept).toBe(1);
    expect(env.blobs.has('~doc/gone#00000000000000a1#0')).toBe(false);
    expect(await started.store.keys()).toEqual(['doc/a']);
    expect(value(await startStore(vault)).swept).toBe(0);
  });
});

describe('state over the vault (end to end)', () => {
  it('2000 mandates: save, load from a second vault instance on the same storage, backup-free', async () => {
    const env = memoryEnvironment();
    const store = vaultDocumentStore(await openVault(env));
    const rnd = rng(77);
    const s: AppState = randomState(rnd, 0);
    s.mandates = Array.from({ length: 2000 }, (_, i) => randomMandate(rnd, i, ['gmbh', 'ug']));
    s.legalFormBook = { version: 1, forms: [], aliasAdditions: [] };
    const saved = value(await saveState(store, s));
    expect(saved.generation).toBe(1);
    // the stored keys are valid blob names and the blobs are encrypted (no plain mandate text in the storage)
    for (const k of await store.keys()) expect(isStoreKey(k)).toBe(true);
    const raw = JSON.stringify([...env.blobs.values()]);
    expect(raw).not.toContain('Muster 1999');

    const again = vaultDocumentStore(await openVault(env)); // as after a reload: same device key
    const l = value(await loadState(again));
    expect(l?.recoveredFrom).toBeNull();
    expect(l?.state.mandates).toEqual(s.mandates);
    expect(l?.state.generation).toBe(1);
  }, 60_000);
  it('a failure at every blob write of a save: the old state is still readable through the vault', async () => {
    const env = memoryEnvironment();
    let failAt = -1;
    let writes = 0;
    const flaky: VaultEnvironment = {
      ...env,
      writeBlob: async (k, r) => {
        if (writes++ === failAt) throw new Error('disk error');
        return env.writeBlob(k, r);
      },
    };
    const store = vaultDocumentStore(await openVault(flaky));
    const A = randomState(rng(80), 30);
    const B = randomState(rng(81), 30);
    value(await saveState(store, A));
    for (let k = 0; k < (PART_NAMES.length + 1) * 3; k++) {
      writes = 0;
      failAt = k;
      const r = await saveState(store, B, { expectedGeneration: 1 });
      if (r.ok) break; // k is beyond the writes of one save (block writes count too)
      expect(r.reason).toBe('storage-failed');
      const l = value(await loadState(store));
      expect(l?.recoveredFrom).toBeNull();
      expect(l?.state.mandates).toEqual(A.mandates);
      expect(l?.state.generation).toBe(1);
    }
    failAt = -1;
    const now = value(await loadState(store))!.state.generation;
    value(await saveState(store, B, { expectedGeneration: now }));
    expect(value(await loadState(store))?.state.mandates).toEqual(B.mandates);
  }, 60_000);
  it('damage inside the vault falls back to the previous generation with recoveredFrom', async () => {
    const env = memoryEnvironment();
    const vault = await openVault(env);
    const store: DocumentStore = vaultDocumentStore(vault);
    const A = randomState(rng(90), 10);
    const B = randomState(rng(91), 10);
    value(await saveState(store, A));
    value(await saveState(store, B));
    // remove one part of the newest generation behind the vault's back
    await vault.removeBytes('state/g2/mandates');
    const l = value(await loadState(store));
    expect(l?.recoveredFrom?.generation).toBe(2);
    expect(l?.state.mandates).toEqual(A.mandates);
  });
});

describe('exclusive lock of the store (B1)', () => {
  /** A stand-in for `navigator.locks`: exclusive requests of one name run one after the other. */
  const fakeLocks = () => {
    const names: string[] = [];
    const tails = new Map<string, Promise<unknown>>();
    const request = (name: string, options: { mode: string }, fn: () => Promise<unknown>) => {
      names.push(`${name}:${options.mode}`);
      const run = (tails.get(name) ?? Promise.resolve()).then(fn);
      tails.set(
        name,
        run.catch(() => undefined),
      );
      return run;
    };
    return { names, locks: { request } };
  };
  afterEach(() => vi.unstubAllGlobals());

  it('uses the Web Lock "gwg-store" (exclusive) for saveState and startStore', async () => {
    const { names, locks } = fakeLocks();
    vi.stubGlobal('navigator', { locks });
    const vault = await openVault();
    const { store } = value(await startStore(vault));
    value(await saveState(store, randomState(rng(200), 3)));
    expect(names).toEqual(['gwg-store:exclusive', 'gwg-store:exclusive']);
  });

  it('two stores on the same vault, 30 random parallel saves: one wins, the other is stale, no state is lost', async () => {
    const { locks } = fakeLocks();
    vi.stubGlobal('navigator', { locks });
    const rnd = rng(31);
    for (let run = 0; run < 30; run++) {
      const env = memoryEnvironment();
      const t1 = vaultDocumentStore(await openVault(env));
      const t2 = vaultDocumentStore(await openVault(env));
      value(await saveState(t1, randomState(rng(run), 3)));
      const g = value(await loadState(t1))!.state.generation;
      const A = randomState(rng(1000 + run), 3);
      const B = randomState(rng(2000 + run), 3);
      const wait = async (n: number) => {
        for (let i = 0; i < n; i++) await Promise.resolve();
      };
      const [ra, rb] = await Promise.all([
        wait(Math.floor(rnd() * 30)).then(() => saveState(t1, A, { expectedGeneration: g })),
        wait(Math.floor(rnd() * 30)).then(() => saveState(t2, B, { expectedGeneration: g })),
      ]);
      expect([ra.ok, rb.ok].filter(Boolean)).toHaveLength(1);
      expect(ra.ok ? rb : ra).toEqual({ ok: false, reason: 'stale-state' });
      const l = value(await loadState(t1))!;
      expect(l.recoveredFrom).toBeNull();
      expect(l.state.generation).toBe(g + 1);
      expect(l.state.mandates).toEqual((ra.ok ? A : B).mandates);
    }
  }, 120_000);

  it('without Web Locks it falls back to a queue inside the tab (other tabs are not covered)', async () => {
    vi.stubGlobal('navigator', {});
    const env = memoryEnvironment();
    const store = vaultDocumentStore(await openVault(env));
    const g = 0;
    const rs = await Promise.all([
      saveState(store, randomState(rng(1), 2), { expectedGeneration: g }),
      saveState(store, randomState(rng(2), 2), { expectedGeneration: g }),
    ]);
    expect(rs.filter((r) => r.ok)).toHaveLength(1);
    expect(rs.find((r) => !r.ok)).toEqual({ ok: false, reason: 'stale-state' });
  });
});
