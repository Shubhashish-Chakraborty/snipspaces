/** The browser tab's title follows the open file (D-075). */
import { expect, signIn, test } from './fixtures';

test.beforeEach(async ({ resetMock }) => {
  await resetMock();
});

test('the browser tab shows the open file, unsaved changes and the screen', async ({
  page,
  cspViolations,
}) => {
  await signIn(page);
  await expect(page.getByTestId('sync-status')).toHaveText('Synced');
  await expect(page).toHaveTitle('SnipSpaces: a workspace for your GitHub Gists');

  await page.getByRole('button', { name: 'New Gist', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'New Gist' });
  await dialog.getByLabel('Description').fill('Title test');
  await dialog.getByLabel('First file name').fill('notes.md');
  await dialog.getByRole('button', { name: 'Create' }).click();
  // A new gist is not on GitHub yet, so it counts as unsaved, like the dot on its tab.
  await expect(page).toHaveTitle('● notes.md · Title test | SnipSpaces');

  await page.locator('.monaco-editor .view-lines').click();
  await page.keyboard.type('hello');
  await expect(page).toHaveTitle('● notes.md · Title test | SnipSpaces');
  await page.keyboard.press('ControlOrMeta+S');
  await expect(page).toHaveTitle('notes.md · Title test | SnipSpaces');

  await page.keyboard.press('ControlOrMeta+Shift+V');
  await expect(page).toHaveTitle('Preview notes.md · Title test | SnipSpaces');

  await page.getByRole('button', { name: 'Manage' }).click();
  await page.getByRole('menuitem', { name: 'Settings' }).click();
  await expect(page).toHaveTitle('Settings | SnipSpaces');
  expect(cspViolations).toEqual([]);
});
