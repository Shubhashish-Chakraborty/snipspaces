/**
 * User settings, persisted in localStorage (synchronous, so the first paint already uses them;
 * DECISIONS D-033). Theme lives in stores/theme.ts.
 */
import { z } from 'zod';
import { create } from 'zustand';

export const DEFAULT_EDITOR_FONT = "'Cascadia Code', Consolas, Menlo, monospace";
export const DEFAULT_UI_FONT = "'Segoe UI', system-ui, -apple-system, sans-serif";

const fontFamily = (fallback: string) => z.string().trim().min(1).max(200).catch(fallback);

export const settingsSchema = z.object({
  editorFontSize: z.number().int().min(8).max(40).catch(14),
  editorFontFamily: fontFamily(DEFAULT_EDITOR_FONT),
  uiFontSize: z.number().int().min(11).max(18).catch(13),
  uiFontFamily: fontFamily(DEFAULT_UI_FONT),
  fontLigatures: z.boolean().catch(false),
  tabSize: z.number().int().min(1).max(8).catch(2),
  insertSpaces: z.boolean().catch(true),
  wordWrap: z.enum(['off', 'on']).catch('off'),
  minimap: z.boolean().catch(true),
  autosave: z.enum(['off', 'afterDelay', 'onFocusChange']).catch('off'),
  /** Minimum 10 s: every save creates a revision in the gist's history. */
  autosaveDelaySeconds: z.number().int().min(10).max(600).catch(30),
  // Not the earlier "explorerSort": settings saved back then hold its old default, which nobody
  // chose, and must not override this one.
  explorerOrder: z.enum(['created', 'updated', 'name']).catch('created'),
  confirmDestructive: z.boolean().catch(true),
  showApiUsage: z.boolean().catch(true),
});
export type Settings = z.infer<typeof settingsSchema>;

const STORAGE_KEY = 'snipspaces.settings';
export const DEFAULT_SETTINGS: Settings = settingsSchema.parse({});

function load(): Settings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? settingsSchema.parse(JSON.parse(raw)) : DEFAULT_SETTINGS;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

interface SettingsState {
  settings: Settings;
  update: (patch: Partial<Settings>) => void;
  reset: () => void;
}

function persist(settings: Settings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Storage unavailable (private mode): settings last for this page only.
  }
}

export const useSettingsStore = create<SettingsState>()((set, get) => ({
  settings: load(),
  update(patch) {
    const settings = settingsSchema.parse({ ...get().settings, ...patch });
    persist(settings);
    set({ settings });
  },
  reset() {
    persist(DEFAULT_SETTINGS);
    set({ settings: DEFAULT_SETTINGS });
  },
}));
