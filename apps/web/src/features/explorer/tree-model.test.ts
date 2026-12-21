import { parseDescription } from '@snipspaces/shared/description';
import { describe, expect, it } from 'vitest';
import type { DraftRecord, GistRecord } from '@/lib/db/schema';
import {
  buildTree,
  flattenTree,
  fuzzyMatch,
  revealPath,
  rowLabel,
  type TreeNode,
} from './tree-model';

function gist(
  id: string,
  description: string,
  files: string[],
  updatedAt = '2026-01-01T00:00:00Z',
): GistRecord {
  return {
    id,
    description,
    public: false,
    createdAt: updatedAt,
    updatedAt,
    htmlUrl: null,
    ownerLogin: 'u',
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

const GISTS = [
  gist(
    'g1',
    '[[Work/Infra]] Nginx config #ops',
    ['nginx.conf', 'README.md'],
    '2026-03-01T00:00:00Z',
  ),
  gist('g2', '[[Work]] Backend SQL', ['upsert.sql'], '2026-02-01T00:00:00Z'),
  gist('g3', 'Zsh prompt', ['.zshrc'], '2026-04-01T00:00:00Z'),
  gist('g4', '', ['alpha.txt'], '2026-01-01T00:00:00Z'),
  gist('g5', '[[Work/Infra]] Docker build', ['Dockerfile']),
];

function labels(nodes: TreeNode[], expanded: Set<string>): string[] {
  return flattenTree(nodes, expanded).map((r) => `${'  '.repeat(r.level - 1)}${rowLabel(r.node)}`);
}

describe('buildTree', () => {
  it('puts virtual folders first, then gists, each sorted by name', () => {
    const tree = buildTree(GISTS, [], { sort: 'name', filter: '' });
    const all = new Set(flattenTree(tree, new Set(), true).map((r) => r.node.key));
    expect(labels(tree, all)).toEqual([
      'Work',
      '  Infra',
      '    Docker build',
      '      Dockerfile',
      '    Nginx config',
      '      nginx.conf',
      '      README.md',
      '  Backend SQL',
      '    upsert.sql',
      'alpha.txt',
      '  alpha.txt',
      'Zsh prompt',
      '  .zshrc',
    ]);
  });

  it('can show the newest created gist first, however recently another was edited', () => {
    const made = (id: string, description: string, createdAt: string, updatedAt = createdAt) => ({
      ...gist(id, description, [`${id}.txt`], updatedAt),
      createdAt,
    });
    const gists = [
      made('old', 'Old but edited today', '2023-01-01T00:00:00Z', '2026-12-21T00:00:00Z'),
      made('new', 'Newest', '2026-06-01T00:00:00Z'),
      made('mid', 'Middle', '2025-06-01T00:00:00Z'),
      made('filed', '[[Work]] Filed away', '2024-01-01T00:00:00Z'),
    ];
    const tree = buildTree(gists, [], { sort: 'created', filter: '' });
    // Folders stay on top; the gists below them are ordered by creation.
    expect(labels(tree, new Set())).toEqual(['Work', 'Newest', 'Middle', 'Old but edited today']);
  });

  it('can sort gists by last update', () => {
    const tree = buildTree(GISTS, [], { sort: 'updated', filter: '' });
    expect(labels(tree, new Set())).toEqual(['Work', 'Zsh prompt', 'alpha.txt']);
  });

  it('shows new draft files and marks dirty files and gists', () => {
    const drafts: DraftRecord[] = [
      { gistId: 'g3', filename: '.zshrc', content: 'x', baseUpdatedAt: '', updatedAt: 0 },
      {
        gistId: 'g3',
        filename: 'new.sh',
        content: '',
        baseUpdatedAt: '',
        updatedAt: 0,
        isNew: true,
      },
    ];
    const tree = buildTree([GISTS[2]!], drafts, { sort: 'name', filter: '' });
    const gistNode = tree[0];
    expect(gistNode?.kind === 'gist' && gistNode.dirty).toBe(true);
    const files = gistNode?.kind === 'gist' ? gistNode.children : [];
    expect(files.map((f) => [f.filename, f.dirty, f.isNew])).toEqual([
      ['.zshrc', true, false],
      ['new.sh', true, true], // unsaved new file: dirty too
    ]);
  });

  it('filters fuzzily over titles, tags, folders and filenames', () => {
    const titles = (filter: string) =>
      flattenTree(buildTree(GISTS, [], { sort: 'name', filter }), new Set(), true)
        .filter((r) => r.node.kind === 'gist')
        .map((r) => rowLabel(r.node));
    expect(titles('ngcf')).toEqual(['Nginx config']);
    expect(titles('#ops')).toEqual(['Nginx config']);
    expect(titles('dockerfile')).toEqual(['Docker build']);
    expect(titles('work/infra')).toEqual(['Docker build', 'Nginx config']);
    expect(titles('nothing-matches-this')).toEqual([]);
  });
});

describe('flattenTree', () => {
  it('reports ARIA level, position and set size', () => {
    const tree = buildTree(GISTS, [], { sort: 'name', filter: '' });
    const rows = flattenTree(tree, new Set(['folder:Work']));
    expect(rows.map((r) => [rowLabel(r.node), r.level, r.posInSet, r.setSize, r.expanded])).toEqual(
      [
        ['Work', 1, 1, 3, true],
        ['Infra', 2, 1, 2, false],
        ['Backend SQL', 2, 2, 2, false],
        ['alpha.txt', 1, 2, 3, false],
        ['Zsh prompt', 1, 3, 3, false],
      ],
    );
    expect(rows[1]?.parentKey).toBe('folder:Work');
  });
});

describe('fuzzyMatch', () => {
  it('matches subsequences case-insensitively', () => {
    expect(fuzzyMatch('RDM', 'README.md')).toBe(true);
    expect(fuzzyMatch('mdr', 'README.md')).toBe(false);
    expect(fuzzyMatch('', 'anything')).toBe(true);
  });
});

describe('revealPath', () => {
  const file = (key: string) => ({ kind: 'file', key }) as TreeNode;
  const nodes = [
    {
      kind: 'folder',
      key: 'folder:Work',
      children: [{ kind: 'gist', key: 'gist:1', children: [file('file:1/a.ts')] }],
    },
  ] as unknown as TreeNode[];

  it('gives the folders and gist around a row, or null when it is not in the tree', () => {
    expect(revealPath(nodes, 'file:1/a.ts')).toEqual(['folder:Work', 'gist:1']);
    expect(revealPath(nodes, 'gist:1')).toEqual(['folder:Work']);
    expect(revealPath(nodes, 'file:1/b.ts')).toBeNull();
  });
});
