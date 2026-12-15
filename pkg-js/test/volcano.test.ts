import { describe, it, expect } from "vitest";
import {
  classify,
  paddedExtent,
  symmetricExtent,
  niceTicks,
  preparePoints,
  tooltipHtml,
  placeLabels,
  labelOrder,
  roomForPoints,
  xRange,
  yRange,
} from "../src/components/volcano.js";

describe("volcano helpers", () => {
  it("classifies up / down / NS by thresholds", () => {
    const yThresh = -Math.log10(0.05); // ~1.30
    // significant + positive FC -> up (2)
    expect(classify(2, 3, 1, yThresh)).toBe(2);
    // significant + negative FC -> down (0)
    expect(classify(-2, 3, 1, yThresh)).toBe(0);
    // below significance -> NS (1)
    expect(classify(2, 1, 1, yThresh)).toBe(1);
    // significant but small FC -> NS (1)
    expect(classify(0.5, 3, 1, yThresh)).toBe(1);
  });

  it("computes a symmetric x extent centered on 0", () => {
    const [lo, hi] = symmetricExtent([-3, 1, 2], 0);
    expect(lo).toBe(-3);
    expect(hi).toBe(3);
  });

  it("pads an extent and handles degenerate input", () => {
    expect(paddedExtent([5, 5])).toEqual([4, 6]);
    expect(paddedExtent([])).toEqual([0, 1]);
  });

  it("produces nice ticks within a domain", () => {
    const t = niceTicks([0, 10], 5);
    expect(t[0]).toBeGreaterThanOrEqual(0);
    expect(t[t.length - 1]).toBeLessThanOrEqual(10);
    expect(t.length).toBeGreaterThan(2);
  });
});

describe("volcano missing values and p = 0", () => {
  it("leaves rows with a missing x or y out and keeps p = 0 at the top", () => {
    const x = [1, null, 2, 3, -2] as unknown as number[];
    const y = [2, 4, Number.NaN, Number.POSITIVE_INFINITY, 6];
    const p = preparePoints(x, y);
    expect(Array.from(p.rows)).toEqual([0, 3, 4]);
    expect(Array.from(p.y)).toEqual([2, Number.POSITIVE_INFINITY, 6]);
    // The axis runs from 0 to 6: p = 0 is drawn 5% of that above 6.
    expect(p.yDraw[1]).toBeCloseTo(6.3, 10);
  });

  it("keeps p = 0 clear of a narrow band of finite values", () => {
    const p = preparePoints(
      [1, 2, 3, 4],
      [10, 10.2, 10.5, Number.POSITIVE_INFINITY],
    );
    // 5% of 0..10.5, not of 10..10.5.
    expect(p.yDraw[3]).toBeCloseTo(11.025, 10);
  });

  it("reads rows R marks as infinite, since JSON sends them as null", () => {
    const p = preparePoints([1, 2], [3, null] as unknown as number[], [1]);
    expect(Array.from(p.rows)).toEqual([0, 1]);
    expect(p.y[1]).toBe(Number.POSITIVE_INFINITY);
  });

  it("frames finite values only and never calls a missing p a hit", () => {
    expect(paddedExtent([4, 1, 8, Number.POSITIVE_INFINITY], 0)).toEqual([
      1, 8,
    ]);
    expect(paddedExtent([Number.NaN, 2, 3], 0)).toEqual([2, 3]);
    expect(classify(4, Number.NaN, 1, 1.3)).toBe(1);
    expect(classify(4, Number.POSITIVE_INFINITY, 1, 1.3)).toBe(2);
  });

  it("escapes the label in the tooltip and names p = 0", () => {
    const html = tooltipHtml("<unknown>", 1, Number.POSITIVE_INFINITY);
    expect(html).toContain("&lt;unknown&gt;");
    expect(html).toContain("Inf (p = 0)");
  });
});

