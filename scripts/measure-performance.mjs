/**
 * Measures the speed numbers in docs/QUALITY.md: the production build in a headless browser,
 * with the mock GitHub holding thousands of gists. Run `pnpm build` first, then
 * `node scripts/measure-performance.mjs`.
 */
/* global window, document, indexedDB, MutationObserver, requestAnimationFrame -- page code */
import { spawn } from 'node:child_process';
import { chromium } from '@playwright/test';

const PORT = 4210;
const GISTS = 3200; // about 5,000 files
const FILE_BYTES = 4096;
const origin = `http://localhost:${PORT}`;

const server = spawn('node', ['apps/api/dist/server.js'], {
  stdio: 'ignore',
  env: {
    PATH: process.env.PATH,
    NODE_ENV: 'test',
    PORT: String(PORT),
    APP_URL: origin,
    MOCK_GITHUB: 'true',
    MOCK_GIST_COUNT: String(GISTS),
    STATIC_DIR: 'apps/web/dist',
    SESSION_SECRET: 'AQIDBAUGBwgJCgsMDQ4PEBESExQVFhcYGRobHB0eHyA=',
    LOG_LEVEL: 'silent',
  },
});

const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const percentile = (values, p) => [...values].sort((a, b) => a - b)[Math.floor(values.length * p)];

try {
  for (let i = 0; ; i += 1) {
    if (
      await fetch(`${origin}/healthz`).then(
        (r) => r.ok,
        () => false,
      )
    )
      break;
    if (i > 200) throw new Error('The server did not start. Did you run pnpm build?');
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.addInitScript(() => {
    new MutationObserver((_, observer) => {
      if (document.querySelector('[role="treeitem"]')) {
        window.treeShownAt = performance.now();
        observer.disconnect();
      }
    }).observe(document, { childList: true, subtree: true });
  });

  const started = Date.now();
  await page.goto(origin);
  await page.getByRole('link', { name: 'Continue with GitHub' }).click();
  await page.getByRole('link', { name: 'Authorize' }).click();
  await page.getByTestId('sync-status').filter({ hasText: 'Synced' }).waitFor({ timeout: 180_000 });
  console.log(
    `First sync of ${GISTS} gists (fake GitHub, this machine): ${Date.now() - started} ms`,
  );

  // Stand in for the background download: give every file content, a few with a rare word.
  const files = await page.evaluate(async (bytes) => {
    const db = await new Promise((resolve) => {
      const open = indexedDB.open('snipspaces');
      open.onsuccess = () => resolve(open.result);
    });
    const store = () => db.transaction('files', 'readwrite').objectStore('files');
    const rows = await new Promise((resolve) => {
      const all = store().getAll();
      all.onsuccess = () => resolve(all.result);
    });
    const line = 'export const value = retry(async () => fetchJson("/api/items"), { times: 3 });\n';
    const body = line.repeat(Math.ceil(bytes / line.length)).slice(0, bytes);
    const target = store();
    rows.forEach((row, i) => {
      target.put({ ...row, content: i % 500 === 0 ? `${body}zebra_marker\n` : body });
    });
    await new Promise((resolve) => {
      target.transaction.oncomplete = resolve;
    });
    db.close();
    return rows.length;
  }, FILE_BYTES);
  console.log(`Cached: ${GISTS} gists, ${files} files of ${FILE_BYTES} bytes`);

  const starts = [];
  for (let i = 0; i < 5; i += 1) {
    await page.reload();
    await page.waitForFunction(() => window.treeShownAt !== undefined, null, { timeout: 30_000 });
    starts.push(await page.evaluate(() => Math.round(window.treeShownAt)));
    await page.waitForTimeout(1500);
  }
  console.log(`Explorer visible after reload (median of 5): ${median(starts)} ms [${starts}]`);

  const frames = await page.evaluate(async () => {
    let scroller = document.querySelector('[role="tree"]');
    while (scroller && scroller.scrollHeight <= scroller.clientHeight + 1)
      scroller = scroller.parentElement;
    const times = [];
    let last = await new Promise(requestAnimationFrame);
    for (let i = 0; i < 180; i += 1) {
      scroller.scrollTop += 400;
      const now = await new Promise(requestAnimationFrame);
      times.push(now - last);
      last = now;
    }
    return { times, scrolled: scroller.scrollTop };
  });
  console.log(
    `Explorer scrolling (${frames.scrolled} px): median frame ${median(frames.times).toFixed(1)} ms, ` +
      `95th percentile ${percentile(frames.times, 0.95).toFixed(1)} ms`,
  );

  await page.keyboard.press('ControlOrMeta+Shift+F');
  const box = page.getByRole('searchbox', { name: 'Search in gists' });
  const summary = page.getByTestId('search-summary');
  for (const query of ['zebra_marker', 'retry', 'nowhere_to_be_found']) {
    await box.fill('');
    await box.fill(query);
    await summary.filter({ hasText: /\d+ ms/ }).waitFor({ timeout: 30_000 });
    await page.waitForTimeout(500);
    console.log(`Search "${query}": ${await summary.innerText()}`);
  }
  await browser.close();
} finally {
  server.kill();
}
