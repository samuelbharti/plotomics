import { describe, it, expect } from "vitest";
import {
  burdenAxis,
  burdenPanelHeight,
  cellCap,
  classKey,
  columnMax,
  defaultClassColors,
  fixedClassColor,
  hitTest,
  layoutOncoplot,
  visibleRowLabels,
  wrapLegend,
} from "../src/components/oncoplot.js";
import { textSizes } from "../src/core/theme.js";

const OPTS = {
  showBurden: true,
  showFrequency: true,
  showAnnotations: true,
  showLegend: true,
};

describe("oncoplot layout", () => {
  it("splits the container into grid, marginal and annotation regions", () => {
    const l = layoutOncoplot(1000, 600, 20, 100, 2, OPTS);
    expect(l.left).toBe(96);
    expect(l.freqW).toBe(96);
    expect(l.burdenH).toBeGreaterThan(0);
    // two strips plus the gap
    expect(l.annH).toBe(6 + 2 * 18);
    // grid fills what is left over
    expect(l.left + l.gridW + l.freqW).toBeLessThanOrEqual(1000);
    expect(l.cellW).toBeCloseTo(l.gridW / 100);
    expect(l.cellH).toBeCloseTo(l.gridH / 20);
  });

  it("reclaims the marginal space when those panels are hidden", () => {
    const off = {
      showBurden: false,
      showFrequency: false,
      showAnnotations: false,
      showLegend: false,
    };
    const l = layoutOncoplot(1000, 600, 20, 100, 2, off);
    expect(l.burdenH).toBe(0);
    expect(l.freqW).toBe(0);
    expect(l.annH).toBe(0);
    expect(l.top).toBe(0);
    // taller grid than the fully-decorated layout
    expect(l.gridH).toBeGreaterThan(
      layoutOncoplot(1000, 600, 20, 100, 2, OPTS).gridH,
    );
  });

  it("has no annotation band when there are no annotations", () => {
    expect(layoutOncoplot(1000, 600, 20, 100, 0, OPTS).annH).toBe(0);
  });

  it("never returns a degenerate grid for a tiny container", () => {
    const l = layoutOncoplot(10, 10, 5, 5, 3, OPTS);
    expect(l.gridW).toBeGreaterThan(0);
    expect(l.gridH).toBeGreaterThan(0);
  });
});

describe("oncoplot hit testing", () => {
  const layout = layoutOncoplot(1000, 600, 20, 100, 2, OPTS);

  it("maps a pixel inside the grid to its cell", () => {
    const hit = hitTest(
      layout.left + layout.cellW * 3.5,
      layout.top + layout.cellH * 2.5,
      layout,
      20,
      100,
    );
    expect(hit).toEqual({ row: 2, col: 3 });
  });

  it("returns null outside the grid", () => {
    expect(hitTest(0, 0, layout, 20, 100)).toBeNull();
    expect(
      hitTest(layout.left - 1, layout.top + 5, layout, 20, 100),
    ).toBeNull();
    expect(
      hitTest(layout.left + layout.gridW + 1, layout.top + 5, layout, 20, 100),
    ).toBeNull();
    expect(
      hitTest(layout.left + 5, layout.top + layout.gridH + 1, layout, 20, 100),
    ).toBeNull();
  });

  it("clamps at the far edge rather than reporting an out-of-range cell", () => {
    const hit = hitTest(
      layout.left + layout.gridW - 0.5,
      layout.top + layout.gridH - 0.5,
      layout,
      20,
      100,
    );
    expect(hit).toEqual({ row: 19, col: 99 });
  });
});

