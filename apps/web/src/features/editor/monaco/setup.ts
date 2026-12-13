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

/**
 * Replacements for the built-in syntax colors that fall below 4.5:1 on our editor backgrounds
 * (all of them: computed from Monaco's theme tables, DECISIONS.md D-050). Same hues, readable.
 */
const accessible = (colors: Record<string, string>) =>
  Object.entries(colors).map(([token, foreground]) => ({ token, foreground }));

// Editor themes that match the shell's Dark+ / Light+ tokens.
monaco.editor.defineTheme('snipspaces-dark', {
  base: 'vs-dark',
  inherit: true,
  rules: accessible({
    'variable.predefined': '7a94d4',
    comment: '7caf68',
    regexp: 'e08080',
    invalid: 'ff7070',
    metatag: 'ec8a8f',
    'operator.sql': '8fa3b8',
    annotation: 'd87a7a',
    'delimiter.html': '909090',
    'delimiter.xml': '909090',
    'tag.id.pug': '6f96cc',
    'tag.class.pug': '6f96cc',
    'string.sql': 'ff6b6b',
  }),
  colors: {
    'editor.background': '#1e1e1e',
    'editor.foreground': '#d4d4d4',
    'editorLineNumber.foreground': '#969696',
    'editorLineNumber.activeForeground': '#c6c6c6',
    'editor.lineHighlightBorder': '#282828',
    'editor.selectionBackground': '#264f78',
    'editorCursor.foreground': '#aeafad',
    // Diffs: faint backgrounds (text stays readable) with an outline around what changed.
    'diffEditor.insertedLineBackground': '#1f2d1f',
    'diffEditor.removedLineBackground': '#3a1f1f',
    'diffEditor.insertedTextBackground': '#00000000',
    'diffEditor.removedTextBackground': '#00000000',
    'diffEditor.insertedTextBorder': '#6a9955',
    'diffEditor.removedTextBorder': '#c05a5a',
    'diffEditorGutter.insertedLineBackground': '#1f2d1f',
    'diffEditorGutter.removedLineBackground': '#3a1f1f',
    focusBorder: '#007fd4',
  },
});

monaco.editor.defineTheme('snipspaces-light', {
  base: 'vs',
  inherit: true,
  rules: accessible({
    number: '067a4f',
    'attribute.value.number': '067a4f',
    'attribute.value.unit': '067a4f',
    type: '007070',
    'tag.id.pug': '3f649a',
    'tag.class.pug': '3f649a',
    metatag: 'c20000',
    'predefined.sql': 'ad00ad',
    annotation: '6b6b6b',
    'metatag.content.html': 'c20000',
    'metatag.html': '6b6b6b',
    'metatag.xml': '6b6b6b',
    'attribute.name': 'c20000',
    'string.sql': 'c20000',
    'operator.sql': '5b6b7b',
  }),
  colors: {
    'editor.background': '#ffffff',
    'editor.foreground': '#1f1f1f',
    'editorLineNumber.foreground': '#6e6e6e',
    'editorLineNumber.activeForeground': '#0b216f',
    'editor.lineHighlightBorder': '#eeeeee',
    'editor.selectionBackground': '#add6ff',
    'diffEditor.insertedLineBackground': '#eef8ee',
    'diffEditor.removedLineBackground': '#fdeeee',
    'diffEditor.insertedTextBackground': '#00000000',
    'diffEditor.removedTextBackground': '#00000000',
    'diffEditor.insertedTextBorder': '#3f8f3f',
    'diffEditor.removedTextBorder': '#c0392b',
    'diffEditorGutter.insertedLineBackground': '#eef8ee',
    'diffEditorGutter.removedLineBackground': '#fdeeee',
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
