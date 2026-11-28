import { createVault } from 'local-vault';
import { VAULT_TEXTS_DE } from './vaultTexts.ts';

/**
 * One vault for the whole app (decision 2026-11-28, corrected after review): `local-vault` in users mode, so
 * nothing opens without a passphrase (the data is client data). Slot `data` holds the `AppData` JSON;
 * the public sanctions index is an encrypted blob.
 */
export const vault = createVault({
  prefix: 'gwg',
  slots: ['data'],
  mode: 'users',
  texts: VAULT_TEXTS_DE,
});
export const INDEX_BLOB = 'sanction-index';