describe("oncoplot column helpers", () => {
  it("returns the max of a column", () => {
    expect(columnMax([1, 7, 3])).toBe(7);
  });

  it("floors at 1 so bar scales never divide by zero", () => {
    expect(columnMax([0, 0, 0])).toBe(1);
    expect(columnMax([])).toBe(1);
    expect(columnMax(undefined)).toBe(1);
  });

  it("labels every row when rows are tall enough, every k-th when cramped", () => {
    expect(visibleRowLabels(20, 14).size).toBe(20);
    // 1.2 px rows: every 8th row keeps a 9.6 px gap between labels.
    const thinned = visibleRowLabels(400, 1.2);
    expect(thinned.size).toBe(50);
    expect([...thinned].slice(0, 3)).toEqual([0, 8, 16]);
    expect(visibleRowLabels(10, 0).size).toBe(0);
  });

  it("wraps the legend and starts each group on a new row", () => {
    const width = (s: string) => s.length * 6;
    const items = wrapLegend(
      [
        [
          { label: "Missense", color: "#a" },
          { label: "Truncating", color: "#b" },
          { label: "Splice", color: "#c" },
        ],
        [
          { label: "Subtype:", color: null },
          { label: "LumA", color: "#d" },
        ],
      ],
      150,
      width,
    );
    // Missense (13 + 48) and Truncating (13 + 60) fit in 150; Splice wraps.
    expect(items.map((i) => i.row)).toEqual([0, 0, 1, 2, 2]);
    expect(items[0]?.x).toBe(0);
    expect(items[1]?.x).toBe(13 + 48 + 14);
    expect(items[3]?.entry.label).toBe("Subtype:");
  });

  it("caps the legend rows and ends the last row with a count of the rest", () => {
    const width = (s: string) => s.length * 6;
    const levels = Array.from({ length: 40 }, (_, i) => ({
      label: `L${i}`,
      color: "#a",
    }));
    const items = wrapLegend(
      [[{ label: "Age:", color: null }, ...levels]],
      150,
      width,
      2,
    );
    expect(Math.max(...items.map((i) => i.row))).toBe(1);
    const last = items[items.length - 1];
    const shown = items.length - 1;
    expect(last?.entry.label).toBe(`+${41 - shown} more`);
    expect(last?.entry.color).toBeNull();
    // The note fits on the row.
    expect((last?.x ?? 0) + width(last?.entry.label ?? "")).toBeLessThanOrEqual(
      150,
    );
    // Without a cap every entry is laid out.
    expect(wrapLegend([levels], 150, width)).toHaveLength(40);
  });
});

describe("oncoplot layout at other text sizes", () => {
  const huge = textSizes({ fontSize: 24 });

  it("makes the strips taller and the grid shorter for larger text", () => {
    // Without caps, so the grid takes the room the text leaves it.
    const free = { ...OPTS, maxCellWidth: null, maxCellHeight: null };
    const small = layoutOncoplot(600, 560, 6, 20, 2, free);
    const large = layoutOncoplot(600, 560, 6, 20, 2, free, 96, 2, huge);
    expect(large.annRowH).toBeGreaterThanOrEqual(huge.label + 2);
    expect(large.annH).toBeGreaterThan(small.annH);
    expect(large.gridH).toBeLessThan(small.gridH);
  });

  it("keeps the burden panel tall enough for its ticks and its title", () => {
    // The panel holds two tick label font boxes, and the title beside
    // them.
    const l = layoutOncoplot(600, 200, 6, 20, 0, OPTS, 96, 1, huge);
    const max = Math.ceil(1.08 * huge.label);
    expect(l.burdenH).toBeGreaterThanOrEqual(
      max + 0.26 * huge.label + 1.08 * huge.axisTitle + 8,
    );
  });

  it("uses the gene label width it is given", () => {
    expect(layoutOncoplot(600, 560, 6, 20, 2, OPTS, 150, 1, huge).left).toBe(
      150,
    );
  });
});

describe("oncoplot cell caps", () => {
  it("reads a cap option as a number of px, no cap, or the default", () => {
    expect(cellCap(20, 48)).toBe(20);
    expect(cellCap(null, 48)).toBe(Number.POSITIVE_INFINITY);
    expect(cellCap(Number.POSITIVE_INFINITY, 48)).toBe(
      Number.POSITIVE_INFINITY,
    );
    for (const bad of [undefined, 0, -5, Number.NaN, "20", true]) {
      expect(cellCap(bad, 48)).toBe(48);
    }
  });

  it("stops the cells of a small grid at 48 x 32 px", () => {
    const l = layoutOncoplot(1000, 600, 3, 4, 2, OPTS);
    expect(l.cellW).toBe(48);
    expect(l.cellH).toBe(32);
    expect(l.gridW).toBe(4 * 48);
    expect(l.gridH).toBe(3 * 32);
    // The height the grid leaves unused is the room the legend moves up by.
    const free = layoutOncoplot(1000, 600, 3, 4, 2, {
      ...OPTS,
      maxCellWidth: null,
      maxCellHeight: null,
    });
    expect(free.slackH).toBe(0);
    expect(l.slackH).toBeCloseTo(free.gridH - l.gridH);
    // Without caps the grid fills the room, as before.
    expect(free.gridW).toBe(1000 - 96 - 96 - 8);
    expect(free.cellW).toBeCloseTo(free.gridW / 4);
  });

  it("takes caps from the options and leaves a large grid alone", () => {
    const l = layoutOncoplot(1000, 600, 3, 4, 2, {
      ...OPTS,
      maxCellWidth: 10,
      maxCellHeight: 12,
    });
    expect([l.cellW, l.cellH]).toEqual([10, 12]);
    const big = layoutOncoplot(1000, 600, 40, 300, 2, OPTS);
    expect(big.gridW).toBe(1000 - 96 - 96 - 8);
    expect(big.cellW).toBeLessThan(48);
    expect(big.slackH).toBe(0);
  });

  it("keeps the full width when there are no samples", () => {
    const l = layoutOncoplot(1000, 600, 0, 0, 0, OPTS);
    expect(l.gridW).toBe(1000 - 96 - 96 - 8);
    expect(l.slackH).toBe(0);
  });
});

