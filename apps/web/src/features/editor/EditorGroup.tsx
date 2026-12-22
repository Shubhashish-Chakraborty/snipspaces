import { displayTitle } from '@snipspaces/shared/description';
import { useLiveQuery } from 'dexie-react-hooks';
import { Codicon } from '@/components/ui/Codicon';
import { Tooltip } from '@/components/ui/Tooltip';
import { visibilityOf } from '@/components/ui/visibility';
import { previewToggle } from '@/features/actions';
import { ConflictTab } from '@/features/conflict/ConflictTab';
import { DiffTab } from '@/features/diff/DiffTab';
import { versionLabel } from '@/features/diff/version-label';
import { MarkdownTab } from '@/features/markdown/MarkdownTab';
import { SettingsView } from '@/features/settings/SettingsView';
import { Festive } from '@/features/festive/Festive';
import { WelcomeView } from '@/features/welcome/WelcomeView';
import { keys } from '@/features/shortcut-keys';
import { db } from '@/lib/db/schema';
import { isMarkdownFile } from '@/lib/markdown';
import { useTabs, type Tab } from '@/stores/tabs';
import { FileEditor } from './FileEditor';
import { TabStrip } from './TabStrip';

/** Switches between a Markdown file and its preview tab. */
function PreviewButton({ label, icon }: { label: string; icon: string }) {
  return (
    <Tooltip content={`${label} (${keys.preview})`}>
      <button
        type="button"
        aria-label={label}
        onClick={() => previewToggle()?.()}
        className="ml-auto flex h-5 w-5 shrink-0 items-center justify-center rounded-sm hover:bg-list-hover"
      >
        <Codicon name={icon} />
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
        <PreviewButton label="Open Markdown Preview" icon="open-preview" />
      )}
      {tab.kind === 'markdown' && <PreviewButton label="Show Source" icon="go-to-file" />}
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
            ) : active.kind === 'markdown' && active.filename ? (
              <MarkdownTab
                key={active.key}
                tabKey={active.key}
                gistId={active.gistId}
                filename={active.filename}
              />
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
        <div className="relative flex min-h-0 flex-1 flex-col">
          <div
            role={tabs.length ? 'tabpanel' : 'region'}
            aria-label="Welcome"
            className="min-h-0 flex-1 overflow-auto"
          >
            <WelcomeView />
          </div>
          <Festive />
        </div>
      )}
    </section>
  );
}
