/**
 * Virtualized ARIA treeview of virtual folders, gists and files.
 * Keyboard: ↑/↓, ←/→ (collapse/parent, expand/first child), Home/End, Enter (open pinned / toggle),
 * Space (preview), type-ahead, F2 (rename), Delete. Focus stays on the tree; the active row is
 * announced with aria-activedescendant (rows outside the viewport are not rendered).
 * Gists can be dragged onto folders; keyboard users use "Move to Folder…".
 */
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  pointerWithin,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
} from '@dnd-kit/core';
import { useVirtualizer } from '@tanstack/react-virtual';
import { ContextMenu } from 'radix-ui';
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
  type ComponentPropsWithRef,
  type KeyboardEvent,
  type MouseEvent,
  type RefObject,
} from 'react';
import { Codicon } from '@/components/ui/Codicon';
import { FileIcon } from '@/components/ui/FileIcon';
import { visibilityOf } from '@/components/ui/visibility';
import * as actions from '@/features/actions';
import { keys } from '@/features/shortcut-keys';
import { isMarkdownFile } from '@/lib/markdown';
import {
  fileKey,
  flattenTree,
  gistKey,
  revealPath,
  rowLabel,
  type TreeNode,
  type TreeRow,
} from './tree-model';
import { useExplorer } from './explorer-store';
import { markdownTabKey, useTabs } from '@/stores/tabs';

const ROW_HEIGHT = 22;
const INDENT = 8;

const menuContent = 'z-50 min-w-52 border border-menu-border bg-menu py-1 text-menu-fg shadow-md';
const menuItem =
  'flex h-6 cursor-default items-center px-6 outline-none select-none data-highlighted:bg-menu-selection data-highlighted:text-list-active-fg data-disabled:opacity-50';
const separator = 'my-1 h-px bg-menu-border';

interface GistTreeProps {
  nodes: TreeNode[];
  label: string;
  /** Expand every node (filter active). */
  expandAll: boolean;
  emptyMessage: string;
}

