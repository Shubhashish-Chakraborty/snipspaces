import 'fake-indexeddb/auto';
import type { GistDetail } from '@snipspaces/shared/github-schemas';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SnipSpacesDB } from '@/lib/db/schema';
import { SyncEngine, validateFilename } from './engine';
import { ConflictError, EmptyFileError, GistDeletedError, ValidationError } from './errors';
import { PRIORITY } from './governor';
import { SecretsFoundError } from './secret-gate';
import type { FileChange, GistResult, GitHubClient, ListResult } from './github-client';
import { useSyncStatus } from './status';

/** Deterministic 40-hex "sha" so raw URLs pass the shared raw-URL parser. */
function fakeSha(text: string): string {
  let out = '';
  let h = 2166136261;
  for (let round = 0; out.length < 40; round++) {
    for (const ch of `${round}:${text}`) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
    out += h.toString(16).padStart(8, '0');
  }
  return out.slice(0, 40);
}

interface RemoteGist {
  id: string;
  description: string;
  public: boolean;
  updatedAt: number;
  files: Record<string, string>;
  /** Newest first. */
  history: { sha: string; at: number; files: Record<string, string> }[];
}

class FakeGitHub implements GitHubClient {
  gists = new Map<string, RemoteGist>();
  starred = new Set<string>();
  calls: string[] = [];
  perPage: number;
  clock = Date.parse('2026-11-01T00:00:00Z');

  constructor(perPage = 2) {
    this.perPage = perPage;
  }

  add(id: string, description: string, files: Record<string, string>, isPublic = false): void {
    this.clock += 1000;
    this.gists.set(id, {
      id,
      description,
      public: isPublic,
      updatedAt: this.clock,
      files,
      history: [],
    });
    this.commit(id);
  }

  commit(id: string): void {
    const gist = this.gists.get(id);
    if (!gist) return;
    gist.history.unshift({
      sha: fakeSha(`${id}:${gist.history.length}:${gist.updatedAt}`),
      at: gist.updatedAt,
      files: { ...gist.files },
    });
  }

  touch(id: string, files: Record<string, string>): void {
    const gist = this.gists.get(id);
    if (!gist) throw new Error('no gist');
    this.clock += 1000;
    gist.files = { ...gist.files, ...files };
    gist.updatedAt = this.clock;
    this.commit(id);
  }

  listCommits = async (id: string, page: number, etag: string | undefined) => {
    this.calls.push(`commits:${id}:${page}${etag ? ':conditional' : ''}`);
    const gist = this.gists.get(id);
    if (!gist) return { status: 404 as const };
    const slice = gist.history.slice((page - 1) * this.perPage, page * this.perPage);
    const tag = `"${fakeSha(JSON.stringify(slice.map((r) => r.sha)))}"`;
    if (etag === tag) return { status: 304 as const };
    return {
      status: 200 as const,
      revisions: slice.map((r) => ({
        sha: r.sha,
        committedAt: new Date(r.at).toISOString(),
        additions: 1,
        deletions: 0,
      })),
      etag: tag,
      hasMore: gist.history.length > page * this.perPage,
    };
  };

  getRevision = async (id: string, sha: string) => {
    this.calls.push(`revision:${id}`);
    const gist = this.gists.get(id);
    const revision = gist?.history.find((r) => r.sha === sha);
    if (!gist || !revision) throw new Error('404');
    return this.json({ ...gist, files: revision.files, updatedAt: revision.at }, true);
  };

  json(gist: RemoteGist, withContent: boolean): GistDetail {
    const iso = new Date(gist.updatedAt).toISOString().replace('.000Z', 'Z');
    return {
      id: gist.id,
      description: gist.description,
      public: gist.public,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: iso,
      html_url: `https://gist.github.com/u/${gist.id}`,
      owner: { login: 'u' },
      files: Object.fromEntries(
        Object.entries(gist.files).map(([name, content]) => [
          name,
          {
            filename: name,
            type: name.endsWith('.png') ? 'image/png' : 'text/plain',
            language: null,
            raw_url: `https://gist.githubusercontent.com/u/${gist.id}/raw/${fakeSha(content)}/${encodeURIComponent(name)}`,
            size: content.length,
            ...(withContent ? { content, truncated: false } : {}),
          },
        ]),
      ),
    };
  }

