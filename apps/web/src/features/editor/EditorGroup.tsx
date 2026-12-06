import { displayTitle } from '@snipspaces/shared/description';
import { useLiveQuery } from 'dexie-react-hooks';
import { Codicon } from '@/components/ui/Codicon';
import { visibilityOf } from '@/components/ui/visibility';
import { SettingsView } from '@/features/settings/SettingsView';
import { WelcomeView } from '@/features/welcome/WelcomeView';
import { db } from '@/lib/db/schema';
import { useTabs } from '@/stores/tabs';
import { FileEditor } from './FileEditor';
import { TabStrip } from './TabStrip';

function Breadcrumbs({ gistId, filename }: { gistId: string; filename: string }) {
  const gist = useLiveQuery(() => db.gists.get(gistId), [gistId]);
  if (!gist) return <nav aria-label="Breadcrumbs" className="h-[22px] shrink-0" />;
  const title = displayTitle(
    gist.parsed,
    gist.files.map((f) => f.filename),
    gist.id,
  );
  const visibility = visibilityOf(gist.public);
  const crumbs = [...gist.parsed.folders, title, filename];
  return (
    <nav
      aria-label="Breadcrumbs"
      className="flex h-[22px] shrink-0 items-center gap-1 overflow-hidden px-3 text-xs text-muted"
    >
      <Codicon
        name={gist.localOnly ? 'circle-large-outline' : visibility.icon}
        label={gist.localOnly ? 'Not saved to GitHub yet' : visibility.description}
        className={gist.public ? '' : 'text-warning'}
      />
      <ol className="flex min-w-0 items-center gap-1">
        {crumbs.map((crumb, i) => (
          <li key={`${i}-${crumb}`} className="flex min-w-0 items-center gap-1">
            {i > 0 && <Codicon name="chevron-right" />}
            <span className="truncate">{crumb}</span>
          </li>
        ))}
      </ol>
    </nav>
  );
}

export function EditorGroup() {
  const tabs = useTabs((s) => s.tabs);
  const activeKey = useTabs((s) => s.activeKey);
  const active = tabs.find((t) => t.key === activeKey);

  return (
    <section aria-label="Editor" className="flex h-full min-w-0 flex-col bg-editor text-editor-fg">
      {tabs.length > 0 && <TabStrip />}
      {active?.kind === 'file' && active.gistId && active.filename ? (
        <>
          <Breadcrumbs gistId={active.gistId} filename={active.filename} />
          <div role="tabpanel" aria-label={active.filename} className="min-h-0 flex-1">
            <FileEditor
              key={active.key}
              gistId={active.gistId}
              filename={active.filename}
              tabKey={active.key}
            />
          </div>
        </>
      ) : active?.kind === 'settings' ? (
        <div role="tabpanel" aria-label="Settings" className="min-h-0 flex-1 overflow-auto">
          <SettingsView />
        </div>
      ) : (
        <div
          role={tabs.length ? 'tabpanel' : 'region'}
          aria-label="Welcome"
          className="min-h-0 flex-1 overflow-auto"
        >
          <WelcomeView />
        </div>
      )}
    </section>
  );
}
