import type { Phase } from './season';

/** A Santa hat (Christmas) or party hat (New Year) that sits on the corner of the logo. */
export function FestiveHat({ phase, size }: { phase: Phase; size: number }) {
  const width = Math.round(size * 0.62);
  return (
    <svg
      data-testid="festive-hat"
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 100 100"
      width={width}
      height={width}
      className="pointer-events-none absolute"
      style={{ top: -size * 0.3, right: -size * 0.14, transform: 'rotate(14deg)' }}
    >
      {phase === 'christmas' ? (
        <>
          <path d="M16 70 C20 30 48 8 82 22 C72 34 74 52 86 70 Z" fill="#d62d3a" />
          <rect x="8" y="64" width="86" height="22" rx="11" fill="#fff" stroke="#9aa0a6" />
          <circle cx="83" cy="21" r="10" fill="#fff" stroke="#9aa0a6" />
        </>
      ) : (
        <>
          <path d="M50 10 L84 86 L16 86 Z" fill="#6c4de6" />
          <path d="M37 42 L63 42 M27 64 L73 64" stroke="#ffd76a" strokeWidth="7" />
          <rect x="12" y="82" width="76" height="9" rx="4.5" fill="#ffd76a" />
          <circle cx="50" cy="10" r="8" fill="#ffd76a" stroke="#b08a1e" />
        </>
      )}
    </svg>
  );
}
