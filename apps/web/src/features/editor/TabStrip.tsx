/**
 * Editor tabs: preview (italic) vs pinned, dirty dot, close on click / middle-click / Delete / Alt+W,
 * drag to reorder, context menu, roving focus with ←/→.
 */
import {
  closestCenter,
  DndContext,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import { horizontalListSortingStrategy, SortableContext, useSortable } from '@dnd-kit/sortable';
import { CSS as DndCSS } from '@dnd-kit/utilities';
import { displayTitle } from '@snipspaces/shared/description';
import { useLiveQuery } from 'dexie-react-hooks';
import { ContextMenu } from 'radix-ui';
import { useRef, type KeyboardEvent } from 'react';
import { Codicon } from '@/components/ui/Codicon';
import { FileIcon } from '@/components/ui/FileIcon';
import { versionLabel } from '@/features/diff/version-label';
import { ancestorKeys, fileKey } from '@/features/explorer/tree-model';
import { useExplorer } from '@/features/explorer/explorer-store';
import { db } from '@/lib/db/schema';
import { toast } from '@/stores/toasts';
import { useTabs, type Tab } from '@/stores/tabs';
import { useWorkbenchStore } from '@/stores/workbench';

const menuContent = 'z-50 min-w-48 border border-menu-border bg-menu py-1 text-menu-fg shadow-md';
const menuItem =
  'flex h-6 cursor-default items-center px-6 outline-none select-none data-highlighted:bg-menu-selection data-highlighted:text-list-active-fg';

async function revealInExplorer(tab: Tab): Promise<void> {
  if (!tab.gistId || !tab.filename) return;
  const gist = await db.gists.get(tab.gistId);
  if (!gist) return;
  useWorkbenchStore.setState({ activeView: 'explorer', sidebarVisible: true });
  const explorer = useExplorer.getState();
  explorer.setFilter('');
  explorer.expandMany(ancestorKeys(gist));
  explorer.select(fileKey(tab.gistId, tab.filename));
}

async function copyPath(tab: Tab): Promise<void> {
  if (!tab.gistId || !tab.filename) return;
  const gist = await db.gists.get(tab.gistId);
  const title = gist
    ? displayTitle(
        gist.parsed,
        gist.files.map((f) => f.filename),
        gist.id,
      )
    : tab.gistId;
  const path = [...(gist?.parsed.folders ?? []), title, tab.filename].join('/');
  try {
    await navigator.clipboard.writeText(path);
    toast.info('Path copied.');
  } catch {
    toast.error('Could not copy the path. Your browser blocked clipboard access.');
  }
}

const ICONS: Record<Tab['kind'], string> = {
  settings: 'settings-gear',
  welcome: 'info',
  file: 'file-code',
  markdown: 'open-preview',
  diff: 'git-compare',
  conflict: 'warning',
};

function tabLabel(tab: Tab): string {
  if (tab.kind === 'settings') return 'Settings';
  if (tab.kind === 'welcome') return 'Welcome';
  if (tab.kind === 'conflict') return 'Resolve conflict';
  if (tab.kind === 'markdown') return `Preview ${tab.filename ?? ''}`;
  if (tab.kind === 'diff') {
    return `${tab.filename ?? ''} (${versionLabel(tab.from ?? null)} ↔ ${versionLabel(tab.to ?? 'current')})`;
  }
  return tab.filename ?? '';
}

function TabItem({
  tab,
  active,
  dirty,
  focusNeighbour,
}: {
  tab: Tab;
  active: boolean;
  dirty: boolean;
  focusNeighbour: (offset: number) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: tab.key,
  });
  const { activate, close, pin } = useTabs.getState();

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowRight') focusNeighbour(1);
    else if (event.key === 'ArrowLeft') focusNeighbour(-1);
    else if (event.key === 'Delete') close(tab.key);
    else if (event.key === 'Enter' || event.key === ' ') activate(tab.key);
    else return;
    event.preventDefault();
  };

  return (
    <ContextMenu.Root modal={false}>
      <ContextMenu.Trigger asChild>
        <div
          ref={setNodeRef}
          {...attributes}
          {...listeners}
          role="tab"
          aria-selected={active}
          aria-label={`${tabLabel(tab)}${dirty ? ', unsaved changes' : ''}${tab.preview ? ', preview' : ''}`}
          tabIndex={active ? 0 : -1}
          data-tab-key={tab.key}
          title={tabLabel(tab)}
          onClick={() => activate(tab.key)}
          onDoubleClick={() => pin(tab.key)}
          onAuxClick={(event) => {
            if (event.button === 1) {
              event.preventDefault();
              close(tab.key);
            }
          }}
          onKeyDown={onKeyDown}
          style={{
            transform: DndCSS.Translate.toString(transform),
            transition,
            zIndex: isDragging ? 1 : undefined,
          }}
          className={`group flex h-full shrink-0 cursor-pointer items-center gap-1.5 border-r border-border pr-1 pl-3 select-none ${
            active
              ? 'bg-tab-active text-tab-active-fg'
              : 'bg-tab text-tab-fg hover:text-tab-active-fg'
          } ${tab.preview ? 'italic' : ''}`}
        >
          {tab.kind === 'file' && tab.filename !== undefined ? (
            <FileIcon filename={tab.filename} />
          ) : (
            <Codicon name={ICONS[tab.kind]} className="text-link" />
          )}
          <span className="max-w-48 truncate">{tabLabel(tab)}</span>
          {/* Mouse-only control (aria-hidden); keyboard users close with Delete or Alt+W. */}
          <span
            aria-hidden="true"
            data-testid="tab-close"
            className="flex h-5 w-5 items-center justify-center rounded-sm hover:bg-list-hover"
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation();
              close(tab.key);
            }}
          >
            {dirty ? <span className="text-[14px] group-hover:hidden">●</span> : null}
            <Codicon
              name="close"
              className={
                dirty
                  ? 'hidden group-hover:inline-block'
                  : active
                    ? ''
                    : 'invisible group-hover:visible'
              }
            />
          </span>
        </div>
      </ContextMenu.Trigger>
      <ContextMenu.Portal>
        <ContextMenu.Content className={menuContent}>
          <ContextMenu.Item className={menuItem} onSelect={() => close(tab.key)}>
            Close
          </ContextMenu.Item>
          <ContextMenu.Item
            className={menuItem}
            onSelect={() => useTabs.getState().closeOthers(tab.key)}
          >
            Close Others
          </ContextMenu.Item>
          <ContextMenu.Item className={menuItem} onSelect={() => useTabs.getState().closeAll()}>
            Close All
          </ContextMenu.Item>
          {(tab.kind === 'file' || tab.kind === 'markdown') && (
            <>
              <ContextMenu.Separator className="my-1 h-px bg-menu-border" />
              <ContextMenu.Item className={menuItem} onSelect={() => void copyPath(tab)}>
                Copy Path
              </ContextMenu.Item>
              <ContextMenu.Item className={menuItem} onSelect={() => void revealInExplorer(tab)}>
                Reveal in Explorer
              </ContextMenu.Item>
            </>
          )}
        </ContextMenu.Content>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  );
}