describe("oncoplot burden axis", () => {
  const sizes = textSizes({ fontSize: 12 });

  it("puts round whole ticks from 0 on whole burdens", () => {
    const a = burdenAxis(7, 72, true, sizes);
    expect(a.ticks[0]).toBe(0);
    expect(a.top).toBeGreaterThanOrEqual(7);
    expect(a.ticks[a.ticks.length - 1]).toBe(a.top);
    for (const t of a.ticks) expect(Number.isInteger(t)).toBe(true);
    // The bars run from 6 px above the grid to below the top tick label.
    expect(a.length).toBe(72 - 6 - Math.ceil(1.08 * 11 - 0.35 * 11));
    // Neighbouring labels keep their gap.
    const gap = a.length / (a.ticks.length - 1);
    expect(gap).toBeGreaterThanOrEqual(sizes.label + 5);
  });

  it("takes decimal steps for burdens below 1", () => {
    const a = burdenAxis(0.37, 72, false, sizes);
    expect(a.ticks[0]).toBe(0);
    expect(a.top).toBeGreaterThanOrEqual(0.37);
    expect(a.step).toBeLessThan(1);
  });

  it("keeps 0 and the top alone on a short panel", () => {
    const a = burdenAxis(250, 38, true, sizes);
    expect(a.ticks).toEqual([0, a.top]);
    expect(burdenPanelHeight(200, sizes)).toBeGreaterThanOrEqual(38);
  });
});

describe("oncoplot class colours", () => {
  it("reads a class name in any case, with spaces, underscores or hyphens", () => {
    expect(classKey("Missense_Mutation")).toBe("missense mutation");
    expect(classKey("  Frame-Shift  del ")).toBe("frame shift del");
    for (const name of [
      "Missense_Mutation",
      "missense mutation",
      "Missense-Mutation",
    ]) {
      expect(fixedClassColor(name)).toBe("#009E73");
    }
    expect(fixedClassColor("Frame_Shift_Del")).not.toBe(
      fixedClassColor("Frame_Shift_Ins"),
    );
    expect(fixedClassColor("Multi-hit")).toBe("#3A3A3A");
    expect(fixedClassColor("Amplification")).toBe("#B2182B");
    expect(fixedClassColor("Something else")).toBeUndefined();
    expect(fixedClassColor(null)).toBeUndefined();
  });

  it("gives a common class the same colour whatever the other classes", () => {
    const a = defaultClassColors([
      "Missense_Mutation",
      "Frame_Shift_Del",
      "Nonsense_Mutation",
    ]);
    const b = defaultClassColors([
      "Nonsense_Mutation",
      "Splice_Site",
      "Frame_Shift_Del",
      "Missense_Mutation",
    ]);
    expect(b[3]).toBe(a[0]);
    expect(b[2]).toBe(a[1]);
    expect(b[0]).toBe(a[2]);
  });

  it("gives other classes colours no common class uses", () => {
    const fixed = [
      "Missense_Mutation",
      "Nonsense_Mutation",
      "Frame_Shift_Del",
      "Frame_Shift_Ins",
      "Splice_Site",
      "In_Frame_Del",
      "In_Frame_Ins",
      "Nonstop_Mutation",
      "Translation_Start_Site",
      "Multi-hit",
      "Amplification",
      "Gain",
      "Deep_Deletion",
      "Shallow_Deletion",
      "Fusion",
    ];
    const colours = defaultClassColors([...fixed, "Odd", "Rare", null]);
    // Every class has its own colour.
    expect(new Set(colours.map((c) => c.toLowerCase())).size).toBe(
      colours.length,
    );
    // Two names of one fixed colour get two colours.
    const pair = defaultClassColors(["Frameshift", "Frame_Shift_Del"]);
    expect(pair[0]).toBe("#6A3D9A");
    expect(pair[1]).not.toBe("#6A3D9A");
  });

  it("gives a theme palette to the classes in order, Multi-hit in grey", () => {
    expect(
      defaultClassColors(
        ["Missense_Mutation", "Multi-hit", "Nonsense_Mutation"],
        ["#ff00ff", "#00ffff"],
      ),
    ).toEqual(["#ff00ff", "#3A3A3A", "#00ffff"]);
  });
});
