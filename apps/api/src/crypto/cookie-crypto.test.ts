import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { base64UrlToBytes, bytesToBase64Url, randomBytes } from '../encoding.ts';
import { createSealer } from './cookie-crypto.ts';

const schema = z.object({ token: z.string(), n: z.number() });
const payload = { token: 'gho_secret', n: 42 };

function flipByte(token: string, partIndex: number, byteIndex: number): string {
  const parts = token.split('.');
  const bytes = base64UrlToBytes(parts[partIndex] ?? '');
  if (!bytes) throw new Error('bad test token');
  bytes[byteIndex] = (bytes[byteIndex] ?? 0) ^ 0x01;
  parts[partIndex] = bytesToBase64Url(bytes);
  return parts.join('.');
}

describe('cookie crypto', () => {
  const secret = randomBytes(32);

  it('round-trips a payload', async () => {
    const sealer = await createSealer({ purpose: 'session', current: secret });
    const token = await sealer.seal(payload, 60);
    expect(token.startsWith('v1.')).toBe(true);
    const opened = await sealer.open(token, schema);
    expect(opened?.payload).toEqual(payload);
  });

  it('does not leak the plaintext into the token', async () => {
    const sealer = await createSealer({ purpose: 'session', current: secret });
    const token = await sealer.seal(payload, 60);
    expect(token).not.toContain('gho_secret');
    expect(atob(token.split('.')[2]!.replace(/-/g, '+').replace(/_/g, '/') + '==')).not.toContain(
      'gho_secret',
    );
  });

  it('uses a fresh IV for every seal', async () => {
    const sealer = await createSealer({ purpose: 'session', current: secret });
    const a = await sealer.seal(payload, 60);
    const b = await sealer.seal(payload, 60);
    expect(a.split('.')[1]).not.toBe(b.split('.')[1]);
    expect(a).not.toBe(b);
  });

  it('rejects a tampered ciphertext, tag or IV', async () => {
    const sealer = await createSealer({ purpose: 'session', current: secret });
    const token = await sealer.seal(payload, 60);
    expect(await sealer.open(flipByte(token, 2, 0), schema)).toBeNull();
    const ctLength = base64UrlToBytes(token.split('.')[2]!)!.length;
    expect(await sealer.open(flipByte(token, 2, ctLength - 1), schema)).toBeNull();
    expect(await sealer.open(flipByte(token, 1, 0), schema)).toBeNull();
  });

  it('rejects malformed tokens', async () => {
    const sealer = await createSealer({ purpose: 'session', current: secret });
    for (const bad of [
      '',
      'v1',
      'v1..',
      'v2.a.b',
      'v1.!!!.???',
      'v1.AAAA.AAAA',
      'x'.repeat(9000),
    ]) {
      expect(await sealer.open(bad, schema)).toBeNull();
    }
  });

  it('rejects a token sealed with another secret', async () => {
    const a = await createSealer({ purpose: 'session', current: secret });
    const b = await createSealer({ purpose: 'session', current: randomBytes(32) });
    expect(await b.open(await a.seal(payload, 60), schema)).toBeNull();
  });

  it('binds the purpose: an oauth cookie cannot be replayed as a session', async () => {
    const oauth = await createSealer({ purpose: 'oauth', current: secret });
    const session = await createSealer({ purpose: 'session', current: secret });
    expect(await session.open(await oauth.seal(payload, 60), schema)).toBeNull();
  });

  it('rejects expired envelopes', async () => {
    let now = 1_000_000;
    const sealer = await createSealer({ purpose: 'session', current: secret, now: () => now });
    const token = await sealer.seal(payload, 10);
    now += 9_999;
    expect(await sealer.open(token, schema)).not.toBeNull();
    now += 1;
    expect(await sealer.open(token, schema)).toBeNull();
  });

  it('rejects payloads that fail the schema', async () => {
    const sealer = await createSealer({ purpose: 'session', current: secret });
    const token = await sealer.seal({ token: 1 }, 60);
    expect(await sealer.open(token, schema)).toBeNull();
  });

  it('supports rotation: opens cookies sealed with the previous secret', async () => {
    const oldSecret = randomBytes(32);
    const before = await createSealer({ purpose: 'session', current: oldSecret });
    const oldToken = await before.seal(payload, 60);

    const rotated = await createSealer({
      purpose: 'session',
      current: secret,
      previous: oldSecret,
    });
    expect((await rotated.open(oldToken, schema))?.payload).toEqual(payload);

    // New cookies are sealed with the current secret only.
    const newToken = await rotated.seal(payload, 60);
    expect(await before.open(newToken, schema)).toBeNull();
    const currentOnly = await createSealer({ purpose: 'session', current: secret });
    expect((await currentOnly.open(newToken, schema))?.payload).toEqual(payload);
  });

  it('keeps a realistic session cookie well under 4 KB', async () => {
    const sealer = await createSealer({ purpose: 'session', current: secret });
    const token = await sealer.seal(
      {
        accessToken: `ghu_${'a'.repeat(36)}`,
        refreshToken: `ghr_${'b'.repeat(76)}`,
        expiresAt: Date.now(),
        refreshTokenExpiresAt: Date.now(),
        login: 'a-fairly-long-github-login-name-xxxxxxx',
        name: 'A Person With A Long Display Name',
        avatarUrl: 'https://avatars.githubusercontent.com/u/123456789?v=4',
      },
      60,
    );
    expect(token.length).toBeLessThan(1024);
  });
});
