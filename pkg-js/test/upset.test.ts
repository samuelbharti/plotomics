import { describe, expect, it } from "vitest";
import {
  DOT_CONTRAST,
  HIGHLIGHT_DISTANCE,
  anyFaint,
  colorMode,
  colourDistance,
  cornerText,
  degreeColours,
  dotGrounds,
  dotNeedsRing,
  emptyDotBytes,
  groupThousands,
  hexBytes,
  highlightIndex,
  isMember,
  layoutUpset,
  membershipRow,
  finiteMax,
  pickColours,
  readHighlights,
  ringWidth,
  setSizeLabels,
  upsetColours,
  upsetEmphasis,
  upsetSetColours,
} from "../src/components/upset.js";
import { rgbToHex, viridis } from "../src/core/color.js";
import { contrastRatio, luminance } from "../src/core/paint.js";
import {
  OKABE_ITO,
  PALETTE_20,
  PALETTE_28,
  PALETTE_100,
  TOL_BRIGHT,
  darkTheme,
  defaultTheme,
  resolveTheme,
  textSizes,
} from "../src/core/theme.js";

describe("upset helpers", () => {
  it("takes the largest finite value", () => {
    expect(finiteMax([3, 7])).toBe(7);
    expect(finiteMax([])).toBe(0);
    expect(finiteMax([Number.NaN])).toBe(0);
  });

  it("reads a membership row out of the flattened matrix", () => {
    // Two intersections over three sets: {A,C} then {B}.
    const mem = [1, 0, 1, 0, 1, 0];
    expect(membershipRow(mem, 0, 3)).toEqual([true, false, true]);
    expect(membershipRow(mem, 1, 3)).toEqual([false, true, false]);
  });

  it("reads any value other than 0 as a member, and a missing one as not", () => {
    // Before the fix only exactly 1 drew a dot: 2, true and 0.5 drew none.
    expect(
      [2, true, 0.5, 1, -1, Number.POSITIVE_INFINITY].map(isMember),
    ).toEqual([true, true, true, true, true, true]);
    expect([0, false, null, undefined, Number.NaN].map(isMember)).toEqual([
      false,
      false,
      false,
      false,
      false,
    ]);
    expect(membershipRow([2, 0, true, null, 0.5, Number.NaN], 1, 2)).toEqual([
      true,
      false,
    ]);
    expect(membershipRow([2, 0, true, null, 0.5, Number.NaN], 2, 2)).toEqual([
      true,
      false,
    ]);
  });

  it("returns an empty row rather than throwing on a malformed matrix", () => {
    expect(membershipRow(undefined, 0, 3)).toEqual([false, false, false]);
    // Row past the end of the buffer.
    expect(membershipRow([1, 0], 5, 2)).toEqual([false, false]);
    expect(membershipRow([1, 0], -1, 2)).toEqual([false, false]);
    // A truncated final row is not read half-way.
    expect(membershipRow([1, 0, 1], 1, 2)).toEqual([false, false]);
    expect(membershipRow([1], 0, 0)).toEqual([]);
  });

  it("splits the height between bars and matrix", () => {
    const l = layoutUpset(900, 600, 5, 12, {
      barFraction: 0.5,
      showSetSizes: true,
    });
    expect(l.barH).toBeGreaterThan(0);
    expect(l.matrixH).toBeGreaterThan(0);
    expect(l.rowH).toBeCloseTo(l.matrixH / 5, 10);
    expect(l.barBaseline).toBeCloseTo(l.top + l.barH, 10);
  });

  it("clamps an extreme bar fraction so neither panel vanishes", () => {
    const tiny = layoutUpset(900, 600, 4, 8, {
      barFraction: 0.01,
      showSetSizes: true,
    });
    const huge = layoutUpset(900, 600, 4, 8, {
      barFraction: 0.99,
      showSetSizes: true,
    });
    expect(tiny.barH).toBeGreaterThan(0);
    expect(tiny.matrixH).toBeGreaterThan(0);
    expect(huge.barH).toBeGreaterThan(0);
    expect(huge.matrixH).toBeGreaterThan(0);
  });

  it("reclaims the set-size gutter when it is hidden", () => {
    const on = layoutUpset(900, 600, 4, 8, {
      barFraction: 0.5,
      showSetSizes: true,
    });
    const off = layoutUpset(900, 600, 4, 8, {
      barFraction: 0.5,
      showSetSizes: false,
    });
    expect(off.left).toBeLessThan(on.left);
    expect(off.setPanelW).toBe(0);
  });

  it("widens the name gutter for long set names", () => {
    const short = layoutUpset(
      900,
      600,
      4,
      8,
      { barFraction: 0.5, showSetSizes: true },
      30,
    );
    const long = layoutUpset(
      900,
      600,
      4,
      8,
      { barFraction: 0.5, showSetSizes: true },
      150,
    );
    expect(long.left).toBeGreaterThan(short.left);
    expect(long.nameW).toBe(160);
    expect(long.colW).toBeGreaterThan(0);
    // A name wider than the cap stops at 200 px. In a narrow widget it
    // takes 30% of the width, and then the room of the matrix that its
    // columns do not need: each keeps 14 px for a dot of radius 5.
    const huge = { barFraction: 0.5, showSetSizes: true };
    expect(layoutUpset(900, 600, 4, 8, huge, 400).nameW).toBe(200);
    const narrow = layoutUpset(400, 600, 4, 8, huge, 400);
    expect(narrow.nameW).toBeGreaterThan(120);
    expect(narrow.nameW).toBeLessThan(200);
    expect(narrow.colW).toBeGreaterThanOrEqual(14);
    // With many columns there is no room to spare.
    expect(layoutUpset(400, 600, 4, 40, huge, 400).nameW).toBe(120);
  });

  it("stays well-defined with no sets or intersections", () => {
    const l = layoutUpset(400, 300, 0, 0, {
      barFraction: 0.5,
      showSetSizes: true,
    });
    expect(l.rowH).toBeGreaterThan(0);
    expect(l.colW).toBeGreaterThan(0);
    expect(l.shown).toBe(0);
  });

  it("draws the first columns that fit when there are too many", () => {
    // Before the fix 1,500 columns took 1 px each and ran off the canvas.
    const opts = { barFraction: 0.55, showSetSizes: false };
    const l = layoutUpset(600, 400, 12, 1500, opts);
    const room = 600 - l.left - 2;
    expect(l.shown).toBe(Math.floor(room / 3));
    expect(l.shown).toBeLessThan(1500);
    expect(l.colW).toBeGreaterThanOrEqual(3);
    // Every drawn column ends inside the plot.
    expect(l.left + l.shown * l.colW).toBeLessThanOrEqual(600 - 2 + 1e-9);
    // Columns that fit are all drawn.
    const few = layoutUpset(600, 400, 4, 20, opts);
    expect(few.shown).toBe(20);
    expect(few.colW).toBeCloseTo((600 - few.left - 2) / 20, 10);
  });
});

