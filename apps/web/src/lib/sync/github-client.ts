/**
 * Typed GitHub operations over the governor. Every REST call goes through the single serial queue;
 * raw content goes through the raw queue (no REST quota). Responses are validated with zod.
 */
import {
  gistCommitListSchema,
  gistDetailSchema,
  gistListSchema,
  type GistDetail,
  type GistSummary,
} from '@snipspaces/shared/github-schemas';
import type { z } from 'zod';
import { InvalidResponseError, toApiError } from '@/lib/api/http';
import { PRIORITY, type Priority, type RateLimitGovernor } from './governor';
import type { RawQueue } from './raw-queue';

export type ListResult =
  { status: 304 } | { status: 200; gists: GistSummary[]; etag: string | null; lastPage: number };

export type GistResult =
  { status: 304 } | { status: 200; gist: GistDetail; etag: string | null } | { status: 404 };

export interface FileChange {
  content?: string;
  filename?: string;
}

export type CommitsResult =
  | { status: 304 }
  | {
      status: 200;
      revisions: { sha: string; committedAt: string; additions: number; deletions: number }[];
      etag: string | null;
      hasMore: boolean;
    }
  | { status: 404 };

export interface GitHubClient {
  listCommits: (
    id: string,
    page: number,
    etag: string | undefined,
    priority: Priority,
  ) => Promise<CommitsResult>;
  getRevision: (id: string, sha: string, priority: Priority) => Promise<GistDetail>;
  listGists: (page: number, etag: string | undefined, priority: Priority) => Promise<ListResult>;
  listStarred: (page: number, etag: string | undefined, priority: Priority) => Promise<ListResult>;
  getGist: (id: string, etag: string | undefined, priority: Priority) => Promise<GistResult>;
  createGist: (body: {
    description: string;
    public: boolean;
    files: Record<string, { content: string }>;
  }) => Promise<GistDetail>;
  updateGist: (
    id: string,
    body: { description?: string; files?: Record<string, FileChange | null> },
  ) => Promise<GistDetail>;
  deleteGist: (id: string) => Promise<void>;
  setStar: (id: string, starred: boolean) => Promise<void>;
  fetchRaw: (rawUrl: string, urgent: boolean) => Promise<string>;
}

export const PER_PAGE = 100;

/** Last page number from a Link header; page numbers only, never the URL itself (D-009). */
export function lastPageFromLink(link: string | null, current: number): number {
  if (!link) return current;
  const last = /[?&]page=(\d+)[^>]*>;\s*rel="last"/.exec(link);
  if (last?.[1]) return Number(last[1]);
  return link.includes('rel="next"') ? current + 1 : current;
}

async function parse<T>(response: Response, schema: z.ZodType<T>, what: string): Promise<T> {
  const parsed = schema.safeParse(await response.json().catch(() => null));
  if (!parsed.success) throw new InvalidResponseError(`GitHub sent an unexpected ${what}.`);
  return parsed.data;
}

export function createGitHubClient(governor: RateLimitGovernor, raw: RawQueue): GitHubClient {
  const conditional = (etag: string | undefined) => (etag ? { 'If-None-Match': etag } : undefined);

  async function list(path: string, page: number, etag: string | undefined, priority: Priority) {
    const headers = conditional(etag);
    const response = await governor.request(
      `/api/github${path}?per_page=${PER_PAGE}&page=${page}`,
      {
        priority,
        ...(headers ? { headers } : {}),
      },
    );
    if (response.status === 304) return { status: 304 } as const;
    if (!response.ok) throw await toApiError(response);
    return {
      status: 200,
      gists: await parse(response, gistListSchema, 'gist list'),
      etag: response.headers.get('etag'),
      lastPage: lastPageFromLink(response.headers.get('link'), page),
    } as const;
  }

  async function write(path: string, method: 'POST' | 'PATCH' | 'PUT' | 'DELETE', body?: unknown) {
    const response = await governor.request(`/api/github${path}`, {
      method,
      priority: PRIORITY.USER,
      ...(body !== undefined ? { body } : {}),
    });
    if (!response.ok) throw await toApiError(response);
    return response;
  }

  return {
    listGists: (page, etag, priority) => list('/gists', page, etag, priority),
    listStarred: (page, etag, priority) => list('/gists/starred', page, etag, priority),

    async getGist(id, etag, priority) {
      const headers = conditional(etag);
      const response = await governor.request(`/api/github/gists/${id}`, {
        priority,
        ...(headers ? { headers } : {}),
      });
      if (response.status === 304) return { status: 304 };
      if (response.status === 404) return { status: 404 };
      if (!response.ok) throw await toApiError(response);
      return {
        status: 200,
        gist: await parse(response, gistDetailSchema, 'gist'),
        etag: response.headers.get('etag'),
      };
    },

    async listCommits(id, page, etag, priority) {
      const headers = conditional(etag);
      const response = await governor.request(
        `/api/github/gists/${id}/commits?per_page=${PER_PAGE}&page=${page}`,
        { priority, ...(headers ? { headers } : {}) },
      );
      if (response.status === 304) return { status: 304 };
      if (response.status === 404) return { status: 404 };
      if (!response.ok) throw await toApiError(response);
      const commits = await parse(response, gistCommitListSchema, 'revision list');
      return {
        status: 200,
        revisions: commits.map((c) => ({
          sha: c.version,
          committedAt: c.committed_at,
          additions: c.change_status.additions ?? 0,
          deletions: c.change_status.deletions ?? 0,
        })),
        etag: response.headers.get('etag'),
        hasMore: lastPageFromLink(response.headers.get('link'), page) > page,
      };
    },

    async getRevision(id, sha, priority) {
      const response = await governor.request(`/api/github/gists/${id}/${sha}`, { priority });
      if (!response.ok) throw await toApiError(response);
      return parse(response, gistDetailSchema, 'revision');
    },

    async createGist(body) {
      return parse(await write('/gists', 'POST', body), gistDetailSchema, 'gist');
    },

    async updateGist(id, body) {
      return parse(await write(`/gists/${id}`, 'PATCH', body), gistDetailSchema, 'gist');
    },

    async deleteGist(id) {
      const response = await governor.request(`/api/github/gists/${id}`, {
        method: 'DELETE',
        priority: PRIORITY.USER,
      });
      // 404: already gone, which is what the user wanted.
      if (!response.ok && response.status !== 404) throw await toApiError(response);
    },

    async setStar(id, starred) {
      await write(`/gists/${id}/star`, starred ? 'PUT' : 'DELETE');
    },

    fetchRaw: (rawUrl, urgent) => raw.fetchText(rawUrl, urgent),
  };
}
