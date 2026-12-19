/**
 * Search side bar: query with Match Case / Whole Word / Regex, results grouped by file with
 * highlighted lines; a click opens the file at that line. ↑/↓ move through the results.
 */
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Codicon } from '@/components/ui/Codicon';
import { FileIcon } from '@/components/ui/FileIcon';
import { Tooltip } from '@/components/ui/Tooltip';
import { visibilityOf } from '@/components/ui/visibility';
import { editorBridge } from '@/features/editor/editor-bridge';
import type { FileResult, LineMatch } from '@/lib/search/search-core';
import { useSyncStatus } from '@/lib/sync/status';
import { useSearch } from '@/stores/search';
import { fileTabKey, useTabs } from '@/stores/tabs';
import { SearchClient, type SearchOutcome } from './search-client';
import { useLibraryChanges } from './useLibraryChanges';

const DEBOUNCE_MS = 150;

type State =
  | { status: 'idle' }
  | { status: 'searching' }
  | { status: 'done'; outcome: SearchOutcome }
  | { status: 'error'; message: string };

function open(file: FileResult, match: LineMatch): void {
  useTabs.getState().openFile(file.gistId, file.filename, { preview: true });
  editorBridge.reveal(fileTabKey(file.gistId, file.filename), match);
}

function Preview({ match }: { match: LineMatch }) {
  const parts: React.ReactNode[] = [];
  let end = 0;
  for (const [from, to] of match.ranges) {
    parts.push(match.preview.slice(end, from));
    parts.push(
      <mark key={from} className="bg-find-match text-inherit">
        {match.preview.slice(from, to)}
      </mark>,
    );
    end = to;
  }
  parts.push(match.preview.slice(end));
  return <span className="truncate font-mono text-xs whitespace-pre">{parts}</span>;
}

