import { describe, expect, it } from "vitest";
import {
  isAscending,
  lowerBound,
  nearestIndex,
  numbers,
  reduceColumns,
  smallestStep,
  trackGroups,
  valueRange,
} from "../src/components/track.js";

describe("track helpers", () => {
  it("numbers reads a column, a missing value as NaN", () => {
    const out = numbers([1, null, 3, "x"] as unknown[]);
    expect(Array.from(out).map((v) => (Number.isNaN(v) ? "NaN" : v))).toEqual([
      1,
      "NaN",
      3,
      "NaN",
    ]);
    const typed = new Float32Array([1, 2]);
    expect(numbers(typed)).toBe(typed);
    expect(numbers(undefined).length).toBe(0);
  });

  it("isAscending needs finite values in order", () => {
    expect(isAscending([1, 1, 2])).toBe(true);
    expect(isAscending([2, 1])).toBe(false);
    expect(isAscending([1, Number.NaN])).toBe(false);
    expect(isAscending([])).toBe(true);
  });

  it("lowerBound and nearestIndex search sorted positions", () => {
    const a = [10, 20, 30, 40];
    expect(lowerBound(a, 25)).toBe(2);
    expect(lowerBound(a, 5)).toBe(0);
    expect(lowerBound(a, 50)).toBe(4);
    expect(nearestIndex(a, 24)).toBe(1);
    expect(nearestIndex(a, 26)).toBe(2);
    expect(nearestIndex(a, -100)).toBe(0);
    expect(nearestIndex(a, 100)).toBe(3);
    expect(nearestIndex([], 1)).toBe(-1);
  });

  it("smallestStep is the smallest gap above 0", () => {
    expect(smallestStep([0, 10, 15, 15, 40])).toBe(5);
    expect(smallestStep([3])).toBe(1);
  });

  it("valueRange rounds out to ticks, from 0 for bars and areas", () => {
    expect(valueRange([3, 47], true)).toEqual([0, 50]);
    // A bound on a tick stays there: 0 does not become -10.
    expect(valueRange([0, 40], true)).toEqual([0, 40]);
    const [lo, hi] = valueRange([-3, 12], false);
    expect(lo).toBeLessThanOrEqual(-3);
    expect(hi).toBeGreaterThanOrEqual(12);
    expect(valueRange([5, 5], false)).toEqual([4, 6]);
    const [flatLo, flatHi] = valueRange([5, 5], true);
    expect(flatLo).toBe(0);
    expect(flatHi).toBeGreaterThanOrEqual(5);
    expect(valueRange([Number.NaN], true)).toEqual([0, 1]);
    expect(valueRange([-2, -8], true)[1]).toBe(0);
  });

  it("reduceColumns keeps the extremes, the ends and the peak of each column", () => {
    // 10 items over 2 columns of 5; a spike of 9 in the first.
    const v = [1, 2, 9, 2, 1, -4, 0, 0, 0, 3];
    const c = reduceColumns(
      0,
      v.length,
      2,
      (s) => Math.floor(s / 5),
      (s) => v[s] as number,
    );
    expect(Array.from(c.count)).toEqual([5, 5]);
    expect(Array.from(c.min)).toEqual([1, -4]);
    expect(Array.from(c.max)).toEqual([9, 3]);
    expect(Array.from(c.first)).toEqual([1, -4]);
    expect(Array.from(c.last)).toEqual([1, 3]);
    expect(Array.from(c.peak)).toEqual([2, 5]);
  });

  it("reduceColumns skips missing values and slots off the columns", () => {
    const v = [Number.NaN, 5, 7];
    const c = reduceColumns(
      0,
      3,
      1,
      (s) => (s === 2 ? 1 : 0),
      (s) => v[s] as number,
    );
    expect(Array.from(c.count)).toEqual([1]);
    expect(Array.from(c.max)).toEqual([5]);
    // The arrays of an earlier pass are used again.
    const again = reduceColumns(
      0,
      3,
      1,
      () => 0,
      (s) => v[s] as number,
      c,
    );
    expect(again).toBe(c);
    expect(Array.from(again.count)).toEqual([2]);
  });

  it("trackGroups lists the groups given, else in order of appearance", () => {
    expect(trackGroups(["b", "a", null, "b", ""], undefined)).toEqual([
      "b",
      "a",
    ]);
    expect(trackGroups(["b", "a"], ["a", "b", "c"])).toEqual(["a", "b", "c"]);
    expect(trackGroups(undefined, null)).toEqual([]);
  });
});
