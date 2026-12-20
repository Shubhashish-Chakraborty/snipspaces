/**
 * In-process fake GitHub for development and tests (MOCK_GITHUB=true; refused in production).
 *
 * Emulates the three hosts SnipSpaces talks to:
 *   api.github.com              REST: user, rate_limit, gists CRUD, commits, revisions, star, forks, revoke
 *   github.com/login/oauth      authorize page (browser-facing) and token endpoint with PKCE + refresh
 *   gist.githubusercontent.com  raw content addressed by blob sha
 *   api.resend.com              the contact form's mail (kept, never sent)
 * Plus ETags/304s, x-ratelimit-* headers, Link pagination, and switches to simulate primary and
 * secondary rate limits. It also records protocol violations (concurrent REST calls, writes less
 * than 1 s apart) so tests can assert the client behaves.
 */
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import {
  base64UrlToBytes,
  bytesToBase64,
  bytesToBase64Url,
  bytesToHex,
  randomBytes,
  sha256,
} from '../encoding.ts';
import type { UpstreamFetch } from '../upstream.ts';
import {
  fileMeta,
  generateFixtures,
  gitBlobSha,
  MOCK_LOGIN,
  MOCK_USER_ID,
  type MockGist,
  type MockRevision,
} from './fixtures.ts';

