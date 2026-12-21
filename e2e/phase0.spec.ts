import { expect, expectNoA11yViolations, signIn, test } from './fixtures';

test.beforeEach(async ({ resetMock }) => {
  await resetMock();
});

test('login screen explains the access requested and passes axe', async ({
  page,
  cspViolations,
}) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'SnipSpaces' })).toBeVisible();
  await expect(page.getByText('read and write your gists. No repositories.')).toBeVisible();
  await expect(
    page.getByText('SnipSpaces is not affiliated with GitHub or Microsoft.'),
  ).toBeVisible();
  await expectNoA11yViolations(page);
  expect(cspViolations).toEqual([]);
});

test('signs in through the OAuth redirect flow and loads gists from the mock', async ({
  page,
  cspViolations,
}) => {
  await signIn(page);
  // Fixture descriptions use the [[folder]] convention: virtual folders appear at the top level.
  const tree = page.getByRole('tree', { name: 'Gists' });
  await expect(tree.getByRole('treeitem', { name: 'Work' })).toBeVisible();
  await expect(
    tree.getByRole('img', { name: 'Secret: anyone with the link can view. Not private.' }).first(),
  ).toBeVisible();
  await expect(page.getByText(/^API [\d,]+\/5,000$/)).toBeVisible();

  const session = await page.request.get('/api/auth/session');
  expect(await session.json()).toMatchObject({ authenticated: true, user: { login: 'mock-user' } });

  // The token never reaches JavaScript: the session cookie is HttpOnly.
  expect(await page.evaluate(() => document.cookie)).not.toContain('snipspaces_session');
  const cookies = await page.context().cookies();
  expect(cookies.find((c) => c.name === 'snipspaces_session')).toMatchObject({
    httpOnly: true,
    sameSite: 'Lax',
  });
  expect(cspViolations).toEqual([]);
});

test('workbench passes axe in both themes and the theme choice persists', async ({
  page,
  cspViolations,
}) => {
  await signIn(page);
  await expect(page.getByRole('tree', { name: 'Gists' })).toBeVisible();
  await expectNoA11yViolations(page);

  await page.getByRole('button', { name: 'Manage' }).click();
  await page.getByRole('menuitem', { name: /Switch to (Light|Dark) Theme/ }).click();
  const theme = await page.evaluate(() => document.documentElement.dataset.theme);
  expect(theme).toMatch(/^(light|dark)$/);
  await expectNoA11yViolations(page);

  await page.reload();
  await expect(page.getByRole('tab', { name: 'Explorer' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe(theme);
  expect(cspViolations).toEqual([]);
});

test('cancelling on GitHub returns to the login screen with a clear message', async ({
  page,
  cspViolations,
}) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Continue with GitHub' }).click();
  await page.getByRole('link', { name: 'Cancel' }).click();
  await expect(page.getByRole('alert')).toHaveText(
    'Sign-in was cancelled on GitHub. Nothing was shared.',
  );
  await expect(page).toHaveURL('/');
  expect(cspViolations).toEqual([]);
});

test('sign out returns to the login screen', async ({ page, cspViolations }) => {
  await signIn(page);
  await page.getByRole('button', { name: 'Account: mock-user' }).click();
  await page.getByRole('menuitem', { name: 'Sign Out', exact: true }).click();
  await expect(page.getByRole('status')).toHaveText('Signed out.');
  const session = await page.request.get('/api/auth/session');
  expect(await session.json()).toEqual({ authenticated: false });
  expect(cspViolations).toEqual([]);
});

test('sign out and revoke access revokes the token', async ({ page, cspViolations }) => {
  await signIn(page);
  await page.getByRole('button', { name: 'Account: mock-user' }).click();
  await page.getByRole('menuitem', { name: 'Sign Out and Revoke Access' }).click();
  await expect(page.getByRole('status')).toContainText('access to your gists was revoked');
  expect(cspViolations).toEqual([]);
});

test('the side bar can be hidden and shown from the activity bar', async ({ page }) => {
  await signIn(page);
  const explorer = page.getByRole('tab', { name: 'Explorer' });
  await explorer.click();
  await expect(explorer).toHaveAttribute('aria-selected', 'false');
  await explorer.click();
  await expect(explorer).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tree', { name: 'Gists' })).toBeVisible();
});

test('narrow windows get a desktop-only notice', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 700 });
  await page.goto('/');
  await expect(page.getByText('SnipSpaces is built for desktop browsers.')).toBeVisible();
});

test('production responses carry the strict security headers', async ({ page }) => {
  const response = await page.goto('/');
  const headers = response?.headers() ?? {};
  expect(headers['content-security-policy']).toContain("script-src 'self'");
  expect(headers['content-security-policy']).not.toContain('unsafe-eval');
  expect(headers['content-security-policy']).toMatch(/script-src 'self';/);
  expect(headers['x-content-type-options']).toBe('nosniff');
  expect(headers['cache-control']).toBe('no-cache');
});
