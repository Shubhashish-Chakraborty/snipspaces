/**
 * User actions: everything a click, menu item or shortcut can do. Each wraps the sync engine with
 * the dialogs, toasts and tab updates it needs, and turns every failure into actionable text.
 */
import { displayTitle } from '@snipspaces/shared/description';
import { AuthRequiredError, NetworkError } from '@/lib/api/http';
import { db, type GistRecord } from '@/lib/db/schema';
import { describeEngineError, validateFilename } from '@/lib/sync/engine';
import { ConflictError, GistDeletedError } from '@/lib/sync/errors';
import { PRIORITY } from '@/lib/sync/governor';
import { engine } from '@/lib/sync/instance';
import { dialogs } from '@/stores/dialogs';
import { useSettingsStore } from '@/stores/settings';
import { parseFileTabKey, useTabs } from '@/stores/tabs';
import { toast } from '@/stores/toasts';
import { flushEditors } from './editor/draft-flush';

function fail(error: unknown): void {
  if (error instanceof AuthRequiredError || error instanceof NetworkError)
    engine.reportError(error);
  toast.error(describeEngineError(error));
}

async function gistTitle(gistId: string): Promise<string> {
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

export function activeFile(): { gistId: string; filename: string } | null {
  const { activeKey } = useTabs.getState();
  return activeKey ? parseFileTabKey(activeKey) : null;
}

export async function newGist(): Promise<void> {
  const input = await dialogs.createGist();
  if (!input) return;
  try {
    const id = await engine.createLocalGist(input);
    useTabs.getState().openFile(id, input.filename);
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
    useTabs.getState().openFile(gistId, name);
  } catch (error) {
    fail(error);
  }
}

export async function saveGist(gistId: string, force = false): Promise<void> {
  await flushEditors();
  try {
    const result = await engine.saveGist(gistId, { force });
    if (result === 'unchanged') return;
    if (typeof result === 'object') toast.success('Gist created on GitHub.');
    else toast.success('Saved to GitHub.');
  } catch (error) {
    if (error instanceof ConflictError) {
      const choice = await dialogs.conflict({ gistTitle: await gistTitle(gistId) });
      if (choice === 'overwrite') await saveGist(gistId, true);
      if (choice === 'discard') {
        await engine.discardDrafts(gistId);
        toast.info('Your changes were discarded; you now see the version from GitHub.');
      }
      return;
    }
    if (error instanceof GistDeletedError) {
      toast.error(error.message, {
        label: 'Keep as local draft',
        run: () => void keepAsLocalDraft(gistId),
      });
      return;
    }
    fail(error);
  }
}

export async function saveActive(): Promise<void> {
  const active = activeFile();
  if (active) await saveGist(active.gistId);
}

export async function saveAll(): Promise<void> {
  await flushEditors();
  const ids = [...new Set((await db.drafts.toArray()).map((d) => d.gistId))];
  for (const id of ids) await saveGist(id);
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
    useTabs.getState().close(`file:${gistId}/${filename}`);
  } catch (error) {
    fail(error);
  }
}

export async function editDescription(gistId: string): Promise<void> {
  const gist = await db.gists.get(gistId);
  if (!gist) return;
  const description = await dialogs.prompt({
    title: 'Edit Description',
    label: 'Description (Folder/Sub/Title - notes #tags)',
    initial: gist.description,
    confirmLabel: 'Save',
  });
  if (description === null) return;
  try {
    await engine.setDescription(gistId, description.trim());
  } catch (error) {
    fail(error);
  }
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
