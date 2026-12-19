/**
 * Bundles the Cloudflare Worker without deploying it, and checks the one mistake that would not
 * show: the bundler picking pino's browser build, which silently ignores redaction (D-061).
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const out = mkdtempSync(join(tmpdir(), 'snipspaces-worker-'));
try {
  // An empty env file: the developer's .env plays no part.
  writeFileSync(join(out, 'empty.env'), '');
  execFileSync(
    'pnpm',
    [
      'exec',
      'wrangler',
      'deploy',
      '--dry-run',
      '--outdir',
      out,
      '--env-file',
      join(out, 'empty.env'),
    ],
    {
      stdio: ['ignore', 'ignore', 'inherit'],
      env: { ...process.env, WRANGLER_SEND_METRICS: 'false', WRANGLER_HIDE_BANNER: 'true' },
    },
  );
  const bundle = readFileSync(join(out, 'worker.js'), 'utf8');
  if (bundle.includes('pino/browser.js') || !bundle.includes('pino/lib/redaction.js')) {
    console.error(
      'The Worker bundle does not use pino’s server build: logs would not be redacted.',
    );
    process.exitCode = 1;
  } else {
    console.log('Worker bundle: ok (logger redaction included).');
  }
} finally {
  rmSync(out, { recursive: true, force: true });
}
