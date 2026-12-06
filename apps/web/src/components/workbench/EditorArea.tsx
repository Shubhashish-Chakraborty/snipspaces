import { Codicon } from '../ui/Codicon';

/** Tab strip, breadcrumbs and the Welcome page. Tabs and Monaco arrive in Phase 1. */
export function EditorArea() {
  return (
    <section aria-label="Editor" className="flex h-full min-w-0 flex-col bg-editor text-editor-fg">
      <div role="tablist" aria-label="Open editors" className="flex h-[35px] shrink-0 bg-tabs">
        <div
          role="tab"
          aria-selected="true"
          tabIndex={0}
          className="flex h-full items-center gap-1.5 border-r border-border bg-tab-active pr-3 pl-3 text-tab-active-fg"
        >
          <Codicon name="info" className="text-link" />
          Welcome
        </div>
      </div>
      <nav
        aria-label="Breadcrumbs"
        className="flex h-[22px] shrink-0 items-center px-3 text-xs text-muted"
      >
        Welcome
      </nav>
      <div role="tabpanel" aria-label="Welcome" className="min-h-0 flex-1 overflow-auto">
        <div className="mx-auto max-w-3xl px-10 py-16">
          <h1 className="text-3xl font-light">SnipSpaces</h1>
          <p className="mt-1 text-lg text-muted">A real workspace for your GitHub Gists.</p>
          <div className="mt-10 grid gap-10 sm:grid-cols-2">
            <div>
              <h2 className="mb-2 text-base">Start</h2>
              <p className="text-muted">Creating and editing gists arrives in Phase 1.</p>
            </div>
            <div>
              <h2 className="mb-2 text-base">Recent</h2>
              <p className="text-muted">Your recently opened gists will be listed here.</p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
