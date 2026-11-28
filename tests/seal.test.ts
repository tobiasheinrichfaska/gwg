import { emptyAppData } from '../src/logic/data.ts';
import type { AppData } from '../src/logic/model.ts';
import { PBKDF2_ITERATIONS, openSealed, sealData, sealedFilename } from '../src/logic/seal.ts';
import { mandate } from './helpers.ts';

const ITER = 1000;
const PW = 'correct horse battery';

function data(): AppData {
  const d = emptyAppData();
  d.mandates.push(mandate(), mandate({ id: '10002', name: 'Beispiel Müller & Söhne ✓' }));
  d.auditsClosed['2025'] = '2026-01-31';
  return d;
}

async function sealed(d = data()): Promise<string> {
  const r = await sealData(d, PW, ITER);
  if (!r.ok) throw new Error('seal failed');
  return r.value;
}

/** Flips one base64 character of `field`'s value (selected by `pick`) so it stays valid base64. */
function tamper(
  text: string,
  pick: (o: Record<string, unknown>) => Record<string, unknown>,
  key: string,
) {
  const o = JSON.parse(text) as Record<string, unknown>;
  const holder = pick(o);
  const s = holder[key] as string;
  const i = Math.floor(s.length / 2);
  holder[key] = s.slice(0, i) + (s[i] === 'A' ? 'B' : 'A') + s.slice(i + 1);
  return JSON.stringify(o);
}

describe('sealData / openSealed', () => {
  it('has a sane default iteration count', () => {
    expect(PBKDF2_ITERATIONS).toBeGreaterThanOrEqual(600_000);
  });

  it('round-trips and produces the documented header', async () => {
    const text = await sealed();
    const o = JSON.parse(text) as Record<string, unknown>;
    expect(o.format).toBe('gwg-sealed');
    expect(o.v).toBe(1);
    expect(o.kdf).toMatchObject({ name: 'PBKDF2', hash: 'SHA-256', iterations: ITER });
    expect(o.cipher).toMatchObject({ name: 'AES-GCM' });
    expect(text).not.toContain('Muster GmbH');
    const r = await openSealed(text, PW);
    expect(r).toEqual({ ok: true, value: data() });
  });

  it('rejects short passwords when sealing', async () => {
    expect(await sealData(data(), '', ITER)).toEqual({ ok: false, reason: 'wrong-password' });
    expect(await sealData(data(), '1234567', ITER)).toEqual({
      ok: false,
      reason: 'wrong-password',
    });
    expect((await sealData(data(), '12345678', ITER)).ok).toBe(true);
  });

  it('fails with a wrong password', async () => {
    expect(await openSealed(await sealed(), 'another password')).toEqual({
      ok: false,
      reason: 'wrong-password',
    });
  });

  it('uses fresh salt and iv per call', async () => {
    const a = JSON.parse(await sealed()) as { kdf: { salt: string }; cipher: { iv: string } };
    const b = JSON.parse(await sealed()) as { kdf: { salt: string }; cipher: { iv: string } };
    expect(a.kdf.salt).not.toBe(b.kdf.salt);
    expect(a.cipher.iv).not.toBe(b.cipher.iv);
  });

  it('detects tampering with data, iv, salt', async () => {
    const text = await sealed();
    const want = { ok: false, reason: 'wrong-password' };
    expect(
      await openSealed(
        tamper(text, (o) => o, 'data'),
        PW,
      ),
    ).toEqual(want);
    expect(
      await openSealed(
        tamper(text, (o) => o.cipher as Record<string, unknown>, 'iv'),
        PW,
      ),
    ).toEqual(want);
    expect(
      await openSealed(
        tamper(text, (o) => o.kdf as Record<string, unknown>, 'salt'),
        PW,
      ),
    ).toEqual(want);
  });

  it('detects a changed iteration count (header is authenticated)', async () => {
    const o = JSON.parse(await sealed()) as { kdf: { iterations: number } };
    o.kdf.iterations = ITER + 1;
    expect((await openSealed(JSON.stringify(o), PW)).ok).toBe(false);
  });

  it('rejects malformed files as bad-backup', async () => {
    const bad = { ok: false, reason: 'bad-backup' };
    const o = JSON.parse(await sealed()) as Record<string, unknown>;
    expect(await openSealed('not json', PW)).toEqual(bad);
    expect(await openSealed('null', PW)).toEqual(bad);
    expect(await openSealed('[]', PW)).toEqual(bad);
    expect(await openSealed(JSON.stringify({ ...o, format: 'other' }), PW)).toEqual(bad);
    expect(await openSealed(JSON.stringify({ ...o, v: 2 }), PW)).toEqual(bad);
    expect(await openSealed(JSON.stringify({ ...o, data: 5 }), PW)).toEqual(bad);
    expect(await openSealed(JSON.stringify({ ...o, data: '!!!' }), PW)).toEqual(bad);
    expect(await openSealed(JSON.stringify({ ...o, kdf: null }), PW)).toEqual(bad);
    expect(
      await openSealed(
        JSON.stringify({ ...o, kdf: { ...(o.kdf as object), iterations: 1e12 } }),
        PW,
      ),
    ).toEqual(bad);
  });

  it('runs decrypted content through validateAppData', async () => {
    const evil = { ...data(), extra: 1 } as unknown as AppData;
    const text = await sealed(evil);
    expect(await openSealed(text, PW)).toEqual({ ok: false, reason: 'bad-backup' });
  });
});

describe('sealedFilename', () => {
  it('builds the backup file name', () => {
    expect(sealedFilename('2026-11-28')).toBe('gwg-sicherung-2026-11-28.gwg.json');
  });
});
