/** Everything the command palette offers, for the gist and file currently in focus. */
import * as actions from '@/features/actions';
import { editorBridge } from '@/features/editor/editor-bridge';
import { useExplorer } from '@/features/explorer/explorer-store';
import { focusExplorer, showSearch } from '@/features/navigation';
import { keys } from '@/features/shortcut-keys';
import type { GistRecord } from '@/lib/db/schema';
import { useSyncStatus } from '@/lib/sync/status';
import { usePalette } from '@/stores/palette';
import { isMarkdownFile, usePreview } from '@/stores/preview';
import { useSessionStore } from '@/stores/session';
import { useTabs } from '@/stores/tabs';
import { useThemeStore } from '@/stores/theme';
import { toast } from '@/stores/toasts';
import { useTimeline } from '@/stores/timeline';
import { useWorkbenchStore } from '@/stores/workbench';

export interface Command {
  id: string;
  title: string;
  keys?: string;
  run: () => void;
}

export interface CommandTarget {
  gist: GistRecord | undefined;
  filename: string | undefined;
}

/** The gist a command acts on: the open tab's, else the row selected in the explorer. */
export function targetIds(): { gistId?: string; filename?: string } {
  const active = actions.activeContext();
  if (active) return active;
  const selected = useExplorer.getState().selected;
  if (selected?.startsWith('gist:')) return { gistId: selected.slice(5) };
  if (selected?.startsWith('file:')) {
    const rest = selected.slice(5);
    const slash = rest.indexOf('/');
    return { gistId: rest.slice(0, slash), filename: rest.slice(slash + 1) };
  }
  return {};
}

function showApiUsage(): void {
  const rate = useSyncStatus.getState().rate;
  if (rate?.remaining == null || rate.limit == null) {
    toast.info('API usage is not known yet. It appears after the first request to GitHub.');
    return;
  }
  const format = new Intl.NumberFormat('en-US');
  const reset = rate.resetAt ? new Date(rate.resetAt).toLocaleTimeString() : 'unknown';
  toast.info(
    `GitHub API: ${format.format(rate.remaining)} of ${format.format(rate.limit)} requests left. Resets at ${reset}.`,
  );
}

export function buildCommands({ gist, filename }: CommandTarget): Command[] {
  const { activeKey, tabs } = useTabs.getState();
  const tab = tabs.find((t) => t.key === activeKey);
  const editor = editorBridge.current();
  const signOut = useSessionStore.getState().signOut;
  const list: (Command | false)[] = [
    { id: 'gist.new', title: 'New Gist', keys: keys.newGist, run: () => void actions.newGist() },
    gist !== undefined && {
      id: 'gist.newFile',
      title: 'New File in Gist…',
      run: () => void actions.newFile(gist.id),
    },
    gist !== undefined && {
      id: 'gist.save',
      title: 'Save to GitHub',
      keys: keys.save,
      run: () => void actions.saveActive(),
    },
    { id: 'file.saveAll', title: 'Save All', run: () => void actions.saveAll() },
    activeKey !== null && {
      id: 'tab.close',
      title: 'Close Tab',
      keys: keys.closeTab,
      run: () => useTabs.getState().close(activeKey),
    },
    {
      id: 'view.sidebar',
      title: 'Toggle Side Bar',
      keys: keys.toggleSidebar,
      run: () => {
        const { sidebarVisible, setSidebarVisible } = useWorkbenchStore.getState();
        setSidebarVisible(!sidebarVisible);
      },
    },
    { id: 'view.explorer', title: 'Focus Explorer', keys: keys.explorer, run: focusExplorer },
    { id: 'view.search', title: 'Search in Gists', keys: keys.search, run: showSearch },
    {
      id: 'go.file',
      title: 'Go to File…',
      keys: keys.quickOpen,
      run: () => usePalette.getState().open('files'),
    },
    editor !== null && {
      id: 'editor.line',
      title: 'Go to Line…',
      run: () => editor.goToLine(),
    },
    editor !== null && {
      id: 'editor.language',
      title: 'Change Language Mode…',
      run: () => usePalette.getState().open('languages'),
    },
    editor !== null && {
      id: 'editor.format',
      title: 'Format Document',
      run: () => editor.format(),
    },
    tab?.kind === 'file' &&
      isMarkdownFile(tab.filename ?? '') && {
        id: 'editor.preview',
        title: 'Open Preview to the Side',
        run: () => usePreview.getState().toggle(tab.key),
      },
    gist !== undefined && {
      id: 'timeline.show',
      title: 'Show Timeline',
      run: () => {
        useWorkbenchStore.setState({ activeView: 'explorer', sidebarVisible: true });
        useTimeline.getState().setExpanded(true);
      },
    },
    gist !== undefined && {
      id: 'gist.move',
      title: 'Move to Folder…',
      run: () => void actions.moveToFolder(gist.id),
    },
    gist !== undefined && {
      id: 'gist.description',
      title: 'Edit Description…',
      run: () => void actions.editDescription(gist.id),
    },
    gist !== undefined &&
      filename !== undefined && {
        id: 'file.rename',
        title: 'Rename File…',
        run: () => void actions.renameFile(gist.id, filename),
      },
    gist !== undefined &&
      filename !== undefined && {
        id: 'file.delete',
        title: 'Delete File…',
        run: () => void actions.deleteFile(gist.id, filename),
      },
    gist !== undefined && {
      id: 'gist.duplicateSecret',
      title: 'Duplicate Gist as Secret…',
      run: () => void actions.duplicateGist(gist.id, false),
    },
    gist !== undefined && {
      id: 'gist.duplicatePublic',
      title: 'Duplicate Gist as Public…',
      run: () => void actions.duplicateGist(gist.id, true),
    },
    gist !== undefined &&
      !gist.localOnly && {
        id: 'gist.star',
        title: gist.starred ? 'Unstar Gist' : 'Star Gist',
        run: () => void actions.toggleStar(gist),
      },
    gist !== undefined && {
      id: 'gist.delete',
      title: 'Delete Gist…',
      run: () => void actions.deleteGist(gist.id),
    },
    gist?.htmlUrl != null && {
      id: 'gist.copyLink',
      title: 'Copy Link',
      run: () => void actions.copyLink(gist),
    },
    gist?.htmlUrl != null && {
      id: 'gist.openOnGitHub',
      title: 'Open on GitHub',
      run: () => actions.openOnGitHub(gist),
    },
    {
      id: 'sync.refresh',
      title: 'Refresh from GitHub',
      run: () => void actions.refreshFromGitHub(),
    },
    { id: 'sync.usage', title: 'Show API Usage', run: showApiUsage },
    {
      id: 'view.theme',
      title: 'Toggle Light/Dark Theme',
      run: () => useThemeStore.getState().toggle(),
    },
    {
      id: 'view.settings',
      title: 'Open Settings',
      run: () => useTabs.getState().openSpecial('settings'),
    },
    { id: 'session.signOut', title: 'Sign Out', run: () => void signOut() },
    {
      id: 'session.revoke',
      title: 'Sign Out and Revoke Access',
      run: () => void signOut({ revoke: true }),
    },
  ];
  return list.filter((c): c is Command => c !== false);
}
