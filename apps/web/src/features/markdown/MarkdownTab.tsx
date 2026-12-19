/**
 * The Markdown preview tab of a file: what the editor would show (the local draft over the saved
 * content), rendered. It follows edits made in the file's own tab.
 */
import { useLiveQuery } from 'dexie-react-hooks';
import { lazy, Suspense } from 'react';
import { EditorLoading, Notice } from '@/features/editor/Notice';
import { useFileLoad } from '@/features/editor/use-file-load';
import { db } from '@/lib/db/schema';
import { useTabs } from '@/stores/tabs';

const MarkdownPreview = lazy(() => import('./MarkdownPreview'));

export function MarkdownTab({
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
  const load = useFileLoad(gistId, filename, file?.contentKey, file?.content !== undefined);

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
  if (
    load.status === 'loading' ||
    gist === undefined ||
    file === undefined ||
    draft === undefined
  ) {
    return <EditorLoading />;
  }
  if (load.status === 'error') {
    return (
      <Notice icon="error">
        <p role="alert">{load.message}</p>
      </Notice>
    );
  }
  if (load.result.notice === 'binary') {
    return (
      <Notice icon="file-binary">
        <p>Binary file. There is nothing to preview.</p>
      </Notice>
    );
  }
  return (
    <Suspense fallback={<EditorLoading />}>
      <MarkdownPreview content={draft?.content ?? file?.content ?? load.result.content ?? ''} />
    </Suspense>
  );
}
