import { Footer } from './Footer';

interface LegalPageProps {
  kind: 'privacy' | 'terms';
}

/** Placeholder drafts. Phase 3 writes full drafts; both stay marked "needs legal review". */
export function LegalPage({ kind }: LegalPageProps) {
  const title = kind === 'privacy' ? 'Privacy' : 'Terms';
  return (
    <div className="h-full overflow-auto bg-editor text-editor-fg">
      <main className="mx-auto max-w-2xl px-6 py-12">
        <p className="mb-6">
          <a href="/">← Back to SnipSpaces</a>
        </p>
        <h1 className="mb-2 text-2xl font-semibold">{title}</h1>
        <p className="mb-6 border border-warning px-3 py-2 text-warning" role="note">
          Draft. Needs legal review.
        </p>
        {kind === 'privacy' ? (
          <div className="space-y-3">
            <p>Your gists stay on GitHub. SnipSpaces stores no gist content on any server.</p>
            <p>
              SnipSpaces caches your gists in your own browser (IndexedDB) so the app opens
              instantly. Signing out does not delete this cache yet; clearing site data in your
              browser does.
            </p>
            <p>
              The server keeps your GitHub access token only inside an encrypted, HttpOnly cookie in
              your browser. It is never readable by JavaScript and never logged.
            </p>
            <p>
              No analytics, no trackers, no third-party scripts. The only outside network calls go
              to GitHub.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            <p>
              SnipSpaces is provided as is, without warranty. You are responsible for the content of
              your gists.
            </p>
            <p>Secret gists are not private: anyone with the link can view them.</p>
          </div>
        )}
        <div className="mt-12 text-center">
          <Footer />
        </div>
      </main>
    </div>
  );
}
