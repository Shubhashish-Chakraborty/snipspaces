import { describe, expect, it } from 'vitest';
import { blobShaFromRawUrl, parseRawUrl } from './raw-url.ts';

const SHA = 'db9c55113504e46fa076e7df3a04ce592e2e86d8';
const REAL = `https://gist.githubusercontent.com/octocat/6cad326836d38bd3a7ae/raw/${SHA}/hello_world.rb`;

describe('parseRawUrl', () => {
  it('parses the verified real raw_url shape', () => {
    expect(parseRawUrl(REAL)).toEqual({
      owner: 'octocat',
      gistId: '6cad326836d38bd3a7ae',
      sha: SHA,
      filename: 'hello_world.rb',
      canonical: REAL,
    });
  });

  it('accepts the sha-less form with sha = null', () => {
    const parsed = parseRawUrl(
      'https://gist.githubusercontent.com/octocat/6cad326836d38bd3a7ae/raw/hello_world.rb',
    );
    expect(parsed?.sha).toBeNull();
    expect(parsed?.filename).toBe('hello_world.rb');
  });

  it('accepts 64-char (sha256) blob ids and 32-char gist ids', () => {
    const sha256 = 'a'.repeat(64);
    expect(
      parseRawUrl(`https://gist.githubusercontent.com/u/${'b'.repeat(32)}/raw/${sha256}/x.txt`)
        ?.sha,
    ).toBe(sha256);
  });

  it('decodes percent-encoded filenames and re-encodes them canonically', () => {
    const parsed = parseRawUrl(
      `https://gist.githubusercontent.com/u/abc123/raw/${SHA}/my%20notes%20(draft).md`,
    );
    expect(parsed?.filename).toBe('my notes (draft).md');
    expect(parsed?.canonical).toBe(
      `https://gist.githubusercontent.com/u/abc123/raw/${SHA}/my%20notes%20(draft).md`,
    );
  });

  it.each([
    ['http scheme', REAL.replace('https://', 'http://')],
    ['other host', REAL.replace('gist.githubusercontent.com', 'evil.example')],
    [
      'lookalike host suffix',
      REAL.replace('gist.githubusercontent.com', 'gist.githubusercontent.com.evil.example'),
    ],
    [
      'lookalike host prefix',
      REAL.replace('gist.githubusercontent.com', 'evilgist.githubusercontent.com'),
    ],
    ['raw.githubusercontent.com', REAL.replace('gist.', 'raw.')],
    ['userinfo', REAL.replace('https://', 'https://user:pass@')],
    ['userinfo trick', `https://gist.githubusercontent.com@evil.example/u/abc/raw/${SHA}/a`],
    ['explicit port', REAL.replace('.com/', '.com:443/')],
    ['query string', `${REAL}?x=1`],
    ['fragment', `${REAL}#x`],
    ['dot segment', `https://gist.githubusercontent.com/u/abc/raw/${SHA}/../../x`],
    ['encoded dot segment', `https://gist.githubusercontent.com/u/abc/raw/${SHA}/%2e%2e`],
    ['encoded slash in filename', `https://gist.githubusercontent.com/u/abc/raw/${SHA}/a%2Fb`],
    ['encoded backslash in filename', `https://gist.githubusercontent.com/u/abc/raw/${SHA}/a%5Cb`],
    ['backslash', `https://gist.githubusercontent.com/u/abc/raw/${SHA}\\a`],
    ['encoded null byte', `https://gist.githubusercontent.com/u/abc/raw/${SHA}/a%00b`],
    ['malformed percent escape', `https://gist.githubusercontent.com/u/abc/raw/${SHA}/a%zz`],
    ['whitespace', `https://gist.githubusercontent.com/u/abc/raw/${SHA}/a b`],
    ['missing raw segment', `https://gist.githubusercontent.com/u/abc/${SHA}/x.txt`],
    ['extra segment', `https://gist.githubusercontent.com/u/abc/raw/${SHA}/dir/x.txt`],
    ['non-hex gist id', `https://gist.githubusercontent.com/u/xyz/raw/${SHA}/x.txt`],
    ['short sha', `https://gist.githubusercontent.com/u/abc/raw/db9c551/x.txt/y`],
    ['uppercase sha', `https://gist.githubusercontent.com/u/abc/raw/${SHA.toUpperCase()}/x.txt`],
    ['bad owner', `https://gist.githubusercontent.com/-u/abc/raw/${SHA}/x.txt`],
    ['empty filename', `https://gist.githubusercontent.com/u/abc/raw/${SHA}/`],
    ['empty string', ''],
    ['not a url', 'gist.githubusercontent.com/u/abc/raw/x'],
    ['too long', `https://gist.githubusercontent.com/u/abc/raw/${SHA}/${'a'.repeat(3000)}`],
  ])('rejects %s', (_label, url) => {
    expect(parseRawUrl(url)).toBeNull();
  });
});

describe('blobShaFromRawUrl', () => {
  it('returns the blob sha or null', () => {
    expect(blobShaFromRawUrl(REAL)).toBe(SHA);
    expect(blobShaFromRawUrl('https://gist.githubusercontent.com/u/abc/raw/x.txt')).toBeNull();
    expect(blobShaFromRawUrl('https://example.com')).toBeNull();
  });
});