  #list(ids: RemoteGist[], page: number, etag: string | undefined): ListResult {
    const sorted = [...ids].sort((a, b) => b.updatedAt - a.updatedAt);
    const slice = sorted.slice((page - 1) * this.perPage, page * this.perPage);
    const body = slice.map((g) => this.json(g, false));
    const tag = `"${fakeSha(JSON.stringify(body))}"`;
    if (etag === tag) return { status: 304 };
    return {
      status: 200,
      gists: body,
      etag: tag,
      lastPage: Math.max(1, Math.ceil(sorted.length / this.perPage)),
    };
  }

  listGists = async (page: number, etag: string | undefined) => {
    this.calls.push(`list:${page}${etag ? ':conditional' : ''}`);
    return this.#list([...this.gists.values()], page, etag);
  };

  listStarred = async (page: number, etag: string | undefined) => {
    this.calls.push(`starred:${page}`);
    return this.#list(
      [...this.gists.values()].filter((g) => this.starred.has(g.id)),
      page,
      etag,
    );
  };

  getGist = async (id: string, etag: string | undefined): Promise<GistResult> => {
    this.calls.push(`get:${id}`);
    const gist = this.gists.get(id);
    if (!gist) return { status: 404 };
    const body = this.json(gist, true);
    const tag = `"${fakeSha(JSON.stringify(body))}"`;
    if (etag === tag) return { status: 304 };
    return { status: 200, gist: body, etag: tag };
  };

  createGist = async (body: {
    description: string;
    public: boolean;
    files: Record<string, { content: string }>;
  }) => {
    this.calls.push('create');
    const id = `new${this.gists.size}`;
    this.add(
      id,
      body.description,
      Object.fromEntries(Object.entries(body.files).map(([n, f]) => [n, f.content])),
      body.public,
    );
    return this.json(this.gists.get(id)!, true);
  };

  updateGist = async (
    id: string,
    body: { description?: string; files?: Record<string, FileChange | null> },
  ) => {
    this.calls.push(
      `patch:${id}:${Object.keys(body.files ?? {})
        .sort()
        .join(',')}`,
    );
    const gist = this.gists.get(id);
    if (!gist) throw new Error('404');
    for (const [name, change] of Object.entries(body.files ?? {})) {
      const existing = gist.files[name];
      const { [name]: _drop, ...rest } = gist.files;
      if (change === null) {
        gist.files = rest;
        continue;
      }
      gist.files = { ...rest, [change.filename ?? name]: change.content ?? existing ?? '' };
    }
    if (body.description !== undefined) gist.description = body.description;
    this.clock += 1000;
    gist.updatedAt = this.clock;
    this.commit(id);
    return this.json(gist, true);
  };

  deleteGist = async (id: string) => {
    this.calls.push(`delete:${id}`);
    this.gists.delete(id);
  };

  setStar = async (id: string, starred: boolean) => {
    this.calls.push(`star:${id}:${starred}`);
    if (starred) this.starred.add(id);
    else this.starred.delete(id);
  };

  fetchRaw = async (url: string) => {
    this.calls.push('raw');
    for (const gist of this.gists.values()) {
      for (const content of Object.values(gist.files)) {
        if (url.includes(fakeSha(content))) return content;
      }
    }
    throw new Error('raw 404');
  };
}

let dbIndex = 0;
let db: SnipSpacesDB;
let github: FakeGitHub;
let engine: SyncEngine;

