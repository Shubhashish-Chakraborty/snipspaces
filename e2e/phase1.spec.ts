/**
 * Phase 1 acceptance (spec section 12): cached load, edit and save a multi-file gist, reload keeps
 * tabs and drafts, no concurrent API calls, 304 on revalidation, create, delete, conflict,
 * rate-limit banner, keyboard tree. Runs against the production build + mock GitHub.
 */
import type { APIRequestContext, Page } from '@playwright/test';
import { expect, expectNoA11yViolations, signIn, test } from './fixtures';

interface MockStats {
  requests: number;
  maxConcurrent: number;
  concurrentViolations: number;
  writePacingViolations: number;
  notModified: number;
  rateLimitRemaining: number;
}

interface ListedGist {
  id: string;
  description: string | null;
  files: Record<string, { filename: string; type: string; size: number }>;
}

const WRITE = { 'x-snipspaces-csrf': '1' };

async function control(request: APIRequestContext, baseURL: string, body: object) {
  const response = await request.post(`${baseURL}/api/mock-github/__control`, {
    data: body,
    headers: { ...WRITE, Origin: baseURL },
  });
  expect(response.ok()).toBe(true);
  return ((await response.json()) as { stats: MockStats }).stats;
}

async function stats(request: APIRequestContext, baseURL: string): Promise<MockStats> {
  return (
    (await (await request.get(`${baseURL}/api/mock-github/__control`)).json()) as {
      stats: MockStats;
    }
  ).stats;
}

/** A gist with a description title, at least two small text files, found through the proxy. */
async function multiFileGist(page: Page): Promise<{ id: string; title: string; files: string[] }> {
  const response = await page.request.get('/api/github/gists?per_page=100');
  const gists = (await response.json()) as ListedGist[];
  for (const gist of gists) {
    const files = Object.values(gist.files).filter(
      (f) => f.type.startsWith('text') || f.type.startsWith('application/'),
    );
    const title = (gist.description ?? '')
      .split(' - ')[0]
      ?.split('/')
      .pop()
      ?.replace(/\s#.*$/, '')
      .trim();
    if (
      files.length >= 2 &&
      title &&
      files.every((f) => f.size < 50_000) &&
      !(gist.description ?? '').includes('://')
    ) {
      return { id: gist.id, title, files: files.map((f) => f.filename) };
    }
  }
  throw new Error('fixture has no multi-file gist');
}

async function openFile(
  page: Page,
  gistId: string,
  filename: string,
  filter: string,
): Promise<void> {
  await page.getByRole('searchbox', { name: 'Filter gists' }).fill(filter);
  const row = page.locator(`[data-row-key="${`file:${gistId}/${filename}`.replace(/"/g, '\\"')}"]`);
  await row.dblclick();
  await expect(page.locator('.monaco-editor .view-lines')).toBeVisible({ timeout: 15_000 });
}

async function appendText(page: Page, text: string): Promise<void> {
  await page.locator('.monaco-editor .view-lines').click({ position: { x: 200, y: 4 } });
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End');
  await page.keyboard.type(text);
}

function editorText(page: Page): Promise<string> {
  return page
    .locator('.monaco-editor .view-lines')
    .innerText()
    .then((t) => t.replace(/\u00a0/g, ' '));
}

function editorTabs(page: Page) {
  return page.getByRole('tablist', { name: 'Open editors' }).getByRole('tab');
}

async function remoteFile(page: Page, gistId: string, filename: string): Promise<string> {
  const gist = (await (await page.request.get(`/api/github/gists/${gistId}`)).json()) as {
    files: Record<string, { content: string }>;
  };
  return gist.files[filename]?.content ?? '';
}

test.beforeEach(async ({ resetMock }) => {
  await resetMock();
});

test('opens 150 gists instantly from the local cache on the next visit', async ({
  page,
  cspViolations,
}) => {
  await signIn(page);
  await expect(page.getByRole('treeitem', { name: 'Work' })).toBeVisible();
  // Second visit: hold every GitHub response for 5 s; the tree must still render from IndexedDB.
  await page.route('**/api/github/**', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 5_000));
    await route.continue();
  });
  const started = Date.now();
  await page.reload();
  await expect(page.getByRole('treeitem', { name: 'Work' })).toBeVisible({ timeout: 4_000 });
  expect(Date.now() - started).toBeLessThan(4_000);
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  expect(cspViolations).toEqual([]);
});