describe("upset corner note", () => {
  it("says how many intersections are drawn when not all fit", () => {
    expect(cornerText(174, 1500, 999999)).toBe(
      `first 174 of ${(1500).toLocaleString()} intersections \u00b7 ${(999999).toLocaleString()} total`,
    );
    expect(cornerText(174, 1500, undefined)).toBe(
      `first 174 of ${(1500).toLocaleString()} intersections`,
    );
    expect(cornerText(174, 1500, 50, true)).toBe(
      `first 174 of ${(1500).toLocaleString()} \u00b7 50 total`,
    );
    expect(cornerText(20, 20, 100)).toBe("100 total");
    expect(cornerText(20, 20, null)).toBeNull();
  });

  it("prints set sizes with thousands separators", () => {
    // Before the fix a set size read "2520345".
    expect(groupThousands("2520345")).toBe((2520345).toLocaleString());
    expect(groupThousands("12345.5")).toBe(
      (12345.5).toLocaleString(undefined, { minimumFractionDigits: 1 }),
    );
    // Four digits stay as the bar axis prints them.
    for (const label of ["5000", "999", "2.5M", "1.5k", "3e+9", "NA", "-12"]) {
      expect(groupThousands(label)).toBe(label);
    }
    // Unless four digits are asked for, as next to a longer set size.
    expect(groupThousands("1000", 4)).toBe("1,000");
    expect(groupThousands("999", 4)).toBe("999");
  });
});

