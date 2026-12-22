import { create } from 'zustand';
import { festiveSeason, type Season } from './season';

/** Notes an earlier version saved in the browser. Nothing is saved now; these are cleaned up. */
const OLD_KEYS = ['snipspaces.festive', 'snipspaces.festive.greeting'];

function forgetOldNotes(): void {
  try {
    for (const key of OLD_KEYS) localStorage.removeItem(key);
  } catch {
    // Storage unavailable (private mode): nothing to clean.
  }
}

interface FestiveState {
  /** The season that applies today, or null. Read once, when the page opens. */
  season: Season | null;
  /**
   * The greeting banner was closed. Only until the page is loaded again: nothing is saved. The
   * lights, snow and hats stay either way.
   */
  closed: boolean;
  close: () => void;
}

export const useFestive = create<FestiveState>()((set) => {
  forgetOldNotes();
  return {
    season: festiveSeason(),
    closed: false,
    close() {
      set({ closed: true });
    },
  };
});

/** The season to decorate for, or null outside it. */
export function useFestiveSeason(): Season | null {
  return useFestive((s) => s.season);
}
