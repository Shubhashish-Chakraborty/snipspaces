import { describe, expect, it, vi } from 'vitest';
import { createLogger } from '../logger.ts';
import type { GitHubOAuth, TokenResult } from './oauth.ts';
import { createSessionRefresher, REFRESH_MARGIN_MS } from './refresh.ts';
import type { Session } from './session.ts';

const NOW = 1_800_000_000_000;

function fakeOAuth(
  result: () => Promise<TokenResult>,
): GitHubOAuth & { refresh: ReturnType<typeof vi.fn> } {
  return {
    authorizeUrl: () => '',
    exchangeCode: () => Promise.reject(new Error('unused')),
    revoke: () => Promise.resolve(true),
    fetchUser: () => Promise.reject(new Error('unused')),
    refresh: vi.fn(result),
  };
}

const ok: TokenResult = {
  ok: true,
  tokens: {
    accessToken: 'new-access',
    refreshToken: 'new-refresh',
    expiresAt: NOW + 8 * 3600_000,
    refreshTokenExpiresAt: NOW + 1e10,
  },
};

function session(overrides: Partial<Session> = {}): Session {
  return {
    accessToken: 'old',
    refreshToken: 'old-refresh',
    expiresAt: NOW + 60_000,
    login: 'u',
    avatarUrl: 'https://avatars.githubusercontent.com/u/1',
    name: 'U',
    ...overrides,
  };
}

const logger = createLogger('silent');

describe('createSessionRefresher', () => {
  it('leaves non-expiring tokens alone', async () => {
    const oauth = fakeOAuth(() => Promise.resolve(ok));
    const r = createSessionRefresher({ oauth, logger, now: () => NOW });
    const s: Session = { accessToken: 't', login: 'u' };
    expect(await r.ensureFresh(s)).toEqual({ status: 'fresh', session: s });
    expect(oauth.refresh).not.toHaveBeenCalled();
  });

  it('leaves tokens with plenty of time left alone', async () => {
    const oauth = fakeOAuth(() => Promise.resolve(ok));
    const r = createSessionRefresher({ oauth, logger, now: () => NOW });
    const s = session({ expiresAt: NOW + REFRESH_MARGIN_MS + 1 });
    expect((await r.ensureFresh(s)).status).toBe('fresh');
    expect(oauth.refresh).not.toHaveBeenCalled();
  });

  it('refreshes inside the margin and keeps the profile fields', async () => {
    const oauth = fakeOAuth(() => Promise.resolve(ok));
    const r = createSessionRefresher({ oauth, logger, now: () => NOW });
    const result = await r.ensureFresh(session());
    expect(result).toEqual({
      status: 'refreshed',
      session: {
        login: 'u',
        accessToken: 'new-access',
        refreshToken: 'new-refresh',
        expiresAt: NOW + 8 * 3600_000,
        refreshTokenExpiresAt: NOW + 1e10,
        name: 'U',
        avatarUrl: 'https://avatars.githubusercontent.com/u/1',
      },
    });
  });

  it('deduplicates concurrent refreshes of the same refresh token', async () => {
    let resolve!: (v: TokenResult) => void;
    const oauth = fakeOAuth(() => new Promise<TokenResult>((r) => (resolve = r)));
    const r = createSessionRefresher({ oauth, logger, now: () => NOW });
    const pending = [r.ensureFresh(session()), r.ensureFresh(session()), r.ensureFresh(session())];
    await Promise.resolve();
    resolve(ok);
    const results = await Promise.all(pending);
    expect(oauth.refresh).toHaveBeenCalledTimes(1);
    expect(results.every((x) => x.status === 'refreshed')).toBe(true);
  });

  it('remembers the result briefly for late requests carrying the old cookie', async () => {
    let now = NOW;
    const oauth = fakeOAuth(() => Promise.resolve(ok));
    const r = createSessionRefresher({ oauth, logger, now: () => now });
    await r.ensureFresh(session());
    now += 30_000;
    expect((await r.ensureFresh(session())).status).toBe('refreshed');
    expect(oauth.refresh).toHaveBeenCalledTimes(1);
    now += 61_000;
    await r.ensureFresh(session({ expiresAt: now + 1000 }));
    expect(oauth.refresh).toHaveBeenCalledTimes(2);
  });

  it('keeps a still-valid token when the refresh is rejected', async () => {
    const oauth = fakeOAuth(() =>
      Promise.resolve({ ok: false, kind: 'rejected', error: 'bad_refresh_token' }),
    );
    const r = createSessionRefresher({ oauth, logger, now: () => NOW });
    expect((await r.ensureFresh(session())).status).toBe('fresh');
  });

  it('expires the session when the token is past expiry and the refresh is rejected', async () => {
    const oauth = fakeOAuth(() =>
      Promise.resolve({ ok: false, kind: 'rejected', error: 'bad_refresh_token' }),
    );
    const r = createSessionRefresher({ oauth, logger, now: () => NOW });
    expect(await r.ensureFresh(session({ expiresAt: NOW - 1 }))).toEqual({ status: 'expired' });
  });

  it('reports unavailable (not expired) on a network failure after expiry', async () => {
    const oauth = fakeOAuth(() => Promise.resolve({ ok: false, kind: 'network' }));
    const r = createSessionRefresher({ oauth, logger, now: () => NOW });
    expect(await r.ensureFresh(session({ expiresAt: NOW - 1 }))).toEqual({ status: 'unavailable' });
  });

  it('expires without calling GitHub when the refresh token itself has expired', async () => {
    const oauth = fakeOAuth(() => Promise.resolve(ok));
    const r = createSessionRefresher({ oauth, logger, now: () => NOW });
    expect(
      await r.ensureFresh(session({ expiresAt: NOW - 1, refreshTokenExpiresAt: NOW - 1 })),
    ).toEqual({ status: 'expired' });
    expect(oauth.refresh).not.toHaveBeenCalled();
  });
});
