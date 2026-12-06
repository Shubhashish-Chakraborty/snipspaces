/**
 * Session cookie (`snipspaces_session`) and OAuth-flow cookie (`snipspaces_oauth`) handling.
 */
import type { Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { z } from 'zod';
import type { Sealer } from '../crypto/cookie-crypto.ts';

export const SESSION_COOKIE = 'snipspaces_session';
export const OAUTH_COOKIE = 'snipspaces_oauth';
export const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;
export const OAUTH_TTL_SECONDS = 10 * 60;
/** Browsers drop cookies over 4096 bytes (name + value + attributes). */
const MAX_COOKIE_VALUE = 3800;

export const sessionSchema = z.object({
  accessToken: z.string().min(1),
  refreshToken: z.string().min(1).optional(),
  /** Access-token expiry, ms since epoch (expiring tokens only). */
  expiresAt: z.number().int().optional(),
  /** Refresh-token expiry, ms since epoch. */
  refreshTokenExpiresAt: z.number().int().optional(),
  login: z.string().min(1),
  /** Display fields, so the UI can still show who is signed in when GitHub is unreachable. */
  name: z.string().nullable().optional(),
  avatarUrl: z.url().optional(),
});
export type Session = z.infer<typeof sessionSchema>;

export const oauthStateSchema = z.object({
  state: z.string().min(32),
  verifier: z.string().min(43),
});
export type OAuthState = z.infer<typeof oauthStateSchema>;

export interface CookieJar {
  readSession: (c: Context) => Promise<{ session: Session; issuedAt: number } | null>;
  writeSession: (c: Context, session: Session) => Promise<void>;
  clearSession: (c: Context) => void;
  readOAuthState: (c: Context) => Promise<OAuthState | null>;
  writeOAuthState: (c: Context, state: OAuthState) => Promise<void>;
  clearOAuthState: (c: Context) => void;
}

export class CookieTooLargeError extends Error {
  override name = 'CookieTooLargeError';
}

export function createCookieJar(options: {
  sessionSealer: Sealer;
  oauthSealer: Sealer;
  secure: boolean;
}): CookieJar {
  const { sessionSealer, oauthSealer, secure } = options;
  const base = { httpOnly: true, secure, sameSite: 'Lax', path: '/' } as const;

  return {
    async readSession(c) {
      const raw = getCookie(c, SESSION_COOKIE);
      if (!raw) return null;
      const opened = await sessionSealer.open(raw, sessionSchema);
      return opened ? { session: opened.payload, issuedAt: opened.iat } : null;
    },
    async writeSession(c, session) {
      const value = await sessionSealer.seal(session, SESSION_TTL_SECONDS);
      if (value.length > MAX_COOKIE_VALUE)
        throw new CookieTooLargeError('Session cookie too large');
      setCookie(c, SESSION_COOKIE, value, { ...base, maxAge: SESSION_TTL_SECONDS });
    },
    clearSession(c) {
      deleteCookie(c, SESSION_COOKIE, base);
    },
    async readOAuthState(c) {
      const raw = getCookie(c, OAUTH_COOKIE);
      if (!raw) return null;
      return (await oauthSealer.open(raw, oauthStateSchema))?.payload ?? null;
    },
    async writeOAuthState(c, state) {
      const value = await oauthSealer.seal(state, OAUTH_TTL_SECONDS);
      setCookie(c, OAUTH_COOKIE, value, { ...base, maxAge: OAUTH_TTL_SECONDS });
    },
    clearOAuthState(c) {
      deleteCookie(c, OAUTH_COOKIE, base);
    },
  };
}
