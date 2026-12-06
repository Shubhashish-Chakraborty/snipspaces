/**
 * The seam between SnipSpaces and GitHub. Every outbound request (REST, OAuth, raw content) goes
 * through an UpstreamFetch, so mock mode swaps the whole of GitHub without touching handlers.
 */

export type UpstreamFetch = (request: Request) => Promise<Response>;

export const GITHUB_API_BASE = 'https://api.github.com';
export const GITHUB_WEB_BASE = 'https://github.com';
export const UPSTREAM_TIMEOUT_MS = 15_000;
export const USER_AGENT = 'SnipSpaces';

/** Real GitHub. Never follows redirects: a redirect could point at another host. */
export const realUpstream: UpstreamFetch = (request) => fetch(request);

export class UpstreamTimeoutError extends Error {
  override name = 'UpstreamTimeoutError';
}

export class UpstreamNetworkError extends Error {
  override name = 'UpstreamNetworkError';
}

/**
 * Calls the upstream with a timeout and maps transport failures to typed errors.
 * Always sets `redirect: 'manual'`.
 */
export async function callUpstream(
  upstream: UpstreamFetch,
  url: string,
  init: RequestInit,
  timeoutMs = UPSTREAM_TIMEOUT_MS,
): Promise<Response> {
  const signal = AbortSignal.timeout(timeoutMs);
  const request = new Request(url, { ...init, redirect: 'manual', signal });
  try {
    return await upstream(request);
  } catch (error) {
    if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
      throw new UpstreamTimeoutError(`Upstream request timed out after ${timeoutMs} ms`);
    }
    throw new UpstreamNetworkError(error instanceof Error ? error.message : 'Upstream unreachable');
  }
}
