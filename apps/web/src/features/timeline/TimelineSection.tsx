/**
 * Revision history of the gist whose file is on screen (collapsible, bottom of the explorer).
 * A click shows what that revision changed; the compare button shows it against the current text.
 * History is a gist's: the +/- counts cover all its files.
 */
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { Codicon } from '@/components/ui/Codicon';
import { Tooltip } from '@/components/ui/Tooltip';
import { db } from '@/lib/db/schema';
import { describeEngineError } from '@/lib/sync/engine';
import type { HistoryState, RevisionSummary } from '@/lib/sync/history';
import { engine } from '@/lib/sync/instance';
import { relativeTime } from '@/lib/time';
import { useTabs } from '@/stores/tabs';
import { useTimeline } from '@/stores/timeline';

type State =
  | { gistId: string; status: 'ready'; history: HistoryState }
  | { gistId: string; status: 'error'; message: string };

function Revisions({
  gistId,
  filename,
  history,
  onHistory,
}: {
  gistId: string;
  filename: string;
  history: HistoryState;
  onHistory: (next: HistoryState) => void;
}) {
  const [busy, setBusy] = useState(false);
  const { openDiff } = useTabs.getState();

  const loadMore = async (): Promise<HistoryState> => {
    setBusy(true);
    try {
      const next = await engine.history.loadMore(gistId);
      onHistory(next);
      return next;
    } finally {
      setBusy(false);
    }
  };

  // "What did this revision change?": compare it with the one before it.
  const showChange = async (revision: RevisionSummary, index: number) => {
    let older = history.revisions[index + 1];
    if (!older && history.hasMore) older = (await loadMore()).revisions[index + 1];
    openDiff(gistId, filename, older?.sha ?? null, revision.sha);
  };

  return (
    <ul aria-label={`Revisions of ${filename}`}>
      {history.revisions.map((revision, index) => (
        <li key={revision.sha} className="flex items-center gap-1 pr-2 hover:bg-list-hover">
          <button
            type="button"
            className="flex h-[22px] min-w-0 flex-1 items-center gap-2 pl-5 text-left"
            title={`${new Date(revision.committedAt).toLocaleString()}\nWhat this revision changed`}
            onClick={() => void showChange(revision, index)}
          >
            <Codicon name="git-commit" />
            <span className="truncate">{relativeTime(revision.committedAt)}</span>
            <span className="ml-auto shrink-0 font-mono text-[11px] text-muted">
              +{revision.additions} −{revision.deletions}
            </span>
          </button>
          <Tooltip content="Compare with the current text">
            <button
              type="button"
              aria-label={`Compare the revision from ${relativeTime(revision.committedAt)} with the current text`}
              className="flex h-5 w-5 shrink-0 items-center justify-center rounded-sm hover:bg-list-active hover:text-list-active-fg"
              onClick={() => openDiff(gistId, filename, revision.sha, 'current')}
            >
              <Codicon name="git-compare" />
            </button>
          </Tooltip>
        </li>
      ))}
      {history.hasMore && (
        <li>
          <button
            type="button"
            disabled={busy}
            className="h-[22px] pl-5 text-link hover:underline"
            onClick={() => void loadMore()}
          >
            {busy ? 'Loading…' : 'Load older revisions'}
          </button>
        </li>
      )}
    </ul>
  );
}

export function TimelineSection() {
  const { expanded, setExpanded } = useTimeline();
  const gistId = useTabs((s) => s.tabs.find((t) => t.key === s.activeKey)?.gistId);
  const filename = useTabs((s) => s.tabs.find((t) => t.key === s.activeKey)?.filename);
  const gist = useLiveQuery(
    async () => (gistId ? ((await db.gists.get(gistId)) ?? null) : null),
    [gistId],
  );
  const [state, setState] = useState<State | null>(null);
  const updatedAt = gist?.updatedAt;
  const local = gist?.localOnly === true;

  useEffect(() => {
    if (!expanded || !gistId || updatedAt === undefined || local) return;
    let current = true;
    engine.history.load(gistId).then(
      (history) => {
        if (current) setState({ gistId, status: 'ready', history });
      },
      (error: unknown) => {
        if (current) setState({ gistId, status: 'error', message: describeEngineError(error) });
      },
    );
    return () => {
      current = false;
    };
  }, [expanded, gistId, updatedAt, local]);

  let body: React.ReactNode;
  if (!gistId || !filename)
    body = <p className="px-5 py-1 text-muted">Open a file to see its history.</p>;
  else if (local)
    body = <p className="px-5 py-1 text-muted">No history until the gist is saved.</p>;
  else if (state?.gistId !== gistId)
    body = <p className="px-5 py-1 text-muted">Loading history…</p>;
  else if (state.status === 'error')
    body = (
      <p role="alert" className="px-5 py-1 text-error">
        {state.message}
      </p>
    );
  else
    body = (
      <Revisions
        gistId={gistId}
        filename={filename}
        history={state.history}
        onHistory={(history) => setState({ gistId, status: 'ready', history })}
      />
    );

  return (
    <section
      aria-label="Timeline"
      className={`flex shrink-0 flex-col border-t border-border ${expanded ? 'max-h-[45%]' : ''}`}
    >
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
        className="flex h-[22px] shrink-0 items-center gap-1 px-2 text-left text-[11px] font-semibold tracking-wide uppercase hover:bg-list-hover"
      >
        <Codicon name={expanded ? 'chevron-down' : 'chevron-right'} />
        Timeline
        {expanded && filename && (
          <span className="truncate font-normal tracking-normal text-muted normal-case">
            {filename}
          </span>
        )}
      </button>
      {expanded && <div className="min-h-0 overflow-auto pb-1">{body}</div>}
    </section>
  );
}
