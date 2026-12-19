import { gistDetailSchema, gistListSchema } from '@snipspaces/shared/github-schemas';
import { sessionResponseSchema } from '@snipspaces/shared/api-types';
import { describe, expect, it } from 'vitest';
import { MOCK_AVATAR_URL } from './mock/mock-github.ts';
import { createHarness } from './testing/harness.ts';

async function json(response: Response): Promise<unknown> {
  return response.json();
}

describe('security headers and basics', () => {
  it('serves /healthz with strict security headers', async () => {
    const { client } = await createHarness();
    const res = await client.request('/healthz');
    expect(res.status).toBe(200);
    expect(await json(res)).toEqual({ status: 'ok' });
    const csp = res.headers.get('Content-Security-Policy') ?? '';
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("connect-src 'self'");
    expect(csp).toContain("script-src 'self';");
    expect(csp).not.toContain('unsafe-eval');
    // Only styles may be inline (Monaco, D-030); never scripts.
    expect(/script-src[^;]*/.exec(csp)?.[0]).toBe("script-src 'self'");
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(res.headers.get('Referrer-Policy')).toBe('strict-origin-when-cross-origin');
    expect(res.headers.get('Strict-Transport-Security')).toBeNull(); // production only
    expect(res.headers.get('X-Request-Id')).toBeTruthy();
  });

  it('returns JSON 404 for unknown /api routes', async () => {
    const { client } = await createHarness();
    const res = await client.request('/api/nope');
    expect(res.status).toBe(404);
    expect(await json(res)).toMatchObject({ error: 'not_found' });
  });

  it('limits requests per client IP', async () => {
    const { client } = await createHarness(
      {},
      {
        limits: {
          ip: { capacity: 2, refillPerSecond: 0.01 },
          session: { capacity: 100, refillPerSecond: 1 },
        },
      },
    );
    await client.request('/api/auth/session');
    await client.request('/api/auth/session');
    const res = await client.request('/api/auth/session');
    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBeTruthy();
  });
});

