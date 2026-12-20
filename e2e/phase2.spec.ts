/**
 * Phase 2 acceptance (spec section 12): local search, Quick Open and command palette, timeline
 * diffs, a conflict flow that cannot overwrite an unseen remote change, the secret warning, moving
 * gists between folders, duplicate, and the Markdown preview. Runs against the production build
 * with the mock GitHub.
 */
import type { Page } from '@playwright/test';
import { expect, expectNoA11yViolations, signIn, test } from './fixtures';
import { fakeSecret, mockGists, openViaQuickOpen, remoteGist, typeAtTop } from './phase2-helpers';

test.beforeEach(async ({ resetMock }) => {
  await resetMock();
});

const editorTabs = (page: Page) =>
  page.getByRole('tablist', { name: 'Open editors' }).getByRole('tab');

/**
 * Puts text in the editor exactly (no auto-closing as with typing), one line at a time: in Firefox
 * the test tool's multi-line insert adds the text twice (typing and pasting do not).
 */
async function insertLines(page: Page, text: string) {
  const lines = text.split('\n');
  for (const [i, line] of lines.entries()) {
    if (i > 0) await page.keyboard.press('Enter');
    if (line !== '') await page.keyboard.insertText(line);
  }
}

/** A new gist from the Explorer, with its first file open in the editor. */
async function newGist(page: Page, filename: string) {
  await page.getByRole('button', { name: 'New Gist', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'New Gist' });
  await dialog.getByLabel('First file name').fill(filename);
  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(editorTabs(page).and(page.getByRole('tab', { name: filename }))).toBeVisible();
  await expect(page.locator('.monaco-editor .view-lines')).toBeVisible({ timeout: 15_000 });
  await page.locator('.monaco-editor .view-lines').click();
}

/**
 * Hydration fetches every file in the background; searching the whole library needs it done. The
 * status bar cannot tell "not started yet" from "finished", so ask the browser's database.
 */
async function indexed(page: Page) {
  await expect(page.getByTestId('sync-status')).toHaveText('Synced');
  await expect.poll(() => filesWithoutContent(page), { timeout: 40_000 }).toBe(0);
}

/** Text files small enough to be indexed that are not downloaded yet (-1: nothing listed yet). */
function filesWithoutContent(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const open = indexedDB.open('snipspaces');
        open.onsuccess = () => {
          const request = open.result.transaction('files').objectStore('files').getAll();
          request.onsuccess = () => {
            const files = request.result as { content?: string; type: string; size: number }[];
            open.result.close();
            resolve(
              files.length === 0
                ? -1
                : files.filter(
                    (f) =>
                      f.content === undefined && f.size <= 524288 && !f.type.startsWith('image/'),
                  ).length,
            );
          };
        };
      }),
  );
}

async function plainGist(page: Page) {
  const gists = await mockGists(page);
  const gist = gists.find(
    (g) => !g.public && g.description?.startsWith('Work/') && firstTextFile(g) !== undefined,
  );
  if (!gist) throw new Error('fixture has no suitable gist');
  return { ...gist, file: firstTextFile(gist)! };
}

function firstTextFile(gist: { files: Record<string, { type: string; size: number }> }) {
  return Object.entries(gist.files).find(
    ([name, f]) => !name.endsWith('.csv') && !name.endsWith('.png') && f.size < 20_000,
  )?.[0];
}

test('the secret warning: Enter cancels, and nothing is sent until "Save Anyway"', async ({
  page,
  cspViolations,
}) => {
  await signIn(page);
  const gist = await plainGist(page);
  await openViaQuickOpen(page, gist.id, gist.file);
  await typeAtTop(page, `token = ${fakeSecret()} `);
  await page.keyboard.press('ControlOrMeta+S');

  const dialog = page.getByRole('dialog', { name: 'Possible secret in this gist' });
  await expect(dialog).toContainText('Nothing has been sent to GitHub yet');
  await expect(dialog).toContainText('GitHub token');
  await expect(dialog).not.toContainText(fakeSecret());
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await page.waitForTimeout(500);
  expect((await remoteGist(page, gist.id)).files[gist.file]?.content).not.toContain('ghp_');

  await page.keyboard.press('ControlOrMeta+S');
  await dialog.getByRole('button', { name: 'Save Anyway' }).click();
  await expect(page.getByText('Saved to GitHub.')).toBeVisible();
  expect((await remoteGist(page, gist.id)).files[gist.file]?.content).toContain('ghp_');
  expect(cspViolations).toEqual([]);
});

