/**
 * The explorer lists gists newest-created first by default, and editing one does not move it.
 * Folders stay on top; the sort button offers two other orders.
 */
import type { Page } from '@playwright/test';
import { expect, signIn, test } from './fixtures';
import { openViaQuickOpen, typeAtTop } from './phase2-helpers';

test.beforeEach(async ({ resetMock }) => {
  await resetMock();
});

interface Stored {
  id: string;
  createdAt: string;
  updatedAt: string;
  folders: number;
}

const stored = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<Stored[]>((resolve) => {
        const open = indexedDB.open('snipspaces');
        open.onsuccess = () => {
          const all = open.result.transaction('gists').objectStore('gists').getAll();
          all.onsuccess = () => {
            const rows = all.result as {
              id: string;
              createdAt: string;
              updatedAt: string;
              parsed: { folders: string[] };
            }[];
            resolve(rows.map((g) => ({ ...g, folders: g.parsed.folders.length })));
            open.result.close();
          };
        };
      }),
  );

/** The ids of the gists that are not in a folder, in the order the explorer shows them. */
const shown = (page: Page) =>
  page
    .locator('[data-row-key^="gist:"][aria-level="1"]')
    .evaluateAll((rows) => rows.map((row) => row.getAttribute('data-row-key')?.slice(5) ?? ''));

/** What the order should be, from the stored dates (ties by id). */
async function expected(page: Page, by: 'createdAt' | 'updatedAt', count: number) {
  const gists = (await stored(page)).filter((g) => g.folders === 0);
  gists.sort((a, b) => b[by].localeCompare(a[by]) || a.id.localeCompare(b.id));
  return gists.slice(0, count).map((g) => g.id);
}

const sortButton = (page: Page) => page.getByRole('button', { name: /^Sort gists:/ });

async function chooseOrder(page: Page, name: string) {
  await sortButton(page).click();
  await page.getByRole('menuitemradio', { name }).click();
}

test('newest created first; editing does not move a gist; the button changes the order', async ({
  page,
}) => {
  await signIn(page);
  await expect(page.getByTestId('sync-status')).toHaveText('Synced');
  await expect(sortButton(page)).toHaveAccessibleName('Sort gists: Newest first');
  const byCreated = await expected(page, 'createdAt', 8);
  expect(await shown(page).then((ids) => ids.slice(0, 8))).toEqual(byCreated);

  // Edit and save the third one: it stays third.
  const third = byCreated[2] ?? '';
  const file = await page.evaluate(
    (id) =>
      new Promise<string>((resolve) => {
        const open = indexedDB.open('snipspaces');
        open.onsuccess = () => {
          const get = open.result.transaction('gists').objectStore('gists').get(id);
          get.onsuccess = () => {
            resolve((get.result as { files: { filename: string }[] }).files[0]?.filename ?? '');
            open.result.close();
          };
        };
      }),
    third,
  );
  await openViaQuickOpen(page, third, file);
  await typeAtTop(page, 'edited today ');
  await page.keyboard.press('ControlOrMeta+S');
  await expect(page.getByText('Saved to GitHub.')).toBeVisible();
  expect(await shown(page).then((ids) => ids.slice(0, 8))).toEqual(byCreated);

  // A new gist goes to the top, before and after it reaches GitHub.
  await page.getByRole('button', { name: 'New Gist', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'New Gist' });
  await dialog.getByLabel('First file name').fill('brand-new.txt');
  await dialog.getByRole('button', { name: 'Create' }).click();
  await page.locator('.monaco-editor .view-lines').click();
  await page.keyboard.type('hello');
  await expect.poll(() => shown(page).then((ids) => ids[0])).toMatch(/^local-/);
  await page.keyboard.press('ControlOrMeta+S');
  await expect(page.getByText('Saved to GitHub.')).toBeVisible();
  await expect.poll(async () => (await shown(page))[0]).not.toMatch(/^local-/);
  const created = await expected(page, 'createdAt', 9);
  expect(await shown(page).then((ids) => ids.slice(0, 9))).toEqual(created);

  // Last updated: the edited gist is first now.
  await chooseOrder(page, 'Last updated');
  await expect(sortButton(page)).toHaveAccessibleName('Sort gists: Last updated');
  const byUpdated = await expected(page, 'updatedAt', 8);
  await expect.poll(() => shown(page).then((ids) => ids.slice(0, 8))).toEqual(byUpdated);
  expect(byUpdated[0]).not.toBe(byCreated[0]);

  // Name: ascending by title, and it is remembered after a reload.
  await chooseOrder(page, 'Name (A to Z)');
  const titles = () =>
    page
      .locator('[data-row-key^="gist:"][aria-level="1"]')
      .evaluateAll((rows) =>
        rows.map((row) => row.querySelector('span.truncate')?.textContent ?? ''),
      );
  await expect.poll(async () => (await titles()).length).toBeGreaterThan(5);
  const names = await titles();
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
  expect(names).toEqual([...names].sort(collator.compare));
  await page.reload();
  await expect(sortButton(page)).toHaveAccessibleName('Sort gists: Name (A to Z)');
});

test('people who saved settings before get newest first, and keep their other settings', async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      'snipspaces.settings',
      JSON.stringify({ explorerSort: 'name', tabSize: 4 }),
    );
  });
  await signIn(page);
  await expect(sortButton(page)).toHaveAccessibleName('Sort gists: Newest first');
  expect(
    await page.evaluate(
      () =>
        (JSON.parse(localStorage.getItem('snipspaces.settings') ?? '{}') as { tabSize?: number })
          .tabSize,
    ),
  ).toBe(4);
});
