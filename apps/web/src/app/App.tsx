import { AUTH_ERROR_MESSAGES, isAuthErrorCode } from '@snipspaces/shared/api-types';
import { useEffect, useState } from 'react';
import { LegalPage } from '@/components/legal/LegalPage';
import { LoginScreen } from '@/components/login/LoginScreen';
import { Workbench } from '@/components/workbench/Workbench';
import { useSessionStore } from '@/stores/session';

/** Reads `?auth_error=` once and removes it from the address bar. */
function useAuthError(): string | undefined {
  const [message] = useState(() => {
    const code = new URLSearchParams(window.location.search).get('auth_error');
    if (code === null) return undefined;
    return isAuthErrorCode(code) ? AUTH_ERROR_MESSAGES[code] : 'Sign-in failed. Please try again.';
  });
  useEffect(() => {
    if (message !== undefined) window.history.replaceState(null, '', window.location.pathname);
  }, [message]);
  return message;
}

function DesktopOnlyNotice() {
  return (
    <div className="fixed inset-0 z-[100] hidden flex-col items-center justify-center gap-2 bg-editor p-8 text-center text-editor-fg max-[899px]:flex">
      <p className="text-lg">SnipSpaces is built for desktop browsers.</p>
      <p className="text-muted">Make the window at least 900 pixels wide to continue.</p>
    </div>
  );
}

function Shell() {
  const state = useSessionStore((s) => s.state);
  const load = useSessionStore((s) => s.load);
  const authError = useAuthError();

  useEffect(() => {
    void load();
  }, [load]);

  switch (state.status) {
    case 'loading':
      return (
        <div aria-busy="true" aria-label="Loading SnipSpaces" className="flex h-full">
          <div className="h-full w-12 bg-activitybar" />
          <div className="h-full w-[300px] bg-sidebar" />
          <div className="h-full flex-1 bg-editor" />
        </div>
      );
    case 'anonymous':
      return <LoginScreen error={authError} notice={state.notice} />;
    case 'error':
      return <LoginScreen error={`${state.message} Reload the page to try again.`} />;
    case 'authenticated':
      return <Workbench user={state.user} />;
  }
}

export function App() {
  const path = window.location.pathname;
  return (
    <>
      <DesktopOnlyNotice />
      {path === '/privacy' ? (
        <LegalPage kind="privacy" />
      ) : path === '/terms' ? (
        <LegalPage kind="terms" />
      ) : (
        <Shell />
      )}
    </>
  );
}
