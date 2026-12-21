/**
 * User actions: everything a click, menu item, palette command or shortcut can do. Each wraps the
 * sync engine with the dialogs, toasts and tab updates it needs, and turns every failure into
 * actionable text.
 */
import {
  composeDescription,
  displayTitle,
  sanitizeFolders,
  splitDescription,
} from '@snipspaces/shared/description';
import { AuthRequiredError, NetworkError } from '@/lib/api/http';
import { db, type GistRecord } from '@/lib/db/schema';
import { folderPaths } from '@/lib/folders';
import { isMarkdownFile } from '@/lib/markdown';
import { describeEngineError, validateFilename } from '@/lib/sync/engine';
import { ConflictError, GistDeletedError } from '@/lib/sync/errors';
import { PRIORITY } from '@/lib/sync/governor';
import { engine } from '@/lib/sync/instance';
import { SecretsFoundError } from '@/lib/sync/secret-gate';
import { dialogs } from '@/stores/dialogs';
import { useSettingsStore } from '@/stores/settings';
import {
  conflictTabKey,
  fileTabKey,
  markdownTabKey,
  parseFileTabKey,
  useTabs,
} from '@/stores/tabs';
import { toast } from '@/stores/toasts';
import { flushEditors } from './editor/draft-flush';
import { editorBridge } from './editor/editor-bridge';

export interface SaveRequest {
  /** 'auto': never open dialogs or steal focus; report with a notification instead. */
  source?: 'user' | 'auto';
  /** The version on GitHub the user reviewed in the conflict view. */
  reviewedUpdatedAt?: string;
}

function fail(error: unknown): void {
  if (error instanceof AuthRequiredError || error instanceof NetworkError)
    engine.reportError(error);
  toast.error(describeEngineError(error));
}

export async function gistTitle(gistId: string): Promise<string> {
  const gist = await db.gists.get(gistId);
  if (!gist) return 'this gist';
  return displayTitle(
    gist.parsed,
    gist.files.map((f) => f.filename),
    gist.id,
  );
}

async function allFileNames(gistId: string): Promise<string[]> {
  const gist = await db.gists.get(gistId);
  const drafts = await db.drafts.where('gistId').equals(gistId).toArray();
  return [
    ...new Set([...(gist?.files.map((f) => f.filename) ?? []), ...drafts.map((d) => d.filename)]),
  ];
}

function confirmDestructive(): boolean {
  return useSettingsStore.getState().settings.confirmDestructive;
}

/** The gist (and file) of the tab on screen: file, diff and conflict tabs all count. */
export function activeContext(): { gistId: string; filename?: string } | null {
  const { tabs, activeKey } = useTabs.getState();
  const tab = tabs.find((t) => t.key === activeKey);
  if (!tab?.gistId) return null;
  return { gistId: tab.gistId, ...(tab.filename !== undefined ? { filename: tab.filename } : {}) };
}

export function activeFile(): { gistId: string; filename: string } | null {
  const { activeKey } = useTabs.getState();
  return activeKey ? parseFileTabKey(activeKey) : null;
}

/**
 * What Ctrl/Cmd+Shift+V does now: a Markdown file and its preview tab, back and forth. Null when
 * neither is on screen.
 */
export function previewToggle(): (() => void) | null {
  const { tabs, activeKey, openMarkdown, openFile: openSource } = useTabs.getState();
  const tab = tabs.find((t) => t.key === activeKey);
  const gistId = tab?.gistId;
  const filename = tab?.filename;
  if (gistId === undefined || filename === undefined) return null;
  if (tab?.kind === 'markdown') return () => openSource(gistId, filename);
  if (tab?.kind === 'file' && isMarkdownFile(filename)) return () => openMarkdown(gistId, filename);
  return null;
}

export function openFile(gistId: string, filename: string, preview = false): void {
  useTabs.getState().openFile(gistId, filename, { preview });
}

