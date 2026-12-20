/** Settings tab (searchable). Phase 2 extends it; these are the basics. */
import { useId, useState, type ReactNode } from 'react';
import {
  DEFAULT_EDITOR_FONT,
  DEFAULT_UI_FONT,
  useSettingsStore,
  type Settings,
} from '@/stores/settings';
import { isSortOrder, SORT_ORDERS } from '@/lib/sort-order';
import { useThemeStore } from '@/stores/theme';

interface Row {
  id: string;
  title: string;
  description: string;
  control: (id: string) => ReactNode;
}

const selectClass =
  'h-6 border border-input-border bg-input px-1 text-input-fg outline-none focus:border-focus';
const numberClass = `${selectClass} w-20`;

export function SettingsView() {
  const { settings, update, reset } = useSettingsStore();
  const { theme, setTheme } = useThemeStore();
  const [query, setQuery] = useState('');
  const searchId = useId();

  const bool = (key: keyof Settings) => (id: string) => (
    <input
      id={id}
      type="checkbox"
      checked={settings[key] as boolean}
      onChange={(e) => update({ [key]: e.target.checked })}
    />
  );
  const number = (key: keyof Settings, min: number, max: number) => (id: string) => (
    <input
      id={id}
      type="number"
      min={min}
      max={max}
      className={numberClass}
      value={settings[key] as number}
      onChange={(e) => {
        const value = Number(e.target.value);
        if (Number.isInteger(value) && value >= min && value <= max) update({ [key]: value });
      }}
    />
  );

  const text = (key: 'editorFontFamily' | 'uiFontFamily', fallback: string) =>
    function TextSetting(id: string) {
      return (
        <input
          id={id}
          type="text"
          className={`${selectClass} w-full max-w-md`}
          defaultValue={settings[key]}
          placeholder={fallback}
          onBlur={(e) => update({ [key]: e.target.value.trim() || fallback })}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
          }}
        />
      );
    };

  const rows: Row[] = [
    {
      id: 'theme',
      title: 'Color Theme',
      description: 'Dark+ or Light+.',
      control: (id) => (
        <select
          id={id}
          className={selectClass}
          value={theme}
          onChange={(e) => setTheme(e.target.value === 'light' ? 'light' : 'dark')}
        >
          <option value="dark">Dark+</option>
          <option value="light">Light+</option>
        </select>
      ),
    },
    {
      id: 'uiFontSize',
      title: 'Interface: Font Size',
      description: 'Font size of the explorer, menus and dialogs, in pixels.',
      control: number('uiFontSize', 11, 18),
    },
    {
      id: 'uiFontFamily',
      title: 'Interface: Font Family',
      description: 'Fonts installed on this computer, in order of preference.',
      control: text('uiFontFamily', DEFAULT_UI_FONT),
    },
    {
      id: 'editorFontFamily',
      title: 'Editor: Font Family',
      description: 'Monospace fonts installed on this computer, in order of preference.',
      control: text('editorFontFamily', DEFAULT_EDITOR_FONT),
    },
    {
      id: 'fontSize',
      title: 'Editor: Font Size',
      description: 'Font size of the editor, in pixels.',
      control: number('editorFontSize', 8, 40),
    },
    {
      id: 'ligatures',
      title: 'Editor: Font Ligatures',
      description: 'Use font ligatures when the font supports them.',
      control: bool('fontLigatures'),
    },
    {
      id: 'tabSize',
      title: 'Editor: Tab Size',
      description: 'Number of spaces a tab is equal to.',
      control: number('tabSize', 1, 8),
    },
    {
      id: 'insertSpaces',
      title: 'Editor: Insert Spaces',
      description: 'Insert spaces when pressing Tab.',
      control: bool('insertSpaces'),
    },
    {
      id: 'wordWrap',
      title: 'Editor: Word Wrap',
      description: 'Wrap long lines at the edge of the editor.',
      control: (id) => (
        <select
          id={id}
          className={selectClass}
          value={settings.wordWrap}
          onChange={(e) => update({ wordWrap: e.target.value === 'on' ? 'on' : 'off' })}
        >
          <option value="off">off</option>
          <option value="on">on</option>
        </select>
      ),
    },
    {
      id: 'minimap',
      title: 'Editor: Minimap',
      description: 'Show the minimap.',
      control: bool('minimap'),
    },
    {
      id: 'autosave',
      title: 'Files: Auto Save',
      description:
        'Each save creates a revision in the gist’s history. Local drafts are always kept as you type.',
      control: (id) => (
        <select
          id={id}
          className={selectClass}
          value={settings.autosave}
          onChange={(e) => update({ autosave: e.target.value as Settings['autosave'] })}
        >
          <option value="off">off (save with Ctrl/Cmd+S)</option>
          <option value="afterDelay">afterDelay</option>
          <option value="onFocusChange">onFocusChange</option>
        </select>
      ),
    },
    {
      id: 'autosaveDelay',
      title: 'Files: Auto Save Delay',
      description: 'Seconds after the last edit before an afterDelay save (minimum 10).',
      control: number('autosaveDelaySeconds', 10, 600),
    },
    {
      id: 'explorerOrder',
      title: 'Explorer: Sort Order',
      description: 'How gists are ordered inside each folder. Folders stay on top.',
      control: (id) => (
        <select
          id={id}
          className={selectClass}
          value={settings.explorerOrder}
          onChange={(e) => {
            if (isSortOrder(e.target.value)) update({ explorerOrder: e.target.value });
          }}
        >
          {Object.entries(SORT_ORDERS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      ),
    },
    {
      id: 'confirm',
      title: 'Explorer: Confirm Delete',
      description: 'Ask before deleting files. Deleting a whole gist always asks.',
      control: bool('confirmDestructive'),
    },
    {
      id: 'apiUsage',
      title: 'Status Bar: Show API Usage',
      description: 'Show the remaining GitHub API quota.',
      control: bool('showApiUsage'),
    },
  ];

  const q = query.trim().toLowerCase();
  const visible = rows.filter((r) => !q || `${r.title} ${r.description}`.toLowerCase().includes(q));

  return (
    <div className="mx-auto max-w-3xl px-8 py-6">
      <label htmlFor={searchId} className="sr-only">
        Search settings
      </label>
      <input
        id={searchId}
        type="search"
        placeholder="Search settings"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        className="mb-4 h-7 w-full border border-input-border bg-input px-2 text-input-fg outline-none focus:border-focus"
      />
      <ul className="space-y-4">
        {visible.map((row) => (
          <SettingRow key={row.id} row={row} />
        ))}
      </ul>
      {visible.length === 0 && <p className="text-muted">No settings match “{query}”.</p>}
      <button
        type="button"
        className="mt-8 border border-input-border px-3 py-1 hover:bg-list-hover"
        onClick={reset}
      >
        Reset All Settings
      </button>
    </div>
  );
}

function SettingRow({ row }: { row: Row }) {
  const id = useId();
  return (
    <li className="px-2 py-1">
      <label htmlFor={id} className="block font-semibold">
        {row.title}
      </label>
      <p className="mb-1 text-muted">{row.description}</p>
      {row.control(id)}
    </li>
  );
}
