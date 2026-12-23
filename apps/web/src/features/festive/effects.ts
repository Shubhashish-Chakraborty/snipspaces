/**
 * Plain canvas animations. Each `start…` returns a function that stops it. They never touch the
 * page's content and do nothing when canvas drawing is unavailable.
 *
 * Cheap on purpose: the canvas size is only read when the parent changes size (not every frame),
 * drawing is batched, and the browser pauses animation frames in a hidden tab.
 */

interface Surface {
  width: number;
  height: number;
  ratio: number;
  stop: () => void;
}

/** Keeps the canvas at the size of its parent, sharp on dense screens (capped at 2x). */
function track(canvas: HTMLCanvasElement): Surface {
  const parent = canvas.parentElement;
  const surface: Surface = { width: 1, height: 1, ratio: 1, stop: () => undefined };
  const apply = () => {
    surface.width = Math.max(1, parent?.clientWidth ?? 1);
    surface.height = Math.max(1, parent?.clientHeight ?? 1);
    surface.ratio = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(surface.width * surface.ratio);
    canvas.height = Math.round(surface.height * surface.ratio);
  };
  apply();
  if (parent && typeof ResizeObserver === 'function') {
    const observer = new ResizeObserver(apply);
    observer.observe(parent);
    surface.stop = () => observer.disconnect();
  }
  return surface;
}

export interface Flake {
  x: number;
  y: number;
  radius: number;
  speed: number;
  sway: number;
  phase: number;
  /** Extra velocity from the wind of the mouse (px/s); it fades away by itself. */
  ix: number;
  iy: number;
}

/** The mouse, in the canvas's own pixels; vx and vy are its speed in px/s. */
export interface Pointer {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

export const POINTER_RADIUS = 150;
const PUSH = 420;
const SWEEP = 1.1;
const SWIRL = 520;
const FADE = 2.0;
const MAX_KICK = 760;
/** Mouse speed (px/s) at which the wind is at full strength. */
const FULL_GUST = 700;

const clamp = (value: number, limit: number) => Math.max(-limit, Math.min(limit, value));

/**
 * One animation step for one flake. The moving mouse "blows wind": a flake near it is pushed away,
 * carried along the way the mouse moves and spun around it (clockwise), more so the faster the
 * mouse goes. The kick fades quickly, so flakes settle back into falling.
 */
export function stepFlake(
  flake: Flake,
  dt: number,
  size: { width: number; height: number },
  pointer: Pointer | null,
): void {
  flake.phase += dt;
  if (pointer) {
    const dx = flake.x - pointer.x;
    const dy = flake.y - pointer.y;
    const distance = Math.hypot(dx, dy);
    if (distance < POINTER_RADIUS) {
      const closeness = (1 - distance / POINTER_RADIUS) ** 2;
      const nx = distance > 0.001 ? dx / distance : 1;
      const ny = distance > 0.001 ? dy / distance : 0;
      const gust = Math.min(1, Math.hypot(pointer.vx, pointer.vy) / FULL_GUST);
      // (-ny, nx) points clockwise around the mouse on a screen where y grows downwards.
      const ax = nx * PUSH - ny * SWIRL * gust + pointer.vx * SWEEP;
      const ay = ny * PUSH + nx * SWIRL * gust + pointer.vy * SWEEP;
      flake.ix = clamp(flake.ix + ax * closeness * dt, MAX_KICK);
      flake.iy = clamp(flake.iy + ay * closeness * dt, MAX_KICK);
    }
  }
  const fade = Math.exp(-FADE * dt);
  flake.ix *= fade;
  flake.iy *= fade;
  flake.x += (Math.sin(flake.phase) * flake.sway + flake.ix) * dt;
  flake.y += (flake.speed + flake.iy) * dt;

  if (flake.y > size.height + flake.radius) {
    flake.y = -flake.radius;
    flake.x = Math.random() * size.width;
    flake.ix = 0;
    flake.iy = 0;
  } else if (flake.y < -flake.radius - 80) {
    flake.y = -flake.radius;
  }
  if (flake.x < -flake.radius) flake.x += size.width + flake.radius * 2;
  else if (flake.x > size.width + flake.radius) flake.x -= size.width + flake.radius * 2;
}

/** A faint curling streak of air that drifts away from the moving mouse and fades. */
export interface Wisp {
  points: { x: number; y: number }[];
  vx: number;
  vy: number;
  /** How fast its direction turns (radians per second): what makes it curl. */
  curl: number;
  age: number;
  life: number;
}

export const MAX_WISPS = 36;
const WISP_TAIL = 12;
/** Under this mouse speed (px/s) the air is calm and no wisps appear. */
const CALM = 150;
/** The fastest a wisp drifts (px/s), however fast the mouse flicks. */
const WISP_SPEED = 520;

/** Adds wisps around a moving mouse: about one for every 22 px it travels. */
export function spawnWisps(
  wisps: Wisp[],
  pointer: Pointer,
  dt: number,
  rand: () => number = Math.random,
): void {
  const speed = Math.hypot(pointer.vx, pointer.vy);
  if (speed < CALM) return;
  const count = Math.floor((speed * dt) / 22 + rand());
  const carry = Math.min(0.5, WISP_SPEED / speed);
  for (let i = 0; i < count && wisps.length < MAX_WISPS; i++) {
    const x = pointer.x + (rand() - 0.5) * POINTER_RADIUS * 0.7;
    const y = pointer.y + (rand() - 0.5) * POINTER_RADIUS * 0.7;
    wisps.push({
      points: [{ x, y }],
      vx: pointer.vx * carry + (rand() - 0.5) * 90,
      vy: pointer.vy * carry + (rand() - 0.5) * 90,
      curl: (rand() - 0.5) * 7,
      age: 0,
      life: 0.7 + rand() * 0.6,
    });
  }
}

/** Moves a wisp one step; returns false once it has faded away. */
export function stepWisp(wisp: Wisp, dt: number): boolean {
  wisp.age += dt;
  if (wisp.age >= wisp.life) return false;
  const turn = wisp.curl * dt;
  const cos = Math.cos(turn);
  const sin = Math.sin(turn);
  const slow = Math.max(0, 1 - 0.9 * dt);
  const vx = (wisp.vx * cos - wisp.vy * sin) * slow;
  const vy = (wisp.vx * sin + wisp.vy * cos) * slow;
  wisp.vx = vx;
  wisp.vy = vy;
  const last = wisp.points[wisp.points.length - 1];
  if (last) wisp.points.push({ x: last.x + vx * dt, y: last.y + vy * dt });
  if (wisp.points.length > WISP_TAIL) wisp.points.shift();
  return true;
}

interface PointerSample {
  clientX: number;
  clientY: number;
  /** Where the canvas starts on the screen, read when the mouse moved. */
  left: number;
  top: number;
  vx: number;
  vy: number;
  at: number;
}

/** Flakes in three sizes are drawn as three batches, one fill each. */
const BATCHES = [
  { min: 0, max: 1.8, alpha: 0.5 },
  { min: 1.8, max: 2.6, alpha: 0.72 },
  { min: 2.6, max: Infinity, alpha: 0.95 },
] as const;
/** Above this extra speed (px/s) a flake is drawn as a streak. */
const STREAK_SPEED = 160;

export function startSnow(canvas: HTMLCanvasElement, color: string): () => void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return () => undefined;
  const surface = track(canvas);
  const flakes: Flake[] = [];
  const wisps: Wisp[] = [];
  let last = performance.now();
  let frame = 0;

