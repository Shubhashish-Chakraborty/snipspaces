import { displayTitle } from '@snipspaces/shared/description';
import { useLiveQuery } from 'dexie-react-hooks';
import { Codicon } from '@/components/ui/Codicon';
import { Tooltip } from '@/components/ui/Tooltip';
import { visibilityOf } from '@/components/ui/visibility';
import { ConflictTab } from '@/features/conflict/ConflictTab';
import { DiffTab } from '@/features/diff/DiffTab';
import { versionLabel } from '@/features/diff/version-label';
import { SettingsView } from '@/features/settings/SettingsView';
import { WelcomeView } from '@/features/welcome/WelcomeView';
import { db } from '@/lib/db/schema';
import { isMarkdownFile, usePreview } from '@/stores/preview';
import { useTabs, type Tab } from '@/stores/tabs';
import { FileEditor } from './FileEditor';
import { TabStrip } from './TabStrip';

function PreviewButton({ tabKey }: { tabKey: string }) {
  const open = usePreview((s) => s.open.has(tabKey));
  return (
    <Tooltip content={open ? 'Close Preview' : 'Open Preview to the Side'}>
      <button
        type="button"
        aria-label="Open Preview to the Side"
        aria-pressed={open}
        onClick={() => usePreview.getState().toggle(tabKey)}
        className={`ml-auto flex h-5 w-5 shrink-0 items-center justify-center rounded-sm ${open ? 'bg-list-hover text-fg' : 'hover:bg-list-hover'}`}
      >
        <Codicon name="open-preview" />
      </button>
    </Tooltip>
  );
}

/** Where the tab's content comes from: folders › gist › file (or what is being compared). */
function Breadcrumbs({ tab }: { tab: Tab }) {
  const gistId = tab.gistId ?? '';
  const gist = useLiveQuery(() => db.gists.get(gistId), [gistId]);
  if (!gist) return <nav aria-label="Breadcrumbs" className="h-[22px] shrink-0" />;
  const title = displayTitle(
    gist.parsed,
    gist.files.map((f) => f.filename),
    gist.id,
  );
  const visibility = visibilityOf(gist.public);
  const last =
    tab.kind === 'conflict'
      ? 'Resolve conflict'
      : tab.kind === 'diff'
        ? `${tab.filename ?? ''} (${versionLabel(tab.from ?? null)} → ${versionLabel(tab.to ?? 'current')})`
        : (tab.filename ?? '');
  const crumbs = [...gist.parsed.folders, title, last];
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
      {tab.kind === 'file' && isMarkdownFile(tab.filename ?? '') && (
        <PreviewButton tabKey={tab.key} />
      )}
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
      {active?.gistId ? (
        <>
          <Breadcrumbs tab={active} />
          <div
            role="tabpanel"
            aria-label={active.filename ?? 'Resolve conflict'}
            className="min-h-0 flex-1"
          >
            {active.kind === 'conflict' ? (
              <ConflictTab key={active.key} gistId={active.gistId} />
            ) : active.kind === 'diff' && active.filename ? (
              <DiffTab
                key={active.key}
                tabKey={active.key}
                gistId={active.gistId}
                filename={active.filename}
                from={active.from ?? null}
                to={active.to ?? 'current'}
              />
            ) : active.filename ? (
              <FileEditor
                key={active.key}
                gistId={active.gistId}
                filename={active.filename}
                tabKey={active.key}
              />
            ) : null}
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
