import { isQuotaError, type Vault, type VaultConfig } from 'local-vault';
import {
  STORE_LOCK_NAME,
  StoreError,
  createSerialLock,
  fail,
  isStoreKey,
  isStorePrefix,
  ok,
  type DocumentStore,
  type Result,
} from '../logic/index.ts';

/**
 * Configuration of gwg's vault: blobs only, no slots (a slot is one localStorage text held in memory, far too small for
 * the state).
 *
 * NEVER CHANGE THE PREFIX. It names the IndexedDB database and is bound into the encrypted data: a different prefix
 * opens a different, empty vault, and everything stored under 'gwg' stays behind unreadable for the app.
 */
export const GWG_VAULT_CONFIG: VaultConfig = Object.freeze({ prefix: 'gwg', slots: [] });

const fromVault = (e: unknown): StoreError =>
  e instanceof StoreError
    ? e
    : isQuotaError(e)
      ? new StoreError('storage-full', 'storage is full', e)
      : new StoreError('storage-failed', e instanceof Error ? e.message : 'storage failed', e);

/**
 * The exclusive lock of the store: a Web Lock `<prefix>-<name>` (pattern of local-vault's `<prefix>-vault-blobs`), so a
 * save or the start in one tab never interleaves with one in another tab of the same origin. Without Web Locks (no
 * `navigator.locks`) it falls back to a queue inside this tab: other tabs are NOT covered then, and two tabs of the app
 * can lose a state ("one tab per app", see CLAUDE.md). The lock order is always store lock first, then the vault's own
 * blob lock (taken inside `putBytes`), so the two never wait for each other.
 */
function exclusiveLock(prefix: string): NonNullable<DocumentStore['withExclusive']> {
  const inTab = createSerialLock();
  return async <T>(name: string, fn: () => Promise<T>): Promise<T> => {
    const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
    if (!locks) return inTab(name, fn);
    return (await locks.request(`${prefix}-${name}`, { mode: 'exclusive' }, fn)) as T;
  };
}

/**
 * `DocumentStore` on the blobs of an OPEN vault. Text goes in and out as UTF-8. Every failure (closed vault, a blob that
 * cannot be opened, a full storage, a key outside the blob-name rules) rejects with a `StoreError`: 'storage-full' for a
 * quota error, 'storage-failed' for the rest. Nothing is thrown synchronously and nothing is swallowed.
 */
export function vaultDocumentStore(
  vault: Vault,
  prefix: string = GWG_VAULT_CONFIG.prefix,
): DocumentStore {
  const run = async <T>(check: boolean, work: () => Promise<T>): Promise<T> => {
    if (!check) throw new StoreError('storage-failed', 'invalid key');
    try {
      return await work();
    } catch (e) {
      throw fromVault(e);
    }
  };
  return {
    get: (key) =>
      run(isStoreKey(key), async () => {
        const bytes = await vault.getBytes(key);
        return bytes === undefined ? null : new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      }),
    put: (key, text) =>
      run(isStoreKey(key) && typeof text === 'string', () =>
        vault.putBytes(key, new TextEncoder().encode(text)),
      ),
    delete: (key) => run(isStoreKey(key), () => vault.removeBytes(key)),
    keys: (p = '') => run(isStorePrefix(p), () => vault.listBytes(p)),
    withExclusive: exclusiveLock(prefix),
  };
}

/**
 * Call once after the vault is open (gate passed): removes the blocks an interrupted write left behind (under the store
 * lock, so not while another tab is saving) and hands out the
 * store. A closed vault or a failing sweep is 'storage-failed' (nothing is used then).
 */
export async function startStore(
  vault: Vault,
): Promise<Result<{ store: DocumentStore; swept: number }>> {
  try {
    const store = vaultDocumentStore(vault);
    const { removed } = await (store.withExclusive?.(STORE_LOCK_NAME, () => vault.sweepBlobs()) ??
      vault.sweepBlobs());
    return ok({ store, swept: removed });
  } catch (e) {
    return fail(fromVault(e).reason);
  }
}
