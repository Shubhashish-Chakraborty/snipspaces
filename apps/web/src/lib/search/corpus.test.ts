import { parseDescription } from '@snipspaces/shared/description';
import { describe, expect, it } from 'vitest';
import type { DraftRecord, FileRecord, GistRecord } from '@/lib/db/schema';
import { buildCorpus } from './corpus';

const meta = (filename: string, type = 'text/plain') => ({
  filename,
  size: 1,
  type,
  language: null,
  rawUrl: '',
  contentKey: filename,
});

const gist = (id: string, updatedAt: string, names: string[]): GistRecord => ({
  id,
  description: `[[Work]] Title ${id}`,
  public: false,
  createdAt: updatedAt,
  updatedAt,
  htmlUrl: null,
  ownerLogin: null,
  starred: false,
  files: names.map((n) => meta(n, n.endsWith('.png') ? 'image/png' : 'text/plain')),
  parsed: parseDescription(`[[Work]] Title ${id}`),
  lastSyncedAt: 0,
});

const file = (gistId: string, filename: string, content?: string): FileRecord => ({
  ...meta(filename, filename.endsWith('.png') ? 'image/png' : 'text/plain'),
  gistId,
  truncated: false,
  ...(content !== undefined ? { content } : {}),
});

describe('buildCorpus', () => {
  it('uses drafts over saved content, includes new files, and counts what is missing', () => {
    const drafts: DraftRecord[] = [
      { gistId: 'a', filename: 'one.txt', content: 'draft', baseUpdatedAt: '', updatedAt: 0 },
      {
        gistId: 'a',
        filename: 'new.txt',
        content: 'fresh',
        baseUpdatedAt: '',
        updatedAt: 0,
        isNew: true,
      },
    ];
    const corpus = buildCorpus(
      [
        gist('a', '2026-01-01T00:00:00Z', ['one.txt', 'big.log', 'x.png']),
        gist('b', '2026-02-01T00:00:00Z', ['two.txt']),
      ],
      [
        file('a', 'one.txt', 'saved'),
        file('a', 'big.log'),
        file('a', 'x.png'),
        file('b', 'two.txt', 'a\r\nb'),
      ],
      drafts,
    );
    expect(corpus.docs.map((d) => [d.gistId, d.filename, d.content])).toEqual([
      ['b', 'two.txt', 'a\nb'],
      ['a', 'one.txt', 'draft'],
      ['a', 'new.txt', 'fresh'],
    ]);
    expect(corpus.missing).toBe(1); // big.log; the image is not text
    expect(corpus.docs[0]).toMatchObject({ title: 'Title b', folders: ['Work'] });
  });
});
