/**
 * One open file: loads its content, overlays the local draft, writes drafts (debounced 300 ms) and
 * runs autosave. Monaco itself is lazy-loaded so the workspace renders without it.
 */
import { useLiveQuery } from 'dexie-react-hooks';
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Codicon } from '@/components/ui/Codicon';
import * as actions from '@/features/actions';
import { db } from '@/lib/db/schema';
import { describeEngineError, type OpenResult } from '@/lib/sync/engine';
import { engine } from '@/lib/sync/instance';
import { useSettingsStore } from '@/stores/settings';
import { useTabs } from '@/stores/tabs';
import { useThemeStore } from '@/stores/theme';
import { registerFlusher } from './draft-flush';

const MonacoEditor = lazy(() => import('./monaco/MonacoEditor'));

const DRAFT_DEBOUNCE_MS = 300;

type LoadState =
  | { status: 'loading' }
  | { status: 'ready'; result: OpenResult }
  | { status: 'error'; message: string };

function Notice({ icon, children }: { icon: string; children: React.ReactNode }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center">
      <Codicon name={icon} className="text-3xl! text-muted" />
      {children}
    </div>
  );
}

function EditorLoading() {
  return (
    <div aria-busy="true" aria-label="Loading editor" className="h-full p-4">
      <div className="h-3 w-1/3 animate-pulse bg-list-hover motion-reduce:animate-none" />
    </div>
  );
}

export function FileEditor({
  gistId,
  filename,
  tabKey,
}: {
  gistId: string;
  filename: string;
  tabKey: string;
}) {
  const gist = useLiveQuery(() => db.gists.get(gistId).then((g) => g ?? null), [gistId]);
  const file = useLiveQuery(
    () => db.files.get([gistId, filename]).then((f) => f ?? null),
    [gistId, filename],
  );
  const draft = useLiveQuery(
    () => db.drafts.get([gistId, filename]).then((d) => d ?? null),
    [gistId, filename],
  );
  const settings = useSettingsStore((s) => s.settings);
  const theme = useThemeStore((s) => s.theme);
  const [load, setLoad] = useState<LoadState>({ status: 'loading' });
  const pending = useRef<{ value: string; timer: ReturnType<typeof setTimeout> } | null>(null);
  const autosaveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const contentKey = file?.contentKey;
  const hasContent = file?.content !== undefined;
  useEffect(() => {
    let cancelled = false;
    engine.openFile(gistId, filename).then(
      (result) => {
        if (!cancelled) setLoad({ status: 'ready', result });
      },
      (error: unknown) => {
        if (!cancelled) setLoad({ status: 'error', message: describeEngineError(error) });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [gistId, filename, contentKey, hasContent]);

  const flush = useCallback(async () => {
    const current = pending.current;
    if (!current) return;
    clearTimeout(current.timer);
    pending.current = null;
    await engine.saveDraft(gistId, filename, current.value);
  }, [gistId, filename]);

  useEffect(() => {
    const unregister = registerFlusher(flush);
    return () => {
      unregister();
      void flush();
      clearTimeout(autosaveTimer.current);
    };
  }, [flush]);

  const onChange = (value: string) => {
    useTabs.getState().pin(tabKey); // editing pins a preview tab
    if (pending.current) clearTimeout(pending.current.timer);
    pending.current = {
      value,
      timer: setTimeout(() => {
        void flush().catch((error: unknown) => {
          engine.reportError(error);
        });
      }, DRAFT_DEBOUNCE_MS),
    };
    if (settings.autosave === 'afterDelay') {
      clearTimeout(autosaveTimer.current);
      autosaveTimer.current = setTimeout(
        () => void actions.saveGist(gistId),
        settings.autosaveDelaySeconds * 1000,
      );
    }
  };

  const onBlur = () => {
    if (settings.autosave !== 'onFocusChange') return;
    void flush().then(async () => {
      if (await db.drafts.where('gistId').equals(gistId).count()) await actions.saveGist(gistId);
    });
  };

  if (gist === null) {
    return (
      <Notice icon="question">
        <p>This gist is no longer in your library.</p>
        <button
          type="button"
          className="bg-button px-3 py-1 text-button-fg hover:bg-button-hover"
          onClick={() => useTabs.getState().close(tabKey)}
        >
          Close Tab
        </button>
      </Notice>
    );
  }

  const deletedBanner = gist?.deletedRemotely && (
    <div
      role="alert"
      className="flex shrink-0 items-center gap-3 border-b border-border bg-sidebar px-3 py-1.5"
    >
      <Codicon name="warning" className="text-warning" />
      <span className="flex-1">Deleted on GitHub. Your unsaved changes are still here.</span>
      <button
        type="button"
        className="bg-button px-2 py-0.5 text-button-fg hover:bg-button-hover"
        onClick={() => void actions.keepAsLocalDraft(gistId)}
      >
        Keep as Local Draft
      </button>
      <button
        type="button"
        className="border border-input-border px-2 py-0.5 hover:bg-list-hover"
        onClick={() => void actions.discardLocalCopy(gistId)}
      >
        Discard
      </button>
    </div>
  );

  let body: React.ReactNode;
  if (
    load.status === 'loading' ||
    draft === undefined ||
    file === undefined ||
    gist === undefined
  ) {
    body = <EditorLoading />;
  } else if (load.status === 'error') {
    body = (
      <Notice icon="error">
        <p role="alert">{load.message}</p>
        {gist.htmlUrl && (
          <a href={gist.htmlUrl} target="_blank" rel="noopener noreferrer">
            Open on GitHub
          </a>
        )}
      </Notice>
    );
  } else if (load.result.notice === 'binary') {
    body = (
      <Notice icon="file-binary">
        <p>Binary file. Gistory edits text files only.</p>
        {gist.htmlUrl && (
          <a href={gist.htmlUrl} target="_blank" rel="noopener noreferrer">
            Open on GitHub
          </a>
        )}
      </Notice>
    );
  } else {
    const value = draft?.content ?? file?.content ?? load.result.content ?? '';
    const readOnly = load.result.notice === 'read-only-large';
    body = (
      <>
        {readOnly && (
          <div
            role="note"
            className="shrink-0 border-b border-border bg-sidebar px-3 py-1 text-warning"
          >
            This file is larger than 5 MB and opens read-only to keep the browser responsive.
          </div>
        )}
        <div className="min-h-0 flex-1">
          <Suspense fallback={<EditorLoading />}>
            <MonacoEditor
              modelKey={tabKey}
              filename={filename}
              value={value}
              hasPendingEdit={() => pending.current !== null}
              readOnly={readOnly}
              theme={theme}
              settings={settings}
              onChange={onChange}
              onSave={() => void actions.saveGist(gistId)}
              onBlur={onBlur}
            />
          </Suspense>
        </div>
      </>
    );
  }

  return (
    <div className="flex h-full flex-col">
      {deletedBanner}
      {body}
    </div>
  );
}
