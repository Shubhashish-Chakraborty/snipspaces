/**
 * Editors debounce draft writes (~300 ms). Before saving to GitHub, pending drafts must be written,
 * so each mounted editor registers a flusher here.
 */
type Flusher = () => Promise<void>;

const flushers = new Set<Flusher>();

export function registerFlusher(flusher: Flusher): () => void {
  flushers.add(flusher);
  return () => flushers.delete(flusher);
}

export async function flushEditors(): Promise<void> {
  await Promise.all([...flushers].map((flush) => flush()));
}
