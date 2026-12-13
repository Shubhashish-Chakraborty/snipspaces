import 'fake-indexeddb/auto';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { useTabs } from '@/stores/tabs';
import { TabStrip } from './TabStrip';

beforeEach(() => {
  useTabs.setState({ tabs: [], activeKey: null, restored: false });
});

describe('TabStrip', () => {
  it('names file, preview, diff and conflict tabs', () => {
    const { openFile, openDiff, openConflict } = useTabs.getState();
    openFile('g1', 'a.ts');
    openDiff('g1', 'a.ts', 'abcdef1234', 'current');
    openConflict('g1');
    render(<TabStrip />);
    expect(screen.getAllByRole('tab').map((t) => t.getAttribute('aria-label'))).toEqual([
      'a.ts',
      'a.ts (abcdef1 ↔ current), preview',
      'Resolve conflict',
    ]);
  });

  it('moves between tabs with the arrow keys and closes with Delete', () => {
    const { openFile } = useTabs.getState();
    openFile('g1', 'a.ts');
    openFile('g1', 'b.ts');
    render(<TabStrip />);
    fireEvent.keyDown(screen.getByRole('tab', { name: 'b.ts' }), { key: 'ArrowRight' });
    expect(useTabs.getState().activeKey).toBe('file:g1/a.ts');
    fireEvent.keyDown(screen.getByRole('tab', { name: 'a.ts' }), { key: 'Delete' });
    expect(useTabs.getState().tabs.map((t) => t.filename)).toEqual(['b.ts']);
  });
});
