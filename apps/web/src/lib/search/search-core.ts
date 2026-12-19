/**
 * Full-text search over the cached files (runs inside the search worker; pure, so it is tested
 * directly). A plain scan: exact substrings like the editor's search, with Match Case, Whole Word
 * and Regex, and no index to build or keep in sync (DECISIONS.md D-046).
 */

export interface SearchDoc {
  gistId: string;
  title: string;
  folders: string[];
  isPublic: boolean;
  updatedAt: string;
  filename: string;
  /** Line endings already normalised to "\n". */
  content: string;
}

export interface SearchOptions {
  query: string;
  matchCase: boolean;
  wholeWord: boolean;
  regex: boolean;
}

export interface LineMatch {
  /** 1-based line and column of the first match on the line. */
  line: number;
  column: number;
  /** Length of that first match, to select it in the editor. */
  length: number;
  preview: string;
  /** Highlighted ranges within `preview`. */
  ranges: [number, number][];
}

export interface FileResult {
  gistId: string;
  title: string;
  folders: string[];
  isPublic: boolean;
  filename: string;
  matches: LineMatch[];
  /** All matches in the file, including ones beyond the shown lines. */
  matchCount: number;
}

export interface SearchResult {
  files: FileResult[];
  matchCount: number;
  fileCount: number;
  /** True when results were cut off at the limits. */
  limited: boolean;
}

export const MAX_RESULT_LINES = 1000;
const MAX_LINES_PER_FILE = 100;
const PREVIEW_LENGTH = 160;
const PREVIEW_LEAD = 30;

export class InvalidPatternError extends Error {
  override name = 'InvalidPatternError';
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const WORD = /[\p{L}\p{N}_]/u;

/** Browsers word this differently: always say it is the pattern that is wrong. */
export function patternProblem(browserMessage: string): string {
  return /regular expression/i.test(browserMessage)
    ? browserMessage
    : `Invalid regular expression: ${browserMessage}`;
}

export function buildPattern(options: SearchOptions): RegExp {
  const source = options.regex ? options.query : escapeRegExp(options.query);
  try {
    return new RegExp(source, options.matchCase ? 'gm' : 'gim');
  } catch (error) {
    throw new InvalidPatternError(
      patternProblem(error instanceof Error ? error.message : 'the pattern cannot be read'),
    );
  }
}

/** Matches within one line, honouring Whole Word; empty matches are ignored. */
function matchesInLine(line: string, pattern: RegExp, wholeWord: boolean): [number, number][] {
  const found: [number, number][] = [];
  pattern.lastIndex = 0;
  for (let match = pattern.exec(line); match; match = pattern.exec(line)) {
    const start = match.index;
    const end = start + match[0].length;
    if (end === start) {
      pattern.lastIndex = start + 1; // never loop on a zero-length match
      continue;
    }
    if (wholeWord && (WORD.test(line.charAt(start - 1)) || WORD.test(line.charAt(end)))) {
      pattern.lastIndex = start + 1;
      continue;
    }
    found.push([start, end]);
  }
  return found;
}

function toLineMatch(line: string, number: number, ranges: [number, number][]): LineMatch {
  const [first = [0, 0]] = ranges;
  const indent = line.length - line.trimStart().length;
  // Start the preview at the text, or shortly before a match far to the right.
  const start =
    first[0] > PREVIEW_LENGTH - PREVIEW_LEAD ? first[0] - PREVIEW_LEAD : Math.min(indent, first[0]);
  const preview = line.slice(start, start + PREVIEW_LENGTH);
  return {
    line: number,
    column: first[0] + 1,
    length: first[1] - first[0],
    preview,
    ranges: ranges
      .map(([a, b]): [number, number] => [a - start, Math.min(b - start, preview.length)])
      .filter(([a]) => a >= 0 && a < preview.length),
  };
}

/** `docs` in the order results should appear (most recently updated first). */
export function search(docs: readonly SearchDoc[], options: SearchOptions): SearchResult {
  const result: SearchResult = { files: [], matchCount: 0, fileCount: 0, limited: false };
  if (!options.query) return result;
  const pattern = buildPattern(options);
  const linePattern = new RegExp(pattern.source, pattern.flags.replace('m', ''));
  let shownLines = 0;

  for (const doc of docs) {
    pattern.lastIndex = 0;
    if (!pattern.test(doc.content)) continue; // fast skip for the files without any match

    const lines: LineMatch[] = [];
    let count = 0;
    let number = 0;
    for (const line of doc.content.split('\n')) {
      number += 1;
      const ranges = matchesInLine(line, linePattern, options.wholeWord);
      if (ranges.length === 0) continue;
      count += ranges.length;
      if (lines.length < MAX_LINES_PER_FILE && shownLines < MAX_RESULT_LINES) {
        lines.push(toLineMatch(line, number, ranges));
        shownLines += 1;
      } else {
        result.limited = true;
      }
    }
    if (count === 0) continue;
    result.matchCount += count;
    result.fileCount += 1;
    if (lines.length > 0) {
      const { gistId, title, folders, isPublic, filename } = doc;
      result.files.push({
        gistId,
        title,
        folders,
        isPublic,
        filename,
        matches: lines,
        matchCount: count,
      });
    }
  }
  return result;
}
