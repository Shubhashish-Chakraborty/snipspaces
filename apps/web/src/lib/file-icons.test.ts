import { describe, expect, it } from 'vitest';
import { fileIconName, fileIconUrl } from './file-icons';

const icon = (name: string) => fileIconName(name, 'dark');

describe('file icons', () => {
  it('gives common gist files their language icon', () => {
    const names = ['a.ts', 'a.tsx', 'a.js', 'a.py', 'a.rs', 'a.go', 'a.md', 'a.json', 'a.sh'];
    expect(names.map(icon)).toEqual([
      'typescript',
      'react_ts',
      'javascript',
      'python',
      'rust',
      'go',
      'markdown',
      'json',
      'console',
    ]);
  });

  it('does not treat a text file as Markdown', () => {
    expect(icon('agySession.txt')).toBe('document');
  });

  it('prefers the whole name, then the longest extension, ignoring case', () => {
    expect(icon('Dockerfile')).toBe('docker');
    expect(icon('package.json')).toBe('nodejs');
    expect(icon('.zshrc')).toBe('console');
    expect(icon('user.spec.ts')).toBe('test-ts');
    expect(icon('NOTES.MD')).toBe('markdown');
  });

  it('falls back to the plain file icon, including for names JavaScript objects already have', () => {
    for (const name of ['mystery', 'a.zzz', 'constructor', 'x.toString', '__proto__'])
      expect(icon(name)).toBe('file');
  });

  it('never points at the VS Code, Visual Studio or Copilot logos', () => {
    for (const name of ['my.code-workspace', 'app.sln', 'copilot-instructions.md', 'x.vsix'])
      expect(['vscode', 'visualstudio', 'copilot']).not.toContain(icon(name));
  });

  it('uses the variants drawn for light backgrounds', () => {
    expect(fileIconName('config.toml', 'light')).toBe('toml_light');
    expect(fileIconName('config.toml', 'dark')).toBe('toml');
  });

  it('serves them from our own origin, versioned', () => {
    expect(fileIconUrl('a.ts', 'dark')).toMatch(/^\/assets\/file-icons\/[\d.]+\/typescript\.svg$/);
  });
});
