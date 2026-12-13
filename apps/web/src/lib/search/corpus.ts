/** Turns the cached library into what the search scans: saved content with drafts on top. */
import { displayTitle } from '@snipspaces/shared/description';
import type { DraftRecord, FileRecord, GistRecord } from '@/lib/db/schema';
import { isTextFile } from '@/lib/sync/text-files';
import type { SearchDoc } from './search-core';

export interface Corpus {
  /** Most recently updated gists first: the order results are shown in. */
  docs: SearchDoc[];
  /** Text files whose content is not (fully) in the browser, so they are not searched. */
  missing: number;
}

export function buildCorpus(
  gists: GistRecord[],
  files: FileRecord[],
  drafts: DraftRecord[],
): Corpus {
  const saved = new Map(files.map((f) => [`${f.gistId}/${f.filename}`, f]));
  const edited = new Map(drafts.map((d) => [`${d.gistId}/${d.filename}`, d]));
  const docs: SearchDoc[] = [];
  let missing = 0;

  for (const gist of [...gists].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))) {
    const names = gist.files.map((f) => f.filename);
    const added = drafts
      .filter((d) => d.gistId === gist.id && d.isNew && !names.includes(d.filename))
      .map((d) => d.filename);
    const title = displayTitle(gist.parsed, [...names, ...added], gist.id);
    for (const filename of [...names, ...added]) {
      const key = `${gist.id}/${filename}`;
      const file = saved.get(key);
      if (file && !isTextFile(file)) continue;
      const content = edited.get(key)?.content ?? file?.content;
      if (content === undefined) {
        missing += 1;
        continue;
      }
      if (!edited.has(key) && file?.truncated === true) missing += 1; // only partly searchable
      docs.push({
        gistId: gist.id,
        title,
        folders: gist.parsed.folders,
        isPublic: gist.public,
        updatedAt: gist.updatedAt,
        filename,
        content: content.replace(/\r\n/g, '\n'),
      });
    }
  }
  return { docs, missing };
}
