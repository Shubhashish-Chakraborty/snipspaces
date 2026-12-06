import type { MiddlewareHandler } from 'hono';

/**
 * Strict CSP. Scripts: same origin only, no inline scripts, no eval. No third-party origins except
 * GitHub avatars.
 *
 * Styles allow 'unsafe-inline' because Monaco requires it (verified in a real browser: 210
 * violations with `style-src 'self'`). Monaco injects <style> elements and renders every line as
 * HTML with style="" attributes, and it has no nonce support. A per-request nonce would not cover
 * those attributes and is incompatible with the offline shell cache planned for Phase 3.
 * Inline styles cannot execute code; script injection stays blocked (DECISIONS.md D-030).
 * `worker-src blob:` is for the editor and search workers.
 */
export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' https://avatars.githubusercontent.com data:",
  "font-src 'self'",
  "connect-src 'self'",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "form-action 'self'",
].join('; ');

export const PERMISSIONS_POLICY = [
  'accelerometer=()',
  'autoplay=()',
  'browsing-topics=()',
  'camera=()',
  'display-capture=()',
  'geolocation=()',
  'gyroscope=()',
  'magnetometer=()',
  'microphone=()',
  'payment=()',
  'usb=()',
].join(', ');

export function securityHeaders(options: { isProduction: boolean }): MiddlewareHandler {
  return async (c, next) => {
    await next();
    const h = c.res.headers;
    // Routes that need a tighter policy (e.g. /api/raw) set their own CSP first.
    if (!h.has('Content-Security-Policy'))
      h.set('Content-Security-Policy', CONTENT_SECURITY_POLICY);
    h.set('X-Content-Type-Options', 'nosniff');
    h.set('Referrer-Policy', 'strict-origin-when-cross-origin');
    h.set('Permissions-Policy', PERMISSIONS_POLICY);
    h.set('Cross-Origin-Opener-Policy', 'same-origin');
    h.set('Cross-Origin-Resource-Policy', 'same-origin');
    h.set('X-Frame-Options', 'DENY');
    if (options.isProduction) {
      h.set('Strict-Transport-Security', 'max-age=63072000; includeSubDomains');
    }
  };
}