export async function newGist(): Promise<void> {
  const input = await dialogs.createGist({ folders: folderPaths(await db.gists.toArray()) });
  if (!input) return;
  try {
    const id = await engine.createLocalGist(input);
    openFile(id, input.filename);
    toast.info(
      'New gist started. It is created on GitHub when you save it (Ctrl/Cmd+S) with some content.',
    );
  } catch (error) {
    fail(error);
  }
}

export async function newFile(gistId: string): Promise<void> {
  const existing = await allFileNames(gistId);
  const name = await dialogs.prompt({
    title: 'New File',
    label: 'File name',
    initial: '',
    confirmLabel: 'Create',
    validate: (value) => validateFilename(value, existing),
  });
  if (name === null) return;
  try {
    await engine.addFile(gistId, name);
    openFile(gistId, name);
  } catch (error) {
    fail(error);
  }
}

// ---------------------------------------------------------------- saving

/** Shows the side-by-side view for resolving a conflict. */
export function openConflict(gistId: string): void {
  useTabs.getState().openConflict(gistId);
}

/** Asks about possible secrets. True: the user chose to save anyway (and that is remembered). */
async function acceptSecrets(gistId: string, error: SecretsFoundError): Promise<boolean> {
  const save = await dialogs.secrets({
    gistTitle: await gistTitle(gistId),
    isPublic: error.isPublic,
    findings: error.findings,
  });
  if (save) await engine.dismissSecrets(error.findings.map((f) => f.hash));
  return save;
}

/** Saves a gist. Resolves to true when nothing is left unsaved by this attempt. */
export async function saveGist(gistId: string, request: SaveRequest = {}): Promise<boolean> {
  const { source = 'user', reviewedUpdatedAt } = request;
  await flushEditors();
  try {
    const result = await engine.saveGist(
      gistId,
      reviewedUpdatedAt !== undefined ? { reviewedUpdatedAt } : {},
    );
    if (result === 'unchanged') return true;
    if (typeof result === 'object') toast.success('Gist created on GitHub.');
    else toast.success('Saved to GitHub.');
    return true;
  } catch (error) {
    if (error instanceof ConflictError) {
      const review = { label: 'Review', run: () => openConflict(gistId) };
      if (source === 'auto') {
        toast.error(`Auto save paused: “${await gistTitle(gistId)}” changed on GitHub.`, review);
        return false;
      }
      openConflict(gistId);
      toast.error(
        reviewedUpdatedAt !== undefined
          ? 'GitHub changed again while you were reviewing. Check the new version, then save.'
          : 'This gist changed on GitHub. Compare both versions before saving.',
      );
      return false;
    }
    if (error instanceof SecretsFoundError) {
      if (source === 'auto') {
        toast.error(`Auto save paused: possible secret in “${await gistTitle(gistId)}”.`, {
          label: 'Review',
          run: () => void saveGist(gistId),
        });
        return false;
      }
      if (await acceptSecrets(gistId, error)) return saveGist(gistId, request);
      return false;
    }
    if (error instanceof GistDeletedError) {
      toast.error(error.message, {
        label: 'Keep as local draft',
        run: () => void keepAsLocalDraft(gistId),
      });
      return false;
    }
    fail(error);
    return false;
  }
}

/** Ctrl/Cmd+S. */
export async function saveActive(): Promise<void> {
  if (editorBridge.runSaveHandler()) return; // the conflict view saves its own way
  const context = activeContext();
  if (context) await saveGist(context.gistId);
}

export async function saveAll(): Promise<void> {
  await flushEditors();
  const ids = [...new Set((await db.drafts.toArray()).map((d) => d.gistId))];
  if (ids.length === 0) toast.info('Nothing to save.');
  for (const id of ids) await saveGist(id);
}

/** Saves over the reviewed version from the conflict view, then returns to the file. */
export async function resolveConflict(
  gistId: string,
  reviewedUpdatedAt: string,
  filename: string,
): Promise<void> {
  if (!(await saveGist(gistId, { reviewedUpdatedAt }))) return;
  openFile(gistId, filename);
  useTabs.getState().close(conflictTabKey(gistId));
}

