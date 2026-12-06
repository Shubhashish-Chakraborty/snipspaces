/**
 * Sync engine: the only writer of synced data in IndexedDB (spec section 7).
 *
 * - syncList: stale-while-revalidate. Page 1 of GET /gists with its stored ETag; a 304 (free) with a
 *   recent full reconcile ends the sync. Otherwise every page is revalidated with its own ETag
 *   (unchanged pages are free 304s), changed gists are upserted, and gists that disappeared are
 *   removed (or kept as "Deleted on GitHub" when they have local drafts).
 * - hydrate: text files up to 512 KB fetched through the raw queue (no REST quota), newest first.
 * - writes: save (conditional GET first, conflict detection, PATCH only changed files), create,
 *   delete, rename, add/delete file, description, star.
 */
import { parseDescription } from '@snipspaces/shared/description';
import type { GistDetail, GistSummary } from '@snipspaces/shared/github-schemas';
import { blobShaFromRawUrl } from '@snipspaces/shared/raw-url';
import { AuthRequiredError, describeError, NetworkError } from '@/lib/api/http';
import type { DraftRecord, FileMeta, FileRecord, SnipSpacesDB, GistRecord } from '@/lib/db/schema';
import {
  ConflictError,
  EmptyFileError,
  FileTooLargeError,
  GistDeletedError,
  ValidationError,
} from './errors';
import { PRIORITY, RateLimitError, type Priority } from './governor';
import type { FileChange, GitHubClient } from './github-client';
import { setSyncStatus, useSyncStatus } from './status';

export const FULL_RECONCILE_MS = 6 * 60 * 60 * 1000;
export const FOCUS_THROTTLE_MS = 60_000;
export const HYDRATE_MAX_BYTES = 512 * 1024;
export const MAX_OPEN_BYTES = 10 * 1024 * 1024;
export const READ_ONLY_BYTES = 5 * 1024 * 1024;

interface PageMeta {
  etag: string | null;
  ids: string[];
  lastPage: number;
}

const BINARY_TYPE =
  /^(image|audio|video|font)\/|^application\/(octet-stream|pdf|zip|x-tar|gzip|x-7z|wasm|vnd\.)/;

/** Whether a file can be shown as text in the editor. */
export function isTextFile(file: Pick<FileMeta, 'type' | 'filename'>): boolean {
  return !BINARY_TYPE.test(file.type);
}

export function contentKeyFor(rawUrl: string, updatedAt: string, filename: string): string {
  return blobShaFromRawUrl(rawUrl) ?? `${updatedAt}:${filename}`;
}

/** Returns an error message, or null when the filename is acceptable. */
export function validateFilename(name: string, existing: readonly string[]): string | null {
  const trimmed = name.trim();
  if (!trimmed) return 'Enter a file name.';
  if (trimmed !== name) return 'File names cannot start or end with spaces.';
  if (/[/\\]/.test(name)) return 'Gists are flat: file names cannot contain / or \\.';
  if (name.length > 255) return 'File name is too long.';
  if (/^gistfile\d+$/i.test(name))
    return 'Names like "gistfile1" are reserved by GitHub. Pick another name.';
  if (name === '.' || name === '..') return 'Pick another name.';
  if (existing.includes(name)) return `A file named "${name}" already exists in this gist.`;
  return null;
}

function toFileMeta(file: GistSummary['files'][string], updatedAt: string): FileMeta {
  return {
    filename: file.filename,
    size: file.size,
    type: file.type ?? 'text/plain',
    language: file.language ?? null,
    rawUrl: file.raw_url,
    contentKey: contentKeyFor(file.raw_url, updatedAt, file.filename),
  };
}

function toGistRecord(
  gist: GistSummary,
  existing: GistRecord | undefined,
  now: number,
): GistRecord {
  const files = Object.values(gist.files).map((f) => toFileMeta(f, gist.updated_at));
  const description = gist.description ?? '';
  return {
    id: gist.id,
    description,
    public: gist.public,
    createdAt: gist.created_at,
    updatedAt: gist.updated_at,
    htmlUrl: gist.html_url,
    ownerLogin: gist.owner?.login ?? null,
    starred: existing?.starred ?? false,
    files,
    parsed: parseDescription(description),
    lastSyncedAt: now,
    ...(existing?.detailEtag && existing.updatedAt === gist.updated_at
      ? { detailEtag: existing.detailEtag }
      : {}),
  };
}

