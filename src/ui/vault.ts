// The ONE vault of the app (module singleton). Imported by `App.tsx` only, so tests of the other modules never create it.
import { createVault } from 'local-vault';
import { GWG_VAULT_CONFIG } from '../io/vaultStore.ts';
import { VAULT_TEXTS_DE } from './texts.ts';

export const vault = createVault({ ...GWG_VAULT_CONFIG, texts: VAULT_TEXTS_DE });
