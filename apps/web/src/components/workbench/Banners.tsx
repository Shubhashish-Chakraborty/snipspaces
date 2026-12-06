import { useEffect, useState } from 'react';
import { LOGIN_URL } from '@/lib/api/session';
import { useSyncStatus } from '@/lib/sync/status';
import { Codicon } from '../ui/Codicon';

function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = String(m).padStart(h ? 2 : 1, '0');
  return h ? `${h}:${mm}:${String(s).padStart(2, '0')}` : `${mm}:${String(s).padStart(2, '0')}`;
}

function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active]);
  return now;
}

const bannerClass = 'flex shrink-0 items-center gap-2 border-b border-border px-3 py-1.5';

/** Workspace-wide notices: session expired, rate limited (with countdown), offline. */
export function Banners() {
  const authExpired = useSyncStatus((s) => s.authExpired);
  const phase = useSyncStatus((s) => s.phase);
  const rate = useSyncStatus((s) => s.rate);
  const paused = rate?.pausedUntil ?? null;
  const limited = (rate?.state === 'exhausted' || rate?.state === 'secondary') && paused !== null;
  const now = useNow(limited);

  return (
    <>
      {authExpired && (
        <div role="alert" className={`${bannerClass} bg-sidebar`}>
          <Codicon name="warning" className="text-warning" />
          <span className="flex-1">
            Your GitHub session expired. Your drafts are saved in this browser and will be here
            after you sign in.
          </span>
          <a
            href={LOGIN_URL}
            className="bg-button px-2 py-0.5 text-button-fg no-underline hover:bg-button-hover"
          >
            Sign in again
          </a>
        </div>
      )}
      {limited && paused > now && (
        <div role="status" className={`${bannerClass} bg-sidebar`} data-testid="rate-limit-banner">
          <Codicon name="watch" className="text-warning" />
          <span className="flex-1">
            {rate.state === 'exhausted'
              ? `GitHub API quota is used up. SnipSpaces resumes at ${new Date(paused).toLocaleTimeString()} (in ${formatCountdown(paused - now)}).`
              : `GitHub asked SnipSpaces to slow down. Resuming in ${formatCountdown(paused - now)}.`}{' '}
            Your edits are kept locally meanwhile.
          </span>
        </div>
      )}
      {phase === 'offline' && !authExpired && (
        <div role="status" className={`${bannerClass} bg-sidebar`}>
          <Codicon name="cloud-offline" />
          <span>
            You are offline. Edits are kept in this browser; syncing resumes when you are back
            online.
          </span>
        </div>
      )}
    </>
  );
}
