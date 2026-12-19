/** Shortcut labels for this platform. The handlers are in shortcuts.ts. */
export const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
const mod = isMac ? '⌘' : 'Ctrl';
const shift = isMac ? '⇧' : 'Shift';

export const keys = {
  save: `${mod}+S`,
  commands: `${mod}+${shift}+P`,
  quickOpen: `${mod}+P`,
  search: `${mod}+${shift}+F`,
  explorer: `${mod}+${shift}+E`,
  preview: `${mod}+${shift}+V`,
  newGist: 'Alt+N',
  closeTab: 'Alt+W',
  toggleSidebar: `${mod}+B`,
} as const;
