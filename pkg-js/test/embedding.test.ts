import { describe, it, expect } from "vitest";
import {
  autoPointSize,
  categoryToIndex,
  defaultEmbeddingOptions,
  drawableRows,
  equalAspectDomains,
  isStringColumn,
  niceTicks,
  normalizeToUnit,
  paddedExtent,
  resolveColorMode,
  resolvePointSize,
  valueOrder,
} from "../src/components/embedding.js";

describe("embedding helpers", () => {
  it("pads an extent and handles degenerate/empty input", () => {
    expect(paddedExtent([0, 10], 0)).toEqual([0, 10]);
    expect(paddedExtent([5, 5])).toEqual([4, 6]);
    expect(paddedExtent([])).toEqual([0, 1]);
  });

  it("detects string vs numeric columns", () => {
    expect(isStringColumn(["a", "b"])).toBe(true);
    expect(isStringColumn([1, 2, 3])).toBe(false);
    expect(isStringColumn(new Float32Array([1, 2]))).toBe(false);
    // An empty column has no discernible type -> treated as non-string.
    expect(isStringColumn([])).toBe(false);
  });

  it("resolves color mode from the column type, honoring a forced mode", () => {
    expect(resolveColorMode(["cl1", "cl2"], "auto")).toBe("categorical");
    expect(resolveColorMode([0.1, 0.2], "auto")).toBe("continuous");
    expect(resolveColorMode(new Float32Array([1, 2]), "auto")).toBe(
      "continuous",
    );
    // Force overrides detection, but text has no place on a ramp: it
    // stays categorical.
    expect(resolveColorMode(["cl1"], "continuous")).toBe("categorical");
    expect(resolveColorMode([1, 2], "continuous")).toBe("continuous");
    expect(resolveColorMode([1, 2], "categorical")).toBe("categorical");
    // No column, or no value in it, colours nothing.
    expect(resolveColorMode(undefined, "auto")).toBeNull();
  });

  it("maps categorical labels to dense indices + ordered categories", () => {
    const { indices, categories } = categoryToIndex(["b", "a", "b", "c", "a"]);
    // Sorted: a=0, b=1, c=2.
    expect(categories).toEqual(["a", "b", "c"]);
    expect(Array.from(indices)).toEqual([1, 0, 1, 2, 0]);
    expect(indices).toBeInstanceOf(Int32Array);
  });

  it("honors an explicit category order", () => {
    const { indices, categories } = categoryToIndex(
      ["b", "a", "b", "c", "a"],
      ["a", "b", "c"],
    );
    expect(categories).toEqual(["a", "b", "c"]);
    expect(Array.from(indices)).toEqual([1, 0, 1, 2, 0]);
  });

  it("keeps ordered categories that no point carries", () => {
    // The whole point of pinning an order: a category can vanish from the data
    // (filtered out, or a facet with none of it) without the colours shuffling.
    const { indices, categories } = categoryToIndex(
      ["c", "a"],
      ["a", "b", "c"],
    );
    expect(categories).toEqual(["a", "b", "c"]);
    expect(Array.from(indices)).toEqual([2, 0]);
  });

  it("appends categories missing from the explicit order", () => {
    const { indices, categories } = categoryToIndex(
      ["a", "z", "y", "z"],
      ["a", "b"],
    );
    // Labels outside the order follow it, sorted.
    expect(categories).toEqual(["a", "b", "y", "z"]);
    expect(Array.from(indices)).toEqual([0, 3, 2, 3]);
  });

  it("ignores duplicates in the explicit order", () => {
    expect(categoryToIndex(["a"], ["a", "a", "b"]).categories).toEqual([
      "a",
      "b",
    ]);
  });

  it("sorts text categories for a null or empty order", () => {
    expect(categoryToIndex(["b", "a"], null).categories).toEqual(["a", "b"]);
    expect(categoryToIndex(["b", "a"], []).categories).toEqual(["a", "b"]);
  });

  it("sorts categories in natural order, so 2 comes before 10", () => {
    const labels = ["cluster 10", "cluster 2", "cluster 1"];
    expect(categoryToIndex(labels).categories).toEqual([
      "cluster 1",
      "cluster 2",
      "cluster 10",
    ]);
    expect(categoryToIndex([10, 2, 0, 1]).categories).toEqual([
      "0",
      "1",
      "2",
      "10",
    ]);
  });

  it("puts a missing label last as NA", () => {
    const { indices, categories, missing } = categoryToIndex([
      null,
      "B cell",
      Number.NaN,
      "T cell",
    ]);
    expect(categories).toEqual(["B cell", "T cell", "NA"]);
    expect(missing).toBe(2);
    expect(Array.from(indices)).toEqual([2, 0, 2, 1]);
    expect(categoryToIndex(["a"]).missing).toBe(-1);
  });

  it("decides the colour type from the first value that is not missing", () => {
    expect(
      isStringColumn([null, "B cell", "T cell"] as unknown as string[]),
    ).toBe(true);
    expect(isStringColumn([Number.NaN, 2, 3])).toBe(false);
    expect(isStringColumn([null, null] as unknown as string[])).toBe(false);
  });

  it("draws only rows with a finite x and y", () => {
    const rows = drawableRows(
      [1, null, 3, Number.NaN, 5] as unknown as number[],
      [1, 2, null, 4, 5] as unknown as number[],
    );
    expect(Array.from(rows)).toEqual([0, 4]);
  });

  it("leaves a missing value out of the padded extent", () => {
    expect(paddedExtent([10, null, 14] as unknown as number[], 0)).toEqual([
      10, 14,
    ]);
  });

  it("normalizes a column to [0,1] over its own extent", () => {
    const out = normalizeToUnit([0, 5, 10]);
    expect(Array.from(out)).toEqual([0, 0.5, 1]);
    expect(out).toBeInstanceOf(Float32Array);
  });

  it("normalizes with an explicit range and clamps out-of-range values", () => {
    const out = normalizeToUnit([-5, 0, 5, 15], [0, 10]);
    expect(Array.from(out)).toEqual([0, 0, 0.5, 1]);
  });

  it("maps a degenerate range to 0.5", () => {
    expect(Array.from(normalizeToUnit([7, 7, 7]))).toEqual([0.5, 0.5, 0.5]);
  });

  it("produces nice ticks within a domain", () => {
    const t = niceTicks([0, 10], 5);
    expect(t[0]).toBeGreaterThanOrEqual(0);
    expect(t[t.length - 1]).toBeLessThanOrEqual(10);
    expect(t.length).toBeGreaterThan(2);
  });
});

