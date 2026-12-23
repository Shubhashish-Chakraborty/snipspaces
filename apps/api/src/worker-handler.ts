/**
 * The app on Cloudflare Workers. Cloudflare serves the built web files before this code runs
 * (wrangler.jsonc): only /, /api/*, /healthz and addresses with no matching file arrive here.
 */
import { createApp, type AppDependencies } from './app.ts';
import { ConfigError, loadConfig, type AppConfig } from './env.ts';
import { createLogger } from './logger.ts';
import { setSecurityHeaders } from './security/headers.ts';
import { realUpstream } from './upstream.ts';

/** Workers have no stdout: the console is where their log lines go. */
// eslint-disable-next-line no-console
const printLine = (line: string) => console.log(line);

export interface WorkerEnv {
  /** The built web app. */
  ASSETS: { fetch: (request: Request) => Promise<Response> };
  [name: string]: unknown;
}

type App = Awaited<ReturnType<typeof createApp>>;
type GitHubConnection = Pick<AppDependencies, 'upstream' | 'mock'>;

const isApi = (path: string) => /^\/(api(\/|$)|healthz$)/.test(path);

/** The variables and secrets set for the Worker (bindings such as ASSETS are not text). */
function textVariables(env: WorkerEnv): Record<string, string> {
  return Object.fromEntries(
    Object.entries(env).filter((e): e is [string, string] => typeof e[1] === 'string'),
  );
}

/** A missing secret: say so instead of failing without a word. */
function notSetUp(): Response {
  const response = Response.json(
    { error: 'internal_error', message: 'The server is not set up yet (docs/DEPLOY.md).' },
    { status: 503, headers: { 'Cache-Control': 'no-store' } },
  );
  setSecurityHeaders(response.headers, { isProduction: true });
  return response;
}

/**
 * The free workers.dev address still answers after the app moved to its own domain: send its pages
 * on (D-077). Never cached by browsers, so the app could move back.
 */
function movedTo(url: URL, env: WorkerEnv): string | null {
  if (!url.hostname.endsWith('.workers.dev')) return null;
  if (typeof env.APP_URL !== 'string' || !URL.canParse(env.APP_URL)) return null;
  const { origin } = new URL(env.APP_URL);
  return origin === url.origin ? null : `${origin}${url.pathname}${url.search}`;
}

function redirect(location: string): Response {
  const headers = new Headers({ Location: location, 'Cache-Control': 'no-store' });
  setSecurityHeaders(headers, { isProduction: true });
  return new Response(null, { status: 301, headers });
}

/** Addresses with no file: the app's own pages (/privacy) get index.html, missing files a 404. */
async function page(request: Request, env: WorkerEnv): Promise<Response> {
  const url = new URL(request.url);
  const isPage =
    (request.method === 'GET' || request.method === 'HEAD') && !/\.[a-z0-9]+$/i.test(url.pathname);
  const found = isPage
    ? await env.ASSETS.fetch(new Request(new URL('/', url), request))
    : new Response('Not found.', { status: 404 });
  const response = new Response(found.body, found); // a copy, so its headers can be changed
  response.headers.set('Cache-Control', 'no-cache');
  setSecurityHeaders(response.headers, { isProduction: env.NODE_ENV === 'production' });
  return response;
}

export function createWorkerHandler(
  connect: (config: AppConfig) => Promise<GitHubConnection> = () =>
    Promise.resolve({ upstream: realUpstream }),
) {
  // Kept for the life of this copy of the server. The finished app, not the promise of it: a
  // Worker may not wait on work that another request started.
  let app: App | undefined;

  async function buildApp(env: WorkerEnv): Promise<App> {
    const config = loadConfig(textVariables(env));
    const logger = createLogger(config.logLevel, {
      write: (line) => {
        printLine(line.trimEnd());
      },
    });
    return createApp({
      config,
      logger,
      ...(await connect(config)),
      getClientIp: (c) => c.req.header('cf-connecting-ip'),
    });
  }

  return {
    async fetch(request: Request, env: WorkerEnv): Promise<Response> {
      const url = new URL(request.url);
      if (!isApi(url.pathname)) {
        const moved = movedTo(url, env);
        return moved === null ? page(request, env) : redirect(moved);
      }
      try {
        app ??= await buildApp(env);
      } catch (error) {
        if (!(error instanceof ConfigError)) throw error;
        printLine(error.message); // names of missing settings, never their values
        return notSetUp();
      }
      return app.fetch(request);
    },
  };
}