const MAX_INLINE_CONTENT = 1024 * 1024;
/** Local SVG avatar: no real person's picture and no outbound request in dev/tests. */
export const MOCK_AVATAR_URL = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" fill="#6e40c9"/><text x="16" y="21" font-family="sans-serif" font-size="14" fill="#fff" text-anchor="middle">M</text></svg>',
)}`;
const RATE_LIMIT = 5000;
const RATE_WINDOW_MS = 3600_000;

export type RateLimitMode = 'none' | 'primary' | 'secondary' | 'secondary-429';

export interface MockControl {
  rateLimit: RateLimitMode;
  /** Reject writes that arrive less than 1 s after the previous write (like GitHub may). */
  enforceWritePacing: boolean;
  expiringTokens: boolean;
  tokenLifetimeSeconds: number;
  /** Artificial latency for REST responses, to make concurrency observable. */
  latencyMs: number;
  /** The mail service answers with an error. */
  emailFails: boolean;
}

export interface MockEmail {
  from: string;
  to: string[];
  reply_to: string;
  subject: string;
  text: string;
}

export interface MockStats {
  requests: number;
  maxConcurrent: number;
  concurrentViolations: number;
  writePacingViolations: number;
  /** Conditional GETs answered with 304 (free for the client's quota). */
  notModified: number;
  rateLimitRemaining: number;
  /** Refresh tokens exchanged for new ones. */
  tokenRefreshes: number;
}

export interface MockGitHub {
  upstream: UpstreamFetch;
  /** Browser-facing routes, mounted by the app at /api/mock-github. */
  browserApp: Hono;
  control: MockControl;
  stats: () => MockStats;
  /** What the contact form mailed. */
  emails: () => MockEmail[];
  reset: () => Promise<void>;
}

export interface MockGitHubOptions {
  clientId: string;
  clientSecret: string;
  appUrl: string;
  seed?: number;
  gistCount?: number;
  now?: () => number;
}

const DEFAULT_CONTROL: MockControl = {
  rateLimit: 'none',
  enforceWritePacing: true,
  expiringTokens: true,
  tokenLifetimeSeconds: 8 * 3600,
  latencyMs: 0,
  emailFails: false,
};

const controlSchema = z
  .object({
    rateLimit: z.enum(['none', 'primary', 'secondary', 'secondary-429']),
    enforceWritePacing: z.boolean(),
    expiringTokens: z.boolean(),
    tokenLifetimeSeconds: z
      .number()
      .int()
      .min(1)
      .max(86400 * 30),
    latencyMs: z.number().int().min(0).max(10_000),
    emailFails: z.boolean(),
    reset: z.boolean(),
  })
  .partial();

const createSchema = z.object({
  description: z.string().nullable().optional(),
  public: z.union([z.boolean(), z.enum(['true', 'false'])]).optional(),
  files: z.record(z.string(), z.object({ content: z.string() })),
});

const updateSchema = z.object({
  description: z.string().nullable().optional(),
  files: z
    .record(
      z.string(),
      z.union([
        z.null(),
        z.object({ content: z.string().optional(), filename: z.string().nullable().optional() }),
      ]),
    )
    .optional(),
});

function iso(ms: number): string {
  return new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
}

function byteLength(text: string): number {
  return new TextEncoder().encode(text).byteLength;
}

function lineCount(text: string): number {
  return text === '' ? 0 : text.split('\n').length;
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
}

export async function createMockGitHub(options: MockGitHubOptions): Promise<MockGitHub> {
  const now = options.now ?? Date.now;
  const control: MockControl = { ...DEFAULT_CONTROL };
  let gists: MockGist[] = [];
  const blobShaCache = new Map<string, string>();
  const codes = new Map<string, { challenge: string; redirectUri: string; expiresAt: number }>();
  const usedRefreshTokens = new Set<string>();
  const emails: MockEmail[] = [];
  const revokedTokens = new Set<string>();
  const counters = {
    requests: 0,
    inFlight: 0,
    maxConcurrent: 0,
    concurrentViolations: 0,
    writePacingViolations: 0,
    notModified: 0,
    tokenRefreshes: 0,
  };
  let lastWriteAt = 0;
  let rate = { remaining: RATE_LIMIT, resetAt: now() + RATE_WINDOW_MS };

  async function reset(): Promise<void> {
    gists = await generateFixtures(options.seed ?? 42, options.gistCount ?? 150);
    Object.assign(control, DEFAULT_CONTROL);
    codes.clear();
    usedRefreshTokens.clear();
    emails.length = 0;
    revokedTokens.clear();
    Object.assign(counters, {
      requests: 0,
      inFlight: 0,
      maxConcurrent: 0,
      concurrentViolations: 0,
      writePacingViolations: 0,
      notModified: 0,
      tokenRefreshes: 0,
    });
    lastWriteAt = 0;
    rate = { remaining: RATE_LIMIT, resetAt: now() + RATE_WINDOW_MS };
  }
  await reset();

  // ---------- serialization ----------

  async function blobSha(content: string): Promise<string> {
    if (content.length < 4096) {
      const cached = blobShaCache.get(content);
      if (cached) return cached;
      const sha = await gitBlobSha(content);
      blobShaCache.set(content, sha);
      return sha;
    }
    return gitBlobSha(content);
  }

  const owner = {
    login: MOCK_LOGIN,
    id: MOCK_USER_ID,
    avatar_url: MOCK_AVATAR_URL,
    html_url: `https://github.com/${MOCK_LOGIN}`,
    type: 'User',
  };

  async function fileJson(gist: MockGist, filename: string, content: string, withContent: boolean) {
    const sha = await blobSha(content);
    const meta = fileMeta(filename);
    const size = byteLength(content);
    const base = {
      filename,
      type: meta.type,
      language: meta.language,
      raw_url: `https://gist.githubusercontent.com/${MOCK_LOGIN}/${gist.id}/raw/${sha}/${encodeURIComponent(filename)}`,
      size,
    };
    if (!withContent) return base;
    const truncated = content.length > MAX_INLINE_CONTENT;
    return {
      ...base,
      truncated,
      content: truncated ? content.slice(0, MAX_INLINE_CONTENT) : content,
      encoding: 'utf-8',
    };
  }

  async function gistJson(gist: MockGist, revision: MockRevision, withContent: boolean) {
    const files: Record<string, unknown> = {};
    for (const [name, content] of Object.entries(revision.files)) {
      files[name] = await fileJson(gist, name, content, withContent);
    }
    return {
      url: `https://api.github.com/gists/${gist.id}`,
      forks_url: `https://api.github.com/gists/${gist.id}/forks`,
      commits_url: `https://api.github.com/gists/${gist.id}/commits`,
      id: gist.id,
      node_id: `G_${gist.id.slice(0, 12)}`,
      git_pull_url: `https://gist.github.com/${gist.id}.git`,
      git_push_url: `https://gist.github.com/${gist.id}.git`,
      html_url: `https://gist.github.com/${MOCK_LOGIN}/${gist.id}`,
      files,
      public: gist.public,
      created_at: gist.createdAt,
      updated_at: gist.updatedAt,
      description: gist.description,
      comments: 0,
      comments_enabled: true,
      user: null,
      comments_url: `https://api.github.com/gists/${gist.id}/comments`,
      owner,
      truncated: false,
    };
  }

  function sortedGists(list: MockGist[]): MockGist[] {
    return [...list].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  function paginate<T>(c: Context, items: T[], path: string): { page: T[]; link: string | null } {
    const perPage = Math.min(100, Math.max(1, Number(c.req.query('per_page') ?? '30') || 30));
    const pageNo = Math.max(1, Number(c.req.query('page') ?? '1') || 1);
    const last = Math.max(1, Math.ceil(items.length / perPage));
    const page = items.slice((pageNo - 1) * perPage, pageNo * perPage);
    const url = (n: number) => `<https://api.github.com${path}?per_page=${perPage}&page=${n}>`;
    const links: string[] = [];
    if (pageNo < last) links.push(`${url(pageNo + 1)}; rel="next"`, `${url(last)}; rel="last"`);
    if (pageNo > 1) links.push(`${url(1)}; rel="first"`, `${url(pageNo - 1)}; rel="prev"`);
    return { page, link: links.length ? links.join(', ') : null };
  }

  /** The current state of a gist (revisions are newest first and never empty). */
  function head(gist: MockGist): MockRevision {
    const revision = gist.revisions[0];
    if (!revision) throw new Error(`mock gist ${gist.id} has no revisions`);
    return revision;
  }

  function findGist(id: string | undefined): MockGist | undefined {
    return gists.find((g) => g.id === id);
  }

  const notFound = (c: Context) =>
    c.json(
      { message: 'Not Found', documentation_url: 'https://docs.github.com/rest', status: '404' },
      404,
    );

  const validationFailed = (c: Context, message: string) =>
    c.json(
      {
        message: 'Validation Failed',
        errors: [{ resource: 'Gist', code: 'invalid', message }],
        status: '422',
      },
      422,
    );

  // ---------- tokens ----------

  function issueTokens() {
    const lifetime = control.tokenLifetimeSeconds;
    const exp = control.expiringTokens ? Math.floor(now() / 1000) + lifetime : 0;
    const access = `gho_mock_${exp}_${bytesToBase64Url(randomBytes(12))}`;
    if (!control.expiringTokens)
      return { access_token: access, token_type: 'bearer', scope: 'gist' };
    return {
      access_token: access,
      token_type: 'bearer',
      scope: 'gist',
      expires_in: lifetime,
      refresh_token: `ghr_mock_${bytesToBase64Url(randomBytes(24))}`,
      refresh_token_expires_in: 15897600,
    };
  }

  /** Tokens are self-describing so they survive dev-server restarts. */
  function tokenValid(token: string): boolean {
    const m = /^gho_mock_(\d+)_[A-Za-z0-9_-]+$/.exec(token);
    if (!m || revokedTokens.has(token)) return false;
    const exp = Number(m[1]);
    return exp === 0 || exp * 1000 > now();
  }

  // ---------- REST app (api.github.com) ----------

  const api = new Hono();

  api.use('*', async (_c, next) => {
    counters.requests++;
    counters.inFlight++;
    counters.maxConcurrent = Math.max(counters.maxConcurrent, counters.inFlight);
    if (counters.inFlight > 1) counters.concurrentViolations++;
    try {
      if (control.latencyMs > 0) await new Promise((r) => setTimeout(r, control.latencyMs));
      await next();
    } finally {
      counters.inFlight--;
    }
  });

  // Rate-limit headers, ETags and quota accounting.
  api.use('*', async (c, next) => {
    if (now() >= rate.resetAt) rate = { remaining: RATE_LIMIT, resetAt: now() + RATE_WINDOW_MS };
    const setRateHeaders = (res: Response) => {
      res.headers.set('x-ratelimit-limit', String(RATE_LIMIT));
      res.headers.set('x-ratelimit-remaining', String(rate.remaining));
      res.headers.set('x-ratelimit-used', String(RATE_LIMIT - rate.remaining));
      res.headers.set('x-ratelimit-reset', String(Math.floor(rate.resetAt / 1000)));
      res.headers.set('x-ratelimit-resource', 'core');
    };

    const isRevoke = c.req.path.startsWith('/applications/');
    if (!isRevoke) {
      const auth = c.req.header('authorization') ?? '';
      const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
      if (!token) {
        c.res = c.json({ message: 'Requires authentication', status: '401' }, 401);
        return;
      }
      if (!tokenValid(token)) {
        c.res = c.json({ message: 'Bad credentials', status: '401' }, 401);
        return;
      }
    }

    const secondary = (status: 403 | 429) => {
      const res = c.json(
        {
          message:
            'You have exceeded a secondary rate limit. Please wait a few minutes before you try again.',
          status: String(status),
        },
        status,
      );
      res.headers.set('retry-after', '60');
      return res;
    };

    if (control.rateLimit === 'primary' || rate.remaining <= 0) {
      rate.remaining = 0;
      const res = c.json(
        { message: `API rate limit exceeded for user ID ${MOCK_USER_ID}.`, status: '403' },
        403,
      );
      setRateHeaders(res);
      c.res = res;
      return;
    }
    if (control.rateLimit === 'secondary' || control.rateLimit === 'secondary-429') {
      const res = secondary(control.rateLimit === 'secondary' ? 403 : 429);
      setRateHeaders(res);
      c.res = res;
      return;
    }

    const isWrite = c.req.method !== 'GET' && !isRevoke;
    if (isWrite) {
      const t = now();
      const tooSoon = lastWriteAt !== 0 && t - lastWriteAt < 1000;
      lastWriteAt = t;
      if (tooSoon) {
        counters.writePacingViolations++;
        if (control.enforceWritePacing) {
          const res = secondary(403);
          setRateHeaders(res);
          c.res = res;
          return;
        }
      }
    }

    await next();

    const res = c.res;
    if (c.req.method === 'GET' && res.status === 200) {
      const body = await res.clone().text();
      const variant = `${c.req.header('accept') ?? ''}|${c.req.header('x-github-api-version') ?? ''}`;
      const etag = `W/"${bytesToHex(await sha256(`${variant}\n${body}`))}"`;
      res.headers.set('etag', etag);
      if (c.req.header('if-none-match') === etag) {
        // Authorized 304s are free.
        counters.notModified++;
        const notModified = new Response(null, { status: 304, headers: { etag } });
        setRateHeaders(notModified);
        c.res = notModified;
        return;
      }
    }
    if (!c.req.path.startsWith('/rate_limit') && !isRevoke)
      rate.remaining = Math.max(0, rate.remaining - 1);
    // Re-wrap so headers are mutable regardless of how the handler built the response.
    c.res = new Response(res.body, res);
    setRateHeaders(c.res);
  });

  api.get('/user', (c) =>
    c.json({
      ...owner,
      name: 'Mock User',
      company: null,
      blog: '',
      location: null,
      email: null,
      bio: null,
      public_gists: gists.filter((g) => g.public).length,
    }),
  );

  api.get('/rate_limit', (c) => {
    const core = {
      limit: RATE_LIMIT,
      remaining: rate.remaining,
      reset: Math.floor(rate.resetAt / 1000),
      used: RATE_LIMIT - rate.remaining,
      resource: 'core',
    };
    return c.json({ resources: { core } });
  });

  const listHandler = (filter: (g: MockGist) => boolean, path: string) => async (c: Context) => {
    const since = c.req.query('since');
    const sinceMs = since ? Date.parse(since) : null;
    const items = sortedGists(gists.filter(filter)).filter(
      (g) => sinceMs === null || Date.parse(g.updatedAt) > sinceMs,
    );
    const { page, link } = paginate(c, items, path);
    const body = await Promise.all(page.map((g) => gistJson(g, head(g), false)));
    if (link) c.header('Link', link);
    return c.json(body);
  };

  api.get(
    '/gists',
    listHandler(() => true, '/gists'),
  );
  api.get(
    '/gists/starred',
    listHandler((g) => g.starred, '/gists/starred'),
  );

  api.post('/gists', async (c) => {
    const parsed = createSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return validationFailed(c, 'Invalid request body');
    const entries = Object.entries(parsed.data.files);
    if (entries.length === 0) return validationFailed(c, 'files is missing');
    if (entries.some(([, f]) => f.content.length === 0))
      return validationFailed(c, "contents can't be blank");
    const t = iso(now());
    const files = Object.fromEntries(entries.map(([name, f]) => [name, f.content]));
    const gist: MockGist = {
      id: bytesToHex(randomBytes(16)),
      description: parsed.data.description ?? '',
      public: parsed.data.public === true || parsed.data.public === 'true',
      createdAt: t,
      updatedAt: t,
      starred: false,
      revisions: [
        {
          version: bytesToHex(randomBytes(20)),
          committedAt: t,
          files,
          additions: Object.values(files).reduce((n, s) => n + lineCount(s), 0),
          deletions: 0,
        },
      ],
    };
    gists.push(gist);
    c.header('Location', `https://api.github.com/gists/${gist.id}`);
    return c.json(await gistJson(gist, head(gist), true), 201);
  });

  api.get('/gists/:id/commits', (c) => {
    const gist = findGist(c.req.param('id'));
    if (!gist) return notFound(c);
    const { page, link } = paginate(c, gist.revisions, `/gists/${gist.id}/commits`);
    if (link) c.header('Link', link);
    return c.json(
      page.map((r) => ({
        url: `https://api.github.com/gists/${gist.id}/${r.version}`,
        version: r.version,
        user: owner,
        change_status: {
          total: r.additions + r.deletions,
          additions: r.additions,
          deletions: r.deletions,
        },
        committed_at: r.committedAt,
      })),
    );
  });

  api.get('/gists/:id/star', (c) => {
    const gist = findGist(c.req.param('id'));
    if (!gist) return notFound(c);
    return gist.starred ? c.body(null, 204) : notFound(c);
  });
  api.put('/gists/:id/star', (c) => {
    const gist = findGist(c.req.param('id'));
    if (!gist) return notFound(c);
    gist.starred = true;
    return c.body(null, 204);
  });
  api.delete('/gists/:id/star', (c) => {
    const gist = findGist(c.req.param('id'));
    if (!gist) return notFound(c);
    gist.starred = false;
    return c.body(null, 204);
  });

  api.get('/gists/:id/forks', (c) => (findGist(c.req.param('id')) ? c.json([]) : notFound(c)));
  api.post('/gists/:id/forks', (c) =>
    findGist(c.req.param('id'))
      ? validationFailed(c, 'You cannot fork your own gist')
      : notFound(c),
  );

  api.get('/gists/:id/:sha', async (c) => {
    const gist = findGist(c.req.param('id'));
    const sha = c.req.param('sha');
    const revision = gist?.revisions.find((r) => r.version.startsWith(sha));
    if (!gist || !revision || sha.length < 7) return notFound(c);
    return c.json(await gistJson(gist, revision, true));
  });

  api.get('/gists/:id', async (c) => {
    const gist = findGist(c.req.param('id'));
    if (!gist) return notFound(c);
    return c.json(await gistJson(gist, head(gist), true));
  });

  api.patch('/gists/:id', async (c) => {
    const gist = findGist(c.req.param('id'));
    if (!gist) return notFound(c);
    const parsed = updateSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return validationFailed(c, 'Invalid request body');
    const { description, files: changes } = parsed.data;
    if (description === undefined && changes === undefined) {
      return validationFailed(c, 'At least one of description or files is required');
    }
    const files = new Map(Object.entries(head(gist).files));
    let additions = 0;
    let deletions = 0;
    for (const [name, change] of Object.entries(changes ?? {})) {
      const existing = files.get(name);
      // `null`, or an object with neither content nor filename, deletes the file (verified docs).
      if (change === null || (change.content === undefined && !change.filename)) {
        if (existing === undefined) return validationFailed(c, `File ${name} does not exist`);
        deletions += lineCount(existing);
        files.delete(name);
        continue;
      }
      if (change.content?.length === 0) return validationFailed(c, "contents can't be blank");
      const content = change.content ?? existing;
      if (content === undefined) return validationFailed(c, `File ${name} does not exist`);
      files.delete(name);
      if (existing !== content) {
        additions += lineCount(content);
        deletions += existing ? lineCount(existing) : 0;
      }
      files.set(change.filename ?? name, content);
    }
    if (files.size === 0) return validationFailed(c, 'A gist must have at least one file');
    const t = iso(Math.max(now(), Date.parse(gist.updatedAt) + 1000));
    if (description !== undefined) gist.description = description ?? '';
    gist.revisions.unshift({
      version: bytesToHex(randomBytes(20)),
      committedAt: t,
      files: Object.fromEntries(files),
      additions,
      deletions,
    });
    gist.updatedAt = t;
    return c.json(await gistJson(gist, head(gist), true));
  });

  api.delete('/gists/:id', (c) => {
    const gist = findGist(c.req.param('id'));
    if (!gist) return notFound(c);
    gists = gists.filter((g) => g !== gist);
    return c.body(null, 204);
  });

  api.delete('/applications/:clientId/token', async (c) => {
    const expected = `Basic ${bytesToBase64(new TextEncoder().encode(`${options.clientId}:${options.clientSecret}`))}`;
    if (
      c.req.param('clientId') !== options.clientId ||
      c.req.header('authorization') !== expected
    ) {
      return c.json({ message: 'Bad credentials' }, 401);
    }
    const body = (await c.req.json().catch(() => null)) as { access_token?: unknown } | null;
    if (typeof body?.access_token !== 'string')
      return validationFailed(c, 'access_token is missing');
    if (!tokenValid(body.access_token)) return notFound(c);
    revokedTokens.add(body.access_token);
    return c.body(null, 204);
  });

  api.all('*', notFound);

  // ---------- OAuth token endpoint (github.com) ----------

  const web = new Hono();
  web.post('/login/oauth/access_token', async (c) => {
    const form = new URLSearchParams(await c.req.text());
    const json = (body: object) => c.json(body, 200); // GitHub reports OAuth errors with HTTP 200
    if (
      form.get('client_id') !== options.clientId ||
      form.get('client_secret') !== options.clientSecret
    ) {
      return json({
        error: 'incorrect_client_credentials',
        error_description: 'The client_id and/or client_secret passed are incorrect.',
      });
    }
    if (form.get('grant_type') === 'refresh_token') {
      const refresh = form.get('refresh_token') ?? '';
      if (!/^ghr_mock_[A-Za-z0-9_-]+$/.test(refresh) || usedRefreshTokens.has(refresh)) {
        return json({
          error: 'bad_refresh_token',
          error_description: 'The refresh token passed is incorrect or expired.',
        });
      }
      usedRefreshTokens.add(refresh);
      counters.tokenRefreshes += 1;
      return json(issueTokens());
    }
    const code = form.get('code') ?? '';
    const entry = codes.get(code);
    codes.delete(code);
    if (!entry || entry.expiresAt < now()) {
      return json({
        error: 'bad_verification_code',
        error_description: 'The code passed is incorrect or expired.',
      });
    }
    if (form.get('redirect_uri') !== entry.redirectUri) {
      return json({
        error: 'redirect_uri_mismatch',
        error_description:
          'The redirect_uri MUST match the registered callback URL for this application.',
      });
    }
    const verifier = form.get('code_verifier') ?? '';
    const challenge = bytesToBase64Url(await sha256(verifier));
    if (!verifier || challenge !== entry.challenge) {
      return json({
        error: 'bad_verification_code',
        error_description: 'The code_verifier does not match the code_challenge.',
      });
    }
    return json(issueTokens());
  });
  web.all('*', (c) => c.text('Not Found', 404));

  // ---------- raw content (gist.githubusercontent.com) ----------

  const raw = new Hono();
  const serveRaw = async (c: Context, sha: string | null) => {
    const gist = findGist(c.req.param('id'));
    const filename = c.req.param('filename') ?? '';
    if (!gist || c.req.param('owner') !== MOCK_LOGIN) return c.text('404: Not Found', 404);
    for (const revision of gist.revisions) {
      const content = revision.files[filename];
      if (content === undefined) continue;
      if (sha === null || (await blobSha(content)) === sha) {
        return c.body(content, 200, {
          'Content-Type': 'text/plain; charset=utf-8',
          'Cache-Control': 'max-age=300',
        });
      }
    }
    return c.text('404: Not Found', 404);
  };
  raw.get('/:owner/:id/raw/:sha/:filename', (c) => serveRaw(c, c.req.param('sha')));
  raw.get('/:owner/:id/raw/:filename', (c) => serveRaw(c, null));
  raw.all('*', (c) => c.text('404: Not Found', 404));

  const mail = new Hono();
  mail.post('/emails', async (c) => {
    if (control.emailFails) return c.json({ message: 'mock failure' }, 500);
    emails.push(await c.req.json<MockEmail>());
    return c.json({ id: `mock-email-${emails.length}` });
  });

  const hosts: Record<string, Hono> = {
    'api.resend.com': mail,
    'api.github.com': api,
    'github.com': web,
    'gist.githubusercontent.com': raw,
  };

  const upstream: UpstreamFetch = async (request) => {
    const url = new URL(request.url);
    const app = hosts[url.host];
    if (!app || url.protocol !== 'https:')
      throw new TypeError(`fetch failed: mock has no host ${url.host}`);
    if (request.signal.aborted)
      throw new DOMException('The operation was aborted.', 'TimeoutError');
    const inner = new Request(`http://mock${url.pathname}${url.search}`, request);
    return app.fetch(inner);
  };

  // ---------- browser-facing routes (mounted at /api/mock-github) ----------

  const browserApp = new Hono();
  const callbackUrl = `${options.appUrl}/api/auth/callback`;

  browserApp.get('/login/oauth/authorize', (c) => {
    const q = (name: string) => c.req.query(name) ?? '';
    const problems: string[] = [];
    if (q('client_id') !== options.clientId) problems.push('unknown client_id');
    if (q('redirect_uri') !== callbackUrl)
      problems.push('redirect_uri does not match the registered callback');
    if (q('code_challenge_method') !== 'S256') problems.push('code_challenge_method must be S256');
    if (base64UrlToBytes(q('code_challenge'))?.length !== 32)
      problems.push('code_challenge must be a base64url SHA-256');
    if (!q('state')) problems.push('state is missing');
    if (problems.length)
      return c.html(
        `<!doctype html><title>Mock GitHub</title><h1>Bad request</h1><ul>${problems.map((p) => `<li>${escapeHtml(p)}</li>`).join('')}</ul>`,
        400,
      );

    const code = bytesToHex(randomBytes(10));
    codes.set(code, {
      challenge: q('code_challenge'),
      redirectUri: q('redirect_uri'),
      expiresAt: now() + 10 * 60_000,
    });
    const back = (params: Record<string, string>) =>
      `${callbackUrl}?${new URLSearchParams({ ...params, state: q('state') }).toString()}`;
    return c.html(`<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Mock GitHub: authorize SnipSpaces</title></head>
<body>
<main>
<h1>Mock GitHub</h1>
<p>Authorize <strong>SnipSpaces</strong> to access gists for <strong>${MOCK_LOGIN}</strong>?</p>
<p>Requested scope: <code>${escapeHtml(q('scope'))}</code></p>
<p><a id="authorize" href="${escapeHtml(back({ code }))}">Authorize</a></p>
<p><a id="cancel" href="${escapeHtml(back({ error: 'access_denied', error_description: 'The user has denied your application access.' }))}">Cancel</a></p>
</main>
</body>
</html>`);
  });

  browserApp.get('/__control', (c) => c.json({ control, stats: stats(), emails }));
  browserApp.post('/__control', async (c) => {
    const parsed = controlSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success)
      return c.json({ error: 'bad_request', message: parsed.error.message }, 400);
    const { reset: doReset, ...changes } = parsed.data;
    if (doReset) await reset();
    for (const [key, value] of Object.entries(changes)) {
      (control as unknown as Record<string, unknown>)[key] = value;
    }
    return c.json({ control, stats: stats() });
  });

  function stats(): MockStats {
    return {
      requests: counters.requests,
      maxConcurrent: counters.maxConcurrent,
      concurrentViolations: counters.concurrentViolations,
      writePacingViolations: counters.writePacingViolations,
      notModified: counters.notModified,
      rateLimitRemaining: rate.remaining,
      tokenRefreshes: counters.tokenRefreshes,
    };
  }

  return { upstream, browserApp, control, stats, emails: () => emails, reset };
}
