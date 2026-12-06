/**
 * GitHub OAuth App web flow: PKCE (S256), code exchange, refresh, revoke.
 * Facts verified in docs/API_NOTES.md: client_secret is still required with PKCE, token endpoint
 * errors may arrive with HTTP 200 and an `error` field, refresh tokens are single use.
 */
import { gitHubUserSchema, type GitHubUser } from '@snipspaces/shared/github-schemas';
import { z } from 'zod';
import { bytesToBase64, bytesToBase64Url, randomBytes, sha256 } from '../encoding.ts';
import type { Logger } from '../logger.ts';
import {
  callUpstream,
  GITHUB_API_BASE,
  GITHUB_WEB_BASE,
  USER_AGENT,
  UpstreamTimeoutError,
  type UpstreamFetch,
} from '../upstream.ts';

export const OAUTH_SCOPE = 'gist';

export interface PkcePair {
  verifier: string;
  challenge: string;
}

/** 32 random bytes → 43-char base64url verifier; challenge = base64url(SHA-256(verifier)). */
export async function createPkcePair(): Promise<PkcePair> {
  const verifier = bytesToBase64Url(randomBytes(32));
  const challenge = bytesToBase64Url(await sha256(verifier));
  return { verifier, challenge };
}

export function randomState(): string {
  return bytesToBase64Url(randomBytes(32));
}

const tokenSuccessSchema = z.object({
  access_token: z.string().min(1),
  token_type: z.string().optional(),
  scope: z.string().optional(),
  expires_in: z.coerce.number().int().positive().optional(),
  refresh_token: z.string().min(1).optional(),
  refresh_token_expires_in: z.coerce.number().int().positive().optional(),
});

const tokenErrorSchema = z.object({
  error: z.string().min(1),
  error_description: z.string().optional(),
});

export interface TokenSet {
  accessToken: string;
  refreshToken?: string;
  expiresAt?: number;
  refreshTokenExpiresAt?: number;
  scope?: string;
}

export type TokenResult =
  | { ok: true; tokens: TokenSet }
  | { ok: false; kind: 'rejected'; error: string }
  | { ok: false; kind: 'network' };

export type UserResult =
  | { ok: true; user: GitHubUser; etag: string | null }
  | { ok: true; notModified: true }
  | { ok: false; kind: 'unauthorized' }
  | { ok: false; kind: 'unavailable'; status?: number };

export interface GitHubOAuth {
  authorizeUrl: (params: { state: string; challenge: string; redirectUri: string }) => string;
  exchangeCode: (params: {
    code: string;
    verifier: string;
    redirectUri: string;
  }) => Promise<TokenResult>;
  refresh: (refreshToken: string) => Promise<TokenResult>;
  revoke: (accessToken: string) => Promise<boolean>;
  fetchUser: (accessToken: string, etag?: string) => Promise<UserResult>;
}

export interface GitHubOAuthOptions {
  clientId: string;
  clientSecret: string;
  apiVersion: string;
  /** Browser-facing authorize URL (real GitHub, or the mock's page in mock mode). */
  authorizeEndpoint: string;
  upstream: UpstreamFetch;
  logger: Logger;
  now?: () => number;
}

