/**
 * /api/auth/*: login, callback, session, logout, revoke.
 */
import type { AuthErrorCode, SessionResponse } from '@snipspaces/shared/api-types';
import type { GitHubUser } from '@snipspaces/shared/github-schemas';
import { Hono } from 'hono';
import type { AppEnv, Services } from '../app-env.ts';
import { timingSafeEqual } from '../encoding.ts';
import { jsonError } from '../http.ts';
import { createPkcePair, randomState } from './oauth.ts';
import { lookupSession } from './refresh.ts';
import type { Session } from './session.ts';

const SLIDING_RENEW_MS = 24 * 60 * 60 * 1000;
const USER_CACHE_MAX = 1000;

export function createAuthRoutes(services: Services): Hono<AppEnv> {
  const { config, jar, oauth, refresher } = services;
  const app = new Hono<AppEnv>();
  const redirectUri = `${config.appUrl}/api/auth/callback`;

  /** login → last GET /user result, so session checks can be conditional (free 304s). */
  const userCache = new Map<string, { etag: string | null; user: GitHubUser }>();
  const rememberUser = (user: GitHubUser, etag: string | null) => {
    userCache.delete(user.login);
    userCache.set(user.login, { etag, user });
    if (userCache.size > USER_CACHE_MAX) {
      const oldest = userCache.keys().next();
      if (!oldest.done) userCache.delete(oldest.value);
    }
  };

  app.get('/login', async (c) => {
    const state = randomState();
    const { verifier, challenge } = await createPkcePair();
    await jar.writeOAuthState(c, { state, verifier });
    c.header('Cache-Control', 'no-store');
    return c.redirect(oauth.authorizeUrl({ state, challenge, redirectUri }), 302);
  });

  app.get('/callback', async (c) => {
    const log = c.get('log');
    const stored = await jar.readOAuthState(c);
    jar.clearOAuthState(c);
    c.header('Cache-Control', 'no-store');
    const fail = (code: AuthErrorCode) => {
      log.info({ authError: code }, 'login failed');
      return c.redirect(`/?auth_error=${code}`, 302);
    };

    const error = c.req.query('error');
    if (error) return fail(error === 'access_denied' ? 'access_denied' : 'exchange_failed');

    const state = c.req.query('state');
    const code = c.req.query('code');
    if (!stored || !state || !timingSafeEqual(state, stored.state)) return fail('state_mismatch');
    if (!code || code.length > 512) return fail('exchange_failed');

    const exchanged = await oauth.exchangeCode({ code, verifier: stored.verifier, redirectUri });
    if (!exchanged.ok) {
      if (exchanged.kind === 'network') return fail('network');
      const misconfigured = ['incorrect_client_credentials', 'redirect_uri_mismatch'];
      return fail(misconfigured.includes(exchanged.error) ? 'misconfigured' : 'exchange_failed');
    }
    const { tokens } = exchanged;
    if (tokens.scope !== undefined && !tokens.scope.split(/[\s,]+/).includes('gist')) {
      log.warn({ scope: tokens.scope }, 'token granted without the gist scope');
    }

    const userResult = await oauth.fetchUser(tokens.accessToken);
    if (!userResult.ok)
      return fail(userResult.kind === 'unavailable' ? 'network' : 'exchange_failed');
    if (!('user' in userResult)) return fail('exchange_failed');
    const { user } = userResult;
    rememberUser(user, userResult.etag);

    const session: Session = {
      accessToken: tokens.accessToken,
      ...(tokens.refreshToken ? { refreshToken: tokens.refreshToken } : {}),
      ...(tokens.expiresAt !== undefined ? { expiresAt: tokens.expiresAt } : {}),
      ...(tokens.refreshTokenExpiresAt !== undefined
        ? { refreshTokenExpiresAt: tokens.refreshTokenExpiresAt }
        : {}),
      login: user.login,
      name: user.name ?? null,
      avatarUrl: user.avatar_url,
    };
    await jar.writeSession(c, session);
    log.info({ login: user.login, expiring: tokens.expiresAt !== undefined }, 'login succeeded');
    return c.redirect('/', 302);
  });

  app.get('/session', async (c) => {
    c.header('Cache-Control', 'no-store');
    const found = await lookupSession(c, jar, refresher);
    if (!found.ok) {
      if (found.reason === 'unavailable') {
        return jsonError(
          c,
          502,
          'upstream_error',
          'Could not reach GitHub to renew your session. Try again shortly.',
        );
      }
      return c.json({ authenticated: false } satisfies SessionResponse);
    }
    let { session } = found;
    const cached = userCache.get(session.login);
    const result = await oauth.fetchUser(session.accessToken, cached?.etag ?? undefined);

    if (!result.ok && result.kind === 'unauthorized') {
      // Token revoked or expired on GitHub's side.
      jar.clearSession(c);
      return c.json({ authenticated: false } satisfies SessionResponse);
    }

    let name = session.name ?? null;
    let avatarUrl = session.avatarUrl ?? null;
    if (result.ok) {
      const user = 'user' in result ? result.user : cached?.user;
      if ('user' in result) rememberUser(result.user, result.etag);
      if (user) {
        name = user.name ?? null;
        avatarUrl = user.avatar_url;
      }
    } else {
      c.get('log').warn({ status: result.status }, 'GET /user unavailable; using cookie profile');
    }

    const profileChanged =
      name !== (session.name ?? null) || avatarUrl !== (session.avatarUrl ?? null);
    if (profileChanged || Date.now() - found.issuedAt > SLIDING_RENEW_MS) {
      session = {
        ...session,
        name,
        ...(avatarUrl ? { avatarUrl } : {}),
      };
      await jar.writeSession(c, session);
    }

    return c.json({
      authenticated: true,
      user: { login: session.login, name, avatarUrl },
    } satisfies SessionResponse);
  });

  app.post('/logout', (c) => {
    jar.clearSession(c);
    c.header('Cache-Control', 'no-store');
    return c.body(null, 204);
  });

  app.post('/revoke', async (c) => {
    c.header('Cache-Control', 'no-store');
    const stored = await jar.readSession(c);
    jar.clearSession(c);
    if (!stored) return c.json({ revoked: false });
    const revoked = await oauth.revoke(stored.session.accessToken);
    userCache.delete(stored.session.login);
    c.get('log').info({ login: stored.session.login, revoked }, 'sign out and revoke');
    return c.json({ revoked });
  });

  return app;
}
