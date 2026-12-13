/** Moving around the workbench: used by shortcuts and the command palette. */
import { useSearch } from '@/stores/search';
import { useWorkbenchStore } from '@/stores/workbench';

export function showSearch(): void {
  useWorkbenchStore.setState({ activeView: 'search', sidebarVisible: true });
  useSearch.getState().requestFocus();
}

export function focusExplorer(): void {
  useWorkbenchStore.setState({ activeView: 'explorer', sidebarVisible: true });
  requestAnimationFrame(() => {
    document.querySelector<HTMLElement>('[role="tree"][aria-label="Gists"]')?.focus();
  });
}
