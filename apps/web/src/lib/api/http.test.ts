import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  apiJson,
  apiRequest,
  ApiError,
  AuthRequiredError,
  InvalidResponseError,
  NetworkError,
} from './http';

function mockFetch(response: Response | Error) {
  const fn = vi.fn((_input: RequestInfo | URL, _init?: RequestInit) =>
    response instanceof Error ? Promise.reject(response) : Promise.resolve(response),
  );
  vi.stubGlobal('fetch', fn);
  return fn;
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('apiRequest', () => {
  it('sends the CSRF header on writes but not on reads', async () => {
    const fn = mockFetch(new Response(null, { status: 204 }));
    await apiRequest('/api/auth/logout', { method: 'POST' });
    expect(new Headers(fn.mock.calls[0]?.[1]?.headers).get('x-snipspaces-csrf')).toBe('1');
    await apiRequest('/api/auth/session');
    expect(new Headers(fn.mock.calls[1]?.[1]?.headers).get('x-snipspaces-csrf')).toBeNull();
    expect(fn.mock.calls[1]?.[1]?.credentials).toBe('same-origin');
  });

  it('serializes JSON bodies', async () => {
    const fn = mockFetch(json({}));
    await apiRequest('/api/github/gists', { method: 'POST', body: { a: 1 } });
    expect(fn.mock.calls[0]?.[1]?.body).toBe('{"a":1}');
    expect(new Headers(fn.mock.calls[0]?.[1]?.headers).get('content-type')).toBe(
      'application/json',
    );
  });

  it('maps auth failures to AuthRequiredError', async () => {
    mockFetch(
      json({ error: 'auth_expired', message: 'Your GitHub session expired. Sign in again.' }, 401),
    );
    await expect(apiRequest('/api/github/gists')).rejects.toBeInstanceOf(AuthRequiredError);
  });

  it('maps our error bodies and retry-after', async () => {
    mockFetch(
      json({ error: 'too_many_requests', message: 'Slow down.' }, 429, { 'Retry-After': '7' }),
    );
    const error = await apiRequest('/api/github/gists').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 429, code: 'too_many_requests', retryAfterSeconds: 7 });
  });

  it('keeps GitHub error messages that pass through the proxy', async () => {
    mockFetch(json({ message: 'Validation Failed' }, 422));
    await expect(apiRequest('/api/github/gists')).rejects.toMatchObject({
      code: 'unknown',
      message: 'Validation Failed',
    });
  });

  it('treats 304 as success', async () => {
    mockFetch(new Response(null, { status: 304 }));
    expect((await apiRequest('/api/github/gists')).status).toBe(304);
  });

  it('maps transport failures to NetworkError', async () => {
    mockFetch(new TypeError('Failed to fetch'));
    await expect(apiRequest('/api/github/gists')).rejects.toBeInstanceOf(NetworkError);
  });
});

describe('apiJson', () => {
  it('validates the response shape', async () => {
    mockFetch(json({ ok: true }));
    expect(await apiJson('/x', z.object({ ok: z.boolean() }))).toEqual({ ok: true });
    mockFetch(json({ ok: 'yes' }));
    await expect(apiJson('/x', z.object({ ok: z.boolean() }))).rejects.toBeInstanceOf(
      InvalidResponseError,
    );
  });
});
