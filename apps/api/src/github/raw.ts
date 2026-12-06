/**
 * GET /api/raw?url=...: gist file content from gist.githubusercontent.com only.
 * Does not use the token and does not consume REST quota. Requires a signed-in session so this
 * server is not an anonymous content proxy.
 */
import { parseRawUrl } from '@snipspaces/shared/raw-url';
import { Hono } from 'hono';
import type { AppEnv, Services } from '../app-env.ts';
import { lookupSession } from '../auth/refresh.ts';
import { jsonError } from '../http.ts';
import { callUpstream, USER_AGENT, UpstreamTimeoutError } from '../upstream.ts';

/** Wraps a body stream so it errors once more than `limit` bytes have passed through. */
function limitStream(body: ReadableStream<Uint8Array>, limit: number): ReadableStream<Uint8Array> {
  let seen = 0;
  return body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        seen += chunk.byteLength;
        if (seen > limit) controller.error(new Error('Raw content exceeds size limit'));
        else controller.enqueue(chunk);
      },
    }),
  );
}

export function createRawRoute(services: Services): Hono<AppEnv> {
  const { config, jar, refresher, upstream, sessionLimiter } = services;
  const app = new Hono<AppEnv>();

  app.get('/', async (c) => {
    const target = c.req.query('url');
    const parsed = target ? parseRawUrl(target) : null;
    if (!parsed) return jsonError(c, 400, 'bad_request', 'Not a gist raw URL.');

    const found = await lookupSession(c, jar, refresher);
    if (!found.ok) {
      return jsonError(
        c,
        401,
        found.reason === 'expired' ? 'auth_expired' : 'unauthorized',
        'Sign in to continue.',
      );
    }
    const limited = sessionLimiter.take(found.session.login);
    if (!limited.allowed) {
      return jsonError(c, 429, 'too_many_requests', 'Too many requests. Slow down.', {
        'Retry-After': String(limited.retryAfterSeconds),
      });
    }

    let response: Response;
    try {
      // Fetch the canonical URL rebuilt from validated parts, never the raw input.
      response = await callUpstream(upstream, parsed.canonical, {
        method: 'GET',
        headers: { 'User-Agent': USER_AGENT, Accept: '*/*' },
      });
    } catch (error) {
      const timeout = error instanceof UpstreamTimeoutError;
      return timeout
        ? jsonError(c, 504, 'upstream_timeout', 'GitHub took too long to respond.')
        : jsonError(c, 502, 'upstream_error', 'Could not reach GitHub.');
    }

    if (response.status === 404) return jsonError(c, 404, 'not_found', 'File not found on GitHub.');
    if (response.status === 429) {
      return jsonError(c, 429, 'too_many_requests', 'GitHub is rate limiting raw content.', {
        'Retry-After': response.headers.get('retry-after') ?? '60',
      });
    }
    if (response.status !== 200 || !response.body) {
      // Includes 3xx: redirects are never followed (they could point at another host).
      c.get('log').warn({ status: response.status }, 'raw fetch failed');
      return jsonError(c, 502, 'upstream_error', 'GitHub could not serve this file.');
    }
    const length = Number(response.headers.get('content-length') ?? '0');
    if (length > config.maxBodyBytes) {
      return jsonError(c, 413, 'payload_too_large', 'File is too large to load in the browser.');
    }

    const headers = new Headers({
      // Never let the browser render gist content as a document on our origin.
      'Content-Type': 'text/plain; charset=utf-8',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Content-Disposition': 'attachment',
      // Content-addressed (blob sha) URLs never change. `private`, not `public`: the content can
      // come from a secret gist and this route requires a session (DECISIONS.md D-019).
      'Cache-Control': parsed.sha ? 'private, max-age=31536000, immutable' : 'no-store',
    });
    if (length > 0) headers.set('Content-Length', String(length));
    return new Response(limitStream(response.body, config.maxBodyBytes), { status: 200, headers });
  });

  return app;
}
