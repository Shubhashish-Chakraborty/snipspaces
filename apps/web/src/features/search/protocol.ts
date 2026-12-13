/** Messages between the search panel and its worker. */
import type { SearchOptions, SearchResult } from '@/lib/search/search-core';

export type SearchRequest =
  { type: 'search'; id: number; options: SearchOptions } | { type: 'invalidate' };

export type SearchReply =
  | {
      type: 'result';
      id: number;
      result: SearchResult;
      /** Time spent searching (not counting loading the files from the database). */
      ms: number;
      searched: number;
      missing: number;
    }
  | { type: 'error'; id: number; message: string };