describe("upset set size labels", () => {
  it("prints large set sizes in full, with thousands separators", () => {
    // Before the fix, beside an axis in thousands, 33455 read "33.455k",
    // which reads as a thousands separator in many languages.
    expect(setSizeLabels([999, 1000, 9999, 33455, 1234567])).toEqual([
      "999",
      "1,000",
      "9,999",
      "33,455",
      "1,234,567",
    ]);
    expect(setSizeLabels([33455, 9812, 5880])).toEqual([
      "33,455",
      "9,812",
      "5,880",
    ]);
  });

  it("keeps sizes below 10,000 as the axis prints its ticks", () => {
    expect(setSizeLabels([999, 1000, 9999])).toEqual(["999", "1000", "9999"]);
  });

  it("never prints a set size in thousands or millions", () => {
    // Before the fix these read "2.40M" and "1.95M".
    expect(setSizeLabels([2400000, 1950000])).toEqual([
      "2,400,000",
      "1,950,000",
    ]);
    for (const sizes of [
      [33455, 30814],
      [1e6, 2e6, 3e6],
      [5000, 3000, 2000, 1000],
    ]) {
      for (const label of setSizeLabels(sizes)) {
        expect(label).not.toMatch(/[kM]$/);
      }
    }
  });

  it("keeps a fraction exact and reads a missing size NA", () => {
    expect(setSizeLabels([2.5, 4])).toEqual(["2.5", "4.0"]);
    expect(setSizeLabels([12345.5, Number.NaN, 7])).toEqual([
      "12,345.5",
      "NA",
      "7.0",
    ]);
  });
});

describe("upset dot rings", () => {
  const themes = [
    ["light", defaultTheme],
    ["dark", darkTheme],
  ] as const;
  const bytes = (c: string) => hexBytes(c) as [number, number, number];
  const names = (n: number) => Array.from({ length: n }, (_, k) => `S${k}`);

  it("finds the band between the row and the grid colour", () => {
    expect(dotGrounds([255, 255, 255], [229, 231, 235])).toEqual([
      [255, 255, 255],
      [239, 241, 243],
      [229, 231, 235],
    ]);
    expect(dotGrounds([255, 255, 255], null)).toEqual([[255, 255, 255]]);
  });

  for (const n of [30, 60]) {
    for (const [name, theme] of themes) {
      it(`rings all ${n} set colours in one colour that reads on the ${name} rows`, () => {
        const grounds = dotGrounds(bytes(theme.background), bytes(theme.grid));
        const fills = upsetSetColours(names(n), theme.categorical).map(bytes);
        // Some colours of the 100-colour palette are too pale, or on a
        // dark background too dark, to read alone, so every filled dot
        // takes the ring.
        const faint = fills.filter((c) => dotNeedsRing(c, grounds)).length;
        expect(faint).toBeGreaterThan(0);
        expect(faint).toBeLessThan(n);
        expect(anyFaint(fills, grounds)).toBe(true);
        // The ring takes the bar colour, the theme axis colour by default,
        // which reads on every row.
        const ring = bytes(theme.axis);
        for (const ground of grounds) {
          expect(contrastRatio(ring, ground)).toBeGreaterThanOrEqual(
            DOT_CONTRAST,
          );
        }
      });
    }
  }

  it("rings every coloured dot of a plot or none of them", () => {
    const light = dotGrounds(
      bytes(defaultTheme.background),
      bytes(defaultTheme.grid),
    );
    // Red, cyan and yellow of the six default colours are pale on white,
    // so all six take the ring.
    const six = upsetSetColours(names(6), defaultTheme.categorical).map(bytes);
    expect(six.filter((c) => dotNeedsRing(c, light))).toHaveLength(3);
    expect(anyFaint(six, light)).toBe(true);
    const strong = ["#4477aa", "#aa3377", "#228833"].map(bytes);
    expect(anyFaint(strong, light)).toBe(false);
    expect(anyFaint([], light)).toBe(false);
  });

  for (const n of [35, 60]) {
    it(`edges every coloured bar of ${n} sets on the dark background`, () => {
      const page = bytes(darkTheme.background);
      const fills = upsetSetColours(names(n), darkTheme.categorical).map(bytes);
      // Dark colours of the 100-colour palette sink into the background.
      const faint = fills.filter((c) => dotNeedsRing(c, [page])).length;
      expect(faint).toBeGreaterThan(0);
      expect(anyFaint(fills, [page])).toBe(true);
      // The edge takes the bar colour, the theme axis colour by default.
      expect(contrastRatio(bytes(darkTheme.axis), page)).toBeGreaterThanOrEqual(
        DOT_CONTRAST,
      );
    });
  }

  it("leaves the bars of the six default colours plain on the dark background", () => {
    const page = bytes(darkTheme.background);
    const six = upsetSetColours(names(6), darkTheme.categorical).map(bytes);
    expect(anyFaint(six, [page])).toBe(false);
  });

  it("rings the pale colours and leaves the strong ones plain", () => {
    const light = dotGrounds([255, 255, 255], bytes(defaultTheme.grid));
    // Lavender, pale teal and pink from the 100-colour palette.
    for (const pale of ["#bcb7ff", "#a2c8c8", "#e3afaf"]) {
      expect(dotNeedsRing(bytes(pale), light)).toBe(true);
    }
    for (const strong of ["#4477aa", "#aa3377", "#d70000", "#028800"]) {
      expect(dotNeedsRing(bytes(strong), light)).toBe(false);
    }
    const dark = dotGrounds(bytes(darkTheme.background), bytes(darkTheme.grid));
    expect(dotNeedsRing(bytes("#390000"), dark)).toBe(true);
    expect(dotNeedsRing(bytes("#ccbb44"), dark)).toBe(false);
  });

  it("keeps the ring inside the dot, 1 px to 1.5 px wide", () => {
    expect(ringWidth(5)).toBe(1.5);
    expect(ringWidth(3)).toBe(1);
    expect(ringWidth(1)).toBe(1);
    expect(ringWidth(4)).toBeCloseTo(4 / 3, 9);
  });
});