  // The canvas lets every click through, so the mouse is followed on the window instead.
  let sample: PointerSample | null = null;
  const onMove = (event: PointerEvent) => {
    if (event.pointerType === 'touch') return;
    const now = performance.now();
    const rect = canvas.getBoundingClientRect();
    const seconds = sample ? Math.max(0.001, (now - sample.at) / 1000) : 0;
    const vx = sample ? (event.clientX - sample.clientX) / seconds : 0;
    const vy = sample ? (event.clientY - sample.clientY) / seconds : 0;
    sample = {
      clientX: event.clientX,
      clientY: event.clientY,
      left: rect.left,
      top: rect.top,
      // Smoothed, because mouse events arrive unevenly.
      vx: sample ? sample.vx * 0.5 + vx * 0.5 : 0,
      vy: sample ? sample.vy * 0.5 + vy * 0.5 : 0,
      at: now,
    };
  };
  const onLeave = () => {
    sample = null;
  };
  window.addEventListener('pointermove', onMove, { passive: true });
  document.documentElement.addEventListener('pointerleave', onLeave);
  window.addEventListener('blur', onLeave);

  const loop = (now: number) => {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    const { width, height } = surface;
    const wanted = Math.min(140, Math.max(40, Math.round((width * height) / 9000)));
    while (flakes.length < wanted) {
      flakes.push({
        x: Math.random() * width,
        y: Math.random() * height,
        radius: 1 + Math.random() * 2.4,
        speed: 18 + Math.random() * 40,
        sway: 6 + Math.random() * 14,
        phase: Math.random() * Math.PI * 2,
        ix: 0,
        iy: 0,
      });
    }
    flakes.length = wanted;

    let pointer: Pointer | null = null;
    if (sample) {
      // A resting mouse still pushes flakes away, but blows no wind.
      const moving = now - sample.at < 80;
      pointer = {
        x: sample.clientX - sample.left,
        y: sample.clientY - sample.top,
        vx: moving ? sample.vx : 0,
        vy: moving ? sample.vy : 0,
      };
      spawnWisps(wisps, pointer, dt);
    }

    ctx.setTransform(surface.ratio, 0, 0, surface.ratio, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = color;
    ctx.strokeStyle = color;
    ctx.lineCap = 'round';

    // Flakes blown hard are drawn as short streaks along their path, like motion blur.
    for (const flake of flakes) stepFlake(flake, dt, { width, height }, pointer);
    for (const batch of BATCHES) {
      ctx.globalAlpha = batch.alpha;
      ctx.beginPath();
      for (const flake of flakes) {
        if (flake.radius < batch.min || flake.radius >= batch.max) continue;
        if (Math.hypot(flake.ix, flake.iy) > STREAK_SPEED) continue;
        ctx.moveTo(flake.x + flake.radius, flake.y);
        ctx.arc(flake.x, flake.y, flake.radius, 0, Math.PI * 2);
      }
      ctx.fill();
    }
    ctx.globalAlpha = 0.8;
    for (const flake of flakes) {
      if (Math.hypot(flake.ix, flake.iy) <= STREAK_SPEED) continue;
      ctx.lineWidth = flake.radius * 1.6;
      ctx.beginPath();
      ctx.moveTo(flake.x, flake.y);
      ctx.lineTo(flake.x - flake.ix * 0.04, flake.y - (flake.iy + flake.speed) * 0.04);
      ctx.stroke();
    }

    ctx.lineWidth = 1.6;
    for (let i = wisps.length - 1; i >= 0; i--) {
      const wisp = wisps[i];
      if (!wisp) continue;
      if (!stepWisp(wisp, dt)) {
        wisps.splice(i, 1);
        continue;
      }
      ctx.globalAlpha = 0.6 * (1 - wisp.age / wisp.life);
      ctx.beginPath();
      wisp.points.forEach((point, index) => {
        if (index === 0) ctx.moveTo(point.x, point.y);
        else ctx.lineTo(point.x, point.y);
      });
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    frame = requestAnimationFrame(loop);
  };
  frame = requestAnimationFrame(loop);
  return () => {
    cancelAnimationFrame(frame);
    surface.stop();
    window.removeEventListener('pointermove', onMove);
    document.documentElement.removeEventListener('pointerleave', onLeave);
    window.removeEventListener('blur', onLeave);
  };
}

const CONFETTI_COLORS = ['#ffd76a', '#ff5d73', '#4fd1c5', '#8b7bff', '#ffffff', '#ff9f43'];
const CONFETTI_SECONDS = 4.5;

interface Piece {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  angle: number;
  spin: number;
  color: string;
}

/** One burst from the top of the screen that falls and fades; `done` is called when it ends. */
export function startConfetti(canvas: HTMLCanvasElement, done: () => void): () => void {
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    done();
    return () => undefined;
  }
  const surface = track(canvas);
  const start = performance.now();
  let last = start;
  let frame = 0;
  let pieces: Piece[] | null = null;

  const loop = (now: number) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const age = (now - start) / 1000;
    const { width, height } = surface;
    ctx.setTransform(surface.ratio, 0, 0, surface.ratio, 0, 0);
    pieces ??= Array.from({ length: 150 }, () => ({
      x: Math.random() * width,
      y: -10 - Math.random() * height * 0.25,
      vx: (Math.random() - 0.5) * 160,
      vy: 80 + Math.random() * 220,
      size: 5 + Math.random() * 6,
      angle: Math.random() * Math.PI,
      spin: (Math.random() - 0.5) * 10,
      color: CONFETTI_COLORS[Math.floor(Math.random() * CONFETTI_COLORS.length)] ?? '#ffffff',
    }));
    if (age >= CONFETTI_SECONDS) {
      ctx.clearRect(0, 0, width, height);
      surface.stop();
      done();
      return;
    }
    ctx.clearRect(0, 0, width, height);
    ctx.globalAlpha = Math.min(1, (CONFETTI_SECONDS - age) / 1.2);
    for (const piece of pieces) {
      piece.vy += 90 * dt;
      piece.vx *= 1 - 0.4 * dt;
      piece.x += piece.vx * dt;
      piece.y += piece.vy * dt;
      piece.angle += piece.spin * dt;
      ctx.save();
      ctx.translate(piece.x, piece.y);
      ctx.rotate(piece.angle);
      ctx.fillStyle = piece.color;
      ctx.fillRect(-piece.size / 2, -piece.size / 4, piece.size, piece.size / 2);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
    frame = requestAnimationFrame(loop);
  };
  frame = requestAnimationFrame(loop);
  return () => {
    cancelAnimationFrame(frame);
    surface.stop();
  };
}
