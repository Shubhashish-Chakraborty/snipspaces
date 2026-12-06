import type { SessionUser } from '@gistory/shared/api-types';
import type { RateLimitResponse } from '@gistory/shared/github-schemas';
import { useEffect, useState } from 'react';
import { fetchRateLimit } from '@/lib/api/github';
import { Codicon } from '../ui/Codicon';
import { Tooltip } from '../ui/Tooltip';

const itemClass = 'flex h-full items-center gap-1 px-2 hover:bg-statusbar-hover';

function formatApiUsage(core: RateLimitResponse['resources']['core']): string {
  const fmt = new Intl.NumberFormat('en-US');
  return `API ${fmt.format(core.remaining)}/${fmt.format(core.limit)}`;
}

export function StatusBar({ user }: { user: SessionUser }) {
  const [core, setCore] = useState<RateLimitResponse['resources']['core'] | null>(null);

  useEffect(() => {
    // GET /rate_limit does not count against the primary limit (API_NOTES.md).
    let cancelled = false;
    fetchRateLimit()
      .then((r) => {
        if (!cancelled) setCore(r.resources.core);
      })
      .catch(() => {
        // Usage is informational; the Phase 1 governor reports quota from every response.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <footer
      role="status"
      aria-label="Status bar"
      className="flex h-[22px] shrink-0 items-center justify-between bg-statusbar text-xs text-statusbar-fg"
    >
      <div className="flex h-full items-center">
        <span className={itemClass}>
          <Codicon name="account" />
          {user.login}
        </span>
      </div>
      <div className="flex h-full items-center">
        {core && (
          <Tooltip
            content={`GitHub API quota resets at ${new Date(core.reset * 1000).toLocaleTimeString()}`}
            side="top"
          >
            <button type="button" className={itemClass}>
              {formatApiUsage(core)}
            </button>
          </Tooltip>
        )}
        <span className={itemClass}>
          <Codicon name="bell" label="No notifications" />
        </span>
      </div>
    </footer>
  );
}
