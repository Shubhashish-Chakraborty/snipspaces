import { useEffect, useState } from 'react';
import { describeEngineError, type OpenResult } from '@/lib/sync/engine';
import { engine } from '@/lib/sync/instance';

export type FileLoad =
  | { status: 'loading' }
  | { status: 'ready'; result: OpenResult }
  | { status: 'error'; message: string };

/**
 * Asks the engine for a file's content (it downloads it when it is not cached yet), again whenever
 * the saved content changes.
 */
export function useFileLoad(
  gistId: string,
  filename: string,
  contentKey: string | undefined,
  hasContent: boolean,
): FileLoad {
  const [load, setLoad] = useState<FileLoad>({ status: 'loading' });
  useEffect(() => {
    let cancelled = false;
    engine.openFile(gistId, filename).then(
      (result) => {
        if (!cancelled) setLoad({ status: 'ready', result });
      },
      (error: unknown) => {
        if (!cancelled) setLoad({ status: 'error', message: describeEngineError(error) });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [gistId, filename, contentKey, hasContent]);
  return load;
}
