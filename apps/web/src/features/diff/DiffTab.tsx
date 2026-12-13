/** A diff between two versions of one file: two revisions, or a revision and the current text. */
import { useLiveQuery } from 'dexie-react-hooks';
import { lazy, Suspense, useEffect, useState } from 'react';
import { db } from '@/lib/db/schema';
import { describeEngineError } from '@/lib/sync/engine';
import { ValidationError } from '@/lib/sync/errors';
import { engine } from '@/lib/sync/instance';
import { useSettingsStore } from '@/stores/settings';
import { useThemeStore } from '@/stores/theme';
import { versionLabel } from './version-label';

const DiffEditor = lazy(() => import('@/features/editor/monaco/DiffEditor'));

interface Side {
  content: string;
  /** False when the file did not exist in that version. */
  exists: boolean;
}

async function loadSide(gistId: string, filename: string, ref: string | null): Promise<Side> {
  if (ref === null) return { content: '', exists: false };
  if (ref === 'current') {
    const draft = await db.drafts.get([gistId, filename]);
    const content = draft?.content ?? (await engine.remoteContent(gistId, filename));
    return content === null ? { content: '', exists: false } : { content, exists: true };
  }
  const revision = await engine.history.revision(gistId, ref);
  if (revision.binary?.includes(filename))
    throw new ValidationError('This file is binary in that revision; there is no text to compare.');
  const content = revision.files[filename];
  return content === undefined ? { content: '', exists: false } : { content, exists: true };
}

type State =
  | { status: 'loading' }
  | { status: 'ready'; before: Side; after: Side }
  | { status: 'error'; message: string };

export function DiffTab({
  gistId,
  filename,
  from,
  to,
  tabKey,
}: {
  gistId: string;
  filename: string;
  from: string | null;
  to: string;
  tabKey: string;
}) {
  const settings = useSettingsStore((s) => s.settings);
  const theme = useThemeStore((s) => s.theme);
  const [state, setState] = useState<State>({ status: 'loading' });
  // "current" follows the draft and the saved version as they change.
  const draft = useLiveQuery(() => db.drafts.get([gistId, filename]), [gistId, filename]);
  const file = useLiveQuery(() => db.files.get([gistId, filename]), [gistId, filename]);
  const live = to === 'current' ? `${draft?.updatedAt ?? ''}:${file?.contentKey ?? ''}` : '';

  useEffect(() => {
    let current = true;
    Promise.all([loadSide(gistId, filename, from), loadSide(gistId, filename, to)]).then(
      ([before, after]) => {
        if (current) setState({ status: 'ready', before, after });
      },
      (error: unknown) => {
        if (current) setState({ status: 'error', message: describeEngineError(error) });
      },
    );
    return () => {
      current = false;
    };
  }, [gistId, filename, from, to, live]);

  if (state.status === 'error') {
    return (
      <p role="alert" className="p-8 text-center">
        {state.message}
      </p>
    );
  }
  if (state.status === 'loading') {
    return (
      <p aria-busy="true" className="p-4 text-muted">
        Loading revisions…
      </p>
    );
  }
  const { before, after } = state;
  const note =
    !before.exists && !after.exists
      ? 'This file is in neither version.'
      : !before.exists
        ? 'This file did not exist in the older version.'
        : !after.exists
          ? 'This file does not exist in the newer version.'
          : before.content === after.content
            ? 'No changes to this file between these versions.'
            : null;
  return (
    <div className="flex h-full flex-col">
      <p className="flex shrink-0 items-center gap-3 border-b border-border px-3 py-1 text-xs">
        <span>
          {filename}: {versionLabel(from)} → {versionLabel(to)}
        </span>
        {note && (
          <span role="status" className="text-warning">
            {note}
          </span>
        )}
      </p>
      <div className="min-h-0 flex-1">
        <Suspense fallback={<p className="p-4 text-muted">Loading the diff editor…</p>}>
          <DiffEditor
            id={tabKey}
            filename={filename}
            original={before.content}
            modified={after.content}
            originalLabel={`${filename} at ${versionLabel(from)}`}
            modifiedLabel={`${filename} at ${versionLabel(to)}`}
            theme={theme}
            settings={settings}
          />
        </Suspense>
      </div>
    </div>
  );
}
