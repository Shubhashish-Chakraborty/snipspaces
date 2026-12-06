/**
 * The only module that calls fetch. Same-origin requests to /api, CSRF header on writes, typed
 * errors for every failure so callers can show actionable messages.
 */
import {
  apiErrorBodySchema,
  CSRF_HEADER,
  CSRF_HEADER_VALUE,
  type ApiErrorCode,
} from '@snipspaces/shared/api-types';
import type { z } from 'zod';

export class ApiError extends Error {
  override name = 'ApiError';
  readonly status: number;
  readonly code: ApiErrorCode | 'unknown';
  readonly retryAfterSeconds: number | null;

  constructor(
    status: number,
    code: ApiErrorCode | 'unknown',
    message: string,
    retryAfterSeconds: number | null = null,
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

/** The session is gone or expired; the UI should offer to sign in again (drafts are kept). */
export class AuthRequiredError extends ApiError {
  override name = 'AuthRequiredError';
}

/** The browser could not reach our server at all (offline, server down). */
export class NetworkError extends Error {
  override name = 'NetworkError';
}

/** The server answered with something that does not match the expected shape. */
export class InvalidResponseError extends Error {
  override name = 'InvalidResponseError';
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

/** Sends a same-origin request. Resolves with any HTTP response; throws only on transport failure. */
export async function apiFetch(path: string, options: RequestOptions = {}): Promise<Response> {
  const method = options.method ?? 'GET';
  const headers: Record<string, string> = { Accept: 'application/json', ...options.headers };
  if (method !== 'GET') headers[CSRF_HEADER] = CSRF_HEADER_VALUE;
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';

  try {
    return await fetch(path, {
      method,
      headers,
      credentials: 'same-origin',
      // The client manages its own cache (IndexedDB + ETags); never let the HTTP cache answer.
      cache: 'no-store',
      ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
      ...(options.signal ? { signal: options.signal } : {}),
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new NetworkError('Could not reach the SnipSpaces server. Check your connection.');
  }
}

/** Like apiFetch, but turns every non-2xx/304 response into a typed ApiError. */
export async function apiRequest(path: string, options: RequestOptions = {}): Promise<Response> {
  const response = await apiFetch(path, options);
  if (response.ok || response.status === 304) return response;
  throw await toApiError(response);
}

export async function toApiError(response: Response): Promise<ApiError> {
  const retryAfter = Number(response.headers.get('retry-after'));
  const retryAfterSeconds = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : null;
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    // Non-JSON error body: fall through to a generic message.
  }
  const parsed = apiErrorBodySchema.safeParse(body);
  if (parsed.success) {
    const { error, message } = parsed.data;
    if (error === 'unauthorized' || error === 'auth_expired') {
      return new AuthRequiredError(response.status, error, message, retryAfterSeconds);
    }
    return new ApiError(response.status, error, message, retryAfterSeconds);
  }
  // GitHub error bodies come through the proxy as { message }.
  const githubMessage =
    typeof body === 'object' &&
    body !== null &&
    'message' in body &&
    typeof body.message === 'string'
      ? body.message
      : `Request failed with status ${response.status}.`;
  return new ApiError(response.status, 'unknown', githubMessage, retryAfterSeconds);
}

export async function apiJson<T>(
  path: string,
  schema: z.ZodType<T>,
  options: RequestOptions = {},
): Promise<T> {
  const response = await apiRequest(path, options);
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new InvalidResponseError(`Expected JSON from ${path}.`);
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new InvalidResponseError(`Unexpected response shape from ${path}.`);
  return parsed.data;
}

/** A short, user-facing message for any error thrown by this module. */
export function describeError(error: unknown): string {
  if (error instanceof ApiError || error instanceof NetworkError) return error.message;
  if (error instanceof InvalidResponseError)
    return 'The server sent an unexpected response. Try reloading.';
  return 'Something went wrong. Try again.';
}
