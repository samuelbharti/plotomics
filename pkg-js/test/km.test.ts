import { describe, expect, it } from "vitest";
import {
  type KmBox,
  type KmCorner,
  type KmLegendFit,
  KM_CORNERS,
  defaultKmOptions,
  groupSlices,
  groupRows,
  formatTime,
  layoutKm,
  polygonAreaIn,
  quietCorner,
  riskCountText,
  segmentLengthIn,
  stepPoints,
  survivalLabel,
  survivalTicks,
  tickDecimals,
  thinColumns,
  timeTicks,
} from "../src/components/km.js";
import { layoutLegend } from "../src/core/legend.js";
import { defaultTheme, textSizes } from "../src/core/theme.js";

describe("km helpers", () => {
  it("expands points into a right-continuous step", () => {
    // Survival holds flat between event times and then drops, so between two
    // estimates the path goes across before it goes down.
    const pts = stepPoints([0, 10, 20], [1, 0.8, 0.5]);
    expect(pts).toEqual([0, 1, 10, 1, 10, 0.8, 20, 0.8, 20, 0.5]);
  });

  it("handles degenerate step input", () => {
    expect(stepPoints([], [])).toEqual([]);
    expect(stepPoints([5], [1])).toEqual([5, 1]);
    // Mismatched lengths use the shorter of the two, and never read undefined.
    expect(stepPoints([0, 1, 2], [1, 0.5])).toEqual([0, 1, 1, 1, 1, 0.5]);
  });

  it("never emits a diagonal segment", () => {
    const pts = stepPoints([0, 3, 7, 9], [1, 0.9, 0.4, 0.1]);
    for (let i = 2; i < pts.length; i += 2) {
      const dx = (pts[i] as number) !== (pts[i - 2] as number);
      const dy = (pts[i + 1] as number) !== (pts[i - 1] as number);
      expect(dx && dy).toBe(false);
    }
  });

  it("finds each group's contiguous slice in the given order", () => {
    const slices = groupSlices(["a", "a", "b", "b", "b"], ["b", "a"]);
    expect(slices).toEqual([
      { group: "b", start: 2, end: 4 },
      { group: "a", start: 0, end: 1 },
    ]);
  });

  it("skips groups with no points", () => {
    expect(groupSlices(["a", "a"], ["a", "b"])).toEqual([
      { group: "a", start: 0, end: 1 },
    ]);
    expect(groupSlices([], ["a"])).toEqual([]);
  });

  it("produces readable time ticks", () => {
    expect(timeTicks(100)).toEqual([0, 20, 40, 60, 80, 100]);
    expect(timeTicks(10)).toEqual([0, 2, 4, 6, 8, 10]);
    // Degenerate input still yields a usable single tick.
    expect(timeTicks(0)).toEqual([0]);
    expect(timeTicks(Number.NaN)).toEqual([0]);
  });

  it("reserves room under the axis for one risk row per stratum", () => {
    const withTable = layoutKm(800, 600, 4, { showRiskTable: true });
    const without = layoutKm(800, 600, 4, { showRiskTable: false });
    expect(withTable.axisY).toBeLessThan(without.axisY);
    expect(withTable.riskTop).toBeGreaterThan(withTable.axisY);
    expect(withTable.plotH).toBe(withTable.axisY - withTable.top);
  });

  it("keeps the curve panel usable when the table would starve it", () => {
    // Twelve strata in a short element: the panel keeps its 40 px floor,
    // so it never collapses to nothing, and the table, with no room for
    // a row per stratum under it, is left out.
    const l = layoutKm(800, 200, 12, { showRiskTable: true });
    expect(l.plotH).toBeGreaterThanOrEqual(40);
    expect(l.table).toBe(false);
    // Eight strata fit at the tightest rows, so the panel keeps half.
    expect(layoutKm(800, 380, 8, { showRiskTable: true }).axisY).toBe(190);
    // Twelve strata at 300 px: the rows tighten to fit.
    const tight = layoutKm(800, 300, 12, { showRiskTable: true });
    expect(tight.table).toBe(true);
    expect(tight.riskRowH).toBeLessThan(16);
    expect(tight.riskRowH).toBeGreaterThanOrEqual(8);
  });
});