beforeEach(() => {
  db = new SnipSpacesDB(`test-${dbIndex++}`);
  github = new FakeGitHub();
  engine = new SyncEngine(db, github);
  useSyncStatus.setState({ phase: 'idle', authExpired: false, error: null, saving: [] });
});

afterEach(async () => {
  await engine.idle();
  engine.stop();
  db.close();
  await db.delete();
});

function seed() {
  github.add('aaa1', '[[Work/Infra]] Nginx - proxy notes #ops', {
    'nginx.conf': 'server {}',
    'README.md': '# hi',
  });
  github.add('aaa2', 'Retry helper #ts', { 'retry.ts': 'export {}' });
  github.add('aaa3', '', { 'logo.png': 'PNGDATA', 'notes.txt': 'n' });
}

describe('syncList', () => {
  it('stores every page of gists with parsed folders and file metadata (no content)', async () => {
    seed();
    await engine.syncList();
    const gists = await db.gists.orderBy('updatedAt').toArray();
    expect(gists.map((g) => g.id).sort()).toEqual(['aaa1', 'aaa2', 'aaa3']);
    const nginx = await db.gists.get('aaa1');
    expect(nginx?.parsed).toEqual({
      folders: ['Work', 'Infra'],
      title: 'Nginx - proxy notes',
      tags: ['ops'],
    });
    expect(await db.files.where('gistId').equals('aaa1').count()).toBe(2);
    expect((await db.files.get(['aaa1', 'nginx.conf']))?.content).toBeUndefined();
    expect(github.calls.filter((c) => c.startsWith('list:'))).toEqual(['list:1', 'list:2']);
    expect(useSyncStatus.getState().phase).toBe('synced');
  });

  it('stops after a free 304 on page 1 when the last full reconcile is recent', async () => {
    seed();
    await engine.syncList();
    github.calls = [];
    await engine.syncList();
    expect(github.calls.filter((c) => c.startsWith('list:'))).toEqual(['list:1:conditional']);
  });

  it('full reconcile removes gists deleted on GitHub, keeping ones with drafts as "Deleted on GitHub"', async () => {
    seed();
    await engine.syncList();
    await engine.saveDraft('aaa2', 'retry.ts', 'export const x = 1;');
    github.gists.delete('aaa2');
    github.gists.delete('aaa3');
    await engine.syncList({ full: true, priority: PRIORITY.USER });
    expect(await db.gists.get('aaa3')).toBeUndefined();
    expect(await db.files.where('gistId').equals('aaa3').count()).toBe(0);
    expect((await db.gists.get('aaa2'))?.deletedRemotely).toBe(true);
    expect(await db.drafts.get(['aaa2', 'retry.ts'])).toBeDefined();
  });

  it('keeps cached content of unchanged files and drops content of changed ones', async () => {
    seed();
    await engine.syncList();
    await engine.hydrate();
    expect((await db.files.get(['aaa1', 'README.md']))?.content).toBe('# hi');
    github.touch('aaa1', { 'nginx.conf': 'server { listen 80; }' });
    await engine.syncList({ full: true });
    expect((await db.files.get(['aaa1', 'README.md']))?.content).toBe('# hi');
    expect((await db.files.get(['aaa1', 'nginx.conf']))?.content).toBeUndefined();
  });

  it('flags starred gists', async () => {
    seed();
    github.starred.add('aaa2');
    await engine.syncList();
    expect((await db.gists.get('aaa2'))?.starred).toBe(true);
    expect((await db.gists.get('aaa1'))?.starred).toBe(false);
  });

  it('wipes the cache when a different account signs in', async () => {
    seed();
    await db.setMeta('login', 'someone-else');
    await db.gists.put({
      ...(await (async () => {
        await engine.syncList();
        return (await db.gists.get('aaa1'))!;
      })()),
      id: 'foreign',
    });
    await engine.start('me');
    expect(await db.gists.get('foreign')).toBeUndefined();
    await engine.idle();
    expect(await db.getMeta('login')).toBe('me');
  });
});

