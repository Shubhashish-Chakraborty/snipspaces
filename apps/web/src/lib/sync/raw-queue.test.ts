import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RequestOptions } from '@/lib/api/http';
import { RawQueue } from './raw-queue';

const URL_A =
  'https://gist.githubusercontent.com/u/abc/raw/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/a.txt';

function fakeFetch(respond: (path: string) => Response, latency = 100) {
  let inFlight = 0;
  let max = 0;
  const starts: { path: string; at: number }[] = [];
  const fetch = vi.fn(async (path: string, _options: RequestOptions) => {
    starts.push({ path, at: Date.now() });
    inFlight += 1;
    max = Math.max(max, inFlight);
    await new Promise((r) => setTimeout(r, latency));
    inFlight -= 1;
    return respond(path);
  });
  return { fetch, starts, max: () => max };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(Date.parse('2026-12-06T12:00:00Z'));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('RawQueue', () => {
  it('runs at most 4 at a time and paces request starts', async () => {
    const api = fakeFetch(() => new Response('text'));
    const queue = new RawQueue({ fetch: api.fetch });
    const all = Array.from({ length: 10 }, (_, i) => queue.fetchText(`${URL_A}?${i}`));
    await vi.runAllTimersAsync();
    expect(await Promise.all(all)).toEqual(Array(10).fill('text'));
    expect(api.max()).toBeLessThanOrEqual(4);
    for (let i = 1; i < api.starts.length; i++) {
      expect(api.starts[i]!.at - api.starts[i - 1]!.at).toBeGreaterThanOrEqual(50);
    }
  });

  it('puts urgent requests (a file being opened) ahead of hydration', async () => {
    const api = fakeFetch(() => new Response('x'));
    const queue = new RawQueue({ fetch: api.fetch, concurrency: 1 });
    const background = [1, 2, 3].map((i) => queue.fetchText(`${URL_A}?bg${i}`));
    const urgent = queue.fetchText(`${URL_A}?open`, true);
    await vi.runAllTimersAsync();
    await Promise.all([...background, urgent]);
    expect(api.starts.map((s) => s.path.split('%3F')[1])).toEqual(['bg1', 'open', 'bg2', 'bg3']);
  });

  it('backs off on 429 and retries', async () => {
    let calls = 0;
    const api = fakeFetch(() => {
      calls += 1;
      return calls === 1
        ? new Response('{}', { status: 429, headers: { 'retry-after': '5' } })
        : new Response('ok');
    });
    const queue = new RawQueue({ fetch: api.fetch });
    const result = queue.fetchText(URL_A);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(api.starts).toHaveLength(1); // backoff is at least 30 s
    await vi.advanceTimersByTimeAsync(15_000);
    expect(await result).toBe('ok');
    expect(api.starts[1]!.at - api.starts[0]!.at).toBeGreaterThanOrEqual(30_000);
  });

  it('rejects with a typed error on 404', async () => {
    const api = fakeFetch(
      () =>
        new Response('{"error":"not_found","message":"File not found on GitHub."}', {
          status: 404,
        }),
    );
    const queue = new RawQueue({ fetch: api.fetch });
    const outcome = queue.fetchText(URL_A).catch((e: unknown) => e);
    await vi.runAllTimersAsync();
    expect(await outcome).toMatchObject({ status: 404, code: 'not_found' });
  });
});