export type SaveResult = 'saved' | 'unchanged' | { createdId: string };

interface Listener {
  gistReplaced?: (from: string, to: string) => void;
  gistRemoved?: (id: string) => void;
}

export interface OpenResult {
  content: string | null;
  /** Why content is null, or why the editor must be read-only. */
  notice: 'binary' | 'too-large' | 'read-only-large' | null;
}

export class SyncEngine {
  readonly db: SnipSpacesDB;
  readonly client: GitHubClient;
  readonly #now: () => number;
  #listeners = new Set<Listener>();
  #syncing: Promise<void> | null = null;
  #hydrating = false;
  #lastSyncStart = 0;
  #detach: (() => void) | null = null;
  #background: Promise<void> = Promise.resolve();
  /** The last save queued per gist, so saves of one gist never overlap. */
  #saves = new Map<string, Promise<unknown>>();
  /** Gist ids that were replaced (local gist created, deleted gist kept as a local draft). */
  #replacedIds = new Map<string, string>();

  constructor(db: SnipSpacesDB, client: GitHubClient, options: { now?: () => number } = {}) {
    this.db = db;
    this.client = client;
    this.#now = options.now ?? Date.now;
  }

  subscribe(listener: Listener): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** Boot: guard against a different account's cache, then revalidate in the background. */
  async start(login: string): Promise<void> {
    const previous = await this.db.getMeta<string>('login');
    if (previous !== undefined && previous !== login) await this.db.wipe();
    await this.db.setMeta('login', login);
    this.#attachTriggers();
    this.#refreshInBackground(PRIORITY.VISIBLE);
  }