describe("label placement", () => {
  const bounds = { left: 0, right: 200, top: 0, bottom: 100 };
  type Spot = NonNullable<ReturnType<typeof placeLabels>[number]>;
  const overlap = (a: Spot["box"], b: Spot["box"]) =>
    a.left < b.right &&
    b.left < a.right &&
    a.top < b.bottom &&
    b.top < a.bottom;
  /** Whether a segment and a box share more than a point. */
  const crosses = (l: NonNullable<Spot["leader"]>, b: Spot["box"]) => {
    for (let t = 0.02; t < 0.98; t += 0.02) {
      const x = l.x1 + (l.x2 - l.x1) * t;
      const y = l.y1 + (l.y2 - l.y1) * t;
      if (x > b.left && x < b.right && y > b.top && y < b.bottom) return true;
    }
    return false;
  };

  it("never lets two labels, or a label and a labelled point, overlap", () => {
    // Fifty genes crowded into two corners, as at the top of a strong
    // result: before the change the labels could only take the four
    // corners of their points, and most were left out.
    let s = 7;
    const rand = () => {
      s = (s * 1103515245 + 12345) % 2147483648;
      return s / 2147483648;
    };
    const wide = { left: 0, right: 600, top: 0, bottom: 400 };
    const items = Array.from({ length: 50 }, (_, k) => ({
      x: (k % 2 ? 40 : 520) + rand() * 40,
      y: 30 + rand() * 60,
      r: 2,
      width: 30 + rand() * 30,
    }));
    const spots = placeLabels(items, wide, 11);
    const placed = spots.filter((p): p is Spot => p !== null);
    expect(placed.length).toBeGreaterThanOrEqual(20);
    for (const [i, a] of placed.entries()) {
      expect(a.box.left).toBeGreaterThanOrEqual(wide.left);
      expect(a.box.right).toBeLessThanOrEqual(wide.right);
      expect(a.box.top).toBeGreaterThanOrEqual(wide.top);
      expect(a.box.bottom).toBeLessThanOrEqual(wide.bottom);
      for (const b of placed.slice(i + 1))
        expect(overlap(a.box, b.box)).toBe(false);
      // No label covers a labelled point, its own included.
      for (const it of items) {
        const dx = it.x - Math.min(Math.max(it.x, a.box.left), a.box.right);
        const dy = it.y - Math.min(Math.max(it.y, a.box.top), a.box.bottom);
        expect(dx * dx + dy * dy).toBeGreaterThanOrEqual(it.r * it.r);
      }
      // A leader line crosses no other label.
      if (a.leader) {
        for (const b of placed)
          if (b !== a) expect(crosses(a.leader, b.box)).toBe(false);
      }
    }
  });

  it("puts a label next to its point when there is room, with no leader", () => {
    const [spot] = placeLabels(
      [{ x: 100, y: 50, width: 40, r: 1.5 }],
      bounds,
      11,
    );
    expect(spot?.anchor).toBe("start");
    expect(spot?.leader).toBeNull();
    expect(spot?.box.left).toBeGreaterThan(100);
    expect(spot?.box.bottom).toBeLessThan(50);
  });

  it("sets a label further out with a leader line when the places next to its point are taken", () => {
    // Twelve labels at one point: the first take the places next to it,
    // and once those are taken the next go out a ring, each with a leader
    // line from the point to the label. A leader line crosses no label, so
    // the rest have no place.
    const items = Array.from({ length: 12 }, () => ({
      x: 100,
      y: 50,
      width: 20,
    }));
    const spots = placeLabels(items, bounds, 11);
    // The four corners next to the point, then a ring out to the right,
    // left, top and bottom, which a leader line reaches past the corners.
    expect(spots.slice(0, 4).every((p) => p && p.leader === null)).toBe(true);
    const far = spots.filter((p) => p?.leader);
    expect(far).toHaveLength(4);
    for (const p of far) {
      const l = p?.leader as NonNullable<Spot["leader"]>;
      const box = (p as Spot).box;
      // The line starts at the point and ends on the label.
      expect(Math.hypot(l.x1 - 100, l.y1 - 50)).toBeLessThan(2);
      expect(l.x2).toBeGreaterThanOrEqual(box.left);
      expect(l.x2).toBeLessThanOrEqual(box.right);
      expect(l.y2).toBeGreaterThanOrEqual(box.top);
      expect(l.y2).toBeLessThanOrEqual(box.bottom);
    }
  });

  it("keeps the most significant labels when they do not all fit", () => {
    // Forty labels around one point of a small plot: the first ones, the
    // most significant, are placed and the last are left out.
    const small = { left: 0, right: 120, top: 0, bottom: 60 };
    const items = Array.from({ length: 40 }, () => ({
      x: 60,
      y: 30,
      width: 30,
    }));
    const spots = placeLabels(items, small, 11);
    const first = spots.findIndex((p) => p === null);
    expect(first).toBeGreaterThan(0);
    expect(spots.slice(first).every((p) => p === null)).toBe(true);
  });

  it("places the same labels the same way each time", () => {
    const items = Array.from({ length: 20 }, (_, k) => ({
      x: 90 + (k % 5) * 4,
      y: 40 + Math.floor(k / 5) * 3,
      width: 25 + k,
    }));
    expect(placeLabels(items, bounds, 11)).toEqual(
      placeLabels(items, bounds, 11),
    );
  });

  it("flips a label to the left of a point near the right edge", () => {
    const [spot] = placeLabels([{ x: 190, y: 50, width: 40 }], bounds, 11);
    expect(spot?.anchor).toBe("end");
    expect(spot?.box.right).toBeLessThan(190);
    expect(spot?.leader).toBeNull();
  });

  it("keeps labels clear of a box already taken, such as the reset button", () => {
    // The button over the right of the point takes its places there, so
    // the label goes to its left.
    const button = { left: 100, right: 130, top: 30, bottom: 60 };
    const [spot] = placeLabels([{ x: 100, y: 50, width: 20 }], bounds, 11, [
      button,
    ]);
    expect(spot?.anchor).toBe("end");
    expect(spot?.box.right).toBeLessThanOrEqual(100);
    // With every place taken there is no label.
    const all = { left: 0, right: 200, top: 0, bottom: 100 };
    expect(
      placeLabels([{ x: 100, y: 50, width: 20 }], bounds, 11, [all]),
    ).toEqual([null]);
  });
});