/** "Take Theirs" for one file: drop its draft. Leaves the conflict view when nothing is left. */
export async function takeTheirs(gistId: string, filename: string): Promise<void> {
  await flushEditors();
  await engine.discardDraft(gistId, filename);
  toast.info(`Kept the GitHub version of ${filename}.`);
  if ((await db.drafts.where('gistId').equals(gistId).count()) > 0) return;
  const gist = await db.gists.get(gistId);
  if (gist?.files.some((f) => f.filename === filename)) openFile(gistId, filename);
  useTabs.getState().close(conflictTabKey(gistId));
}

export async function keepAsLocalDraft(gistId: string): Promise<void> {
  try {
    await engine.keepAsLocalDraft(gistId);
    toast.info('Kept as a local draft. Save it to create a new gist on GitHub.');
  } catch (error) {
    fail(error);
  }
}

export async function discardLocalCopy(gistId: string): Promise<void> {
  const ok = await dialogs.confirm({
    title: 'Discard local copy?',
    message:
      'This gist was deleted on GitHub. Discarding removes your unsaved changes from this browser too.',
    confirmLabel: 'Discard',
    danger: true,
  });
  if (!ok) return;
  try {
    await engine.deleteGist(gistId);
  } catch (error) {
    fail(error);
  }
}

// ---------------------------------------------------------------- files and gists

export async function renameFile(gistId: string, filename: string): Promise<void> {
  const existing = (await allFileNames(gistId)).filter((n) => n !== filename);
  const dot = filename.lastIndexOf('.');
  const name = await dialogs.prompt({
    title: 'Rename File',
    label: 'New file name',
    initial: filename,
    confirmLabel: 'Rename',
    selection: [0, dot > 0 ? dot : filename.length],
    validate: (value) => validateFilename(value, existing),
  });
  if (name === null || name === filename) return;
  await flushEditors();
  try {
    await engine.renameFile(gistId, filename, name);
    useTabs.getState().renameFile(gistId, filename, name);
  } catch (error) {
    fail(error);
  }
}

export async function deleteFile(gistId: string, filename: string): Promise<void> {
  if (confirmDestructive()) {
    const ok = await dialogs.confirm({
      title: `Delete ${filename}?`,
      message:
        'The file is removed from the gist on GitHub. It stays in the gist’s revision history.',
      confirmLabel: 'Delete File',
      danger: true,
    });
    if (!ok) return;
  }
  try {
    await engine.deleteFile(gistId, filename);
    useTabs.getState().close(fileTabKey(gistId, filename));
    useTabs.getState().close(markdownTabKey(gistId, filename));
  } catch (error) {
    fail(error);
  }
}

export async function editDescription(gistId: string): Promise<void> {
  const gist = await db.gists.get(gistId);
  if (!gist) return;
  const edited = await dialogs.describe({
    ...splitDescription(gist.description),
    folders: folderPaths(await db.gists.toArray()),
  });
  if (edited === null) return;
  const description = composeDescription(edited.folder, edited.text);
  if (description === gist.description) return;
  try {
    await engine.setDescription(gistId, description);
  } catch (error) {
    fail(error);
  }
}

const folderName = (folders: string[]) => (folders.length ? folders.join('/') : 'the top level');

/** Moves a gist into a folder (drag and drop, or "Move to Folder…"), with Undo. */
export async function moveGist(gistId: string, folders: string[]): Promise<void> {
  try {
    const previous = await engine.moveGist(gistId, folders);
    if (previous === null) return;
    toast.success(`Moved “${await gistTitle(gistId)}” to ${folderName(folders)}.`, {
      label: 'Undo',
      run: () => void engine.moveGist(gistId, previous).catch(fail),
    });
  } catch (error) {
    fail(error);
  }
}