export function GistTree({ nodes, label, expandAll, emptyMessage }: GistTreeProps) {
  const { expanded, selected, setExpanded, select } = useExplorer();
  const activeTabKey = useTabs((s) => s.activeKey);
  const rows = useMemo(() => flattenTree(nodes, expanded, expandAll), [nodes, expanded, expandAll]);
  const scrollRef = useRef<HTMLDivElement>(null);
  const treeId = useId();
  const [menuRow, setMenuRow] = useState<TreeRow | null>(null);
  const typeahead = useRef({ text: '', at: 0 });

  // TanStack Virtual returns unmemoizable functions; harmless here (no React Compiler in use).
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 12,
  });

  const selectedIndex = rows.findIndex((r) => r.node.key === selected);
  const focusIndex = selectedIndex === -1 ? 0 : selectedIndex;
  const rowId = (key: string) => `${treeId}-${encodeURIComponent(key)}`;

  // Follow the editor: whenever a tab is opened or switched to, show its file (its gist for a
  // conflict view). The keyboard stays where it is. A row hidden by the filter waits for it.
  const activeTab = useTabs((s) => s.tabs.find((t) => t.key === s.activeKey));
  const activations = useTabs((s) => s.activations);
  const reveal = useExplorer((s) => s.reveal);
  const revealed = useExplorer((s) => s.revealed);
  useEffect(() => {
    if (activeTab?.gistId === undefined) return;
    const token = `${activeTab.key}#${activations}`;
    if (token === revealed) return;
    const key =
      activeTab.filename === undefined
        ? gistKey(activeTab.gistId)
        : fileKey(activeTab.gistId, activeTab.filename);
    const ancestors = revealPath(nodes, key);
    if (ancestors) reveal(token, key, ancestors);
  }, [activeTab, activations, revealed, nodes, reveal]);

  useEffect(() => {
    if (selectedIndex !== -1) virtualizer.scrollToIndex(selectedIndex, { align: 'auto' });
  }, [selectedIndex, revealed, virtualizer]);

  // Dragging a gist: any row stands for a folder (a gist or file row means "its folder").
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const [drag, setDrag] = useState<{ title: string; over: string | null } | null>(null);
  const gistFolders = new Map(
    rows.flatMap((r) =>
      r.node.kind === 'gist' ? [[r.node.gist.id, r.node.gist.parsed.folders]] : [],
    ),
  );
  const foldersOf = (node: TreeNode): string[] =>
    node.kind === 'folder'
      ? node.path
      : node.kind === 'gist'
        ? node.gist.parsed.folders
        : (gistFolders.get(node.gistId) ?? []);
  const overFolders = (event: DragOverEvent | DragEndEvent) =>
    event.over?.data.current?.folders as string[] | undefined;

  const onDragEnd = (event: DragEndEvent) => {
    setDrag(null);
    const gistId = event.active.data.current?.gistId as string | undefined;
    const folders = overFolders(event);
    if (gistId && folders) void actions.moveGist(gistId, folders);
  };

  const activate = (row: TreeRow, preview: boolean) => {
    const { node } = row;
    select(node.key);
    if (node.kind === 'file') useTabs.getState().openFile(node.gistId, node.filename, { preview });
    else setExpanded(node.key, !row.expanded);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (rows.length === 0) return;
    const row = rows[focusIndex];
    if (!row) return;
    const move = (index: number) => {
      const target = rows[Math.max(0, Math.min(rows.length - 1, index))];
      if (target) select(target.node.key);
    };
    switch (event.key) {
      case 'ArrowDown':
        move(focusIndex + 1);
        break;
      case 'ArrowUp':
        move(focusIndex - 1);
        break;
      case 'Home':
        move(0);
        break;
      case 'End':
        move(rows.length - 1);
        break;
      case 'ArrowRight':
        if (row.expanded === false) setExpanded(row.node.key, true);
        else if (row.expanded) move(focusIndex + 1);
        break;
      case 'ArrowLeft':
        if (row.expanded) setExpanded(row.node.key, false);
        else if (row.parentKey) select(row.parentKey);
        break;
      case 'Enter':
        activate(row, false);
        break;
      case ' ':
        activate(row, true);
        break;
      case 'F2':
        if (row.node.kind === 'file') void actions.renameFile(row.node.gistId, row.node.filename);
        else if (row.node.kind === 'gist') void actions.editDescription(row.node.gist.id);
        break;
      case 'Delete':
        if (row.node.kind === 'file') void actions.deleteFile(row.node.gistId, row.node.filename);
        else if (row.node.kind === 'gist') void actions.deleteGist(row.node.gist.id);
        break;
      default: {
        if (event.key.length !== 1 || event.metaKey || event.ctrlKey || event.altKey) return;
        const now = Date.now();
        const state = typeahead.current;
        state.text =
          now - state.at > 600 ? event.key.toLowerCase() : state.text + event.key.toLowerCase();
        state.at = now;
        const ordered = [...rows.slice(focusIndex + (state.text.length === 1 ? 1 : 0)), ...rows];
        const match = ordered.find((r) => rowLabel(r.node).toLowerCase().startsWith(state.text));
        if (match) select(match.node.key);
        else return;
      }
    }
    event.preventDefault();
  };

  const onContextMenu = (event: MouseEvent<HTMLDivElement>) => {
    const target = (event.target as HTMLElement).closest<HTMLElement>('[data-row-key]');
    const key = target?.dataset.rowKey ?? selected;
    const row = rows.find((r) => r.node.key === key) ?? null;
    if (row) select(row.node.key);
    setMenuRow(row);
  };

  if (rows.length === 0) {
    return <p className="px-5 py-2 text-muted">{emptyMessage}</p>;
  }

  const activeRow = rows[focusIndex];
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={pointerWithin}
      onDragStart={(event) => {
        const data = event.active.data.current as { title?: string } | undefined;
        setDrag({ title: data?.title ?? '', over: null });
      }}
      onDragOver={(event) =>
        setDrag((d) => d && { ...d, over: overFolders(event)?.join('/') ?? null })
      }
      onDragCancel={() => setDrag(null)}
      onDragEnd={onDragEnd}
    >
      <ContextMenu.Root modal={false}>
        <ContextMenu.Trigger asChild>
          <RootDropZone
            scrollRef={scrollRef}
            active={drag !== null && drag.over === ''}
            role="tree"
            aria-label={label}
            tabIndex={0}
            aria-activedescendant={activeRow ? rowId(activeRow.node.key) : undefined}
            onKeyDown={onKeyDown}
            onContextMenu={onContextMenu}
            onFocus={() => {
              if (selected === null && rows[0]) select(rows[0].node.key);
            }}
          >
            <div className="relative w-full" style={{ height: virtualizer.getTotalSize() }}>
              {virtualizer.getVirtualItems().map((item) => {
                const row = rows[item.index];
                if (!row) return null;
                const { node } = row;
                const isFocused = item.index === focusIndex;
                const isOpen =
                  node.kind === 'file' &&
                  (activeTabKey === fileKey(node.gistId, node.filename) ||
                    activeTabKey === markdownTabKey(node.gistId, node.filename));
                return (
                  // Keyboard interaction lives on the tree element (aria-activedescendant pattern), so
                  // rows are deliberately not focusable and only need pointer handlers.
                  <Row
                    key={node.key}
                    node={node}
                    folders={foldersOf(node)}
                    id={rowId(node.key)}
                    data-row-key={node.key}
                    role="treeitem"
                    aria-level={row.level}
                    aria-posinset={row.posInSet}
                    aria-setsize={row.setSize}
                    aria-expanded={row.expanded}
                    aria-selected={isFocused}
                    className={`absolute left-0 flex w-full cursor-pointer items-center gap-1 pr-2 select-none ${
                      node.kind === 'folder' && drag?.over === node.path.join('/')
                        ? 'bg-list-active text-list-active-fg'
                        : isFocused
                          ? `${node.key === selected ? 'bg-list-selected' : 'bg-list-hover'} group-focus-within/tree:bg-list-active group-focus-within/tree:text-list-active-fg group-focus-within/tree:outline group-focus-within/tree:outline-1 group-focus-within/tree:-outline-offset-1 group-focus-within/tree:outline-focus`
                          : isOpen
                            ? 'bg-list-hover'
                            : 'hover:bg-list-hover'
                    }`}
                    style={{
                      height: ROW_HEIGHT,
                      // Not a transform: drag and drop measures rows ignoring CSS transforms.
                      top: item.start,
                      paddingLeft: (row.level - 1) * INDENT + 8,
                    }}
                    onClick={() => activate(row, true)}
                    onDoubleClick={() => {
                      if (node.kind === 'file')
                        useTabs.getState().openFile(node.gistId, node.filename, { preview: false });
                    }}
                  >
                    <TreeRowContent row={row} />
                  </Row>
                );
              })}
            </div>
          </RootDropZone>
        </ContextMenu.Trigger>
        <ContextMenu.Portal>
          <ContextMenu.Content className={menuContent}>
            {menuRow && <RowMenu row={menuRow} />}
          </ContextMenu.Content>
        </ContextMenu.Portal>
      </ContextMenu.Root>
      <DragOverlay dropAnimation={null}>
        {drag && (
          <span className="inline-block border border-focus bg-menu px-2 text-menu-fg">
            {drag.title}
          </span>
        )}
      </DragOverlay>
    </DndContext>
  );
}