describe("volcano threshold line and p = 0", () => {
  const inf = Number.POSITIVE_INFINITY;
  const line = -Math.log10(0.05);

  it("draws p = 0 above the threshold line when no finite y reaches it", () => {
    // Before the fix p = 0 went to 1.0 with no finite y, and to 0.525 over
    // a finite 0.5, both under the line at 1.3.
    const all = preparePoints([2, -2, 3], [inf, inf, inf], undefined, line);
    for (const y of all.yDraw) expect(y).toBeCloseTo(line * 1.05, 10);
    const one = preparePoints([2, -2, 3], [inf, inf, 0.5], undefined, line);
    expect(one.yDraw[0]).toBeCloseTo(line * 1.05, 10);
    expect(one.yDraw[2]).toBe(0.5);
    // Above the line already, p = 0 goes 5% above the highest finite y.
    const high = preparePoints([1, 2], [inf, 6], undefined, line);
    expect(high.yDraw[0]).toBeCloseTo(6.3, 10);
  });

  it("frames the threshold line with the points", () => {
    const [lo, hi] = yRange([0.1, 0.5], line);
    expect(lo).toBe(0);
    expect(hi).toBeCloseTo(line * 1.04, 10);
    // A line inside the data range leaves the range to the points: 4%
    // of the axis above the highest one.
    const [lo5, hi5] = yRange([0, 5], line);
    expect(lo5).toBeCloseTo(-0.2, 10);
    expect(hi5).toBeCloseTo(5 + 0.04 * 5.2, 10);
    // No line: the points alone.
    expect(yRange([0.1, 0.5])[1]).toBeCloseTo(0.52, 10);
  });

  it("keeps room above p = 0 next to a high finite y", () => {
    const p = preparePoints([2, -2, 3], [inf, inf, 20], undefined, line);
    expect(p.yDraw[0]).toBeCloseTo(21, 10);
    // Before the fix the axis ended at 21.04, 4% of the spread of the
    // drawn values above them, and the top cut the p = 0 points.
    const [lo, hi] = yRange(p.yDraw, line);
    expect(lo).toBe(0);
    expect(hi).toBeCloseTo(21 * 1.04, 10);
  });
});

