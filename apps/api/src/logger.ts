/**
 * Structured logging with pino. Handlers never log headers or bodies; redaction is the safety net
 * for anything that slips through (tokens, cookies, auth headers, gist content).
 *
 * The server build is named explicitly: bundlers for Cloudflare Workers would otherwise pick
 * pino's browser build, which ignores `redact` (D-061).
 */
import { pino, type DestinationStream, type Logger } from 'pino/pino.js';

export type { Logger };

const SENSITIVE_KEYS = [
  'authorization',
  'Authorization',
  'cookie',
  'Cookie',
  'set-cookie',
  'Set-Cookie',
  'accessToken',
  'refreshToken',
  'access_token',
  'refresh_token',
  'token',
  'code',
  'code_verifier',
  'verifier',
  'state',
  'client_secret',
  'clientSecret',
  'password',
  'secret',
  'body',
  'content',
  'files',
];

/** Redact each key at the top level and up to three levels deep (headers, req.headers, err.request.headers). */
export const REDACT_PATHS = SENSITIVE_KEYS.flatMap((key) => {
  const quoted = /^[A-Za-z_][A-Za-z0-9_]*$/.test(key) ? `.${key}` : `["${key}"]`;
  const top = quoted.startsWith('.') ? quoted.slice(1) : quoted;
  return [top, `*${quoted}`, `*.*${quoted}`, `*.*.*${quoted}`];
});

export function createLogger(level: string, destination?: DestinationStream): Logger {
  const options = {
    level,
    base: { service: 'snipspaces-api' },
    redact: { paths: REDACT_PATHS, censor: '[REDACTED]' },
    timestamp: pino.stdTimeFunctions.isoTime,
  };
  return destination ? pino(options, destination) : pino(options);
}