describe("km rows, labels and layout", () => {
  it("collects each group's rows in time order when groups interleave", () => {
    // A table sorted by time overall: T and C alternate.
    const rows = groupRows(
      ["T", "C", "T", "C", "T", "C"],
      ["T", "C"],
      [0, 0, 5, 7, 12, 15],
    );
    expect(rows).toEqual([
      { group: "T", rows: [0, 2, 4] },
      { group: "C", rows: [1, 3, 5] },
    ]);
    // Out-of-order times within a group are sorted.
    expect(groupRows(["a", "a", "a"], ["a"], [5, 0, 2])).toEqual([
      { group: "a", rows: [1, 2, 0] },
    ]);
  });

  it("labels ticks with the decimals the most precise one needs", () => {
    expect(tickDecimals([0, 2.5, 5, 7.5, 10, 12.5])).toBe(1);
    expect(tickDecimals([0, 0.25, 0.5])).toBe(2);
    expect(tickDecimals([0, 200, 400])).toBe(0);
    // Uneven risk times: the first gap is 1, but 2.5 still needs a decimal.
    expect(tickDecimals([0, 1, 2.5, 5, 10])).toBe(1);
    // Floating-point noise from a tick generator does not add decimals.
    expect(tickDecimals([0, 0.1 * 3])).toBe(1);
    expect(formatTime(200)).toBe("200");
    expect(formatTime(8.333)).toBe("8.33");
  });

  it("widens the left gutter for long stratum names and skips an empty table", () => {
    const narrow = layoutKm(800, 600, 3, { showRiskTable: true }, true, 30);
    const wide = layoutKm(800, 600, 3, { showRiskTable: true }, true, 120);
    // The name, 22 px to the counts and 8 px more: 60 px.
    expect(narrow.left).toBe(60);
    expect(wide.left).toBeGreaterThanOrEqual(120 + 22);
    // No counts: no table, so the curves keep the height.
    const noCounts = layoutKm(800, 600, 3, { showRiskTable: true }, false, 120);
    expect(noCounts.axisY).toBeGreaterThan(wide.axisY);
    expect(noCounts.left).toBe(58);
    // A very long name stops at a share of the width, so the panel survives.
    const capped = layoutKm(300, 420, 2, { showRiskTable: true }, true, 400);
    expect(capped.left).toBeLessThanOrEqual(300 * 0.4);
    expect(300 - capped.left - capped.right).toBeGreaterThan(150);
  });

  it("keeps every risk row inside the element at small heights", () => {
    for (const [h, n] of [
      [200, 6],
      [250, 9],
      [300, 12],
    ] as const) {
      const l = layoutKm(600, h, n, { showRiskTable: true });
      // The last row's baseline sits at riskTop + (n - 1) * rowH + 3.
      const lastBaseline = l.riskTop + (n - 1) * l.riskRowH + 3;
      expect(lastBaseline).toBeLessThanOrEqual(h - 2);
      expect(l.riskRowH).toBeGreaterThanOrEqual(8);
      expect(l.plotH).toBeGreaterThan(30);
    }
  });
});

describe("km layout at other text sizes", () => {
  const big = textSizes({ fontSize: 16 });
  const noTable = { showRiskTable: false };

  it("widens the left gutter for wider y tick labels", () => {
    const narrow = layoutKm(600, 520, 2, noTable, false, 0, big, 30);
    const wide = layoutKm(600, 520, 2, noTable, false, 0, big, 70);
    expect(wide.left - narrow.left).toBeGreaterThanOrEqual(39);
    // The labels end 8 px short of the panel, and the rotated y title keeps
    // more than an em to the left of them.
    expect(wide.left - 8 - 70).toBeGreaterThanOrEqual(1.3 * big.axisTitle);
  });

  it("leaves room for half the last tick label right of the panel", () => {
    expect(
      layoutKm(600, 520, 2, noTable, false, 0, big, 0, 50).right,
    ).toBeGreaterThanOrEqual(25);
    expect(layoutKm(600, 520, 2, noTable, false, 0, big, 0, 10).right).toBe(16);
  });

  it("starts the panel low enough for the top tick label", () => {
    // The "100%" label is centred on the top of the panel: its font box
    // reaches 1.08 em above the baseline, which sits 0.35 em under the top.
    for (const fontSize of [16, 24, 30]) {
      const s = textSizes({ fontSize });
      const l = layoutKm(600, 520, 2, noTable, false, 0, s);
      expect(l.top).toBeGreaterThanOrEqual((1.08 - 0.35) * s.label);
    }
  });

  it("keeps each risk-table row taller than a name", () => {
    const cases = [
      [260, 12],
      [300, 12],
      [360, 16],
      [400, 16],
    ] as const;
    for (const [h, fontSize] of cases) {
      const s = textSizes({ fontSize });
      const l = layoutKm(600, h, 8, { showRiskTable: true }, true, 50, s);
      expect(l.riskRowH).toBeGreaterThan(s.label);
      // The last row ends inside the element.
      expect(l.riskTop + 7.5 * l.riskRowH).toBeLessThanOrEqual(h);
    }
  });

  it("moves the table down and opens its rows for larger text", () => {
    const small = layoutKm(600, 520, 3, { showRiskTable: true });
    const large = layoutKm(600, 520, 3, { showRiskTable: true }, true, 0, big);
    expect(large.riskTop - large.axisY).toBeGreaterThan(
      small.riskTop - small.axisY,
    );
    expect(large.riskRowH).toBeGreaterThan(small.riskRowH);
  });
});

