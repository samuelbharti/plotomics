import { describe, expect, it } from "vitest";
import {
  cornerText,
  emptyDotBytes,
  groupThousands,
  isMember,
  layoutUpset,
  membershipRow,
  finiteMax,
  upsetEmphasis,
} from "../src/components/upset.js";
import { defaultTheme, textSizes } from "../src/core/theme.js";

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
