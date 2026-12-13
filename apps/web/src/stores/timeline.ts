/** Whether the Timeline section at the bottom of the explorer is open (remembered). */
import { create } from 'zustand';

const KEY = 'snipspaces.timeline';

function load(): boolean {
  try {
    return localStorage.getItem(KEY) === 'open';
  } catch {
    return false;
  }
}

interface TimelineState {
  /** Closed by default, so history is only fetched when someone wants it. */
  expanded: boolean;
  setExpanded: (expanded: boolean) => void;
}

export const useTimeline = create<TimelineState>()((set) => ({
  expanded: load(),
  setExpanded(expanded) {
    try {
      localStorage.setItem(KEY, expanded ? 'open' : 'closed');
    } catch {
      // Storage unavailable: remembered for this page only.
    }
    set({ expanded });
  },
}));
