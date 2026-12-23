import { describe, expect, it } from 'vitest';
import {
  MAX_WISPS,
  POINTER_RADIUS,
  spawnWisps,
  stepFlake,
  stepWisp,
  type Flake,
  type Pointer,
  type Wisp,
} from './effects';

const size = { width: 800, height: 600 };
const flake = (x: number, y: number): Flake => ({
  x,
  y,
  radius: 2,
  speed: 30,
  sway: 0,
  phase: 0,
  ix: 0,
  iy: 0,
});
const mouse = (x: number, y: number, vx = 0, vy = 0): Pointer => ({ x, y, vx, vy });

/** About one second of frames at 60 per second. */
function run(f: Flake, pointer: Pointer | null, frames = 60) {
  for (let i = 0; i < frames; i++) stepFlake(f, 1 / 60, size, pointer);
}

describe('stepFlake', () => {
  it('falls straight down when the mouse is not near', () => {
    const f = flake(100, 100);
    run(f, null);
    expect(f.y).toBeGreaterThan(125);
    expect(f.x).toBeCloseTo(100, 5);
  });

  it('ignores a mouse outside its reach', () => {
    const f = flake(100, 100);
    run(f, mouse(100 + POINTER_RADIUS + 20, 100));
    expect(f.ix).toBeCloseTo(0, 5);
    expect(f.x).toBeCloseTo(100, 5);
  });

  it('pushes a flake away from the mouse', () => {
    const right = flake(160, 300);
    run(right, mouse(120, 300), 20);
    expect(right.x).toBeGreaterThan(160);
    const left = flake(80, 300);
    run(left, mouse(120, 300), 20);
    expect(left.x).toBeLessThan(80);
  });

  it('pushes harder the closer the flake is', () => {
    const near = flake(130, 300);
    const far = flake(200, 300);
    run(near, mouse(120, 300), 10);
    run(far, mouse(120, 300), 10);
    expect(near.ix).toBeGreaterThan(far.ix);
  });

  it('sweeps a flake along with a moving mouse', () => {
    const f = flake(120, 300);
    run(f, mouse(110, 300, 900, 0), 10);
    expect(f.ix).toBeGreaterThan(100);
  });

  it('settles back into falling once the mouse leaves', () => {
    const f = flake(130, 300);
    run(f, mouse(120, 300, 900, 0), 15);
    expect(Math.abs(f.ix)).toBeGreaterThan(50);
    run(f, null, 180);
    expect(Math.abs(f.ix)).toBeLessThan(2);
  });

  it('never goes faster than the limit, and wraps around the sides', () => {
    const f = flake(120, 300);
    run(f, mouse(120.5, 300, 100000, 0), 120);
    expect(Math.abs(f.ix)).toBeLessThanOrEqual(700);
    const g = flake(size.width + 50, 100);
    stepFlake(g, 1 / 60, size, null);
    expect(g.x).toBeLessThan(size.width);
  });

  it('starts again at the top after the bottom', () => {
    const f = flake(100, size.height + 10);
    stepFlake(f, 1 / 60, size, null);
    expect(f.y).toBeLessThan(0);
  });
});

describe('wind swirl', () => {
  it('spins flakes clockwise around a moving mouse: up on top, down underneath', () => {
    const above = flake(300, 250);
    const below = flake(300, 350);
    // Same mouse speed for both, so the carrying part cancels out and only the swirl differs.
    run(above, mouse(300, 300, 600, 0), 8);
    run(below, mouse(300, 300, 600, 0), 8);
    expect(above.ix).toBeGreaterThan(below.ix + 30);
    const left = flake(250, 300);
    const right = flake(350, 300);
    run(left, mouse(300, 300, 0, 600), 8);
    run(right, mouse(300, 300, 0, 600), 8);
    // Clockwise: on the left the wind goes up, on the right it goes down.
    expect(right.iy).toBeGreaterThan(left.iy + 30);
  });

  it('does not swirl when the mouse is resting', () => {
    const above = flake(300, 250);
    const below = flake(300, 350);
    run(above, mouse(300, 300), 8);
    run(below, mouse(300, 300), 8);
    expect(Math.abs(above.ix - below.ix)).toBeLessThan(1);
  });
});

/** A fixed "random": the same wisps every time. */
const half = () => 0.5;

describe('wisps', () => {
  it('appear around a moving mouse and not around a resting or slow one', () => {
    const wisps: Wisp[] = [];
    spawnWisps(wisps, mouse(300, 300), 1 / 60, half);
    spawnWisps(wisps, mouse(300, 300, 100, 0), 1 / 60, half);
    expect(wisps).toHaveLength(0);
    spawnWisps(wisps, mouse(300, 300, 900, 0), 1 / 60, half);
    expect(wisps.length).toBeGreaterThan(0);
    const first = wisps[0]!;
    expect(Math.abs(first.points[0]!.x - 300)).toBeLessThanOrEqual(POINTER_RADIUS);
    expect(first.vx).toBeGreaterThan(200);
  });

  it('never grow past the limit', () => {
    const wisps: Wisp[] = [];
    for (let i = 0; i < 500; i++) spawnWisps(wisps, mouse(300, 300, 3000, 0), 1 / 60, half);
    expect(wisps).toHaveLength(MAX_WISPS);
  });

  it('drift the way the mouse went, keep a short tail, and fade away', () => {
    const wisps: Wisp[] = [];
    spawnWisps(wisps, mouse(300, 300, 900, 0), 1 / 60, half);
    const wisp = wisps[0]!;
    const startX = wisp.points[0]!.x;
    for (let i = 0; i < 20; i++) expect(stepWisp(wisp, 1 / 60)).toBe(true);
    expect(wisp.points.at(-1)!.x).toBeGreaterThan(startX + 30);
    for (let i = 0; i < 40; i++) stepWisp(wisp, 1 / 60);
    expect(wisp.points.length).toBeLessThanOrEqual(12);
    let alive = true;
    for (let i = 0; i < 200 && alive; i++) alive = stepWisp(wisp, 1 / 60);
    expect(alive).toBe(false);
  });
});
