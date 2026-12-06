/**
 * Authenticated encryption for cookie values (AES-256-GCM, Web Crypto).
 *
 * - One key per purpose, derived with HKDF-SHA256 from SESSION_SECRET (DECISIONS.md D-011).
 * - Fresh random 96-bit IV per seal. The purpose string is bound as additional authenticated data.
 * - Format: `v1.<base64url iv>.<base64url ciphertext||tag>`.
 * - The sealed envelope carries `iat`/`exp`, checked after decryption.
 * - Rotation: seal with the current secret, open with current then previous.
 */
import type { z } from 'zod';
import { base64UrlToBytes, bytesToBase64Url, fromUtf8, randomBytes, utf8 } from '../encoding.ts';

const VERSION = 'v1';
const IV_BYTES = 12;

export interface SealedEnvelope<T> {
  payload: T;
  /** Issued at, ms since epoch. */
  iat: number;
}

export interface Sealer {
  seal: (payload: unknown, ttlSeconds: number) => Promise<string>;
  /** Returns null for anything that is not a valid, unexpired value of this purpose. */
  open: <T>(token: string, schema: z.ZodType<T>) => Promise<SealedEnvelope<T> | null>;
}

export interface SealerOptions {
  purpose: string;
  current: Uint8Array<ArrayBuffer>;
  previous?: Uint8Array<ArrayBuffer>;
  now?: () => number;
}

async function deriveKey(secret: Uint8Array<ArrayBuffer>, purpose: string): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: utf8('snipspaces'),
      info: utf8(`snipspaces/${purpose}/v1`),
    },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function createSealer(options: SealerOptions): Promise<Sealer> {
  const { purpose } = options;
  const now = options.now ?? Date.now;
  const aad = utf8(purpose);
  const currentKey = await deriveKey(options.current, purpose);
  const keys = options.previous
    ? [currentKey, await deriveKey(options.previous, purpose)]
    : [currentKey];

  return {
    async seal(payload, ttlSeconds) {
      const issuedAt = now();
      const envelope = { p: payload, iat: issuedAt, exp: issuedAt + ttlSeconds * 1000 };
      const iv = randomBytes(IV_BYTES);
      const ciphertext = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv, additionalData: aad },
        currentKey,
        utf8(JSON.stringify(envelope)),
      );
      return `${VERSION}.${bytesToBase64Url(iv)}.${bytesToBase64Url(new Uint8Array(ciphertext))}`;
    },

    async open(token, schema) {
      if (typeof token !== 'string' || token.length > 8192) return null;
      const parts = token.split('.');
      if (parts.length !== 3 || parts[0] !== VERSION) return null;
      const iv = base64UrlToBytes(parts[1] ?? '');
      const ciphertext = base64UrlToBytes(parts[2] ?? '');
      if (iv?.length !== IV_BYTES || !ciphertext || ciphertext.length < 16) return null;

      for (const key of keys) {
        let plaintext: ArrayBuffer;
        try {
          plaintext = await crypto.subtle.decrypt(
            { name: 'AES-GCM', iv, additionalData: aad },
            key,
            ciphertext,
          );
        } catch {
          continue; // wrong key or tampered: try the next key
        }
        let envelope: unknown;
        try {
          envelope = JSON.parse(fromUtf8(new Uint8Array(plaintext)));
        } catch {
          return null;
        }
        if (typeof envelope !== 'object' || envelope === null) return null;
        const { p, iat, exp } = envelope as { p?: unknown; iat?: unknown; exp?: unknown };
        if (typeof iat !== 'number' || typeof exp !== 'number' || exp <= now()) return null;
        const parsed = schema.safeParse(p);
        return parsed.success ? { payload: parsed.data, iat } : null;
      }
      return null;
    },
  };
}
