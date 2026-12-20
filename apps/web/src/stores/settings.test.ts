import { beforeEach, describe, expect, it, vi } from 'vitest';

/** The store reads storage when it is first imported, as after a page load. */
async function load(stored?: object) {
  localStorage.clear();
  if (stored) localStorage.setItem('snipspaces.settings', JSON.stringify(stored));
  vi.resetModules();
  return (await import('./settings')).useSettingsStore.getState().settings;
}

beforeEach(() => {
  localStorage.clear();
});

describe('explorer order setting', () => {
  it('starts as newest first', async () => {
    expect((await load()).explorerOrder).toBe('created');
  });

  // Settings saved before "newest first" existed hold the old default, "name", without anyone
  // having chosen it: they get the new default, and keep their other settings.
  it('is newest first for people who already had settings saved', async () => {
    const settings = await load({ explorerSort: 'name', tabSize: 4 });
    expect(settings.explorerOrder).toBe('created');
    expect(settings.tabSize).toBe(4);
  });

  it('keeps the order someone picks', async () => {
    expect((await load({ explorerOrder: 'name' })).explorerOrder).toBe('name');
    expect((await load({ explorerOrder: 'updated' })).explorerOrder).toBe('updated');
    expect((await load({ explorerOrder: 'sideways' })).explorerOrder).toBe('created');
  });
});
