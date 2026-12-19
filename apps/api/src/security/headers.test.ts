import { describe, expect, it } from 'vitest';
import {
  CONTENT_SECURITY_POLICY,
  cloudflareHeadersFile,
  securityHeaderList,
  setSecurityHeaders,
} from './headers.ts';

describe('security headers', () => {
  it('keeps a tighter policy a route has already set', () => {
    const headers = new Headers({ 'Content-Security-Policy': "default-src 'none'" });
    setSecurityHeaders(headers, { isProduction: false });
    expect(headers.get('Content-Security-Policy')).toBe("default-src 'none'");
    expect(headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(headers.has('Strict-Transport-Security')).toBe(false);
  });

  it('gives static files on Cloudflare the same headers as the server gives', () => {
    const file = cloudflareHeadersFile();
    for (const [name, value] of securityHeaderList({ isProduction: true })) {
      expect(file).toContain(`\n  ${name}: ${value}\n`);
    }
    expect(file).toContain(`Content-Security-Policy: ${CONTENT_SECURITY_POLICY}`);
    expect(file).toContain('/assets/*\n  Cache-Control: public, max-age=31536000, immutable');
    expect(file).toContain('\n/\n  Cache-Control: no-cache\n');
    // Cloudflare ignores longer lines.
    for (const line of file.split('\n')) expect(line.length).toBeLessThan(2000);
  });
});
