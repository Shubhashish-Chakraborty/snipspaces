import { describe, expect, it } from 'vitest';
import { fuzzyMatch, fuzzyScore } from './fuzzy';

function rank(query: string, candidates: string[]): string[] {
  return candidates
    .map((text) => ({ text, match: fuzzyScore(query, text) }))
    .filter((r) => r.match !== null)
    .sort((a, b) => b.match!.score - a.match!.score)
    .map((r) => r.text);
}

describe('fuzzy', () => {
  it('matches subsequences case-insensitively, ignoring spaces in the query', () => {
    expect(fuzzyMatch('RDM', 'README.md')).toBe(true);
    expect(fuzzyMatch('mdr', 'README.md')).toBe(false);
    expect(fuzzyMatch('nginx conf', 'nginx.conf')).toBe(true);
    expect(fuzzyScore('zz', 'nginx.conf')).toBeNull();
    expect(fuzzyScore('', 'anything')).toEqual({ score: 0, positions: [] });
  });

  it('reports the positions of the matched characters', () => {
    expect(fuzzyScore('ngc', 'nginx.conf')?.positions).toEqual([0, 1, 6]);
    expect(fuzzyScore('conf', 'nginx.conf')?.positions).toEqual([6, 7, 8, 9]);
  });

  it('prefers word starts, runs and literal substrings', () => {
    expect(rank('conf', ['c-o-n-f notes', 'nginx.conf', 'config.yaml'])).toEqual([
      'config.yaml',
      'nginx.conf',
      'c-o-n-f notes',
    ]);
    expect(rank('gq', ['graphqlQuery', 'graph_query.sql', 'getAQueue'])[0]).toBe('graph_query.sql');
    expect(rank('ns', ['New Gist', 'Toggle Sidebar', 'Search in Gists'])[0]).not.toBe(
      'Toggle Sidebar',
    );
  });

  it('prefers the shorter of two equal matches', () => {
    expect(rank('save', ['Save All', 'Save'])).toEqual(['Save', 'Save All']);
  });
});
