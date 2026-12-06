/**
 * Phase 0 placeholder: page 1 of the gist list straight from the proxy, to prove the mock and
 * the proxy end to end. Phase 1 replaces this with the Dexie-backed virtualized tree (D-017).
 */
import type { GistSummary } from '@gistory/shared/github-schemas';
import { useEffect, useState } from 'react';
import { Codicon } from '@/components/ui/Codicon';
import { visibilityOf } from '@/components/ui/visibility';
import { fetchGistPage } from '@/lib/api/github';
import { describeError } from '@/lib/api/http';

type LoadState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; gists: GistSummary[] };

function gistTitle(gist: GistSummary): string {
  const description = gist.description?.trim();
  if (description) return description;
  return Object.keys(gist.files)[0] ?? gist.id;
}

export function PlaceholderExplorer() {
  const [state, setState] = useState<LoadState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    fetchGistPage(1).then(
      (gists) => {
        if (!cancelled) setState({ status: 'ready', gists });
      },
      (error: unknown) => {
        if (!cancelled) setState({ status: 'error', message: describeError(error) });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const retry = () => {
    setState({ status: 'loading' });
    setAttempt((n) => n + 1);
  };

  if (state.status === 'loading') {
    return (
      <div aria-busy="true" aria-label="Loading gists" className="px-3 py-1">
        {Array.from({ length: 12 }, (_, i) => (
          <div
            key={i}
            className="my-1.5 h-3 animate-pulse bg-list-hover motion-reduce:animate-none"
            style={{ width: `${55 + ((i * 17) % 40)}%` }}
          />
        ))}
      </div>
    );
  }

  if (state.status === 'error') {
    return (
      <div role="alert" className="space-y-2 px-4 py-3">
        <p>{state.message}</p>
        <button
          type="button"
          className="bg-button px-3 py-1 text-button-fg hover:bg-button-hover"
          onClick={retry}
        >
          Retry
        </button>
      </div>
    );
  }

  if (state.gists.length === 0) {
    return <p className="px-4 py-3 text-muted">You have no gists yet.</p>;
  }

  return (
    <ul aria-label="Gists" className="py-0.5">
      {state.gists.map((gist) => {
        const visibility = visibilityOf(gist.public);
        return (
          <li
            key={gist.id}
            className="flex h-[22px] items-center gap-1.5 px-3 hover:bg-list-hover"
            title={`${gistTitle(gist)}\n${visibility.description}`}
          >
            <Codicon
              name={visibility.icon}
              label={visibility.description}
              className={gist.public ? 'text-muted' : 'text-warning'}
            />
            <span className="truncate">{gistTitle(gist)}</span>
            <span className="ml-auto shrink-0 text-xs text-muted">
              {Object.keys(gist.files).length}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
