import type { MiddlewareHandler } from 'hono';

/**
 * Strict CSP. Scripts: same origin only, no inline scripts, no eval. The only third-party content is
 * images.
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
  // Any https image: the Markdown preview loads GitHub's, and other sites' after a click (D-069).
  "img-src 'self' https: data:",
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

/** The headers every response carries; a response may set its own Content-Security-Policy first. */
export function securityHeaderList(options: { isProduction: boolean }): [string, string][] {
  return [
    ['Content-Security-Policy', CONTENT_SECURITY_POLICY],
    ['X-Content-Type-Options', 'nosniff'],
    ['Referrer-Policy', 'strict-origin-when-cross-origin'],
    ['Permissions-Policy', PERMISSIONS_POLICY],
    ['Cross-Origin-Opener-Policy', 'same-origin'],
    ['Cross-Origin-Resource-Policy', 'same-origin'],
    ['X-Frame-Options', 'DENY'],
    ...(options.isProduction
      ? ([['Strict-Transport-Security', 'max-age=63072000; includeSubDomains']] as [
          string,
          string,
        ][])
      : []),
  ];
}

export function setSecurityHeaders(headers: Headers, options: { isProduction: boolean }): void {
  for (const [name, value] of securityHeaderList(options)) {
    // Routes that need a tighter policy (e.g. /api/raw) set their own CSP first.
    if (name === 'Content-Security-Policy' && headers.has(name)) continue;
    headers.set(name, value);
  }
}

export function securityHeaders(options: { isProduction: boolean }): MiddlewareHandler {
  return async (c, next) => {
    await next();
    setSecurityHeaders(c.res.headers, options);
  };
}

/**
 * The `_headers` file for Cloudflare's static file server, which serves the built web app there
 * (the Node server sets the same headers itself).
 */
export function cloudflareHeadersFile(): string {
  const lines = securityHeaderList({ isProduction: true }).map(([n, v]) => `  ${n}: ${v}`);
  return [
    '/*',
    ...lines,
    '',
    // The page itself is checked again on every visit, so a new deploy is picked up.
    '/',
    '  Cache-Control: no-cache',
    '',
    '/assets/*',
    '  Cache-Control: public, max-age=31536000, immutable',
    '',
  ].join('\n');
}