export function TabStrip() {
  const tabs = useTabs((s) => s.tabs);
  const activeKey = useTabs((s) => s.activeKey);
  const drafts = useLiveQuery(() => db.drafts.toArray(), [], []);
  const dirty = new Set(drafts.map((d) => fileKey(d.gistId, d.filename)));
  const stripRef = useRef<HTMLDivElement>(null);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  const focusNeighbour = (offset: number) => {
    const index = tabs.findIndex((t) => t.key === activeKey);
    const next = tabs[(index + offset + tabs.length) % tabs.length];
    if (!next) return;
    useTabs.getState().activate(next.key);
    requestAnimationFrame(() =>
      stripRef.current
        ?.querySelector<HTMLElement>(`[data-tab-key="${CSS.escape(next.key)}"]`)
        ?.focus(),
    );
  };

  const onDragEnd = (event: DragEndEvent) => {
    if (event.over && event.active.id !== event.over.id) {
      useTabs.getState().move(String(event.active.id), String(event.over.id));
    }
  };

  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
      <SortableContext items={tabs.map((t) => t.key)} strategy={horizontalListSortingStrategy}>
        <div
          ref={stripRef}
          role="tablist"
          aria-label="Open editors"
          className="flex h-[35px] shrink-0 overflow-x-auto overflow-y-hidden bg-tabs [scrollbar-width:thin]"
        >
          {tabs.map((tab) => (
            <TabItem
              key={tab.key}
              tab={tab}
              active={tab.key === activeKey}
              dirty={dirty.has(tab.key)}
              focusNeighbour={focusNeighbour}
            />
          ))}
        </div>
      </SortableContext>
    </DndContext>
  );
}
