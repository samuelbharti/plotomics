import { describe, expect, it, vi } from "vitest";
import {
  animate,
  easeCubicInOut,
  prefersReducedMotion,
  TRANSITION_MS,
  tween,
} from "../src/core/index.js";

/** A window whose animation frames run when `tick(now)` is called. */
function fakeWindow(reduce = false) {
  let next = 1;
  const frames = new Map<number, (now: number) => void>();
  const win = {
    requestAnimationFrame(cb: (now: number) => void) {
      const id = next++;
      frames.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id: number) {
      frames.delete(id);
    },
    matchMedia(query: string) {
      return { matches: reduce && query.includes("reduce") };
    },
  };
  const tick = (now: number) => {
    const due = [...frames.values()];
    frames.clear();
    for (const cb of due) cb(now);
  };
  return { win: win as unknown as Window, tick, pending: () => frames.size };
}

describe("tween", () => {
  it("moves a number and each number of a list", () => {
    expect(tween(0, 10, 0.25)).toBe(2.5);
    expect(tween(0, 10, 1)).toBe(10);
    expect(tween([0, 100], [10, 50], 0.5)).toEqual([5, 75]);
  });

  it("gives the end for lists of different lengths", () => {
    const to = [1, 2, 3];
    const out = tween([0, 0], to, 0.5);
    expect(out).toEqual([1, 2, 3]);
    expect(out).not.toBe(to);
  });
});

describe("easeCubicInOut", () => {
  it("starts and ends slow and passes the middle at a half", () => {
    expect(easeCubicInOut(0)).toBe(0);
    expect(easeCubicInOut(0.5)).toBe(0.5);
    expect(easeCubicInOut(1)).toBe(1);
    expect(easeCubicInOut(0.1)).toBeLessThan(0.1);
    expect(easeCubicInOut(0.9)).toBeGreaterThan(0.9);
  });
});

describe("animate", () => {
  it("steps a frame at a time over 200 ms and ends on the value itself", () => {
    const { win, tick, pending } = fakeWindow();
    const seen: [number, number][] = [];
    const onEnd = vi.fn();
    const t = animate(0, 100, (v, p) => seen.push([v, p]), {
      window: win,
      onEnd,
    });
    expect(TRANSITION_MS).toBe(200);
    expect(seen).toEqual([]);
    tick(1000);
    tick(1100);
    expect(seen).toEqual([
      [0, 0],
      [50, 0.5],
    ]);
    expect(t.running).toBe(true);
    tick(1250);
    expect(seen[seen.length - 1]).toEqual([100, 1]);
    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(t.running).toBe(false);
    expect(pending()).toBe(0);
  });

  it("moves each number of a domain", () => {
    const { win, tick } = fakeWindow();
    const seen: number[][] = [];
    animate([0, 10], [20, 30], (v) => seen.push([...v]), {
      window: win,
      ease: (t) => t,
      duration: 100,
    });
    tick(0);
    tick(25);
    tick(100);
    expect(seen).toEqual([
      [0, 10],
      [5, 15],
      [20, 30],
    ]);
  });

  it("jumps to the end at once under reduced motion or a duration of 0", () => {
    for (const [reduce, duration] of [
      [true, undefined],
      [false, 0],
    ] as const) {
      const { win, pending } = fakeWindow(reduce);
      const seen: [number, number][] = [];
      const onEnd = vi.fn();
      const t = animate(5, 9, (v, p) => seen.push([v, p]), {
        window: win,
        duration,
        onEnd,
      });
      expect(seen).toEqual([[9, 1]]);
      expect(onEnd).toHaveBeenCalledTimes(1);
      expect(t.running).toBe(false);
      expect(pending()).toBe(0);
    }
  });

  it("stops where it is on cancel(), and skips onEnd", () => {
    const { win, tick, pending } = fakeWindow();
    const seen: number[] = [];
    const onEnd = vi.fn();
    const t = animate(0, 1, (v) => seen.push(v), { window: win, onEnd });
    tick(0);
    t.cancel();
    expect(t.running).toBe(false);
    expect(pending()).toBe(0);
    tick(500);
    expect(seen).toEqual([0]);
    expect(onEnd).not.toHaveBeenCalled();
    // finish() after cancel() does nothing.
    t.finish();
    expect(seen).toEqual([0]);
  });

  it("jumps to the end on finish()", () => {
    const { win, tick, pending } = fakeWindow();
    const seen: number[] = [];
    const onEnd = vi.fn();
    const t = animate(0, 1, (v) => seen.push(v), { window: win, onEnd });
    tick(0);
    t.finish();
    expect(seen).toEqual([0, 1]);
    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(pending()).toBe(0);
    t.finish();
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it("jumps to the end where there are no animation frames", () => {
    const seen: number[] = [];
    animate(0, 3, (v) => seen.push(v), { window: {} as Window });
    expect(seen).toEqual([3]);
  });
});

describe("prefersReducedMotion", () => {
  it("reads the media query, and is false without one", () => {
    expect(prefersReducedMotion(fakeWindow(true).win)).toBe(true);
    expect(prefersReducedMotion(fakeWindow(false).win)).toBe(false);
    expect(prefersReducedMotion({} as Window)).toBe(false);
  });
});
