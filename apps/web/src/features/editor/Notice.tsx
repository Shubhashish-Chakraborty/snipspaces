/** Placeholders an editor tab shows instead of content: loading, or why there is nothing to show. */
import type { ReactNode } from 'react';
import { Codicon } from '@/components/ui/Codicon';

export function Notice({ icon, children }: { icon: string; children: ReactNode }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center">
      <Codicon name={icon} className="text-3xl! text-muted" />
      {children}
    </div>
  );
}

export function EditorLoading() {
  return (
    <div aria-busy="true" aria-label="Loading editor" className="h-full p-4">
      <div className="h-3 w-1/3 animate-pulse bg-list-hover motion-reduce:animate-none" />
    </div>
  );
}
