import { describe, expect, it } from 'vitest';
import { festiveSeason } from './season';

/** Local dates, like the visitor's own calendar. */
const at = (y: number, m: number, d: number, h = 12, min = 0) => new Date(y, m - 1, d, h, min);

describe('festiveSeason', () => {
  it('is off before 20 December and from 4 January on', () => {
    expect(festiveSeason(at(2026, 12, 19, 23, 59))).toBeNull();
    expect(festiveSeason(at(2026, 6, 15))).toBeNull();
    expect(festiveSeason(at(2027, 1, 4, 0, 0))).toBeNull();
    expect(festiveSeason(at(2027, 3, 1))).toBeNull();
    // Next year's December is not covered until the dates are edited.
    expect(festiveSeason(at(2027, 12, 25))).toBeNull();
  });

  it('starts at midnight on 20 December and says Merry Christmas until the 26th', () => {
    for (const [d, h, m] of [
      [20, 0, 0],
      [24, 12, 0],
      [26, 23, 59],
    ] as const) {
      expect(festiveSeason(at(2026, 12, d, h, m))).toMatchObject({
        phase: 'christmas',
        greeting: 'Merry Christmas, and happy coding! - Shubhashish',
        confetti: false,
      });
    }
  });

  it('says Happy New Year from the 27th to 3 January, the last day included', () => {
    for (const date of [
      at(2026, 12, 27, 0, 0),
      at(2026, 12, 30),
      at(2027, 1, 2),
      at(2027, 1, 3, 23, 59),
    ]) {
      expect(festiveSeason(date)).toMatchObject({
        phase: 'newyear',
        greeting: 'Happy New Year 2027, and happy coding! - Shubhashish',
      });
    }
  });

  it('throws confetti on New Year’s Eve and New Year’s Day only', () => {
    expect(festiveSeason(at(2026, 12, 30))?.confetti).toBe(false);
    expect(festiveSeason(at(2026, 12, 31))?.confetti).toBe(true);
    expect(festiveSeason(at(2027, 1, 1))?.confetti).toBe(true);
    expect(festiveSeason(at(2027, 1, 2))?.confetti).toBe(false);
  });
});
