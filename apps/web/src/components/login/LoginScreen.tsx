import { Festive } from '@/features/festive/Festive';
import { LOGIN_URL } from '@/lib/api/session';
import { Footer } from '../legal/Footer';
import { Logo } from '../ui/Logo';

interface LoginScreenProps {
  /** Error from a failed sign-in redirect (already mapped to user-facing copy). */
  error?: string | undefined;
  /** Neutral notice, e.g. after signing out. */
  notice?: string | undefined;
}

export function LoginScreen({ error, notice }: LoginScreenProps) {
  return (
    <div className="relative flex h-full flex-col items-center justify-between overflow-hidden bg-editor px-6 py-10 text-editor-fg">
      <div aria-hidden="true" />
      <main className="flex w-full max-w-sm flex-col items-center text-center">
        <div className="mb-4">
          <Logo size={112} festive />
        </div>
        <h1 className="mb-2 text-4xl font-light tracking-tight">SnipSpaces</h1>
        <p className="mb-8 text-muted">A real workspace for your GitHub Gists.</p>

        {error && (
          <p
            role="alert"
            className="mb-4 w-full border border-error px-3 py-2 text-left text-error"
          >
            {error}
          </p>
        )}
        {notice && !error && (
          <p role="status" className="mb-4 w-full border border-border px-3 py-2 text-left">
            {notice}
          </p>
        )}

        <a
          href={LOGIN_URL}
          className="inline-flex h-9 w-full items-center justify-center gap-2 bg-button px-4 text-button-fg no-underline hover:bg-button-hover focus-visible:outline-offset-2"
        >
          Continue with GitHub
        </a>

        <p className="mt-4 text-xs text-muted">
          Only the <code className="font-mono">gist</code> scope: read and write your gists. No
          repositories.
        </p>
        <p className="mt-2 text-xs text-muted">
          Your gists stay on GitHub. SnipSpaces stores none of them on a server.
        </p>
        <p className="mt-4 text-xs text-muted">
          By continuing you agree to the{' '}
          <a href="/terms" className="underline">
            Terms of Service
          </a>{' '}
          and the{' '}
          <a href="/privacy" className="underline">
            Privacy Policy
          </a>
          .
        </p>
      </main>
      <div className="text-center">
        <Footer />
      </div>
      <Festive />
    </div>
  );
}
