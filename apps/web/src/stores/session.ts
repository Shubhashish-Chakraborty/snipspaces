import type { SessionUser } from '@snipspaces/shared/api-types';
import { create } from 'zustand';
import { describeError } from '@/lib/api/http';
import { fetchSession, logout, revokeAndLogout } from '@/lib/api/session';

export type SessionState =
  | { status: 'loading' }
  | { status: 'anonymous'; notice?: string }
  | { status: 'authenticated'; user: SessionUser }
  | { status: 'error'; message: string };

interface SessionStore {
  state: SessionState;
  load: () => Promise<void>;
  signOut: (options?: { revoke?: boolean }) => Promise<void>;
}

export const useSessionStore = create<SessionStore>()((set) => ({
  state: { status: 'loading' },

  async load() {
    set({ state: { status: 'loading' } });
    try {
      const session = await fetchSession();
      set({
        state: session.authenticated
          ? { status: 'authenticated', user: session.user }
          : { status: 'anonymous' },
      });
    } catch (error) {
      set({ state: { status: 'error', message: describeError(error) } });
    }
  },

  async signOut(options = {}) {
    try {
      if (options.revoke) {
        const revoked = await revokeAndLogout();
        set({
          state: {
            status: 'anonymous',
            notice: revoked
              ? 'Signed out. SnipSpaces’ access to your gists was revoked on GitHub.'
              : 'Signed out, but GitHub did not confirm the revocation. You can revoke access in GitHub Settings → Applications.',
          },
        });
      } else {
        await logout();
        set({ state: { status: 'anonymous', notice: 'Signed out.' } });
      }
    } catch (error) {
      set({ state: { status: 'error', message: describeError(error) } });
    }
  },
}));