describe("volcano room for large points", () => {
  it("keeps the radius of a point free past the outermost points", () => {
    // An axis 158 px long from 0 to 21.84 holds points from 20 to 21: 6 px
    // above the top one. A point 20 px across needs 11 px.
    const [lo, hi] = roomForPoints([0, 21.84], 20, 21, 11, 158);
    const px = 158 / (hi - lo);
    expect((hi - 21) * px).toBeGreaterThanOrEqual(11 - 1e-9);
    expect((20 - lo) * px).toBeGreaterThanOrEqual(11 - 1e-9);
    // Room that is there already stays as it is.
    expect(roomForPoints([0, 100], 10, 90, 2, 500)).toEqual([0, 100]);
    // Both ends of a range that is too short grow by the same share.
    const [a, b] = roomForPoints([0, 1], 0, 1, 10, 100);
    expect(-a).toBeCloseTo(b - 1, 10);
    expect(-a * (100 / (b - a))).toBeCloseTo(10, 10);
  });
});

describe("volcano fold-change lines and tooltips", () => {
  it("widens x to show the fold-change lines when no gene reaches them", () => {
    expect(xRange([-0.5, 0.25], 1)).toEqual([-1.08, 1.08]);
    // No line shown: the padded range of the genes, short of the line.
    const own = xRange([-0.5, 0.25]);
    expect(own[1]).toBeLessThan(1);
    expect(xRange([-0.5, 0.25], 0)).toEqual(own);
    // A gene past the line keeps its own range.
    expect(xRange([-3, 0.25], 1)).toEqual(xRange([-3, 0.25]));
  });

  it("reads small and large values to six significant digits", () => {
    const html = tooltipHtml("A", -0.000842, 1234567.5);
    expect(html).toContain("log2FC: -0.000842");
    expect(html).toContain("-log10p: 1,234,567.5");
  });
});

describe("volcano labels to place", () => {
  // Classes: 0 down, 1 other, 2 up.
  const classes = [2, 2, 2, 0, 0, 1];
  const y = [9, 8, 7, 3, 2, 10];

  it("lets the up and down genes take turns, most significant first", () => {
    expect(labelOrder(classes, y, 2).order).toEqual([0, 3, 1, 4]);
    // Infinity labels every up and down gene; NaN none.
    expect(labelOrder(classes, y, Infinity).order).toEqual([0, 3, 1, 4, 2]);
    expect(labelOrder(classes, y, Number.NaN).order).toEqual([]);
  });

  it("puts the chosen genes first, whatever their class, and lists each once", () => {
    const chosen = (i: number) => i === 5 || i === 4;
    expect(labelOrder(classes, y, 1, chosen)).toEqual({
      order: [4, 5, 0, 3],
      forced: 2,
    });
    expect(labelOrder(classes, y, 0, chosen).order).toEqual([4, 5]);
  });

  it("leaves out the genes with no label", () => {
    const labelled = (i: number) => i !== 0;
    expect(labelOrder(classes, y, 1, undefined, labelled).order).toEqual([
      1, 3,
    ]);
  });
});

