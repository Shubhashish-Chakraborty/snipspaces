/**
 * Global keyboard shortcuts. This is their only handler: do not register the same keys again inside
 * Monaco, or one press runs the command twice.
 * Browsers reserve Ctrl/Cmd+W/T/N, so tab and gist commands use Alt (matched on `event.code`,
 * because Alt+letter produces special characters on macOS).
 * The full cross-browser verification is a Phase 3 task (docs/KEYBINDINGS.md).
 */
import { useEffect } from 'react';
import { useTabs } from '@/stores/tabs';
import { useWorkbenchStore } from '@/stores/workbench';
import { newGist, saveActive } from './actions';

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
const mod = isMac ? '⌘' : 'Ctrl';

export const SHORTCUTS = [
  { label: 'Save to GitHub', keys: `${mod}+S` },
  { label: 'New Gist', keys: 'Alt+N' },
  { label: 'Close Tab', keys: 'Alt+W' },
  { label: 'Toggle Side Bar', keys: `${mod}+B` },
  { label: 'Move between tabs', keys: '← / →' },
  { label: 'Rename in Explorer', keys: 'F2' },
] as const;

export function useGlobalShortcuts(): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const primary = isMac ? event.metaKey : event.ctrlKey;
      let run: () => void;
      if (primary && !event.altKey && !event.shiftKey && event.code === 'KeyS') {
        run = () => void saveActive();
      } else if (primary && !event.altKey && !event.shiftKey && event.code === 'KeyB') {
        run = () => {
          const { sidebarVisible, setSidebarVisible } = useWorkbenchStore.getState();
          setSidebarVisible(!sidebarVisible);
        };
      } else if (event.altKey && !primary && !event.shiftKey && event.code === 'KeyW') {
        run = () => {
          const { activeKey, close } = useTabs.getState();
          if (activeKey) close(activeKey);
        };
      } else if (event.altKey && !primary && !event.shiftKey && event.code === 'KeyN') {
        run = () => void newGist();
      } else {
        return;
      }
      event.preventDefault(); // e.g. never show the browser's "Save page" dialog
      event.stopPropagation(); // the editor must not act on the same key press
      if (!event.repeat) run(); // holding the keys down runs it once
    };
    window.addEventListener('keydown', onKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', onKeyDown, { capture: true });
  }, []);
}
