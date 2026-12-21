/**
 * How a gist's description gives flat gists virtual folders and tags:
 *
 *   [[Folder/Sub]] Any text at all #tag1 #tag2
 *
 * Only the `[[…]]` marker at the very start makes folders. Everything else is shown as written:
 * slashes, hyphens and brackets mean nothing, so descriptions written on github.com are never
 * reorganised (D-074).
 *
 * 1. `#words` at the end are tags. A tag needs a letter: "issue #42" stays text.
 * 2. A leading `[[a/b]]` is the folder path; `[[]]` is no folder (it lets the text itself start
 *    with `[[`).
 * 3. What is left is the title; an empty one falls back to the first filename (`displayTitle`).
 */

export interface ParsedDescription {
  folders: string[];
  title: string;
  tags: string[];
}

const MARKER = /^\[\[([^[\]]*)\]\]/;
const LAST_TAG = /(?:^|\s)#([\p{L}\p{N}_-]+)\s*$/u;
const HAS_LETTER = /[\p{L}_]/u;
const TAG_NAME = /^[\p{L}\p{N}_-]+$/u;

function normalizeSpace(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/** Splits a user-typed folder path like "Work / Infra/" into clean segments. */
export function sanitizeFolders(input: string[] | string): string[] {
  const parts = typeof input === 'string' ? input.split('/') : input;
  return parts.map((s) => normalizeSpace(s.replace(/[/[\]]/g, ' '))).filter(Boolean);
}

/** The two things a person edits: the folder path and their own text (tags included). */
export function splitDescription(description: string | null | undefined): {
  folder: string;
  text: string;
} {
  const all = (description ?? '').trim();
  const marker = MARKER.exec(all);
  if (!marker) return { folder: '', text: all };
  return {
    folder: sanitizeFolders(marker[1] ?? '').join('/'),
    text: all.slice(marker[0].length).trim(),
  };
}

/** The inverse of `splitDescription`: what is saved on GitHub. */
export function composeDescription(folder: string | string[], text: string): string {
  const path = sanitizeFolders(folder).join('/');
  const rest = text.trim();
  // Text that itself starts like a marker must not be read as one.
  const marker = path !== '' || MARKER.test(rest) ? `[[${path}]]` : '';
  return marker && rest ? `${marker} ${rest}` : marker || rest;
}

export function parseDescription(description: string | null | undefined): ParsedDescription {
  const { folder, text } = splitDescription(description);
  let title = normalizeSpace(text);

  const tags: string[] = [];
  for (let match = LAST_TAG.exec(title); match; match = LAST_TAG.exec(title)) {
    const tag = match[1] ?? '';
    if (!HAS_LETTER.test(tag)) break;
    tags.unshift(tag);
    title = title.slice(0, match.index).trimEnd();
  }
  return { folders: folder ? folder.split('/') : [], title, tags: [...new Set(tags)] };
}

export function serializeDescription(parts: ParsedDescription): string {
  const tags = [...new Set(parts.tags.filter((t) => TAG_NAME.test(t) && HAS_LETTER.test(t)))];
  const text = [normalizeSpace(parts.title), ...tags.map((t) => `#${t}`)].filter(Boolean).join(' ');
  return composeDescription(parts.folders, text);
}

/** Changes only the folder ("Move to folder", drag and drop). */
export function moveToFolders(description: string | null, folders: string[]): string {
  return composeDescription(folders, splitDescription(description).text);
}

/** Title shown in the UI: the parsed title, else the first filename, else the id. */
export function displayTitle(parsed: ParsedDescription, filenames: string[], id: string): string {
  if (parsed.title !== '') return parsed.title;
  return filenames[0] ?? id;
}
