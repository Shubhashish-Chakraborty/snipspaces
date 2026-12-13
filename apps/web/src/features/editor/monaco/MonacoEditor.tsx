/**
 * The Monaco editor view (default export: loaded with React.lazy).
 * One model per open file, cached across tab switches so undo history and view state survive.
 */
import { useEffect, useLayoutEffect, useRef } from 'react';
import type { Settings } from '@/stores/settings';
import { useEditorStatus } from '@/stores/editor-status';
import { useTabs } from '@/stores/tabs';
import { editorBridge } from '../editor-bridge';
import { baseOptions } from './options';
import { languageFor, languageName, monaco } from './setup';

const models = new Map<string, monaco.editor.ITextModel>();
const viewStates = new Map<string, monaco.editor.ICodeEditorViewState | null>();

// Free a file's model (and its undo history) once its tab is closed. Model keys are tab keys.
// This lives in the lazy chunk on purpose: eager code must never import Monaco.
useTabs.subscribe((state) => {
  const open = new Set(state.tabs.map((t) => t.key));
  for (const [key, model] of models) {
    if (open.has(key)) continue;
    model.dispose();
    models.delete(key);
    viewStates.delete(key);
  }
});

function modelFor(modelKey: string, filename: string, value: string): monaco.editor.ITextModel {
  let model = models.get(modelKey);
  if (!model || model.isDisposed()) {
    const uri = monaco.Uri.from({
      scheme: 'snipspaces',
      path: `/${encodeURIComponent(modelKey)}/${filename}`,
    });
    model = monaco.editor.createModel(value, languageFor(filename), uri);
    models.set(modelKey, model);
  }
  return model;
}

export interface MonacoEditorProps {
  modelKey: string;
  filename: string;
  /** Authoritative content (draft or saved). Applied only when the user has no pending edit. */
  value: string;
  hasPendingEdit: () => boolean;
  readOnly: boolean;
  theme: 'dark' | 'light';
  settings: Settings;
  onChange: (value: string) => void;
  onBlur: () => void;
}

export default function MonacoEditor(props: MonacoEditorProps) {
  const { modelKey, filename, value, readOnly, theme, settings } = props;
  const container = useRef<HTMLDivElement>(null);
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const applyingExternal = useRef(false);
  const callbacks = useRef(props);
  useLayoutEffect(() => {
    callbacks.current = props;
  });

  // Create once per mount.
  useEffect(() => {
    if (!container.current) return;
    const editor = monaco.editor.create(container.current, {
      ...baseOptions(callbacks.current.settings),
      ariaLabel: 'Editor',
    });
    editorRef.current = editor;
    const status = useEditorStatus.getState();
    const subscriptions = [
      editor.onDidChangeModelContent(() => {
        if (!applyingExternal.current) callbacks.current.onChange(editor.getValue());
      }),
      editor.onDidChangeCursorPosition((e) => {
        status.set({ line: e.position.lineNumber, column: e.position.column });
      }),
      editor.onDidBlurEditorText(() => callbacks.current.onBlur()),
    ];
    return () => {
      const model = editor.getModel();
      if (model) viewStates.set(callbacks.current.modelKey, editor.saveViewState());
      subscriptions.forEach((s) => s.dispose());
      editor.dispose();
      editorRef.current = null;
      useEditorStatus.getState().clear();
    };
  }, []);

  // Switch model when the file changes.
  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    const model = modelFor(modelKey, filename, value);
    if (editor.getModel() !== model) {
      editor.setModel(model);
      const viewState = viewStates.get(modelKey);
      if (viewState) editor.restoreViewState(viewState);
    }
    const options = model.getOptions();
    useEditorStatus.getState().set({
      languageName: languageName(model.getLanguageId()),
      tabSize: options.tabSize,
      insertSpaces: options.insertSpaces,
      line: editor.getPosition()?.lineNumber ?? 1,
      column: editor.getPosition()?.column ?? 1,
    });
    editor.focus();
    return editorBridge.register({
      tabKey: modelKey,
      reveal: ({ line, column, length }) => {
        const range = new monaco.Range(line, column, line, column + length);
        editor.setSelection(range);
        editor.revealRangeInCenter(range);
        editor.focus();
      },
      goToLine: () => {
        editor.focus();
        void editor.getAction('editor.action.gotoLine')?.run();
      },
      format: () => void editor.getAction('editor.action.formatDocument')?.run(),
      languages: () =>
        monaco.languages.getLanguages().map(({ id }) => ({ id, name: languageName(id) })),
      setLanguage: (id) => {
        monaco.editor.setModelLanguage(model, id);
        useEditorStatus.getState().set({ languageName: languageName(id) });
        editor.focus();
      },
      focus: () => editor.focus(),
    });
    // `value` is applied by the effect below; this effect only reacts to a different file.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modelKey, filename]);

  // External content changes (saved elsewhere, revalidated) when the user is not mid-edit.
  useEffect(() => {
    const model = models.get(modelKey);
    if (!model || model.getValue() === value || callbacks.current.hasPendingEdit()) return;
    applyingExternal.current = true;
    model.pushEditOperations([], [{ range: model.getFullModelRange(), text: value }], () => null);
    applyingExternal.current = false;
  }, [modelKey, value]);

  useEffect(() => {
    editorRef.current?.updateOptions({
      ...baseOptions(settings),
      readOnly,
      minimap: { enabled: settings.minimap },
    });
  }, [readOnly, settings]);

  useEffect(() => {
    const model = models.get(modelKey);
    model?.updateOptions({ tabSize: settings.tabSize, insertSpaces: settings.insertSpaces });
    useEditorStatus
      .getState()
      .set({ tabSize: settings.tabSize, insertSpaces: settings.insertSpaces });
  }, [modelKey, settings.tabSize, settings.insertSpaces]);

  useEffect(() => {
    monaco.editor.setTheme(theme === 'dark' ? 'snipspaces-dark' : 'snipspaces-light');
  }, [theme]);

  return <div ref={container} className="h-full w-full" data-testid="monaco-editor" />;
}
