import { create } from 'zustand';
import type { RateSnapshot } from './governor';

export type SyncPhase = 'idle' | 'syncing' | 'synced' | 'offline' | 'error';

export interface SyncStatus {
  phase: SyncPhase;
  lastSyncedAt: number | null;
  error: string | null;
  hydration: { done: number; total: number };
  rate: RateSnapshot | null;
  /** The GitHub session expired mid-session; drafts are kept, the user must sign in again. */
  authExpired: boolean;
  /** Gists currently being saved. */
  saving: string[];
}

export const useSyncStatus = create<SyncStatus>()(() => ({
  phase: 'idle',
  lastSyncedAt: null,
  error: null,
  hydration: { done: 0, total: 0 },
  rate: null,
  authExpired: false,
  saving: [],
}));

export function setSyncStatus(partial: Partial<SyncStatus>): void {
  useSyncStatus.setState(partial);
}
