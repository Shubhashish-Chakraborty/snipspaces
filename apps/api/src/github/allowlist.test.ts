import { describe, expect, it } from 'vitest';
import { matchGitHubRoute } from './allowlist.ts';

const ID = 'aa5a315d61ae9438b18d';
const SHA = '57a7f021a713b1c5a6a199b54cc514735d2d462f';

describe('matchGitHubRoute: allowed', () => {
  it.each([
    ['GET', '/user', 'user'],
    ['GET', '/rate_limit', 'rate_limit'],
    ['GET', '/gists', 'gists'],
    ['POST', '/gists', 'gists'],
    ['GET', '/gists/starred', 'gists_starred'],
    ['GET', `/gists/${ID}`, 'gist'],
    ['PATCH', `/gists/${ID}`, 'gist'],
    ['DELETE', `/gists/${ID}`, 'gist'],
    ['GET', `/gists/${ID}/commits`, 'gist_commits'],
    ['GET', `/gists/${ID}/${SHA}`, 'gist_revision'],
    ['GET', `/gists/${ID}/${SHA.slice(0, 7)}`, 'gist_revision'],
    ['GET', `/gists/${ID}/star`, 'gist_star'],
    ['PUT', `/gists/${ID}/star`, 'gist_star'],
    ['DELETE', `/gists/${ID}/star`, 'gist_star'],
    ['GET', `/gists/${ID}/forks`, 'gist_forks'],
    ['POST', `/gists/${ID}/forks`, 'gist_forks'],
    ['GET', '/gists/1234567', 'gist'], // very old gists have numeric ids
  ])('%s %s → %s', (method, path, route) => {
    const result = matchGitHubRoute(method, path, '');
    expect(result).toEqual({ ok: true, request: { route, method, path, search: '' } });
  });
});

describe('matchGitHubRoute: rejected paths (404)', () => {
  it.each([
    ['POST', '/user'],
    ['PATCH', '/gists'],
    ['DELETE', '/gists'],
    ['POST', `/gists/${ID}`],
    ['PUT', `/gists/${ID}`],
    ['PATCH', `/gists/${ID}/commits`],
    ['POST', `/gists/${ID}/star`],
    ['DELETE', `/gists/${ID}/${SHA}`],
    ['GET', '/'],
    ['GET', ''],
    ['GET', '/users/octocat'],
    ['GET', '/users/octocat/gists'],
    ['GET', '/repos/a/b'],
    ['GET', '/gists/public'],
    ['GET', '/gists/'],
    ['GET', '/gists/ABCDEF'], // uppercase is not a gist id
    ['GET', '/gists/xyz'],
    ['GET', `/gists/${ID}/comments`],
    ['GET', `/gists/${ID}/abc`], // too short for a sha
    ['GET', `/gists/${ID}/${SHA}0`], // 41 chars
    ['GET', `/gists/${ID}/${SHA}/extra`],
    ['GET', '/gists/../user'],
    ['GET', '/gists/%2e%2e/user'],
    ['GET', `/gists/${ID}%2Fstar`],
    ['GET', '//gists'],
    ['GET', '/gists\\abc'],
    ['GET', '/user/'],
    ['GET', '/USER'],
    ['GET', '/gists.json'],
    ['HEAD', '/gists'],
    ['OPTIONS', '/gists'],
    ['TRACE', '/gists'],
    ['get', '/gists'],
    ['GET', `/gists/${'a'.repeat(65)}`],
    ['GET', `/gists/${'a'.repeat(300)}`],
    ['GET', 'https://evil.example/gists'],
    ['GET', '@evil.example/gists'],
  ])('%s %s', (method, path) => {
    expect(matchGitHubRoute(method, path, '')).toEqual({ ok: false, reason: 'not_found' });
  });
});

describe('matchGitHubRoute: query allowlist', () => {
  it('passes and rebuilds allowed params', () => {
    const result = matchGitHubRoute(
      'GET',
      '/gists',
      '?per_page=100&page=3&since=2026-01-02T03:04:05Z',
    );
    expect(result.ok && result.request.search).toBe(
      '?per_page=100&page=3&since=2026-01-02T03%3A04%3A05Z',
    );
  });

  it('accepts a query string without the leading ?', () => {
    const result = matchGitHubRoute('GET', `/gists/${ID}/commits`, 'per_page=30');
    expect(result.ok && result.request.search).toBe('?per_page=30');
  });

  it.each([
    ['/gists', '?per_page=0'],
    ['/gists', '?per_page=101'],
    ['/gists', '?per_page=-1'],
    ['/gists', '?per_page=1e2'],
    ['/gists', '?page=0'],
    ['/gists', '?page=abc'],
    ['/gists', '?page=1&page=2'],
    ['/gists', '?since=yesterday'],
    ['/gists', '?since=2026-13-45T99:99:99Z'],
    ['/gists', '?access_token=x'],
    ['/gists', '?url=https://evil.example'],
    ['/gists', '?per_page=10&callback=x'],
    ['/user', '?page=1'], // /user takes no query
    [`/gists/${ID}`, '?per_page=1'],
    [`/gists/${ID}/commits`, '?since=2026-01-01T00:00:00Z'], // since is not valid here
  ])('%s%s → bad_query', (path, search) => {
    expect(matchGitHubRoute('GET', path, search)).toEqual({ ok: false, reason: 'bad_query' });
  });
});
