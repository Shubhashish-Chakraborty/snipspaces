/**
 * `/licenses.json`: every package that ships with the app (web and server), with its licence text,
 * collected at build time so it cannot go stale. The Licenses page shows it.
 */
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';

interface Listed {
  name: string;
  versions: string[];
  paths: string[];
  license: string;
  homepage?: string;
}

const NOTICE_FILE = /^(licen[cs]e|copying|notice|thirdpartynotices)/i;

function textIn(directory: string): string {
  return readdirSync(directory)
    .filter((file) => NOTICE_FILE.test(file))
    .sort()
    .map((file) => readFileSync(join(directory, file), 'utf8').trim())
    .join('\n\n----------\n\n');
}

function collect(): string {
  const workspace = fileURLToPath(new URL('../..', import.meta.url));
  const output = execFileSync('pnpm', ['licenses', 'list', '--prod', '--json', '-r'], {
    cwd: workspace,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  const packages = Object.values(JSON.parse(output) as Record<string, Listed[]>)
    .flat()
    .map(({ name, versions, paths, license, homepage }) => ({
      name,
      version: versions.join(', '),
      license,
      homepage: homepage ?? '',
      text: paths[0] === undefined ? '' : textIn(paths[0]),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return JSON.stringify({ packages });
}

export function thirdPartyLicenses(): Plugin {
  let cached: string | undefined;
  const json = () => (cached ??= collect());
  return {
    name: 'snipspaces:third-party-licenses',
    configureServer(server) {
      server.middlewares.use('/licenses.json', (_req, res) => {
        res.setHeader('Content-Type', 'application/json');
        res.end(json());
      });
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'licenses.json', source: json() });
    },
  };
}