describe("upset layout at other text sizes", () => {
  const big = textSizes({ fontSize: 16 });
  const opts = { barFraction: 0.55, showSetSizes: true };

  it("draws the names and counts at the label size when the rows hold it", () => {
    expect(layoutUpset(700, 520, 4, 8, opts, 100, 20, big).rowText).toBe(
      big.label,
    );
  });

  it("shrinks the names and counts to rows shorter than the label size", () => {
    // Past the floor of the bars, the rows are too short for the label
    // size.
    const cases = [
      [40, 16],
      [50, 12],
      [60, 16],
    ] as const;
    for (const [n, fontSize] of cases) {
      const s = textSizes({ fontSize });
      const l = layoutUpset(700, 520, n, 30, opts, 100, 20, s);
      expect(l.rowText).toBeLessThan(s.label);
      expect(l.rowText).toBeLessThanOrEqual(0.9 * l.rowH);
    }
  });

  it("narrows the name and count columns with the text", () => {
    const few = layoutUpset(700, 520, 4, 8, opts, 120, 30, big);
    const many = layoutUpset(700, 520, 30, 8, opts, 120, 30, big);
    expect(many.nameW).toBeLessThan(few.nameW);
    expect(many.left).toBeLessThan(few.left);
  });

  it("widens the set-size panel for its title at a large size", () => {
    // "set size" at 26 px is about 86 px wide.
    const s = textSizes({ fontSize: 24 });
    expect(
      layoutUpset(700, 520, 4, 8, opts, 48, 24, s).setPanelW,
    ).toBeGreaterThanOrEqual(86);
  });

  it("leaves room above the bars for the total at a large size", () => {
    // The total's baseline is 2 px under the top of the bars.
    const s = textSizes({ fontSize: 24 });
    const l = layoutUpset(700, 520, 4, 8, opts, 48, 24, s);
    expect(l.top + 2).toBeGreaterThanOrEqual(1.08 * s.label);
  });
});

