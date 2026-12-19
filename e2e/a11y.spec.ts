/**
 * Accessibility audit (WCAG 2.1 A and AA, via axe) of the screens, panels, menus and dialogs that
 * the other tests do not already check, in both themes. Results are summarised in docs/QUALITY.md.
 */
import type { Page } from '@playwright/test';
import { expect, expectNoA11yViolations, signIn, test } from './fixtures';
import { fakeSecret, mockGists, openViaQuickOpen, typeAtTop } from './phase2-helpers';

test.beforeEach(async ({ resetMock }) => {
  await resetMock();
});

/** Menus and dialogs fade in; axe must see their final colours. */
async function audit(page: Page, surface: string) {
  await test.step(surface, async () => {
    await page.waitForTimeout(150);
    await expectNoA11yViolations(page);
  });
}

for (const colorScheme of ['dark', 'light'] as const) {
  test(`every screen passes axe in the ${colorScheme} theme`, async ({ page, cspViolations }) => {
    test.setTimeout(90_000);
    await page.emulateMedia({ colorScheme });
    await signIn(page);
    await expect(page.getByTestId('sync-status')).toHaveText('Synced');
    await audit(page, 'welcome');

    await page.getByRole('button', { name: /^Account/ }).click();
    await expect(page.getByRole('menu')).toBeVisible();
    await audit(page, 'account menu');
    await page.keyboard.press('Escape');

    const tree = page.getByRole('tree');
    await tree.getByRole('treeitem').nth(5).click({ button: 'right' });
    await expect(page.getByRole('menu')).toBeVisible();
    await audit(page, 'gist context menu');
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: 'New Gist', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'New Gist' })).toBeVisible();
    await audit(page, 'new gist dialog');
    await page.keyboard.press('Escape');

    await page.getByRole('tab', { name: 'Favorites' }).click();
    await audit(page, 'favorites');

    await page.keyboard.press('ControlOrMeta+Shift+F');
    await page.getByRole('searchbox', { name: 'Search in gists' }).fill('const');
    await expect(page.getByTestId('search-summary')).toContainText(/result/);
    await audit(page, 'search results');
    await page.keyboard.press('ControlOrMeta+Shift+E');

    await page.getByRole('button', { name: 'Settings' }).click();
    await expect(page.getByRole('tabpanel', { name: 'Settings' })).toBeVisible();
    await audit(page, 'settings');

    const gist = (await mockGists(page)).find((g) =>
      Object.keys(g.files).some((f) => f.endsWith('.ts')),
    );
    const file = Object.keys(gist?.files ?? {}).find((f) => f.endsWith('.ts')) ?? '';
    await openViaQuickOpen(page, gist?.id ?? '', file);
    await page.keyboard.press('ControlOrMeta+P');
    await expect(page.getByRole('option').first()).toBeVisible();
    await audit(page, 'quick open');
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: /^Timeline/ }).click();
    await expect(page.getByRole('list', { name: `Revisions of ${file}` })).toBeVisible();
    await audit(page, 'timeline');

    await page.getByRole('tab', { selected: true }).filter({ hasText: file }).click({
      button: 'right',
    });
    await expect(page.getByRole('menu')).toBeVisible();
    await audit(page, 'tab menu');
    await page.keyboard.press('Escape');

    await typeAtTop(page, `const key = "${fakeSecret()}"; `);
    await page.keyboard.press('ControlOrMeta+S');
    await expect(page.getByRole('dialog', { name: 'Possible secret in this gist' })).toBeVisible();
    await audit(page, 'secret warning');
    await page.keyboard.press('Escape');

    expect(cspViolations).toEqual([]);
  });
}
