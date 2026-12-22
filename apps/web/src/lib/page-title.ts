/** The browser tab's title while the workspace is open: what you are looking at comes first. */
import type { Tab } from '@/stores/tabs';

const APP = 'SnipSpaces';
const MAX_GIST_TITLE = 50;

function shorten(text: string): string {
  return text.length > MAX_GIST_TITLE ? `${text.slice(0, MAX_GIST_TITLE - 1)}…` : text;
}

/**
 * The file name comes first, because browser tabs cut the end off. The gist's name follows, and
 * "●" marks unsaved changes. `fallback` is used when nothing specific is open (Welcome, no tab).
 */
export function pageTitle(
  tab: { kind: Tab['kind']; filename?: string | undefined } | undefined,
  gistTitle: string | null,
  dirty: boolean,
  fallback: string,
): string {
  if (!tab || tab.kind === 'welcome') return fallback;
  if (tab.kind === 'settings') return `Settings | ${APP}`;
  const filename = tab.filename ?? '';
  const what =
    tab.kind === 'conflict'
      ? 'Conflict'
      : tab.kind === 'markdown'
        ? `Preview ${filename}`
        : tab.kind === 'diff'
          ? `Diff ${filename}`
          : filename;
  // A gist named after its only file would just repeat itself.
  const gist = gistTitle && gistTitle !== filename ? ` · ${shorten(gistTitle)}` : '';
  return `${dirty && tab.kind === 'file' ? '● ' : ''}${what}${gist} | ${APP}`;
}