describe("upset matrix with many sets", () => {
  const opts = { barFraction: 0.55, showSetSizes: true };

  it("keeps the bar share for a few sets", () => {
    const l = layoutUpset(1000, 520, 6, 40, opts);
    expect(l.barH / (l.barH + l.matrixH)).toBeCloseTo(0.55, 10);
    expect(l.rowText).toBe(textSizes(defaultTheme).label);
  });

  it("gives the matrix the height for set names of 10 px or more at 30 sets", () => {
    // A widget 520 px tall has a plot box 500 px tall with the default
    // padding. Before the change its rows were 7.2 px and its names 6.4 px.
    const s = textSizes({ fontSize: 12 });
    const l = layoutUpset(980, 500, 30, 3000, opts);
    expect(l.rowText).toBeGreaterThanOrEqual(10);
    expect(l.rowText).toBeLessThanOrEqual(s.label);
    // The bars keep a quarter of the height.
    const avail = l.barH + l.matrixH;
    expect(l.barH).toBeCloseTo(0.25 * avail, 10);
    expect(l.rowH).toBeCloseTo(l.matrixH / 30, 10);
  });

  it("takes only the height the names need at the label size", () => {
    // 20 sets need 20 rows of 14.5 px; the bars keep the rest, more than
    // the floor and less than the bar fraction.
    const s = textSizes(defaultTheme);
    const l = layoutUpset(1000, 520, 20, 300, opts);
    const avail = l.barH + l.matrixH;
    expect(l.rowText).toBe(s.label);
    expect(l.matrixH).toBeCloseTo(20 * 14.5, 6);
    expect(l.barH).toBeGreaterThan(0.25 * avail);
    expect(l.barH).toBeLessThan(0.55 * avail);
  });

  it("never gives the bars more than the bar fraction", () => {
    const low = { barFraction: 0.2, showSetSizes: true };
    const l = layoutUpset(1000, 520, 40, 300, low);
    expect(l.barH / (l.barH + l.matrixH)).toBeCloseTo(0.2, 10);
  });
});

describe("upset total beside the top tick", () => {
  const opts = { barFraction: 0.55, showSetSizes: true };

  it("keeps the bars where they are when the total fits beside the axis", () => {
    const plain = layoutUpset(900, 520, 6, 30, opts, 120, 30);
    const withTotal = layoutUpset(
      900,
      520,
      6,
      30,
      opts,
      120,
      30,
      undefined,
      70,
    );
    expect(withTotal).toEqual(plain);
    expect(withTotal.totalY).toBe(withTotal.top + 2);
  });

  it("gives a total wider than the bar panel a line of its own", () => {
    // At 300 px wide and fontSize 16, "20,000 total" is about 85 px wide,
    // more than the bars leave it. Before the fix it was drawn on the line
    // of the top tick label and ran into it.
    for (const fontSize of [16, 20]) {
      const s = textSizes({ fontSize });
      const plain = layoutUpset(300, 312, 6, 30, opts, 200, 30, s);
      const l = layoutUpset(300, 312, 6, 30, opts, 200, 30, s, 7 * s.label);
      expect(300 - 2 - 7 * s.label).toBeLessThan(l.left - 8);
      // The line of the total ends 0.3 of a label under its baseline; the
      // line of the top tick label starts 1.08 of a label above its
      // baseline, which is 0.35 of a label under its tick, 6 px under the
      // top of the bars.
      expect(l.totalY + 0.3 * s.label).toBeLessThanOrEqual(
        l.top + 6 + 0.35 * s.label - 1.08 * s.label,
      );
      expect(l.totalY - 1.08 * s.label).toBeGreaterThanOrEqual(0);
      expect(l.top).toBeGreaterThan(plain.top);
      expect(l.barBaseline).toBeCloseTo(l.top + l.barH, 10);
    }
  });
});

describe("upset hover emphasis", () => {
  // Three intersections over three sets: {A, C}, {B}, {A, B}.
  const mem = [1, 0, 1, 0, 1, 0, 1, 1, 0];

  it("keeps a hovered column and the sets it belongs to", () => {
    const keep = upsetEmphasis({ kind: "column", index: 0 }, mem, 3, 3);
    expect(keep.columns).toEqual([true, false, false]);
    expect(keep.sets).toEqual([true, false, true]);
  });

  it("keeps a hovered set and every drawn column that holds it", () => {
    expect(upsetEmphasis({ kind: "set", index: 0 }, mem, 3, 3)).toEqual({
      columns: [true, false, true],
      sets: [true, false, false],
    });
    // Only the first two columns are drawn.
    expect(upsetEmphasis({ kind: "set", index: 1 }, mem, 3, 2).columns).toEqual(
      [false, true],
    );
  });

  it("keeps nothing for a column or set that is not drawn", () => {
    for (const hover of [
      { kind: "column", index: 2 },
      { kind: "column", index: -1 },
      { kind: "set", index: 3 },
    ] as const) {
      const keep = upsetEmphasis(hover, mem, 3, 2);
      expect(keep.columns.some(Boolean), JSON.stringify(hover)).toBe(false);
      expect(keep.sets.some(Boolean), JSON.stringify(hover)).toBe(false);
    }
  });

  it("gives the empty dots a grey a fifth of the way from grid to muted", () => {
    expect(emptyDotBytes([229, 231, 235], [107, 114, 128])).toEqual([
      205, 208, 214,
    ]);
    expect(emptyDotBytes([0, 0, 0], [100, 50, 255])).toEqual([20, 10, 51]);
  });
});