describe('hydrate and openFile', () => {
  it('hydrates text files through raw URLs and skips binaries', async () => {
    seed();
    await engine.syncList();
    await engine.hydrate();
    expect((await db.files.get(['aaa1', 'nginx.conf']))?.content).toBe('server {}');
    expect((await db.files.get(['aaa3', 'logo.png']))?.content).toBeUndefined();
    expect(useSyncStatus.getState().hydration).toEqual({ done: 4, total: 4 });
  });

  it('opens from cache without network, and reports binaries', async () => {
    seed();
    await engine.syncList();
    await engine.hydrate();
    github.calls = [];
    expect(await engine.openFile('aaa2', 'retry.ts')).toEqual({
      content: 'export {}',
      notice: null,
    });
    expect(github.calls).toEqual([]);
    expect(await engine.openFile('aaa3', 'logo.png')).toEqual({ content: null, notice: 'binary' });
  });

  it('fetches uncached content on open', async () => {
    seed();
    await engine.syncList();
    expect((await engine.openFile('aaa2', 'retry.ts')).content).toBe('export {}');
    expect((await db.files.get(['aaa2', 'retry.ts']))?.content).toBe('export {}');
  });
});

describe('drafts', () => {
  it('stores drafts and removes them when content matches the saved version again', async () => {
    seed();
    await engine.syncList();
    await engine.hydrate();
    await engine.saveDraft('aaa2', 'retry.ts', 'changed');
    const draft = await db.drafts.get(['aaa2', 'retry.ts']);
    expect(draft).toMatchObject({
      content: 'changed',
      baseUpdatedAt: (await db.gists.get('aaa2'))!.updatedAt,
    });
    await engine.saveDraft('aaa2', 'retry.ts', 'export {}');
    expect(await db.drafts.get(['aaa2', 'retry.ts'])).toBeUndefined();
  });
});

describe('saveGist', () => {
  beforeEach(async () => {
    seed();
    await engine.syncList();
    await engine.hydrate();
  });

  it('patches only changed files after a conditional GET, then clears drafts', async () => {
    await engine.saveDraft('aaa1', 'nginx.conf', 'server { listen 443; }');
    github.calls = [];
    expect(await engine.saveGist('aaa1')).toBe('saved');
    expect(github.calls).toEqual(['get:aaa1', 'patch:aaa1:nginx.conf']);
    expect(github.gists.get('aaa1')?.files['nginx.conf']).toBe('server { listen 443; }');
    expect(await db.drafts.where('gistId').equals('aaa1').count()).toBe(0);
    expect((await db.files.get(['aaa1', 'nginx.conf']))?.content).toBe('server { listen 443; }');
  });

  it('saves several files of a multi-file gist in one PATCH', async () => {
    await engine.saveDraft('aaa1', 'nginx.conf', 'a');
    await engine.saveDraft('aaa1', 'README.md', 'b');
    await engine.addFile('aaa1', 'new.sh');
    await engine.saveDraft('aaa1', 'new.sh', 'echo hi');
    github.calls = [];
    await engine.saveGist('aaa1');
    expect(github.calls).toEqual(['get:aaa1', 'patch:aaa1:README.md,new.sh,nginx.conf']);
    expect(Object.keys(github.gists.get('aaa1')!.files).sort()).toEqual([
      'README.md',
      'new.sh',
      'nginx.conf',
    ]);
  });

  it('detects a conflict when GitHub changed after the draft started, and overwrites only the reviewed version', async () => {
    await engine.saveDraft('aaa1', 'nginx.conf', 'mine');
    github.touch('aaa1', { 'nginx.conf': 'theirs' });
    const error = await engine.saveGist('aaa1').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ConflictError);
    expect(github.gists.get('aaa1')?.files['nginx.conf']).toBe('theirs');
    expect(await db.drafts.get(['aaa1', 'nginx.conf'])).toBeDefined();

    const conflict = error as ConflictError;
    expect(conflict.filenames).toEqual(['nginx.conf']);
    await engine.saveGist('aaa1', { reviewedUpdatedAt: conflict.remoteUpdatedAt });
    expect(github.gists.get('aaa1')?.files['nginx.conf']).toBe('mine');
  });

  it('reports a gist deleted on GitHub', async () => {
    await engine.saveDraft('aaa2', 'retry.ts', 'x');
    github.gists.delete('aaa2');
    await expect(engine.saveGist('aaa2')).rejects.toBeInstanceOf(GistDeletedError);
    expect((await db.gists.get('aaa2'))?.deletedRemotely).toBe(true);
  });

  it('refuses empty files', async () => {
    await engine.addFile('aaa1', 'empty.txt');
    await expect(engine.saveGist('aaa1')).rejects.toBeInstanceOf(EmptyFileError);
  });
});

