import { create } from 'zustand';

/** What the status bar shows about the focused editor. */
export interface EditorStatus {
  line: number;
  column: number;
  tabSize: number;
  insertSpaces: boolean;
  languageName: string | null;
  set: (patch: Partial<Omit<EditorStatus, 'set' | 'clear'>>) => void;
  clear: () => void;
}

export const useEditorStatus = create<EditorStatus>()((set) => ({
  line: 1,
  column: 1,
  tabSize: 2,
  insertSpaces: true,
  languageName: null,
  set: (patch) => set(patch),
  clear: () => set({ languageName: null, line: 1, column: 1 }),
}));
