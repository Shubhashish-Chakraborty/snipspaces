import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/lib/db/schema';
import { conflictTabKey, diffTabKey, useTabs } from './tabs';

const tabs = () => useTabs.getState().tabs;
const active = () => useTabs.getState().activeKey;

beforeEach(async () => {
  useTabs.setState({ tabs: [], activeKey: null, restored: false });
  await db.meta.clear();
});

describe('tabs', () => {
  it('opens next to the active tab; a preview tab is replaced by the next preview', () => {
    const { openFile } = useTabs.getState();
    openFile('g1', 'a.ts');
    openFile('g1', 'b.ts', { preview: true });
    openFile('g1', 'c.ts', { preview: true });
    expect(tabs().map((t) => t.filename)).toEqual(['a.ts', 'c.ts']);
    openFile('g1', 'c.ts'); // pinning
    expect(tabs()[1]?.preview).toBe(false);
  });

  it('opens diff tabs as previews and conflict tabs pinned', () => {
    const { openDiff, openConflict } = useTabs.getState();
    openDiff('g1', 'a.ts', 'aaaaaaa', 'current');
    openDiff('g1', 'a.ts', null, 'bbbbbbb');
    expect(tabs().map((t) => t.key)).toEqual([diffTabKey('g1', 'a.ts', null, 'bbbbbbb')]);
    openConflict('g1');
    expect(active()).toBe(conflictTabKey('g1'));
    expect(tabs().at(-1)).toMatchObject({ kind: 'conflict', preview: false });
  });

  it('follows a gist whose id changes, and closes the tabs of a removed gist', () => {
    const { openFile, openConflict, remapGist, removeGist, openSpecial } = useTabs.getState();
    openSpecial('welcome');
    openFile('local-1', 'a.ts');
    openConflict('local-1');
    remapGist('local-1', 'abc');
    expect(tabs().map((t) => t.key)).toEqual(['welcome', 'file:abc/a.ts', 'conflict:abc']);
    expect(active()).toBe('conflict:abc');
    removeGist('abc');
    expect(tabs().map((t) => t.key)).toEqual(['welcome']);
    expect(active()).toBe('welcome');
  });

  it('restores saved tabs of every kind', async () => {
    await db.setMeta('tabs', {
      tabs: [
        { key: 'file:g/a', kind: 'file', gistId: 'g', filename: 'a', preview: false },
        {
          key: 'd',
          kind: 'diff',
          gistId: 'g',
          filename: 'a',
          from: null,
          to: 'current',
          preview: true,
        },
        { key: 'conflict:g', kind: 'conflict', gistId: 'g', preview: false },
      ],
      activeKey: 'd',
    });
    await useTabs.getState().restore();
    expect(tabs().map((t) => t.kind)).toEqual(['file', 'diff', 'conflict']);
    expect(tabs()[1]).toMatchObject({ from: null, to: 'current' });
    expect(active()).toBe('d');
  });
});
