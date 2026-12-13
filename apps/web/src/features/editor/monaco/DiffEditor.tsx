/**
 * Side-by-side diff (default export: loaded with React.lazy). Used by revision history and by the
 * conflict view, where the right side is editable.
 */
import { useEffect, useLayoutEffect, useRef } from 'react';
import type { Settings } from '@/stores/settings';
import { baseOptions } from './options';
import { languageFor, monaco } from './setup';

/** Monaco gives up on a diff after 5 s; models must outlive any computation still running. */
const MODEL_DISPOSE_DELAY_MS = 6000;
let mounts = 0;

export interface DiffEditorProps {
  /** Unique per view; used to name the two models. */
  id: string;
  filename: string;
  original: string;
  modified: string;
  originalLabel: string;
  modifiedLabel: string;
  /** Present: the right side can be edited. */
  onModifiedChange?: (value: string) => void;
  /** True while typed text has not reached `modified` yet; it must not be overwritten. */
  hasPendingEdit?: () => boolean;
  theme: 'dark' | 'light';
  settings: Settings;
}

export default function DiffEditor(props: DiffEditorProps) {
  const { id, filename, original, modified, theme, settings, originalLabel, modifiedLabel } = props;
  const container = useRef<HTMLDivElement>(null);
  const editorRef = useRef<monaco.editor.IStandaloneDiffEditor | null>(null);
  const applyingExternal = useRef(false);
  const callbacks = useRef(props);
  useLayoutEffect(() => {
    callbacks.current = props;
  });
  const editable = props.onModifiedChange !== undefined;

  useEffect(() => {
    if (!container.current) return;
    const { settings: initial, original: before, modified: after } = callbacks.current;
    const editor = monaco.editor.createDiffEditor(container.current, {
      ...baseOptions(initial),
      renderSideBySide: true,
      useInlineViewWhenSpaceIsLimited: true,
      originalEditable: false,
      readOnly: !editable,
      renderMarginRevertIcon: false,
      // The per-change toolbar is not used, and Monaco updates it after the editor is disposed.
      renderGutterMenu: false,
      originalAriaLabel: callbacks.current.originalLabel,
      modifiedAriaLabel: callbacks.current.modifiedLabel,
    });
    const mount = ++mounts; // unique names: the previous view's models may still be alive
    const model = (side: string, value: string) =>
      monaco.editor.createModel(
        value,
        languageFor(filename),
        monaco.Uri.from({
          scheme: 'snipspaces-diff',
          path: `/${encodeURIComponent(id)}/${mount}/${side}/${filename}`,
        }),
      );
    const originalModel = model('original', before);
    const modifiedModel = model('modified', after);
    editor.setModel({ original: originalModel, modified: modifiedModel });
    editorRef.current = editor;
    const subscription = modifiedModel.onDidChangeContent(() => {
      if (!applyingExternal.current) callbacks.current.onModifiedChange?.(modifiedModel.getValue());
    });
    return () => {
      subscription.dispose();
      editor.dispose();
      editorRef.current = null;
      // Disposing a model while the worker is still diffing it makes Monaco throw.
      setTimeout(() => {
        originalModel.dispose();
        modifiedModel.dispose();
      }, MODEL_DISPOSE_DELAY_MS);
    };
  }, [id, filename, editable]);

  useEffect(() => {
    const models = editorRef.current?.getModel();
    if (!models) return;
    if (models.original.getValue() !== original) models.original.setValue(original);
    if (models.modified.getValue() !== modified && !callbacks.current.hasPendingEdit?.()) {
      applyingExternal.current = true;
      models.modified.setValue(modified);
      applyingExternal.current = false;
    }
  }, [original, modified]);

  useEffect(() => {
    editorRef.current?.updateOptions(baseOptions(settings));
    editorRef.current?.getOriginalEditor().updateOptions({ ariaLabel: originalLabel });
    editorRef.current?.getModifiedEditor().updateOptions({ ariaLabel: modifiedLabel });
  }, [settings, originalLabel, modifiedLabel]);

  useEffect(() => {
    monaco.editor.setTheme(theme === 'dark' ? 'snipspaces-dark' : 'snipspaces-light');
  }, [theme]);

  return <div ref={container} className="h-full w-full" data-testid="diff-editor" />;
}
