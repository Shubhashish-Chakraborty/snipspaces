/**
 * The seasonal layer (D-076): twinkling lights, a greeting that drops in from the top and floats,
 * falling snow that the moving mouse blows around and, on New Year's Eve and Day, one burst of
 * confetti. Close hides only the greeting, until the page is loaded again. Put it inside a
 * `relative` parent; it never takes clicks except on Close.
 */
import { useEffect, useRef, useState } from 'react';
import { Codicon } from '@/components/ui/Codicon';
import { useThemeStore } from '@/stores/theme';
import { startConfetti, startSnow } from './effects';
import { useFestive, useFestiveSeason } from './festive-store';
import type { Phase } from './season';

const BULB_COLORS = ['#ff5d5d', '#ffd76a', '#5dd39e', '#5da9ff'];
const BULBS = 70;

/** Animation is skipped for people whose system asks for less motion. */
function useReducedMotion(): boolean {
  const query = () =>
    typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const [reduced, setReduced] = useState(query);
  useEffect(() => {
    if (typeof matchMedia !== 'function') return;
    const list = matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setReduced(list.matches);
    list.addEventListener('change', onChange);
    return () => list.removeEventListener('change', onChange);
  }, []);
  return reduced;
}

function Snow() {
  const ref = useRef<HTMLCanvasElement>(null);
  const theme = useThemeStore((s) => s.theme);
  useEffect(() => {
    const canvas = ref.current;
    // White snow vanishes on a white screen, so the light theme gets a pale steel blue.
    return canvas ? startSnow(canvas, theme === 'dark' ? '#ffffff' : '#5f84ab') : undefined;
  }, [theme]);
  return (
    <canvas
      ref={ref}
      data-testid="festive-snow"
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-0 h-full w-full"
    />
  );
}

/** Confetti plays once per page load, however often the Welcome screen is shown. */
let confettiPlayed = false;

function Confetti() {
  const ref = useRef<HTMLCanvasElement>(null);
  const [playing, setPlaying] = useState(!confettiPlayed);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || confettiPlayed) return;
    return startConfetti(canvas, () => {
      confettiPlayed = true;
      setPlaying(false);
    });
  }, []);
  if (!playing) return null;
  return (
    <canvas
      ref={ref}
      data-testid="festive-confetti"
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-10 h-full w-full"
    />
  );
}

function Lights() {
  return (
    <div
      aria-hidden="true"
      data-testid="festive-lights"
      className="pointer-events-none absolute inset-x-0 top-0 z-10 flex justify-around overflow-hidden border-t border-[#555] pt-px"
    >
      {Array.from({ length: BULBS }, (_, i) => (
        <span
          key={i}
          className="festive-bulb block h-2 w-1.5 rounded-b-full"
          style={{
            backgroundColor: BULB_COLORS[i % BULB_COLORS.length] ?? '#ffd76a',
            animationDelay: `${(i * 0.37) % 2.4}s`,
          }}
        />
      ))}
    </div>
  );
}

const BANNER_COLOR: Record<Phase, string> = {
  christmas: 'bg-[#a3202a]',
  newyear: 'bg-[#3a2e8a]',
};

const LEAVE_MS = 260;

export function Festive() {
  const season = useFestiveSeason();
  const closed = useFestive((s) => s.closed);
  const close = useFestive((s) => s.close);
  const reduced = useReducedMotion();
  const [leaving, setLeaving] = useState(false);
  const timer = useRef<number>(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  if (!season) return null;

  // The greeting lifts away first, then goes; with less motion it just goes.
  const dismiss = () => {
    if (reduced) {
      close();
      return;
    }
    setLeaving(true);
    timer.current = window.setTimeout(close, LEAVE_MS);
  };
  return (
    <>
      {!reduced && <Snow />}
      {!reduced && season.confetti && <Confetti />}
      <Lights />
      {!closed && (
        <div className="pointer-events-none absolute inset-x-0 top-3 z-10 flex justify-center">
          <div className="festive-float">
            <section
              aria-label="Season’s greeting"
              className={`pointer-events-auto flex items-center gap-3 rounded px-4 py-1.5 text-white shadow-lg ${leaving ? 'festive-leave' : 'festive-drop'} ${BANNER_COLOR[season.phase]}`}
            >
              <p>
                {season.greeting} <span aria-hidden="true">{season.emoji}</span>
              </p>
              <button
                type="button"
                aria-label="Close greeting"
                title="Close"
                onClick={dismiss}
                className="flex size-5 items-center justify-center rounded hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-white"
              >
                <Codicon name="close" />
              </button>
            </section>
          </div>
        </div>
      )}
    </>
  );
}