test('edits two files of a multi-file gist and saves them in one revision', async ({
  page,
  baseURL,
  cspViolations,
}) => {
  await signIn(page);
  const gist = await multiFileGist(page);
  const [first, second] = gist.files as [string, string];

  await openFile(page, gist.id, first, gist.title);
  await appendText(page, '\n// first edit');
  await expect(editorTabs(page).filter({ hasText: first })).toHaveAttribute(
    'aria-label',
    /unsaved changes/,
  );

  await openFile(page, gist.id, second, gist.title);
  await appendText(page, '\n// second edit');
  await expect(editorTabs(page).filter({ hasText: second })).toHaveAttribute(
    'aria-label',
    /unsaved changes/,
  );

  const before = await stats(page.request, baseURL ?? '');
  await page.keyboard.press('ControlOrMeta+S');
  await expect(page.getByText('Saved to GitHub.')).toBeVisible();
  const after = await stats(page.request, baseURL ?? '');
  // Exactly one conditional GET (conflict check) and one PATCH carrying both files.
  expect(after.requests - before.requests).toBe(2);
  await expect(editorTabs(page).filter({ hasText: first })).not.toHaveAttribute(
    'aria-label',
    /unsaved/,
  );

  expect(await remoteFile(page, gist.id, first)).toContain('// first edit');
  expect(await remoteFile(page, gist.id, second)).toContain('// second edit');
  const commits = (await (
    await page.request.get(`/api/github/gists/${gist.id}/commits`)
  ).json()) as unknown[];
  expect(commits.length).toBeGreaterThanOrEqual(2);
  expect(after.writePacingViolations).toBe(0);
  expect(cspViolations).toEqual([]);
});

test('reload keeps open tabs and unsaved drafts', async ({ page, cspViolations }) => {
  await signIn(page);
  const gist = await multiFileGist(page);
  const [first] = gist.files as [string];
  await openFile(page, gist.id, first, gist.title);
  await appendText(page, '\n// draft survives reload');
  await expect(editorTabs(page).filter({ hasText: first })).toHaveAttribute(
    'aria-label',
    /unsaved changes/,
  );
  await page.waitForTimeout(500); // drafts are written after a 300 ms debounce

  await page.reload();
  await expect(editorTabs(page).filter({ hasText: first })).toHaveAttribute(
    'aria-label',
    /unsaved changes/,
  );
  await expect(page.locator('.monaco-editor .view-lines')).toBeVisible({ timeout: 15_000 });
  await expect.poll(() => editorText(page)).toContain('// draft survives reload');
  expect(await remoteFile(page, gist.id, first)).not.toContain('draft survives reload');
  expect(cspViolations).toEqual([]);
});

test('never sends concurrent GitHub requests, and revalidation is a free 304', async ({
  page,
  baseURL,
}) => {
  await control(page.request, baseURL ?? '', { latencyMs: 40 });
  await signIn(page);
  await expect(page.getByRole('treeitem', { name: 'Work' })).toBeVisible();
  await expect(page.getByTestId('sync-status')).toHaveText('Synced');
  // Let hydration (raw content, not REST) run alongside.
  await page.waitForTimeout(1_500);
  const first = await stats(page.request, baseURL ?? '');
  expect(first.maxConcurrent).toBe(1);
  expect(first.concurrentViolations).toBe(0);

  const remaining = first.rateLimitRemaining;
  await page.reload();
  await expect(page.getByTestId('sync-status')).toHaveText('Synced');
  const second = await stats(page.request, baseURL ?? '');
  expect(second.notModified).toBeGreaterThan(first.notModified);
  // GET /user on the session check is conditional too: revalidating cost no quota at all.
  expect(second.rateLimitRemaining).toBe(remaining);
  expect(second.concurrentViolations).toBe(0);
});

test('creates a secret gist from the New Gist dialog', async ({ page, cspViolations }) => {
  await signIn(page);
  await page.getByRole('button', { name: 'New Gist', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'New Gist' });
  await expect(
    dialog.getByText('Secret: anyone with the link can view. Not private.'),
  ).toBeVisible();
  await dialog.getByLabel('Description').fill('E2E/Created/Hello from e2e - notes #e2e');
  await dialog.getByLabel('First file name').fill('hello.md');
  await dialog.getByRole('button', { name: 'Create' }).click();

  await expect(page.locator('.monaco-editor .view-lines')).toBeVisible({ timeout: 15_000 });
  await page.keyboard.press('ControlOrMeta+S');
  await expect(page.getByText(/GitHub does not accept empty files/)).toBeVisible();

  await appendText(page, '# Hello');
  await page.keyboard.press('ControlOrMeta+S');
  await expect(page.getByText('Gist created on GitHub.')).toBeVisible();
  // One key press creates exactly one gist (a double-handled shortcut once created two).
  const listed = (await (
    await page.request.get('/api/github/gists?per_page=100')
  ).json()) as ListedGist[];
  expect(listed.filter((g) => g.description?.includes('Hello from e2e'))).toHaveLength(1);
  await page.getByRole('searchbox', { name: 'Filter gists' }).fill('Hello from e2e');
  const row = page.getByRole('treeitem', { name: /Hello from e2e/ });
  await expect(row).toBeVisible();
  await expect(
    row.getByRole('img', { name: 'Secret: anyone with the link can view. Not private.' }),
  ).toBeVisible();
  expect(cspViolations).toEqual([]);
});

