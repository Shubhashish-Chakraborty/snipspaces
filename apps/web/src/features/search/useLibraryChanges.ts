/** Calls `onChange` (at most once a second) after the cached files, drafts or gists change. */
import { useEffect } from 'react';
import { db } from '@/lib/db/schema';

const INTERVAL_MS = 1000;

export function useLibraryChanges(onChange: () => void): void {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    // All writes happen on this thread, so table hooks see every change.
    const notify = () => {
      timer ??= setTimeout(() => {
        timer = undefined;
        onChange();
      }, INTERVAL_MS);
    };
    const hook = () => {
      notify(); // returns nothing: a hook's return value would change the write
    };
    const tables = [db.gists, db.files, db.drafts];
    for (const table of tables) {
      table.hook('creating', hook);
      table.hook('updating', hook);
      table.hook('deleting', hook);
    }
    return () => {
      clearTimeout(timer);
      for (const table of tables) {
        table.hook('creating').unsubscribe(hook);
        table.hook('updating').unsubscribe(hook);
        table.hook('deleting').unsubscribe(hook);
      }
    };
  }, [onChange]);
}
