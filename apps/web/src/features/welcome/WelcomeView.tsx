import { displayTitle } from '@snipspaces/shared/description';
import { useLiveQuery } from 'dexie-react-hooks';
import { Codicon } from '@/components/ui/Codicon';
import { Logo } from '@/components/ui/Logo';
import { visibilityOf } from '@/components/ui/visibility';
import * as actions from '@/features/actions';
import { db } from '@/lib/db/schema';
import { useTabs } from '@/stores/tabs';
import { SHORTCUTS } from '../shortcuts';

export function WelcomeView() {
  const recent = useLiveQuery(
    () => db.gists.orderBy('updatedAt').reverse().limit(8).toArray(),
    [],
    [],
  );
  return (
    <div className="mx-auto max-w-4xl px-10 py-14">
      <div className="flex items-center gap-4">
        <Logo size={64} festive />
        <div>
          <h1 className="text-3xl font-light">SnipSpaces</h1>
          <p className="mt-1 text-lg text-muted">A real workspace for your GitHub Gists.</p>
        </div>
      </div>
      <div className="mt-10 grid gap-12 md:grid-cols-2">
        <div className="space-y-8">
          <section aria-labelledby="welcome-start">
            <h2 id="welcome-start" className="mb-2 text-base">
              Start
            </h2>
            <button
              type="button"
              className="flex items-center gap-2 text-link hover:underline"
              onClick={() => void actions.newGist()}
            >
              <Codicon name="new-file" /> New Gist…
            </button>
            <button
              type="button"
              className="mt-1 flex items-center gap-2 text-link hover:underline"
              onClick={() => useTabs.getState().openSpecial('settings')}
            >
              <Codicon name="settings-gear" /> Settings
            </button>
          </section>
          <section aria-labelledby="welcome-recent">
            <h2 id="welcome-recent" className="mb-2 text-base">
              Recently Updated
            </h2>
            {recent.length === 0 ? (
              <p className="text-muted">Your gists appear here once they are loaded.</p>
            ) : (
              <ul className="space-y-1">
                {recent.map((gist) => {
                  const first = gist.files[0]?.filename;
                  const visibility = visibilityOf(gist.public);
                  return (
                    <li key={gist.id}>
                      <button
                        type="button"
                        disabled={!first}
                        className="flex max-w-full items-center gap-2 text-left text-link hover:underline"
                        onClick={() => {
                          if (first) useTabs.getState().openFile(gist.id, first);
                        }}
                      >
                        <Codicon
                          name={visibility.icon}
                          label={visibility.description}
                          className={gist.public ? '' : 'text-warning'}
                        />
                        <span className="truncate">
                          {displayTitle(
                            gist.parsed,
                            gist.files.map((f) => f.filename),
                            gist.id,
                          )}
                        </span>
                        {gist.parsed.folders.length > 0 && (
                          <span className="truncate text-muted">
                            {gist.parsed.folders.join('/')}
                          </span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
        <section aria-labelledby="welcome-keys">
          <h2 id="welcome-keys" className="mb-2 text-base">
            Keyboard Shortcuts
          </h2>
          <dl className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-1.5">
            {SHORTCUTS.map((s) => (
              <div key={s.label} className="contents">
                <dt>{s.label}</dt>
                <dd>
                  <kbd className="rounded-sm border border-border px-1.5 py-0.5 font-mono text-xs">
                    {s.keys}
                  </kbd>
                </dd>
              </div>
            ))}
          </dl>
          <p className="mt-4 text-xs text-muted">
            Edits are kept in this browser as you type. Saving (Ctrl/Cmd+S) sends them to GitHub,
            and every save creates a revision in the gist’s history.
          </p>
        </section>
      </div>
    </div>
  );
}
