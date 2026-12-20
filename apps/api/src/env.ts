/**
 * Environment configuration, validated with zod at boot. Fails fast with a readable message.
 */
import { z } from 'zod';
import { base64ToBytes, randomBytes } from './encoding.ts';

export const DEFAULT_GITHUB_API_VERSION = '2026-03-10';
const MIN_SECRET_BYTES = 32;

export interface AppConfig {
  nodeEnv: 'development' | 'test' | 'production';
  isProduction: boolean;
  port: number;
  /** Browser-facing origin, no trailing slash, e.g. http://localhost:5173 */
  appUrl: string;
  github: {
    clientId: string;
    clientSecret: string;
    apiVersion: string;
  };
  sessionSecrets: {
    current: Uint8Array<ArrayBuffer>;
    previous?: Uint8Array<ArrayBuffer>;
  };
  /** True when SESSION_SECRET was absent and a random one was generated (mock/dev only). */
  ephemeralSessionSecret: boolean;
  maxBodyBytes: number;
  logLevel: 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace' | 'silent';
  trustProxy: boolean;
  /** The contact form's mail: absent until a Resend key and an address are set. */
  contact?: { apiKey: string; to: string };
  staticDir?: string;
  mockGithub: boolean;
  /** How many gists the mock generates (performance measurements). */
  mockGistCount?: number;
}

export class ConfigError extends Error {
  override name = 'ConfigError';
}

const emptyToUndefined = (value: unknown) =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

const optionalString = z.preprocess(emptyToUndefined, z.string().optional());

const booleanFlag = z.preprocess(
  emptyToUndefined,
  z
    .enum(['true', 'false', '1', '0'], { error: 'must be true or false' })
    .optional()
    .transform((value) => value === 'true' || value === '1'),
);

const secret = (name: string) =>
  z.preprocess(
    emptyToUndefined,
    z
      .string()
      .optional()
      .transform((value, ctx) => {
        if (value === undefined) return undefined;
        const bytes = base64ToBytes(value);
        if (!bytes || bytes.length < MIN_SECRET_BYTES) {
          ctx.addIssue({
            code: 'custom',
            message: `${name} must be base64 encoding at least ${MIN_SECRET_BYTES} random bytes (generate with: openssl rand -base64 32)`,
          });
          return z.NEVER;
        }
        return bytes;
      }),
  );

