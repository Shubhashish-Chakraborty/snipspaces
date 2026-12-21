/** Folders come only from the Folder box; a description is shown as written (D-074). */
import type { Page } from '@playwright/test';
import { expect, expectNoA11yViolations, signIn, test } from './fixtures';
import { mockGists } from './phase2-helpers';

test.beforeEach(async ({ resetMock }) => {
  await resetMock();
});

async function createAndSave(page: Page, folder: string, description: string, filename: string) {
  await page.getByRole('button', { name: 'New Gist', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'New Gist' });
  await dialog.getByLabel('Folder').fill(folder);
  await dialog.getByLabel('Description').fill(description);
  await dialog.getByLabel('First file name').fill(filename);
  await dialog.getByRole('button', { name: 'Create' }).click();
  await page.locator('.monaco-editor .view-lines').click();
  await page.keyboard.type('hello');
  await page.keyboard.press('ControlOrMeta+S');
  await expect(page.getByText('Gist created on GitHub.').last()).toBeVisible();
}

const saved = async (page: Page, text: string) =>
  (await mockGists(page)).find((g) => g.description?.includes(text))?.description;

const crumbs = (page: Page) => page.getByRole('navigation', { name: 'Breadcrumbs' });

test('slashes and hyphens in a description make no folders; the Folder box does', async ({
  page,
  cspViolations,
}) => {
  await signIn(page);
  await expect(page.getByTestId('sync-status')).toHaveText('Synced');

  const words = 'this is for germany/italy/france - any of this';
  await createAndSave(page, '', words, 'ok.py');
  expect(await saved(page, 'germany')).toBe(words);
  await expect(
    page.getByRole('treeitem', { name: 'this is for germany', exact: true }),
  ).toHaveCount(0);
  await expect(crumbs(page).getByRole('listitem')).toHaveText([words, 'ok.py']);

  await createAndSave(page, 'src/compo', '', 'README.md');
  await expect.poll(() => saved(page, '[[src/compo]]')).toBe('[[src/compo]]');
  await expect(crumbs(page).getByRole('listitem')).toHaveText([
    'src',
    'compo',
    'README.md',
    'README.md',
  ]);

  // Editing shows the two boxes as they were, and changing the folder leaves the words alone.
  await page.keyboard.press('F1');
  await page.getByRole('combobox', { name: 'Command Palette' }).fill('Edit Description');
  await page.keyboard.press('Enter');
  const edit = page.getByRole('dialog', { name: 'Edit Folder and Description' });
  await expect(edit.getByLabel('Folder')).toHaveValue('src/compo');
  await expectNoA11yViolations(page);
  await edit.getByLabel('Description').fill('CI/CD - notes');
  await edit.getByRole('button', { name: 'Save' }).click();
  await expect.poll(() => saved(page, 'CI/CD')).toBe('[[src/compo]] CI/CD - notes');
  await expect(crumbs(page).getByRole('listitem')).toHaveText([
    'src',
    'compo',
    'CI/CD - notes',
    'README.md',
  ]);
  expect(cspViolations).toEqual([]);
});
