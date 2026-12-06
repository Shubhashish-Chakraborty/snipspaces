/**
 * Global keyboard shortcuts. Browsers reserve Ctrl/Cmd+W/T/N, so tab and gist commands use Alt
 * (matched on `event.code`, because Alt+letter produces special characters on macOS).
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
      if (primary && !event.altKey && !event.shiftKey && event.code === 'KeyS') {
        event.preventDefault(); // never show the browser's "Save page" dialog
        void saveActive();
      } else if (primary && !event.altKey && !event.shiftKey && event.code === 'KeyB') {
        event.preventDefault();
        const { sidebarVisible, setSidebarVisible } = useWorkbenchStore.getState();
        setSidebarVisible(!sidebarVisible);
      } else if (event.altKey && !primary && !event.shiftKey && event.code === 'KeyW') {
        event.preventDefault();
        const { activeKey, close } = useTabs.getState();
        if (activeKey) close(activeKey);
      } else if (event.altKey && !primary && !event.shiftKey && event.code === 'KeyN') {
        event.preventDefault();
        void newGist();
      }
    };
    window.addEventListener('keydown', onKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', onKeyDown, { capture: true });
  }, []);
}