const envSchema = z
  .object({
    NODE_ENV: z.preprocess(
      emptyToUndefined,
      z.enum(['development', 'test', 'production']).default('development'),
    ),
    PORT: z.preprocess(emptyToUndefined, z.coerce.number().int().min(1).max(65535).default(8787)),
    APP_URL: z.preprocess(
      emptyToUndefined,
      z
        .url({ protocol: /^https?$/, error: 'APP_URL must be an http(s) URL' })
        .default('http://localhost:5173')
        .transform((value, ctx) => {
          const url = new URL(value);
          if (url.pathname !== '/' || url.search !== '' || url.hash !== '') {
            ctx.addIssue({
              code: 'custom',
              message: 'APP_URL must be an origin only (no path, query or fragment)',
            });
            return z.NEVER;
          }
          return url.origin;
        }),
    ),
    GITHUB_CLIENT_ID: optionalString,
    GITHUB_CLIENT_SECRET: optionalString,
    SESSION_SECRET: secret('SESSION_SECRET'),
    SESSION_SECRET_PREVIOUS: secret('SESSION_SECRET_PREVIOUS'),
    GITHUB_API_VERSION: z.preprocess(
      emptyToUndefined,
      z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/, 'GITHUB_API_VERSION must look like 2026-03-10')
        .default(DEFAULT_GITHUB_API_VERSION),
    ),
    MAX_BODY_BYTES: z.preprocess(
      emptyToUndefined,
      z.coerce
        .number()
        .int()
        .min(1024)
        .max(100 * 1024 * 1024)
        .default(10 * 1024 * 1024),
    ),
    LOG_LEVEL: z.preprocess(
      emptyToUndefined,
      z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
    ),
    TRUST_PROXY: booleanFlag,
    RESEND_API_KEY: optionalString,
    CONTACT_TO: z.preprocess(emptyToUndefined, z.email().optional()),
    STATIC_DIR: optionalString,
    MOCK_GITHUB: booleanFlag,
    MOCK_GIST_COUNT: z.preprocess(
      emptyToUndefined,
      z.coerce.number().int().min(1).max(10_000).optional(),
    ),
  })
  .superRefine((env, ctx) => {
    const isProduction = env.NODE_ENV === 'production';
    if (env.MOCK_GITHUB && isProduction) {
      ctx.addIssue({
        code: 'custom',
        path: ['MOCK_GITHUB'],
        message: 'MOCK_GITHUB=true is refused when NODE_ENV=production',
      });
    }
    if (!env.MOCK_GITHUB) {
      if (!env.GITHUB_CLIENT_ID)
        ctx.addIssue({
          code: 'custom',
          path: ['GITHUB_CLIENT_ID'],
          message: 'GITHUB_CLIENT_ID is required (see docs/SETUP.md), or set MOCK_GITHUB=true',
        });
      if (!env.GITHUB_CLIENT_SECRET)
        ctx.addIssue({
          code: 'custom',
          path: ['GITHUB_CLIENT_SECRET'],
          message: 'GITHUB_CLIENT_SECRET is required (see docs/SETUP.md), or set MOCK_GITHUB=true',
        });
    }
    if (!env.SESSION_SECRET && (isProduction || !env.MOCK_GITHUB)) {
      ctx.addIssue({
        code: 'custom',
        path: ['SESSION_SECRET'],
        message: 'SESSION_SECRET is required (generate with: openssl rand -base64 32)',
      });
    }
    if (isProduction && !env.APP_URL.startsWith('https://')) {
      ctx.addIssue({
        code: 'custom',
        path: ['APP_URL'],
        message: 'APP_URL must use https in production',
      });
    }
  });

export const MOCK_CLIENT_ID = 'mock-client-id';
export const MOCK_CLIENT_SECRET = 'mock-client-secret';

export function loadConfig(env: Record<string, string | undefined>): AppConfig {
  const result = envSchema.safeParse(env);
  if (!result.success) {
    const lines = result.error.issues.map((issue) => {
      const key = issue.path.join('.') || 'env';
      return `  - ${key}: ${issue.message}`;
    });
    throw new ConfigError(`Invalid environment configuration:\n${lines.join('\n')}`);
  }
  const e = result.data;
  const ephemeral = e.SESSION_SECRET === undefined;
  // The mock catches every outbound call, so it can have a pretend key and address.
  const resendKey = e.RESEND_API_KEY ?? (e.MOCK_GITHUB ? 'mock-resend-key' : undefined);
  const contactTo = e.CONTACT_TO ?? (e.MOCK_GITHUB ? 'owner@example.test' : undefined);
  return {
    nodeEnv: e.NODE_ENV,
    isProduction: e.NODE_ENV === 'production',
    port: e.PORT,
    appUrl: e.APP_URL,
    github: {
      clientId: e.GITHUB_CLIENT_ID ?? MOCK_CLIENT_ID,
      clientSecret: e.GITHUB_CLIENT_SECRET ?? MOCK_CLIENT_SECRET,
      apiVersion: e.GITHUB_API_VERSION,
    },
    sessionSecrets: {
      current: e.SESSION_SECRET ?? randomBytes(32),
      ...(e.SESSION_SECRET_PREVIOUS ? { previous: e.SESSION_SECRET_PREVIOUS } : {}),
    },
    ephemeralSessionSecret: ephemeral,
    maxBodyBytes: e.MAX_BODY_BYTES,
    logLevel: e.LOG_LEVEL,
    trustProxy: e.TRUST_PROXY,
    ...(resendKey && contactTo ? { contact: { apiKey: resendKey, to: contactTo } } : {}),
    ...(e.STATIC_DIR ? { staticDir: e.STATIC_DIR } : {}),
    mockGithub: e.MOCK_GITHUB,
    ...(e.MOCK_GIST_COUNT !== undefined ? { mockGistCount: e.MOCK_GIST_COUNT } : {}),
  };
}
