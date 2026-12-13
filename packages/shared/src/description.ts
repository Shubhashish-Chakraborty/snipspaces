/**
 * The description convention that gives flat gists virtual folders and tags:
 *
 *   <Folder/Sub/Title> - <notes> #tag1 #tag2
 *
 * Parsing rules (spec section 8):
 *  1. strip trailing `#tag` tokens (letters incl. unicode, digits, `_`, `-`);
 *  2. split the remainder at the first ` - ` into head and notes;
 *  3. if head contains `/` and no `://`, split it by `/`, trim, drop empty segments: the last segment
 *     is the title, the rest are folders;
 *  4. otherwise there are no folders and the title is the whole head;
 *  5. an empty title falls back to the first filename (done by `displayTitle`).
 *
 * `serialize` is the inverse: parse(serialize(parse(d))) equals parse(d) for every description d.
 */

export interface ParsedDescription {
  folders: string[];
  title: string;
  notes: string;
  tags: string[];
}

const TAG = /(?:^|\s)#([\p{L}\p{N}_-]+)\s*$/u;
const TRAILING_TAG = /(?:^|\s)#[\p{L}\p{N}_-]+$/u;
const NOTES_SEPARATOR = ' - ';

function normalizeSpace(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

export function parseDescription(description: string | null | undefined): ParsedDescription {
  let rest = normalizeSpace(description ?? '');

  const tags: string[] = [];
  for (let match = TAG.exec(rest); match; match = TAG.exec(rest)) {
    tags.unshift(match[1] ?? '');
    rest = rest.slice(0, match.index).trimEnd();
  }

  const separator = rest.indexOf(NOTES_SEPARATOR);
  const head = (separator === -1 ? rest : rest.slice(0, separator)).trim();
  const notes = separator === -1 ? '' : rest.slice(separator + NOTES_SEPARATOR.length).trim();

  if (head.includes('/') && !head.includes('://')) {
    const segments = head
      .split('/')
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    const title = segments.pop() ?? '';
    return { folders: segments, title, notes, tags: dedupe(tags) };
  }
  return { folders: [], title: head, notes, tags: dedupe(tags) };
}

function dedupe(tags: string[]): string[] {
  return [...new Set(tags)];
}

/** Builds a description from its parts. Folder and title segments must not contain `/`. */
export function serializeDescription(parts: ParsedDescription): string {
  const path = [...parts.folders, parts.title].map((s) => s.trim()).filter(Boolean);
  let head = path.join('/');
  // A lone title that contains '/' would be re-read as folders; nothing to escape it with, so a
  // title-only description keeps it verbatim only when it also contains '://'.
  if (parts.folders.length === 0 && head.includes('/') && !head.includes('://')) {
    head = head.replace(/\//g, '∕');
  }
  const notes = normalizeSpace(parts.notes);
  // A title ending in a tag-like token ("C #x") would be stripped as a tag on re-parse. A trailing
  // '/' protects it: the parser drops the empty segment it creates.
  if (!notes && TRAILING_TAG.test(head) && !head.includes('://')) head = `${head}/`;
  const tags = dedupe(parts.tags.filter((t) => /^[\p{L}\p{N}_-]+$/u.test(t)));
  let text = head;
  // "/ - notes" is the only way to write notes without a title that parses back the same way.
  if (notes) text = `${head === '' ? '/' : head}${NOTES_SEPARATOR}${notes}`;
  if (tags.length) text = `${text}${text ? ' ' : ''}${tags.map((t) => `#${t}`).join(' ')}`;
  return text;
}

/**
 * Rewrites only the folder path, keeping title, notes and tags ("Move to folder", drag and drop).
 * Returns null when the convention cannot express the result (a link in the title hides the path).
 * `fallbackTitle` (the first filename) names an untitled gist, so "Work" is not read as its title.
 */
export function moveToFolders(
  description: string | null,
  folders: string[],
  fallbackTitle: string,
): string | null {
  const parsed = parseDescription(description);
  const target = sanitizeFolders(folders);
  const fallback = normalizeSpace(fallbackTitle.replace(/\//g, ' ').replace(/\s+-\s+/g, '-'));
  const title = parsed.title === '' && target.length > 0 ? fallback : parsed.title;
  const moved = serializeDescription({ ...parsed, title, folders: target });
  const result = parseDescription(moved).folders;
  const landed = result.length === target.length && result.every((f, i) => f === target[i]);
  return landed ? moved : null;
}

/** Splits a user-typed folder path like "Work / Infra/" into clean segments. */
export function sanitizeFolders(input: string[] | string): string[] {
  const parts = typeof input === 'string' ? input.split('/') : input;
  return parts.map((s) => normalizeSpace(s.replace(/\//g, ' '))).filter(Boolean);
}

/** Title shown in the UI: the parsed title, else the first filename, else the id. */
export function displayTitle(parsed: ParsedDescription, filenames: string[], id: string): string {
  if (parsed.title !== '') return parsed.title;
  return filenames[0] ?? id;
}
