/** Ctrl/Cmd+Shift+V on each operating system: it must never reach the browser's paste. */
import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.restoreAllMocks();
});

/** Loads the handlers as they are on that platform, then presses a key in `target`. */
async function pressOn(platform: string, target: Element, init: KeyboardEventInit) {
  vi.spyOn(navigator, 'platform', 'get').mockReturnValue(platform);
  vi.resetModules();
  const { useGlobalShortcuts } = await import('./shortcuts');
  const hook = renderHook(() => useGlobalShortcuts());
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  document.body.append(target);
  target.dispatchEvent(event);
  target.remove();
  hook.unmount();
  return event.defaultPrevented; // true: the browser does not paste
}

const editor = () => {
  const host = document.createElement('div');
  host.className = 'monaco-editor';
  return host;
};
const field = () => document.createElement('input');
const V = { code: 'KeyV', key: 'V', shiftKey: true };

describe.each([
  ['macOS', 'MacIntel', { metaKey: true }],
  ['Windows', 'Win32', { ctrlKey: true }],
  ['Linux', 'Linux x86_64', { ctrlKey: true }],
])('paste keys on %s', (_name, platform, mod) => {
  it('takes Shift+V with the platform key, in the editor and in text fields', async () => {
    expect(await pressOn(platform, editor(), { ...V, ...mod })).toBe(true);
    expect(await pressOn(platform, field(), { ...V, ...mod })).toBe(true);
  });

  it('leaves ordinary paste alone', async () => {
    const plain = { code: 'KeyV', key: 'v', ...mod };
    expect(await pressOn(platform, editor(), plain)).toBe(false);
    expect(await pressOn(platform, field(), plain)).toBe(false);
  });

  it('takes it on keyboard layouts where V sits elsewhere (Dvorak)', async () => {
    const dvorak = { code: 'Period', key: 'V', shiftKey: true, ...mod };
    expect(await pressOn(platform, editor(), dvorak)).toBe(true);
  });
});
