/**
 * A save found that GitHub changed: compare "Theirs" (on GitHub) with "Mine" (your draft) file by
 * file. Take Theirs drops your changes to a file; saving keeps yours, but only if GitHub still is at
 * the version you are looking at. The right side can be edited to merge by hand.
 */
import { useLiveQuery } from 'dexie-react-hooks';
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Codicon } from '@/components/ui/Codicon';
import * as actions from '@/features/actions';
import { registerFlusher } from '@/features/editor/draft-flush';
import { editorBridge } from '@/features/editor/editor-bridge';
import { db } from '@/lib/db/schema';
import { conflictedFiles, describeEngineError } from '@/lib/sync/engine';
import { engine } from '@/lib/sync/instance';
import { useSettingsStore } from '@/stores/settings';
import { conflictTabKey, useTabs } from '@/stores/tabs';
import { useThemeStore } from '@/stores/theme';

const DiffEditor = lazy(() => import('@/features/editor/monaco/DiffEditor'));

const button = 'h-6 border border-input-border px-2 hover:bg-list-hover';

export function ConflictTab({ gistId }: { gistId: string }) {
  const settings = useSettingsStore((s) => s.settings);
  const theme = useThemeStore((s) => s.theme);
  const gist = useLiveQuery(() => db.gists.get(gistId).then((g) => g ?? null), [gistId]);
  const drafts = useLiveQuery(() => db.drafts.where('gistId').equals(gistId).toArray(), [gistId]);
  const [chosen, setChosen] = useState<string | null>(null);
  const [theirs, setTheirs] = useState<{ key: string; content: string | null; error?: string }>();
  const [edited, setEdited] = useState(false);
  const pending = useRef<{
    filename: string;
    value: string;
    timer: ReturnType<typeof setTimeout>;
  } | null>(null);

  const changed = gist && drafts ? conflictedFiles(gist, drafts) : [];
  const filename =
    drafts?.find((d) => d.filename === chosen)?.filename ?? changed[0] ?? drafts?.[0]?.filename;
  const draft = drafts?.find((d) => d.filename === filename);
  const contentKey = gist?.files.find((f) => f.filename === filename)?.contentKey ?? 'absent';
  const wanted = `${filename ?? ''}:${contentKey}`;

  useEffect(() => {
    if (filename === undefined) return;
    let current = true;
    engine.remoteContent(gistId, filename).then(
      (content) => {
        if (current) setTheirs({ key: wanted, content });
      },
      (error: unknown) => {
        if (current) setTheirs({ key: wanted, content: null, error: describeEngineError(error) });
      },
    );
    return () => {
      current = false;
    };
  }, [gistId, filename, wanted]);

  const flush = useCallback(async () => {
    const edit = pending.current;
    if (!edit) return;
    clearTimeout(edit.timer);
    pending.current = null;
    await engine.saveDraft(gistId, edit.filename, edit.value);
  }, [gistId]);

  useEffect(() => {
    const unregister = registerFlusher(flush);
    return () => {
      unregister();
      void flush();
    };
  }, [flush]);

  const updatedAt = gist?.updatedAt;
  const save = () => {
    if (updatedAt !== undefined && filename !== undefined)
      void actions.resolveConflict(gistId, updatedAt, filename);
  };

  // Ctrl/Cmd+S here means "save what I have reviewed".
  useEffect(() => {
    if (updatedAt === undefined || filename === undefined) return;
    return editorBridge.setSaveHandler(() => {
      void actions.resolveConflict(gistId, updatedAt, filename);
    });
  }, [gistId, updatedAt, filename]);

  if (gist === undefined || drafts === undefined) return null;
  if (gist === null || !draft || filename === undefined) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3">
        <p>There is nothing left to resolve.</p>
        <button
          type="button"
          className="bg-button px-3 py-1 text-button-fg hover:bg-button-hover"
          onClick={() => useTabs.getState().close(conflictTabKey(gistId))}
        >
          Close
        </button>
      </div>
    );
  }

  const ready = theirs?.key === wanted ? theirs : undefined;
  return (
    <div className="flex h-full flex-col">
      <div className="shrink-0 border-b border-border bg-sidebar px-3 py-2">
        <p className="flex items-center gap-2">
          <Codicon name="warning" className="text-warning" />
          <span>
            This gist changed on GitHub after you started editing. Compare, then keep your version
            or theirs. Nothing is overwritten until you choose.
          </span>
        </p>
        {drafts.length > 1 && (
          <div role="group" aria-label="Edited files" className="mt-2 flex flex-wrap gap-1">
            {drafts.map((d) => (
              <button
                key={d.filename}
                type="button"
                aria-pressed={d.filename === filename}
                className={`${button} ${d.filename === filename ? 'bg-list-active text-list-active-fg' : ''}`}
                onClick={() => {
                  void flush();
                  setEdited(false);
                  setChosen(d.filename);
                }}
              >
                {d.filename}
                {changed.includes(d.filename) ? ' (changed on GitHub)' : ''}
              </button>
            ))}
          </div>
        )}
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button
            type="button"
            className={button}
            onClick={() => void actions.takeTheirs(gistId, filename)}
          >
            Take Theirs
          </button>
          <button
            type="button"
            className="h-6 bg-button px-3 text-button-fg hover:bg-button-hover"
            onClick={save}
          >
            {edited ? 'Save Merged Version' : 'Keep Mine and Save'}
          </button>
          <span className="text-xs text-muted">
            {changed.includes(filename)
              ? 'You can edit the right side to merge by hand.'
              : `${filename} itself did not change on GitHub.`}
          </span>
        </div>
      </div>
      <div className="flex shrink-0 text-xs">
        <p className="flex-1 border-r border-border px-3 py-0.5">
          Theirs (on GitHub)
          {ready?.content === null && !ready.error ? ': the file is not there' : ''}
        </p>
        <p className="flex-1 px-3 py-0.5">Mine (your changes)</p>
      </div>
      <div className="min-h-0 flex-1">
        {ready?.error ? (
          <p role="alert" className="p-4 text-error">
            {ready.error}
          </p>
        ) : ready ? (
          <Suspense fallback={<p className="p-4 text-muted">Loading the diff editor…</p>}>
            <DiffEditor
              key={filename}
              id={`conflict:${gistId}`}
              filename={filename}
              original={ready.content ?? ''}
              modified={draft.content}
              hasPendingEdit={() => pending.current !== null}
              originalLabel={`Theirs: ${filename} on GitHub`}
              modifiedLabel={`Mine: your changes to ${filename}`}
              theme={theme}
              settings={settings}
              onModifiedChange={(value) => {
                setEdited(true);
                if (pending.current) clearTimeout(pending.current.timer);
                pending.current = { filename, value, timer: setTimeout(() => void flush(), 300) };
              }}
            />
          </Suspense>
        ) : (
          <p aria-busy="true" className="p-4 text-muted">
            Loading the version on GitHub…
          </p>
        )}
      </div>
    </div>
  );
}
