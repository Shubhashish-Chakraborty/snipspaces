/** Which Markdown tabs show their preview beside the editor (for this session). */
import { create } from 'zustand';

export const isMarkdownFile = (filename: string): boolean =>
  /\.(md|markdown|mdown|mkdn)$/i.test(filename);

interface PreviewState {
  open: Set<string>;
  toggle: (tabKey: string) => void;
}

export const usePreview = create<PreviewState>()((set, get) => ({
  open: new Set(),
  toggle(tabKey) {
    const open = new Set(get().open);
    if (!open.delete(tabKey)) open.add(tabKey);
    set({ open });
  },
}));
