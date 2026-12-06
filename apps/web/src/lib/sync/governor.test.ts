import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RequestOptions } from '@/lib/api/http';
import { PRIORITY, RateLimitError, RateLimitGovernor, type RateSnapshot } from './governor';

const T0 = Date.parse('2026-12-06T12:00:00Z');
const RESET_S = Math.floor(T0 / 1000) + 3600;

interface Call {
  path: string;
  method: string;
  startedAt: number;
}

/** Scripted fetch: each call takes `latency` ms and answers with the next scripted response. */
function scripted(responses: (() => Response)[], latency = 10) {
  const calls: Call[] = [];
  let inFlight = 0;
  let maxInFlight = 0;
  const fetch = vi.fn(async (path: string, options: RequestOptions) => {
    calls.push({ path, method: options.method ?? 'GET', startedAt: Date.now() });
    inFlight += 1;
    maxInFlight = Math.max(maxInFlight, inFlight);
    await new Promise((r) => setTimeout(r, latency));
    inFlight -= 1;
    const next = responses.shift();
    return next ? next() : ok();
  });
  return { fetch, calls, maxInFlight: () => maxInFlight };
}

function ok(remaining = 4000, status = 200): Response {
  return new Response(status === 304 ? null : '{}', {
    status,
    headers: {
      'x-ratelimit-limit': '5000',
      'x-ratelimit-remaining': String(remaining),
      'x-ratelimit-reset': String(RESET_S),
    },
  });
}

function primaryLimit(): Response {
  return new Response(JSON.stringify({ message: 'API rate limit exceeded for user ID 1.' }), {
    status: 403,
    headers: {
      'x-ratelimit-limit': '5000',
      'x-ratelimit-remaining': '0',
      'x-ratelimit-reset': String(RESET_S),
    },
  });
}

