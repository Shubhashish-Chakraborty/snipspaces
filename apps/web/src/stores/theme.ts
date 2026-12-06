import { create } from 'zustand';

export type Theme = 'dark' | 'light';
const STORAGE_KEY = 'snipspaces.theme';

function storedTheme(): Theme | null {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return value === 'dark' || value === 'light' ? value : null;
  } catch {
    return null;
  }
}

function systemTheme(): Theme {
  return typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: light)').matches
    ? 'light'
    : 'dark';
}

function apply(theme: Theme, explicit: boolean): void {
  // Without an explicit choice the CSS media query decides, so no attribute is set.
  if (explicit) document.documentElement.dataset.theme = theme;
  else delete document.documentElement.dataset.theme;
}

interface ThemeState {
  theme: Theme;
  setTheme: (theme: Theme) => void;
  toggle: () => void;
}

export const useThemeStore = create<ThemeState>()((set, get) => {
  const stored = storedTheme();
  apply(stored ?? systemTheme(), stored !== null);
  return {
    theme: stored ?? systemTheme(),
    setTheme(theme) {
      try {
        localStorage.setItem(STORAGE_KEY, theme);
      } catch {
        // Storage unavailable (private mode): the choice lasts for this page only.
      }
      apply(theme, true);
      set({ theme });
    },
    toggle() {
      get().setTheme(get().theme === 'dark' ? 'light' : 'dark');
    },
  };
});