describe("km survival ticks", () => {
  it("takes 25% steps when their labels keep clear", () => {
    expect(survivalTicks(0, 200, 11)).toEqual([0, 0.25, 0.5, 0.75, 1]);
    expect(survivalTicks(0.4, 200, 11)).toEqual([0.4, 0.6, 0.8, 1]);
  });

  it("takes fewer ticks on a short axis, never closer than the label size", () => {
    // Before the fix the five ticks stayed at any height: on a 40 px axis
    // with 14.7 px labels they were 10 px from each other.
    expect(survivalTicks(0, 40, 14.7)).toEqual([0, 0.5, 1]);
    expect(survivalTicks(0, 30, 14.7)).toEqual([0, 1]);
    expect(survivalTicks(0, 10, 14.7)).toEqual([1]);
    expect(survivalTicks(0, 0, 14.7)).toEqual([]);
    for (let px = 0; px <= 120; px += 1) {
      const t = survivalTicks(0.2, px, 14.7);
      for (let i = 1; i < t.length; i += 1) {
        const gap = (((t[i] as number) - (t[i - 1] as number)) / 0.8) * px;
        expect(gap, `${px} px`).toBeGreaterThanOrEqual(14.7 + 2 - 1e-9);
      }
    }
  });
});

describe("km survival ticks above a floor", () => {
  /** The floors yMin gives: 0.1 under a tenth, as 0.2 - 0.05. */
  const floors = Array.from({ length: 11 }, (_, d) =>
    Math.max(0, d / 10 - 0.05),
  );

  it("puts the ticks on round percentages above a floor that is not 0", () => {
    // Before the fix a floor of 15% gave ticks at 15, 36.25, 57.5, 78.75
    // and 100%, labelled 15, 36, 58, 79 and 100%.
    expect(survivalTicks(0.2 - 0.05, 300, 11)).toEqual([0.2, 0.4, 0.6, 0.8, 1]);
    expect(survivalTicks(0.9 - 0.05, 300, 11)).toEqual([0.85, 0.9, 0.95, 1]);
    for (const lo of floors) {
      for (const px of [40, 80, 160, 300, 500]) {
        const t = survivalTicks(lo, px, 11);
        expect(t[t.length - 1]).toBe(1);
        // Two ticks at most: the floor and 1, or 1 alone.
        if (t.length < 3) continue;
        expect(t.length).toBeLessThanOrEqual(5);
        expect(t[0] as number).toBeGreaterThanOrEqual(lo - 1e-9);
        const pct = t.map((v) => v * 100);
        const step = Math.round((pct[1] as number) - (pct[0] as number));
        expect([1, 2, 5, 10, 20, 25, 50]).toContain(step);
        for (const p of pct) {
          // A whole multiple of the step, so its label states it exactly.
          expect(Math.abs(p - Math.round(p / step) * step)).toBeLessThan(1e-9);
        }
        for (let i = 1; i < pct.length; i += 1) {
          const gap =
            (((t[i] as number) - (t[i - 1] as number)) / (1 - lo)) * px;
          expect(gap, `${lo} at ${px} px`).toBeGreaterThanOrEqual(16 - 1e-9);
        }
      }
    }
  });

  it("labels each tick with the percentage it sits on", () => {
    expect(survivalLabel(0.2 - 0.05)).toBe("15%");
    expect(survivalLabel(0.6)).toBe("60%");
    expect(survivalLabel(0)).toBe("0%");
    expect(survivalLabel(0.3625)).toBe("36.25%");
  });
});

