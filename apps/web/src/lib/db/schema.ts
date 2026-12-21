/**
 * IndexedDB schema (spec section 7). The UI reads these tables with useLiveQuery; only the sync
 * engine and the drafts API write to them.
 */
import { parseDescription, type ParsedDescription } from '@snipspaces/shared/description';
import { Dexie, type EntityTable } from 'dexie';

export interface FileMeta {
  filename: string;
  size: number;
  type: string;
  language: string | null;
  rawUrl: string;
  /** Blob sha from raw_url (content-addressed), else `${updatedAt}:${filename}` (DECISIONS D-008). */
  contentKey: string;
}

export interface GistRecord {
  /** GitHub id, or `local-…` for a gist created here and not yet saved to GitHub. */
  id: string;
  description: string;
  public: boolean;
  createdAt: string;
  updatedAt: string;
  htmlUrl: string | null;
  ownerLogin: string | null;
  starred: boolean;
  files: FileMeta[];
  parsed: ParsedDescription;
  lastSyncedAt: number;
  /** Created locally; becomes a real gist on first save. */
  localOnly?: true;
  /** Gone on GitHub while a local draft still exists ("Deleted on GitHub"). */
  deletedRemotely?: true;
  /** ETag of the last GET /gists/{id}. */
  detailEtag?: string;
}

export interface FileRecord extends FileMeta {
  gistId: string;
  /** Cached content for `contentKey`; absent until hydrated or opened. */
  content?: string;
  /** GitHub returned only part of the content inline; the full text needs raw_url. */
  truncated: boolean;
}

export interface DraftRecord {
  gistId: string;
  filename: string;
  content: string;
  /** Gist updatedAt the draft was based on (conflict detection). */
  baseUpdatedAt: string;
  /** Content version (blob sha) the edit started from: a change elsewhere is not a conflict. */
  baseContentKey?: string;
  updatedAt: number;
  /** A new file that does not exist on GitHub yet. */
  isNew?: true;
}

export interface RevisionRecord {
  gistId: string;
  sha: string;
  committedAt: string;
  files: Record<string, string>;
  /** Files in that revision that are not text (names only; content is not cached). */
  binary?: string[];
}

export interface PendingWriteRecord {
  id?: number;
  gistId: string;
  kind: string;
  payload: unknown;
  createdAt: number;
}

export interface MetaRecord {
  key: string;
  value: unknown;
}

export class SnipSpacesDB extends Dexie {
  gists!: EntityTable<GistRecord, 'id'>;
  files!: Dexie.Table<FileRecord, [string, string]>;
  drafts!: Dexie.Table<DraftRecord, [string, string]>;
  revisions!: Dexie.Table<RevisionRecord, [string, string]>;
  pendingWrites!: EntityTable<PendingWriteRecord, 'id'>;
  meta!: EntityTable<MetaRecord, 'key'>;

  constructor(name = 'snipspaces') {
    super(name);
    this.version(1).stores({
      gists: 'id, updatedAt',
      files: '[gistId+filename], gistId, contentKey',
      drafts: '[gistId+filename], gistId, updatedAt',
      revisions: '[gistId+sha], gistId',
      pendingWrites: '++id, gistId, createdAt',
      meta: 'key',
    });
    // The folder rule changed (D-074): cached gists hold what the old rule read from their
    // descriptions, and unchanged gists are never fetched again, so read them once more.
    this.version(2).upgrade((tx) =>
      tx
        .table<GistRecord>('gists')
        .toCollection()
        .modify((gist) => {
          gist.parsed = parseDescription(gist.description);
        }),
    );
  }

  async getMeta<T>(key: string): Promise<T | undefined> {
    return (await this.meta.get(key))?.value as T | undefined;
  }

  async setMeta(key: string, value: unknown): Promise<void> {
    await this.meta.put({ key, value });
  }

  /** Removes every cached row (used when a different account signs in). */
  async wipe(): Promise<void> {
    await this.transaction(
      'rw',
      [this.gists, this.files, this.drafts, this.revisions, this.pendingWrites, this.meta],
      async () => {
        await Promise.all([
          this.gists.clear(),
          this.files.clear(),
          this.drafts.clear(),
          this.revisions.clear(),
          this.pendingWrites.clear(),
          this.meta.clear(),
        ]);
      },
    );
  }
}

export const db = new SnipSpacesDB();