/** `n` set names. */
const setNames = (n: number) =>
  Array.from({ length: n }, (_, k) => `SET_${k + 1}`);

describe("upset colours by set", () => {
  const palette = resolveTheme({}).categorical;

  it("gives the sets the colours of the palette in their order", () => {
    expect(upsetSetColours(["A", "B", "C"], palette)).toEqual(
      TOL_BRIGHT.slice(0, 3),
    );
    // A palette set in the theme is used as given, repeating past its end.
    expect(upsetSetColours(["A", "B", "C"], ["#111111", "#222222"])).toEqual([
      "#111111",
      "#222222",
      "#111111",
    ]);
  });

  it("follows the palette ladder at 6, 20, 28 and more sets", () => {
    // Paul Tol's six hues up to 6 sets, its grey kept for missing values;
    // then the 20, 28 and 100 colour palettes.
    expect(upsetSetColours(setNames(6), palette)).toEqual(
      TOL_BRIGHT.slice(0, 6),
    );
    expect(upsetSetColours(setNames(7), palette)).toEqual(
      PALETTE_20.slice(0, 7),
    );
    expect(upsetSetColours(setNames(20), palette)).toEqual(PALETTE_20);
    expect(upsetSetColours(setNames(21), palette)).toEqual(
      PALETTE_28.slice(0, 21),
    );
    expect(upsetSetColours(setNames(28), palette)).toEqual(PALETTE_28);
    expect(upsetSetColours(setNames(29), palette)).toEqual(
      PALETTE_100.slice(0, 29),
    );
    const many = upsetSetColours(setNames(120), palette);
    expect(many.slice(0, 100)).toEqual(PALETTE_100);
    expect(new Set(many.slice(0, 100)).size).toBe(100);
    expect(many[100]).toBe(PALETTE_100[0]);
    // Okabe-Ito climbs the same ladder past its 8 colours.
    expect(upsetSetColours(setNames(8), OKABE_ITO)).toEqual(OKABE_ITO);
    expect(upsetSetColours(setNames(9), OKABE_ITO)).toEqual(
      PALETTE_20.slice(0, 9),
    );
  });

  it("puts setColors over the palette by name, and only by name", () => {
    expect(
      upsetSetColours(["A", "B", null, "D", "toString"], palette, {
        B: "#123456",
        D: " ",
        nope: "#000000",
      }),
    ).toEqual([
      TOL_BRIGHT[0],
      "#123456",
      TOL_BRIGHT[2],
      TOL_BRIGHT[3],
      TOL_BRIGHT[4],
    ]);
    expect(upsetSetColours(["A"], palette, null)).toEqual([TOL_BRIGHT[0]]);
  });
});

describe("upset colours by degree", () => {
  const hexOf = (t: number) => rgbToHex(viridis(t));

  it("spreads the numbers of sets over the ramp, light to dark", () => {
    const c = degreeColours([2, 1, 5, 1]);
    expect([...c.keys()]).toEqual([1, 2, 5]);
    expect(c.get(1)).toBe(hexOf(0.75));
    expect(c.get(2)).toBe(hexOf(0.75 - 0.75 * 0.25));
    expect(c.get(5)).toBe(hexOf(0));
    const lum = [1, 2, 5].map((d) =>
      luminance(hexBytes(c.get(d) as string) ?? []),
    );
    expect(lum[0]).toBeGreaterThan(lum[1] as number);
    expect(lum[1]).toBeGreaterThan(lum[2] as number);
  });

  it("runs dark to light on a dark background", () => {
    const c = degreeColours([1, 2, 3], true);
    expect(c.get(1)).toBe(hexOf(0.2));
    expect(c.get(3)).toBe(hexOf(1));
    const lum = [1, 2, 3].map((d) =>
      luminance(hexBytes(c.get(d) as string) ?? []),
    );
    expect(lum[0]).toBeLessThan(lum[1] as number);
    expect(lum[1]).toBeLessThan(lum[2] as number);
  });

  it("gives one number of sets the middle of the ramp, and none no colour", () => {
    expect(degreeColours([3, 3]).get(3)).toBe(hexOf(0.375));
    expect(degreeColours([]).size).toBe(0);
    expect(degreeColours([Number.NaN]).size).toBe(0);
  });
});

