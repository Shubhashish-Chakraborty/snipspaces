/** Ranking for Quick Open (Ctrl/Cmd+P): files found by name, gist title, folder or tag. */
import { displayTitle } from '@snipspaces/shared/description';
import type { DraftRecord, GistRecord } from '@/lib/db/schema';
import { fuzzyScore } from '@/lib/fuzzy';

export interface FileItem {
  gistId: string;
  filename: string;
  title: string;
  folders: string[];
  tags: string[];
  isPublic: boolean;
  updatedAt: string;
}

export interface RankedFile {
  item: FileItem;
  /** Matched characters in the file name, for highlighting. */
  positions: number[];
}

export function fileItems(gists: GistRecord[], drafts: DraftRecord[]): FileItem[] {
  return gists.flatMap((gist) => {
    const saved = gist.files.map((f) => f.filename);
    const added = drafts
      .filter((d) => d.gistId === gist.id && d.isNew && !saved.includes(d.filename))
      .map((d) => d.filename);
    const names = [...saved, ...added];
    const title = displayTitle(gist.parsed, names, gist.id);
    return names.map((filename) => ({
      gistId: gist.id,
      filename,
      title,
      folders: gist.parsed.folders,
      tags: gist.parsed.tags,
      isPublic: gist.public,
      updatedAt: gist.updatedAt,
    }));
  });
}

/** Best matches first; with no query, the most recently updated. */
export function rankFiles(items: readonly FileItem[], query: string, limit = 50): RankedFile[] {
  if (!query.trim()) {
    return [...items]
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, limit)
      .map((item) => ({ item, positions: [] }));
  }
  const ranked: (RankedFile & { score: number })[] = [];
  for (const item of items) {
    const name = fuzzyScore(query, item.filename);
    const path = `${[...item.folders, item.title].join('/')} ${item.filename}`;
    const tags = item.tags.map((t) => `#${t}`).join(' ');
    const score = Math.max(
      name ? name.score + 12 : Number.NEGATIVE_INFINITY, // the file name matters most
      fuzzyScore(query, item.title)?.score ?? Number.NEGATIVE_INFINITY,
      fuzzyScore(query, path)?.score ?? Number.NEGATIVE_INFINITY,
      tags
        ? (fuzzyScore(query, tags)?.score ?? Number.NEGATIVE_INFINITY)
        : Number.NEGATIVE_INFINITY,
    );
    if (score === Number.NEGATIVE_INFINITY) continue;
    ranked.push({ item, positions: name?.positions ?? [], score });
  }
  return ranked
    .sort((a, b) => b.score - a.score || b.item.updatedAt.localeCompare(a.item.updatedAt))
    .slice(0, limit)
    .map(({ item, positions }) => ({ item, positions }));
}