test('a conflict is resolved side by side and never overwrites an unseen change', async ({
  page,
  baseURL,
  cspViolations,
}) => {
  await signIn(page);
  const gist = await plainGist(page);
  await openViaQuickOpen(page, gist.id, gist.file);
  await typeAtTop(page, 'mine ');

  await page.waitForTimeout(1100); // the mock enforces 1 s between writes
  await changeOnGitHub(page, baseURL, gist.id, gist.file, 'theirs, first\n');
  await page.keyboard.press('ControlOrMeta+S');

  const keep = page.getByRole('button', { name: 'Keep Mine and Save' });
  await expect(keep).toBeVisible();
  const diff = page.getByTestId('diff-editor');
  await expect(diff).toContainText('theirs, first');
  await expect(diff).toContainText('mine');
  expect((await remoteGist(page, gist.id)).files[gist.file]?.content).toBe('theirs, first\n');

  // It changes again while the user is looking: keeping "mine" must not destroy the unseen text.
  await page.waitForTimeout(1100);
  await changeOnGitHub(page, baseURL, gist.id, gist.file, 'theirs, second\n');
  await keep.click();
  await expect(page.getByText('GitHub changed again while you were reviewing')).toBeVisible();
  await expect(diff).toContainText('theirs, second');
  expect((await remoteGist(page, gist.id)).files[gist.file]?.content).toBe('theirs, second\n');

  await page.waitForTimeout(1100);
  await page.keyboard.press('ControlOrMeta+S'); // Ctrl/Cmd+S here saves the reviewed result
  await expect(page.getByText('Saved to GitHub.')).toBeVisible();
  expect((await remoteGist(page, gist.id)).files[gist.file]?.content).toContain('mine ');
  await expect(page.getByTestId('diff-editor')).toHaveCount(0);
  await page.waitForTimeout(500); // late errors from closing the diff editor
  expect(cspViolations).toEqual([]);
});

async function changeOnGitHub(
  page: Page,
  baseURL: string | undefined,
  id: string,
  filename: string,
  content: string,
) {
  const response = await page.request.patch(`/api/github/gists/${id}`, {
    data: { files: { [filename]: { content } } },
    headers: { 'x-snipspaces-csrf': '1', Origin: baseURL ?? '' },
  });
  expect(response.ok()).toBe(true);
}

test('drags a gist into a folder, rewriting only the folder path, with undo', async ({
  page,
  cspViolations,
}) => {
  await signIn(page);
  await expect(page.getByTestId('sync-status')).toHaveText('Synced');
  // A gist at the top level with a plain description.
  const gist = (await mockGists(page)).find(
    (g) => g.description && !/\/|:\/\//.test(g.description) && g.description.includes('#'),
  );
  if (!gist) throw new Error('fixture has no top-level gist');
  const before = gist.description ?? '';

  const row = page.locator(`[data-row-key="gist:${gist.id}"]`);
  await page.getByRole('button', { name: 'Collapse All' }).click();
  await row.scrollIntoViewIfNeeded().catch(() => undefined);
  for (let i = 0; i < 40 && !(await row.isVisible()); i++) {
    await page.getByRole('tree', { name: 'Gists' }).evaluate((tree) => tree.scrollBy(0, 300));
    await page.waitForTimeout(50);
  }
  await row.hover();
  const from = (await row.boundingBox())!;
  await page.mouse.down();
  await page.mouse.move(from.x + 40, from.y - 20, { steps: 5 });
  // Scrolling while dragging: bring the "Work" folder (near the top) into view.
  await page.getByRole('tree', { name: 'Gists' }).evaluate((tree) => tree.scrollTo(0, 0));
  const work = page.getByRole('treeitem', { name: 'Work', exact: true });
  await expect(work).toBeVisible();
  const to = (await work.boundingBox())!;
  await page.mouse.move(to.x + 60, to.y + to.height / 2, { steps: 8 });
  await page.mouse.up();

  await expect(page.getByText(/Moved “.*” to Work\./)).toBeVisible();
  expect((await remoteGist(page, gist.id)).description).toBe(`Work/${before}`);

  await page.waitForTimeout(1100);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(async () => (await remoteGist(page, gist.id)).description).toBe(before);
  expect(cspViolations).toEqual([]);
});

