/**
 * Allowlist for the GitHub proxy. A request is forwarded only if its method and path match one of
 * these routes exactly and every query parameter is allowed and well-formed. Everything else is
 * rejected before any upstream call (no open proxy, no SSRF).
 */

export type HttpMethod = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';

const ID = '[a-f0-9]{1,64}';
const SHA = '[a-f0-9]{7,40}';

interface RouteRule {
  name: string;
  methods: readonly HttpMethod[];
  pattern: RegExp;
  query: readonly QueryKey[];
}

type QueryKey = 'per_page' | 'page' | 'since';

const PAGED: readonly QueryKey[] = ['per_page', 'page'];

export const GITHUB_ROUTES: readonly RouteRule[] = [
  { name: 'user', methods: ['GET'], pattern: /^\/user$/, query: [] },
  { name: 'rate_limit', methods: ['GET'], pattern: /^\/rate_limit$/, query: [] },
  { name: 'gists', methods: ['GET', 'POST'], pattern: /^\/gists$/, query: [...PAGED, 'since'] },
  {
    name: 'gists_starred',
    methods: ['GET'],
    pattern: /^\/gists\/starred$/,
    query: [...PAGED, 'since'],
  },
  {
    name: 'gist',
    methods: ['GET', 'PATCH', 'DELETE'],
    pattern: new RegExp(`^/gists/${ID}$`),
    query: [],
  },
  {
    name: 'gist_commits',
    methods: ['GET'],
    pattern: new RegExp(`^/gists/${ID}/commits$`),
    query: PAGED,
  },
  {
    name: 'gist_star',
    methods: ['GET', 'PUT', 'DELETE'],
    pattern: new RegExp(`^/gists/${ID}/star$`),
    query: [],
  },
  {
    name: 'gist_forks',
    methods: ['GET', 'POST'],
    pattern: new RegExp(`^/gists/${ID}/forks$`),
    query: PAGED,
  },
  // Must stay after the named sub-resources; 'commits'/'star'/'forks' are not valid shas anyway.
  {
    name: 'gist_revision',
    methods: ['GET'],
    pattern: new RegExp(`^/gists/${ID}/${SHA}$`),
    query: [],
  },
];

const QUERY_VALIDATORS: Record<QueryKey, (value: string) => boolean> = {
  per_page: (v) => /^(?:[1-9]|[1-9][0-9]|100)$/.test(v),
  page: (v) => /^[1-9][0-9]{0,4}$/.test(v),
  since: (v) =>
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(v) && !Number.isNaN(Date.parse(v)),
};

export interface AllowedRequest {
  route: string;
  method: HttpMethod;
  /** Normalized upstream path, e.g. /gists/abc123 */
  path: string;
  /** Rebuilt query string including the leading '?', or '' */
  search: string;
}

export type AllowlistResult =
  { ok: true; request: AllowedRequest } | { ok: false; reason: 'not_found' | 'bad_query' };

function isHttpMethod(method: string): method is HttpMethod {
  return ['GET', 'POST', 'PATCH', 'PUT', 'DELETE'].includes(method);
}

/**
 * @param method the request method
 * @param path the path after the /api/github prefix, exactly as received (still encoded)
 * @param search the raw query string, with or without the leading '?'
 */
export function matchGitHubRoute(method: string, path: string, search: string): AllowlistResult {
  // Ids and shas are lowercase hex, so no legitimate path needs encoding, dots or backslashes.
  if (!isHttpMethod(method) || path.length > 200 || /[%\\.]|\/\//.test(path)) {
    return { ok: false, reason: 'not_found' };
  }
  const rule = GITHUB_ROUTES.find((r) => r.pattern.test(path) && r.methods.includes(method));
  if (!rule) return { ok: false, reason: 'not_found' };

  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const rebuilt = new URLSearchParams();
  const seen = new Set<string>();
  for (const [key, value] of params) {
    if (seen.has(key)) return { ok: false, reason: 'bad_query' };
    seen.add(key);
    const allowedKey = rule.query.find((k) => k === key);
    if (!allowedKey || !QUERY_VALIDATORS[allowedKey](value)) {
      return { ok: false, reason: 'bad_query' };
    }
    rebuilt.set(allowedKey, value);
  }
  const query = rebuilt.toString();
  return {
    ok: true,
    request: { route: rule.name, method, path, search: query ? `?${query}` : '' },
  };
}
