import { PlaceholderExplorer } from '@/features/explorer/PlaceholderExplorer';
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
      {/* Focusable so keyboard users can scroll it (WCAG 2.1.1, axe scrollable-region-focusable). */}
      <div
        role="region"
        aria-label={`${TITLES[activeView]} content`}
        tabIndex={0}
        className="min-h-0 flex-1 overflow-auto"
      >
        {activeView === 'explorer' && <PlaceholderExplorer />}
        {activeView === 'search' && (
          <p className="px-5 py-2 text-muted">Search across all your gists arrives in Phase 2.</p>
        )}
        {activeView === 'favorites' && (
          <p className="px-5 py-2 text-muted">Starred gists appear here in Phase 1.</p>
        )}
      </div>
    </aside>
  );
}