export async function moveToFolder(gistId: string): Promise<void> {
  const gist = await db.gists.get(gistId);
  if (!gist) return;
  const suggestions = folderPaths(await db.gists.toArray());
  const path = await dialogs.prompt({
    title: 'Move to Folder',
    label: 'Folder path (empty for the top level)',
    initial: gist.parsed.folders.join('/'),
    confirmLabel: 'Move',
    suggestions,
  });
  if (path === null) return;
  await moveGist(gistId, sanitizeFolders(path));
}

export async function duplicateGist(gistId: string, isPublic: boolean): Promise<void> {
  const title = await gistTitle(gistId);
  const ok = await dialogs.confirm({
    title: `Duplicate as ${isPublic ? 'public' : 'secret'}?`,
    message: `Creates a new ${isPublic ? 'public' : 'secret'} gist with the files of “${title}” as you see them now, including unsaved changes. Revision history is not copied. ${
      isPublic
        ? 'Public: visible to everyone and searchable.'
        : 'Secret: anyone with the link can view. Not private.'
    }`,
    confirmLabel: 'Duplicate',
    danger: false,
    ...(isPublic
      ? {
          acknowledge:
            'I understand the copy will be visible to everyone and indexed by search engines.',
        }
      : {}),
  });
  if (!ok) return;
  await flushEditors();
  const attempt = async (): Promise<void> => {
    try {
      const { id, skipped } = await engine.duplicateGist(gistId, isPublic);
      const first = (await db.gists.get(id))?.files[0]?.filename;
      if (first !== undefined) openFile(id, first);
      toast.success(
        skipped.length
          ? `Duplicated. Not copied (binary or empty): ${skipped.join(', ')}.`
          : 'Duplicated as a new gist.',
      );
    } catch (error) {
      if (error instanceof SecretsFoundError) {
        if (await acceptSecrets(gistId, error)) await attempt();
        return;
      }
      fail(error);
    }
  };
  await attempt();
}

export async function deleteGist(gistId: string): Promise<void> {
  const gist = await db.gists.get(gistId);
  if (!gist) return;
  const title = await gistTitle(gistId);
  const ok = await dialogs.confirm({
    title: `Delete “${title}”?`,
    message: gist.localOnly
      ? 'This gist only exists in this browser. Deleting it removes it and its unsaved files.'
      : 'Deleting a gist on GitHub is permanent: its files and its entire revision history are removed. This cannot be undone.',
    confirmLabel: 'Delete Gist',
    danger: true,
  });
  if (!ok) return;
  try {
    await engine.deleteGist(gistId);
    toast.info(`Deleted “${title}”.`);
  } catch (error) {
    fail(error);
  }
}

export async function toggleStar(gist: GistRecord): Promise<void> {
  try {
    await engine.setStarred(gist.id, !gist.starred);
  } catch (error) {
    fail(error);
  }
}

async function copy(text: string, what: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    toast.info(`${what} copied.`);
  } catch {
    toast.error(`Could not copy the ${what.toLowerCase()}. Your browser blocked clipboard access.`);
  }
}

export function copyLink(gist: GistRecord): Promise<void> {
  if (!gist.htmlUrl) {
    toast.info('Save the gist to GitHub first; it has no link yet.');
    return Promise.resolve();
  }
  return copy(gist.htmlUrl, 'Link');
}

export async function copyRawUrl(gistId: string, filename: string): Promise<void> {
  const file = await db.files.get([gistId, filename]);
  if (!file) {
    toast.info('Save the file to GitHub first; it has no raw URL yet.');
    return;
  }
  await copy(file.rawUrl, 'Raw URL');
}

export function openOnGitHub(gist: GistRecord): void {
  if (gist.htmlUrl) window.open(gist.htmlUrl, '_blank', 'noopener,noreferrer');
  else toast.info('Save the gist to GitHub first.');
}

export async function refreshFromGitHub(): Promise<void> {
  await engine.syncList({ full: true, priority: PRIORITY.USER });
  void engine.hydrate().catch(fail);
}
