/**
 * Full-text search off the main thread. It reads the cached files from IndexedDB itself, keeps them
 * in memory until told they changed, and scans them. No network: searching costs no API quota.
 */
import { db } from '@/lib/db/schema';
import { buildCorpus, type Corpus } from '@/lib/search/corpus';
import { search } from '@/lib/search/search-core';
import type { SearchReply, SearchRequest } from './protocol';

let corpus: Promise<Corpus> | null = null;

async function load(): Promise<Corpus> {
  const [gists, files, drafts] = await Promise.all([
    db.gists.toArray(),
    db.files.toArray(),
    db.drafts.toArray(),
  ]);
  return buildCorpus(gists, files, drafts);
}

function reply(message: SearchReply): void {
  self.postMessage(message);
}

async function handle(request: SearchRequest): Promise<void> {
  if (request.type === 'invalidate') {
    corpus = null;
    return;
  }
  const { id, options } = request;
  try {
    corpus ??= load();
    const { docs, missing } = await corpus;
    const started = performance.now();
    const result = search(docs, options);
    const ms = performance.now() - started;
    reply({ type: 'result', id, result, ms, searched: docs.length, missing });
  } catch (error) {
    corpus = null;
    reply({ type: 'error', id, message: error instanceof Error ? error.message : 'Search failed' });
  }
}

self.onmessage = (event: MessageEvent<SearchRequest>) => {
  void handle(event.data);
};
