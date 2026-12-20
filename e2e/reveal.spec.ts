/**
 * The explorer follows the editor: however a file is opened, its folders and gist open and its row
 * is selected and in view, without taking the keyboard from the editor.
 */
import type { Page } from '@playwright/test';
import { expect, signIn, test } from './fixtures';
import { mockGists, openViaQuickOpen } from './phase2-helpers';

test.beforeEach(async ({ resetMock }) => {
  await resetMock();
});

const selectedRow = (page: Page) => page.getByRole('tree').locator('[aria-selected="true"]');

/** Two files in different gists, inside folders where possible, far apart in the list. */
async function twoFiles(page: Page) {
  const gists = (await mockGists(page)).filter((g) =>
    Object.keys(g.files).some((f) => f.endsWith('.ts')),
  );
  const pick = (gist: (typeof gists)[number]) => ({
    id: gist.id,
    name: Object.keys(gist.files).find((f) => f.endsWith('.ts')) ?? '',
  });
  const inFolder = gists.find((g) =>
    /^(Work|Personal|Snippets|Learning)\//.test(g.description ?? ''),
  );
  const other = gists.find((g) => g.id !== inFolder?.id);
  if (!inFolder || !other) throw new Error('the mock has no suitable gists');
  return [pick(inFolder), pick(other)] as const;
}

test('the explorer reveals the open file, however it was opened', async ({ page }) => {
  await signIn(page);
  await expect(page.getByTestId('sync-status')).toHaveText('Synced');
  const [first, second] = await twoFiles(page);
  const editor = page.locator('.monaco-editor .view-lines').first();

  // Quick Open: nothing was expanded before.
  await openViaQuickOpen(page, first.id, first.name);
  await expect(selectedRow(page)).toContainText(first.name);
  await expect(selectedRow(page)).toBeInViewport();
  await page.keyboard.type('zz'); // the keyboard stayed in the editor
  await expect(editor).toContainText('zz');

  await openViaQuickOpen(page, second.id, second.name);
  await expect(selectedRow(page)).toContainText(second.name);
  await expect(selectedRow(page)).toBeInViewport();

  // Switching tabs moves the selection too, even after the folders were collapsed.
  await page.getByRole('button', { name: 'Collapse All' }).click();
  await page.getByRole('tab', { name: new RegExp(`^${first.name}`) }).click();
  await expect(selectedRow(page)).toContainText(first.name);
  await expect(selectedRow(page)).toBeInViewport();

  // Opening from another view: the row is there when the explorer comes back.
  await page.keyboard.press('ControlOrMeta+Shift+F');
  await openViaQuickOpen(page, second.id, second.name);
  await page.keyboard.press('ControlOrMeta+Shift+E');
  await expect(selectedRow(page)).toContainText(second.name);
  await expect(selectedRow(page)).toBeInViewport();

  // A filter that hides the file is left alone; clearing it shows the file.
  const filter = page.getByRole('searchbox', { name: 'Filter gists' });
  await filter.fill('nothing matches this');
  await openViaQuickOpen(page, first.id, first.name);
  await expect(filter).toHaveValue('nothing matches this');
  await filter.fill('');
  await expect(selectedRow(page)).toContainText(first.name);

  // And after a reload.
  await page.waitForTimeout(500); // open tabs are saved 200 ms after a change
  await page.reload();
  await expect(selectedRow(page)).toContainText(first.name);
  await expect(selectedRow(page)).toBeInViewport();
});