describe("upset colour plan", () => {
  // {A}, {A, B}, {B, C}, {C}, and {} with no set.
  const names = ["A", "B", "C"];
  const mem = [1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 0, 0, 0];
  const base = {
    names,
    membership: mem,
    shown: 5,
    palette: TOL_BRIGHT,
    bar: "#374151",
  };
  const [blue, red, green, yellow] = TOL_BRIGHT as string[];

  it("colours the set rows and the bars of one set by set", () => {
    const c = upsetColours({ ...base, colorBy: "set" });
    expect(c.rows).toEqual([blue, red, green]);
    expect(c.bars).toEqual([blue, null, null, green, null]);
    expect(c.marked).toEqual([null, null, null, null, null]);
    expect(c.degrees).toEqual([]);
  });

  it("colours the bars by the number of sets they join", () => {
    const c = upsetColours({ ...base, colorBy: "degree" });
    const ramp = degreeColours([1, 2]);
    expect(c.rows).toEqual([null, null, null]);
    expect(c.bars).toEqual([
      ramp.get(1),
      ramp.get(2),
      ramp.get(2),
      ramp.get(1),
      null,
    ]);
    expect(c.degrees).toEqual([...ramp]);
    // Only the drawn columns count.
    expect(
      upsetColours({ ...base, colorBy: "degree", shown: 1 }).degrees,
    ).toEqual([[1, degreeColours([1]).get(1)]]);
  });

  it("leaves every mark in the bar colour with none", () => {
    const c = upsetColours({
      ...base,
      colorBy: "none",
      setColors: { A: "#ff0000" },
    });
    expect(c.rows).toEqual([null, null, null]);
    expect(c.bars).toEqual([null, null, null, null, null]);
  });

  it("puts a highlight over every mode, the later entry for an intersection first", () => {
    const highlights = readHighlights([
      { sets: ["A"], color: "#000000" },
      { sets: "A", color: "#ff8800" },
      { sets: ["C", "B"], color: "#00ff00" },
    ]);
    for (const colorBy of ["set", "degree", "none"] as const) {
      const c = upsetColours({ ...base, colorBy, highlights });
      expect(c.bars[0], colorBy).toBe("#ff8800");
      expect(c.marked[0], colorBy).toBe("#ff8800");
      expect(c.bars[2], colorBy).toBe("#00ff00");
      expect(c.marked[2], colorBy).toBe("#00ff00");
      expect(c.marked[1], colorBy).toBeNull();
    }
    // The set rows keep their colours.
    expect(upsetColours({ ...base, colorBy: "set", highlights }).rows).toEqual([
      blue,
      red,
      green,
    ]);
  });

  it("picks the first palette colour the plot does not use for a highlight with none", () => {
    const highlights = readHighlights([["A", "B"]]);
    // By set: the sets take blue, red and green, so the highlight yellow.
    expect(
      upsetColours({ ...base, colorBy: "set", highlights }).marked[1],
    ).toBe(yellow);
    // With no set colours: the first palette colour, blue.
    expect(
      upsetColours({ ...base, colorBy: "none", highlights }).marked[1],
    ).toBe(blue);
    // Two highlights take two colours, each far from the other.
    const two = upsetColours({
      ...base,
      colorBy: "set",
      highlights: readHighlights([
        ["A", "B"],
        ["B", "C"],
      ]),
    });
    expect(two.marked[1]).toBe(yellow);
    expect(two.marked[2]).toBe(TOL_BRIGHT[4]);
  });

  it("keeps a highlight with no colour away from the degree ramp and the bar", () => {
    // Four numbers of sets put a blue on the ramp next to the palette blue.
    const four = ["A", "B", "C", "D"];
    const mem4 = [1, 0, 0, 0, 1, 1, 0, 0, 1, 1, 1, 0, 1, 1, 1, 1];
    const c = upsetColours({
      colorBy: "degree",
      names: four,
      membership: mem4,
      shown: 4,
      palette: TOL_BRIGHT,
      bar: "#374151",
      highlights: readHighlights([["A", "B"]]),
    });
    const picked = c.marked[1] as string;
    expect(picked).not.toBe(blue);
    const used = [...c.degrees.map((d) => d[1]), "#374151"];
    for (const u of used) {
      expect(
        colourDistance(hexBytes(picked) ?? [], hexBytes(u) ?? []),
        u,
      ).toBeGreaterThanOrEqual(HIGHLIGHT_DISTANCE);
    }
  });

  it("gives a highlight its colour whether its column is drawn or not", () => {
    const highlights = readHighlights([["C"], ["A", "B"]]);
    const all = upsetColours({ ...base, colorBy: "none", highlights });
    const first = upsetColours({
      ...base,
      colorBy: "none",
      highlights,
      shown: 2,
    });
    expect(first.marked[1]).toBe(all.marked[1]);
    expect(all.marked[3]).not.toBe(all.marked[1]);
  });
});