/** The tree element; dropping on its empty space moves a gist to the top level. */
function RootDropZone({
  scrollRef,
  active,
  ...props
}: ComponentPropsWithRef<'div'> & {
  scrollRef: RefObject<HTMLDivElement | null>;
  active: boolean;
}) {
  const { setNodeRef } = useDroppable({ id: 'drop:root', data: { folders: [] as string[] } });
  return (
    <div
      {...props}
      ref={(element) => {
        scrollRef.current = element;
        setNodeRef(element);
      }}
      className={`group/tree h-full overflow-auto outline-none ${active ? 'bg-list-hover' : ''}`}
    />
  );
}

/** One row: gists can be dragged; every row accepts a drop into its folder. */
function Row({
  node,
  folders,
  ...props
}: ComponentPropsWithoutRef<'div'> & { node: TreeNode; folders: string[] }) {
  const draggable = useDraggable({
    id: node.key,
    disabled: node.kind !== 'gist',
    data: node.kind === 'gist' ? { gistId: node.gist.id, title: node.title } : {},
  });
  const droppable = useDroppable({ id: `drop:${node.key}`, data: { folders } });
  return (
    <div
      {...props}
      {...draggable.listeners}
      ref={(element) => {
        draggable.setNodeRef(element);
        droppable.setNodeRef(element);
      }}
    />
  );
}

function TreeRowContent({ row }: { row: TreeRow }) {
  const { node } = row;
  const twistie =
    row.expanded === undefined ? (
      <span className="w-4 shrink-0" />
    ) : (
      <Codicon name={row.expanded ? 'chevron-down' : 'chevron-right'} className="w-4 shrink-0" />
    );
  if (node.kind === 'folder') {
    return (
      <>
        {twistie}
        <Codicon name={row.expanded ? 'folder-opened' : 'folder'} className="shrink-0" />
        <span className="truncate">{node.name}</span>
      </>
    );
  }
  if (node.kind === 'gist') {
    const visibility = visibilityOf(node.gist.public);
    const updated = new Date(node.gist.updatedAt);
    return (
      <>
        {twistie}
        {node.gist.localOnly ? (
          <Codicon
            name="circle-large-outline"
            label="Not saved to GitHub yet"
            className="shrink-0"
          />
        ) : (
          <Codicon
            name={visibility.icon}
            label={visibility.description}
            className={`shrink-0 ${node.gist.public ? '' : 'text-warning'}`}
          />
        )}
        <span
          className={`truncate ${node.gist.deletedRemotely ? 'line-through' : ''}`}
          title={`${node.title}\nUpdated ${updated.toLocaleString()}`}
        >
          {node.title}
        </span>
        {node.gist.starred && (
          <Codicon name="star-full" label="Starred" className="shrink-0 text-warning" />
        )}
        <span className="ml-auto flex shrink-0 gap-1 pl-1">
          {node.gist.parsed.tags.slice(0, 3).map((tag) => (
            <span
              key={tag}
              className="rounded-sm border border-border px-1 text-[11px] leading-4 opacity-90"
            >
              #{tag}
            </span>
          ))}
          {node.dirty && (
            <span aria-label="Unsaved changes" className="text-[11px]">
              ●
            </span>
          )}
        </span>
      </>
    );
  }
  return (
    <>
      {twistie}
      <FileIcon filename={node.filename} />
      <span className={`truncate ${node.isNew ? 'italic' : ''}`}>{node.filename}</span>
      {node.dirty && (
        <span
          aria-label={node.isNew ? 'New, not saved yet' : 'Unsaved changes'}
          className="ml-auto shrink-0 text-[11px]"
        >
          {node.isNew ? 'U' : '●'}
        </span>
      )}
    </>
  );
}

