/**
 * Fuzzy (subsequence) matching with a score, for the explorer filter, Quick Open and the command
 * palette. "ngcf" matches "nginx.conf"; matches at word starts and runs of letters rank higher.
 */

export interface FuzzyMatch {
  score: number;
  /** Indices of the matched characters in the text, ascending. */
  positions: number[];
}

const BOUNDARY = /[\s/\\\-_.#:()[\]]/;

function bonusAt(text: string, index: number): number {
  if (index === 0) return 8;
  const previous = text.charAt(index - 1);
  if (BOUNDARY.test(previous)) return 6;
  const current = text.charAt(index);
  if (current !== current.toLowerCase() && previous === previous.toLowerCase()) return 5; // camelCase
  return 0;
}

/** True when the query's characters appear in order (spaces in the query are ignored). */
export function fuzzyMatch(query: string, text: string): boolean {
  const q = query.toLowerCase().replace(/\s+/g, '');
  if (!q) return true;
  const t = text.toLowerCase();
  let i = 0;
  for (const ch of t) {
    if (ch === q[i]) i += 1;
    if (i === q.length) return true;
  }
  return false;
}

/** The best-scoring alignment of `query` in `text`, or null when it does not match. */
export function fuzzyScore(query: string, text: string): FuzzyMatch | null {
  const q = query.toLowerCase().replace(/\s+/g, '');
  if (!q) return { score: 0, positions: [] };
  if (!fuzzyMatch(q, text)) return null;
  const t = text.toLowerCase();
  const n = Math.min(t.length, 400); // titles and names are short; bound the work anyway

  // best[i] = best score with query[0..j] matched and query[j] at text index i.
  let best = new Array<number>(n).fill(Number.NEGATIVE_INFINITY);
  const from: number[][] = [];
  for (let i = 0; i < n; i++) if (t[i] === q[0]) best[i] = 1 + bonusAt(text, i) - i * 0.05;

  for (let j = 1; j < q.length; j++) {
    const next = new Array<number>(n).fill(Number.NEGATIVE_INFINITY);
    const back = new Array<number>(n).fill(-1);
    // Best earlier position so far, for the non-consecutive case.
    let bestScore = Number.NEGATIVE_INFINITY;
    let bestIndex = -1;
    for (let i = 1; i < n; i++) {
      const candidate = (best[i - 2] ?? Number.NEGATIVE_INFINITY) + (i - 2) * 0.1;
      if (candidate > bestScore) {
        bestScore = candidate;
        bestIndex = i - 2;
      }
      if (t[i] !== q[j]) continue;
      const gapped = bestScore - (i - 1) * 0.1;
      const adjacent = (best[i - 1] ?? Number.NEGATIVE_INFINITY) + 6;
      const previous = adjacent >= gapped ? i - 1 : bestIndex;
      const score = Math.max(adjacent, gapped);
      if (score === Number.NEGATIVE_INFINITY) continue;
      next[i] = score + 1 + bonusAt(text, i);
      back[i] = previous;
    }
    best = next;
    from.push(back);
  }

  let end = -1;
  let score = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < n; i++) {
    if ((best[i] ?? Number.NEGATIVE_INFINITY) > score) {
      score = best[i] ?? score;
      end = i;
    }
  }
  if (end === -1) return null;

  const positions = [end];
  for (let j = from.length - 1; j >= 0; j--) {
    end = from[j]?.[end] ?? -1;
    positions.unshift(end);
  }
  if (t.includes(q)) score += 10; // a literal substring beats a scattered match
  return { score: score - t.length * 0.01, positions };
}
