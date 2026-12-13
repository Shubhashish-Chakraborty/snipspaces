/** The search panel's input, kept while you switch between side bar views. */
import { create } from 'zustand';
import type { SearchOptions } from '@/lib/search/search-core';

interface SearchState extends SearchOptions {
  /** Bumped to ask the panel to focus its input. */
  focusRequest: number;
  set: (patch: Partial<SearchOptions>) => void;
  requestFocus: () => void;
}

export const useSearch = create<SearchState>()((set, get) => ({
  query: '',
  matchCase: false,
  wholeWord: false,
  regex: false,
  focusRequest: 0,
  set: (patch) => set(patch),
  requestFocus: () => set({ focusRequest: get().focusRequest + 1 }),
}));
