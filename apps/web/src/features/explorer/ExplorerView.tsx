import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo } from 'react';
import { Codicon } from '@/components/ui/Codicon';
import { Tooltip } from '@/components/ui/Tooltip';
import * as actions from '@/features/actions';
import { TimelineSection } from '@/features/timeline/TimelineSection';
import { db } from '@/lib/db/schema';
import { useSyncStatus } from '@/lib/sync/status';
import { useSettingsStore } from '@/stores/settings';
import { useExplorer } from './explorer-store';
import { GistTree } from './GistTree';
import { SortMenu } from './SortMenu';
import { buildTree } from './tree-model';

const headerButton =
  'flex h-[22px] w-[22px] items-center justify-center rounded-sm hover:bg-list-hover';

function TreeSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading gists" className="px-3 py-1">
      {Array.from({ length: 14 }, (_, i) => (
        <div
          key={i}
          className="my-[7px] h-2 animate-pulse bg-list-hover motion-reduce:animate-none"
          style={{ width: `${45 + ((i * 23) % 45)}%`, marginLeft: (i % 3) * 12 }}
        />
      ))}
    </div>
  );
}

export function ExplorerView({ starredOnly = false }: { starredOnly?: boolean }) {
  const gists = useLiveQuery(() => db.gists.toArray(), [], null);
  const drafts = useLiveQuery(() => db.drafts.toArray(), [], []);
  const { filter, setFilter, collapseAll } = useExplorer();
  const sort = useSettingsStore((s) => s.settings.explorerOrder);
  const phase = useSyncStatus((s) => s.phase);

  const nodes = useMemo(() => {
    if (!gists) return [];
    const visible = starredOnly ? gists.filter((g) => g.starred) : gists;
    return buildTree(visible, drafts, { sort, filter });
  }, [gists, drafts, sort, filter, starredOnly]);

  const firstLoad =
    gists === null || (gists.length === 0 && (phase === 'idle' || phase === 'syncing'));
  const emptyMessage = filter
    ? `No gists match “${filter}”.`
    : starredOnly
      ? 'No starred gists yet. Star a gist from its context menu.'
      : 'You have no gists yet. Create one with the New Gist button above.';

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-1 px-3 pb-1.5">
        <input
          type="search"
          aria-label="Filter gists"
          placeholder="Filter by title, tag or file"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          className="h-6 min-w-28 flex-1 border border-input-border bg-input px-1.5 text-input-fg outline-none placeholder:text-muted focus:border-focus"
        />
        {/* One group, so that in a narrow sidebar the buttons wrap together under the box. */}
        <div className="flex shrink-0 items-center gap-1">
          <SortMenu buttonClass={headerButton} />
          {!starredOnly && (
            <>
              <Tooltip content="New Gist (Alt+N)">
                <button
                  type="button"
                  aria-label="New Gist"
                  className={headerButton}
                  onClick={() => void actions.newGist()}
                >
                  <Codicon name="new-file" />
                </button>
              </Tooltip>
              <Tooltip content="Refresh from GitHub">
                <button
                  type="button"
                  aria-label="Refresh from GitHub"
                  className={headerButton}
                  onClick={() => void actions.refreshFromGitHub()}
                >
                  <Codicon
                    name="refresh"
                    className={phase === 'syncing' ? 'animate-spin motion-reduce:animate-none' : ''}
                  />
                </button>
              </Tooltip>
            </>
          )}
          <Tooltip content="Collapse All">
            <button
              type="button"
              aria-label="Collapse All"
              className={headerButton}
              onClick={collapseAll}
            >
              <Codicon name="collapse-all" />
            </button>
          </Tooltip>
        </div>
      </div>
      <div className="min-h-0 flex-1">
        {firstLoad ? (
          <TreeSkeleton />
        ) : (
          <GistTree
            nodes={nodes}
            label={starredOnly ? 'Starred gists' : 'Gists'}
            expandAll={filter.trim().length > 0}
            emptyMessage={emptyMessage}
          />
        )}
      </div>
      {!starredOnly && <TimelineSection />}
    </div>
  );
}
