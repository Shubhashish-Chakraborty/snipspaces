import { describe, expect, it } from 'vitest';
import { ConfigError, DEFAULT_GITHUB_API_VERSION, loadConfig } from './env.ts';
import { TEST_SECRET } from './testing/harness.ts';

const REAL = {
  NODE_ENV: 'development',
  APP_URL: 'http://localhost:5173',
  GITHUB_CLIENT_ID: 'Iv1.abc',
  GITHUB_CLIENT_SECRET: 'shh',
  SESSION_SECRET: TEST_SECRET,
};

function message(env: Record<string, string | undefined>): string {
  try {
    loadConfig(env);
  } catch (error) {
    expect(error).toBeInstanceOf(ConfigError);
    return (error as Error).message;
  }
  throw new Error('expected loadConfig to throw');
}

describe('loadConfig', () => {
  it('loads a valid real configuration with defaults', () => {
    const config = loadConfig(REAL);
    expect(config).toMatchObject({
      nodeEnv: 'development',
      port: 8787,
      appUrl: 'http://localhost:5173',
      github: { clientId: 'Iv1.abc', clientSecret: 'shh', apiVersion: DEFAULT_GITHUB_API_VERSION },
      maxBodyBytes: 10 * 1024 * 1024,
      mockGithub: false,
      trustProxy: false,
      ephemeralSessionSecret: false,
    });
    expect(config.sessionSecrets.current).toHaveLength(32);
  });

  it('treats empty strings from .env as unset', () => {
    const config = loadConfig({
      ...REAL,
      SESSION_SECRET_PREVIOUS: '',
      STATIC_DIR: '',
      PORT: '',
      MOCK_GITHUB: '',
    });
    expect(config.sessionSecrets.previous).toBeUndefined();
    expect(config.staticDir).toBeUndefined();
    expect(config.port).toBe(8787);
  });

  it('refuses MOCK_GITHUB in production', () => {
    expect(
      message({
        ...REAL,
        NODE_ENV: 'production',
        APP_URL: 'https://snipspaces.example',
        MOCK_GITHUB: 'true',
      }),
    ).toMatch(/MOCK_GITHUB=true is refused when NODE_ENV=production/);
  });

  it('requires OAuth credentials unless mocking', () => {
    const text = message({ ...REAL, GITHUB_CLIENT_ID: '', GITHUB_CLIENT_SECRET: undefined });
    expect(text).toMatch(/GITHUB_CLIENT_ID is required/);
    expect(text).toMatch(/GITHUB_CLIENT_SECRET is required/);
  });

  it('requires a 32-byte base64 SESSION_SECRET', () => {
    expect(message({ ...REAL, SESSION_SECRET: 'short' })).toMatch(/SESSION_SECRET must be base64/);
    expect(message({ ...REAL, SESSION_SECRET: btoa('x'.repeat(16)) })).toMatch(/at least 32/);
    expect(message({ ...REAL, SESSION_SECRET: '' })).toMatch(/SESSION_SECRET is required/);
  });

  it('allows an ephemeral secret only for mock mode outside production', () => {
    const config = loadConfig({ NODE_ENV: 'development', MOCK_GITHUB: 'true' });
    expect(config.ephemeralSessionSecret).toBe(true);
    expect(config.sessionSecrets.current).toHaveLength(32);
    expect(config.github.clientId).toBe('mock-client-id');
  });

  it('validates APP_URL', () => {
    expect(message({ ...REAL, APP_URL: 'http://localhost:5173/app' })).toMatch(/origin only/);
    expect(message({ ...REAL, APP_URL: 'ftp://x' })).toMatch(/APP_URL/);
    expect(
      message({ ...REAL, NODE_ENV: 'production', APP_URL: 'http://snipspaces.example' }),
    ).toMatch(/https in production/);
    expect(loadConfig({ ...REAL, APP_URL: 'http://localhost:5173/' }).appUrl).toBe(
      'http://localhost:5173',
    );
  });

  it('validates booleans and numbers', () => {
    expect(message({ ...REAL, TRUST_PROXY: 'yes' })).toMatch(/TRUST_PROXY: must be true or false/);
    expect(message({ ...REAL, PORT: '99999' })).toMatch(/PORT/);
    expect(message({ ...REAL, GITHUB_API_VERSION: 'latest' })).toMatch(/GITHUB_API_VERSION/);
  });
});