describe("km layout at short heights", () => {
  it("keeps the risk table inside the element, or leaves it out", () => {
    // Before the fix the panel kept 40 px and the rows ran on past the
    // bottom: in an 800 px element below 160 px with 2 strata, 180 px with
    // 4 and 240 px with 8.
    for (const fontSize of [12, 16]) {
      const s = textSizes({ fontSize });
      for (let h = 60; h <= 400; h += 5) {
        for (let n = 1; n <= 12; n += 1) {
          const l = layoutKm(780, h, n, { showRiskTable: true }, true, 40, s);
          // The panel gives up its least height only when the axis has no
          // labels left to drop.
          if (l.xTicks) expect(l.plotH).toBeGreaterThanOrEqual(40);
          if (l.table === false) continue;
          expect(l.xTicks && l.xTitle).toBe(true);
          // The font box of the last name ends 0.61 em under the middle of
          // its row.
          const bottom =
            l.riskTop + (n - 1) * l.riskRowH + (0.35 + 0.26) * s.label;
          expect(bottom, `${h} px, ${n} strata`).toBeLessThanOrEqual(h);
        }
      }
    }
  });

  it("drops the table heading first, then the table", () => {
    // The plot box of an 800 x 170 px element: two rows fit under the panel
    // without the heading.
    const bare = layoutKm(780, 150, 2, { showRiskTable: true });
    expect(bare.table).toBe(true);
    expect(bare.tableHeading).toBe(false);
    // At 120 px they do not, and the gutter for the names goes too.
    const none = layoutKm(780, 120, 2, { showRiskTable: true }, true, 120);
    expect(none.table).toBe(false);
    expect(none.left).toBe(58);
    expect(none.plotH).toBeGreaterThanOrEqual(40);
    const full = layoutKm(780, 500, 2, { showRiskTable: true });
    expect(full.table && full.tableHeading).toBe(true);
  });

  it("gives the legend the height the table and the curves leave it", () => {
    // Eight strata with long names, laid out by the shared legend renderer.
    const items = Array.from({ length: 8 }, (_, i) => ({
      key: `s${i}`,
      label: `stratum ${i} with a long name here`,
      color: "#000000",
    }));
    const top: KmLegendFit = {
      position: "top",
      fit: (w, h) =>
        layoutLegend({
          items,
          position: "top",
          shape: "line",
          maxWidth: w,
          maxHeight: h,
          theme: defaultTheme,
        }),
    };
    const lay = (h: number, legend?: KmLegendFit) =>
      layoutKm(
        780,
        h,
        8,
        { showRiskTable: true },
        true,
        0,
        undefined,
        0,
        0,
        legend,
      );
    for (const h of [160, 200, 280, 300, 500]) {
      const off = lay(h);
      const on = lay(h, top);
      // The table, and the axis over it, stay as they are with no legend.
      expect([on.table, on.tableHeading, on.axisY, on.riskRowH]).toEqual([
        off.table,
        off.tableHeading,
        off.axisY,
        off.riskRowH,
      ]);
      // The panel keeps 40 px and two thirds of its height.
      expect(on.plotH).toBeGreaterThanOrEqual(
        Math.max(40, (2 / 3) * off.plotH) - 1e-9,
      );
      const l = on.legend;
      if (l) {
        expect(l.position).toBe("top");
        expect(l.x).toBe(on.left);
        expect(l.x + l.width).toBeLessThanOrEqual(780 - on.right);
        // The legend ends above the top half of the "100%" label, centred
        // on the top of the panel, and takes at most a fifth of the height.
        const label = textSizes(defaultTheme).label;
        expect(l.y + l.height).toBeLessThanOrEqual(
          on.top - (1.08 - 0.35) * label,
        );
        expect(l.height).toBeLessThanOrEqual(0.2 * h);
      }
    }
    // At 280 px there is room for a legend; at 260 px the table keeps its
    // rows and there is no room left for one.
    expect(lay(280, top).legend).not.toBeNull();
    const short = lay(260, top);
    expect(short.table).toBe(true);
    expect(short.legend).toBeNull();
    // No legend, no band: the panel starts where it did.
    const plain = layoutKm(780, 500, 2, { showRiskTable: true });
    expect(plain.legend).toBeNull();
    expect(plain.top).toBe(14);
  });
});