describe('local gists', () => {
  it('creates the gist on GitHub on first save and announces the new id', async () => {
    const replaced = vi.fn();
    engine.subscribe({ gistReplaced: replaced });
    const localId = await engine.createLocalGist({
      description: '[[Notes]] Todo',
      filename: 'todo.md',
      public: false,
    });
    expect(localId).toMatch(/^local-/);
    await expect(engine.saveGist(localId)).rejects.toBeInstanceOf(EmptyFileError);
    await engine.saveDraft(localId, 'todo.md', '- [ ] ship');
    const result = await engine.saveGist(localId);
    expect(result).toEqual({ createdId: 'new0' });
    expect(replaced).toHaveBeenCalledWith(localId, 'new0');
    expect(await db.gists.get(localId)).toBeUndefined();
    expect((await db.gists.get('new0'))?.public).toBe(false);
    expect((await db.files.get(['new0', 'todo.md']))?.content).toBe('- [ ] ship');
  });

  it('keeps a gist deleted on GitHub as a local draft that saves as a new gist', async () => {
    seed();
    await engine.syncList();
    await engine.hydrate();
    await engine.saveDraft('aaa1', 'nginx.conf', 'edited');
    github.gists.delete('aaa1');
    await engine.saveGist('aaa1').catch(() => undefined);
    const localId = await engine.keepAsLocalDraft('aaa1');
    expect(await db.gists.get('aaa1')).toBeUndefined();
    const drafts = await db.drafts.where('gistId').equals(localId).toArray();
    expect(Object.fromEntries(drafts.map((d) => [d.filename, d.content]))).toEqual({
      'nginx.conf': 'edited',
      'README.md': '# hi',
    });
  });
});

describe('overlapping saves of one gist (double trigger, autosave + Ctrl+S)', () => {
  it('creates a new gist only once', async () => {
    const localId = await engine.createLocalGist({
      description: 'Once',
      filename: 'a.md',
      public: false,
    });
    await engine.saveDraft(localId, 'a.md', 'content');
    const results = await Promise.all([engine.saveGist(localId), engine.saveGist(localId)]);
    expect(github.calls.filter((c) => c === 'create')).toHaveLength(1);
    expect(results).toEqual([{ createdId: 'new0' }, 'unchanged']);
  });

  it('patches an existing gist only once, without a false conflict', async () => {
    seed();
    await engine.syncList();
    await engine.hydrate();
    await engine.saveDraft('aaa2', 'retry.ts', 'changed');
    github.calls = [];
    const results = await Promise.all([engine.saveGist('aaa2'), engine.saveGist('aaa2')]);
    expect(results).toEqual(['saved', 'unchanged']);
    expect(github.calls).toEqual(['get:aaa2', 'patch:aaa2:retry.ts']);
  });

  it('keeps text typed while the gist is still being created', async () => {
    const localId = await engine.createLocalGist({
      description: 'Typing',
      filename: 'a.md',
      public: false,
    });
    await engine.saveDraft(localId, 'a.md', 'first');
    const create = github.createGist;
    github.createGist = async (body) => {
      await engine.saveDraft(localId, 'a.md', 'first and more');
      return create(body);
    };
    await engine.saveGist(localId);
    expect(github.gists.get('new0')?.files['a.md']).toBe('first');
    expect((await db.drafts.get(['new0', 'a.md']))?.content).toBe('first and more');
    // An editor still flushing under the old id writes to the new gist, not into the void.
    await engine.saveDraft(localId, 'a.md', 'typed late');
    expect((await db.drafts.get(['new0', 'a.md']))?.content).toBe('typed late');
  });
});

