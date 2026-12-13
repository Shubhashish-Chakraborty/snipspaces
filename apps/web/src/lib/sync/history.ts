/**
 * Revision history (part of the sync engine). The list is revalidated with its ETag only when the
 * gist has changed since the last look; revision contents are immutable, so they are fetched once
 * and cached forever.
 */
import type { RevisionRecord, SnipSpacesDB } from '@/lib/db/schema';
import { ValidationError } from './errors';
import type { GitHubClient } from './github-client';
import { PRIORITY } from './governor';
import { isTextFile } from './text-files';

export interface RevisionSummary {
  sha: string;
  committedAt: string;
  additions: number;
  deletions: number;
}

export interface HistoryState {
  /** Newest first, as GitHub returns them. */
  revisions: RevisionSummary[];
  hasMore: boolean;
}

interface StoredHistory extends HistoryState {
  etag: string | null;
  updatedAt: string;
  pages: number;
}

export const historyKey = (gistId: string) => `history:${gistId}`;
const EMPTY: HistoryState = { revisions: [], hasMore: false };

export class HistoryStore {
  readonly #db: SnipSpacesDB;
  readonly #client: GitHubClient;

  constructor(db: SnipSpacesDB, client: GitHubClient) {
    this.#db = db;
    this.#client = client;
  }

  /** The newest page of revisions. No request at all when the gist has not changed. */
  async load(gistId: string): Promise<HistoryState> {
    const gist = await this.#db.gists.get(gistId);
    if (!gist || gist.localOnly) return EMPTY;
    const stored = await this.#db.getMeta<StoredHistory>(historyKey(gistId));
    if (stored?.updatedAt === gist.updatedAt) return stored;

    const result = await this.#client.listCommits(
      gistId,
      1,
      stored?.etag ?? undefined,
      PRIORITY.VISIBLE,
    );
    if (result.status === 404) throw new ValidationError('This gist was deleted on GitHub.');
    const next: StoredHistory =
      result.status === 304 && stored
        ? { ...stored, updatedAt: gist.updatedAt }
        : result.status === 200
          ? {
              revisions: result.revisions,
              hasMore: result.hasMore,
              etag: result.etag,
              updatedAt: gist.updatedAt,
              pages: 1,
            }
          : { revisions: [], hasMore: false, etag: null, updatedAt: gist.updatedAt, pages: 1 };
    await this.#db.setMeta(historyKey(gistId), next);
    return next;
  }

  /** The next page of older revisions. */
  async loadMore(gistId: string): Promise<HistoryState> {
    const stored = await this.#db.getMeta<StoredHistory>(historyKey(gistId));
    if (!stored?.hasMore) return stored ?? this.load(gistId);
    const result = await this.#client.listCommits(
      gistId,
      stored.pages + 1,
      undefined,
      PRIORITY.VISIBLE,
    );
    if (result.status !== 200) return stored;
    const known = new Set(stored.revisions.map((r) => r.sha));
    const next: StoredHistory = {
      ...stored,
      revisions: [...stored.revisions, ...result.revisions.filter((r) => !known.has(r.sha))],
      hasMore: result.hasMore,
      pages: stored.pages + 1,
    };
    await this.#db.setMeta(historyKey(gistId), next);
    return next;
  }

  /** The files of one revision (cached forever). */
  async revision(gistId: string, sha: string): Promise<RevisionRecord> {
    const cached = await this.#db.revisions.get([gistId, sha]);
    if (cached) return cached;
    const detail = await this.#client.getRevision(gistId, sha, PRIORITY.USER);
    const files: Record<string, string> = {};
    const binary: string[] = [];
    for (const file of Object.values(detail.files)) {
      if (!isTextFile({ filename: file.filename, type: file.type ?? 'text/plain' })) {
        binary.push(file.filename);
        continue;
      }
      files[file.filename] =
        file.truncated === true || file.content === undefined
          ? await this.#client.fetchRaw(file.raw_url, true)
          : file.content;
    }
    const stored = await this.#db.getMeta<StoredHistory>(historyKey(gistId));
    const committedAt =
      stored?.revisions.find((r) => r.sha === sha)?.committedAt ?? detail.updated_at;
    const record: RevisionRecord = { gistId, sha, committedAt, files, binary };
    await this.#db.revisions.put(record);
    return record;
  }

  /** Drops cached history and revision contents of a gist that is gone. */
  async forget(gistId: string): Promise<void> {
    await this.#db.revisions.where('gistId').equals(gistId).delete();
    await this.#db.meta.delete(historyKey(gistId));
  }
}
