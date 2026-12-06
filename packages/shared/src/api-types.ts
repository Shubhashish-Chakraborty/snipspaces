/** Contract between apps/web and apps/api (our own endpoints, not GitHub's). */
import { z } from 'zod';

/** Header every non-GET request to /api must carry (CSRF defence, together with an Origin check). */
export const CSRF_HEADER = 'x-snipspaces-csrf';
export const CSRF_HEADER_VALUE = '1';

export const sessionUserSchema = z.object({
  login: z.string().min(1),
  name: z.string().nullable(),
  /** Null when GitHub was unreachable and no avatar is known yet; the UI shows initials. */
  avatarUrl: z.url().nullable(),
});
export type SessionUser = z.infer<typeof sessionUserSchema>;

export const sessionResponseSchema = z.discriminatedUnion('authenticated', [
  z.object({ authenticated: z.literal(false) }),
  z.object({ authenticated: z.literal(true), user: sessionUserSchema }),
]);
export type SessionResponse = z.infer<typeof sessionResponseSchema>;

export const API_ERROR_CODES = [
  'bad_request',
  'not_found',
  'unauthorized',
  'auth_expired',
  'csrf_failed',
  'payload_too_large',
  'too_many_requests',
  'upstream_error',
  'upstream_timeout',
  'internal_error',
] as const;
export type ApiErrorCode = (typeof API_ERROR_CODES)[number];

export const apiErrorBodySchema = z.object({
  error: z.enum(API_ERROR_CODES),
  message: z.string(),
});
export type ApiErrorBody = z.infer<typeof apiErrorBodySchema>;

/** Values of `?auth_error=` after a failed login redirect. */
export const AUTH_ERROR_CODES = [
  'access_denied',
  'state_mismatch',
  'exchange_failed',
  'network',
  'misconfigured',
] as const;
export type AuthErrorCode = (typeof AUTH_ERROR_CODES)[number];

export const AUTH_ERROR_MESSAGES: Record<AuthErrorCode, string> = {
  access_denied: 'Sign-in was cancelled on GitHub. Nothing was shared.',
  state_mismatch: 'The sign-in link expired or was opened in another tab. Please try again.',
  exchange_failed: 'GitHub did not accept the sign-in. Please try again.',
  network: 'Could not reach GitHub. Check your connection and try again.',
  misconfigured: 'Sign-in is not configured on this server. Contact the administrator.',
};

export function isAuthErrorCode(value: string): value is AuthErrorCode {
  return (AUTH_ERROR_CODES as readonly string[]).includes(value);
}
