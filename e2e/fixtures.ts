import AxeBuilder from '@axe-core/playwright';
import { test as base, expect, type Page } from '@playwright/test';

interface Fixtures {
  /** CSP violations seen by the page; every test asserts this stays empty. */
  cspViolations: string[];
  resetMock: () => Promise<void>;
}

declare global {
  interface Window {
    __cspViolations?: string[];
  }
}

export const test = base.extend<Fixtures>({
  cspViolations: async ({ page }, use) => {
    // Init scripts are injected by the browser tooling, so they run despite the strict CSP.
    await page.addInitScript(() => {
      window.__cspViolations = [];
      document.addEventListener('securitypolicyviolation', (event) => {
        window.__cspViolations?.push(`${event.violatedDirective} ${event.blockedURI}`);
      });
    });
    const collected: string[] = [];
    page.on('console', (message) => {
      if (message.type() === 'error' && /Content Security Policy/i.test(message.text())) {
        collected.push(message.text());
      }
    });
    await use(collected);
    const inPage = await page
      .evaluate(() => window.__cspViolations ?? [])
      .catch(() => [] as string[]);
    expect([...collected, ...inPage], 'CSP violations').toEqual([]);
  },

  resetMock: async ({ request, baseURL }, use) => {
    await use(async () => {
      const response = await request.post('/api/mock-github/__control', {
        data: { reset: true },
        headers: { 'x-snipspaces-csrf': '1', Origin: baseURL ?? '' },
      });
      expect(response.ok()).toBe(true);
    });
  },
});

export { expect };

export async function signIn(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByRole('link', { name: 'Continue with GitHub' }).click();
  await expect(page.getByRole('heading', { name: 'Mock GitHub' })).toBeVisible();
  await page.getByRole('link', { name: 'Authorize' }).click();
  await expect(page.getByRole('tab', { name: 'Explorer' })).toBeVisible();
}

export async function expectNoA11yViolations(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  const summary = results.violations.map(
    (v) => `${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(' ')).join(', ')})`,
  );
  expect(summary, 'axe violations').toEqual([]);
}
