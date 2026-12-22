import { displayTitle } from '@snipspaces/shared/description';
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect } from 'react';
import { db } from '@/lib/db/schema';
import { pageTitle } from '@/lib/page-title';
import { useTabs } from '@/stores/tabs';

/** Keeps the browser tab's title in step with the active tab; restores the old one on unmount. */
export function usePageTitle(): void {
  const tab = useTabs((s) => s.tabs.find((t) => t.key === s.activeKey));
  const gistId = tab?.gistId;
  const filename = tab?.filename;
  const info = useLiveQuery(
    async () => {
      if (!gistId) return null;
      const gist = await db.gists.get(gistId);
      const draft = filename ? await db.drafts.get([gistId, filename]) : undefined;
      return {
        gistTitle: gist
          ? displayTitle(
              gist.parsed,
              gist.files.map((f) => f.filename),
              gist.id,
            )
          : null,
        dirty: draft !== undefined,
      };
    },
    [gistId, filename],
    null,
  );

  const kind = tab?.kind;
  const gistTitle = info?.gistTitle ?? null;
  const dirty = info?.dirty ?? false;
  useEffect(() => {
    const original = document.title;
    document.title = pageTitle(kind ? { kind, filename } : undefined, gistTitle, dirty, original);
    return () => {
      document.title = original;
    };
  }, [kind, filename, gistTitle, dirty]);
}