describe("volcano forced labels", () => {
  const bounds = { left: 0, right: 200, top: 0, bottom: 100 };

  it("draws a forced label next to its point when no place is free", () => {
    // A plot only as tall as two lines: nine labels fill the places there,
    // and the tenth, asked for by name, goes over them next to its point.
    const low = { left: 0, right: 200, top: 30, bottom: 70 };
    const items = Array.from({ length: 10 }, (_, k) => ({
      x: 100,
      y: 50,
      width: 60,
      force: k === 9,
    }));
    const spots = placeLabels(items, low, 11);
    expect(spots[9]).not.toBeNull();
    expect(spots[9]?.leader).toBeNull();
    expect(spots.slice(0, 9).some((p) => p === null)).toBe(true);
  });

  it("keeps forced labels in a crowd clear of each other when it can", () => {
    // The 20 hubs of the bulk STRING network at 1000 by 700 px in Verdana
    // at 16 px: the label, the node and its radius, and the width of the
    // label. Some of them find no place by every rule, and keep clear of
    // the other labels by covering another node or crossing a leader line.
    const hubs: [string, number, number, number, number][] = [
      ["TP53", 376.1, 253.0, 12.0, 37.1],
      ["EGFR", 390.9, 326.1, 10.2, 39.9],
      ["ACTB", 460.0, 308.3, 9.9, 40.0],
      ["MAPT", 445.9, 263.1, 9.4, 40.9],
      ["MYC", 375.2, 263.2, 8.9, 32.1],
      ["PIK3CA", 354.8, 338.8, 8.6, 55.6],
      ["MAPK3", 356.6, 318.3, 8.5, 51.5],
      ["STAT3", 351.3, 304.3, 8.5, 46.5],
      ["HSP90AA1", 402.8, 261.8, 7.9, 79.2],
      ["MTOR", 371.3, 284.3, 7.8, 43.5],
      ["PIK3CD", 362.6, 340.6, 7.8, 56.9],
      ["PTEN", 374.4, 306.2, 7.7, 38.7],
      ["JUN", 347.6, 280.4, 7.7, 28.8],
      ["BRCA1", 364.4, 224.2, 7.6, 50.6],
      ["ITGB1", 441.8, 407.9, 7.5, 46.4],
      ["STAT1", 319.5, 267.5, 7.5, 46.5],
      ["RAC1", 427.2, 361.9, 7.5, 40.4],
      ["BRD4", 389.5, 200.8, 7.5, 41.5],
      ["ACTG1", 488.8, 300.8, 7.4, 50.5],
      ["PRKACB", 359.1, 329.5, 7.3, 60.5],
    ];
    const items = hubs.map(([, x, y, r, width]) => ({
      x,
      y,
      r,
      width,
      force: true,
    }));
    const spots = placeLabels(
      items,
      { left: 0, top: 0, right: 825, bottom: 616 },
      14.9,
      [],
      { rings: 16, ascent: 15, descent: 3 },
    );
    expect(spots.every((s) => s !== null)).toBe(true);
    type Box = NonNullable<(typeof spots)[number]>["box"];
    const boxes = spots.map((s) => s?.box as Box);
    for (let i = 0; i < boxes.length; i += 1) {
      const a = boxes[i] as Box;
      // No label covers its own node.
      const [, x, y, r] = hubs[i] as [string, number, number, number, number];
      const nx = Math.min(Math.max(x, a.left), a.right);
      const ny = Math.min(Math.max(y, a.top), a.bottom);
      expect(Math.hypot(nx - x, ny - y)).toBeGreaterThanOrEqual(r);
      for (let j = i + 1; j < boxes.length; j += 1) {
        const b = boxes[j] as Box;
        const disjoint =
          a.right <= b.left ||
          b.right <= a.left ||
          a.bottom <= b.top ||
          b.bottom <= a.top;
        expect(disjoint, `${hubs[i]?.[0]} and ${hubs[j]?.[0]}`).toBe(true);
      }
    }
  });

  it("keeps a forced label inside the plot when it can", () => {
    const [spot] = placeLabels(
      [{ x: 190, y: 50, width: 40, force: true }],
      bounds,
      11,
      [bounds],
    );
    expect(spot?.anchor).toBe("end");
    expect(spot?.box.left).toBeGreaterThanOrEqual(0);
    expect(spot?.box.right).toBeLessThanOrEqual(190);
  });
});
