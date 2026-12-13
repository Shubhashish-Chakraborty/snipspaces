import 'fake-indexeddb/auto';
import { render, screen, fireEvent } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '@/lib/db/schema';
import { useSettingsStore } from '@/stores/settings';
import { FileEditor } from './FileEditor';

const saveGist = vi.fn((_gistId: string, _options?: unknown) => Promise.resolve(true));
vi.mock('@/features/actions', () => ({
  saveGist: (gistId: string, options?: unknown) => saveGist(gistId, options),
}));
// Monaco needs a real browser; a textarea stands in for it.
vi.mock('./monaco/MonacoEditor', () => ({
  default: ({ value, onChange }: { value: string; onChange: (v: string) => void }) => (
    <textarea aria-label="Editor" defaultValue={value} onChange={(e) => onChange(e.target.value)} />
  ),
}));

beforeEach(async () => {
  await db.wipe();
  await db.gists.put({
    id: 'abc1',
    description: '',
    public: false,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    htmlUrl: null,
    ownerLogin: 'u',
    starred: false,
    files: [
      {
        filename: 'a.txt',
        size: 3,
        type: 'text/plain',
        language: null,
        rawUrl: '',
        contentKey: 'k1',
      },
    ],
    parsed: { folders: [], title: '', notes: '', tags: [] },
    lastSyncedAt: 0,
  });
  await db.files.put({
    gistId: 'abc1',
    filename: 'a.txt',
    size: 3,
    type: 'text/plain',
    language: null,
    rawUrl: '',
    contentKey: 'k1',
    content: 'old',
    truncated: false,
  });
  saveGist.mockClear();
});

afterEach(() => {
  vi.useRealTimers();
  useSettingsStore.getState().reset();
});

describe('FileEditor autosave', () => {
  it('still saves after the delay when you have switched to another tab', async () => {
    useSettingsStore.getState().update({ autosave: 'afterDelay', autosaveDelaySeconds: 10 });
    const view = render(<FileEditor gistId="abc1" filename="a.txt" tabKey="file:abc1/a.txt" />);
    const editor = await screen.findByRole('textbox', { name: 'Editor' });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    fireEvent.change(editor, { target: { value: 'new text' } });
    view.unmount(); // the user switches tabs before the delay is over
    await vi.advanceTimersByTimeAsync(11_000);
    expect(saveGist).toHaveBeenCalledWith('abc1', { source: 'auto' });
  });
});
