// Files Cloudflare's static file server reads from the built web app. Runs after the web build.
import { writeFileSync } from 'node:fs';
import { cloudflareHeadersFile } from '../apps/api/src/security/headers.ts';

const dist = new URL('../apps/web/dist/', import.meta.url);
writeFileSync(new URL('_headers', dist), cloudflareHeadersFile());
// Source maps are not published.
writeFileSync(new URL('.assetsignore', dist), '*.map\n');
