/**
 * Builds the Hono app from configuration and dependencies. Web-standard APIs only, so the same app
 * can run on Node (server.ts) or, later, on Workers.
 */
import { Hono, type Context, type MiddlewareHandler } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { requestId } from 'hono/request-id';
import type { AppEnv, Services } from './app-env.ts';
import { createGitHubOAuth } from './auth/oauth.ts';
import { createSessionRefresher } from './auth/refresh.ts';
import { createAuthRoutes } from './auth/routes.ts';
import { createCookieJar } from './auth/session.ts';
import { createContactRoute } from './contact/route.ts';
import { createSealer } from './crypto/cookie-crypto.ts';
import type { AppConfig } from './env.ts';
import { createGitHubProxy } from './github/proxy.ts';
import { createRawRoute } from './github/raw.ts';
import { jsonError } from './http.ts';
import type { Logger } from './logger.ts';
import type { MockGitHub } from './mock/mock-github.ts';
import { csrfProtection } from './security/csrf.ts';
import { securityHeaders } from './security/headers.ts';
import { TokenBucketLimiter } from './security/rate-limiter.ts';
import { GITHUB_WEB_BASE, type UpstreamFetch } from './upstream.ts';

export interface AppDependencies {
  config: AppConfig;
  logger: Logger;
  upstream: UpstreamFetch;
  /** Present only in mock mode: mounts the mock's browser-facing pages. */
  mock?: MockGitHub;
  /** Client address for the limiter; supplied by the runtime adapter. */
  getClientIp?: (c: Context) => string | undefined;
  /** Limiter tuning, overridable in tests. */
  limits?: {
    ip: { capacity: number; refillPerSecond: number };
    session: { capacity: number; refillPerSecond: number };
  };
}

/** Five messages at once, then one every two minutes: a person, not a mailing run. */
const CONTACT_LIMIT = { capacity: 5, refillPerSecond: 1 / 120 };

const DEFAULT_LIMITS = {
  // These stop floods, not normal use: the client paces raw hydration to <= 20 requests/s and
  // sends REST calls one at a time.
  ip: { capacity: 600, refillPerSecond: 60 },
  session: { capacity: 600, refillPerSecond: 60 },
};

export async function createApp(deps: AppDependencies): Promise<Hono<AppEnv>> {
  const { config, logger, upstream, mock } = deps;
  const limits = deps.limits ?? DEFAULT_LIMITS;

  const [sessionSealer, oauthSealer] = await Promise.all([
    createSealer({ purpose: 'session', ...config.sessionSecrets }),
    createSealer({ purpose: 'oauth', ...config.sessionSecrets }),
  ]);
  const jar = createCookieJar({ sessionSealer, oauthSealer, secure: config.isProduction });
  const oauth = createGitHubOAuth({
    clientId: config.github.clientId,
    clientSecret: config.github.clientSecret,
    apiVersion: config.github.apiVersion,
    authorizeEndpoint: mock
      ? `${config.appUrl}/api/mock-github/login/oauth/authorize`
      : `${GITHUB_WEB_BASE}/login/oauth/authorize`,
    upstream,
    logger,
  });
  const services: Services = {
    config,
    logger,
    upstream,
    jar,
    oauth,
    refresher: createSessionRefresher({ oauth, logger }),
    sessionLimiter: new TokenBucketLimiter(limits.session),
    contactLimiter: new TokenBucketLimiter(CONTACT_LIMIT),
  };
  const ipLimiter = new TokenBucketLimiter(limits.ip);

  const app = new Hono<AppEnv>();

  app.use('*', requestId());
  app.use('*', async (c, next) => {
    const start = Date.now();
    const log = logger.child({ reqId: c.get('requestId') });
    c.set('log', log);
    await next();
    // Path only: query strings can carry raw URLs and are never logged.
    const entry = {
      method: c.req.method,
      path: new URL(c.req.url).pathname,
      status: c.res.status,
      ms: Date.now() - start,
    };
    if (entry.path === '/healthz') log.debug(entry, 'request');
    else log.info(entry, 'request');
  });
  app.use('*', securityHeaders({ isProduction: config.isProduction }));

  app.get('/healthz', (c) => c.json({ status: 'ok' }, 200, { 'Cache-Control': 'no-store' }));

  const limitByIp: MiddlewareHandler<AppEnv> = async (c, next) => {
    const ip = deps.getClientIp?.(c) ?? 'unknown';
    const result = ipLimiter.take(`ip:${ip}`);
    if (!result.allowed) {
      return jsonError(c, 429, 'too_many_requests', 'Too many requests. Slow down.', {
        'Retry-After': String(result.retryAfterSeconds),
      });
    }
    await next();
  };
  app.use('/api/*', limitByIp);
  app.use(
    '/api/*',
    bodyLimit({
      maxSize: config.maxBodyBytes,
      onError: (c) => jsonError(c, 413, 'payload_too_large', 'Request body is too large.'),
    }),
  );
  app.use('/api/*', csrfProtection(config.appUrl));

  app.route('/api/auth', createAuthRoutes(services));
  app.route('/api/github', createGitHubProxy(services));
  app.route('/api/raw', createRawRoute(services));
  app.route(
    '/api/contact',
    createContactRoute(services, (c) => deps.getClientIp?.(c)),
  );
  if (mock) app.route('/api/mock-github', mock.browserApp);
  app.all('/api/*', (c) => jsonError(c, 404, 'not_found', 'Not found.'));

  app.onError((error, c) => {
    // The request logger is missing if the failure happened before the logging middleware ran.
    const log = (c.get('log') as Logger | undefined) ?? logger;
    log.error(
      { errName: error.name, errMessage: error.message, stack: error.stack },
      'unhandled error',
    );
    return jsonError(c, 500, 'internal_error', 'Something went wrong on the server. Try again.');
  });

  return app;
}
