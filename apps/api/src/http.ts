import type { ApiErrorCode } from '@snipspaces/shared/api-types';
import type { Context } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';

/** Uniform JSON error body for our own endpoints: `{ error, message }`. */
export function jsonError(
  c: Context,
  status: ContentfulStatusCode,
  error: ApiErrorCode,
  message: string,
  headers?: Record<string, string>,
): Response {
  return c.json({ error, message }, status, { 'Cache-Control': 'no-store', ...headers });
}
