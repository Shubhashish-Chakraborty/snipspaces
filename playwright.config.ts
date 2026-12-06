import { defineConfig } from '@playwright/test';

const PORT = 4173;
export const E2E_ORIGIN = `http://localhost:${PORT}`;

/**
 * E2E runs against the production build (apps/web/dist served by the bundled API) with the mock
 * GitHub, so the real CSP, cookies and static serving are exercised. `pnpm e2e` builds first.
 */
export default defineConfig({
  testDir: 'e2e',
  // One server with one shared mock: run serially so tests can reset and steer the mock.
  workers: 1,
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: E2E_ORIGIN,
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      // No `devices[...]` preset: it fakes a Windows user agent on every host. Monaco picks Ctrl or
      // Cmd from the user agent, so a faked one hides keyboard bugs that real browsers have.
      use: { browserName: 'chromium', viewport: { width: 1440, height: 900 } },
    },
  ],
  webServer: {
    command: 'node apps/api/dist/server.js',
    url: `${E2E_ORIGIN}/healthz`,
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
    env: {
      NODE_ENV: 'test',
      PORT: String(PORT),
      APP_URL: E2E_ORIGIN,
      MOCK_GITHUB: 'true',
      STATIC_DIR: 'apps/web/dist',
      // Test-only secret (32 bytes of 0x01..0x20), never used outside the mock.
      SESSION_SECRET: 'AQIDBAUGBwgJCgsMDQ4PEBESExQVFhcYGRobHB0eHyA=',
      LOG_LEVEL: 'warn',
    },
  },
});
