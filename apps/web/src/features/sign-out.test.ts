import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as api from '@/lib/api/session';
import { db } from '@/lib/db/schema';
import { useDialogs } from '@/stores/dialogs';
import { useSessionStore } from '@/stores/session';
import { useTabs } from '@/stores/tabs';
import { followSignOutFromOtherTabs, signOut } from './sign-out';

vi.mock('@/lib/api/session', () => ({
  fetchSession: vi.fn(),
  logout: vi.fn(() => Promise.resolve()),
  revokeAndLogout: vi.fn(() => Promise.resolve(true)),
}));

const signedIn = {
  status: 'authenticated' as const,
  user: { login: 'u', name: null, avatarUrl: null },
};

const draft = {
  gistId: 'g1',
  filename: 'notes.md',
  content: 'not on GitHub yet',
  baseUpdatedAt: '2026-12-01T00:00:00Z',
  updatedAt: 1,
};

async function answerDialog(value: boolean) {
  await vi.waitFor(() => expect(useDialogs.getState().current).not.toBeNull());
  const request = useDialogs.getState().current;
  if (request?.kind !== 'confirm') throw new Error('expected a confirmation');
  useDialogs.getState().close();
  request.resolve(value);
  return request;
}

const stored = async () => (await indexedDB.databases()).map((d) => d.name);

beforeEach(async () => {
  vi.clearAllMocks();
  await db.delete();
  await db.open();
  useDialogs.setState({ current: null });
  useSessionStore.setState({ state: signedIn });
  useTabs.setState({ tabs: [], activeKey: null, restored: false });
  localStorage.setItem('snipspaces.explorer.expanded', '["folder:Secret Client"]');
});

describe('sign out', () => {
  it('deletes the cache at once when everything is on GitHub', async () => {
    await db.setMeta('login', 'u');
    useTabs.getState().openFile('g1', 'a.ts');
    await signOut();
    expect(useDialogs.getState().current).toBeNull();
    expect(useSessionStore.getState().state.status).toBe('anonymous');
    expect(await stored()).not.toContain('snipspaces');
    expect(useTabs.getState().tabs).toEqual([]);
    expect(localStorage.getItem('snipspaces.explorer.expanded')).toBeNull();
    // A late write (a request still under way) must not bring the cache back.
    await expect(db.setMeta('login', 'u')).rejects.toThrow();
    expect(await stored()).not.toContain('snipspaces');
  });

  // The app listens for other tabs signing out; it must not hear itself.
  it('keeps its own notice in the tab that signs out', async () => {
    const stop = followSignOutFromOtherTabs();
    await signOut();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(useSessionStore.getState().state).toEqual({
      status: 'anonymous',
      notice: 'Signed out.',
    });
    stop();
  });

  it('warns about unsaved changes, and keeps everything on Cancel', async () => {
    await db.drafts.put(draft);
    const done = signOut();
    const request = await answerDialog(false);
    await done;
    expect(request).toMatchObject({ danger: true, details: ['notes.md'] });
    expect(api.logout).not.toHaveBeenCalled();
    expect(useSessionStore.getState().state.status).toBe('authenticated');
    expect(await db.drafts.count()).toBe(1);
  });

  it('deletes unsaved changes only after they were confirmed', async () => {
    await db.drafts.put(draft);
    const done = signOut({ revoke: true });
    await answerDialog(true);
    await done;
    expect(api.revokeAndLogout).toHaveBeenCalledOnce();
    expect(await stored()).not.toContain('snipspaces');
  });

  it('keeps the cache when signing out fails', async () => {
    vi.mocked(api.logout).mockRejectedValueOnce(new Error('offline'));
    await db.setMeta('login', 'u');
    await signOut();
    expect(useSessionStore.getState().state.status).toBe('error');
    expect(await db.getMeta('login')).toBe('u');
  });
});