describe("km legend at the bottom and the right", () => {
  const items = ["low risk", "intermediate risk", "high risk"].map((g) => ({
    key: g,
    label: g,
    color: "#000000",
  }));
  const fit = (position: "top" | "bottom" | "right"): KmLegendFit => ({
    position,
    fit: (w, h) =>
      layoutLegend({
        items,
        position,
        title: "Risk",
        shape: "line",
        maxWidth: w,
        maxHeight: h,
        theme: defaultTheme,
      }),
  });
  const lay = (w: number, legend?: KmLegendFit) =>
    layoutKm(
      w,
      400,
      3,
      { showRiskTable: true },
      true,
      0,
      undefined,
      0,
      0,
      legend,
    );

  it("puts a legend at the bottom under the table, and moves the panel up for it", () => {
    const off = lay(600);
    const on = lay(600, fit("bottom"));
    const l = on.legend;
    expect(l?.position).toBe("bottom");
    if (!l) return;
    expect(on.top).toBe(off.top);
    expect(on.table).toBe(true);
    expect(on.axisY).toBeLessThan(off.axisY);
    // The last row of the table ends above the legend, which ends at the
    // bottom of the plot box.
    expect(on.riskTop + 2.5 * on.riskRowH).toBeLessThanOrEqual(l.y);
    expect(l.y + l.height).toBe(400);
    expect(l.x).toBe(on.left);
    expect(on.plotH).toBeGreaterThanOrEqual((2 / 3) * off.plotH - 1e-9);
  });

  it("puts a legend at the right in a gutter beside the panel and the table", () => {
    const off = lay(600);
    const on = lay(600, fit("right"));
    const l = on.legend;
    expect(l?.position).toBe("right");
    if (!l) return;
    expect(on.right - off.right).toBe(12 + l.width);
    expect(l.x + l.width).toBe(600);
    expect(l.width).toBeLessThanOrEqual(0.3 * 600);
    // It starts level with the panel and leaves the height as it is.
    expect(l.y).toBe(on.top);
    expect([on.top, on.axisY, on.table]).toEqual([
      off.top,
      off.axisY,
      off.table,
    ]);
  });

  it("leaves a legend out when not one entry fits", () => {
    expect(lay(60, fit("right")).legend).toBeNull();
    expect(lay(60, fit("right")).right).toBe(lay(60).right);
  });
});

describe("km time labels on a narrow axis", () => {
  // Times 0 to 1000 by 50 on a 304 px axis: 15.2 px from one to the next.
  const xs = Array.from({ length: 21 }, (_, i) => i * 15.2);

  it("keeps a column when it clears the last one kept", () => {
    // Before the fix every one of the 19 px labels was drawn.
    expect(
      thinColumns(
        xs,
        xs.map(() => 19),
      ),
    ).toEqual(Array.from({ length: 11 }, (_, i) => 2 * i));
    // Days 0, 7, 30, 90, 180, 365 and 730 at 0.8 px a day: only 7 is too
    // close to a neighbour. One stride for the whole axis kept 0, 30, 180
    // and 730.
    const days = [0, 7, 30, 90, 180, 365, 730];
    expect(
      thinColumns(
        days.map((d) => d * 0.8),
        days.map(() => 15),
      ),
    ).toEqual([0, 2, 3, 4, 5, 6]);
    expect(thinColumns([0, 100], [10, 10])).toEqual([0, 1]);
    // Two labels that cannot both fit: the first alone.
    expect(thinColumns([0, 5], [10, 10])).toEqual([0]);
    expect(thinColumns([], [])).toEqual([]);
  });

  it("keeps an even grid round", () => {
    // Three steps would clear 36 px labels, but 0, 150, 300 is not a round
    // grid: four steps give 0, 200, 400.
    expect(
      thinColumns(
        xs,
        xs.map(() => 36),
      ),
    ).toEqual([0, 4, 8, 12, 16, 20]);
    expect(
      thinColumns(
        xs,
        xs.map(() => 66),
      ),
    ).toEqual([0, 5, 10, 15, 20]);
  });

  it("keeps the last column where one before it can give way", () => {
    // 60 and 75 are too close, and 60 gives way to the last time.
    expect(thinColumns([0, 30, 60, 75], [20, 20, 20, 20])).toEqual([0, 1, 3]);
    // The first column never gives way.
    expect(thinColumns([0, 10], [20, 20])).toEqual([0]);
  });
});

describe("km risk count text", () => {
  it("prints a count as it is and a missing one as NA", () => {
    expect(riskCountText(12)).toBe("12");
    expect(riskCountText(0)).toBe("0");
    expect(riskCountText(null)).toBe("NA");
    expect(riskCountText(Number.NaN)).toBe("NA");
    expect(riskCountText(undefined)).toBe("NA");
  });
});

