/**
 * Ctrl/Cmd+Shift+V belongs to the Markdown preview. It is also the browser's "paste as plain text",
 * which must never put the clipboard into a file or a field here. Ctrl/Cmd+V pastes as usual.
 */
import type { Page } from '@playwright/test';
import { expect, signIn, test } from './fixtures';

test.beforeEach(async ({ resetMock }) => {
  await resetMock();
});

async function newGist(page: Page, filename: string) {
  await page.getByRole('button', { name: 'New Gist', exact: true }).click();
  await page.getByRole('dialog', { name: 'New Gist' }).getByLabel('First file name').fill(filename);
  await page.getByRole('button', { name: 'Create' }).click();
  await page.locator('.monaco-editor .view-lines').click();
}

/**
 * Records whether the app kept Ctrl/Cmd+Shift+V from the browser. Headless browsers on macOS do
 * not run the system's "paste and match style", so the text alone cannot show that there.
 */
async function watchShortcut(page: Page) {
  await page.evaluate(() => {
    window.addEventListener(
      'keydown',
      (e) => {
        if (e.code === 'KeyV' && e.shiftKey)
          document.body.dataset.kept = String(e.defaultPrevented);
      },
      { capture: true },
    );
  });
  return async () => {
    await page.keyboard.press('ControlOrMeta+Shift+V');
    const kept = await page.evaluate(() => document.body.dataset.kept);
    await page.evaluate(() => delete document.body.dataset.kept);
    return kept;
  };
}

test('Ctrl/Cmd+Shift+V never pastes, in any file or field; Ctrl/Cmd+V still does', async ({
  page,
}) => {
  await signIn(page);
  await newGist(page, 'code.ts');
  const editor = page.locator('.monaco-editor .view-lines');

  // Put a word on the clipboard with the editor itself (works without clipboard permissions).
  await page.keyboard.type('copied');
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.press('ControlOrMeta+C');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.type(' | ');

  const shiftV = await watchShortcut(page);
  expect(await shiftV()).toBe('true');
  await page.keyboard.type('.');
  await expect(editor).toHaveText('copied | .');

  await page.keyboard.press('ControlOrMeta+V');
  await expect(editor).toHaveText('copied | .copied');

  // Text fields too.
  const filter = page.getByRole('searchbox', { name: 'Filter gists' });
  await filter.click();
  expect(await shiftV()).toBe('true');
  await expect(filter).toHaveValue('');
  await page.keyboard.press('ControlOrMeta+V');
  await expect(filter).toHaveValue('copied');
  await filter.fill('');

  // With Markdown it opens the preview, even while the cursor is in a field.
  await newGist(page, 'notes.md');
  await filter.click();
  await page.keyboard.press('ControlOrMeta+Shift+V');
  await expect(page.getByRole('region', { name: 'Markdown preview' })).toBeVisible();
  await expect(filter).toHaveValue('');
});