describe('conflicts are about the files you edited', () => {
  beforeEach(async () => {
    seed();
    await engine.syncList();
    await engine.hydrate();
    await engine.saveDraft('aaa1', 'nginx.conf', 'mine');
  });

  it('saves when GitHub only changed other files, and leaves those changes alone', async () => {
    github.touch('aaa1', { 'README.md': '# theirs' });
    expect(await engine.saveGist('aaa1')).toBe('saved');
    expect(github.gists.get('aaa1')?.files).toEqual({
      'nginx.conf': 'mine',
      'README.md': '# theirs',
    });
  });

  it('does not report a conflict after our own rename or move', async () => {
    await engine.renameFile('aaa1', 'README.md', 'NOTES.md');
    expect(await engine.moveGist('aaa1', ['Elsewhere'])).toEqual(['Work', 'Infra']);
    expect(await engine.saveGist('aaa1')).toBe('saved');
  });

  it('refuses to overwrite a change made after the version that was reviewed', async () => {
    github.touch('aaa1', { 'nginx.conf': 'theirs 1' });
    const first = (await engine.saveGist('aaa1').catch((e: unknown) => e)) as ConflictError;
    github.touch('aaa1', { 'nginx.conf': 'theirs 2' }); // changes again while reviewing
    const second = await engine
      .saveGist('aaa1', { reviewedUpdatedAt: first.remoteUpdatedAt })
      .catch((e: unknown) => e);
    expect(second).toBeInstanceOf(ConflictError);
    expect(github.gists.get('aaa1')?.files['nginx.conf']).toBe('theirs 2');
    expect((await db.files.get(['aaa1', 'nginx.conf']))?.content).toBe('theirs 2');
  });

  it('flags a conflict when the editor was still showing an older version', async () => {
    await engine.discardDrafts('aaa1');
    const shown = (await db.files.get(['aaa1', 'nginx.conf']))!;
    const base = {
      updatedAt: (await db.gists.get('aaa1'))!.updatedAt,
      contentKey: shown.contentKey,
    };
    github.touch('aaa1', { 'nginx.conf': 'theirs' });
    await engine.syncList({ full: true }); // the database moves on; the editor has not caught up
    await engine.saveDraft('aaa1', 'nginx.conf', 'typed on top of the old text', base);
    await expect(engine.saveGist('aaa1')).rejects.toBeInstanceOf(ConflictError);
  });

  it('rename sends no content: the unsaved text moves and is saved later', async () => {
    await engine.renameFile('aaa1', 'nginx.conf', 'proxy.conf');
    expect(github.gists.get('aaa1')?.files['proxy.conf']).toBe('server {}');
    expect((await db.drafts.get(['aaa1', 'proxy.conf']))?.content).toBe('mine');
    expect(await engine.saveGist('aaa1')).toBe('saved');
    expect(github.gists.get('aaa1')?.files['proxy.conf']).toBe('mine');
  });
});