describe("km p label corner", () => {
  const box: KmBox = { x0: 10, y0: 10, x1: 30, y1: 20 };

  it("measures the part of a segment in a box", () => {
    expect(segmentLengthIn(0, 15, 40, 15, box)).toBeCloseTo(20, 10);
    expect(segmentLengthIn(20, 0, 20, 40, box)).toBeCloseTo(10, 10);
    expect(segmentLengthIn(15, 12, 25, 12, box)).toBeCloseTo(10, 10);
    expect(segmentLengthIn(0, 0, 40, 0, box)).toBe(0);
    expect(segmentLengthIn(0, 30, 40, 30, box)).toBe(0);
    // A diagonal through the box from corner to corner.
    expect(segmentLengthIn(0, 5, 40, 25, box)).toBeCloseTo(Math.hypot(20, 10));
  });

  it("measures the part of a polygon in a box", () => {
    const square = [0, 0, 40, 0, 40, 40, 0, 40];
    expect(polygonAreaIn(square, box)).toBeCloseTo(200, 10);
    expect(polygonAreaIn([0, 0, 5, 0, 5, 5, 0, 5], box)).toBe(0);
    // Half the box, under the line y = 15.
    expect(polygonAreaIn([0, 15, 40, 15, 40, 40, 0, 40], box)).toBeCloseTo(
      100,
      10,
    );
    // A step band, as the plot draws one: wide, then narrow.
    const band = [0, 12, 20, 12, 20, 16, 40, 16, 40, 18, 20, 18, 20, 18, 0, 18];
    expect(polygonAreaIn(band, box)).toBeCloseTo(10 * 6 + 10 * 2, 10);
  });

  /** The four boxes of a 400 x 300 panel, 60 x 14 px each. */
  function corners(): Record<KmCorner, KmBox> {
    const w = 60;
    const h = 14;
    return {
      "top-left": { x0: 10, y0: 10, x1: 10 + w, y1: 10 + h },
      "top-right": { x0: 330, y0: 10, x1: 330 + w, y1: 10 + h },
      "bottom-left": { x0: 10, y0: 276, x1: 10 + w, y1: 276 + h },
      "bottom-right": { x0: 330, y0: 276, x1: 330 + w, y1: 276 + h },
    };
  }
  /** A step curve in px through the given (x, y) points. */
  function steps(points: [number, number][]): number[] {
    const out: number[] = [];
    points.forEach(([x, y], i) => {
      if (i > 0) out.push(x, (points[i - 1] as [number, number])[1]);
      out.push(x, y);
    });
    return out;
  }

  it("keeps the bottom left when nothing, or the same, is in each corner", () => {
    expect(KM_CORNERS[0]).toBe("bottom-left");
    expect(defaultKmOptions.pLabelPosition).toBe("auto");
    expect(quietCorner(corners(), [])).toBe("bottom-left");
    expect(quietCorner(corners(), [[0, 150, 400, 150]])).toBe("bottom-left");
  });

  it("goes to the top right when the curves fall to 0%", () => {
    // From 100% at the top left, down to 0% by the middle of the panel,
    // then along the axis to the right edge.
    const curve = steps([
      [0, 0],
      [20, 60],
      [60, 160],
      [120, 250],
      [200, 300],
      [400, 300],
    ]);
    const band = [
      ...steps([
        [0, 0],
        [20, 30],
        [60, 120],
        [120, 220],
        [200, 290],
        [400, 290],
      ]),
      400,
      300,
      0,
      300,
    ];
    expect(quietCorner(corners(), [curve], [band])).toBe("top-right");
  });

  it("stays at the bottom left when the curves stay high", () => {
    const curve = steps([
      [0, 0],
      [40, 15],
      [120, 40],
      [260, 60],
      [400, 60],
    ]);
    expect(quietCorner(corners(), [curve])).toBe("bottom-left");
  });

  it("counts a band under a corner for less than a curve through it", () => {
    // Two curves cross both top corners, so the race is at the bottom.
    const top = [
      [0, 15, 400, 15],
      [0, 19, 400, 19],
    ];
    // A band fills the bottom left box: 0.25 x its 60 px width = 15.
    const band = [0, 260, 100, 260, 100, 300, 0, 300];
    // A curve crosses the bottom right box: 60.
    const right = [320, 283, 400, 283];
    expect(quietCorner(corners(), [...top, right], [band])).toBe("bottom-left");
    // With a curve across the bottom left too, that corner costs 75.
    const left = [0, 283, 100, 283];
    expect(quietCorner(corners(), [...top, right, left], [band])).toBe(
      "bottom-right",
    );
  });
});
