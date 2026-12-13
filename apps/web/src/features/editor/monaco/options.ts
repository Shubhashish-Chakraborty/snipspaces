import type { Settings } from '@/stores/settings';
import type { monaco } from './setup';

/** Options shared by the code editor and the diff editor. */
export function baseOptions(settings: Settings): monaco.editor.IEditorOptions {
  return {
    automaticLayout: true,
    bracketPairColorization: { enabled: true },
    guides: { indentation: true, bracketPairs: true },
    smoothScrolling: true,
    scrollBeyondLastLine: false,
    // Monaco defaults to 'dimmed' on Linux only: 40% opacity, below 4.5:1 contrast (D-044).
    renderFinalNewline: 'on',
    fontFamily: settings.editorFontFamily,
    fontSize: settings.editorFontSize,
    fontLigatures: settings.fontLigatures,
    wordWrap: settings.wordWrap,
  };
}