  /** Revalidate then hydrate, without blocking the caller. Failures go to the status store. */
  #refreshInBackground(priority: Priority): void {
    this.#background = this.syncList({ priority })
      .then(() => this.hydrate())
      .catch((error: unknown) => {
        this.reportError(error);
      });
  }

  /** Resolves when the current background revalidation and hydration are done (tests, shutdown). */
  idle(): Promise<void> {
    return this.#background;
  }

  stop(): void {
    this.#detach?.();
    this.#detach = null;
  }

  #attachTriggers(): void {
    if (this.#detach || typeof window === 'undefined') return;
    const onFocus = () => {
      if (this.#now() - this.#lastSyncStart >= FOCUS_THROTTLE_MS)
        this.#refreshInBackground(PRIORITY.BACKGROUND);
    };
    const onOnline = () => this.#refreshInBackground(PRIORITY.BACKGROUND);
    const onOffline = () => setSyncStatus({ phase: 'offline' });
    window.addEventListener('focus', onFocus);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    this.#detach = () => {
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }

  /** Records a failure in the status store (auth expiry, offline, or an error message). */
  reportError(error: unknown): void {
    if (error instanceof AuthRequiredError)
      setSyncStatus({ authExpired: true, phase: 'error', error: error.message });
    else if (error instanceof NetworkError)
      setSyncStatus({ phase: 'offline', error: error.message });
    else setSyncStatus({ phase: 'error', error: describeEngineError(error) });
  }

  // ---------------------------------------------------------------- revalidation

  syncList(options: { full?: boolean; priority?: Priority } = {}): Promise<void> {
    // Coalesce: one sync at a time; callers share the running one.
    this.#syncing ??= this.#syncList(options).finally(() => {
      this.#syncing = null;
    });
    return this.#syncing;
  }

  async #syncList({
    full = false,
    priority = PRIORITY.BACKGROUND,
  }: {
    full?: boolean;
    priority?: Priority;
  }) {
    this.#lastSyncStart = this.#now();
    setSyncStatus({ phase: 'syncing', error: null });
    try {
      const lastFull = (await this.db.getMeta<number>('lastFullSyncAt')) ?? 0;
      const needFull = full || this.#now() - lastFull > FULL_RECONCILE_MS;
      const page1Meta = await this.db.getMeta<PageMeta>('list:1');
      const first = await this.client.listGists(1, page1Meta?.etag ?? undefined, priority);

      if (first.status === 304 && !needFull && page1Meta) {
        await this.#syncStarred(priority);
        setSyncStatus({ phase: 'synced', lastSyncedAt: this.#now() });
        return;
      }

      const seen = new Set<string>();
      let lastPage = first.status === 200 ? first.lastPage : (page1Meta?.lastPage ?? 1);
      for (let page = 1; page <= lastPage; page++) {
        const meta = page === 1 ? page1Meta : await this.db.getMeta<PageMeta>(`list:${page}`);
        const result =
          page === 1 ? first : await this.client.listGists(page, meta?.etag ?? undefined, priority);
        if (result.status === 304) {
          // A 304 only answers a request that sent a stored ETag, so the page's ids are cached.
          meta?.ids.forEach((id) => seen.add(id));
          if (page === 1 && meta) lastPage = meta.lastPage;
          continue;
        }
        await this.#upsertSummaries(result.gists);
        result.gists.forEach((g) => seen.add(g.id));
        lastPage = result.lastPage;
        await this.db.setMeta(`list:${page}`, {
          etag: result.etag,
          ids: result.gists.map((g) => g.id),
          lastPage,
        });
      }
      await this.#removeMissing(seen);
      await this.#dropPageMetaAfter(lastPage);
      await this.db.setMeta('lastFullSyncAt', this.#now());
      await this.#syncStarred(priority);
      setSyncStatus({ phase: 'synced', lastSyncedAt: this.#now() });
    } catch (error) {
      this.reportError(error);
    }
  }

  async #dropPageMetaAfter(lastPage: number): Promise<void> {
    const keys = (await this.db.meta.toCollection().primaryKeys()).filter((k) =>
      /^list:\d+$/.test(k),
    );
    await this.db.meta.bulkDelete(keys.filter((k) => Number(k.slice(5)) > lastPage));
  }

  async #upsertSummaries(summaries: GistSummary[]): Promise<void> {
    const now = this.#now();
    await this.db.transaction('rw', [this.db.gists, this.db.files], async () => {
      for (const summary of summaries) {
        const existing = await this.db.gists.get(summary.id);
        if (existing?.updatedAt === summary.updated_at && !existing.deletedRemotely) continue;
        const record = toGistRecord(summary, existing, now);
        await this.db.gists.put(record);
        await this.#syncFileRows(record, null);
      }
    });
  }

  /** Keeps the files table in step with a gist record; keeps cached content whose key is unchanged. */
  async #syncFileRows(
    gist: GistRecord,
    detail: GistDetail | null,
    written?: Record<string, string>,
  ): Promise<void> {
    const existingRows = await this.db.files.where('gistId').equals(gist.id).toArray();
    const byName = new Map(existingRows.map((row) => [row.filename, row]));
    for (const meta of gist.files) {
      const previous = byName.get(meta.filename);
      byName.delete(meta.filename);
      const detailFile = detail?.files[meta.filename];
      let content: string | undefined;
      let truncated = false;
      if (written?.[meta.filename] !== undefined) {
        content = written[meta.filename];
      } else if (detailFile?.content !== undefined) {
        content = detailFile.content;
        truncated = detailFile.truncated === true;
      } else if (previous?.contentKey === meta.contentKey && previous.content !== undefined) {
        content = previous.content;
        truncated = previous.truncated;
      }
      const row: FileRecord = {
        ...meta,
        gistId: gist.id,
        truncated,
        ...(content !== undefined ? { content } : {}),
      };
      await this.db.files.put(row);
    }
    await this.db.files.bulkDelete(
      [...byName.keys()].map((name) => [gist.id, name] as [string, string]),
    );
  }

  async #upsertDetail(
    detail: GistDetail,
    etag: string | null,
    written?: Record<string, string>,
  ): Promise<GistRecord> {
    return this.db.transaction('rw', [this.db.gists, this.db.files], async () => {
      const existing = await this.db.gists.get(detail.id);
      const record: GistRecord = { ...toGistRecord(detail, existing, this.#now()) };
      delete record.detailEtag;
      if (etag) record.detailEtag = etag;
      await this.db.gists.put(record);
      await this.#syncFileRows(record, detail, written);
      return record;
    });
  }

  async #removeMissing(seen: Set<string>): Promise<void> {
    const removed: string[] = [];
    await this.db.transaction('rw', [this.db.gists, this.db.files, this.db.drafts], async () => {
      const all = await this.db.gists.toArray();
      for (const gist of all) {
        if (gist.localOnly || seen.has(gist.id)) continue;
        const drafts = await this.db.drafts.where('gistId').equals(gist.id).count();
        if (drafts > 0) {
          if (!gist.deletedRemotely) await this.db.gists.update(gist.id, { deletedRemotely: true });
          continue;
        }
        await this.db.gists.delete(gist.id);
        await this.db.files.where('gistId').equals(gist.id).delete();
        removed.push(gist.id);
      }
    });
    removed.forEach((id) => this.#emitRemoved(id));
  }

  async #syncStarred(priority: Priority): Promise<void> {
    const starred = new Set<string>();
    let lastPage = 1;
    for (let page = 1; page <= lastPage; page++) {
      const meta = await this.db.getMeta<PageMeta>(`starred:${page}`);
      const result = await this.client.listStarred(page, meta?.etag ?? undefined, priority);
      if (result.status === 304 && meta) {
        meta.ids.forEach((id) => starred.add(id));
        lastPage = meta.lastPage;
        continue;
      }
      if (result.status === 304) break;
      result.gists.forEach((g) => starred.add(g.id));
      lastPage = result.lastPage;
      await this.db.setMeta(`starred:${page}`, {
        etag: result.etag,
        ids: result.gists.map((g) => g.id),
        lastPage,
      });
    }
    // Starred gists of other users are not shown in v0.1 (DECISIONS D-031); flag our own.
    await this.db.transaction('rw', this.db.gists, async () => {
      await this.db.gists.toCollection().modify((gist) => {
        const value = starred.has(gist.id);
        if (gist.starred !== value) gist.starred = value;
      });
    });
  }

  // ---------------------------------------------------------------- content

  /** Background hydration for instant open and (Phase 2) search. */
  async hydrate(): Promise<void> {
    if (this.#hydrating) return;
    this.#hydrating = true;
    try {
      const gists = new Map((await this.db.gists.toArray()).map((g) => [g.id, g]));
      const candidates = (await this.db.files.filter((f) => f.content === undefined).toArray())
        .filter((f) => isTextFile(f) && f.size <= HYDRATE_MAX_BYTES && gists.has(f.gistId))
        .sort((a, b) =>
          (gists.get(b.gistId)?.updatedAt ?? '').localeCompare(
            gists.get(a.gistId)?.updatedAt ?? '',
          ),
        );
      let done = 0;
      setSyncStatus({ hydration: { done, total: candidates.length } });
      const failed = new Set<string>();
      await Promise.all(
        candidates.map(async (file) => {
          if (useSyncStatus.getState().authExpired) return;
          try {
            const text = await this.client.fetchRaw(file.rawUrl, false);
            await this.#storeContent(file.gistId, file.filename, file.contentKey, text);
          } catch (error) {
            if (error instanceof AuthRequiredError) this.reportError(error);
            else failed.add(file.gistId);
          } finally {
            done += 1;
            setSyncStatus({ hydration: { done, total: candidates.length } });
          }
        }),
      );
      // Fallback for failed raw fetches: one conditional GET per gist, in the background.
      for (const gistId of failed) {
        try {
          await this.#refreshDetail(gistId, PRIORITY.BACKGROUND);
        } catch (error) {
          if (error instanceof AuthRequiredError || error instanceof RateLimitError) {
            this.reportError(error);
            break;
          }
        }
      }
    } finally {
      this.#hydrating = false;
    }
  }

  async #storeContent(
    gistId: string,
    filename: string,
    contentKey: string,
    content: string,
  ): Promise<void> {
    await this.db.transaction('rw', this.db.files, async () => {
      const row = await this.db.files.get([gistId, filename]);
      // Compare-and-set: a newer revision may have arrived while this fetch was in flight.
      if (row?.contentKey === contentKey)
        await this.db.files.put({ ...row, content, truncated: false });
    });
  }

  async #refreshDetail(gistId: string, priority: Priority): Promise<GistRecord | null> {
    const gist = await this.db.gists.get(gistId);
    if (!gist || gist.localOnly) return gist ?? null;
    const result = await this.client.getGist(gistId, gist.detailEtag, priority);
    if (result.status === 404) {
      await this.#markDeleted(gistId);
      return null;
    }
    if (result.status === 304) return gist;
    return this.#upsertDetail(result.gist, result.etag);
  }

  async #markDeleted(gistId: string): Promise<void> {
    const drafts = await this.db.drafts.where('gistId').equals(gistId).count();
    if (drafts > 0) {
      await this.db.gists.update(gistId, { deletedRemotely: true });
    } else {
      await this.db.transaction('rw', [this.db.gists, this.db.files], async () => {
        await this.db.gists.delete(gistId);
        await this.db.files.where('gistId').equals(gistId).delete();
      });
      this.#emitRemoved(gistId);
    }
  }

  /** Content for the editor, fetching it if needed (raw first, then GET /gists/{id}). */
  async openFile(gistId: string, filename: string): Promise<OpenResult> {
    const draft = await this.db.drafts.get([gistId, filename]);
    if (draft?.isNew) return { content: draft.content, notice: null };
    let row = await this.db.files.get([gistId, filename]);
    if (!row) {
      if (draft) return { content: draft.content, notice: null };
      throw new ValidationError(`"${filename}" is not in this gist anymore.`);
    }
    if (!isTextFile(row)) return { content: null, notice: 'binary' };
    if (row.size > MAX_OPEN_BYTES) throw new FileTooLargeError();
    const notice = row.size > READ_ONLY_BYTES ? 'read-only-large' : null;
    if (row.content !== undefined && !row.truncated) return { content: row.content, notice };

    try {
      const text = await this.client.fetchRaw(row.rawUrl, true);
      await this.#storeContent(gistId, filename, row.contentKey, text);
      return { content: text, notice };
    } catch (error) {
      if (error instanceof AuthRequiredError) throw error;
    }
    await this.#refreshDetail(gistId, PRIORITY.VISIBLE);
    row = await this.db.files.get([gistId, filename]);
    if (row?.content !== undefined && !row.truncated) return { content: row.content, notice };
    if (row?.content !== undefined) {
      const text = await this.client.fetchRaw(row.rawUrl, true);
      await this.#storeContent(gistId, filename, row.contentKey, text);
      return { content: text, notice };
    }
    throw new ValidationError('Could not load this file from GitHub. Try again.');
  }

  // ---------------------------------------------------------------- drafts

  /** Called (debounced) on every edit. Removes the draft when content matches the saved version. */
  async saveDraft(id: string, filename: string, content: string): Promise<void> {
    // An editor may still be flushing under the old id just after the gist got its real one.
    const gistId = this.#currentId(id);
    await this.db.transaction('rw', [this.db.gists, this.db.files, this.db.drafts], async () => {
      const existing = await this.db.drafts.get([gistId, filename]);
      const file = await this.db.files.get([gistId, filename]);
      if (
        !existing?.isNew &&
        file?.content !== undefined &&
        !file.truncated &&
        file.content === content
      ) {
        if (existing) await this.db.drafts.delete([gistId, filename]);
        return;
      }
      const gist = await this.db.gists.get(gistId);
      if (!gist) return;
      const draft: DraftRecord = {
        gistId,
        filename,
        content,
        baseUpdatedAt: existing?.baseUpdatedAt ?? gist.updatedAt,
        updatedAt: this.#now(),
        ...(existing?.isNew ? { isNew: true as const } : {}),
      };
      await this.db.drafts.put(draft);
    });
  }

  async discardDraft(gistId: string, filename: string): Promise<void> {
    await this.db.drafts.delete([gistId, filename]);
  }

  async discardDrafts(gistId: string): Promise<void> {
    await this.db.drafts.where('gistId').equals(gistId).delete();
  }

  // ---------------------------------------------------------------- writes

  async #withSaving<T>(gistId: string, run: () => Promise<T>): Promise<T> {
    setSyncStatus({ saving: [...useSyncStatus.getState().saving, gistId] });
    try {
      return await run();
    } finally {
      setSyncStatus({ saving: useSyncStatus.getState().saving.filter((id) => id !== gistId) });
    }
  }

  /**
   * Saves every draft of a gist in one PATCH (or creates the gist if it only exists locally).
   * `force` skips conflict detection (the user chose "Overwrite").
   */
  saveGist(gistId: string, options: { force?: boolean } = {}): Promise<SaveResult> {
    // A second trigger (autosave plus Ctrl+S, context menu) waits for the first, then saves only
    // what is still unsaved. Overlapping saves could create the same new gist twice.
    const previous = this.#saves.get(gistId) ?? Promise.resolve();
    const run = previous
      .catch(() => undefined) // the earlier caller handles its own failure
      .then(() => this.#saveNow(this.#currentId(gistId), options));
    this.#saves.set(gistId, run);
    return run.finally(() => {
      if (this.#saves.get(gistId) === run) this.#saves.delete(gistId);
    });
  }

  #saveNow(gistId: string, options: { force?: boolean }): Promise<SaveResult> {
    return this.#withSaving(gistId, async () => {
      const gist = await this.db.gists.get(gistId);
      if (!gist) throw new ValidationError('This gist is no longer available.');
      const drafts = await this.db.drafts.where('gistId').equals(gistId).toArray();
      const empty = drafts.filter((d) => d.content.length === 0).map((d) => d.filename);
      if (empty.length > 0) throw new EmptyFileError(empty);
      if (gist.localOnly) return this.#createFromLocal(gist, drafts);
      if (gist.deletedRemotely) throw new GistDeletedError(gistId);
      if (drafts.length === 0) return 'unchanged';

      const fresh = await this.client.getGist(gistId, gist.detailEtag, PRIORITY.USER);
      if (fresh.status === 404) {
        await this.#markDeleted(gistId);
        throw new GistDeletedError(gistId);
      }
      const current =
        fresh.status === 200 ? await this.#upsertDetail(fresh.gist, fresh.etag) : gist;
      const remoteNames = new Set(current.files.map((f) => f.filename));
      const conflicted = drafts.some((d) =>
        d.isNew ? remoteNames.has(d.filename) : d.baseUpdatedAt !== current.updatedAt,
      );
      if (conflicted && !options.force) throw new ConflictError(gistId, current.updatedAt);

      const files: Record<string, FileChange> = {};
      const written: Record<string, string> = {};
      for (const draft of drafts) {
        const row = await this.db.files.get([gistId, draft.filename]);
        if (draft.isNew || row?.content !== draft.content || row.truncated) {
          files[draft.filename] = { content: draft.content };
          written[draft.filename] = draft.content;
        }
      }
      if (Object.keys(files).length === 0) {
        await this.discardDrafts(gistId);
        return 'unchanged';
      }
      const detail = await this.client.updateGist(gistId, { files });
      await this.#upsertDetail(detail, null, written);
      await this.#settleDrafts(gistId, written, detail.updated_at);
      return 'saved';
    });
  }

  /** Deletes drafts that match what was saved; rebases drafts edited during the save. */
  async #settleDrafts(
    gistId: string,
    written: Record<string, string>,
    updatedAt: string,
  ): Promise<void> {
    await this.db.transaction('rw', this.db.drafts, async () => {
      const drafts = await this.db.drafts.where('gistId').equals(gistId).toArray();
      for (const draft of drafts) {
        if (written[draft.filename] === draft.content)
          await this.db.drafts.delete([gistId, draft.filename]);
        else {
          const rebased: DraftRecord = { ...draft, baseUpdatedAt: updatedAt };
          delete rebased.isNew;
          if (draft.isNew && written[draft.filename] === undefined) rebased.isNew = true;
          await this.db.drafts.put(rebased);
        }
      }
    });
  }

  async #createFromLocal(gist: GistRecord, drafts: DraftRecord[]): Promise<{ createdId: string }> {
    if (drafts.length === 0) throw new EmptyFileError(['(no files)']);
    const files = Object.fromEntries(drafts.map((d) => [d.filename, { content: d.content }]));
    const detail = await this.client.createGist({
      description: gist.description,
      public: gist.public,
      files,
    });
    const written = Object.fromEntries(drafts.map((d) => [d.filename, d.content]));
    await this.db.transaction('rw', [this.db.gists, this.db.files, this.db.drafts], async () => {
      await this.#upsertDetail(detail, null, written);
      // Text typed while the request was in flight stays as a draft of the new gist.
      const current = await this.db.drafts.where('gistId').equals(gist.id).toArray();
      for (const draft of current) {
        if (written[draft.filename] === draft.content) continue;
        const moved: DraftRecord = {
          ...draft,
          gistId: detail.id,
          baseUpdatedAt: detail.updated_at,
        };
        if (written[draft.filename] !== undefined) delete moved.isNew;
        await this.db.drafts.put(moved);
      }
      await this.db.drafts.where('gistId').equals(gist.id).delete();
      await this.db.gists.delete(gist.id);
    });
    this.#emitReplaced(gist.id, detail.id);
    return { createdId: detail.id };
  }

  /** A gist that exists only here until the first save (GitHub rejects empty files, D-032). */
  async createLocalGist(input: {
    description: string;
    filename: string;
    public: boolean;
  }): Promise<string> {
    const error = validateFilename(input.filename, []);
    if (error) throw new ValidationError(error);
    const id = `local-${crypto.randomUUID()}`;
    const now = new Date(this.#now()).toISOString();
    await this.db.transaction('rw', [this.db.gists, this.db.drafts], async () => {
      await this.db.gists.put({
        id,
        description: input.description,
        public: input.public,
        createdAt: now,
        updatedAt: now,
        htmlUrl: null,
        ownerLogin: null,
        starred: false,
        files: [],
        parsed: parseDescription(input.description),
        lastSyncedAt: this.#now(),
        localOnly: true,
      });
      await this.db.drafts.put({
        gistId: id,
        filename: input.filename,
        content: '',
        baseUpdatedAt: now,
        updatedAt: this.#now(),
        isNew: true,
      });
    });
    return id;
  }

  async #fileNames(gistId: string): Promise<string[]> {
    const gist = await this.db.gists.get(gistId);
    const drafts = await this.db.drafts.where('gistId').equals(gistId).toArray();
    return [
      ...new Set([...(gist?.files.map((f) => f.filename) ?? []), ...drafts.map((d) => d.filename)]),
    ];
  }

  /** New empty file; stays a local draft until it has content and the gist is saved. */
  async addFile(gistId: string, filename: string): Promise<void> {
    const error = validateFilename(filename, await this.#fileNames(gistId));
    if (error) throw new ValidationError(error);
    const gist = await this.db.gists.get(gistId);
    if (!gist) throw new ValidationError('This gist is no longer available.');
    await this.db.drafts.put({
      gistId,
      filename,
      content: '',
      baseUpdatedAt: gist.updatedAt,
      updatedAt: this.#now(),
      isNew: true,
    });
  }

  async renameFile(gistId: string, from: string, to: string): Promise<void> {
    if (from === to) return;
    const names = (await this.#fileNames(gistId)).filter((n) => n !== from);
    const error = validateFilename(to, names);
    if (error) throw new ValidationError(error);
    const gist = await this.db.gists.get(gistId);
    if (!gist) throw new ValidationError('This gist is no longer available.');
    const draft = await this.db.drafts.get([gistId, from]);

    if (gist.localOnly || draft?.isNew) {
      if (!draft) return;
      await this.db.transaction('rw', this.db.drafts, async () => {
        await this.db.drafts.delete([gistId, from]);
        await this.db.drafts.put({ ...draft, filename: to });
      });
      return;
    }
    await this.#withSaving(gistId, async () => {
      const change: FileChange = { filename: to, ...(draft ? { content: draft.content } : {}) };
      const detail = await this.client.updateGist(gistId, { files: { [from]: change } });
      await this.#upsertDetail(detail, null, draft ? { [to]: draft.content } : undefined);
      if (draft) await this.db.drafts.delete([gistId, from]);
    });
  }

  async deleteFile(gistId: string, filename: string): Promise<void> {
    const gist = await this.db.gists.get(gistId);
    if (!gist) return;
    const draft = await this.db.drafts.get([gistId, filename]);
    if (draft?.isNew || gist.localOnly) {
      await this.db.drafts.delete([gistId, filename]);
      return;
    }
    const remaining = gist.files.filter((f) => f.filename !== filename);
    if (remaining.length === 0) {
      throw new ValidationError('A gist needs at least one file. Delete the whole gist instead.');
    }
    await this.#withSaving(gistId, async () => {
      const detail = await this.client.updateGist(gistId, { files: { [filename]: null } });
      await this.#upsertDetail(detail, null);
      await this.db.drafts.delete([gistId, filename]);
    });
  }

  async setDescription(gistId: string, description: string): Promise<void> {
    const gist = await this.db.gists.get(gistId);
    if (!gist || gist.description === description) return;
    if (gist.localOnly) {
      await this.db.gists.update(gistId, { description, parsed: parseDescription(description) });
      return;
    }
    await this.#withSaving(gistId, async () => {
      const detail = await this.client.updateGist(gistId, { description });
      await this.#upsertDetail(detail, null);
    });
  }

  async deleteGist(gistId: string): Promise<void> {
    const gist = await this.db.gists.get(gistId);
    if (!gist) return;
    if (!gist.localOnly && !gist.deletedRemotely) await this.client.deleteGist(gistId);
    await this.db.transaction('rw', [this.db.gists, this.db.files, this.db.drafts], async () => {
      await this.db.gists.delete(gistId);
      await this.db.files.where('gistId').equals(gistId).delete();
      await this.db.drafts.where('gistId').equals(gistId).delete();
    });
    this.#emitRemoved(gistId);
  }

  /** Optimistic star toggle with rollback. */
  async setStarred(gistId: string, starred: boolean): Promise<void> {
    const gist = await this.db.gists.get(gistId);
    if (!gist) return;
    if (gist.localOnly) throw new ValidationError('Save the gist to GitHub before starring it.');
    await this.db.gists.update(gistId, { starred });
    try {
      await this.client.setStar(gistId, starred);
      // Invalidate the starred-list cache so the next sync does not flip it back.
      const keys = (await this.db.meta.toCollection().primaryKeys()).filter((k) =>
        k.startsWith('starred:'),
      );
      await this.db.meta.bulkDelete(keys);
    } catch (error) {
      await this.db.gists.update(gistId, { starred: gist.starred });
      throw error;
    }
  }

  /** "Deleted on GitHub" → "Keep as local draft": becomes a new local gist that saves as a new gist. */
  async keepAsLocalDraft(gistId: string): Promise<string> {
    const gist = await this.db.gists.get(gistId);
    if (!gist) throw new ValidationError('This gist is no longer available.');
    const id = `local-${crypto.randomUUID()}`;
    const now = new Date(this.#now()).toISOString();
    await this.db.transaction('rw', [this.db.gists, this.db.files, this.db.drafts], async () => {
      const files = await this.db.files.where('gistId').equals(gistId).toArray();
      const drafts = await this.db.drafts.where('gistId').equals(gistId).toArray();
      const contents = new Map(
        files.filter((f) => f.content !== undefined).map((f) => [f.filename, f.content ?? '']),
      );
      drafts.forEach((d) => contents.set(d.filename, d.content));
      const { deletedRemotely: _deleted, detailEtag: _etag, ...rest } = gist;
      await this.db.gists.put({
        ...rest,
        id,
        localOnly: true,
        files: [],
        updatedAt: now,
        htmlUrl: null,
        starred: false,
      });
      for (const [filename, content] of contents) {
        await this.db.drafts.put({
          gistId: id,
          filename,
          content,
          baseUpdatedAt: now,
          updatedAt: this.#now(),
          isNew: true,
        });
      }
      await this.db.gists.delete(gistId);
      await this.db.files.where('gistId').equals(gistId).delete();
      await this.db.drafts.where('gistId').equals(gistId).delete();
    });
    this.#emitReplaced(gistId, id);
    return id;
  }

  #currentId(gistId: string): string {
    let id = gistId;
    for (let next = this.#replacedIds.get(id); next; next = this.#replacedIds.get(id)) id = next;
    return id;
  }

  #emitReplaced(from: string, to: string): void {
    this.#replacedIds.set(from, to);
    this.#listeners.forEach((l) => l.gistReplaced?.(from, to));
  }

  #emitRemoved(id: string): void {
    this.#listeners.forEach((l) => l.gistRemoved?.(id));
  }
}

export function describeEngineError(error: unknown): string {
  if (
    error instanceof ConflictError ||
    error instanceof GistDeletedError ||
    error instanceof EmptyFileError ||
    error instanceof ValidationError ||
    error instanceof FileTooLargeError ||
    error instanceof RateLimitError
  ) {
    return error.message;
  }
  return describeError(error);
}