function secondaryLimit(status = 403, retryAfter?: number): Response {
  return new Response(
    JSON.stringify({ message: 'You have exceeded a secondary rate limit. Please wait.' }),
    {
      status,
      headers: {
        'x-ratelimit-limit': '5000',
        'x-ratelimit-remaining': '3000',
        'x-ratelimit-reset': String(RESET_S),
        ...(retryAfter !== undefined ? { 'retry-after': String(retryAfter) } : {}),
      },
    },
  );
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(T0);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('RateLimitGovernor', () => {
  it('never runs two requests at once', async () => {
    const api = scripted([]);
    const governor = new RateLimitGovernor({ fetch: api.fetch });
    const all = Array.from({ length: 6 }, (_, i) =>
      governor.request(`/api/github/gists/${i}`, { priority: PRIORITY.BACKGROUND }),
    );
    await vi.runAllTimersAsync();
    await Promise.all(all);
    expect(api.calls).toHaveLength(6);
    expect(api.maxInFlight()).toBe(1);
  });

  it('runs higher priorities first, FIFO within a priority', async () => {
    const api = scripted([]);
    const governor = new RateLimitGovernor({ fetch: api.fetch });
    const results = [
      governor.request('/bg-1', { priority: PRIORITY.BACKGROUND }),
      governor.request('/bg-2', { priority: PRIORITY.BACKGROUND }),
      governor.request('/visible', { priority: PRIORITY.VISIBLE }),
      governor.request('/user-1', { priority: PRIORITY.USER }),
      governor.request('/user-2', { priority: PRIORITY.USER }),
    ];
    await vi.runAllTimersAsync();
    await Promise.all(results);
    // bg-1 was already running when the others arrived.
    expect(api.calls.map((c) => c.path)).toEqual([
      '/bg-1',
      '/user-1',
      '/user-2',
      '/visible',
      '/bg-2',
    ]);
  });

  it('spaces writes at least one second apart', async () => {
    const api = scripted([]);
    const governor = new RateLimitGovernor({ fetch: api.fetch });
    const writes = [1, 2, 3].map((i) =>
      governor.request(`/api/github/gists/${i}`, {
        method: 'PATCH',
        body: {},
        priority: PRIORITY.USER,
      }),
    );
    await vi.runAllTimersAsync();
    await Promise.all(writes);
    const starts = api.calls.map((c) => c.startedAt);
    // Each write starts at least 1 s after the previous one finished (latency 10 ms).
    expect(starts[1]! - starts[0]!).toBeGreaterThanOrEqual(1010);
    expect(starts[2]! - starts[1]!).toBeGreaterThanOrEqual(1010);
  });

  it('reads the rate-limit snapshot from every response', async () => {
    const snapshots: RateSnapshot[] = [];
    const api = scripted([() => ok(4321)]);
    const governor = new RateLimitGovernor({
      fetch: api.fetch,
      onSnapshot: (s) => snapshots.push(s),
    });
    const done = governor.request('/x', { priority: PRIORITY.USER });
    await vi.runAllTimersAsync();
    await done;
    expect(governor.snapshot).toMatchObject({
      limit: 5000,
      remaining: 4321,
      resetAt: RESET_S * 1000,
      state: 'ok',
    });
    expect(snapshots.at(-1)?.pending).toBe(0);
  });

  it('passes 304 and ordinary errors (404, plain 403) straight back without retrying', async () => {
    const api = scripted([
      () => ok(4000, 304),
      () => new Response('{"message":"Not Found"}', { status: 404 }),
      () => new Response('{"message":"Forbidden Gist"}', { status: 403 }),
    ]);
    const governor = new RateLimitGovernor({ fetch: api.fetch });
    const a = governor.request('/a', { priority: PRIORITY.USER });
    const b = governor.request('/b', { priority: PRIORITY.USER });
    const c = governor.request('/c', { priority: PRIORITY.USER });
    await vi.runAllTimersAsync();
    expect((await a).status).toBe(304);
    expect((await b).status).toBe(404);
    expect((await c).status).toBe(403);
    expect(api.calls).toHaveLength(3);
  });

  describe('low quota', () => {
    it('pauses background work below 200 remaining but lets user work through', async () => {
      const api = scripted([() => ok(150), () => ok(149), () => ok(148)]);
      const governor = new RateLimitGovernor({ fetch: api.fetch });
      await Promise.all([
        governor.request('/first', { priority: PRIORITY.USER }),
        vi.runAllTimersAsync(),
      ]);
      expect(governor.snapshot.state).toBe('low');

      const background = governor.request('/background', { priority: PRIORITY.BACKGROUND });
      const user = governor.request('/user', { priority: PRIORITY.USER });
      await vi.advanceTimersByTimeAsync(60_000);
      await user;
      expect(api.calls.map((c) => c.path)).toEqual(['/first', '/user']);

      // After the reset the background request runs.
      await vi.advanceTimersByTimeAsync(3600 * 1000);
      await background;
      expect(api.calls.map((c) => c.path)).toEqual(['/first', '/user', '/background']);
    });
  });

  describe('quota exhausted (primary limit)', () => {
    it('blocks everything until the reset, then retries the request', async () => {
      const api = scripted([primaryLimit, () => ok(5000)]);
      const governor = new RateLimitGovernor({ fetch: api.fetch });
      const request = governor.request('/gists', { priority: PRIORITY.USER });
      await vi.advanceTimersByTimeAsync(100);
      expect(governor.snapshot).toMatchObject({
        state: 'exhausted',
        remaining: 0,
        pausedUntil: RESET_S * 1000,
      });

      const other = governor.request('/other', { priority: PRIORITY.USER });
      await vi.advanceTimersByTimeAsync(30 * 60 * 1000);
      expect(api.calls).toHaveLength(1); // nothing sent while exhausted

      await vi.advanceTimersByTimeAsync(31 * 60 * 1000);
      expect((await request).status).toBe(200);
      await other;
      expect(api.calls.map((c) => c.path)).toEqual(['/gists', '/gists', '/other']);
      expect(governor.snapshot.state).toBe('ok');
    });
  });

  describe('secondary limit', () => {
    it('pauses at least 60 s, then retries', async () => {
      const api = scripted([() => secondaryLimit(403), () => ok()]);
      const governor = new RateLimitGovernor({ fetch: api.fetch });
      const request = governor.request('/gists', { priority: PRIORITY.USER });
      await vi.advanceTimersByTimeAsync(100);
      expect(governor.snapshot.state).toBe('secondary');
      await vi.advanceTimersByTimeAsync(59_000);
      expect(api.calls).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(2_000);
      expect((await request).status).toBe(200);
      expect(api.calls[1]!.startedAt - api.calls[0]!.startedAt).toBeGreaterThanOrEqual(60_000);
    });

    it('obeys a longer retry-after', async () => {
      const api = scripted([() => secondaryLimit(429, 90), () => ok()]);
      const governor = new RateLimitGovernor({ fetch: api.fetch });
      const request = governor.request('/gists', { priority: PRIORITY.USER });
      await vi.advanceTimersByTimeAsync(89_000);
      expect(api.calls).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(2_000);
      expect((await request).status).toBe(200);
    });

    it('backs off exponentially and gives up after the retry cap', async () => {
      const api = scripted([
        () => secondaryLimit(),
        () => secondaryLimit(),
        () => secondaryLimit(),
      ]);
      const governor = new RateLimitGovernor({ fetch: api.fetch });
      const request = governor.request('/gists', { priority: PRIORITY.USER });
      const outcome = request.catch((e: unknown) => e);
      await vi.advanceTimersByTimeAsync(10 * 60 * 1000);
      const error = await outcome;
      expect(error).toBeInstanceOf(RateLimitError);
      expect(api.calls).toHaveLength(3);
      const gap1 = api.calls[1]!.startedAt - api.calls[0]!.startedAt;
      const gap2 = api.calls[2]!.startedAt - api.calls[1]!.startedAt;
      expect(gap1).toBeGreaterThanOrEqual(60_000);
      expect(gap2).toBeGreaterThanOrEqual(120_000);
    });

    it("obeys our own server's flood-limit retry-after without GitHub's back-off", async () => {
      const api = scripted([
        () =>
          new Response('{"error":"too_many_requests","message":"Slow down."}', {
            status: 429,
            headers: { 'retry-after': '2' },
          }),
        () => ok(),
      ]);
      const governor = new RateLimitGovernor({ fetch: api.fetch });
      const request = governor.request('/x', { priority: PRIORITY.USER });
      await vi.advanceTimersByTimeAsync(2_100);
      expect((await request).status).toBe(200);
    });
  });

  it('rejects a queued request when its signal aborts', async () => {
    const api = scripted([]);
    const governor = new RateLimitGovernor({ fetch: api.fetch });
    const first = governor.request('/first', { priority: PRIORITY.USER });
    const controller = new AbortController();
    const second = governor.request('/second', {
      priority: PRIORITY.BACKGROUND,
      signal: controller.signal,
    });
    const outcome = second.catch((e: unknown) => e);
    controller.abort(new DOMException('cancelled', 'AbortError'));
    await vi.runAllTimersAsync();
    await first;
    expect(await outcome).toBeInstanceOf(DOMException);
    expect(api.calls.map((c) => c.path)).toEqual(['/first']);
  });

  it('rejects with the network error without retrying', async () => {
    const fetch = vi.fn(() => Promise.reject(new TypeError('offline')));
    const governor = new RateLimitGovernor({ fetch });
    const outcome = governor.request('/x', { priority: PRIORITY.USER }).catch((e: unknown) => e);
    await vi.runAllTimersAsync();
    expect(await outcome).toBeInstanceOf(TypeError);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
