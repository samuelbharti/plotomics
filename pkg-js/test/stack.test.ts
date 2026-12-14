import { describe, expect, it } from "vitest";
import {
  alignPadding,
  covers,
  fitRange,
  isRange,
  mergeLegends,
  onlyDomain,
  rangeShare,
  sameRange,
  shareRange,
  stackLengths,
  unionRange,
} from "../src/core/stack.js";

describe("stack helpers", () => {
  it("isRange takes two finite numbers, the low one first", () => {
    expect(isRange([0, 1])).toBe(true);
    expect(isRange([1, 1])).toBe(false);
    expect(isRange([2, 1])).toBe(false);
    expect(isRange([0, Number.NaN])).toBe(false);
    expect(isRange([0, 1, 2])).toBe(false);
    expect(isRange(null)).toBe(false);
  });

  it("stackLengths shares the room less the gaps by weight, in whole px", () => {
    expect(stackLengths(308, 2, null, 8)).toEqual([150, 150]);
    expect(stackLengths(408, 2, [1, 3], 8)).toEqual([100, 300]);
    // A bad weight counts as 1, and the lengths add up to the room.
    const lengths = stackLengths(101, 3, [1, -2, Number.NaN], 0);
    expect(lengths.reduce((a, b) => a + b, 0)).toBe(101);
    expect(Math.max(...lengths) - Math.min(...lengths)).toBeLessThanOrEqual(1);
    expect(stackLengths(10, 3, null, 20)).toEqual([0, 0, 0]);
    expect(stackLengths(10, 0, null, 8)).toEqual([]);
  });

  it("alignPadding starts and ends every area where the widest margins put them", () => {
    // Plot A has 40 px of axis before its area and 10 after; plot B 60 and
    // 30. With 10 px of padding at each end, the areas run from 70 to
    // cell - 40.
    const cell = 500;
    const a = { start: 50, length: 430, padStart: 10, padEnd: 10 };
    const b = { start: 70, length: 390, padStart: 10, padEnd: 10 };
    const pads = alignPadding([a, b, null], cell, [10, 10]);
    expect(pads[2]).toBeNull();
    const [pa, pb] = pads as [number, number][];
    // A plot keeps its own room between its padding and its area.
    expect(pa[0] + 40).toBe(70);
    expect(pb[0] + 60).toBe(70);
    expect(cell - pa[1] - 10).toBe(cell - 40);
    expect(cell - pb[1] - 30).toBe(cell - 40);
  });

  it("unionRange, sameRange and covers compare ranges", () => {
    expect(unionRange([[0, 1], null, [-1, 0.5]])).toEqual([-1, 1]);
    expect(unionRange([null, undefined])).toBeNull();
    expect(sameRange([0, 1e6], [0, 1e6 + 0.5])).toBe(true);
    expect(sameRange([0, 10], [0, 11])).toBe(false);
    expect(sameRange(null, [0, 1])).toBe(false);
    expect(covers([0, 10], [0, 10])).toBe(true);
    expect(covers([-1, 11], [0, 10])).toBe(true);
    expect(covers([1, 10], [0, 10])).toBe(false);
  });

  it("fitRange moves a range inside the ends and keeps it long enough", () => {
    expect(fitRange([-5, 5], 0, 100)).toEqual([0, 10]);
    expect(fitRange([95, 105], 0, 100)).toEqual([90, 100]);
    expect(fitRange([-10, 200], 0, 100)).toEqual([0, 100]);
    expect(fitRange([50, 51], 0, 100, 4)).toEqual([50, 54]);
  });

  it("rangeShare and shareRange convert item ranges and view shares", () => {
    expect(rangeShare([0, 10], 10)).toEqual([0, 1]);
    expect(rangeShare([2, 4], 8)).toEqual([0.25, 0.25]);
    expect(rangeShare([2, 4], 0)).toEqual([0, 1]);
    expect(shareRange(0.25, 0.25, 8)).toEqual([2, 4]);
  });

  it("onlyDomain tells a range from other options", () => {
    expect(onlyDomain({ xDomain: [0, 1] })).toBe(true);
    expect(onlyDomain({ xDomain: [0, 1], yDomain: [0, 1] })).toBe(true);
    expect(onlyDomain({ xDomain: [0, 1], theme: {} })).toBe(false);
    expect(onlyDomain({})).toBe(false);
    expect(onlyDomain(undefined)).toBe(false);
  });

  it("mergeLegends lists each key once, the first title kept", () => {
    const merged = mergeLegends([
      null,
      {
        title: "",
        items: [{ key: "a", label: "a", color: "#000" }],
      },
      {
        title: "condition",
        items: [
          { key: "a", label: "a", color: "#111" },
          { key: "b", label: "b", color: "#222" },
        ],
      },
    ]);
    expect(merged?.title).toBe("condition");
    expect(merged?.items.map((i) => [i.key, i.color])).toEqual([
      ["a", "#000"],
      ["b", "#222"],
    ]);
    expect(mergeLegends([null])).toBeNull();
  });
});