describe('secret check before any write', () => {
  // Assembled at runtime so no secret-shaped literal is committed.
  const token = ['ghp', 'aB3dE5fG7hJ9kL1mN2pQ4rS6tU8vW0xYzC12'].join('_');

  beforeEach(async () => {
    seed();
    await engine.syncList();
    await engine.hydrate();
  });

  it('writes nothing until the user agrees, then remembers the answer', async () => {
    await engine.saveDraft('aaa2', 'retry.ts', `const t = "${token}";`);
    github.calls = [];
    const error = (await engine.saveGist('aaa2').catch((e: unknown) => e)) as SecretsFoundError;
    expect(error).toBeInstanceOf(SecretsFoundError);
    expect(error.findings).toMatchObject([{ filename: 'retry.ts', line: 1, preview: 'ghp_…' }]);
    expect(JSON.stringify(error.findings)).not.toContain(token);
    expect(github.calls).toEqual([]);

    await engine.dismissSecrets(error.findings.map((f) => f.hash));
    expect(await engine.saveGist('aaa2')).toBe('saved');
  });

  it('does not carry a dismissal from a secret gist to a public copy', async () => {
    await engine.saveDraft('aaa2', 'retry.ts', `const t = "${token}";`);
    const error = (await engine.saveGist('aaa2').catch((e: unknown) => e)) as SecretsFoundError;
    await engine.dismissSecrets(error.findings.map((f) => f.hash));
    await engine.saveGist('aaa2');
    github.calls = [];
    const again = (await engine
      .duplicateGist('aaa2', true)
      .catch((e: unknown) => e)) as SecretsFoundError;
    expect(again).toBeInstanceOf(SecretsFoundError);
    expect(again.isPublic).toBe(true);
    expect(github.calls).not.toContain('create');
  });

  it('checks new gists before creating them', async () => {
    const id = await engine.createLocalGist({ description: 'x', filename: 'a.env', public: false });
    await engine.saveDraft(id, 'a.env', `TOKEN=${token}`);
    await expect(engine.saveGist(id)).rejects.toBeInstanceOf(SecretsFoundError);
    expect(github.calls).not.toContain('create');
  });
});

describe('moveGist and duplicateGist', () => {
  beforeEach(async () => {
    seed();
    await engine.syncList();
  });

  it('rewrites only the folder path', async () => {
    expect(await engine.moveGist('aaa1', ['Archive', '2026'])).toEqual(['Work', 'Infra']);
    expect(github.gists.get('aaa1')?.description).toBe('[[Archive/2026]] Nginx - proxy notes #ops');
    expect(await engine.moveGist('aaa1', ['Archive', '2026'])).toBeNull();
  });

  it('can move a gist whose description has a link or slashes, keeping the words', async () => {
    github.add('aaa9', 'See https://example.test/x - a/b', { 'a.txt': 'a' });
    await engine.syncList({ full: true });
    await engine.moveGist('aaa9', ['Work']);
    expect(github.gists.get('aaa9')?.description).toBe('[[Work]] See https://example.test/x - a/b');
  });

  it('copies the files as shown, skipping binaries, with the chosen visibility', async () => {
    await engine.saveDraft('aaa3', 'notes.txt', 'edited, not saved yet');
    const { id, skipped } = await engine.duplicateGist('aaa3', true);
    expect(skipped).toEqual(['logo.png']);
    expect(github.gists.get(id)).toMatchObject({
      public: true,
      files: { 'notes.txt': 'edited, not saved yet' },
    });
    expect((await db.gists.get(id))?.public).toBe(true);
    expect(github.gists.get('aaa3')?.files['notes.txt']).toBe('n');
  });
});

