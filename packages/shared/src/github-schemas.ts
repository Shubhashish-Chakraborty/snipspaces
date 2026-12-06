/**
 * zod schemas for the GitHub REST payloads SnipSpaces consumes.
 * Shapes verified against live docs and real responses (docs/API_NOTES.md).
 * Objects strip unknown keys, so fields removed in API version 2026-03-10
 * (`history`, `forks`, `rate`) are simply never read.
 */
import { z } from 'zod';

export const GIST_ID_PATTERN = /^[a-f0-9]+$/;
export const GIT_SHA_PATTERN = /^[a-f0-9]{7,64}$/;

const isoDateTime = z.iso.datetime({ offset: true });

export const gitHubUserSchema = z.object({
  login: z.string().min(1),
  id: z.number().int(),
  name: z.string().nullable().optional(),
  avatar_url: z.url(),
  html_url: z.url(),
});
export type GitHubUser = z.infer<typeof gitHubUserSchema>;

/** File object as returned by the list endpoints: metadata only, no content. */
export const gistFileMetaSchema = z.object({
  filename: z.string().min(1),
  type: z.string().optional(),
  language: z.string().nullable().optional(),
  raw_url: z.url(),
  size: z.number().int().nonnegative(),
});
export type GistFileMeta = z.infer<typeof gistFileMetaSchema>;

/** File object from GET /gists/{id}: up to 1 MB of content, `truncated` when cut. */
export const gistFileSchema = gistFileMetaSchema.extend({
  content: z.string().optional(),
  truncated: z.boolean().optional(),
  encoding: z.string().optional(),
});
export type GistFile = z.infer<typeof gistFileSchema>;

const gistOwnerSchema = z.object({ login: z.string().min(1) });

export const gistSummarySchema = z.object({
  id: z.string().regex(GIST_ID_PATTERN),
  description: z.string().nullable(),
  public: z.boolean(),
  created_at: isoDateTime,
  updated_at: isoDateTime,
  html_url: z.url(),
  files: z.record(z.string(), gistFileMetaSchema),
  truncated: z.boolean().optional(),
  comments: z.number().int().optional(),
  owner: gistOwnerSchema.nullable().optional(),
});
export type GistSummary = z.infer<typeof gistSummarySchema>;

export const gistListSchema = z.array(gistSummarySchema);

export const gistDetailSchema = gistSummarySchema.extend({
  files: z.record(z.string(), gistFileSchema),
});
export type GistDetail = z.infer<typeof gistDetailSchema>;

export const gistCommitSchema = z.object({
  version: z.string().regex(GIT_SHA_PATTERN),
  committed_at: isoDateTime,
  change_status: z.object({
    total: z.number().int().optional(),
    additions: z.number().int().optional(),
    deletions: z.number().int().optional(),
  }),
  user: gistOwnerSchema.nullable().optional(),
});
export type GistCommit = z.infer<typeof gistCommitSchema>;

export const gistCommitListSchema = z.array(gistCommitSchema);

const rateLimitBucketSchema = z.object({
  limit: z.number().int(),
  remaining: z.number().int(),
  reset: z.number().int(),
  used: z.number().int(),
});

/** GET /rate_limit. Read `resources.core`; `rate` is gone in API version 2026-03-10. */
export const rateLimitResponseSchema = z.object({
  resources: z.object({ core: rateLimitBucketSchema }),
});
export type RateLimitResponse = z.infer<typeof rateLimitResponseSchema>;
