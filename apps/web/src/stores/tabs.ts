/**
 * Editor tabs. Persisted to IndexedDB (meta 'tabs') so open tabs survive a reload; drafts live in
 * their own table. Preview tabs (single click) are replaced by the next preview; editing or
 * double-clicking pins them.
 */
import { z } from 'zod';
import { create } from 'zustand';
import { db } from '@/lib/db/schema';
import { isMarkdownFile } from '@/lib/markdown';

export type SpecialTab = 'welcome' | 'settings';

export interface Tab {
  key: string;
  /** 'markdown' is the rendered preview of a Markdown file. */
  kind: 'file' | 'markdown' | 'diff' | 'conflict' | SpecialTab;
  gistId?: string;
  filename?: string;
  preview: boolean;
  /** Diff tabs: the older revision (null: the file did not exist yet). */
  from?: string | null;
  /** Diff tabs: a revision sha, or 'current' for the content as it is now (drafts included). */
  to?: string;
}

export function fileTabKey(gistId: string, filename: string): string {
  return `file:${gistId}/${filename}`;
}

export function markdownTabKey(gistId: string, filename: string): string {
  return `markdown:${gistId}/${filename}`;
}

export function diffTabKey(
  gistId: string,
  filename: string,
  from: string | null,
  to: string,
): string {
  return `diff:${gistId}/${filename}@${from ?? 'empty'}..${to}`;
}

export const conflictTabKey = (gistId: string) => `conflict:${gistId}`;

/** The tab's key after its gist or file name changed. */
function keyFor(tab: Tab): string {
  const { kind, gistId = '', filename = '' } = tab;
  if (kind === 'file') return fileTabKey(gistId, filename);
  if (kind === 'markdown') return markdownTabKey(gistId, filename);
  if (kind === 'diff') return diffTabKey(gistId, filename, tab.from ?? null, tab.to ?? 'current');
  if (kind === 'conflict') return conflictTabKey(gistId);
  return kind;
}

/** Gist ids never contain '/', so the first '/' separates id and filename. */
export function parseFileTabKey(key: string): { gistId: string; filename: string } | null {
  if (!key.startsWith('file:')) return null;
  const rest = key.slice(5);
  const slash = rest.indexOf('/');
  if (slash <= 0) return null;
  return { gistId: rest.slice(0, slash), filename: rest.slice(slash + 1) };
}

interface TabsState {
  tabs: Tab[];
  activeKey: string | null;
  /** Counts opening and switching to tabs, also the one already in front (the explorer follows). */
  activations: number;
  restored: boolean;
  openFile: (gistId: string, filename: string, options?: { preview?: boolean }) => void;
  openSpecial: (kind: SpecialTab) => void;
  openMarkdown: (gistId: string, filename: string) => void;
  openDiff: (gistId: string, filename: string, from: string | null, to: string) => void;
  openConflict: (gistId: string) => void;
  activate: (key: string) => void;
  pin: (key: string) => void;
  close: (key: string) => void;
  closeOthers: (key: string) => void;
  closeAll: () => void;
  move: (fromKey: string, toKey: string) => void;
  /** A local gist got its real id, or a gist became a local draft. */
  remapGist: (from: string, to: string) => void;
  removeGist: (gistId: string) => void;
  renameFile: (gistId: string, from: string, to: string) => void;
  restore: () => Promise<void>;
  /** Forget every tab without saving that (signing out). */
  reset: () => void;
}

/**
 * Opening a tab: focus it if it exists (a non-preview open pins it), otherwise put it next to the
 * active tab. A new preview tab replaces the current preview tab.
 */
function withTab(state: { tabs: Tab[]; activeKey: string | null }, tab: Tab) {
  const { tabs, activeKey } = state;
  if (tabs.some((t) => t.key === tab.key)) {
    return {
      tabs: tab.preview
        ? tabs
        : tabs.map((t) => (t.key === tab.key ? { ...t, preview: false } : t)),
      activeKey: tab.key,
    };
  }
  const previewIndex = tabs.findIndex((t) => t.preview);
  if (tab.preview && previewIndex !== -1) {
    return { tabs: tabs.map((t, i) => (i === previewIndex ? tab : t)), activeKey: tab.key };
  }
  const next = [...tabs];
  const activeIndex = tabs.findIndex((t) => t.key === activeKey);
  next.splice(activeIndex === -1 ? next.length : activeIndex + 1, 0, tab);
  return { tabs: next, activeKey: tab.key };
}

