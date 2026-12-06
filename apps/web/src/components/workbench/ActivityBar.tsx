import type { SessionUser } from '@snipspaces/shared/api-types';
import { DropdownMenu } from 'radix-ui';
import { useRef, type KeyboardEvent } from 'react';
import { useSessionStore } from '@/stores/session';
import { useTabs } from '@/stores/tabs';
import { useThemeStore } from '@/stores/theme';
import { useWorkbenchStore, type ViewId } from '@/stores/workbench';
import { Codicon } from '../ui/Codicon';
import { Tooltip } from '../ui/Tooltip';

const VIEWS: { id: ViewId; label: string; icon: string }[] = [
  { id: 'explorer', label: 'Explorer', icon: 'files' },
  { id: 'search', label: 'Search', icon: 'search' },
  { id: 'favorites', label: 'Favorites', icon: 'star-empty' },
];

const itemClass =
  'relative flex h-12 w-12 items-center justify-center text-activitybar-inactive hover:text-activitybar-fg [&_.codicon]:text-2xl';

const menuContentClass =
  'z-50 min-w-56 border border-menu-border bg-menu py-1 text-menu-fg shadow-md';
const menuItemClass =
  'flex h-7 cursor-default items-center px-6 outline-none select-none data-highlighted:bg-menu-selection data-highlighted:text-list-active-fg';

export function ActivityBar({ user }: { user: SessionUser }) {
  const { activeView, sidebarVisible, selectView } = useWorkbenchStore();
  const signOut = useSessionStore((s) => s.signOut);
  const { theme, toggle } = useThemeStore();
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  // Roving focus between the view tabs (arrow keys, Home/End).
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const last = VIEWS.length - 1;
    const next =
      event.key === 'ArrowDown'
        ? index === last
          ? 0
          : index + 1
        : event.key === 'ArrowUp'
          ? index === 0
            ? last
            : index - 1
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? last
              : null;
    if (next === null) return;
    event.preventDefault();
    tabRefs.current[next]?.focus();
  };

  return (
    <nav
      aria-label="Activity bar"
      className="flex h-full w-12 shrink-0 flex-col justify-between bg-activitybar"
    >
      <div role="tablist" aria-orientation="vertical" aria-label="Views">
        {VIEWS.map((view, index) => {
          const selected = activeView === view.id && sidebarVisible;
          return (
            <Tooltip key={view.id} content={view.label} side="right">
              <button
                ref={(el) => {
                  tabRefs.current[index] = el;
                }}
                type="button"
                role="tab"
                aria-selected={selected}
                aria-label={view.label}
                tabIndex={activeView === view.id ? 0 : -1}
                className={`${itemClass} ${selected ? 'text-activitybar-fg' : ''}`}
                onClick={() => selectView(view.id)}
                onKeyDown={(e) => onKeyDown(e, index)}
              >
                {selected && (
                  <span
                    aria-hidden="true"
                    className="absolute top-0 left-0 h-full w-0.5 bg-activitybar-indicator"
                  />
                )}
                <Codicon name={view.icon} />
              </button>
            </Tooltip>
          );
        })}
      </div>

      <div className="flex flex-col">
        <DropdownMenu.Root modal={false}>
          <DropdownMenu.Trigger asChild>
            <button type="button" aria-label={`Account: ${user.login}`} className={itemClass}>
              {user.avatarUrl ? (
                <img
                  src={user.avatarUrl}
                  alt=""
                  className="h-6 w-6 rounded-full"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <Codicon name="account" />
              )}
            </button>
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content
              side="right"
              align="end"
              sideOffset={4}
              className={menuContentClass}
            >
              <DropdownMenu.Label className="px-6 py-1 text-xs text-muted">
                Signed in as <strong className="text-menu-fg">{user.login}</strong>
                {user.name ? ` (${user.name})` : ''}
              </DropdownMenu.Label>
              <DropdownMenu.Separator className="my-1 h-px bg-menu-border" />
              <DropdownMenu.Item className={menuItemClass} onSelect={() => void signOut()}>
                Sign Out
              </DropdownMenu.Item>
              <DropdownMenu.Item
                className={menuItemClass}
                onSelect={() => void signOut({ revoke: true })}
              >
                Sign Out and Revoke Access
              </DropdownMenu.Item>
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>

        <DropdownMenu.Root modal={false}>
          <DropdownMenu.Trigger asChild>
            <button type="button" aria-label="Manage" className={itemClass}>
              <Codicon name="settings-gear" />
            </button>
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content
              side="right"
              align="end"
              sideOffset={4}
              className={menuContentClass}
            >
              <DropdownMenu.Item
                className={menuItemClass}
                onSelect={() => useTabs.getState().openSpecial('settings')}
              >
                Settings
              </DropdownMenu.Item>
              <DropdownMenu.Item className={menuItemClass} onSelect={toggle}>
                {theme === 'dark' ? 'Switch to Light Theme' : 'Switch to Dark Theme'}
              </DropdownMenu.Item>
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      </div>
    </nav>
  );
}