test('public gists need an explicit confirmation', async ({ page }) => {
  await signIn(page);
  await page.getByRole('button', { name: 'New Gist', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'New Gist' });
  await dialog.getByLabel('First file name').fill('public.md');
  await dialog.getByRole('radio', { name: /Public/ }).check();
  await expect(dialog.getByRole('button', { name: 'Create' })).toBeDisabled();
  await dialog.getByRole('checkbox', { name: /visible to everyone/ }).check();
  await expect(dialog.getByRole('button', { name: 'Create' })).toBeEnabled();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
});

test('deletes a gist after a confirmation that says it is permanent', async ({
  page,
  cspViolations,
}) => {
  await signIn(page);
  const gist = await multiFileGist(page);
  await page.getByRole('searchbox', { name: 'Filter gists' }).fill(gist.title);
  const row = page.locator(`[data-row-key="gist:${gist.id}"]`);
  await row.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Delete Gist…' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('permanent');
  await dialog.getByRole('button', { name: 'Delete Gist' }).click();
  await expect(row).toHaveCount(0);
  expect((await page.request.get(`/api/github/gists/${gist.id}`)).status()).toBe(404);
  expect(cspViolations).toEqual([]);
});

test('detects a conflicting change on GitHub and lets the user keep theirs', async ({
  page,
  baseURL,
  cspViolations,
}) => {
  await signIn(page);
  const gist = await multiFileGist(page);
  const [first] = gist.files as [string];
  await openFile(page, gist.id, first, gist.title);
  await appendText(page, '\n// my local change');
  await page.waitForTimeout(500);

  // Someone else edits the gist on GitHub meanwhile.
  await page.waitForTimeout(1_100); // mock enforces 1 s between writes
  const remote = await page.request.patch(`/api/github/gists/${gist.id}`, {
    data: { files: { [first]: { content: 'changed elsewhere\n' } } },
    headers: { ...WRITE, Origin: baseURL ?? '' },
  });
  expect(remote.ok()).toBe(true);
  await page.waitForTimeout(1_100);

  await page.keyboard.press('ControlOrMeta+S');
  const dialog = page.getByRole('dialog', { name: 'This gist changed on GitHub' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Keep Mine (overwrite)' }).click();
  await expect(page.getByText('Saved to GitHub.')).toBeVisible();
  expect(await remoteFile(page, gist.id, first)).toContain('// my local change');
  expect(cspViolations).toEqual([]);
});

test('shows a countdown banner when the GitHub quota is used up', async ({ page, baseURL }) => {
  await signIn(page);
  await expect(page.getByTestId('sync-status')).toHaveText('Synced');
  await control(page.request, baseURL ?? '', { rateLimit: 'primary' });
  await page.getByRole('button', { name: 'Refresh from GitHub' }).click();
  const banner = page.getByTestId('rate-limit-banner');
  await expect(banner).toContainText('GitHub API quota is used up');
  await expect(banner).toContainText(/resumes at .+ \(in (\d+:)?\d{1,2}:\d{2}\)/);
  await expect(page.getByTestId('sync-status')).toHaveText('Rate limited');
});

test('the explorer tree is fully keyboard operable', async ({ page }) => {
  await signIn(page);
  const tree = page.getByRole('tree', { name: 'Gists' });
  await tree.focus();
  await page.keyboard.press('Home');
  await expect(tree).toHaveAttribute('aria-activedescendant', /folder/);
  await page.keyboard.press('ArrowRight'); // expand folder
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  const active = await tree.getAttribute('aria-activedescendant');
  expect(active).toBeTruthy();
  await expect(page.locator(`[id="${active}"]`)).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('End');
  await expect(
    page.locator(`[id="${await tree.getAttribute('aria-activedescendant')}"]`),
  ).toHaveAttribute('aria-posinset', /\d+/);
});

test('workbench with an open editor passes axe', async ({ page, cspViolations }) => {
  await signIn(page);
  const gist = await multiFileGist(page);
  await openFile(page, gist.id, gist.files[0] ?? '', gist.title);
  await expectNoA11yViolations(page);
  expect(cspViolations).toEqual([]);
});

// The editor picks some defaults by operating system (it reads the user agent), so a developer on
// macOS would not see what Linux users and CI see. These tests deliberately present as Linux to
// check what is on screen; they send no shortcuts, so a faked OS cannot hide a keyboard bug (D-044).
test.describe('with the editor defaults used on Linux', () => {
  test.use({
    userAgent:
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
  });

  for (const colorScheme of ['light', 'dark'] as const) {
    test(`an open editor passes axe in the ${colorScheme} theme`, async ({
      page,
      cspViolations,
    }) => {
      await page.emulateMedia({ colorScheme });
      await signIn(page);
      const gist = await multiFileGist(page);
      await openFile(page, gist.id, gist.files[0] ?? '', gist.title);
      await expectNoA11yViolations(page);
      expect(cspViolations).toEqual([]);
    });
  }
});
