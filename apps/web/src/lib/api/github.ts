/**
 * Phase 0 read helpers over the proxy. Phase 1 routes all REST calls through the rate-limit governor
 * and the sync engine; these direct helpers exist only for the Phase 0 placeholder explorer and the
 * status bar (DECISIONS.md D-017).
 */
import {
  gistListSchema,
  rateLimitResponseSchema,
  type GistSummary,
  type RateLimitResponse,
} from '@gistory/shared/github-schemas';
import { apiJson } from './http';

export function fetchGistPage(page = 1, perPage = 100): Promise<GistSummary[]> {
  return apiJson(`/api/github/gists?per_page=${perPage}&page=${page}`, gistListSchema);
}

export function fetchRateLimit(): Promise<RateLimitResponse> {
  return apiJson('/api/github/rate_limit', rateLimitResponseSchema);
}
