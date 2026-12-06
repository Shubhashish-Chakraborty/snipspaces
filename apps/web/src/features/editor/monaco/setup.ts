/**
 * Monaco bootstrap, loaded lazily with the editor chunk (never in the first paint).
 * Workers are bundled by Vite as same-origin module workers (CSP worker-src 'self').
 * Language grammars register lazily: a grammar loads only when a file of that language opens.
 */
import * as monaco from 'monaco-editor';
import EditorWorker from 'monaco-editor/editor/editor.worker?worker';
import CssWorker from 'monaco-editor/language/css/css.worker?worker';
import HtmlWorker from 'monaco-editor/language/html/html.worker?worker';
import JsonWorker from 'monaco-editor/language/json/json.worker?worker';
import TsWorker from 'monaco-editor/language/typescript/ts.worker?worker';

self.MonacoEnvironment = {
  getWorker(_workerId: string, label: string) {
    switch (label) {
      case 'json':
        return new JsonWorker();
      case 'css':
      case 'scss':
      case 'less':
        return new CssWorker();
      case 'html':
      case 'handlebars':
      case 'razor':
        return new HtmlWorker();
      case 'typescript':
      case 'javascript':
        return new TsWorker();
      default:
        return new EditorWorker();
    }
  },
};

// Editor themes that match the shell's Dark+ / Light+ tokens.
monaco.editor.defineTheme('snipspaces-dark', {
  base: 'vs-dark',
  inherit: true,
  rules: [],
  colors: {
    'editor.background': '#1e1e1e',
    'editor.foreground': '#d4d4d4',
    'editorLineNumber.foreground': '#8c8c8c',
    'editorLineNumber.activeForeground': '#c6c6c6',
    'editor.lineHighlightBorder': '#282828',
    'editor.selectionBackground': '#264f78',
    'editorCursor.foreground': '#aeafad',
    focusBorder: '#007fd4',
  },
});

monaco.editor.defineTheme('snipspaces-light', {
  base: 'vs',
  inherit: true,
  rules: [],
  colors: {
    'editor.background': '#ffffff',
    'editor.foreground': '#1f1f1f',
    'editorLineNumber.foreground': '#6e6e6e',
    'editorLineNumber.activeForeground': '#0b216f',
    'editor.lineHighlightBorder': '#eeeeee',
    'editor.selectionBackground': '#add6ff',
    focusBorder: '#0090f1',
  },
});

/** Monaco language id for a filename, from Monaco's own registry (extensions and filenames). */
export function languageFor(filename: string): string {
  const lower = filename.toLowerCase();
  const ext = lower.includes('.') ? lower.slice(lower.lastIndexOf('.')) : '';
  for (const language of monaco.languages.getLanguages()) {
    if (language.filenames?.some((name) => name.toLowerCase() === lower)) return language.id;
  }
  for (const language of monaco.languages.getLanguages()) {
    if (ext && language.extensions?.includes(ext)) return language.id;
  }
  return 'plaintext';
}

export function languageName(id: string): string {
  const language = monaco.languages.getLanguages().find((l) => l.id === id);
  return language?.aliases?.[0] ?? id;
}

export { monaco };
