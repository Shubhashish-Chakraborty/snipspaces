/**
 * Node entry point (the only Node-specific module): env, logging, upstream selection, static SPA
 * serving and the HTTP listener.
 */
import { serve } from '@hono/node-server';
import { getConnInfo } from '@hono/node-server/conninfo';
import { serveStatic } from '@hono/node-server/serve-static';
import { existsSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import type { Context } from 'hono';
import { createApp } from './app.ts';
import { ConfigError, loadConfig, type AppConfig } from './env.ts';
import { createLogger } from './logger.ts';
import { createMockGitHub } from './mock/mock-github.ts';
import { realUpstream } from './upstream.ts';

function clientIp(config: AppConfig) {
  return (c: Context): string | undefined => {
    if (config.trustProxy) {
      const forwarded = c.req.header('x-forwarded-for')?.split(',')[0]?.trim();
      if (forwarded) return forwarded;
    }
    try {
      return getConnInfo(c).remote.address;
    } catch {
      return undefined;
    }
  };
}

async function main(): Promise<void> {
  let config: AppConfig;
  try {
    config = loadConfig(process.env);
  } catch (error) {
    if (error instanceof ConfigError) {
      console.error(
        `\n${error.message}\n\nCopy .env.example to .env and fill it in (docs/SETUP.md).\n`,
      );
      process.exit(1);
    }
    throw error;
  }

  const logger = createLogger(config.logLevel);
  const mock = config.mockGithub
    ? await createMockGitHub({
        clientId: config.github.clientId,
        clientSecret: config.github.clientSecret,
        appUrl: config.appUrl,
        ...(config.mockGistCount !== undefined ? { gistCount: config.mockGistCount } : {}),
      })
    : undefined;
  if (mock)
    logger.warn(
      'MOCK_GITHUB=true: using the in-process fake GitHub. Never use this in production.',
    );
  if (config.ephemeralSessionSecret) {
    logger.warn(
      'SESSION_SECRET not set: using a random one. Sessions end when the server restarts.',
    );
  }

  const app = await createApp({
    config,
    logger,
    upstream: mock?.upstream ?? realUpstream,
    ...(mock ? { mock } : {}),
    getClientIp: clientIp(config),
  });

  if (config.staticDir) {
    const absolute = resolve(config.staticDir);
    if (!existsSync(resolve(absolute, 'index.html'))) {
      logger.fatal({ staticDir: absolute }, 'STATIC_DIR has no index.html. Run pnpm build first.');
      process.exit(1);
    }
    // serveStatic resolves `root` against the working directory.
    const root = relative(process.cwd(), absolute) || '.';
    // HTML must always revalidate so a deploy is picked up; hashed assets can be cached forever.
    app.use('*', async (c, next) => {
      await next();
      if (c.res.headers.get('Content-Type')?.startsWith('text/html')) {
        c.res.headers.set('Cache-Control', 'no-cache');
      }
    });
    app.use('/assets/*', async (c, next) => {
      await next();
      if (c.res.status === 200) c.header('Cache-Control', 'public, max-age=31536000, immutable');
    });
    app.get('*', serveStatic({ root }));
    // SPA fallback for client routes (paths without a file extension).
    app.get('*', async (c, next) => {
      if (/\.[a-z0-9]+$/i.test(c.req.path)) return next();
      return serveStatic({ root, path: 'index.html' })(c, next);
    });
  }

  const server = serve({ fetch: app.fetch, port: config.port }, (info) => {
    logger.info(
      {
        port: info.port,
        appUrl: config.appUrl,
        mock: config.mockGithub,
        static: Boolean(config.staticDir),
      },
      'SnipSpaces API listening',
    );
  });

  const shutdown = (signal: string) => {
    logger.info({ signal }, 'shutting down');
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

await main();
