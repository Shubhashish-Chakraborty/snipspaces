import { create } from 'zustand';

const STORAGE_KEY = 'snipspaces.explorer.expanded';

function loadExpanded(): Set<string> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return new Set(
      Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [],
    );
  } catch {
    return new Set();
  }
}

interface ExplorerState {
  expanded: Set<string>;
  /** Key of the focused/selected row. */
  selected: string | null;
  /** The last opening of a tab whose row was shown, so it is done once. */
  revealed: string | null;
  reveal: (token: string, key: string, ancestors: string[]) => void;
  filter: string;
  setExpanded: (key: string, expanded: boolean) => void;
  expandMany: (keys: string[]) => void;
  collapseAll: () => void;
  select: (key: string | null) => void;
  setFilter: (filter: string) => void;
  /** Folder names are part of the account's data: signing out drops them. */
  forget: () => void;
}

function persist(expanded: Set<string>): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([...expanded]));
  } catch {
    // Storage unavailable: expansion lasts for this page only.
  }
}

export const useExplorer = create<ExplorerState>()((set, get) => ({
  expanded: loadExpanded(),
  selected: null,
  revealed: null,
  reveal(token, key, ancestors) {
    get().expandMany(ancestors);
    set({ selected: key, revealed: token });
  },
  filter: '',
  setExpanded(key, value) {
    const expanded = new Set(get().expanded);
    if (value) expanded.add(key);
    else expanded.delete(key);
    persist(expanded);
    set({ expanded });
  },
  expandMany(keys) {
    const expanded = new Set([...get().expanded, ...keys]);
    persist(expanded);
    set({ expanded });
  },
  collapseAll() {
    persist(new Set());
    set({ expanded: new Set() });
  },
  select: (selected) => set({ selected }),
  forget() {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Storage unavailable: there was nothing stored.
    }
    set({ expanded: new Set(), selected: null, revealed: null, filter: '' });
  },
  setFilter: (filter) => set({ filter }),
}));