describe("equalAspectDomains", () => {
  const unitsPerPx = (d: [number, number], px: number) => (d[1] - d[0]) / px;

  it("gives both axes the same units per pixel", () => {
    const [x, y] = equalAspectDomains([0, 100], [0, 10], 400, 400);
    expect(unitsPerPx(x, 400)).toBeCloseTo(unitsPerPx(y, 400), 10);
  });

  it("only ever zooms out, so nothing that fitted before is cropped", () => {
    const [x, y] = equalAspectDomains([0, 100], [0, 10], 400, 400);
    expect(x[0]).toBeLessThanOrEqual(0);
    expect(x[1]).toBeGreaterThanOrEqual(100);
    expect(y[0]).toBeLessThanOrEqual(0);
    expect(y[1]).toBeGreaterThanOrEqual(10);
  });

  it("expands around the midpoint, leaving the centre put", () => {
    const [, y] = equalAspectDomains([0, 100], [4, 6], 400, 400);
    expect((y[0] + y[1]) / 2).toBeCloseTo(5, 10);
  });

  it("leaves an already-square pairing alone", () => {
    const [x, y] = equalAspectDomains([0, 100], [0, 50], 400, 200);
    expect(x).toEqual([0, 100]);
    expect(y).toEqual([0, 50]);
  });

  it("accounts for a non-square plot area", () => {
    // Twice as wide as tall, so x may span twice the data range.
    const [x, y] = equalAspectDomains([0, 100], [0, 100], 800, 400);
    expect(unitsPerPx(x, 800)).toBeCloseTo(unitsPerPx(y, 400), 10);
    expect(x[1] - x[0]).toBeCloseTo(2 * (y[1] - y[0]), 10);
  });

  it("is idempotent, so repeated application cannot creep outward", () => {
    const once = equalAspectDomains([0, 100], [0, 10], 640, 480);
    const twice = equalAspectDomains(once[0], once[1], 640, 480);
    expect(twice[0][0]).toBeCloseTo(once[0][0], 10);
    expect(twice[0][1]).toBeCloseTo(once[0][1], 10);
    expect(twice[1][0]).toBeCloseTo(once[1][0], 10);
    expect(twice[1][1]).toBeCloseTo(once[1][1], 10);
  });

  it("returns the inputs untouched while the box is still degenerate", () => {
    expect(equalAspectDomains([0, 1], [0, 1], 0, 0)).toEqual([
      [0, 1],
      [0, 1],
    ]);
    expect(equalAspectDomains([0, 0], [0, 1], 100, 100)).toEqual([
      [0, 0],
      [0, 1],
    ]);
  });
});

