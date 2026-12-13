import { create } from 'zustand';

/** The picker overlay: commands (Ctrl/Cmd+Shift+P), files (Ctrl/Cmd+P) or editor languages. */
export type PaletteMode = 'commands' | 'files' | 'languages';

interface PaletteState {
  mode: PaletteMode | null;
  open: (mode: PaletteMode) => void;
  close: () => void;
}

export const usePalette = create<PaletteState>()((set) => ({
  mode: null,
  open: (mode) => set({ mode }),
  close: () => set({ mode: null }),
}));
