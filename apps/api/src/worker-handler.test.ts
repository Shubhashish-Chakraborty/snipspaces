import { describe, expect, it } from 'vitest';
import { createWorkerHandler, type WorkerEnv } from './worker-handler.ts';

const OLD = 'https://snipspaces.someone.workers.dev';
const NEW = 'https://snipspaces.example';

function env(overrides: Record<string, unknown> = {}): WorkerEnv {
  return {
    ASSETS: {
      fetch: () => Promise.resolve(new Response('<!doctype html>', { status: 200 })),
    },
    NODE_ENV: 'production',
    APP_URL: NEW,
    ...overrides,
  };
}
const get = (url: string, e = env(), init?: RequestInit) =>
  createWorkerHandler().fetch(new Request(url, init), e);

describe('the old workers.dev address', () => {
  it.each(['/', '/privacy', '/contact?topic=bug'])('sends %s to the real address', async (path) => {
    const response = await get(OLD + path);
    expect(response.status).toBe(301);
    expect(response.headers.get('Location')).toBe(NEW + path);
    // Browsers must not remember it: the app may have to move back.
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
  });

  it('cannot be turned into a redirect to another site', async () => {
    const response = await get(`${OLD}//evil.example/x`);
    expect(new URL(response.headers.get('Location') ?? '').origin).toBe(NEW);
  });

  it('does not redirect API calls: a page still open there gets a readable answer', async () => {
    const response = await get(`${OLD}/api/auth/session`);
    expect(response.headers.get('Location')).toBeNull();
  });
});

describe('pages that are not redirected', () => {
  it('serves the real address', async () => {
    const response = await get(`${NEW}/`);
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-cache');
  });

  it('serves workers.dev while that is the real address', async () => {
    expect((await get(`${OLD}/`, env({ APP_URL: OLD }))).status).toBe(200);
  });

  it('serves the local test server', async () => {
    const local = env({ NODE_ENV: 'test', APP_URL: 'http://localhost:4183' });
    expect((await get('http://localhost:4183/', local)).status).toBe(200);
  });
});
