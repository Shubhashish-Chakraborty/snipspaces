/**
 * One pending "after delay" autosave per gist. It lives outside the editor so that switching tabs
 * (which unmounts the editor) does not cancel it.
 */
import * as actions from '@/features/actions';
import { useSettingsStore } from '@/stores/settings';

const timers = new Map<string, ReturnType<typeof setTimeout>>();

export function cancelAutosaves(): void {
  for (const timer of timers.values()) clearTimeout(timer);
  timers.clear();
}

/** (Re)starts the countdown for a gist; each edit pushes the save further out. */
export function scheduleAutosave(gistId: string, delaySeconds: number): void {
  clearTimeout(timers.get(gistId));
  timers.set(
    gistId,
    setTimeout(() => {
      timers.delete(gistId);
      // Auto save may have been switched off while the countdown ran.
      if (useSettingsStore.getState().settings.autosave !== 'afterDelay') return;
      void actions.saveGist(gistId, { source: 'auto' });
    }, delaySeconds * 1000),
  );
}
