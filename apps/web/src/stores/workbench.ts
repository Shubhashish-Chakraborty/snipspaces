import { create } from 'zustand';

export type ViewId = 'explorer' | 'search' | 'favorites';

interface WorkbenchState {
  activeView: ViewId;
  sidebarVisible: boolean;
  /** Clicking the active view toggles the side bar (editor convention). */
  selectView: (view: ViewId) => void;
  setSidebarVisible: (visible: boolean) => void;
}

export const useWorkbenchStore = create<WorkbenchState>()((set, get) => ({
  activeView: 'explorer',
  sidebarVisible: true,
  selectView(view) {
    const { activeView, sidebarVisible } = get();
    if (view === activeView) set({ sidebarVisible: !sidebarVisible });
    else set({ activeView: view, sidebarVisible: true });
  },
  setSidebarVisible(visible) {
    set({ sidebarVisible: visible });
  },
}));
