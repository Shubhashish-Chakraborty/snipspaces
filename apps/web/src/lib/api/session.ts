import { sessionResponseSchema, type SessionResponse } from '@snipspaces/shared/api-types';
import { z } from 'zod';
import { apiJson, apiRequest } from './http';

export const LOGIN_URL = '/api/auth/login';

export function fetchSession(): Promise<SessionResponse> {
  return apiJson('/api/auth/session', sessionResponseSchema);
}

export async function logout(): Promise<void> {
  await apiRequest('/api/auth/logout', { method: 'POST' });
}

/** Revokes the token at GitHub. Resolves to false when GitHub could not confirm the revocation. */
export async function revokeAndLogout(): Promise<boolean> {
  const { revoked } = await apiJson('/api/auth/revoke', z.object({ revoked: z.boolean() }), {
    method: 'POST',
  });
  return revoked;
}