export const useTabs = create<TabsState>()((set, get) => {
  const open = (tab: Tab) => {
    set({ ...withTab(get(), tab), activations: get().activations + 1 });
  };
  return {
    tabs: [],
    activeKey: null,
    activations: 0,
    restored: false,

    openFile(gistId, filename, options = {}) {
      const preview = options.preview ?? false;
      const key = fileTabKey(gistId, filename);
      open({ key, kind: 'file', gistId, filename, preview });
    },

    openSpecial(kind) {
      open({ key: kind, kind, preview: false });
    },

    openMarkdown(gistId, filename) {
      const key = markdownTabKey(gistId, filename);
      open({ key, kind: 'markdown', gistId, filename, preview: false });
    },

    openDiff(gistId, filename, from, to) {
      const key = diffTabKey(gistId, filename, from, to);
      open({ key, kind: 'diff', gistId, filename, from, to, preview: true });
    },

    openConflict(gistId) {
      open({ key: conflictTabKey(gistId), kind: 'conflict', gistId, preview: false });
    },

    activate(key) {
      if (get().tabs.some((t) => t.key === key))
        set({ activeKey: key, activations: get().activations + 1 });
    },

    pin(key) {
      set({ tabs: get().tabs.map((t) => (t.key === key ? { ...t, preview: false } : t)) });
    },

    close(key) {
      const { tabs, activeKey } = get();
      const index = tabs.findIndex((t) => t.key === key);
      if (index === -1) return;
      const next = tabs.filter((t) => t.key !== key);
      const neighbour = next[Math.min(index, next.length - 1)];
      set({ tabs: next, activeKey: activeKey === key ? (neighbour?.key ?? null) : activeKey });
    },

    closeOthers(key) {
      set({ tabs: get().tabs.filter((t) => t.key === key), activeKey: key });
    },

    closeAll() {
      set({ tabs: [], activeKey: null });
    },

    move(fromKey, toKey) {
      const tabs = [...get().tabs];
      const from = tabs.findIndex((t) => t.key === fromKey);
      const to = tabs.findIndex((t) => t.key === toKey);
      if (from === -1 || to === -1 || from === to) return;
      const [moved] = tabs.splice(from, 1);
      if (moved) tabs.splice(to, 0, moved);
      set({ tabs });
    },

    remapGist(from, to) {
      const { tabs, activeKey } = get();
      let nextActive = activeKey;
      const remapped = tabs.map((tab) => {
        if (tab.gistId !== from) return tab;
        const moved = { ...tab, gistId: to };
        moved.key = keyFor(moved);
        if (tab.key === activeKey) nextActive = moved.key;
        return moved;
      });
      set({ tabs: remapped, activeKey: nextActive });
    },

    removeGist(gistId) {
      const { tabs, activeKey } = get();
      const next = tabs.filter((t) => t.gistId !== gistId);
      const activeGone = !next.some((t) => t.key === activeKey);
      set({ tabs: next, activeKey: activeGone ? (next.at(-1)?.key ?? null) : activeKey });
    },

    renameFile(gistId, from, to) {
      // A preview makes no sense once the file is not Markdown any more.
      if (!isMarkdownFile(to)) get().close(markdownTabKey(gistId, from));
      const { tabs, activeKey } = get();
      let nextActive = activeKey;
      const next = tabs.map((tab) => {
        const follows = tab.kind === 'file' || tab.kind === 'markdown';
        if (!follows || tab.gistId !== gistId || tab.filename !== from) return tab;
        const renamed = { ...tab, filename: to };
        renamed.key = keyFor(renamed);
        if (tab.key === activeKey) nextActive = renamed.key;
        return renamed;
      });
      set({ tabs: next, activeKey: nextActive });
    },

    reset() {
      clearTimeout(persistTimer);
      set({ tabs: [], activeKey: null, restored: false });
    },

    async restore() {
      const saved = await db.getMeta<unknown>('tabs');
      const parsed = savedTabsSchema.safeParse(saved);
      if (parsed.success) {
        const tabs = parsed.data.tabs.map((t) => ({
          key: t.key,
          kind: t.kind,
          preview: t.preview,
          ...(t.gistId !== undefined ? { gistId: t.gistId } : {}),
          ...(t.filename !== undefined ? { filename: t.filename } : {}),
          ...(t.from !== undefined ? { from: t.from } : {}),
          ...(t.to !== undefined ? { to: t.to } : {}),
        }));
        set({ tabs, activeKey: parsed.data.activeKey });
      }
      set({ restored: true });
    },
  };
});

const savedTabsSchema = z.object({
  tabs: z.array(
    z.object({
      key: z.string(),
      kind: z.enum(['file', 'markdown', 'diff', 'conflict', 'welcome', 'settings']),
      gistId: z.string().optional(),
      filename: z.string().optional(),
      from: z.string().nullable().optional(),
      to: z.string().optional(),
      preview: z.boolean(),
    }),
  ),
  activeKey: z.string().nullable(),
});

// Persist after every change (debounced), once the saved state has been restored.
let persistTimer: ReturnType<typeof setTimeout> | undefined;
useTabs.subscribe((state) => {
  if (!state.restored) return;
  clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    void db.setMeta('tabs', { tabs: state.tabs, activeKey: state.activeKey });
  }, 200);
});