test('duplicates a gist as public only after an explicit confirmation', async ({
  page,
  cspViolations,
}) => {
  await signIn(page);
  const gist = await plainGist(page);
  await openViaQuickOpen(page, gist.id, gist.file);
  const count = (await mockGists(page)).length;

  await page.keyboard.press('F1');
  await page.getByRole('combobox', { name: 'Command Palette' }).fill('duplicate public');
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Duplicate as public?' });
  await expect(dialog).toContainText('history is not copied');
  await expect(dialog.getByRole('button', { name: 'Duplicate' })).toBeDisabled();
  await dialog.getByRole('checkbox').check();
  await dialog.getByRole('button', { name: 'Duplicate' }).click();

  await expect(page.getByText('Duplicated as a new gist.')).toBeVisible();
  const after = await mockGists(page);
  expect(after).toHaveLength(count + 1);
  const copy = after.find((g) => g.description === gist.description && g.id !== gist.id);
  expect(copy?.public).toBe(true);
  expect(Object.keys(copy?.files ?? {})).toEqual(Object.keys(gist.files));
  expect(cspViolations).toEqual([]);
});

test('searches every file locally, fast, with no API requests, and opens at the line', async ({
  page,
  cspViolations,
}) => {
  await signIn(page);
  await indexed(page);
  const apiCalls: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('/api/')) apiCalls.push(r.url());
  });

  await page.keyboard.press('ControlOrMeta+Shift+F');
  const input = page.getByRole('searchbox', { name: 'Search in gists' });
  await expect(input).toBeFocused();
  await input.fill('proxy_pass');
  const summary = page.getByTestId('search-summary');
  await expect(summary).toContainText(/\d+ results in \d+ files/);
  // Second query on the loaded corpus: this is the search time itself.
  await input.fill('proxy_set_header');
  await expect(summary).toContainText(/results in/);
  const ms = Number(/· (\d+) ms/.exec(await summary.innerText())?.[1]);
  expect(ms).toBeLessThan(100);

  await page.getByRole('button', { name: 'Match Case' }).click();
  await input.fill('PROXY_SET_HEADER');
  await expect(summary).toContainText('No results');
  await page.getByRole('button', { name: 'Match Case' }).click();
  await page.getByRole('button', { name: 'Use Regular Expression' }).click();
  await input.fill('(');
  await expect(page.getByRole('alert').filter({ hasText: /regular expression/i })).toBeVisible();
  await input.fill('proxy_\\w+_header\\s+Host');
  await expect(summary).toContainText(/results in/);

  await page.keyboard.press('ArrowDown'); // file row
  await page.keyboard.press('ArrowDown'); // first match
  await page.keyboard.press('Enter');
  await expect(page.locator('.monaco-editor .view-lines')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/^Ln 7, Col \d+$/)).toBeVisible();
  // Searching used the browser's copy only (opening the file did not need the API either).
  expect(apiCalls).toEqual([]);
  await expectNoA11yViolations(page);
  expect(cspViolations).toEqual([]);
});

test('Quick Open finds a file by gist title, and the palette opens with F1 and Ctrl/Cmd+Shift+P', async ({
  page,
  cspViolations,
}) => {
  await signIn(page);
  const gist = await plainGist(page);
  await openViaQuickOpen(page, gist.id, gist.file);
  await expect(
    page.getByRole('tablist', { name: 'Open editors' }).getByRole('tab', { selected: true }),
  ).toContainText(gist.file);

  for (const key of ['F1', 'ControlOrMeta+Shift+P']) {
    await page.locator('.monaco-editor .view-lines').click();
    await page.keyboard.press(key);
    const palette = page.getByRole('dialog', { name: 'Command Palette' });
    await expect(palette.getByRole('option', { name: /Go to Line/ })).toBeVisible();
    // Ours only: the editor's built-in palette must not open behind it.
    await expect(page.locator('.quick-input-widget')).toBeHidden();
    await expectNoA11yViolations(page);
    await page.keyboard.press('Escape');
    await expect(palette).toBeHidden();
  }

  await page.getByRole('button', { name: /^Language mode:/ }).click();
  await page.getByRole('combobox', { name: 'Change Language Mode' }).fill('yaml');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: /^Language mode: YAML/ })).toBeVisible();
  expect(cspViolations).toEqual([]);
});

