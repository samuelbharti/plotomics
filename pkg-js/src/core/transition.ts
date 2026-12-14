/**
 * Short animated transitions, such as a zoom going back to its start or an
 * axis moving to a new domain.
 */

/** How long a transition takes by default, in ms. */
export const TRANSITION_MS = 200;

/** A value a transition can move: a number, or a list of numbers such as a domain. */
export type Tweenable = number | readonly number[];

/** A running transition, from {@link animate}. */
export interface Transition {
  /** Whether it is still moving. */
  readonly running: boolean;
  /** Stop where it is. `onEnd` is not called. */
  cancel(): void;
  /** Jump to the end at once and call `onEnd`. */
  finish(): void;
}

/** Options of {@link animate}. */
export interface TransitionOptions {
  /** Length in ms; {@link TRANSITION_MS} by default. 0 or less jumps to the end. */
  duration?: number;
  /** Maps the share of the time gone, 0 to 1, to the share of the way; {@link easeCubicInOut} by default. */
  ease?: (t: number) => number;
  /** Called once the value has reached the end, not after `cancel()`. */
  onEnd?: () => void;
  /** The window whose frames and settings are used; the global one by default. */
  window?: Window;
}

/** Slow at the start and the end, fast in the middle. */
export function easeCubicInOut(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
}

/**
 * Whether the page asks for reduced motion, through the
 * `prefers-reduced-motion` media query. False where it cannot be read.
 */
export function prefersReducedMotion(win?: Window): boolean {
  const w = win ?? (typeof window === "undefined" ? undefined : window);
  if (!w || typeof w.matchMedia !== "function") return false;
  return w.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * The value `k` of the way from `from` to `to`: a number, or each number of
 * a list. Lists of different lengths give `to`.
 */
export function tween<T extends Tweenable>(from: T, to: T, k: number): T {
  if (typeof from === "number" && typeof to === "number") {
    return (k >= 1 ? to : from + (to - from) * k) as T;
  }
  const a = from as readonly number[];
  const b = to as readonly number[];
  if (k >= 1 || a.length !== b.length) return [...b] as unknown as T;
  return a.map((v, i) => v + ((b[i] as number) - v) * k) as unknown as T;
}

/**
 * Move a value from `from` to `to` over about 200 ms, one step a frame
 * (`requestAnimationFrame`). `onFrame` gets the value of each frame and the
 * share of the time gone, and last of all `to` itself and 1. A list, such
 * as a domain `[lo, hi]`, moves each number. Returns a handle to cancel or
 * finish it.
 *
 * When the page asks for reduced motion (see {@link prefersReducedMotion}),
 * the duration is 0, or there are no animation frames, `onFrame` gets `to`
 * at once, before `animate` returns, and so does `onEnd` after it.
 *
 * ```ts
 * let shown = animate(view.domain, home, (d) => draw(d));
 * // a new drag starts: stay where it is
 * shown.cancel();
 * ```
 */
export function animate<T extends Tweenable>(
  from: T,
  to: T,
  onFrame: (value: T, progress: number) => void,
  options: TransitionOptions = {},
): Transition {
  const w =
    options.window ?? (typeof window === "undefined" ? undefined : window);
  const duration = options.duration ?? TRANSITION_MS;
  const ease = options.ease ?? easeCubicInOut;
  let running = true;
  let frame = 0;
  let start: number | null = null;

  const end = () => {
    running = false;
    onFrame(tween(from, to, 1), 1);
    options.onEnd?.();
  };
  const handle: Transition = {
    get running() {
      return running;
    },
    cancel() {
      if (!running) return;
      running = false;
      if (frame && w) w.cancelAnimationFrame(frame);
      frame = 0;
    },
    finish() {
      if (!running) return;
      if (frame && w) w.cancelAnimationFrame(frame);
      frame = 0;
      end();
    },
  };

  const instant =
    !(duration > 0) ||
    !w ||
    typeof w.requestAnimationFrame !== "function" ||
    prefersReducedMotion(w);
  if (instant) {
    end();
    return handle;
  }
  const step = (now: number) => {
    frame = 0;
    if (!running) return;
    if (start === null) start = now;
    const t = Math.min(1, (now - start) / duration);
    if (t >= 1) {
      end();
      return;
    }
    onFrame(tween(from, to, ease(t)), t);
    frame = w.requestAnimationFrame(step);
  };
  frame = w.requestAnimationFrame(step);
  return handle;
}
