import type { GitHubOAuth } from './auth/oauth.ts';
import type { SessionRefresher } from './auth/refresh.ts';
import type { CookieJar } from './auth/session.ts';
import type { AppConfig } from './env.ts';
import type { Logger } from './logger.ts';
import type { TokenBucketLimiter } from './security/rate-limiter.ts';
import type { UpstreamFetch } from './upstream.ts';

/** Hono context variables set by middleware. */
export interface AppEnv {
  Variables: {
    requestId: string;
    log: Logger;
  };
}

/** Everything route handlers need, created once in createApp. */
export interface Services {
  config: AppConfig;
  logger: Logger;
  upstream: UpstreamFetch;
  jar: CookieJar;
  oauth: GitHubOAuth;
  refresher: SessionRefresher;
  /** Per-session limiter for proxy and raw routes (keyed by login). */
  sessionLimiter: TokenBucketLimiter;
  /** Per-address limiter for the public contact form. */
  contactLimiter: TokenBucketLimiter;
}
