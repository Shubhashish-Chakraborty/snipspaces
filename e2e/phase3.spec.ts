/**
 * Phase 3: signing out removes this browser's copy (with a warning for unsaved work, and in other
 * tabs too), and the legal pages can be read by anyone. Runs against the mock GitHub.
 */
import type { Page } from '@playwright/test';
import { expect, expectNoA11yViolations, signIn, test } from './fixtures';
import { mockGists, openViaQuickOpen, typeAtTop } from './phase2-helpers';

test.beforeEach(async ({ resetMock }) => {
  await resetMock();
});

const databases = (page: Page) =>
  page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name));

async function chooseSignOut(page: Page) {
  await page.getByRole('button', { name: /^Account/ }).click();
  await page.getByRole('menuitem', { name: 'Sign Out', exact: true }).click();
}

async function editWithoutSaving(page: Page): Promise<string> {
  const gist = (await mockGists(page)).find((g) =>
    Object.keys(g.files).some((f) => f.endsWith('.ts')),
  );
  const file = Object.keys(gist?.files ?? {}).find((f) => f.endsWith('.ts')) ?? '';
  await openViaQuickOpen(page, gist?.id ?? '', file);
  await typeAtTop(page, 'not saved yet ');
  return file;
}

test('signing out warns about unsaved work, then deletes the copy in this browser', async ({
  page,
  cspViolations,
}) => {
  await signIn(page);
  const file = await editWithoutSaving(page);

  await chooseSignOut(page);
  const warning = page.getByRole('dialog', { name: 'Sign out with unsaved changes?' });
  await expect(warning).toContainText(file);
  await expect(warning.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await expectNoA11yViolations(page);
  await page.keyboard.press('Enter'); // the safe choice
  await expect(warning).toBeHidden();
  await expect(page.locator('.monaco-editor .view-lines')).toContainText('not saved yet');

  await chooseSignOut(page);
  await warning.getByRole('button', { name: 'Sign Out and Delete' }).click();
  await expect(page.getByText('Signed out.', { exact: true })).toBeVisible();
  await expect.poll(() => databases(page)).not.toContain('snipspaces');
  expect(
    await page.evaluate(() => localStorage.getItem('snipspaces.explorer.expanded')),
  ).toBeNull();

  // Signing in again starts clean.
  await signIn(page);
  await expect(page.getByTestId('sync-status')).toHaveText('Synced');
  await expect(page.getByRole('tablist', { name: 'Open editors' })).toHaveCount(0);
  expect(cspViolations).toEqual([]);
});

test('signing out in one tab signs the other tabs out, without a leftover copy', async ({
  page,
  context,
}) => {
  await signIn(page);
  await expect(page.getByTestId('sync-status')).toHaveText('Synced');
  const other = await context.newPage();
  const otherErrors: string[] = [];
  other.on('pageerror', (e) => otherErrors.push(e.message));
  await other.goto('/');
  await expect(other.getByTestId('sync-status')).toHaveText('Synced');

  await chooseSignOut(page); // nothing unsaved: no question
  await expect(page.getByText('Signed out.', { exact: true })).toBeVisible();
  await expect(other.getByText('Signed out in another tab.')).toBeVisible();
  await expect.poll(() => databases(page)).not.toContain('snipspaces');
  expect(otherErrors).toEqual([]);
});

for (const [path, title] of [
  ['/privacy', 'Privacy Policy'],
  ['/terms', 'Terms of Service'],
  ['/cookies', 'Cookies'],
  ['/licenses', 'Licenses'],
] as const) {
  test(`${title} is readable without signing in, and passes axe in both themes`, async ({
    page,
    cspViolations,
  }) => {
    for (const colorScheme of ['dark', 'light'] as const) {
      await page.emulateMedia({ colorScheme });
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
      await expect(page.getByText('Last updated:')).toBeVisible();
      if (path === '/licenses') {
        const react = page.locator('details', { hasText: /^react \d/ });
        await react.locator('summary').click();
        await expect(react.locator('pre')).toContainText('Permission is hereby granted');
        expect(await page.locator('details').count()).toBeGreaterThan(100);
      }
      await expectNoA11yViolations(page);
    }
    expect(cspViolations).toEqual([]);
  });
}

test('the footer leads to the contact page, which passes axe in both themes', async ({
  page,
  context,
  cspViolations,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  for (const colorScheme of ['dark', 'light'] as const) {
    await page.emulateMedia({ colorScheme });
    await page.goto('/');
    await page.getByRole('link', { name: 'Contact' }).click();
    await expect(page).toHaveURL(/\/contact$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Talk to the developer');
    await expectNoA11yViolations(page);
  }
  await page.getByRole('button', { name: 'Copy address' }).click();
  await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('@');
  expect(cspViolations).toEqual([]);
});

test('a visitor writes from the contact page; a failure loses nothing', async ({
  page,
  cspViolations,
  baseURL,
}) => {
  const mockControl = (data: object) =>
    page.request.post('/api/mock-github/__control', {
      data,
      headers: { 'x-snipspaces-csrf': '1', Origin: baseURL ?? '' },
    });
  await page.goto('/contact');
  await page.getByRole('button', { name: /Report a bug/ }).click();
  await expect(page.getByRole('textbox', { name: 'Your name' })).toBeFocused();
  // Real key presses, Tab between the boxes: the hidden trap is never reached.
  await page.keyboard.type('Asha');
  await page.keyboard.press('Tab');
  await page.keyboard.type('asha@example.test');
  await page.keyboard.press('Tab');
  await page.keyboard.type('Saving');
  await page.keyboard.press('Tab');
  await page.keyboard.type('Saving a large file did nothing.');
  await expectNoA11yViolations(page);

  await mockControl({ emailFails: true });
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(page.getByRole('alert')).toContainText('could not be sent');
  await expect(page.getByRole('textbox', { name: 'Message' })).toHaveValue(
    'Saving a large file did nothing.',
  );
  await expectNoA11yViolations(page);

  await mockControl({ emailFails: false });
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(page.getByText('Message sent. Thank you!')).toBeVisible();
  await expectNoA11yViolations(page);
  const { emails } = (await (await page.request.get('/api/mock-github/__control')).json()) as {
    emails: { reply_to: string; subject: string }[];
  };
  expect(emails).toMatchObject([
    { reply_to: 'asha@example.test', subject: '[SnipSpaces: Bug report] Saving' },
  ]);
  expect(cspViolations).toEqual([]);
});
