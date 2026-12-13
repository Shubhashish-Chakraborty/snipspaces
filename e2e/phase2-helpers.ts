import { expect, type Page } from '@playwright/test';

export interface MockGist {
  id: string;
  description: string | null;
  public: boolean;
  files: Record<string, { type: string; size: number; content?: string }>;
}

/** Assembled at runtime: no secret-shaped literal is committed. */
export const fakeSecret = (): string => ['ghp', 'aB3dE5fG7hJ9kL1mN2pQ4rS6tU8vW0xYzC12'].join('_');

export async function mockGists(page: Page): Promise<MockGist[]> {
  const gists: MockGist[] = [];
  for (const pageNo of [1, 2]) {
    const response = await page.request.get(`/api/github/gists?per_page=100&page=${pageNo}`);
    gists.push(...((await response.json()) as MockGist[]));
  }
  return gists;
}

export async function remoteGist(page: Page, id: string): Promise<MockGist> {
  return (await (await page.request.get(`/api/github/gists/${id}`)).json()) as MockGist;
}

export async function openViaQuickOpen(page: Page, id: string, filename: string): Promise<void> {
  // The library has to be in the browser before Quick Open can list it.
  await expect(page.getByTestId('sync-status')).toHaveText('Synced');
  await page.keyboard.press('ControlOrMeta+P');
  await page.getByRole('combobox', { name: 'Go to File' }).fill(filename.replace(/\.\w+$/, ''));
  await page.locator(`[cmdk-item][data-value="${id}/${filename}"]`).click();
  await expect(page.locator('.monaco-editor .view-lines').first()).toBeVisible({ timeout: 15_000 });
}

/** Types at the start of the first line of the editor on screen. */
export async function typeAtTop(page: Page, text: string): Promise<void> {
  await page
    .locator('.monaco-editor .view-lines')
    .first()
    .click({ position: { x: 4, y: 4 } });
  await page.keyboard.press('Home');
  await page.keyboard.type(text);
  await page.waitForTimeout(500); // drafts are written after a 300 ms debounce
}
