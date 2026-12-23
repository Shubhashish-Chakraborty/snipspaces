/**
 * The festive season (D-076). TO CHANGE OR REMOVE IT:
 *  - next year: edit the dates below;
 *  - switch it off: set FESTIVE_ENABLED to false;
 *  - delete it: remove the folder features/festive and the <Festive /> / `festive` uses
 *    (search for "festive"). Nothing else depends on it.
 * Outside START..END it turns itself off, so forgetting is harmless.
 */
// Typed as boolean so that flipping it is not flagged as dead code.
export const FESTIVE_ENABLED = true as boolean;

/** Local calendar days (YYYY-MM-DD), both ends included. */
const START = '2026-12-20';
const CHRISTMAS_LAST_DAY = '2026-12-26';
const END = '2027-01-03';
/** Days with a short burst of confetti when the page opens. */
const CONFETTI_DAYS = ['2026-12-31', '2027-01-01'];
const NEW_YEAR = 2027;
/** Names the season in the browser, so a closed greeting stays closed only for this one. */
const SEASON_ID = '2026-27';
/** A plain hyphen on purpose (the human asked for no long dashes). */
const SIGN_OFF = 'and happy coding! - Shubhashish';

export type Phase = 'christmas' | 'newyear';

export interface Season {
  id: string;
  phase: Phase;
  greeting: string;
  /** Decoration shown next to the greeting; hidden from screen readers. */
  emoji: string;
  confetti: boolean;
}

/** The visitor's own calendar day, so "Christmas" starts at their midnight. */
export function localDay(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function festiveSeason(now: Date = new Date()): Season | null {
  if (!FESTIVE_ENABLED) return null;
  const day = localDay(now);
  if (day < START || day > END) return null;
  const christmas = day <= CHRISTMAS_LAST_DAY;
  return {
    id: SEASON_ID,
    phase: christmas ? 'christmas' : 'newyear',
    greeting: christmas
      ? `Merry Christmas, ${SIGN_OFF}`
      : `Happy New Year ${NEW_YEAR}, ${SIGN_OFF}`,
    emoji: christmas ? '🎄' : '🎆',
    confetti: CONFETTI_DAYS.includes(day),
  };
}
