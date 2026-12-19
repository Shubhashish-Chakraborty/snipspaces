/**
 * File type icons from Material Icon Theme (MIT). `virtual:file-icons` is its name and extension
 * table; the SVGs are our own static files, so each one loads only when shown and the CSP stays
 * `img-src 'self'`. The theme's version is in the path, so they can be cached forever.
 */
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, join } from 'node:path';
import type { Plugin } from 'vite';

/** These draw the VS Code, Visual Studio and GitHub Copilot logos, which we do not ship. */
const EXCLUDED = new Set(['vscode', 'visualstudio', 'copilot', 'copilot_light']);

/** Dotfiles common in gists that the theme leaves to an editor's language detection. */
const EXTRA_NAMES = {
  '.bashrc': 'console',
  '.zshrc': 'console',
  '.profile': 'console',
  '.vimrc': 'vim',
};

interface Manifest {
  file: string;
  iconDefinitions: Record<string, { iconPath: string }>;
  fileNames: Record<string, string>;
  fileExtensions: Record<string, string>;
  light: { fileNames: Record<string, string>; fileExtensions: Record<string, string> };
}

const VIRTUAL = 'virtual:file-icons';

export function fileIcons(): Plugin {
  const root = dirname(createRequire(import.meta.url).resolve('material-icon-theme/package.json'));
  const read = (path: string) => readFileSync(join(root, path), 'utf8');
  const { version } = JSON.parse(read('package.json')) as { version: string };
  const manifest = JSON.parse(read('dist/material-icons.json')) as Manifest;
  const base = `assets/file-icons/${version}/`;

  /** SVG file name → where it is in the package. Only what a table below points to. */
  const files = new Map<string, string>();
  const ship = (id: string): string | undefined => {
    const path = manifest.iconDefinitions[id]?.iconPath;
    if (path === undefined) return undefined;
    const name = basename(path, '.svg');
    if (EXCLUDED.has(name)) return undefined;
    files.set(`${name}.svg`, join(root, 'icons', `${name}.svg`));
    return name;
  };
  const table = (source: Record<string, string>) =>
    Object.fromEntries(
      Object.entries(source).flatMap(([key, id]) => {
        const name = ship(id);
        return name === undefined ? [] : [[key.toLowerCase(), name]];
      }),
    );
  const data = {
    base: `/${base}`,
    fallback: ship(manifest.file),
    fileNames: table({ ...manifest.fileNames, ...EXTRA_NAMES }),
    fileExtensions: table(manifest.fileExtensions),
    lightFileNames: table(manifest.light.fileNames),
    lightFileExtensions: table(manifest.light.fileExtensions),
  };

  return {
    name: 'snipspaces:file-icons',
    resolveId: (id) => (id === VIRTUAL ? `\0${VIRTUAL}` : undefined),
    load: (id) => (id === `\0${VIRTUAL}` ? `export default ${JSON.stringify(data)}` : undefined),
    configureServer(server) {
      server.middlewares.use(`/${base}`, (req, res, next) => {
        const path = files.get((req.url ?? '').slice(1));
        if (path === undefined) {
          next();
          return;
        }
        res.setHeader('Content-Type', 'image/svg+xml');
        res.end(readFileSync(path));
      });
    },
    // Copied rather than emitted: hundreds of files would bury the build output.
    writeBundle(options) {
      const out = join(options.dir ?? 'dist', base);
      mkdirSync(out, { recursive: true });
      for (const [name, path] of files) copyFileSync(path, join(out, name));
      copyFileSync(join(root, 'LICENSE'), join(out, 'LICENSE.txt'));
    },
  };
}