describe('history', () => {
  beforeEach(async () => {
    seed();
    github.touch('aaa2', { 'retry.ts': 'v2' });
    github.touch('aaa2', { 'retry.ts': 'v3' });
    await engine.syncList();
  });

  it('asks GitHub only when the gist changed, then revalidates with the ETag', async () => {
    github.calls = [];
    const first = await engine.history.load('aaa2');
    expect(first.revisions).toHaveLength(2);
    expect(first.hasMore).toBe(true);
    await engine.history.load('aaa2');
    expect(github.calls).toEqual(['commits:aaa2:1']);

    github.touch('aaa2', { 'retry.ts': 'v4' });
    await engine.syncList({ full: true });
    github.calls = [];
    expect((await engine.history.load('aaa2')).revisions).toHaveLength(2);
    expect(github.calls).toEqual(['commits:aaa2:1:conditional']);
  });

  it('loads older pages and fetches each revision only once', async () => {
    await engine.history.load('aaa2');
    const all = await engine.history.loadMore('aaa2');
    expect(all.revisions).toHaveLength(3);
    expect(all.hasMore).toBe(false);
    const oldest = all.revisions.at(-1)!;
    github.calls = [];
    expect((await engine.history.revision('aaa2', oldest.sha)).files['retry.ts']).toBe('export {}');
    await engine.history.revision('aaa2', oldest.sha);
    expect(github.calls).toEqual(['revision:aaa2']);
  });

  it('forgets revisions of a deleted gist', async () => {
    const { revisions } = await engine.history.load('aaa2');
    await engine.history.revision('aaa2', revisions[0]!.sha);
    await engine.deleteGist('aaa2');
    expect(await db.revisions.where('gistId').equals('aaa2').count()).toBe(0);
    expect(await db.getMeta('history:aaa2')).toBeUndefined();
  });
});

describe('file and gist operations', () => {
  beforeEach(async () => {
    seed();
    await engine.syncList();
  });

  it('renames a file on GitHub', async () => {
    await engine.renameFile('aaa2', 'retry.ts', 'retry-helper.ts');
    expect(Object.keys(github.gists.get('aaa2')!.files)).toEqual(['retry-helper.ts']);
    expect((await db.gists.get('aaa2'))?.files.map((f) => f.filename)).toEqual(['retry-helper.ts']);
  });

  it('refuses to delete the last file', async () => {
    await expect(engine.deleteFile('aaa2', 'retry.ts')).rejects.toBeInstanceOf(ValidationError);
    await engine.deleteFile('aaa1', 'README.md');
    expect(Object.keys(github.gists.get('aaa1')!.files)).toEqual(['nginx.conf']);
  });

  it('updates the description (moves folders)', async () => {
    await engine.setDescription('aaa2', '[[Snippets]] Retry helper #ts');
    expect((await db.gists.get('aaa2'))?.parsed.folders).toEqual(['Snippets']);
  });

  it('deletes a gist and announces it', async () => {
    const removed = vi.fn();
    engine.subscribe({ gistRemoved: removed });
    await engine.deleteGist('aaa3');
    expect(github.gists.has('aaa3')).toBe(false);
    expect(await db.gists.get('aaa3')).toBeUndefined();
    expect(removed).toHaveBeenCalledWith('aaa3');
  });

  it('stars optimistically and rolls back on failure', async () => {
    await engine.setStarred('aaa1', true);
    expect((await db.gists.get('aaa1'))?.starred).toBe(true);
    github.setStar = () => Promise.reject(new Error('boom'));
    await expect(engine.setStarred('aaa1', false)).rejects.toThrow('boom');
    expect((await db.gists.get('aaa1'))?.starred).toBe(true);
  });
});

describe('validateFilename', () => {
  it.each([
    ['', 'Enter a file name.'],
    [' a.txt', 'File names cannot start or end with spaces.'],
    ['dir/a.txt', 'Gists are flat: file names cannot contain / or \\.'],
    ['gistfile1', 'Names like "gistfile1" are reserved by GitHub. Pick another name.'],
    ['a.txt', 'A file named "a.txt" already exists in this gist.'],
  ])('%j → %s', (name, message) => {
    expect(validateFilename(name, ['a.txt'])).toBe(message);
  });

  it('accepts normal names', () => {
    expect(validateFilename('notes (draft).md', ['a.txt'])).toBeNull();
    expect(validateFilename('.env.example', [])).toBeNull();
  });
});
