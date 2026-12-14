import { describe, expect, it } from "vitest";
import {
  type DataLabel,
  groupCentres,
  placeDataLabels,
} from "../src/core/index.js";

/** The median of `values` by sorting, to check the selection against. */
function sortedMedian(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const n = s.length;
  return n % 2
    ? (s[n >> 1] as number)
    : ((s[n / 2 - 1] as number) + (s[n / 2] as number)) / 2;
}

describe("group centres", () => {
  it("takes the median of each group's x and y", () => {
    const x = [1, 2, 3, 100, 10, 20, 30, 40];
    const y = [5, 6, 7, 8, 0, 0, 1, 1];
    const codes = [0, 0, 0, 0, 1, 1, 1, 1];
    expect(groupCentres(x, y, codes, 2)).toEqual([
      { group: 0, count: 4, x: 2.5, y: 6.5 },
      { group: 1, count: 4, x: 25, y: 0.5 },
    ]);
  });

  it("is not pulled by a point far off", () => {
    const x = [0, 1, 2, 1e9];
    const y = [0, 1, 2, -1e9];
    const [c] = groupCentres(x, y, [0, 0, 0, 0], 1);
    expect([c?.x, c?.y]).toEqual([1.5, 0.5]);
  });

  it("leaves out missing coordinates, other codes and empty groups", () => {
    const x = [1, Number.NaN, 3, 5, 7, 9];
    const y = [1, 2, Number.POSITIVE_INFINITY, 5, 7, 9];
    const codes = [0, 0, 0, -1, 3, 2];
    expect(groupCentres(x, y, codes, 3)).toEqual([
      { group: 0, count: 1, x: 1, y: 1 },
      { group: 2, count: 1, x: 9, y: 9 },
    ]);
    expect(groupCentres([], [], [], 4)).toEqual([]);
  });

  it("agrees with a sort on random data, odd and even groups", () => {
    let s = 3;
    const r = () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
    const n = 5001;
    const x = Float32Array.from({ length: n }, () => Math.round(r() * 50));
    const y = Float32Array.from({ length: n }, () => r() * 10 - 5);
    const codes = Int32Array.from({ length: n }, () => Math.floor(r() * 7));
    const got = groupCentres(x, y, codes, 7);
    expect(got).toHaveLength(7);
    for (const c of got) {
      const xs: number[] = [];
      const ys: number[] = [];
      for (let i = 0; i < n; i += 1) {
        if (codes[i] !== c.group) continue;
        xs.push(x[i] as number);
        ys.push(y[i] as number);
      }
      expect(c.count).toBe(xs.length);
      expect(c.x).toBe(sortedMedian(xs));
      expect(c.y).toBe(sortedMedian(ys));
    }
  });
});

describe("group names placed on the plot", () => {
  const area = { left: 0, top: 0, right: 400, bottom: 300 };
  // Every character 6 px wide.
  const measure = (s: string) => 6 * s.length;
  const label = (key: string, x: number, y: number, weight: number) =>
    ({ key, text: key, x, y, weight }) as DataLabel;
  const boxes = (placed: ReturnType<typeof placeDataLabels>, size: number) =>
    placed.map((p) => ({
      left: p.x - p.width / 2,
      right: p.x + p.width / 2,
      top: p.y - 0.35 * size - 0.6 * size,
      bottom: p.y - 0.35 * size + 0.6 * size,
    }));

  it("centres a name on its group when it is free", () => {
    const [p] = placeDataLabels(
      [label("B cell", 100, 80, 10)],
      area,
      11,
      measure,
    );
    expect(p?.x).toBe(100);
    expect(p?.y).toBeCloseTo(80 + 0.35 * 11, 6);
    expect(p?.width).toBe(36);
  });

  it("moves the smaller group's name where two would overlap", () => {
    const placed = placeDataLabels(
      [label("small", 102, 82, 5), label("large", 100, 80, 50)],
      area,
      11,
      measure,
    );
    expect(placed.map((p) => p.key)).toEqual(["large", "small"]);
    expect(placed[0]?.x).toBe(100);
    expect(placed[1]?.y).not.toBeCloseTo(placed[0]?.y as number, 0);
    const [a, b] = boxes(placed, 11);
    const overlap =
      (a?.right as number) > (b?.left as number) &&
      (a?.left as number) < (b?.right as number) &&
      (a?.bottom as number) > (b?.top as number) &&
      (a?.top as number) < (b?.bottom as number);
    expect(overlap).toBe(false);
  });

  it("leaves out a name that finds no free place", () => {
    // Eleven names on one spot: the moves give each of the first a place,
    // and the rest none.
    const many = Array.from({ length: 30 }, (_, i) =>
      label(`group ${i}`, 200, 150, 100 - i),
    );
    const placed = placeDataLabels(many, area, 11, measure);
    expect(placed.length).toBeGreaterThan(1);
    expect(placed.length).toBeLessThan(30);
    expect(placed[0]?.key).toBe("group 0");
    const b = boxes(placed, 11);
    for (let i = 0; i < b.length; i += 1) {
      for (let j = i + 1; j < b.length; j += 1) {
        const p = b[i] as (typeof b)[number];
        const q = b[j] as (typeof b)[number];
        const hit =
          p.right > q.left &&
          p.left < q.right &&
          p.bottom > q.top &&
          p.top < q.bottom;
        expect(hit, `${i} and ${j}`).toBe(false);
      }
    }
  });

  it("keeps names inside the area and drops groups centred outside it", () => {
    const placed = placeDataLabels(
      [label("edge", 2, 2, 3), label("away", 500, 100, 9)],
      area,
      11,
      measure,
    );
    expect(placed.map((p) => p.key)).toEqual(["edge"]);
    const [b] = boxes(placed, 11);
    expect(b?.left).toBeGreaterThanOrEqual(0);
    expect(b?.top).toBeGreaterThanOrEqual(0);
  });
});
