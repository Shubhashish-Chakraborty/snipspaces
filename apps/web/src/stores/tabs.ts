/**
 * Editor tabs. Persisted to IndexedDB (meta 'tabs') so open tabs survive a reload; drafts live in
 * their own table. Preview tabs (single click) are replaced by the next preview; editing or
 * double-clicking pins them.
 */
import { z } from 'zod';
import { create } from 'zustand';
import { db } from '@/lib/db/schema';

export type SpecialTab = 'welcome' | 'settings';

export interface Tab {
  key: string;
  kind: 'file' | SpecialTab;
  gistId?: string;
  filename?: string;
  preview: boolean;
}

export function fileTabKey(gistId: string, filename: string): string {
  return `file:${gistId}/${filename}`;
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
  restored: boolean;
  openFile: (gistId: string, filename: string, options?: { preview?: boolean }) => void;
  openSpecial: (kind: SpecialTab) => void;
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
}

export const useTabs = create<TabsState>()((set, get) => ({
  tabs: [],
  activeKey: null,
  restored: false,

  openFile(gistId, filename, options = {}) {
    const preview = options.preview ?? false;
    const key = fileTabKey(gistId, filename);
    const { tabs } = get();
    const existing = tabs.find((t) => t.key === key);
    if (existing) {
      set({
        tabs: preview ? tabs : tabs.map((t) => (t.key === key ? { ...t, preview: false } : t)),
        activeKey: key,
      });
      return;
    }
    const tab: Tab = { key, kind: 'file', gistId, filename, preview };
    const previewIndex = tabs.findIndex((t) => t.preview);
    const activeIndex = tabs.findIndex((t) => t.key === get().activeKey);
    let next: Tab[];
    if (preview && previewIndex !== -1) {
      next = tabs.map((t, i) => (i === previewIndex ? tab : t));
    } else {
      next = [...tabs];
      next.splice(activeIndex === -1 ? next.length : activeIndex + 1, 0, tab);
    }
    set({ tabs: next, activeKey: key });
  },

  openSpecial(kind) {
    const { tabs } = get();
    if (!tabs.some((t) => t.key === kind))
      set({ tabs: [...tabs, { key: kind, kind, preview: false }] });
    set({ activeKey: kind });
  },

  activate(key) {
    if (get().tabs.some((t) => t.key === key)) set({ activeKey: key });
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
    const remapped = tabs.map((t) =>
      t.kind === 'file' && t.gistId === from && t.filename !== undefined
        ? { ...t, gistId: to, key: fileTabKey(to, t.filename) }
        : t,
    );
    const active = activeKey ? parseFileTabKey(activeKey) : null;
    set({
      tabs: remapped,
      activeKey: active?.gistId === from ? fileTabKey(to, active.filename) : activeKey,
    });
  },

  removeGist(gistId) {
    const { tabs, activeKey } = get();
    const next = tabs.filter((t) => t.gistId !== gistId);
    const activeGone = !next.some((t) => t.key === activeKey);
    set({ tabs: next, activeKey: activeGone ? (next.at(-1)?.key ?? null) : activeKey });
  },

  renameFile(gistId, from, to) {
    const oldKey = fileTabKey(gistId, from);
    const newKey = fileTabKey(gistId, to);
    set({
      tabs: get().tabs.map((t) => (t.key === oldKey ? { ...t, key: newKey, filename: to } : t)),
      activeKey: get().activeKey === oldKey ? newKey : get().activeKey,
    });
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
      }));
      set({ tabs, activeKey: parsed.data.activeKey });
    }
    set({ restored: true });
  },
}));

const savedTabsSchema = z.object({
  tabs: z.array(
    z.object({
      key: z.string(),
      kind: z.enum(['file', 'welcome', 'settings']),
      gistId: z.string().optional(),
      filename: z.string().optional(),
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
