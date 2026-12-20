/**
 * Pure tree model for the explorer: virtual folders (from the description convention), then
 * gists, then files. `flattenTree` produces the visible rows for the virtualized ARIA tree.
 */
import { displayTitle } from '@snipspaces/shared/description';
import type { DraftRecord, GistRecord } from '@/lib/db/schema';
import type { SortOrder } from '@/lib/sort-order';

export interface FolderNode {
  kind: 'folder';
  key: string;
  name: string;
  path: string[];
  children: TreeNode[];
}

export interface GistNode {
  kind: 'gist';
  key: string;
  gist: GistRecord;
  title: string;
  dirty: boolean;
  children: FileNode[];
}

export interface FileNode {
  kind: 'file';
  key: string;
  gistId: string;
  filename: string;
  isNew: boolean;
  dirty: boolean;
  children?: undefined;
}

export type TreeNode = FolderNode | GistNode | FileNode;

export interface TreeRow {
  node: TreeNode;
  level: number;
  /** 1-based position among siblings and sibling count (aria-posinset / aria-setsize). */
  posInSet: number;
  setSize: number;
  parentKey: string | null;
  expanded: boolean | undefined;
}

export const folderKey = (path: string[]) => `folder:${path.join('/')}`;
export const gistKey = (id: string) => `gist:${id}`;
export const fileKey = (gistId: string, filename: string) => `file:${gistId}/${filename}`;

export interface BuildOptions {
  sort: SortOrder;
  /** Fuzzy filter over title, folders, tags and filenames. Empty = no filter. */
  filter: string;
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/** Newest first by date, or by title. The id settles ties, so the order never shifts by itself. */
function compareGists(a: GistNode, b: GistNode, order: SortOrder): number {
  const difference =
    order === 'name'
      ? collator.compare(a.title, b.title)
      : order === 'updated'
        ? b.gist.updatedAt.localeCompare(a.gist.updatedAt)
        : b.gist.createdAt.localeCompare(a.gist.createdAt);
  return difference || a.gist.id.localeCompare(b.gist.id);
}

/** Subsequence match, case-insensitive ("ngcf" matches "nginx.conf"). */
export function fuzzyMatch(query: string, text: string): boolean {
  const q = query.toLowerCase().replace(/\s+/g, '');
  if (!q) return true;
  const t = text.toLowerCase();
  let i = 0;
  for (const ch of t) {
    if (ch === q[i]) i += 1;
    if (i === q.length) return true;
  }
  return false;
}

export function buildTree(
  gists: GistRecord[],
  drafts: DraftRecord[],
  options: BuildOptions,
): TreeNode[] {
  const draftsByGist = new Map<string, DraftRecord[]>();
  for (const draft of drafts) {
    const list = draftsByGist.get(draft.gistId) ?? [];
    list.push(draft);
    draftsByGist.set(draft.gistId, list);
  }
  const filter = options.filter.trim();

  const root: FolderNode = { kind: 'folder', key: 'root', name: '', path: [], children: [] };
  const folders = new Map<string, FolderNode>([['', root]]);
  const folderFor = (path: string[]): FolderNode => {
    const id = path.join('/');
    const existing = folders.get(id);
    if (existing) return existing;
    const parent = folderFor(path.slice(0, -1));
    const node: FolderNode = {
      kind: 'folder',
      key: folderKey(path),
      name: path.at(-1) ?? '',
      path,
      children: [],
    };
    parent.children.push(node);
    folders.set(id, node);
    return node;
  };

  for (const gist of gists) {
    const gistDrafts = draftsByGist.get(gist.id) ?? [];
    const names = gist.files.map((f) => f.filename);
    const newNames = gistDrafts
      .filter((d) => d.isNew && !names.includes(d.filename))
      .map((d) => d.filename);
    const allNames = [...names, ...newNames];
    const title = displayTitle(gist.parsed, allNames, gist.id);
    if (filter) {
      const haystacks = [
        title,
        gist.parsed.folders.join('/'),
        ...gist.parsed.tags.map((t) => `#${t}`),
        ...allNames,
      ];
      if (!haystacks.some((h) => fuzzyMatch(filter, h))) continue;
    }
    const dirtyNames = new Set(gistDrafts.map((d) => d.filename));
    const children: FileNode[] = allNames
      .map((filename) => ({
        kind: 'file' as const,
        key: fileKey(gist.id, filename),
        gistId: gist.id,
        filename,
        isNew: newNames.includes(filename),
        dirty: dirtyNames.has(filename),
      }))
      .sort((a, b) => collator.compare(a.filename, b.filename));
    folderFor(gist.parsed.folders).children.push({
      kind: 'gist',
      key: gistKey(gist.id),
      gist,
      title,
      dirty: gistDrafts.length > 0,
      children,
    });
  }

  const sortChildren = (node: FolderNode) => {
    node.children.sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === 'folder' ? -1 : 1;
      if (a.kind === 'folder' && b.kind === 'folder') return collator.compare(a.name, b.name);
      if (a.kind === 'gist' && b.kind === 'gist') return compareGists(a, b, options.sort);
      return 0;
    });
    node.children.forEach((child) => {
      if (child.kind === 'folder') sortChildren(child);
    });
  };
  sortChildren(root);
  return root.children;
}

/** Visible rows in display order. With a filter active, everything that matched is expanded. */
export function flattenTree(
  nodes: TreeNode[],
  expanded: ReadonlySet<string>,
  expandAll = false,
): TreeRow[] {
  const rows: TreeRow[] = [];
  const walk = (list: TreeNode[], level: number, parentKey: string | null) => {
    list.forEach((node, index) => {
      const hasChildren = node.kind !== 'file';
      const isExpanded = hasChildren ? expandAll || expanded.has(node.key) : undefined;
      rows.push({
        node,
        level,
        posInSet: index + 1,
        setSize: list.length,
        parentKey,
        expanded: isExpanded,
      });
      if (isExpanded && node.children) walk(node.children, level + 1, node.key);
    });
  };
  walk(nodes, 1, null);
  return rows;
}

/** Keys of the folders and gist containing a node (used by "Reveal in Explorer"). */
export function ancestorKeys(gist: GistRecord): string[] {
  const keys: string[] = [];
  for (let i = 1; i <= gist.parsed.folders.length; i++)
    keys.push(folderKey(gist.parsed.folders.slice(0, i)));
  keys.push(gistKey(gist.id));
  return keys;
}

/** The keys of the folders and gist around a row, outermost first; null if the tree lacks it. */
export function revealPath(nodes: readonly TreeNode[], key: string): string[] | null {
  for (const node of nodes) {
    if (node.key === key) return [];
    if (node.kind === 'file') continue;
    const inside = revealPath(node.children, key);
    if (inside) return [node.key, ...inside];
  }
  return null;
}

export function rowLabel(node: TreeNode): string {
  if (node.kind === 'folder') return node.name;
  if (node.kind === 'gist') return node.title;
  return node.filename;
}
