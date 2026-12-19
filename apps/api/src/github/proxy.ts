/**
 * /api/github/*: allowlisted proxy to api.github.com with the session's token.
 */
import { Hono, type Context } from 'hono';
import type { AppEnv, Services } from '../app-env.ts';
import { lookupSession } from '../auth/refresh.ts';
import { jsonError } from '../http.ts';
import { callUpstream, GITHUB_API_BASE, USER_AGENT, UpstreamTimeoutError } from '../upstream.ts';
import { matchGitHubRoute } from './allowlist.ts';

const PREFIX = '/api/github';
/**
 * Bodies up to this size are checked to be JSON here. Larger ones are passed on unread: GitHub
 * rejects bad JSON itself, and parsing megabytes costs CPU time the host limits (D-060).
 */
const CHECKED_BODY_CHARS = 256 * 1024;

/** Response headers passed back to the browser. Everything else is dropped. */
const PASS_BACK_HEADERS = [
  'content-type',
  'etag',
  'last-modified',
  'link',
  'retry-after',
  'x-ratelimit-limit',
  'x-ratelimit-remaining',
  'x-ratelimit-used',
  'x-ratelimit-reset',
  'x-ratelimit-resource',
] as const;

export function copyHeaders(from: Headers, names: readonly string[]): Headers {
  const out = new Headers();
  for (const name of names) {
    const value = from.get(name);
    if (value !== null) out.set(name, value);
  }
  return out;
}

export function createGitHubProxy(services: Services): Hono<AppEnv> {
  const { config, jar, refresher, upstream, sessionLimiter } = services;
  const app = new Hono<AppEnv>();

  app.all('/*', async (c: Context<AppEnv>) => {
    const url = new URL(c.req.url);
    const subPath = url.pathname.slice(PREFIX.length);
    const match = matchGitHubRoute(c.req.method, subPath, url.search);
    if (!match.ok) {
      return match.reason === 'bad_query'
        ? jsonError(c, 400, 'bad_request', 'Query parameter not allowed.')
        : jsonError(c, 404, 'not_found', 'Not found.');
    }
    const { request } = match;

    const found = await lookupSession(c, jar, refresher);
    if (!found.ok) {
      if (found.reason === 'unavailable') {
        return jsonError(c, 502, 'upstream_error', 'Could not reach GitHub to renew your session.');
      }
      return jsonError(
        c,
        401,
        found.reason === 'expired' ? 'auth_expired' : 'unauthorized',
        'Sign in to continue.',
      );
    }
    const { session } = found;

    const limited = sessionLimiter.take(session.login);
    if (!limited.allowed) {
      return jsonError(c, 429, 'too_many_requests', 'Too many requests. Slow down.', {
        'Retry-After': String(limited.retryAfterSeconds),
      });
    }

    const headers: Record<string, string> = {
      Authorization: `Bearer ${session.accessToken}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': config.github.apiVersion,
      'User-Agent': USER_AGENT,
    };
    let body: string | undefined;
    if (request.method === 'GET') {
      const inm = c.req.header('If-None-Match');
      const ims = c.req.header('If-Modified-Since');
      if (inm && inm.length <= 256) headers['If-None-Match'] = inm;
      if (ims && ims.length <= 64) headers['If-Modified-Since'] = ims;
    } else if (request.method === 'POST' || request.method === 'PATCH') {
      if (!(c.req.header('Content-Type') ?? '').toLowerCase().startsWith('application/json')) {
        return jsonError(c, 400, 'bad_request', 'Expected a JSON body.');
      }
      body = await c.req.text();
      if (body.length <= CHECKED_BODY_CHARS) {
        try {
          JSON.parse(body);
        } catch {
          return jsonError(c, 400, 'bad_request', 'Body is not valid JSON.');
        }
      }
      headers['Content-Type'] = 'application/json';
    } else if (request.method === 'PUT') {
      headers['Content-Length'] = '0'; // required by PUT /gists/{id}/star
    }

    let response: Response;
    try {
      response = await callUpstream(
        upstream,
        `${GITHUB_API_BASE}${request.path}${request.search}`,
        {
          method: request.method,
          headers,
          ...(body !== undefined ? { body } : {}),
        },
      );
    } catch (error) {
      const timeout = error instanceof UpstreamTimeoutError;
      c.get('log').warn({ route: request.route, timeout }, 'GitHub request failed');
      return timeout
        ? jsonError(c, 504, 'upstream_timeout', 'GitHub took too long to respond.')
        : jsonError(c, 502, 'upstream_error', 'Could not reach GitHub.');
    }

    if (response.status === 401) {
      // The token is no longer valid (revoked, or expired without a working refresh).
      jar.clearSession(c);
      return jsonError(c, 401, 'auth_expired', 'Your GitHub session expired. Sign in again.');
    }
    if (response.status >= 300 && response.status < 400 && response.status !== 304) {
      c.get('log').warn({ route: request.route, status: response.status }, 'unexpected redirect');
      return jsonError(c, 502, 'upstream_error', 'GitHub returned an unexpected redirect.');
    }

    const outHeaders = copyHeaders(response.headers, PASS_BACK_HEADERS);
    outHeaders.set('Cache-Control', 'no-store');
    // Preserve any Set-Cookie written by a transparent token refresh.
    for (const cookie of c.res.headers.getSetCookie()) outHeaders.append('Set-Cookie', cookie);
    const hasBody = response.status !== 204 && response.status !== 304;
    return new Response(hasBody ? response.body : null, {
      status: response.status,
      headers: outHeaders,
    });
  });

  return app;
}