test('a picker takes typing at once, and focus ends up in the file', async ({ page }) => {
  await signIn(page);
  const gist = await plainGist(page);
  await expect(page.getByTestId('sync-status')).toHaveText('Synced');
  const quickOpen = page.getByRole('combobox', { name: 'Go to File' });
  const editorText = page.locator('.monaco-editor .view-lines').first();
  const stem = gist.file.replace(/\.\w+$/, '');

  // Only real key presses from here: `fill()` would focus the box by itself and hide the bug.
  await page.keyboard.press('ControlOrMeta+P');
  await expect(quickOpen).toBeFocused();
  await page.keyboard.type(stem);
  await expect(quickOpen).toHaveValue(stem);
  await page.keyboard.press('Enter');
  await expect(editorText).toBeVisible({ timeout: 15_000 });
  await page.keyboard.type('qq1');
  await expect(editorText).toContainText('qq1');

  // Choosing the file that is already open, and cancelling with Escape, both return to the editor.
  await page.keyboard.press('ControlOrMeta+P');
  await page.keyboard.type(stem);
  await page.keyboard.press('Enter');
  await expect(quickOpen).toBeHidden();
  await page.keyboard.type('qq2');
  await expect(editorText).toContainText('qq2');
  await page.keyboard.press('F1');
  const palette = page.getByRole('combobox', { name: 'Command Palette' });
  await expect(palette).toBeFocused();
  await page.keyboard.type('theme');
  await expect(palette).toHaveValue('theme');
  await page.keyboard.press('Escape');
  await expect(palette).toBeHidden();
  await page.keyboard.type('qq3');
  await expect(editorText).toContainText('qq3');
});

test('the timeline shows what a revision changed, as a diff', async ({ page, cspViolations }) => {
  await signIn(page);
  const gist = await plainGist(page);
  await openViaQuickOpen(page, gist.id, gist.file);
  await typeAtTop(page, 'newest line ');
  await page.keyboard.press('ControlOrMeta+S');
  await expect(page.getByText('Saved to GitHub.')).toBeVisible();

  await page.getByRole('button', { name: /^Timeline/ }).click();
  const revisions = page.getByRole('list', { name: `Revisions of ${gist.file}` });
  await expect(revisions.getByRole('listitem').first()).toBeVisible();
  await revisions.getByRole('listitem').first().getByRole('button').first().click();
  const diff = page.getByTestId('diff-editor');
  await expect(diff).toContainText('newest line', { timeout: 15_000 });
  await expect(
    page.getByRole('tablist', { name: 'Open editors' }).getByRole('tab', { selected: true }),
  ).toContainText('↔');
  await expectNoA11yViolations(page);
  expect(cspViolations).toEqual([]);
});

test('previews Markdown in its own tab, sanitized and without outside requests', async ({
  page,
  cspViolations,
}) => {
  // An image GitHub hosts, served here so the test stays on this machine.
  const hosted = 'https://gist.github.com/user-attachments/assets/test-image';
  await page.route(hosted, (route) =>
    route.fulfill({ path: 'apps/web/public/brand/tile-32.png', contentType: 'image/png' }),
  );
  const outside: string[] = [];
  page.on('request', (r) => {
    if (!r.url().startsWith('http://localhost') && !r.url().startsWith('data:'))
      outside.push(r.url());
  });
  await signIn(page);
  await newGist(page, 'doc.md');
  await insertLines(
    page,
    `# Hello\n\n- [x] done\n\n<img src=x onerror="window.pwned=1">\n\n![t](https://evil.example/p.gif)\n\n<img width="32" height="32" alt="logo" src="${hosted}" />\n`,
  );
  const tabs = editorTabs(page);
  const selected = tabs.and(page.locator('[aria-selected="true"]'));
  const preview = page.getByRole('region', { name: 'Markdown preview' });

  // Straight after typing, before the draft debounce: the preview must still show the text.
  await page.keyboard.press('ControlOrMeta+Shift+V');
  await expect(selected).toHaveAccessibleName('Preview doc.md');
  await expect(tabs).toHaveCount(2);
  await expect(preview.getByRole('heading', { name: 'Hello' })).toBeVisible();
  await expect(preview).toBeFocused();
  await expect(page.locator('.monaco-editor')).toHaveCount(0);
  // GitHub's image shows by itself; the other site's waits for a click.
  const image = preview.getByRole('img', { name: 'logo' });
  await expect
    .poll(() => image.evaluate((e) => (e as HTMLImageElement).naturalWidth))
    .toBeGreaterThan(0);
  await expect(
    preview.getByRole('button', { name: 'Load image from evil.example: t' }),
  ).toBeVisible();
  await expect(preview.locator('img')).toHaveCount(1);
  await expect(preview.locator('script, [onerror]')).toHaveCount(0);
  expect(await page.evaluate(() => (window as { pwned?: number }).pwned)).toBeUndefined();
  await expectNoA11yViolations(page);

  // The same keys go back to the file, where typing continues; the preview tab follows along.
  await page.keyboard.press('ControlOrMeta+Shift+V');
  await expect(selected).toHaveAccessibleName('doc.md, unsaved changes');
  await expect(page.locator('.monaco-editor .view-lines')).toContainText('Hello');
  await page.keyboard.type('more words');
  await tabs.filter({ hasText: 'Preview doc.md' }).click();
  await expect(preview).toContainText('more words');
  await page.getByRole('button', { name: 'Show Source' }).click();
  await page.getByRole('button', { name: 'Open Preview' }).click();
  await expect(tabs).toHaveCount(2);

  // The preview tab is a tab like any other: it survives a reload.
  await page.reload();
  await expect(preview.getByRole('heading', { name: 'Hello' })).toBeVisible();
  // Only the GitHub image was fetched from outside: nothing from the other site.
  expect(outside.filter((url) => url !== hosted)).toEqual([]);
  expect(cspViolations).toEqual([]);
});

