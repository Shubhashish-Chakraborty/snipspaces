import { CSRF_HEADER, CSRF_HEADER_VALUE } from '@snipspaces/shared/api-types';
import type { MiddlewareHandler } from 'hono';
import { jsonError } from '../http.ts';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Every state-changing request must carry the custom header (which a cross-site form cannot set
 * without a CORS preflight we never answer) and an Origin equal to APP_URL.
 */
export function csrfProtection(appUrl: string): MiddlewareHandler {
  return async (c, next) => {
    if (SAFE_METHODS.has(c.req.method)) return next();
    const header = c.req.header(CSRF_HEADER);
    const origin = c.req.header('Origin');
    if (header !== CSRF_HEADER_VALUE || origin !== appUrl) {
      return jsonError(
        c,
        403,
        'csrf_failed',
        'Request blocked by CSRF protection. Reload the page and try again.',
      );
    }
    return next();
  };
}
