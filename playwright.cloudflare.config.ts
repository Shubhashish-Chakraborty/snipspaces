/**
 * The same browser tests against the Cloudflare Workers build (workerd, via `wrangler dev`) with
 * the mock GitHub: the runtime the live site uses. `pnpm e2e:cloudflare` builds first.
 */
import { defineConfig } from '@playwright/test';
import base from './playwright.config.ts';

const PORT = 4183;
const origin = `http://localhost:${PORT}`;

// Test-only values, never used outside the mock. They override the ones in wrangler.jsonc.
const vars = {
  NODE_ENV: 'test',
  APP_URL: origin,
  MOCK_GITHUB: 'true',
  SESSION_SECRET: 'AQIDBAUGBwgJCgsMDQ4PEBESExQVFhcYGRobHB0eHyA=',
  LOG_LEVEL: 'warn',
};
const flags = Object.entries(vars)
  .map(([name, value]) => `--var ${name}:${value}`)
  .join(' ');

export default defineConfig({
  ...base,
  use: { ...base.use, baseURL: origin },
  webServer: {
    command: `pnpm exec wrangler dev apps/api/src/worker-mock.ts --port ${PORT} --ip 127.0.0.1 ${flags}`,
    url: `${origin}/healthz`,
    reuseExistingServer: false,
    timeout: 60_000,
    env: {
      // The developer's .env must not leak into the tests.
      CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: 'false',
      WRANGLER_SEND_METRICS: 'false',
      WRANGLER_HIDE_BANNER: 'true',
    },
  },
});