function RowMenu({ row }: { row: TreeRow }) {
  const { node } = row;
  if (node.kind === 'folder') {
    return (
      <ContextMenu.Item className={menuItem} onSelect={() => void actions.newGist()}>
        New Gist…
      </ContextMenu.Item>
    );
  }
  if (node.kind === 'gist') {
    const { gist } = node;
    return (
      <>
        <ContextMenu.Item className={menuItem} onSelect={() => void actions.newFile(gist.id)}>
          New File…
        </ContextMenu.Item>
        <ContextMenu.Item
          className={menuItem}
          onSelect={() => void actions.editDescription(gist.id)}
        >
          Edit Description (Rename / Move)…
        </ContextMenu.Item>
        <ContextMenu.Item
          className={menuItem}
          disabled={!node.dirty}
          onSelect={() => void actions.saveGist(gist.id)}
        >
          Save to GitHub
        </ContextMenu.Item>
        <ContextMenu.Separator className={separator} />
        <ContextMenu.Item
          className={menuItem}
          disabled={Boolean(gist.localOnly)}
          onSelect={() => void actions.toggleStar(gist)}
        >
          {gist.starred ? 'Unstar' : 'Star'}
        </ContextMenu.Item>
        <ContextMenu.Item className={menuItem} onSelect={() => void actions.moveToFolder(gist.id)}>
          Move to Folder…
        </ContextMenu.Item>
        <ContextMenu.Item
          className={menuItem}
          onSelect={() => void actions.duplicateGist(gist.id, false)}
        >
          Duplicate as Secret…
        </ContextMenu.Item>
        <ContextMenu.Item
          className={menuItem}
          onSelect={() => void actions.duplicateGist(gist.id, true)}
        >
          Duplicate as Public…
        </ContextMenu.Item>
        <ContextMenu.Separator className={separator} />
        <ContextMenu.Item
          className={menuItem}
          disabled={!gist.htmlUrl}
          onSelect={() => void actions.copyLink(gist)}
        >
          Copy Link
        </ContextMenu.Item>
        <ContextMenu.Item
          className={menuItem}
          disabled={!gist.htmlUrl}
          onSelect={() => actions.openOnGitHub(gist)}
        >
          Open on GitHub
        </ContextMenu.Item>
        <ContextMenu.Separator className={separator} />
        <ContextMenu.Item className={menuItem} onSelect={() => void actions.deleteGist(gist.id)}>
          Delete Gist…
        </ContextMenu.Item>
      </>
    );
  }
  return (
    <>
      <ContextMenu.Item
        className={menuItem}
        onSelect={() => useTabs.getState().openFile(node.gistId, node.filename)}
      >
        Open
      </ContextMenu.Item>
      {isMarkdownFile(node.filename) && (
        <ContextMenu.Item
          className={`group ${menuItem}`}
          onSelect={() => useTabs.getState().openMarkdown(node.gistId, node.filename)}
        >
          Open Markdown Preview
          <kbd className="ml-auto pl-6 font-mono text-xs text-muted group-data-highlighted:text-list-active-fg">
            {keys.preview}
          </kbd>
        </ContextMenu.Item>
      )}
      <ContextMenu.Item
        className={menuItem}
        onSelect={() => void actions.renameFile(node.gistId, node.filename)}
      >
        Rename…
      </ContextMenu.Item>
      <ContextMenu.Item
        className={menuItem}
        disabled={node.isNew}
        onSelect={() => void actions.copyRawUrl(node.gistId, node.filename)}
      >
        Copy Raw URL
      </ContextMenu.Item>
      <ContextMenu.Separator className={separator} />
      <ContextMenu.Item
        className={menuItem}
        onSelect={() => void actions.deleteFile(node.gistId, node.filename)}
      >
        Delete File…
      </ContextMenu.Item>
    </>
  );
}