describe("embedding category edge cases", () => {
  it("sorts numbers forced to categories by value", () => {
    expect(categoryToIndex([0.5, 0.25, 1, -2, -10]).categories).toEqual([
      "-10",
      "-2",
      "0.25",
      "0.5",
      "1",
    ]);
  });

  it("names the missing entry so it differs from a real NA category", () => {
    expect(categoryToIndex(["A", "NA", null]).categories).toEqual([
      "A",
      "NA",
      "NA (missing)",
    ]);
  });

  it("colours nothing for a column with no value", () => {
    expect(resolveColorMode([null, null] as unknown as string[])).toBeNull();
    expect(resolveColorMode([Number.NaN], "categorical")).toBeNull();
  });
});

describe("embedding drawing order", () => {
  it("draws missing values first and the highest value last", () => {
    expect(valueOrder(new Float32Array([3, Number.NaN, 1, 2]))).toEqual([
      1, 2, 3, 0,
    ]);
  });

  it("keeps the row order of equal values", () => {
    expect(valueOrder([1, 1, 0, 1])).toEqual([2, 0, 1, 3]);
  });
});

describe("embedding point size", () => {
  it("sizes the points by their number when none is given", () => {
    expect(defaultEmbeddingOptions.pointSize).toBeNull();
    // 6 - 1.5 * log10(n / 5000), from 6 px at 5,000 points to 3 at 500,000.
    expect(autoPointSize(1_000)).toBe(6);
    expect(autoPointSize(2_638)).toBe(6);
    expect(autoPointSize(5_000)).toBe(6);
    expect(autoPointSize(10_000)).toBeCloseTo(6 - 1.5 * Math.log10(2), 10);
    expect(autoPointSize(10_000)).toBeCloseTo(5.55, 2);
    expect(autoPointSize(100_000)).toBeCloseTo(4.05, 2);
    expect(autoPointSize(500_000)).toBe(3);
    expect(autoPointSize(2_000_000)).toBe(3);
    // No point, or no count, takes the largest size.
    expect(autoPointSize(0)).toBe(6);
    expect(autoPointSize(Number.NaN)).toBe(6);
  });

  it("falls with the number of points, and never jumps", () => {
    let last = autoPointSize(1);
    for (let n = 1; n <= 1_000_000; n = Math.ceil(n * 1.05)) {
      const size = autoPointSize(n);
      expect(size).toBeLessThanOrEqual(last);
      expect(last - size).toBeLessThan(0.05);
      expect(size).toBeGreaterThanOrEqual(3);
      expect(size).toBeLessThanOrEqual(6);
      last = size;
    }
  });

  it("keeps a point size the user gives, at any number of points", () => {
    expect(resolvePointSize(3, 1_000)).toBe(3);
    expect(resolvePointSize(10, 500_000)).toBe(10);
    expect(resolvePointSize(null, 1_000)).toBe(6);
    expect(resolvePointSize(undefined, 500_000)).toBe(3);
    // A size that cannot be drawn falls back to the automatic one.
    expect(resolvePointSize(0, 1_000)).toBe(6);
    expect(resolvePointSize(Number.NaN, 500_000)).toBe(3);
  });
});
