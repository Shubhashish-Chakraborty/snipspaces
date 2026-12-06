/**
 * The app's single governor, raw queue, GitHub client and sync engine (the only global mutable
 * singletons, per CLAUDE.md). Components never call fetch: they read IndexedDB and call `engine`.
 */
import { db } from '@/lib/db/schema';
import { SyncEngine } from './engine';
import { createGitHubClient } from './github-client';
import { RateLimitGovernor } from './governor';
import { RawQueue } from './raw-queue';
import { setSyncStatus } from './status';

export const governor = new RateLimitGovernor({
  onSnapshot: (rate) => {
    setSyncStatus({ rate });
  },
});

export const rawQueue = new RawQueue();

export const engine = new SyncEngine(db, createGitHubClient(governor, rawQueue));