describe('auth flow', () => {
  it('reports unauthenticated without a cookie', async () => {
    const { client } = await createHarness();
    const res = await client.request('/api/auth/session');
    expect(await json(res)).toEqual({ authenticated: false });
  });

  it('login redirects to the authorize page with PKCE S256 and sets a short-lived oauth cookie', async () => {
    const { client } = await createHarness();
    const res = await client.request('/api/auth/login');
    expect(res.status).toBe(302);
    const location = new URL(res.headers.get('Location') ?? '');
    expect(location.pathname).toBe('/api/mock-github/login/oauth/authorize');
    expect(location.searchParams.get('client_id')).toBe('mock-client-id');
    expect(location.searchParams.get('redirect_uri')).toBe(
      'http://localhost:5173/api/auth/callback',
    );
    expect(location.searchParams.get('scope')).toBe('gist');
    expect(location.searchParams.get('code_challenge_method')).toBe('S256');
    expect(location.searchParams.get('code_challenge')).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(location.searchParams.get('state')).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const cookie = res.headers.getSetCookie().find((c) => c.startsWith('snipspaces_oauth='));
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(cookie).toMatch(/Max-Age=600/);
    expect(cookie).toMatch(/Path=\//);
    expect(cookie).not.toMatch(/Secure/); // not in development/test
  });

  it('completes the full login and returns the user, never the token', async () => {
    const { client } = await createHarness();
    await client.login();
    expect(client.cookies.has('snipspaces_session')).toBe(true);
    expect(client.cookies.has('snipspaces_oauth')).toBe(false);
    const res = await client.request('/api/auth/session');
    const body = sessionResponseSchema.parse(await json(res));
    expect(body).toEqual({
      authenticated: true,
      user: {
        login: 'mock-user',
        name: 'Mock User',
        avatarUrl: MOCK_AVATAR_URL,
      },
    });
    const text = JSON.stringify(body);
    expect(text).not.toContain('gho_');
    expect(text).not.toContain('ghr_');
    expect(client.cookies.get('snipspaces_session')).not.toContain('gho_');
  });

  it('session checks are conditional: the second GET /user is a free 304', async () => {
    const { client, mock } = await createHarness();
    await client.login();
    await client.request('/api/auth/session');
    const before = mock.stats().rateLimitRemaining;
    await client.request('/api/auth/session');
    expect(mock.stats().rateLimitRemaining).toBe(before);
  });

  it('rejects a callback whose state does not match', async () => {
    const { client } = await createHarness();
    await client.request('/api/auth/login');
    const res = await client.request(
      '/api/auth/callback?code=abc&state=wrong-state-value-wrong-state-value-xx',
    );
    expect(res.headers.get('Location')).toBe('/?auth_error=state_mismatch');
    expect(client.cookies.has('snipspaces_oauth')).toBe(false);
  });

  it('rejects a callback without the oauth cookie', async () => {
    const { client } = await createHarness();
    const res = await client.request('/api/auth/callback?code=abc&state=abc');
    expect(res.headers.get('Location')).toBe('/?auth_error=state_mismatch');
  });

  it('maps a denied authorization to access_denied', async () => {
    const { client } = await createHarness();
    await client.request('/api/auth/login');
    const res = await client.request('/api/auth/callback?error=access_denied&state=x');
    expect(res.headers.get('Location')).toBe('/?auth_error=access_denied');
  });

  it('cannot reuse a code with another browser session (state is bound to the cookie)', async () => {
    const { client, newClient } = await createHarness();
    const start = await client.request('/api/auth/login');
    const authorize = new URL(start.headers.get('Location') ?? '');
    const html = await (await client.request(`${authorize.pathname}${authorize.search}`)).text();
    const href = /id="authorize" href="([^"]+)"/.exec(html)?.[1]?.replace(/&#38;/g, '&') ?? '';
    const callback = new URL(href);
    const attacker = newClient();
    await attacker.request('/api/auth/login'); // attacker has their own oauth cookie
    const res = await attacker.request(`${callback.pathname}${callback.search}`);
    expect(res.headers.get('Location')).toBe('/?auth_error=state_mismatch');
  });

  it('logout clears the session cookie', async () => {
    const { client } = await createHarness();
    await client.login();
    const res = await client.request('/api/auth/logout', { method: 'POST' });
    expect(res.status).toBe(204);
    expect(client.cookies.has('snipspaces_session')).toBe(false);
  });

  it('logout requires CSRF protection', async () => {
    const { client } = await createHarness();
    await client.login();
    const res = await client.request('/api/auth/logout', { method: 'POST', csrf: false });
    expect(res.status).toBe(403);
    expect(client.cookies.has('snipspaces_session')).toBe(true);
  });

  it('revoke revokes the token at GitHub and clears the cookie', async () => {
    const { client } = await createHarness();
    await client.login();
    const stolenCookie = client.cookies.get('snipspaces_session') ?? '';
    const res = await client.request('/api/auth/revoke', { method: 'POST' });
    expect(await json(res)).toEqual({ revoked: true });
    expect(client.cookies.has('snipspaces_session')).toBe(false);

    // A copy of the old cookie no longer works: GitHub rejects the revoked token.
    client.cookies.set('snipspaces_session', stolenCookie);
    const after = await client.request('/api/github/gists');
    expect(after.status).toBe(401);
    expect(await json(after)).toMatchObject({ error: 'auth_expired' });
    expect(client.cookies.has('snipspaces_session')).toBe(false);
  });
});

describe('token refresh', () => {
  it('refreshes a nearly expired token transparently and rewrites the cookie', async () => {
    const { client, mock } = await createHarness();
    mock.control.tokenLifetimeSeconds = 120; // inside the 5-minute refresh margin
    await client.login();
    const before = client.cookies.get('snipspaces_session');
    const res = await client.request('/api/github/user');
    expect(res.status).toBe(200);
    expect(res.headers.getSetCookie().some((c) => c.startsWith('snipspaces_session='))).toBe(true);
    expect(client.cookies.get('snipspaces_session')).not.toBe(before);
  });

  it('serializes concurrent refreshes so the single-use refresh token is used once', async () => {
    const { client, mock } = await createHarness();
    mock.control.tokenLifetimeSeconds = 120;
    await client.login();
    const results = await Promise.all([
      client.request('/api/github/user'),
      client.request('/api/github/rate_limit'),
      client.request('/api/auth/session'),
    ]);
    expect(results.map((r) => r.status)).toEqual([200, 200, 200]);
  });

  it('works with non-expiring tokens (no refresh token at all)', async () => {
    const { client, mock } = await createHarness();
    mock.control.expiringTokens = false;
    await client.login();
    const res = await client.request('/api/github/user');
    expect(res.status).toBe(200);
    expect(res.headers.getSetCookie()).toEqual([]);
  });
});

