import { ExplorerView } from '@/features/explorer/ExplorerView';
import { useWorkbenchStore, type ViewId } from '@/stores/workbench';

const TITLES: Record<ViewId, string> = {
  explorer: 'Explorer',
  search: 'Search',
  favorites: 'Favorites',
};

export function SideBar() {
  const activeView = useWorkbenchStore((s) => s.activeView);
  return (
    <aside
      aria-label={TITLES[activeView]}
      className="flex h-full flex-col bg-sidebar text-sidebar-fg"
    >
      <h2 className="flex h-[35px] shrink-0 items-center px-5 text-[11px] font-normal tracking-wide uppercase">
        {TITLES[activeView]}
      </h2>
      <div className="min-h-0 flex-1">
        {activeView === 'explorer' && <ExplorerView />}
        {activeView === 'favorites' && <ExplorerView starredOnly />}
        {activeView === 'search' && (
          <p className="px-5 py-2 text-muted">
            Full-text search across all your gists arrives in Phase 2.
          </p>
        )}
      </div>
    </aside>
  );
}
