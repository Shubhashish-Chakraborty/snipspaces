import { describe, expect, it } from 'vitest';
import {
  InvalidPatternError,
  patternProblem,
  search,
  type SearchDoc,
  type SearchOptions,
} from './search-core';

function doc(filename: string, content: string, gistId = 'g1'): SearchDoc {
  return {
    gistId,
    title: 'Title',
    folders: ['Work'],
    isPublic: false,
    updatedAt: '2026-01-01T00:00:00Z',
    filename,
    content,
  };
}

const opts = (query: string, over: Partial<SearchOptions> = {}): SearchOptions => ({
  query,
  matchCase: false,
  wholeWord: false,
  regex: false,
  ...over,
});

const DOCS = [
  doc('a.ts', 'export function retry() {}\n  return Retry(retryCount);\n'),
  doc('b.txt', 'nothing here\nfoo.bar(1) fooXbar\n', 'g2'),
];

describe('search', () => {
  it('finds substrings, case-insensitive by default, with line and column', () => {
    const result = search(DOCS, opts('retry'));
    expect(result).toMatchObject({ matchCount: 3, fileCount: 1, limited: false });
    expect(result.files[0]?.matches.map((m) => [m.line, m.column, m.length])).toEqual([
      [1, 17, 5],
      [2, 10, 5],
    ]);
    expect(result.files[0]?.matches[1]?.preview).toBe('return Retry(retryCount);');
    expect(result.files[0]?.matches[1]?.ranges).toEqual([
      [7, 12],
      [13, 18],
    ]);
  });

  it('honours Match Case and Whole Word', () => {
    expect(search(DOCS, opts('Retry', { matchCase: true })).matchCount).toBe(1);
    expect(search(DOCS, opts('retry', { wholeWord: true })).matchCount).toBe(2); // not retryCount
    expect(search(DOCS, opts('.bar', { wholeWord: true })).matchCount).toBe(0); // "foo" precedes it
  });

  it('treats special characters literally unless Regex is on', () => {
    expect(search(DOCS, opts('foo.bar(')).matchCount).toBe(1);
    expect(search(DOCS, opts('foo.bar', { regex: true })).matchCount).toBe(2);
  });

  it('supports anchors per line and never loops on empty matches', () => {
    expect(search(DOCS, opts('^\\s+return', { regex: true })).matchCount).toBe(1);
    expect(search(DOCS, opts('x*', { regex: true })).matchCount).toBe(2); // only the real "x"es
    expect(search(DOCS, opts('^', { regex: true })).matchCount).toBe(0);
  });

  it('reports an invalid regular expression', () => {
    expect(() => search(DOCS, opts('(', { regex: true }))).toThrow(InvalidPatternError);
  });

  it('returns nothing for an empty query', () => {
    expect(search(DOCS, opts(''))).toMatchObject({ files: [], matchCount: 0 });
  });

  it('centres the preview on a match far to the right', () => {
    const long = `${'x'.repeat(500)}needle${'y'.repeat(500)}`;
    const match = search([doc('long.txt', long)], opts('needle')).files[0]?.matches[0];
    const [start, end] = match?.ranges[0] ?? [0, 0];
    expect(match?.preview.slice(start, end)).toBe('needle');
    expect(match?.preview.length).toBeLessThanOrEqual(160);
  });

  it('caps the shown lines but keeps the true counts', () => {
    const many = Array.from({ length: 30 }, (_, i) =>
      doc(`f${i}.txt`, 'hit\n'.repeat(150), `g${i}`),
    );
    const result = search(many, opts('hit'));
    expect(result.matchCount).toBe(4500);
    expect(result.files.reduce((n, f) => n + f.matches.length, 0)).toBe(1000);
    expect(result.limited).toBe(true);
  });
});

describe('patternProblem', () => {
  // Firefox says only "unterminated parenthetical": the panel must still say what is wrong.
  it('always says that the regular expression is the problem', () => {
    expect(patternProblem('unterminated parenthetical')).toBe(
      'Invalid regular expression: unterminated parenthetical',
    );
    const v8 = 'Invalid regular expression: /(/gim: Unterminated group';
    expect(patternProblem(v8)).toBe(v8);
  });
});
