/**
 * Signing out also removes this browser's copy of the account (gists, drafts, history, open tabs),
 * after a warning when something is not on GitHub yet. Other open tabs follow.
 */
import { displayTitle } from '@snipspaces/shared/description';
import { useExplorer } from '@/features/explorer/explorer-store';
import { db } from '@/lib/db/schema';
import { engine } from '@/lib/sync/instance';
import { dialogs } from '@/stores/dialogs';
import { useSessionStore } from '@/stores/session';
import { useTabs } from '@/stores/tabs';
import { cancelAutosaves } from './editor/autosave';
import { flushEditors } from './editor/draft-flush';

const CHANNEL = 'snipspaces.session';
/** A tab's own listener hears what it sends on another channel object: this tells them apart. */
const THIS_TAB = crypto.randomUUID();
/** How many unsaved files the warning names. */
const NAMED = 8;

async function unsavedFiles(): Promise<string[]> {
  const gists = new Map((await db.gists.toArray()).map((g) => [g.id, g]));
  return (await db.drafts.toArray())
    .map((draft) => {
      const gist = gists.get(draft.gistId);
      if (!gist) return draft.filename;
      const names = gist.files.map((f) => f.filename);
      return `${draft.filename} (${displayTitle(gist.parsed, names, gist.id)})`;
    })
    .sort();
}

/** Stops everything that reads or writes the cache, without touching it. */
async function stopUsingCache(): Promise<void> {
  engine.stop();
  cancelAutosaves();
  useTabs.getState().reset();
  useExplorer.getState().forget();
  // Let the workbench unmount (its editors write on the way out) before the database goes.
  await new Promise((resolve) => setTimeout(resolve, 0));
}

export async function signOut(options: { revoke?: boolean } = {}): Promise<void> {
  await flushEditors(); // the last keystrokes count as unsaved too
  const unsaved = await unsavedFiles();
  if (unsaved.length > 0) {
    const more = unsaved.length - NAMED;
    const confirmed = await dialogs.confirm({
      title: 'Sign out with unsaved changes?',
      message: 'These changes are only in this browser, not on GitHub. Signing out deletes them.',
      details: more > 0 ? [...unsaved.slice(0, NAMED), `and ${more} more`] : unsaved,
      confirmLabel: 'Sign Out and Delete',
      danger: true,
    });
    if (!confirmed) return;
  }
  await useSessionStore.getState().signOut(options);
  if (useSessionStore.getState().state.status !== 'anonymous') return; // signing out failed

  const channel = new BroadcastChannel(CHANNEL);
  channel.postMessage(THIS_TAB);
  channel.close();
  await stopUsingCache();
  // Deleting also closes it for good, so a request still under way cannot write it back.
  await db.delete();
}

/** Another tab signed out: show that here too and let go of the database it is deleting. */
export function followSignOutFromOtherTabs(): () => void {
  const channel = new BroadcastChannel(CHANNEL);
  channel.onmessage = (event: MessageEvent<unknown>) => {
    if (event.data === THIS_TAB) return;
    useSessionStore.setState({
      state: { status: 'anonymous', notice: 'Signed out in another tab.' },
    });
    void stopUsingCache().then(() => {
      db.close({ disableAutoOpen: true });
    });
  };
  return () => {
    channel.close();
  };
}
