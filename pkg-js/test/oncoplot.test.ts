import { describe, it, expect } from "vitest";
import {
  burdenAxis,
  burdenPanelHeight,
  burdenTitleY,
  burdenZeroFits,
  cellCap,
  classKey,
  colorDistance,
  columnMax,
  defaultClassColors,
  fixedClassColor,
  hitTest,
  layoutOncoplot,
  sampleLabelEvery,
  spareClassColors,
  stackLegends,
  visibleRowLabels,
} from "../src/components/oncoplot.js";
import { defaultTheme, textSizes } from "../src/core/theme.js";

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

  it("stacks several legends in the room, the first ones first", () => {
    const theme = { ...defaultTheme };
    const item = (label: string, i: number) => ({
      key: String(i),
      label,
      color: "#123456",
    });
    const classes = {
      items: ["Missense", "Truncating", "Splice"].map(item),
      position: "bottom" as const,
      shape: "square" as const,
      theme,
    };
    const strip = {
      items: ["LumA", "LumB"].map(item),
      position: "bottom" as const,
      title: "Subtype",
      theme,
    };
    // Room for both, one row each.
    const both = stackLegends([classes, strip], 600, 200, 0);
    expect(both.legends.map((l) => l.index)).toEqual([0, 1]);
    expect(both.legends[0]?.y).toBe(0);
    expect(both.legends[1]?.y).toBe(both.legends[0]?.box.height);
    expect(both.height).toBe(
      (both.legends[0]?.box.height ?? 0) + (both.legends[1]?.box.height ?? 0),
    );
    // The strip's legend starts with its title and a colon.
    expect(both.legends[1]?.box.entries[0]?.text).toBe("Subtype:");
    // Room for one row: the classes keep it and the strip is left out.
    const one = stackLegends(
      [classes, strip],
      600,
      both.legends[0]?.box.height ?? 0,
      0,
    );
    expect(one.legends.map((l) => l.index)).toEqual([0]);
    // The classes count the two levels of the strip.
    const kept = one.legends[0]?.box;
    expect(kept?.shown).toBe(3);
    expect(kept?.more).toBe(2);
    expect(kept?.entries.at(-1)?.text).toBe("+2 more");
    expect(one.height).toBe(both.legends[0]?.box.height);
    // A gap goes between two legends, not above the first.
    const gapped = stackLegends([classes, strip], 600, 200, 8);
    expect(gapped.legends[1]?.y).toBe((gapped.legends[0]?.box.height ?? 0) + 8);
    // No room, no legend.
    expect(stackLegends([classes, strip], 600, 0, 0)).toEqual({
      legends: [],
      width: 0,
      height: 0,
    });
  });

  it("counts the entries past the room of the last legend placed", () => {
    const levels = Array.from({ length: 40 }, (_, i) => ({
      key: String(i),
      label: `Level ${i}`,
      color: "#123456",
    }));
    const out = stackLegends(
      [
        {
          items: levels,
          position: "bottom",
          title: "Age",
          theme: defaultTheme,
        },
      ],
      150,
      40,
      0,
    );
    const box = out.legends[0]?.box;
    expect(box?.more).toBeGreaterThan(0);
    expect((box?.shown ?? 0) + (box?.more ?? 0)).toBe(40);
    expect(out.height).toBeLessThanOrEqual(40);
    expect(out.width).toBeLessThanOrEqual(150);
  });
});