describe("upset highlight helpers", () => {
  it("reads strings, arrays and objects, and leaves out the rest", () => {
    expect(
      readHighlights([
        "A",
        ["A", "B"],
        { sets: ["C"], color: "#123456" },
        { sets: "D", color: "" },
        { sets: [] },
        [],
        42,
        null,
        { color: "#000000" },
        [1, "E"],
      ]),
    ).toEqual([
      { sets: ["A"], color: null },
      { sets: ["A", "B"], color: null },
      { sets: ["C"], color: "#123456" },
      { sets: ["D"], color: null },
      { sets: ["E"], color: null },
    ]);
    expect(readHighlights(null)).toEqual([]);
    expect(readHighlights({ sets: ["A"] })).toEqual([]);
  });

  it("matches an intersection by exactly its sets, in any order", () => {
    // {A, C}, {B}, {A, B, C}, and {NA} for a set with no name.
    const mem = [1, 0, 1, 0, 0, 1, 0, 0, 1, 1, 1, 0, 0, 0, 0, 1];
    const names = ["A", "B", "C", null];
    const h = readHighlights([["C", "A"], ["B"], ["A", "B"], ["NA"]]);
    expect(highlightIndex(h, names, mem, 4)).toEqual([0, 1, -1, 3]);
    expect(highlightIndex(h, names, mem, 2)).toEqual([0, 1]);
    expect(highlightIndex([], names, mem, 3)).toEqual([-1, -1, -1]);
  });

  it("measures colour differences", () => {
    expect(colourDistance([0, 0, 0], [255, 255, 255])).toBeCloseTo(765, 0);
    expect(colourDistance([10, 20, 30], [10, 20, 30])).toBe(0);
    expect(hexBytes("#abc")).toEqual([170, 187, 204]);
    expect(hexBytes("#4477AA")).toEqual([68, 119, 170]);
    expect(hexBytes("#4477aa80")).toEqual([68, 119, 170]);
    expect(hexBytes("red")).toBeNull();
    expect(hexBytes("var(--a)")).toBeNull();
  });

  it("falls back to the most different candidate when none differs enough", () => {
    expect(pickColours(1, ["#101010", "#202020"], [[0, 0, 0]])).toEqual([
      "#202020",
    ]);
    expect(pickColours(2, ["#ff0000", "#0000ff"], [])).toEqual([
      "#ff0000",
      "#0000ff",
    ]);
    expect(pickColours(1, ["nope"], [])).toEqual(["nope"]);
    expect(pickColours(0, ["#ff0000"], [])).toEqual([]);
  });

  it("reads an unknown colorBy as set", () => {
    expect(colorMode("degree")).toBe("degree");
    expect(colorMode("none")).toBe("none");
    expect(colorMode("set")).toBe("set");
    expect(colorMode("Degree")).toBe("set");
    expect(colorMode(undefined)).toBe("set");
  });
});
