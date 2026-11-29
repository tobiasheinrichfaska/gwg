import { isQuotaError, type Vault, type VaultConfig } from 'local-vault';
import {
  StoreError,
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
 * `DocumentStore` on the blobs of an OPEN vault. Text goes in and out as UTF-8. Every failure (closed vault, a blob that
 * cannot be opened, a full storage, a key outside the blob-name rules) rejects with a `StoreError`: 'storage-full' for a
 * quota error, 'storage-failed' for the rest. Nothing is thrown synchronously and nothing is swallowed.
 */
export function vaultDocumentStore(vault: Vault): DocumentStore {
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
    keys: (prefix = '') => run(isStorePrefix(prefix), () => vault.listBytes(prefix)),
  };
}

/**
 * Call once after the vault is open (gate passed): removes the blocks an interrupted write left behind and hands out the
 * store. A closed vault or a failing sweep is 'storage-failed' (nothing is used then).
 */
export async function startStore(
  vault: Vault,
): Promise<Result<{ store: DocumentStore; swept: number }>> {
  try {
    const { removed } = await vault.sweepBlobs();
    return ok({ store: vaultDocumentStore(vault), swept: removed });
  } catch (e) {
    return fail(fromVault(e).reason);
  }
}