describe("oncoplot legend room", () => {
  const size = (
    position: "top" | "bottom" | "right" | "none",
    width = 120,
    height = 45,
  ) => ({ position, width, height });

  it("keeps the room of a legend under the sample count", () => {
    const none = layoutOncoplot(
      1000,
      600,
      20,
      100,
      2,
      OPTS,
      96,
      1,
      undefined,
      0,
      size("none"),
    );
    const bottom = layoutOncoplot(
      1000,
      600,
      20,
      100,
      2,
      OPTS,
      96,
      1,
      undefined,
      0,
      size("bottom"),
    );
    // 16 px around the legend and its 45 px.
    expect(none.gridH - bottom.gridH).toBeCloseTo(16 + 45);
    expect(bottom.top).toBe(none.top);
    expect(bottom.gridW).toBe(none.gridW);
  });

  it("moves the burden bars and the grid down under a legend above", () => {
    const none = layoutOncoplot(
      1000,
      600,
      20,
      100,
      2,
      OPTS,
      96,
      1,
      undefined,
      0,
      size("none"),
    );
    const top = layoutOncoplot(
      1000,
      600,
      20,
      100,
      2,
      OPTS,
      96,
      1,
      undefined,
      0,
      size("top"),
    );
    expect(top.top - none.top).toBe(45 + 6);
    expect(top.burdenH).toBe(none.burdenH);
    expect(top.gridW).toBe(none.gridW);
  });

  it("takes the width of a legend at the right from the grid", () => {
    const none = layoutOncoplot(
      1000,
      600,
      20,
      100,
      2,
      OPTS,
      96,
      1,
      undefined,
      0,
      size("none"),
    );
    const right = layoutOncoplot(
      1000,
      600,
      20,
      100,
      2,
      OPTS,
      96,
      1,
      undefined,
      0,
      size("right"),
    );
    expect(none.gridW - right.gridW).toBe(120 + 12);
    expect(right.gridH).toBe(none.gridH);
    expect(
      right.left + right.gridW + right.freqW + 12 + 120,
    ).toBeLessThanOrEqual(1000);
  });

  it("takes no room for an empty legend, or with the legend off", () => {
    const none = layoutOncoplot(
      1000,
      600,
      20,
      100,
      2,
      OPTS,
      96,
      1,
      undefined,
      0,
      size("none"),
    );
    for (const position of ["top", "bottom", "right"] as const) {
      const empty = layoutOncoplot(
        1000,
        600,
        20,
        100,
        2,
        OPTS,
        96,
        1,
        undefined,
        0,
        size(position, 0, 0),
      );
      expect(empty).toEqual(none);
      const off = layoutOncoplot(
        1000,
        600,
        20,
        100,
        2,
        { ...OPTS, showLegend: false },
        96,
        1,
        undefined,
        0,
        size(position),
      );
      expect(off).toEqual(none);
    }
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

describe("oncoplot spare and non-coding class colours", () => {
  const FIXED = [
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
    "Silent",
    "3'UTR",
    "5'UTR",
    "Intron",
    "RNA",
    "IGR",
    "3'Flank",
    "5'Flank",
  ];

  it("measures how different two colours look", () => {
    expect(colorDistance("#0072B2", "#0072b2")).toBe(0);
    expect(colorDistance("#000000", "#ffffff")).toBeCloseTo(1, 3);
    expect(colorDistance("#0072B2", "#1f77b4")).toBeLessThan(0.05);
    expect(colorDistance("red", "#ff0000")).toBe(Number.POSITIVE_INFINITY);
  });

  it("gives every class of an unfiltered MAF a colour of its own", () => {
    // The classes of the TCGA LAML MAF, most frequent first. Silent and
    // IGR both took the Okabe-Ito blue, and IGR a blue close to it, before.
    const laml = [
      "Missense_Mutation",
      "Silent",
      "Nonsense_Mutation",
      "Splice_Site",
      "Frame_Shift_Ins",
      "Frame_Shift_Del",
      "In_Frame_Ins",
      "RNA",
      "In_Frame_Del",
      "Intron",
      "IGR",
      "5'Flank",
      "Multi-hit",
    ];
    const colours = defaultClassColors(laml);
    for (let i = 0; i < colours.length; i += 1) {
      expect(fixedClassColor(laml[i])).toBe(colours[i]);
      for (let j = i + 1; j < colours.length; j += 1) {
        expect(
          colorDistance(colours[i] as string, colours[j] as string),
        ).toBeGreaterThanOrEqual(0.08);
      }
    }
    // VEP names take the colours of the MAF names.
    expect(fixedClassColor("synonymous_variant")).toBe(
      fixedClassColor("Silent"),
    );
    expect(fixedClassColor("3_prime_UTR_variant")).toBe(
      fixedClassColor("3'UTR"),
    );
    expect(fixedClassColor("intergenic_variant")).toBe(fixedClassColor("IGR"));
    expect(fixedClassColor("upstream_gene_variant")).toBe(
      fixedClassColor("5'Flank"),
    );
  });

  it("keeps the fixed colours clear of each other", () => {
    const colours = FIXED.map((c) => fixedClassColor(c) as string);
    for (let i = 0; i < colours.length; i += 1) {
      for (let j = i + 1; j < colours.length; j += 1) {
        expect(
          colorDistance(colours[i] as string, colours[j] as string),
        ).toBeGreaterThanOrEqual(0.08);
      }
    }
  });

  it("gives other classes colours no fixed colour is close to", () => {
    // #0072B2 and #1f77b4, close to the deep deletion blue and to each
    // other, and #279e68, close to the missense green, were spares before.
    const colours = defaultClassColors([
      ...FIXED,
      "Odd",
      "Rare",
      "Other",
      "New",
    ]);
    const fixed = colours.slice(0, FIXED.length);
    const spare = colours.slice(FIXED.length);
    for (const s of spare) {
      for (const f of [...fixed, ...spare.filter((x) => x !== s)]) {
        expect(colorDistance(s, f)).toBeGreaterThanOrEqual(0.08);
      }
    }
    // Past the distinct spares, the others follow before any repeats.
    const many = spareClassColors();
    expect(new Set(many).size).toBe(many.length);
    expect(many.length).toBeGreaterThan(spare.length);
    expect(many.map((c) => c.toLowerCase())).not.toContain("#e69f00");
  });

  it("keeps maftools' Multi_Hit grey with a theme palette", () => {
    expect(
      defaultClassColors(
        ["Missense_Mutation", "Multi_Hit", "Nonsense_Mutation"],
        ["#ff00ff", "#00ffff"],
      ),
    ).toEqual(["#ff00ff", "#3A3A3A", "#00ffff"]);
  });
});

describe("oncoplot burden axis text", () => {
  it("leaves out the 0 where it would touch the first gene name", () => {
    expect(burdenZeroFits(14)).toBe(true);
    expect(burdenZeroFits(13)).toBe(true);
    expect(burdenZeroFits(12)).toBe(false);
    expect(burdenZeroFits(3)).toBe(false);
    // Larger text needs taller rows.
    expect(burdenZeroFits(12, textSizes({ fontSize: 20 }))).toBe(false);
  });

  it("puts the title between two ticks, never level with one", () => {
    // Ticks at 100 (0), 70 (5) and 40 (10), bottom first; the middle is 70.
    expect(burdenTitleY([100, 70, 40], 70)).toBe(55);
    // Two ticks: halfway between them.
    expect(burdenTitleY([100, 40], 70)).toBe(70);
    // Four ticks: the pair around the middle.
    expect(burdenTitleY([100, 80, 60, 40], 70)).toBe(70);
    expect(burdenTitleY([100], 70)).toBe(70);
    expect(burdenTitleY([], 70)).toBe(70);
  });
});

describe("oncoplot sample names", () => {
  it("labels every k-th sample by the cell width, and none when too narrow", () => {
    expect(sampleLabelEvery(20)).toBe(1);
    expect(sampleLabelEvery(15)).toBe(1);
    expect(sampleLabelEvery(7.5)).toBe(2);
    expect(sampleLabelEvery(3.75)).toBe(4);
    expect(sampleLabelEvery(3.7)).toBe(0);
    expect(sampleLabelEvery(0)).toBe(0);
  });

  it("takes the room of the names from the grid", () => {
    const opts = { ...OPTS, maxCellHeight: null };
    const without = layoutOncoplot(1000, 600, 20, 30, 1, opts);
    const withNames = layoutOncoplot(
      1000,
      600,
      20,
      30,
      1,
      opts,
      96,
      1,
      undefined,
      60,
    );
    expect(without.sampleLabelH).toBe(0);
    expect(withNames.sampleLabelH).toBe(60);
    expect(withNames.gridH).toBeCloseTo(without.gridH - 60);
    expect(withNames.cellW).toBe(without.cellW);
  });
});
