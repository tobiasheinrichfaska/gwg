import { validateAppData } from './data.ts';
import { fail, ok, type AppData, type DateKey, type Result } from './model.ts';

/** PBKDF2-HMAC-SHA-256 iterations (OWASP 2023 recommendation). Tests may pass a lower value. */
export const PBKDF2_ITERATIONS = 600_000;
export const MIN_PASSWORD_LENGTH = 8;
/** Upper bound accepted when opening, so a hostile file cannot stall the browser. */
const MAX_ITERATIONS = 10_000_000;
const SALT_BYTES = 16;
const IV_BYTES = 12;

interface Header {
  format: 'gwg-sealed';
  v: 1;
  kdf: { name: 'PBKDF2'; hash: 'SHA-256'; iterations: number; salt: string };
  cipher: { name: 'AES-GCM'; iv: string };
}

function toB64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(s);
}

function fromB64(s: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(s) || s.length % 4 !== 0) return null;
  try {
    const bin = atob(s);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

/** Fixed-order serialization of the header: the AES-GCM additional data, so any change is detected. */
function aad(h: Header): Uint8Array<ArrayBuffer> {
  const canonical = JSON.stringify({
    format: h.format,
    v: h.v,
    kdf: h.kdf,
    cipher: h.cipher,
  });
  return new TextEncoder().encode(canonical);
}

async function deriveKey(
  password: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number,
): Promise<CryptoKey> {
  const subtle = globalThis.crypto.subtle;
  const base = await subtle.importKey(
    'raw',
    new TextEncoder().encode(password.normalize('NFC')),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

/** Encrypts the data with a password; returns the text of the backup file. */
export async function sealData(
  data: AppData,
  password: string,
  iterations: number = PBKDF2_ITERATIONS,
): Promise<Result<string>> {
  if (password.length < MIN_PASSWORD_LENGTH) return fail('wrong-password');
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const header: Header = {
    format: 'gwg-sealed',
    v: 1,
    kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations, salt: toB64(salt) },
    cipher: { name: 'AES-GCM', iv: toB64(iv) },
  };
  const key = await deriveKey(password, salt, iterations);
  const plain = new TextEncoder().encode(JSON.stringify(data));
  const cipher = await globalThis.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: aad(header) },
    key,
    plain,
  );
  return ok(JSON.stringify({ ...header, data: toB64(new Uint8Array(cipher)) }));
}

function parseHeader(raw: unknown): { header: Header; data: Uint8Array<ArrayBuffer> } | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (r.format !== 'gwg-sealed' || r.v !== 1) return null;
  const kdf = r.kdf as Record<string, unknown> | null;
  const cipher = r.cipher as Record<string, unknown> | null;
  if (typeof kdf !== 'object' || kdf === null || typeof cipher !== 'object' || cipher === null) {
    return null;
  }
  const iterations = kdf.iterations;
  if (kdf.name !== 'PBKDF2' || kdf.hash !== 'SHA-256' || cipher.name !== 'AES-GCM') return null;
  if (typeof iterations !== 'number' || !Number.isInteger(iterations)) return null;
  if (iterations < 1 || iterations > MAX_ITERATIONS) return null;
  if (typeof kdf.salt !== 'string' || typeof cipher.iv !== 'string') return null;
  if (typeof r.data !== 'string') return null;
  const salt = fromB64(kdf.salt);
  const iv = fromB64(cipher.iv);
  const data = fromB64(r.data);
  if (!salt || salt.length !== SALT_BYTES || !iv || iv.length !== IV_BYTES || !data) return null;
  return {
    header: {
      format: 'gwg-sealed',
      v: 1,
      kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations, salt: kdf.salt },
      cipher: { name: 'AES-GCM', iv: cipher.iv },
    },
    data,
  };
}

/**
 * Decrypts and validates a backup file. 'bad-backup' = not a (supported) backup file or the content
 * is invalid; 'wrong-password' = decryption failed (wrong password or the file was altered).
 */
export async function openSealed(text: string, password: string): Promise<Result<AppData>> {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return fail('bad-backup');
  }
  const parsed = parseHeader(json);
  if (!parsed) return fail('bad-backup');
  const { header, data } = parsed;

  let plain: ArrayBuffer;
  try {
    const key = await deriveKey(
      password,
      fromB64(header.kdf.salt) as Uint8Array<ArrayBuffer>,
      header.kdf.iterations,
    );
    plain = await globalThis.crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: fromB64(header.cipher.iv) as Uint8Array<ArrayBuffer>,
        additionalData: aad(header),
      },
      key,
      data,
    );
  } catch {
    return fail('wrong-password');
  }

  let content: unknown;
  try {
    content = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(plain));
  } catch {
    return fail('bad-backup');
  }
  return validateAppData(content);
}

export function sealedFilename(today: DateKey): string {
  return `gwg-sicherung-${today}.gwg.json`;
}
