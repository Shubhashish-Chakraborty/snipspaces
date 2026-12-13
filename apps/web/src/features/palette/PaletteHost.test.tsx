import 'fake-indexeddb/auto';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { usePalette } from '@/stores/palette';
import { useTabs } from '@/stores/tabs';
import { useThemeStore } from '@/stores/theme';
import { PaletteHost } from './PaletteHost';

beforeEach(() => {
  useTabs.setState({ tabs: [], activeKey: null });
  usePalette.setState({ mode: null });
});

describe('command palette', () => {
  it('lists commands with their keys, ranks what you type, and runs the first on Enter', async () => {
    render(<PaletteHost />);
    act(() => usePalette.getState().open('commands'));
    const input = await screen.findByRole('combobox', { name: 'Command Palette' });
    expect(await screen.findByRole('option', { name: /New Gist/ })).toBeInTheDocument();
    // Without a gist in focus, gist commands are not offered.
    expect(screen.queryByRole('option', { name: /Delete Gist/ })).toBeNull();

    const theme = useThemeStore.getState().theme;
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    fireEvent.change(input, { target: { value: 'toggle theme' } });
    expect(screen.getAllByRole('option')[0]).toHaveTextContent('Toggle Light/Dark Theme');
    fireEvent.keyDown(input, { key: 'Enter' });
    await vi.runAllTimersAsync();
    vi.useRealTimers();
    expect(useThemeStore.getState().theme).not.toBe(theme);
    expect(usePalette.getState().mode).toBeNull();
  });

  it('says so when nothing matches', async () => {
    render(<PaletteHost />);
    act(() => usePalette.getState().open('commands'));
    const input = await screen.findByRole('combobox', { name: 'Command Palette' });
    await screen.findByRole('option', { name: /New Gist/ });
    fireEvent.change(input, { target: { value: 'zzzz' } });
    expect(screen.getByText('No matching results')).toBeInTheDocument();
  });
});
