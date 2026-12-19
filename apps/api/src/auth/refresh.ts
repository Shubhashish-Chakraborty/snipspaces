/**
 * Transparent refresh of expiring user tokens.
 *
 * Refresh tokens are single use, and the browser may send several requests carrying the same old
 * cookie before it sees the new Set-Cookie. So refreshes are serialized per refresh token (one
 * in-flight promise shared by all callers), and the result is remembered briefly so late requests
 * with the old cookie get the new tokens instead of a `bad_refresh_token` failure.
 * In-memory: correct for the single-instance deployment this project targets (ARCHITECTURE.md).
 */
import type { Context } from 'hono';
import type { Logger } from '../logger.ts';
import type { GitHubOAuth } from './oauth.ts';
import type { CookieJar, Session } from './session.ts';

/** Refresh when the access token has less than this left. */
export const REFRESH_MARGIN_MS = 5 * 60 * 1000;
const RECENT_RESULT_TTL_MS = 60 * 1000;

export type FreshnessResult =
  | { status: 'fresh'; session: Session }
  | { status: 'refreshed'; session: Session }
  | { status: 'expired' }
  | { status: 'unavailable' };

export interface SessionRefresher {
  ensureFresh: (session: Session) => Promise<FreshnessResult>;
}

export function createSessionRefresher(options: {
  oauth: GitHubOAuth;
  logger: Logger;
  now?: () => number;
}): SessionRefresher {
  const { oauth, logger } = options;
  const now = options.now ?? Date.now;
  const inflight = new Map<string, Promise<FreshnessResult>>();
  const recent = new Map<string, { result: FreshnessResult; at: number }>();

  function pruneRecent(): void {
    const cutoff = now() - RECENT_RESULT_TTL_MS;
    for (const [key, entry] of recent) if (entry.at < cutoff) recent.delete(key);
  }

  async function doRefresh(session: Session, refreshToken: string): Promise<FreshnessResult> {
    const stillValid = session.expiresAt !== undefined && session.expiresAt > now();
    const result = await oauth.refresh(refreshToken);
    if (result.ok) {
      const { tokens } = result;
      const next: Session = {
        login: session.login,
        accessToken: tokens.accessToken,
        ...(tokens.refreshToken ? { refreshToken: tokens.refreshToken } : {}),
        ...(tokens.expiresAt !== undefined ? { expiresAt: tokens.expiresAt } : {}),
        ...(tokens.refreshTokenExpiresAt !== undefined
          ? { refreshTokenExpiresAt: tokens.refreshTokenExpiresAt }
          : {}),
        ...(session.name !== undefined ? { name: session.name } : {}),
        ...(session.avatarUrl !== undefined ? { avatarUrl: session.avatarUrl } : {}),
      };
      logger.info({ login: session.login }, 'access token refreshed');
      return { status: 'refreshed', session: next };
    }
    if (result.kind === 'network') {
      return stillValid ? { status: 'fresh', session } : { status: 'unavailable' };
    }
    logger.warn({ login: session.login, errorCode: result.error }, 'token refresh rejected');
    return stillValid ? { status: 'fresh', session } : { status: 'expired' };
  }

  return {
    async ensureFresh(session) {
      const t = now();
      if (session.expiresAt === undefined || session.expiresAt - t > REFRESH_MARGIN_MS) {
        return { status: 'fresh', session };
      }
      const { refreshToken } = session;
      const refreshUsable =
        refreshToken !== undefined &&
        (session.refreshTokenExpiresAt === undefined || session.refreshTokenExpiresAt > t);
      if (!refreshUsable) {
        return session.expiresAt > t ? { status: 'fresh', session } : { status: 'expired' };
      }

      pruneRecent();
      const remembered = recent.get(refreshToken);
      if (remembered) return remembered.result;

      let pending = inflight.get(refreshToken);
      if (!pending) {
        pending = doRefresh(session, refreshToken).finally(() => inflight.delete(refreshToken));
        inflight.set(refreshToken, pending);
      }
      const result = await pending;
      if (result.status === 'refreshed') recent.set(refreshToken, { result, at: now() });
      return result;
    },
  };
}

export type SessionLookup =
  | { ok: true; session: Session; issuedAt: number }
  | { ok: false; reason: 'none' | 'expired' | 'unavailable' };

/**
 * For routes that do not use the token: is the caller signed in? Never refreshes. Refresh tokens
 * are single use, and these routes are called in parallel (D-062).
 */
export async function peekSession(c: Context, jar: CookieJar): Promise<SessionLookup> {
  const stored = await jar.readSession(c);
  if (!stored) return { ok: false, reason: 'none' };
  const { expiresAt, refreshToken, refreshTokenExpiresAt } = stored.session;
  const now = Date.now();
  const unrecoverable =
    expiresAt !== undefined &&
    expiresAt <= now &&
    (refreshToken === undefined ||
      (refreshTokenExpiresAt !== undefined && refreshTokenExpiresAt <= now));
  return unrecoverable
    ? { ok: false, reason: 'expired' }
    : { ok: true, session: stored.session, issuedAt: stored.issuedAt };
}

/**
 * Reads the session cookie and makes sure the access token is usable, rewriting the cookie after a
 * refresh and clearing it when the session is no longer recoverable.
 */
export async function lookupSession(
  c: Context,
  jar: CookieJar,
  refresher: SessionRefresher,
): Promise<SessionLookup> {
  const stored = await jar.readSession(c);
  if (!stored) return { ok: false, reason: 'none' };
  const fresh = await refresher.ensureFresh(stored.session);
  switch (fresh.status) {
    case 'fresh':
      return { ok: true, session: fresh.session, issuedAt: stored.issuedAt };
    case 'refreshed':
      await jar.writeSession(c, fresh.session);
      return { ok: true, session: fresh.session, issuedAt: Date.now() };
    case 'expired':
      jar.clearSession(c);
      return { ok: false, reason: 'expired' };
    case 'unavailable':
      return { ok: false, reason: 'unavailable' };
  }
}
