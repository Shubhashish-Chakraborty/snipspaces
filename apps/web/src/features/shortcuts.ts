/**
 * Global keyboard shortcuts. This is their only handler: do not register the same keys again inside
 * Monaco, or one press runs the command twice.
 * Browsers reserve Ctrl/Cmd+W/T/N, so tab and gist commands use Alt (matched on `event.code`,
 * because Alt+letter produces special characters on macOS). F1 opens the command palette where
 * the browser keeps Ctrl/Cmd+Shift+P for itself (Firefox).
 * The full cross-browser verification is a Phase 3 task (docs/KEYBINDINGS.md).
 */
import { useEffect } from 'react';
import { useDialogs } from '@/stores/dialogs';
import { usePalette, type PaletteMode } from '@/stores/palette';
import { useTabs } from '@/stores/tabs';
import { useWorkbenchStore } from '@/stores/workbench';
import { newGist, previewToggle, saveActive } from './actions';
import { focusExplorer, showSearch } from './navigation';
import { isMac, keys } from './shortcut-keys';

/** Shown on the Welcome page. */
export const SHORTCUTS = [
  { label: 'Command Palette', keys: `${keys.commands} or F1` },
  { label: 'Go to File', keys: keys.quickOpen },
  { label: 'Search in Gists', keys: keys.search },
  { label: 'Save to GitHub', keys: keys.save },
  { label: 'New Gist', keys: keys.newGist },
  { label: 'Close Tab', keys: keys.closeTab },
  { label: 'Toggle Side Bar', keys: keys.toggleSidebar },
  { label: 'Focus Explorer', keys: keys.explorer },
  { label: 'Markdown Preview', keys: keys.preview },
  { label: 'Move between tabs', keys: '← / →' },
  { label: 'Rename in Explorer', keys: 'F2' },
] as const;

interface Binding {
  run: () => void;
  /** Also works while a picker or dialog is open (switching pickers). */
  picker?: PaletteMode;
}

/** A text field outside the code editors: there Ctrl/Cmd+Shift+V stays "paste as plain text". */
function inTextField(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement) || target.closest('.monaco-editor')) return false;
  return target.matches('input, textarea, [contenteditable="true"]');
}

function bindingFor(event: KeyboardEvent): Binding | null {
  const primary = isMac ? event.metaKey : event.ctrlKey;
  const plain = !event.altKey && !event.shiftKey;
  const shifted = !event.altKey && event.shiftKey;
  const alt = event.altKey && !primary && !event.shiftKey;
  const picker = (mode: PaletteMode): Binding => ({
    run: () => usePalette.getState().open(mode),
    picker: mode,
  });

  if (event.code === 'F1' && !primary && plain) return picker('commands');
  if (primary && shifted && event.code === 'KeyP') return picker('commands');
  if (primary && plain && event.code === 'KeyP') return picker('files');
  if (primary && shifted && event.code === 'KeyF') return { run: showSearch };
  if (primary && shifted && event.code === 'KeyE') return { run: focusExplorer };
  // Only taken over when a Markdown file or its preview is on screen.
  if (primary && shifted && event.code === 'KeyV' && !inTextField(event.target)) {
    const run = previewToggle();
    return run ? { run } : null;
  }
  if (primary && plain && event.code === 'KeyS') return { run: () => void saveActive() };
  if (primary && plain && event.code === 'KeyB') {
    return {
      run: () => {
        const { sidebarVisible, setSidebarVisible } = useWorkbenchStore.getState();
        setSidebarVisible(!sidebarVisible);
      },
    };
  }
  if (alt && event.code === 'KeyW') {
    return {
      run: () => {
        const { activeKey, close } = useTabs.getState();
        if (activeKey) close(activeKey);
      },
    };
  }
  if (alt && event.code === 'KeyN') return { run: () => void newGist() };
  return null;
}

export function useGlobalShortcuts(): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const binding = bindingFor(event);
      if (!binding) return;
      event.preventDefault(); // e.g. never the browser's "Save page" or "Print" dialog
      event.stopPropagation(); // the editor must not act on the same key press
      if (event.repeat) return; // holding the keys down runs it once
      // A dialog is waiting for an answer: nothing happens behind it.
      if (useDialogs.getState().current) return;
      if (usePalette.getState().mode && !binding.picker) return;
      binding.run();
    };
    window.addEventListener('keydown', onKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', onKeyDown, { capture: true });
  }, []);
}