export function createGitHubOAuth(options: GitHubOAuthOptions): GitHubOAuth {
  const { clientId, clientSecret, upstream, logger } = options;
  const now = options.now ?? Date.now;
  const tokenUrl = `${GITHUB_WEB_BASE}/login/oauth/access_token`;
  const apiHeaders = (accessToken: string): Record<string, string> => ({
    Authorization: `Bearer ${accessToken}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': options.apiVersion,
    'User-Agent': USER_AGENT,
  });

  async function tokenRequest(params: Record<string, string>): Promise<TokenResult> {
    let response: Response;
    try {
      response = await callUpstream(upstream, tokenUrl, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent': USER_AGENT,
        },
        body: new URLSearchParams({
          client_id: clientId,
          client_secret: clientSecret,
          ...params,
        }).toString(),
      });
    } catch (error) {
      logger.warn({ errName: (error as Error).name }, 'oauth token request failed');
      return { ok: false, kind: 'network' };
    }

    let body: unknown;
    try {
      body = await response.json();
    } catch {
      logger.warn({ status: response.status }, 'oauth token response was not JSON');
      return { ok: false, kind: 'rejected', error: 'invalid_response' };
    }

    // Errors can come back with HTTP 200, so check the body first.
    const failure = tokenErrorSchema.safeParse(body);
    if (failure.success) {
      logger.warn(
        { status: response.status, errorCode: failure.data.error },
        'oauth token rejected',
      );
      return { ok: false, kind: 'rejected', error: failure.data.error };
    }
    const success = tokenSuccessSchema.safeParse(body);
    if (!response.ok || !success.success) {
      logger.warn({ status: response.status }, 'oauth token response had an unexpected shape');
      return { ok: false, kind: 'rejected', error: 'invalid_response' };
    }
    const t = success.data;
    const issuedAt = now();
    return {
      ok: true,
      tokens: {
        accessToken: t.access_token,
        ...(t.refresh_token ? { refreshToken: t.refresh_token } : {}),
        ...(t.expires_in ? { expiresAt: issuedAt + t.expires_in * 1000 } : {}),
        ...(t.refresh_token_expires_in
          ? { refreshTokenExpiresAt: issuedAt + t.refresh_token_expires_in * 1000 }
          : {}),
        ...(t.scope !== undefined ? { scope: t.scope } : {}),
      },
    };
  }

  return {
    authorizeUrl({ state, challenge, redirectUri }) {
      const url = new URL(options.authorizeEndpoint);
      url.search = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        scope: OAUTH_SCOPE,
        state,
        code_challenge: challenge,
        code_challenge_method: 'S256',
      }).toString();
      return url.toString();
    },

    exchangeCode({ code, verifier, redirectUri }) {
      return tokenRequest({ code, code_verifier: verifier, redirect_uri: redirectUri });
    },

    refresh(refreshToken) {
      return tokenRequest({ grant_type: 'refresh_token', refresh_token: refreshToken });
    },

    async revoke(accessToken) {
      try {
        const response = await callUpstream(
          upstream,
          `${GITHUB_API_BASE}/applications/${encodeURIComponent(clientId)}/token`,
          {
            method: 'DELETE',
            headers: {
              // Basic auth with the app credentials. No Bearer header: it would replace Basic.
              Authorization: `Basic ${bytesToBase64(new TextEncoder().encode(`${clientId}:${clientSecret}`))}`,
              Accept: 'application/vnd.github+json',
              'Content-Type': 'application/json',
              'X-GitHub-Api-Version': options.apiVersion,
              'User-Agent': USER_AGENT,
            },
            body: JSON.stringify({ access_token: accessToken }),
          },
        );
        // 404 means the token was already gone, which is the outcome the user asked for.
        if (response.status === 204 || response.status === 404) return true;
        logger.warn({ status: response.status }, 'token revocation failed');
        return false;
      } catch (error) {
        logger.warn({ errName: (error as Error).name }, 'token revocation request failed');
        return false;
      }
    },

    async fetchUser(accessToken, etag) {
      let response: Response;
      try {
        response = await callUpstream(upstream, `${GITHUB_API_BASE}/user`, {
          method: 'GET',
          headers: { ...apiHeaders(accessToken), ...(etag ? { 'If-None-Match': etag } : {}) },
        });
      } catch (error) {
        logger.warn(
          { errName: (error as Error).name, timeout: error instanceof UpstreamTimeoutError },
          'GET /user failed',
        );
        return { ok: false, kind: 'unavailable' };
      }
      if (response.status === 304) return { ok: true, notModified: true };
      if (response.status === 401) return { ok: false, kind: 'unauthorized' };
      if (!response.ok) return { ok: false, kind: 'unavailable', status: response.status };
      const parsed = gitHubUserSchema.safeParse(await response.json().catch(() => null));
      if (!parsed.success) return { ok: false, kind: 'unavailable', status: response.status };
      return { ok: true, user: parsed.data, etag: response.headers.get('etag') };
    },
  };
}