describe('GitHub proxy', () => {
  it('404s non-allowlisted routes before checking the session', async () => {
    const { client } = await createHarness();
    for (const path of [
      '/api/github/repos/a/b',
      '/api/github/users/x',
      '/api/github/gists/ABC',
      // Dot segments (plain or %2e-encoded) are normalized by the URL parser before routing, so a
      // traversal can only ever land on a path that is checked like any direct request.
      '/api/github/gists/../repos/a/b',
      '/api/github/gists/%2e%2e/repos/a/b',
      '/api/github/gists/%2E%2E/%2E%2E/healthz',
      '/api/github/gists%2F..%2Fuser',
    ]) {
      const res = await client.request(path);
      expect(res.status, path).toBe(404);
    }
    const del = await client.request('/api/github/user', { method: 'DELETE' });
    expect(del.status).toBe(404);
  });

  it('rejects disallowed query parameters', async () => {
    const { client } = await createHarness();
    await client.login();
    const res = await client.request('/api/github/gists?access_token=x');
    expect(res.status).toBe(400);
  });

  it('requires a session', async () => {
    const { client } = await createHarness();
    const res = await client.request('/api/github/gists');
    expect(res.status).toBe(401);
    expect(await json(res)).toMatchObject({ error: 'unauthorized' });
  });

  it('lists gists with pagination, ETag and rate-limit headers passed through', async () => {
    const { client } = await createHarness();
    await client.login();
    const res = await client.request('/api/github/gists?per_page=100');
    expect(res.status).toBe(200);
    const gists = gistListSchema.parse(await json(res));
    expect(gists).toHaveLength(100);
    expect(Object.values(gists[0]?.files ?? {})[0]).not.toHaveProperty('content');
    expect(res.headers.get('Link')).toContain('page=2>; rel="next"');
    expect(res.headers.get('ETag')).toMatch(/^W\/"/);
    expect(res.headers.get('x-ratelimit-limit')).toBe('5000');
    expect(res.headers.get('x-ratelimit-remaining')).toBeTruthy();
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    const sorted = [...gists].sort((a, b) => b.updated_at.localeCompare(a.updated_at));
    expect(gists.map((g) => g.id)).toEqual(sorted.map((g) => g.id));
  });

  it('passes If-None-Match through and returns a free 304', async () => {
    const { client, mock } = await createHarness();
    await client.login();
    const first = await client.request('/api/github/gists?per_page=100');
    const etag = first.headers.get('ETag') ?? '';
    const remaining = mock.stats().rateLimitRemaining;
    const second = await client.request('/api/github/gists?per_page=100', {
      headers: { 'If-None-Match': etag },
    });
    expect(second.status).toBe(304);
    expect(await second.text()).toBe('');
    expect(mock.stats().rateLimitRemaining).toBe(remaining);
  });

  it('never leaks the token or upstream-only headers to the browser', async () => {
    const { client } = await createHarness();
    await client.login();
    const res = await client.request('/api/github/user');
    const allowed = new Set([
      'content-type',
      'etag',
      'last-modified',
      'link',
      'retry-after',
      'cache-control',
      'x-request-id',
      'x-ratelimit-limit',
      'x-ratelimit-remaining',
      'x-ratelimit-used',
      'x-ratelimit-reset',
      'x-ratelimit-resource',
      'content-security-policy',
      'x-content-type-options',
      'referrer-policy',
      'permissions-policy',
      'cross-origin-opener-policy',
      'cross-origin-resource-policy',
      'x-frame-options',
    ]);
    for (const [name] of res.headers) expect(allowed.has(name), name).toBe(true);
    expect(await res.text()).not.toContain('gho_');
  });

  it('enforces CSRF on writes: header and Origin are both required', async () => {
    const { client } = await createHarness();
    await client.login();
    const body = JSON.stringify({
      description: 'x',
      public: false,
      files: { 'a.txt': { content: 'hi' } },
    });
    const headers = { 'Content-Type': 'application/json' };
    const noHeader = await client.request('/api/github/gists', {
      method: 'POST',
      body,
      headers,
      csrf: false,
    });
    expect(noHeader.status).toBe(403);
    const wrongOrigin = await client.request('/api/github/gists', {
      method: 'POST',
      body,
      headers: { ...headers, 'x-snipspaces-csrf': '1', Origin: 'https://evil.example' },
    });
    expect(wrongOrigin.status).toBe(403);
    const ok = await client.request('/api/github/gists', { method: 'POST', body, headers });
    expect(ok.status).toBe(201);
  });

  it('creates, edits, stars and deletes a gist through the proxy', async () => {
    const { client, mock } = await createHarness();
    mock.control.enforceWritePacing = false;
    await client.login();
    const headers = { 'Content-Type': 'application/json' };
    const created = await client.request('/api/github/gists', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        description: 'Notes/Test',
        public: false,
        files: { 'a.md': { content: '# hi' } },
      }),
    });
    expect(created.status).toBe(201);
    const gist = gistDetailSchema.parse(await json(created));
    expect(gist.public).toBe(false);

    const patched = await client.request(`/api/github/gists/${gist.id}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({
        files: { 'a.md': { content: '# changed' }, 'b.ts': { content: 'export {}' } },
      }),
    });
    expect(patched.status).toBe(200);
    const updated = gistDetailSchema.parse(await json(patched));
    expect(updated.files['a.md']?.content).toBe('# changed');
    expect(Object.keys(updated.files).sort()).toEqual(['a.md', 'b.ts']);

    const commits = await client.request(`/api/github/gists/${gist.id}/commits`);
    expect(((await json(commits)) as unknown[]).length).toBe(2);

    expect((await client.request(`/api/github/gists/${gist.id}/star`)).status).toBe(404);
    expect(
      (await client.request(`/api/github/gists/${gist.id}/star`, { method: 'PUT' })).status,
    ).toBe(204);
    expect((await client.request(`/api/github/gists/${gist.id}/star`)).status).toBe(204);

    expect(
      (await client.request(`/api/github/gists/${gist.id}`, { method: 'DELETE' })).status,
    ).toBe(204);
    expect((await client.request(`/api/github/gists/${gist.id}`)).status).toBe(404);
  });

  it('rejects non-JSON write bodies', async () => {
    const { client } = await createHarness();
    await client.login();
    const res = await client.request('/api/github/gists', {
      method: 'POST',
      body: 'not json',
      headers: { 'Content-Type': 'application/json' },
    });
    expect(res.status).toBe(400);
    const wrongType = await client.request('/api/github/gists', {
      method: 'POST',
      body: '{}',
      headers: { 'Content-Type': 'text/plain' },
    });
    expect(wrongType.status).toBe(400);
  });

  it('enforces the request body size limit', async () => {
    const { client } = await createHarness({ MAX_BODY_BYTES: '2048' });
    await client.login();
    const res = await client.request('/api/github/gists', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ files: { 'a.txt': { content: 'x'.repeat(5000) } } }),
    });
    expect(res.status).toBe(413);
  });

  it('passes primary rate-limit responses through for the client governor', async () => {
    const { client, mock } = await createHarness();
    await client.login();
    mock.control.rateLimit = 'primary';
    const res = await client.request('/api/github/gists');
    expect(res.status).toBe(403);
    expect(res.headers.get('x-ratelimit-remaining')).toBe('0');
    expect(res.headers.get('x-ratelimit-reset')).toBeTruthy();
  });

  it('passes secondary rate-limit responses (retry-after) through', async () => {
    const { client, mock } = await createHarness();
    await client.login();
    mock.control.rateLimit = 'secondary-429';
    const res = await client.request('/api/github/gists');
    expect(res.status).toBe(429);
    expect(res.headers.get('retry-after')).toBe('60');
    expect(await res.text()).toMatch(/secondary rate limit/i);
  });

  it('mock flags writes less than 1 s apart (governor must space writes)', async () => {
    const { client, mock } = await createHarness();
    await client.login();
    const headers = { 'Content-Type': 'application/json' };
    const body = JSON.stringify({ files: { 'a.txt': { content: 'one' } } });
    const first = await client.request('/api/github/gists', { method: 'POST', headers, body });
    const second = await client.request('/api/github/gists', { method: 'POST', headers, body });
    expect(first.status).toBe(201);
    expect(second.status).toBe(403);
    expect(mock.stats().writePacingViolations).toBe(1);
  });
});

describe('write bodies', () => {
  const post = (body: string) => ({
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
  });

  it('refuses a small body that is not JSON before it reaches GitHub', async () => {
    const { client, mock } = await createHarness();
    await client.login();
    const before = mock.stats().requests;
    const res = await client.request('/api/github/gists', post('{"files":'));
    expect(res.status).toBe(400);
    expect(mock.stats().requests).toBe(before);
  });

  it('passes a large body on unread, and GitHub still judges it', async () => {
    const { client } = await createHarness();
    await client.login();
    const content = 'x'.repeat(400_000);
    const good = await client.request(
      '/api/github/gists',
      post(JSON.stringify({ files: { 'big.txt': { content } } })),
    );
    expect(good.status).toBe(201);
    const bad = await client.request('/api/github/gists', post(`{"files":"${content}`));
    expect(bad.status).toBeGreaterThanOrEqual(400);
    expect(bad.status).toBeLessThan(500);
  });
});

