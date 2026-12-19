/**
 * The picker at the top of the window: command palette, Quick Open and language picker. A native
 * <dialog> (focus trap, Escape) around cmdk (listbox with keyboard selection). Ranking is ours, so
 * only the best 50 rows are rendered however large the library is.
 */
import { Command } from 'cmdk';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Codicon } from '@/components/ui/Codicon';
import { FileIcon } from '@/components/ui/FileIcon';
import { visibilityOf } from '@/components/ui/visibility';
import { editorBridge } from '@/features/editor/editor-bridge';
import { db } from '@/lib/db/schema';
import { fuzzyScore } from '@/lib/fuzzy';
import { usePalette, type PaletteMode } from '@/stores/palette';
import { useTabs } from '@/stores/tabs';
import { buildCommands, targetIds } from './commands';
import { fileItems, rankFiles } from './quick-open';

interface Row {
  id: string;
  content: ReactNode;
  run: () => void;
}

const PLACEHOLDER: Record<PaletteMode, string> = {
  commands: 'Type the name of a command',
  files: 'Search files by name, title, folder or #tag',
  languages: 'Select a language mode',
};
const LABEL: Record<PaletteMode, string> = {
  commands: 'Command Palette',
  files: 'Go to File',
  languages: 'Change Language Mode',
};

function Highlight({ text, positions }: { text: string; positions: number[] }) {
  const parts: ReactNode[] = [];
  let end = 0;
  for (const at of positions) {
    parts.push(
      text.slice(end, at),
      <mark key={at} className="bg-transparent font-bold text-inherit underline">
        {text.charAt(at)}
      </mark>,
    );
    end = at + 1;
  }
  parts.push(text.slice(end));
  return <>{parts}</>;
}

function useRows(mode: PaletteMode, query: string): Row[] | null {
  const ids = useMemo(() => targetIds(), []);
  const gists = useLiveQuery(() => (mode === 'files' ? db.gists.toArray() : []), [mode]);
  const drafts = useLiveQuery(() => (mode === 'files' ? db.drafts.toArray() : []), [mode]);
  const target = useLiveQuery(
    async () => (ids.gistId ? ((await db.gists.get(ids.gistId)) ?? null) : null),
    [ids.gistId],
  );
  const files = useMemo(() => (gists && drafts ? fileItems(gists, drafts) : null), [gists, drafts]);

  return useMemo(() => {
    if (mode === 'files') {
      if (!files) return null;
      return rankFiles(files, query).map(({ item, positions }) => {
        const visibility = visibilityOf(item.isPublic);
        return {
          id: `${item.gistId}/${item.filename}`,
          run: () => useTabs.getState().openFile(item.gistId, item.filename),
          content: (
            <>
              <FileIcon filename={item.filename} />
              <span className="truncate">
                <Highlight text={item.filename} positions={positions} />
              </span>
              <span className="ml-auto truncate pl-3 text-xs text-muted group-data-[selected=true]:text-list-active-fg">
                {[...item.folders, item.title].join(' / ')}
              </span>
              <Codicon
                name={visibility.icon}
                label={visibility.description}
                className={`shrink-0 ${item.isPublic ? '' : 'text-warning'}`}
              />
            </>
          ),
        };
      });
    }

    if (mode === 'commands' && target === undefined) return null; // still looking up the gist
    const options =
      mode === 'commands'
        ? buildCommands({ gist: target ?? undefined, filename: ids.filename }).map((c) => ({
            id: c.id,
            title: c.title,
            hint: c.keys,
            run: c.run,
          }))
        : (editorBridge.current()?.languages() ?? []).map((language) => ({
            id: language.id,
            title: language.name,
            hint: undefined,
            run: () => editorBridge.current()?.setLanguage(language.id),
          }));
    return options
      .map((option) => ({ option, match: fuzzyScore(query, option.title) }))
      .filter((r) => r.match !== null)
      .sort((a, b) => (query.trim() ? (b.match?.score ?? 0) - (a.match?.score ?? 0) : 0))
      .map(({ option, match }) => ({
        id: option.id,
        run: option.run,
        content: (
          <>
            <span className="truncate">
              <Highlight text={option.title} positions={match?.positions ?? []} />
            </span>
            {option.hint !== undefined && (
              <kbd className="ml-auto pl-3 font-mono text-xs text-muted group-data-[selected=true]:text-list-active-fg">
                {option.hint}
              </kbd>
            )}
          </>
        ),
      }));
  }, [mode, query, files, target, ids.filename]);
}

function Palette({ mode }: { mode: PaletteMode }) {
  const close = usePalette((s) => s.close);
  const ref = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const rows = useRows(mode, query);
  // The selected row is ours, not cmdk's: after typing it is always the best match (Enter right
  // after typing must run what is shown first), until the arrows move it.
  const [picked, setPicked] = useState('');
  const selected = rows?.some((row) => row.id === picked) ? picked : (rows?.[0]?.id ?? '');

  // A layout effect, so close() runs while the dialog is still in the document: only then does the
  // browser hand focus back to where it was (the editor, usually).
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    // showModal() focuses the first focusable element, which is cmdk's wrapper, not the input.
    inputRef.current?.focus();
    return () => dialog?.close();
  }, []);

  const choose = useCallback(
    (row: Row) => {
      close();
      // Let the picker close and focus return to the editor before the command acts.
      setTimeout(row.run, 0);
    },
    [close],
  );

  // Enter pressed while the list was still loading must not be lost.
  const enterWaiting = useRef(false);
  useEffect(() => {
    if (!enterWaiting.current || rows === null) return;
    enterWaiting.current = false;
    if (rows[0]) choose(rows[0]);
  }, [rows, choose]);

  return (
    // Clicking the dimmed backdrop closes; keyboard users press Escape.
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions
    <dialog
      ref={ref}
      aria-label={LABEL[mode]}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      onClick={(event) => {
        if (event.target === ref.current) close();
      }}
      className="mx-auto mt-[10vh] mb-auto w-[600px] max-w-[92vw] border border-menu-border bg-menu p-0 text-menu-fg shadow-xl backdrop:bg-transparent"
    >
      <Command
        shouldFilter={false}
        label={LABEL[mode]}
        value={selected}
        onValueChange={setPicked}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && rows === null) enterWaiting.current = true;
        }}
        loop
      >
        <Command.Input
          ref={inputRef}
          value={query}
          onValueChange={(value) => {
            setQuery(value);
            setPicked('');
          }}
          placeholder={PLACEHOLDER[mode]}
          aria-label={LABEL[mode]}
          className="h-8 w-full border-b border-menu-border bg-input px-3 text-input-fg outline-none placeholder:text-muted focus:border-focus"
        />
        <Command.List label="Results" className="max-h-[50vh] overflow-auto py-1">
          {rows !== null && rows.length === 0 && (
            <Command.Empty className="px-3 py-1 text-muted">No matching results</Command.Empty>
          )}
          {rows?.map((row) => (
            <Command.Item
              key={row.id}
              value={row.id}
              onSelect={() => choose(row)}
              className="group flex h-7 cursor-pointer items-center gap-2 px-3 data-[selected=true]:bg-menu-selection data-[selected=true]:text-list-active-fg"
            >
              {row.content}
            </Command.Item>
          ))}
        </Command.List>
      </Command>
    </dialog>
  );
}

export function PaletteHost() {
  const mode = usePalette((s) => s.mode);
  return mode ? <Palette key={mode} mode={mode} /> : null;
}
