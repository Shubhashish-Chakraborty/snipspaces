import { describe, expect, it } from 'vitest';
import { pageTitle } from './page-title';

const DEFAULT = 'SnipSpaces: a workspace for your GitHub Gists';
const title = (
  tab: Parameters<typeof pageTitle>[0],
  gist: string | null = 'Retry helper',
  dirty = false,
) => pageTitle(tab, gist, dirty, DEFAULT);

describe('pageTitle', () => {
  it('puts the file name first, then the gist name', () => {
    expect(title({ kind: 'file', filename: 'test.md' })).toBe(
      'test.md · Retry helper | SnipSpaces',
    );
  });

  it('marks unsaved changes on files only', () => {
    expect(title({ kind: 'file', filename: 'a.ts' }, 'G', true)).toBe('● a.ts · G | SnipSpaces');
    expect(title({ kind: 'markdown', filename: 'a.md' }, 'G', true)).toBe(
      'Preview a.md · G | SnipSpaces',
    );
  });

  it('names previews, diffs and conflicts', () => {
    expect(title({ kind: 'markdown', filename: 'a.md' })).toBe(
      'Preview a.md · Retry helper | SnipSpaces',
    );
    expect(title({ kind: 'diff', filename: 'a.md' })).toBe('Diff a.md · Retry helper | SnipSpaces');
    expect(title({ kind: 'conflict' })).toBe('Conflict · Retry helper | SnipSpaces');
  });

  it('does not repeat a gist named after its file, and drops a missing name', () => {
    expect(title({ kind: 'file', filename: 'a.ts' }, 'a.ts')).toBe('a.ts | SnipSpaces');
    expect(title({ kind: 'file', filename: 'a.ts' }, null)).toBe('a.ts | SnipSpaces');
  });

  it('shortens a very long gist name', () => {
    const result = title({ kind: 'file', filename: 'a.ts' }, 'x'.repeat(200));
    expect(result).toBe(`a.ts · ${'x'.repeat(49)}… | SnipSpaces`);
  });

  it('uses the settings title, and the default for Welcome or no tab', () => {
    expect(title({ kind: 'settings' })).toBe('Settings | SnipSpaces');
    expect(title({ kind: 'welcome' })).toBe(DEFAULT);
    expect(title(undefined)).toBe(DEFAULT);
  });
});
