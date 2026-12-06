/** Test harness: the real app wired to the mock GitHub, plus a tiny cookie-aware client. */
import { createApp, type AppDependencies } from '../app.ts';
import { loadConfig } from '../env.ts';
import { createLogger } from '../logger.ts';
import { createMockGitHub, type MockGitHub } from '../mock/mock-github.ts';

export const APP_URL = 'http://localhost:5173';
export const TEST_SECRET = btoa(
  String.fromCharCode(...Array.from({ length: 32 }, (_, i) => i + 1)),
);

export interface Harness {
  mock: MockGitHub;
  client: TestClient;
  /** A second client with its own cookie jar. */
  newClient: () => TestClient;
}

export interface TestClient {
  cookies: Map<string, string>;
  request: (path: string, init?: RequestInit & { csrf?: boolean }) => Promise<Response>;
  login: () => Promise<void>;
}

export async function createHarness(
  env: Record<string, string> = {},
  extra: Partial<Pick<AppDependencies, 'limits'>> = {},
): Promise<Harness> {
  const config = loadConfig({
    NODE_ENV: 'test',
    APP_URL,
    MOCK_GITHUB: 'true',
    SESSION_SECRET: TEST_SECRET,
    LOG_LEVEL: 'silent',
    ...env,
  });
  const mock = await createMockGitHub({
    clientId: config.github.clientId,
    clientSecret: config.github.clientSecret,
    appUrl: config.appUrl,
    gistCount: 150,
  });
  const app = await createApp({
    config,
    logger: createLogger('silent'),
    upstream: mock.upstream,
    mock,
    getClientIp: () => '203.0.113.7',
    ...extra,
  });

  function newClient(): TestClient {
    const cookies = new Map<string, string>();
    const client: TestClient = {
      cookies,
      async request(path, init = {}) {
        const { csrf = true, ...rest } = init;
        const headers = new Headers(rest.headers);
        if (cookies.size)
          headers.set('Cookie', [...cookies].map(([k, v]) => `${k}=${v}`).join('; '));
        const method = (rest.method ?? 'GET').toUpperCase();
        if (csrf && method !== 'GET') {
          if (!headers.has('x-snipspaces-csrf')) headers.set('x-snipspaces-csrf', '1');
          if (!headers.has('Origin')) headers.set('Origin', APP_URL);
        }
        const url = path.startsWith('http') ? path : `http://localhost:8787${path}`;
        const response = await app.request(url, { ...rest, headers });
        for (const line of response.headers.getSetCookie()) {
          const [pair = '', ...attrs] = line.split(';');
          const eq = pair.indexOf('=');
          const name = pair.slice(0, eq).trim();
          const value = pair.slice(eq + 1).trim();
          const expired = attrs.some((a) => /^\s*max-age=0$/i.test(a)) || value === '';
          if (expired) cookies.delete(name);
          else cookies.set(name, value);
        }
        return response;
      },
      async login() {
        const start = await client.request('/api/auth/login');
        const authorize = new URL(start.headers.get('Location') ?? '');
        const page = await client.request(`${authorize.pathname}${authorize.search}`);
        const html = await page.text();
        const href = /id="authorize" href="([^"]+)"/.exec(html)?.[1]?.replace(/&#38;/g, '&');
        if (!href) throw new Error(`no authorize link in mock page: ${html}`);
        const callback = new URL(href);
        const done = await client.request(`${callback.pathname}${callback.search}`);
        if (done.headers.get('Location') !== '/') {
          throw new Error(`login failed: ${done.headers.get('Location')}`);
        }
      },
    };
    return client;
  }

  return { mock, client: newClient(), newClient };
}