describe('raw endpoint', () => {
  it('serves raw content by blob-sha URL with immutable caching and a sandboxed content type', async () => {
    const { client } = await createHarness();
    await client.login();
    const list = gistListSchema.parse(
      await json(await client.request('/api/github/gists?per_page=5')),
    );
    const file = Object.values(list[1]?.files ?? {})[0];
    const res = await client.request(`/api/raw?url=${encodeURIComponent(file?.raw_url ?? '')}`);
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('text/plain; charset=utf-8');
    expect(res.headers.get('Cache-Control')).toBe('private, max-age=31536000, immutable');
    expect(res.headers.get('Content-Security-Policy')).toBe("default-src 'none'; sandbox");
    expect((await res.text()).length).toBe(file?.size);
  });

  it('returns the full content of a file that GET /gists/{id} truncates', async () => {
    const { client } = await createHarness();
    await client.login();
    const all = [
      ...gistListSchema.parse(
        await json(await client.request('/api/github/gists?per_page=100&page=1')),
      ),
      ...gistListSchema.parse(
        await json(await client.request('/api/github/gists?per_page=100&page=2')),
      ),
    ];
    const big = all.find((g) => g.files['big-dataset.csv']);
    expect(big).toBeDefined();
    const detail = gistDetailSchema.parse(
      await json(await client.request(`/api/github/gists/${big?.id}`)),
    );
    const truncated = detail.files['big-dataset.csv'];
    expect(truncated?.truncated).toBe(true);
    expect(truncated?.content?.length).toBe(1024 * 1024);
    const raw = await client.request(
      `/api/raw?url=${encodeURIComponent(truncated?.raw_url ?? '')}`,
    );
    expect((await raw.text()).length).toBe(truncated?.size);
  });

  // Hydration asks for several files at once. On a host running many copies of the server, each
  // copy would spend the same single-use refresh token and sign the user out (D-062).
  it('never refreshes the token: it only needs a signed-in session', async () => {
    const { client, newClient, mock } = await createHarness();
    const other = newClient(); // finds a raw URL, so that raw is this client's first request
    await other.login();
    const list = gistListSchema.parse(
      await json(await other.request('/api/github/gists?per_page=5')),
    );
    const file = Object.values(list[0]?.files ?? {})[0];
    mock.control.tokenLifetimeSeconds = 120; // inside the 5-minute refresh margin
    await client.login();
    const cookie = client.cookies.get('snipspaces_session');
    const res = await client.request(`/api/raw?url=${encodeURIComponent(file?.raw_url ?? '')}`);
    expect(res.status).toBe(200);
    expect(mock.stats().tokenRefreshes).toBe(0);
    expect(client.cookies.get('snipspaces_session')).toBe(cookie);
  });

  it('rejects anything that is not a gist raw URL, and requires a session', async () => {
    const { client } = await createHarness();
    const anon = await client.request(
      `/api/raw?url=${encodeURIComponent('https://gist.githubusercontent.com/mock-user/abc/raw/x.txt')}`,
    );
    expect(anon.status).toBe(401);
    await client.login();
    for (const url of [
      'https://evil.example/x',
      'http://gist.githubusercontent.com/a/b/raw/c',
      'https://api.github.com/user',
      '',
    ]) {
      const res = await client.request(`/api/raw?url=${encodeURIComponent(url)}`);
      expect(res.status, url).toBe(400);
    }
  });
});
