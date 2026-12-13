import { useLiveQuery } from 'dexie-react-hooks';
import { refreshFromGitHub } from '@/features/actions';
import { db } from '@/lib/db/schema';
import { useSyncStatus } from '@/lib/sync/status';
import { useEditorStatus } from '@/stores/editor-status';
import { useSettingsStore } from '@/stores/settings';
import { usePalette } from '@/stores/palette';
import { useTabs } from '@/stores/tabs';
import { Codicon } from '../ui/Codicon';
import { Tooltip } from '../ui/Tooltip';
import { visibilityOf } from '../ui/visibility';

const item = 'flex h-full items-center gap-1 px-2 whitespace-nowrap';
const fmt = new Intl.NumberFormat('en-US');

function SyncItem() {
  const { phase, hydration, rate, saving, lastSyncedAt } = useSyncStatus();
  let icon = 'check';
  let text = 'Synced';
  if (saving.length > 0) [icon, text] = ['sync', 'Saving…'];
  else if (rate?.state === 'exhausted' || rate?.state === 'secondary')
    [icon, text] = ['watch', 'Rate limited'];
  else if (phase === 'offline') [icon, text] = ['cloud-offline', 'Offline'];
  else if (phase === 'syncing') [icon, text] = ['sync', 'Syncing…'];
  else if (phase === 'error') [icon, text] = ['error', 'Sync error'];
  else if (phase === 'idle') [icon, text] = ['cloud', 'Starting…'];
  const indexing = hydration.total > 0 && hydration.done < hydration.total;
  const tooltip = `${lastSyncedAt ? `Last synced ${new Date(lastSyncedAt).toLocaleTimeString()}` : 'Not synced yet'}. Click to refresh from GitHub.`;
  return (
    <>
      <Tooltip content={tooltip} side="top">
        <button
          type="button"
          className={`${item} hover:bg-statusbar-hover`}
          data-testid="sync-status"
          onClick={() => void refreshFromGitHub()}
        >
          <Codicon
            name={icon}
            className={icon === 'sync' ? 'animate-spin motion-reduce:animate-none' : ''}
          />
          {text}
        </button>
      </Tooltip>
      {indexing && (
        <span className={item}>
          Indexing {fmt.format(hydration.done)}/{fmt.format(hydration.total)}
        </span>
      )}
    </>
  );
}

function VisibilityItem() {
  const gistId = useTabs((s) => s.tabs.find((t) => t.key === s.activeKey)?.gistId);
  const gist = useLiveQuery(
    async () => (gistId ? ((await db.gists.get(gistId)) ?? null) : null),
    [gistId],
  );
  if (!gist) return null;
  if (gist.localOnly) {
    return (
      <span className={item}>
        <Codicon name="circle-large-outline" /> Not on GitHub yet
      </span>
    );
  }
  const visibility = visibilityOf(gist.public);
  return (
    <Tooltip content={visibility.description} side="top">
      <button type="button" className={item} aria-label={visibility.description}>
        <Codicon name={visibility.icon} />
        {visibility.label}
      </button>
    </Tooltip>
  );
}

function ApiUsageItem() {
  const rate = useSyncStatus((s) => s.rate);
  const show = useSettingsStore((s) => s.settings.showApiUsage);
  if (!show || rate?.remaining == null || rate.limit == null) return null;
  const reset = rate.resetAt ? new Date(rate.resetAt).toLocaleTimeString() : 'unknown';
  return (
    <Tooltip
      content={`GitHub API quota resets at ${reset}. Revalidation uses free 304 responses.`}
      side="top"
    >
      <button
        type="button"
        className={`${item} ${rate.state === 'low' ? 'font-semibold' : ''}`}
        data-testid="api-usage"
      >
        API {fmt.format(rate.remaining)}/{fmt.format(rate.limit)}
      </button>
    </Tooltip>
  );
}

export function StatusBar() {
  const activeKey = useTabs((s) => s.activeKey);
  const editor = useEditorStatus();
  const fileOpen = activeKey?.startsWith('file:') && editor.languageName !== null;
  return (
    <footer
      aria-label="Status bar"
      className="flex h-[22px] shrink-0 items-center justify-between bg-statusbar text-xs text-statusbar-fg"
    >
      <div className="flex h-full min-w-0 items-center">
        <SyncItem />
        <VisibilityItem />
      </div>
      <div className="flex h-full items-center">
        {fileOpen && (
          <>
            <span className={item}>
              Ln {editor.line}, Col {editor.column}
            </span>
            <span className={item}>
              {editor.insertSpaces ? 'Spaces' : 'Tab Size'}: {editor.tabSize}
            </span>
            <button
              type="button"
              className={`${item} hover:bg-statusbar-hover`}
              aria-label={`Language mode: ${editor.languageName ?? ''}. Change language mode`}
              onClick={() => usePalette.getState().open('languages')}
            >
              {editor.languageName}
            </button>
          </>
        )}
        <ApiUsageItem />
        <span className={item}>
          <Codicon name="bell" label="No notifications" />
        </span>
      </div>
    </footer>
  );
}