test('opens a preview from the file menu; paste shortcuts are untouched elsewhere', async ({
  page,
}) => {
  await signIn(page);
  await newGist(page, 'notes.md');
  await insertLines(page, '# Notes\n');
  await editorTabs(page).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Close All' }).click();

  // Filtering expands the matches, so the file row itself is on screen.
  await page.getByRole('searchbox', { name: 'Filter gists' }).fill('notes.md');
  await page.getByRole('treeitem', { name: /^notes\.md/ }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: /Open Preview/ }).click();
  await expect(editorTabs(page)).toHaveAccessibleName('Preview notes.md');
  await expect(page.getByRole('heading', { name: 'Notes' })).toBeVisible();

  // Records whether the app swallowed Ctrl/Cmd+Shift+V (it is the browser's plain-text paste).
  await page.evaluate(() => {
    window.addEventListener(
      'keydown',
      (e) => {
        if (e.code === 'KeyV') document.body.dataset.swallowed = String(e.defaultPrevented);
      },
      { capture: true },
    );
  });
  const swallowed = async () => {
    await page.keyboard.press('ControlOrMeta+Shift+V');
    return page.evaluate(() => document.body.dataset.swallowed);
  };

  // In a text field while a preview is open: left alone.
  await page.getByRole('searchbox', { name: 'Filter gists' }).click();
  expect(await swallowed()).toBe('false');
  // With a file on screen that is not Markdown: left alone.
  await newGist(page, 'code.ts');
  expect(await swallowed()).toBe('false');
});

// The diff editor has its own Linux-only defaults (see D-044).
test.describe('with the editor defaults used on Linux', () => {
  test.use({
    userAgent:
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
  });

  for (const colorScheme of ['light', 'dark'] as const) {
    test(`diff and conflict views pass axe in the ${colorScheme} theme`, async ({
      page,
      baseURL,
      cspViolations,
    }) => {
      await page.emulateMedia({ colorScheme });
      await signIn(page);
      const gist = await plainGist(page);
      await openViaQuickOpen(page, gist.id, gist.file);
      await typeAtTop(page, 'mine ');
      await page.waitForTimeout(1100);
      await changeOnGitHub(page, baseURL, gist.id, gist.file, 'theirs\n');
      await page.locator('.monaco-editor .view-lines').click();
      await page
        .locator('.monaco-editor textarea, .monaco-editor [role="textbox"]')
        .first()
        .focus();
      await page.getByRole('button', { name: 'Refresh from GitHub' }).focus();
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await page.locator('body').press('ControlOrMeta+S');
      await expect(page.getByRole('button', { name: 'Keep Mine and Save' })).toBeVisible();
      await expect(page.getByTestId('diff-editor')).toContainText('theirs', { timeout: 15_000 });
      await expectNoA11yViolations(page);
      expect(cspViolations).toEqual([]);
    });
  }
});
