/**
 * Lets the rest of the app (search results, command palette, status bar) drive the editor on
 * screen without importing Monaco, which must stay in its lazy chunk (D-038).
 */
export interface RevealTarget {
  /** 1-based. */
  line: number;
  column: number;
  length: number;
}

export interface LanguageOption {
  id: string;
  name: string;
}

export interface EditorHandle {
  tabKey: string;
  reveal: (target: RevealTarget) => void;
  goToLine: () => void;
  format: () => void;
  languages: () => LanguageOption[];
  setLanguage: (id: string) => void;
  focus: () => void;
}

let current: EditorHandle | null = null;
const pendingReveals = new Map<string, RevealTarget>();
let saveHandler: (() => void) | null = null;

export const editorBridge = {
  /** Called by an editor once its file is shown. Returns the unregister function. */
  register(handle: EditorHandle): () => void {
    current = handle;
    const pending = pendingReveals.get(handle.tabKey);
    if (pending) {
      pendingReveals.delete(handle.tabKey);
      handle.reveal(pending);
    }
    return () => {
      if (current === handle) current = null;
    };
  },

  current: (): EditorHandle | null => current,

  /** Reveal now if that file is on screen, else as soon as its editor opens. */
  reveal(tabKey: string, target: RevealTarget): void {
    if (current?.tabKey === tabKey) current.reveal(target);
    else pendingReveals.set(tabKey, target);
  },

  /** A view with its own meaning of "save" (the conflict view) takes over Ctrl/Cmd+S. */
  setSaveHandler(handler: () => void): () => void {
    saveHandler = handler;
    return () => {
      if (saveHandler === handler) saveHandler = null;
    };
  },

  /** True when a view handled "save" itself. */
  runSaveHandler(): boolean {
    saveHandler?.();
    return saveHandler !== null;
  },
};
