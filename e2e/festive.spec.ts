/** The festive season (D-076): on for 20 December to 3 January, gone outside it. */
import type { Page } from '@playwright/test';
import { expect, expectNoA11yViolations, signIn, test } from './fixtures';

const greeting = (page: Page) => page.getByRole('region', { name: 'Season’s greeting' });

async function openOn(page: Page, date: string): Promise<void> {
  await page.clock.setFixedTime(new Date(date));
  await page.goto('/');
  await expect(page.getByRole('link', { name: 'Continue with GitHub' })).toBeVisible();
}

test('Christmas: greeting, lights, snow and hat on the sign-in page; Close hides the greeting until the next load', async ({
  page,
  cspViolations,
}) => {
  await openOn(page, '2026-12-24T12:00:00');
  await expect(greeting(page)).toHaveText(/Merry Christmas, and happy coding! - Shubhashish/);
  await expect(page.getByTestId('festive-lights')).toBeVisible();
  await expect(page.getByTestId('festive-snow')).toBeVisible();
  await expect(page.getByTestId('festive-hat')).toBeVisible();
  await expect(page.getByTestId('festive-confetti')).toHaveCount(0);
  await expectNoA11yViolations(page);

  // Closing hides the greeting only: the lights, snow and hat stay.
  await page.getByRole('button', { name: 'Close greeting' }).click();
  await expect(greeting(page)).toHaveCount(0);
  await expect(page.getByTestId('festive-lights')).toBeVisible();
  await expect(page.getByTestId('festive-snow')).toBeVisible();
  await expect(page.getByTestId('festive-hat')).toBeVisible();

  // Nothing is saved: after a reload the greeting drops in again.
  await page.reload();
  await expect(page.getByRole('link', { name: 'Continue with GitHub' })).toBeVisible();
  await expect(greeting(page)).toBeVisible();
  await expect(page.getByTestId('festive-lights')).toBeVisible();
  await expect(page.getByTestId('festive-snow')).toBeVisible();
  await expect(page.getByTestId('festive-hat')).toBeVisible();
  expect(cspViolations).toEqual([]);
});

test('New Year’s Eve: the greeting changes and confetti plays once, then stops', async ({
  page,
  cspViolations,
}) => {
  await openOn(page, '2026-12-31T12:00:00');
  await expect(greeting(page)).toHaveText(/Happy New Year 2027, and happy coding! - Shubhashish/);
  await expect(page.getByTestId('festive-confetti')).toBeVisible();
  await expect(page.getByTestId('festive-confetti')).toHaveCount(0, { timeout: 10_000 });
  await expect(page.getByTestId('festive-snow')).toBeVisible();
  expect(cspViolations).toEqual([]);
});

test('inside the workspace the Welcome screen has it too, and the editor does not', async ({
  page,
  cspViolations,
}) => {
  await page.clock.setFixedTime(new Date('2026-12-28T12:00:00'));
  await signIn(page);
  await expect(page.getByTestId('sync-status')).toHaveText('Synced');
  await expect(greeting(page)).toHaveText(/Happy New Year 2027/);
  await expect(page.getByTestId('festive-snow')).toBeVisible();
  await expect(page.getByTestId('festive-hat')).toBeVisible();
  await page.waitForTimeout(150);
  await expectNoA11yViolations(page);
  await page.getByRole('button', { name: 'New Gist…' }).click();
  await expect(page.getByRole('dialog', { name: 'New Gist' })).toBeVisible();
  await page.keyboard.press('Escape');
  expect(cspViolations).toEqual([]);
});

test('with less motion asked for there is a still greeting and no snow', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openOn(page, '2026-12-25T12:00:00');
  await expect(greeting(page)).toBeVisible();
  await expect(page.getByTestId('festive-snow')).toHaveCount(0);
});

test('the day before and the day after the season show nothing', async ({ page }) => {
  await openOn(page, '2026-12-19T23:59:00');
  await expect(page.getByTestId('festive-lights')).toHaveCount(0);
  await expect(greeting(page)).toHaveCount(0);
  await openOn(page, '2027-01-04T00:01:00');
  await expect(page.getByTestId('festive-lights')).toHaveCount(0);
  await expect(page.getByTestId('festive-hat')).toHaveCount(0);
  await expect(greeting(page)).toHaveCount(0);
});

test('snow follows the mouse without ever blocking the page', async ({ page, cspViolations }) => {
  await openOn(page, '2026-12-24T12:00:00');
  const snow = page.getByTestId('festive-snow');
  await expect(snow).toBeVisible();
  const box = (await snow.boundingBox())!;
  // Sweep the mouse across the whole screen, then click through the snow onto the real page.
  await page.mouse.move(box.x + 10, box.y + box.height / 2);
  await page.mouse.move(box.x + box.width - 10, box.y + box.height / 2, { steps: 40 });
  await page.mouse.move(box.x + box.width / 2, box.y + 10, { steps: 20 });
  await expect(snow).toHaveCSS('pointer-events', 'none');
  const hit = await page.evaluate(() => {
    const link = [...document.querySelectorAll('a')].find((a) =>
      a.textContent.includes('Continue with GitHub'),
    )!;
    const r = link.getBoundingClientRect();
    return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === link;
  });
  expect(hit).toBe(true);
  expect(cspViolations).toEqual([]);
});

test('the greeting drops in from the top and floats; with less motion it just appears', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-12-24T12:00:00'));
  await page.goto('/');
  const banner = greeting(page);
  await expect(banner).toHaveClass(/festive-drop/);
  // Early in the entrance it is still above its resting place, later it has settled.
  await page.waitForTimeout(200);
  const early = (await banner.boundingBox())!.y;
  await page.waitForTimeout(1400);
  const settled = (await banner.boundingBox())!.y;
  expect(early).toBeLessThan(settled - 5);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.reload();
  const still = greeting(page);
  await expect(still).toBeVisible();
  await expect(still).toHaveCSS('animation-name', 'none');
});