function Toggle(props: { label: string; icon: string; on: boolean; onClick: () => void }) {
  return (
    <Tooltip content={props.label}>
      <button
        type="button"
        aria-label={props.label}
        aria-pressed={props.on}
        onClick={props.onClick}
        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-sm ${
          props.on
            ? 'border border-focus bg-list-active text-list-active-fg'
            : 'hover:bg-list-hover'
        }`}
      >
        <Codicon name={props.icon} />
      </button>
    </Tooltip>
  );
}

function Results({ outcome }: { outcome: SearchOutcome }) {
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const toggle = (key: string) =>
    setCollapsed((previous) => {
      const next = new Set(previous);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  return (
    <ul aria-label="Search results" className="pb-2">
      {outcome.result.files.map((file) => {
        const key = `${file.gistId}/${file.filename}`;
        const open_ = !collapsed.has(key);
        const visibility = visibilityOf(file.isPublic);
        return (
          <li key={key}>
            <button
              type="button"
              data-search-result
              aria-expanded={open_}
              onClick={() => toggle(key)}
              className="flex h-[22px] w-full items-center gap-1 px-2 text-left hover:bg-list-hover"
            >
              <Codicon name={open_ ? 'chevron-down' : 'chevron-right'} />
              <FileIcon filename={file.filename} />
              <span className="shrink-0 truncate">{file.filename}</span>
              <span className="truncate text-xs text-muted">
                {[...file.folders, file.title].join('/')}
              </span>
              <Codicon
                name={visibility.icon}
                label={visibility.description}
                className={`shrink-0 ${file.isPublic ? '' : 'text-warning'}`}
              />
              <span className="ml-auto shrink-0 rounded-full border border-border px-1.5 text-[11px]">
                {file.matchCount}
              </span>
            </button>
            {open_ && (
              <ul>
                {file.matches.map((match) => (
                  <li key={match.line}>
                    <button
                      type="button"
                      data-search-result
                      onClick={() => open(file, match)}
                      className="flex h-[22px] w-full items-center gap-2 pr-2 pl-8 text-left hover:bg-list-hover"
                    >
                      <Preview match={match} />
                      <span className="ml-auto shrink-0 text-[11px] text-muted">
                        <span className="sr-only">{file.filename}, line </span>
                        {match.line}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function summary({ result, ms }: SearchOutcome): string {
  const files = `${result.fileCount} ${result.fileCount === 1 ? 'file' : 'files'}`;
  const count = `${result.matchCount} ${result.matchCount === 1 ? 'result' : 'results'}`;
  return `${result.matchCount === 0 ? 'No results' : `${count} in ${files}`} · ${Math.round(ms)} ms`;
}

const notSearched = (count: number) =>
  `${count} ${count === 1 ? 'file is' : 'files are'} not searched: too large, or not downloaded yet.`;

export function SearchView() {
  const { query, matchCase, wholeWord, regex, focusRequest, set } = useSearch();
  const hydration = useSyncStatus((s) => s.hydration);
  const [state, setState] = useState<State>({ status: 'idle' });
  const [version, setVersion] = useState(0);
  const [client] = useState(() => new SearchClient());
  const input = useRef<HTMLInputElement>(null);
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => () => client.dispose(), [client]);
  useLibraryChanges(
    useCallback(() => {
      client.invalidate();
      setVersion((v) => v + 1);
    }, [client]),
  );

  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, [focusRequest]);

  useEffect(() => {
    if (!query) return;
    let current = true;
    const timer = setTimeout(() => {
      setState((previous) => (previous.status === 'done' ? previous : { status: 'searching' }));
      client.search({ query, matchCase, wholeWord, regex }).then(
        (outcome) => {
          if (current) setState({ status: 'done', outcome });
        },
        (error: unknown) => {
          if (current)
            setState({
              status: 'error',
              message: error instanceof Error ? error.message : 'Search failed.',
            });
        },
      );
    }, DEBOUNCE_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [client, query, matchCase, wholeWord, regex, version]);

  // ↑/↓ walk the result rows; ↑ from the first returns to the query.
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    const rows = [
      ...(container.current?.querySelectorAll<HTMLElement>('[data-search-result]') ?? []),
    ];
    const index = rows.indexOf(document.activeElement as HTMLElement);
    if (index === -1 && event.target !== input.current) return;
    event.preventDefault();
    const next = event.key === 'ArrowDown' ? index + 1 : index - 1;
    if (next < 0) input.current?.focus();
    else rows[Math.min(next, rows.length - 1)]?.focus();
  };

  const indexing = hydration.total > 0 && hydration.done < hydration.total;
  const shown = query ? state : { status: 'idle' as const };
  return (
    // The keys are handled here so they work from the input and from the results.
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions
    <div ref={container} className="flex h-full flex-col" onKeyDown={onKeyDown}>
      <div className="px-3 pb-2">
        <div className="flex items-center gap-1 border border-input-border bg-input pr-1 focus-within:border-focus">
          <input
            ref={input}
            type="search"
            aria-label="Search in gists"
            placeholder="Search"
            value={query}
            onChange={(e) => set({ query: e.target.value })}
            className="h-6 min-w-0 flex-1 bg-transparent px-1.5 text-input-fg outline-none placeholder:text-muted"
          />
          <Toggle
            label="Match Case"
            icon="case-sensitive"
            on={matchCase}
            onClick={() => set({ matchCase: !matchCase })}
          />
          <Toggle
            label="Match Whole Word"
            icon="whole-word"
            on={wholeWord}
            onClick={() => set({ wholeWord: !wholeWord })}
          />
          <Toggle
            label="Use Regular Expression"
            icon="regex"
            on={regex}
            onClick={() => set({ regex: !regex })}
          />
        </div>
        <p role="status" className="mt-1.5 text-xs text-muted" data-testid="search-summary">
          {shown.status === 'searching' && 'Searching…'}
          {shown.status === 'done' && summary(shown.outcome)}
          {shown.status === 'idle' && 'Searches the files stored in this browser. No API requests.'}
        </p>
        {shown.status === 'error' && (
          <p role="alert" className="mt-1 text-xs text-error">
            {shown.message}
          </p>
        )}
        {shown.status === 'done' && shown.outcome.result.limited && (
          <p className="mt-1 text-xs text-warning">
            Only part of the matches are listed. Narrow the search to see the rest.
          </p>
        )}
        {(indexing || (shown.status === 'done' && shown.outcome.missing > 0)) && (
          <p className="mt-1 text-xs text-warning" data-testid="search-partial">
            {indexing
              ? `Results may be incomplete: still indexing (${hydration.done}/${hydration.total}).`
              : notSearched(shown.status === 'done' ? shown.outcome.missing : 0)}
          </p>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        {shown.status === 'done' && <Results key={query} outcome={shown.outcome} />}
      </div>
    </div>
  );
}
