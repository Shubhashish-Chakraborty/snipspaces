import { parseDescription } from '@snipspaces/shared/description';
import { describe, expect, it } from 'vitest';
import type { GistRecord } from '@/lib/db/schema';
import { fileItems, rankFiles } from './quick-open';

function gist(id: string, description: string, files: string[], updatedAt: string): GistRecord {
  return {
    id,
    description,
    public: false,
    createdAt: updatedAt,
    updatedAt,
    htmlUrl: null,
    ownerLogin: null,
    starred: false,
    files: files.map((filename) => ({
      filename,
      size: 1,
      type: 'text/plain',
      language: null,
      rawUrl: '',
      contentKey: filename,
    })),
    parsed: parseDescription(description),
    lastSyncedAt: 0,
  };
}

const ITEMS = fileItems(
  [
    gist(
      'a',
      '[[Work/Infra]] Reverse proxy #ops',
      ['nginx.conf', 'README.md'],
      '2026-03-01T00:00:00Z',
    ),
    gist('b', 'Retry helper #ts', ['retry.ts'], '2026-04-01T00:00:00Z'),
    gist('c', 'Notes about proxies', ['todo.md'], '2026-01-01T00:00:00Z'),
  ],
  [
    {
      gistId: 'b',
      filename: 'draft.sh',
      content: '',
      baseUpdatedAt: '',
      updatedAt: 0,
      isNew: true,
    },
  ],
);

const names = (query: string) => rankFiles(ITEMS, query).map((r) => r.item.filename);

describe('Quick Open ranking', () => {
  it('finds files by name, gist title, folder and tag', () => {
    expect(names('ngx')[0]).toBe('nginx.conf');
    expect(names('reverse proxy').slice(0, 2).sort()).toEqual(['README.md', 'nginx.conf']);
    expect(names('infra')).toContain('nginx.conf');
    expect(names('#ts').sort()).toEqual(['draft.sh', 'retry.ts']);
    expect(names('zzzz')).toEqual([]);
  });

  it('ranks a file-name match above a title match', () => {
    expect(names('retry')[0]).toBe('retry.ts');
  });

  it('lists recently updated files when there is no query, new unsaved files included', () => {
    expect(names('')).toEqual(['retry.ts', 'draft.sh', 'nginx.conf', 'README.md', 'todo.md']);
  });
});
