import { describe, it, expect } from "vitest";
import {
  DOMAIN_PALETTE,
  classesByFrequency,
  countAxis,
  countFits,
  countRadius,
  countTicks,
  dodgeHeads,
  domainFills,
  domainOrder,
  domainTextColor,
  headRadius,
  headWeight,
  layoutLollipop,
  placeLabels,
  ptmKeyText,
  ptmsAt,
  residueTicks,
  rotatedLabelExtent,
  shortDomain,
  spreadLabels,
  spreadSpans,
  stackVariants,
  topLabelIndex,
  visibleSpans,
} from "../src/components/lollipop.js";
import {
  OKABE_ITO,
  PALETTE_20,
  TOL_BRIGHT,
  textSizes,
} from "../src/core/theme.js";
import { colorDistance } from "../src/core/index.js";
import { formatTick } from "../src/core/ticks.js";
import {
  defaultClassColors,
  spareClassColors,
} from "../src/core/class-colors.js";

/** One name of each class with a fixed colour. */
const MAF_CLASSES = [
  "Missense_Mutation",
  "Nonsense_Mutation",
  "Frame_Shift_Del",
  "Frame_Shift_Ins",
  "Splice_Site",
  "In_Frame_Del",
  "In_Frame_Ins",
  "Nonstop_Mutation",
  "Translation_Start_Site",
  "Multi_Hit",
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

/** sRGB hex as linear RGB. */
function linearRGB(hex: string): number[] {
  const h = hex.replace("#", "");
  return [0, 2, 4].map((i) => {
    const s = Number.parseInt(h.slice(i, i + 2), 16) / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
}

/**
 * CIELAB (D65) of a hex colour as a reader sees it: in normal vision, or in
 * deuteranopia or protanopia as Machado, Oliveira and Fernandes (2009)
 * simulate them at full severity, in linear RGB.
 */
function seenLab(hex: string, vision: "normal" | "deutan" | "protan") {
  const m = {
    normal: [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ],
    deutan: [
      [0.367322, 0.860646, -0.227968],
      [0.280085, 0.672501, 0.047413],
      [-0.01182, 0.04294, 0.968881],
    ],
    protan: [
      [0.152286, 1.052583, -0.204868],
      [0.114503, 0.786281, 0.099216],
      [-0.003882, -0.048116, 1.051998],
    ],
  }[vision];
  const lin = linearRGB(hex);
  const [r, g, b] = m.map((row) =>
    Math.min(
      1,
      Math.max(
        0,
        row.reduce((s, v, i) => s + v * (lin[i] ?? 0), 0),
      ),
    ),
  ) as [number, number, number];
  const x = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047;
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883;
  const f = (t: number) =>
    t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116;
  return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))];
}

describe("lollipop default labels", () => {
  it("picks the most recurrent variants, in row order", () => {
    expect(topLabelIndex([3, 9, 1, 7, 5], 2)).toEqual([1, 3]);
    expect(topLabelIndex(new Float32Array([3, 9, 1]), 12)).toEqual([0, 1, 2]);
  });

  it("keeps the row order for equal counts and puts a missing count last", () => {
    // R: order(-c(2, 5, 2, NA, 2))[1:3] is 2 1 3; numpy's stable argsort
    // gives the same rows.
    const counts = [2, 5, 2, Number.NaN, 2];
    expect(topLabelIndex(counts, 3)).toEqual([0, 1, 2]);
    expect(topLabelIndex(counts, 5)).toEqual([0, 1, 2, 3, 4]);
    expect(topLabelIndex([null, 1] as unknown as ArrayLike<number>, 1)).toEqual(
      [1],
    );
  });

  it("labels every variant for Infinity, as R's label_top_n = Inf", () => {
    expect(topLabelIndex([3, 1, 2], Number.POSITIVE_INFINITY)).toEqual([
      0, 1, 2,
    ]);
    expect(topLabelIndex([3, 1, 2], Number.NaN)).toEqual([]);
  });

  it("labels nothing for zero or a negative count", () => {
    expect(topLabelIndex([1, 2], 0)).toEqual([]);
    expect(topLabelIndex([1, 2], -3)).toEqual([]);
  });
});

describe("lollipop layout", () => {
  it("stacks the stem area, backbone, PTM track and axis top to bottom", () => {
    const l = layoutLollipop(900, 540, { showPtms: true, showLegend: true });
    expect(l.top).toBeLessThan(l.baseline);
    expect(l.baseline).toBe(l.backboneTop);
    expect(l.backboneTop).toBeLessThan(l.backboneBottom);
    expect(l.backboneBottom).toBeLessThanOrEqual(l.ptmTop);
    expect(l.ptmTop).toBeLessThan(l.axisY);
    expect(l.innerW).toBe(900 - 52 - 16);
    expect(l.stemH).toBeGreaterThan(0);
  });

  it("gives the stems more room when the PTM track and legend are hidden", () => {
    const withAll = layoutLollipop(900, 540, {
      showPtms: true,
      showLegend: true,
    });
    const bare = layoutLollipop(900, 540, {
      showPtms: false,
      showLegend: false,
    });
    expect(bare.stemH).toBeGreaterThan(withAll.stemH);
  });

  it("reserves the axis text and the legend rows below the axis", () => {
    const one = layoutLollipop(900, 540, { showPtms: true, showLegend: true });
    // The title (baseline axisY + 40) ends above the first legend row, whose
    // baseline is axisY + 60 and whose 13 px text starts near axisY + 47.
    const firstRow = one.axisY + 60;
    expect(one.axisY + 40 + 4).toBeLessThan(firstRow - 13);
    // The last legend row's baseline stays inside the element.
    expect(firstRow).toBeLessThanOrEqual(540 - 6);
    const three = layoutLollipop(
      900,
      540,
      { showPtms: true, showLegend: true },
      3,
    );
    expect(three.axisY).toBe(one.axisY - 2 * 17);
    expect(three.axisY + 60 + 2 * 17).toBeLessThanOrEqual(540 - 6);
    // Without a legend, the axis text still fits under the axis.
    const bare = layoutLollipop(900, 540, {
      showPtms: true,
      showLegend: false,
    });
    expect(bare.axisY + 40 + 4).toBeLessThanOrEqual(540 - 1);
    // A legend with no entries takes no room.
    const empty = layoutLollipop(
      900,
      540,
      { showPtms: true, showLegend: true },
      0,
    );
    expect(empty.axisY).toBe(bare.axisY);
  });

  it("never returns a degenerate stem area for a tiny container", () => {
    const l = layoutLollipop(40, 40, { showPtms: true, showLegend: true });
    expect(l.stemH).toBeGreaterThan(0);
    expect(l.innerW).toBeGreaterThan(0);
  });
});

describe("lollipop head radius", () => {
  it("scales head AREA with count, not radius", () => {
    // A count of 4x should give a radius 2x above the minimum.
    const r1 = headRadius(25, 100, 0, 10);
    const r2 = headRadius(100, 100, 0, 10);
    expect(r1).toBeCloseTo(5);
    expect(r2).toBeCloseTo(10);
  });

  it("clamps to the configured range", () => {
    expect(headRadius(0, 100, 3, 11)).toBe(3);
    expect(headRadius(100, 100, 3, 11)).toBe(11);
    expect(headRadius(-5, 100, 3, 11)).toBe(3);
  });

  it("falls back to the minimum when there is no maximum", () => {
    expect(headRadius(5, 0, 3, 11)).toBe(3);
  });
});

describe("lollipop variant stacking", () => {
  it("stacks the variants of one residue, most recurrent at the bottom", () => {
    // Residue 248: R248W (1) is listed first, R248Q (3) second.
    const s = stackVariants([248, 248, 175], [1, 3, 5]);
    expect(s.base).toEqual([3, 0, 0]);
    expect(s.top).toEqual([4, 3, 5]);
    // Drawing order: by residue, bottom head first.
    expect(s.order).toEqual([2, 1, 0]);
  });

  it("keeps the row order for equal counts, so the later row is on top", () => {
    const s = stackVariants([248, 248], [1, 1]);
    expect(s.top).toEqual([1, 2]);
    expect(s.order).toEqual([0, 1]);
  });

  it("handles empty input", () => {
    expect(stackVariants([], [])).toEqual({ base: [], top: [], order: [] });
  });

  it("gives a missing or negative count no height on the stem", () => {
    // R sends NA as null; Python sends NaN.
    const s = stackVariants(
      [248, 248, 248, 248],
      [Number.NaN, 5, null as unknown as number, -2],
    );
    expect(s.top[1]).toBe(5);
    expect(s.base[1]).toBe(0);
    expect(s.top.every((t) => Number.isFinite(t))).toBe(true);
    expect(Math.max(...s.top)).toBe(5);
  });
});

describe("lollipop label placement", () => {
  const bounds = { left: 0, right: 1000, top: 0 };
  const above = (x: number, y: number) => ({
    x,
    y,
    anchor: "middle" as const,
  });
  /** Spots straight above a head, climbing `rows` rows with a leader. */
  const climb = (x: number, y: number, rows = 4) =>
    Array.from({ length: rows }, (_, row) => ({
      x,
      y: y - row * 12,
      anchor: "middle" as const,
      leader: row > 0 ? { x, y: y + 3 } : undefined,
    }));

  it("puts well-separated labels at their first spot", () => {
    const spots = placeLabels(
      [
        { width: 30, spots: [above(100, 100)] },
        { width: 30, spots: [above(300, 80)] },
      ],
      [],
      bounds,
    );
    expect(spots.map((s) => s && [s.x, s.y])).toEqual([
      [100, 100],
      [300, 80],
    ]);
  });

  it("climbs past a label already placed", () => {
    // The first label blocks the second one's first spot and the row above
    // (by 2 px), but not its leader path, so the second climbs two rows.
    const spots = placeLabels(
      [
        { width: 40, spots: [above(560, 40)] },
        { width: 40, spots: climb(595, 42) },
      ],
      [],
      bounds,
    );
    expect(spots[0]?.y).toBe(40);
    expect(spots[1]?.y).toBe(42 - 2 * 12);
    expect(spots[1]?.leader).toBeDefined();
  });

  it("keeps a label above the bottom bound, or leaves it out", () => {
    // A label beside a head near the baseline reached down into the domain
    // band of a short plot. The box of a label runs 2 px under its baseline.
    const beside = (y: number) => ({
      width: 30,
      spots: [{ x: 100, y, anchor: "start" as const }],
    });
    const low = { ...bounds, bottom: 90 };
    expect(placeLabels([beside(95)], [], low)).toEqual([null]);
    expect(placeLabels([beside(88)], [], low)[0]?.y).toBe(88);
    // With a spot above as well, the label takes that one.
    const both = {
      width: 30,
      spots: [
        { x: 100, y: 95, anchor: "start" as const },
        { x: 100, y: 70, anchor: "middle" as const },
      ],
    };
    expect(placeLabels([both], [], low)[0]?.y).toBe(70);
  });

  it("never covers a head", () => {
    const head = { x0: 90, y0: 88, x1: 110, y1: 108 };
    const spots = placeLabels(
      [{ width: 30, spots: climb(100, 100) }],
      [head],
      bounds,
    );
    // Baseline 100 and 88 overlap the head; 76 clears it.
    expect(spots[0]?.y).toBe(76);
  });

  it("takes a spot beside the head, measured from its anchor", () => {
    const head = { x0: 90, y0: 90, x1: 110, y1: 110 };
    const spots = placeLabels(
      [
        {
          width: 30,
          spots: [
            { x: 113, y: 103, anchor: "start" },
            { x: 87, y: 103, anchor: "end" },
          ],
        },
        // Same spots again: the right is taken now, so the left is used.
        {
          width: 30,
          spots: [
            { x: 113, y: 103, anchor: "start" },
            { x: 87, y: 103, anchor: "end" },
          ],
        },
      ],
      [head],
      bounds,
    );
    expect(spots[0]?.anchor).toBe("start");
    expect(spots[1]?.anchor).toBe("end");
  });

  it("keeps a leader line from crossing a label already placed", () => {
    // A narrow label right above the head: every higher spot would run the
    // leader line through it.
    const blocked = placeLabels(
      [
        { width: 10, spots: [above(100, 95)] },
        { width: 30, spots: climb(100, 100).slice(1) },
      ],
      [],
      bounds,
    );
    expect(blocked[0]?.y).toBe(95);
    expect(blocked[1]).toBeNull();
    // Moved off the path, the same label leaves the climb free.
    const clear = placeLabels(
      [
        { width: 10, spots: [above(130, 95)] },
        { width: 30, spots: climb(100, 100).slice(1) },
      ],
      [],
      bounds,
    );
    expect(clear[1]?.y).toBe(88);
  });

  it("drops a label with no free spot inside the bounds", () => {
    const spots = placeLabels(
      [
        { width: 30, spots: climb(50, 14) },
        { width: 30, spots: climb(50, 14) },
      ],
      [],
      { left: 0, right: 1000, top: 2 },
    );
    expect(spots[0]?.y).toBe(14);
    expect(spots[1]).toBeNull();
  });

  it("clamps a centred label near either end and skips a side spot past it", () => {
    const spots = placeLabels(
      [
        { width: 40, spots: [above(2, 100)] },
        { width: 40, spots: [above(998, 100)] },
        { width: 40, spots: [{ x: 990, y: 50, anchor: "start" }] },
      ],
      [],
      bounds,
    );
    expect(spots[0]?.x).toBe(20);
    expect(spots[1]?.x).toBe(980);
    expect(spots[2]).toBeNull();
  });
});

describe("lollipop legend room", () => {
  const opts = { showPtms: true, showLegend: true };
  const at = (
    position: "top" | "bottom" | "right" | "none",
    width = 150,
    height = 30,
  ) =>
    layoutLollipop(900, 540, opts, 1, undefined, 0, 0, undefined, {
      position,
      width,
      height,
    });

  it("keeps the room of a legend under the residue axis", () => {
    const none = at("none");
    const bottom = at("bottom");
    expect(none.axisY - bottom.axisY).toBe(30 + 2);
    expect(bottom.top).toBe(none.top);
    expect(bottom.innerW).toBe(none.innerW);
  });

  it("moves the stems down under a legend above the plot", () => {
    const none = at("none");
    const top = at("top");
    expect(top.top - none.top).toBe(30 + 6);
    expect(top.axisY).toBe(none.axisY);
    expect(top.innerW).toBe(none.innerW);
  });

  it("narrows the stems for a legend at the right", () => {
    const none = at("none");
    const right = at("right");
    expect(none.innerW - right.innerW).toBe(150 + 12);
    expect(right.right - none.right).toBe(150 + 12);
    expect(right.axisY).toBe(none.axisY);
  });

  it("takes no room for an empty legend, or with the legend off", () => {
    const none = at("none");
    for (const position of ["top", "bottom", "right"] as const) {
      expect(at(position, 0, 0)).toEqual(none);
      const off = layoutLollipop(
        900,
        540,
        { ...opts, showLegend: false },
        1,
        undefined,
        0,
        0,
        undefined,
        { position, width: 150, height: 30 },
      );
      expect(off).toEqual(none);
    }
  });
});

describe("lollipop residue ticks", () => {
  it("always includes the first and last residue", () => {
    const t = residueTicks(393);
    expect(t[0]).toBe(1);
    expect(t[t.length - 1]).toBe(393);
  });

  it("is monotonic increasing", () => {
    const t = residueTicks(1068);
    for (let i = 1; i < t.length; i += 1) {
      expect(t[i] as number).toBeGreaterThan(t[i - 1] as number);
    }
  });

  it("handles a degenerate length", () => {
    expect(residueTicks(1)).toEqual([1]);
  });

  it("puts round ticks between the ends, never two labels together", () => {
    expect(residueTicks(393)).toEqual([
      1, 50, 100, 150, 200, 250, 300, 350, 393,
    ]);
    // PTEN (403) and CTNNB1 (781): 400 and 780 sit too close to the end.
    expect(residueTicks(403)).toEqual([
      1, 50, 100, 150, 200, 250, 300, 350, 403,
    ]);
    expect(residueTicks(781).slice(-2)).toEqual([700, 781]);
  });
});

describe("lollipop count axis", () => {
  it("steps by whole numbers, never by halves, for small counts", () => {
    expect(countTicks(2, 300, 16).ticks).toEqual([0, 1, 2]);
    expect(countTicks(3, 300, 16).ticks).toEqual([0, 1, 2, 3]);
    expect(countTicks(1, 300, 16)).toEqual({ ticks: [0, 1], top: 1, step: 1 });
  });

  it("rounds the top up to a round count over the tallest stem", () => {
    expect(countTicks(39, 300, 16)).toEqual({
      ticks: [0, 10, 20, 30, 40],
      top: 40,
      step: 10,
    });
    expect(countTicks(86, 300, 16).top).toBe(100);
  });

  it("steps by decimals when the counts are not whole numbers", () => {
    // Frequencies up to 0.3 keep their scale: the axis tops out at 0.3,
    // not at 1.
    const t = countTicks(0.3, 300, 16, false);
    expect(t.top).toBeCloseTo(0.3);
    expect(t.ticks.map((v) => formatTick(v, t.step))).toEqual([
      "0.00",
      "0.05",
      "0.10",
      "0.15",
      "0.20",
      "0.25",
      "0.30",
    ]);
  });

  it("takes fewer labels on a short axis, each gap at least minGapPx", () => {
    const t = countTicks(86, 30, 16);
    expect(t.ticks).toEqual([0, 100]);
    for (const [len, gap] of [
      [300, 16],
      [120, 16],
      [60, 25],
    ] as const) {
      const { ticks } = countTicks(86, len, gap);
      expect(len / (ticks.length - 1)).toBeGreaterThanOrEqual(gap);
    }
  });
});

describe("lollipop domain names", () => {
  it("writes dark text on a light fill and light text on a dark one", () => {
    expect(domainTextColor("#F0E442")).toBe("#233038");
    expect(domainTextColor("#56B4E9")).toBe("#233038");
    expect(domainTextColor(" #e69f00 ")).toBe("#233038");
    expect(domainTextColor("#fff")).toBe("#233038");
    expect(domainTextColor("#0072B2")).toBe("#FBF7EF");
    expect(domainTextColor("#D55E00")).toBe("#FBF7EF");
    expect(domainTextColor("#000")).toBe("#FBF7EF");
  });

  it("keeps the light text for a fill that is not a hex colour", () => {
    expect(domainTextColor("steelblue")).toBe("#FBF7EF");
    expect(domainTextColor("")).toBe("#FBF7EF");
  });

  it("has light fills far from the coding class colours, with dark names that read", () => {
    // Before the fix the fills were solid colours at a CIE76 distance of 10
    // to 20 from class colours, so a domain could read as a head.
    const classColors = new Set(
      [
        ...TOL_BRIGHT,
        ...OKABE_ITO,
        ...PALETTE_20,
        ...defaultClassColors(MAF_CLASSES),
        ...spareClassColors(),
      ].map((c) => c.toLowerCase()),
    );
    // The coding classes of a MAF, and Multi_Hit.
    const coding = defaultClassColors(MAF_CLASSES.slice(0, 10));
    const cie76 = (a: string, b: string) => {
      const la = seenLab(a, "normal");
      const lb = seenLab(b, "normal");
      return Math.hypot(...la.map((v, k) => v - (lb[k] as number)));
    };
    expect(DOMAIN_PALETTE.length).toBeGreaterThanOrEqual(8);
    // WCAG contrast of the dark domain name on each fill.
    const lum = (hex: string) => {
      const [r, g, b] = linearRGB(hex) as [number, number, number];
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    for (const c of DOMAIN_PALETTE) {
      expect(classColors.has(c.toLowerCase())).toBe(false);
      for (const k of coding)
        expect(cie76(c, k), `${c} ${k}`).toBeGreaterThanOrEqual(25);
      expect(domainTextColor(c)).toBe("#233038");
      expect((lum(c) + 0.05) / (lum("#233038") + 0.05)).toBeGreaterThanOrEqual(
        4.5,
      );
    }
    expect(new Set(DOMAIN_PALETTE).size).toBe(DOMAIN_PALETTE.length);
  });

  it("keeps neighbouring domain colours distinct for colour-blind readers", () => {
    // CIE76 distance between neighbours, the eighth and the first included.
    // The earlier palette had sage next to dusty rose at 4.8 for a
    // deuteranope.
    const n = DOMAIN_PALETTE.length;
    for (const vision of ["normal", "deutan", "protan"] as const) {
      for (let i = 0; i < n; i += 1) {
        const a = seenLab(DOMAIN_PALETTE[i] as string, vision);
        const b = seenLab(DOMAIN_PALETTE[(i + 1) % n] as string, vision);
        const d = Math.hypot(...a.map((v, k) => v - (b[k] as number)));
        expect(d).toBeGreaterThanOrEqual(20);
      }
    }
  });
});

describe("lollipop layout at other text sizes", () => {
  const big = textSizes({ fontSize: 16 });
  const opts = { showPtms: true, showLegend: true };

  it("widens the left gutter for wider y tick labels", () => {
    const narrow = layoutLollipop(900, 440, opts, 1, big, 30);
    const wide = layoutLollipop(900, 440, opts, 1, big, 70);
    expect(wide.left - narrow.left).toBeGreaterThanOrEqual(39);
    // The labels end 8 px short of the stems, and the rotated y title keeps
    // more than an em to the left of them.
    expect(wide.left - 8 - 70).toBeGreaterThanOrEqual(1.3 * big.axisTitle);
  });

  it("leaves room for half the last residue label right of the axis", () => {
    const l = layoutLollipop(900, 440, opts, 1, big, 0, 50);
    expect(l.right).toBeGreaterThanOrEqual(25);
    expect(l.innerW).toBe(900 - l.left - l.right);
    expect(layoutLollipop(900, 440, opts, 1, big, 0, 10).right).toBe(16);
  });

  it("gives larger text more room under the axis, above and in the backbone", () => {
    const huge = textSizes({ fontSize: 24 });
    const small = layoutLollipop(900, 440, opts);
    const large = layoutLollipop(900, 440, opts, 1, huge);
    expect(440 - large.axisY).toBeGreaterThan(440 - small.axisY);
    expect(large.top).toBeGreaterThan(small.top);
    expect(large.backboneBottom - large.backboneTop).toBeGreaterThan(
      small.backboneBottom - small.backboneTop,
    );
  });

  it("climbs label rows as tall as the label height given", () => {
    const at = (y: number) => ({ x: 100, y, anchor: "middle" as const });
    const spots = placeLabels(
      [
        { width: 30, spots: [at(100)] },
        { width: 30, spots: [at(100), at(87), at(74)] },
      ],
      [],
      { left: 0, right: 1000, top: 0 },
      16,
    );
    // A 16 px box at 100 still covers 87, so the second label climbs to 74.
    // With the 12 px default it would stop at 87.
    expect(spots[1]?.y).toBe(74);
  });
});

describe("lollipop domain names", () => {
  it("drops a trailing domain, motif or family word", () => {
    expect(shortDomain("P53 DNA-binding domain")).toBe("P53 DNA-binding");
    expect(shortDomain("Zinc finger Motif  ")).toBe("Zinc finger");
    expect(shortDomain("Kinase FAMILY")).toBe("Kinase");
    expect(shortDomain("Proline rich")).toBe("Proline rich");
    expect(shortDomain(null)).toBe("");
    expect(shortDomain(undefined)).toBe("");
  });

  it("reads a long run of spaces in one pass", () => {
    // A regular expression with a leading \s* backtracks over every space
    // and takes seconds on this input.
    const name = `${" ".repeat(200_000)}x`;
    const start = performance.now();
    expect(shortDomain(name)).toBe(name);
    expect(performance.now() - start).toBeLessThan(100);
  });
});

describe("lollipop variants with a missing position", () => {
  it("stands such a variant on no stem", () => {
    // R sends NA as null; Python sends NaN.
    const s = stackVariants(
      [null as unknown as number, 50, Number.NaN, 50, Number.POSITIVE_INFINITY],
      [9, 4, 7, 2, 8],
    );
    expect(s.order).toEqual([1, 3]);
    expect(s.base).toEqual([0, 0, 0, 4, 0]);
    expect(s.top).toEqual([0, 4, 0, 6, 0]);
  });
});

describe("lollipop domain order", () => {
  it("draws the longest domain first, so a nested one stays on top", () => {
    const outer = { start: 10, end: 100 };
    const inner = { start: 40, end: 70 };
    expect(domainOrder([outer, inner])).toEqual([0, 1]);
    expect(domainOrder([inner, outer])).toEqual([1, 0]);
    // Equal lengths keep their order.
    expect(
      domainOrder([
        { start: 1, end: 5 },
        { start: 10, end: 14 },
      ]),
    ).toEqual([0, 1]);
  });

  it("finds the parts of a domain that the domains over it leave in view", () => {
    expect(visibleSpans(10, 100, [[40, 70]])).toEqual([
      [10, 40],
      [70, 100],
    ]);
    // Widest first.
    expect(visibleSpans(10, 100, [[15, 90]])).toEqual([
      [90, 100],
      [10, 15],
    ]);
    expect(visibleSpans(10, 100, [[0, 120]])).toEqual([]);
    expect(visibleSpans(10, 100, [])).toEqual([[10, 100]]);
    // A domain that only overlaps one end.
    expect(visibleSpans(10, 100, [[80, 130]])).toEqual([[10, 80]]);
  });
});

describe("lollipop modification sites", () => {
  const ptms = [
    { position: 5, type: "Phosphorylation" },
    { position: 9, type: "Acetylation" },
    { position: 5, type: "Acetylation" },
    { position: 12, type: null },
    { position: Number.NaN, type: "Methylation" },
  ];
  it("names each type once in the legend key, a missing one NA", () => {
    expect(ptmKeyText(ptms)).toBe(
      "PTM: Phosphorylation, Acetylation, NA, Methylation",
    );
    expect(ptmKeyText([])).toBe("PTM");
  });
  it("finds the sites at the nearest residue within reach", () => {
    const toX = (r: number) => r * 10;
    expect(ptmsAt(ptms, 52, toX)).toEqual([ptms[0], ptms[2]]);
    expect(ptmsAt(ptms, 88, toX)).toEqual([ptms[1]]);
    expect(ptmsAt(ptms, 75, toX)).toEqual([]);
    expect(ptmsAt(ptms, 75, toX, 25)).toEqual([ptms[1]]);
  });
});

describe("lollipop count axis scales", () => {
  it("keeps the linear axis of countTicks", () => {
    const a = countAxis("linear", 23, 300, 16);
    const t = countTicks(23, 300, 16);
    expect(a.ticks).toEqual(t.ticks);
    expect(a.floor).toBe(0);
    expect(a.top).toBe(t.top);
    expect(a.at(t.top / 2)).toBeCloseTo(0.5);
  });

  it("puts a count at the square root of its share of the top", () => {
    const a = countAxis("sqrt", 86, 400, 16);
    expect(a.floor).toBe(0);
    expect(a.ticks[0]).toBe(0);
    expect(a.ticks.at(-1)).toBe(a.top);
    expect(a.top).toBeGreaterThanOrEqual(86);
    expect(a.at(a.top / 4)).toBeCloseTo(0.5);
    expect(a.at(0)).toBe(0);
    expect(a.labels[0]).toBe("0");
  });

  it("starts a log axis at 1, with 1, 2 and 5 times the powers of ten", () => {
    const a = countAxis("log", 86, 400, 16);
    expect(a.floor).toBe(1);
    expect(a.ticks[0]).toBe(1);
    expect(a.ticks).toContain(10);
    expect(a.at(1)).toBe(0);
    expect(a.at(a.top)).toBeCloseTo(1);
    expect(a.at(10)).toBeCloseTo(1 / Math.log10(a.top));
    // A count under the floor sits on it.
    expect(a.at(0)).toBe(0);
    for (const v of a.ticks.slice(1, -1)) {
      const m = v / 10 ** Math.floor(Math.log10(v) + 1e-9);
      expect([1, 2, 5]).toContain(Math.round(m));
    }
    expect(a.labels).toEqual(a.ticks.map((v) => String(v)));
  });

  it("starts a log axis of counts below 1 at the power of ten under the least", () => {
    const a = countAxis("log", 0.8, 300, 16, {
      integer: false,
      minPositive: 0.03,
    });
    expect(a.floor).toBeCloseTo(0.01, 12);
    expect(a.top).toBeGreaterThanOrEqual(0.8);
    expect(a.ticks[0]).toBeCloseTo(0.01, 12);
    expect(a.labels[0]).toBe("0.01");
  });

  it("gives a log axis of one count room above its floor", () => {
    const a = countAxis("log", 1, 300, 16);
    expect(a.floor).toBe(1);
    expect(a.top).toBeGreaterThanOrEqual(2);
  });

  it("keeps every label minGapPx from the next on a short axis", () => {
    for (const scale of ["sqrt", "log"] as const) {
      for (const length of [40, 90, 200]) {
        const a = countAxis(scale, 5000, length, 14);
        const y = a.ticks.map((v) => a.at(v) * length);
        for (let i = 1; i < y.length; i += 1) {
          expect(
            (y[i] as number) - (y[i - 1] as number),
          ).toBeGreaterThanOrEqual(14 - 1e-9);
        }
        expect(a.ticks.at(-1)).toBe(a.top);
      }
    }
  });
});

describe("lollipop labels above the plot", () => {
  it("leaves labels with room where they are", () => {
    expect(spreadLabels([10, 40, 90], 12, 0, 200)).toEqual([10, 40, 90]);
  });

  it("spreads crowded labels around their middle, in order, with a gap between", () => {
    const p = spreadLabels([50, 50, 50], 10, 0, 200) as number[];
    expect(p).toEqual([40, 50, 60]);
    const q = spreadLabels([20, 21, 22, 80], 10, 0, 200) as number[];
    for (let i = 1; i < q.length; i += 1) {
      expect((q[i] as number) - (q[i - 1] as number)).toBeGreaterThanOrEqual(
        10 - 1e-9,
      );
    }
    expect(q[3]).toBe(80);
  });

  it("holds the labels inside their bounds", () => {
    expect(spreadLabels([0, 1], 10, 5, 100)).toEqual([5, 15]);
    // A bound for each label: the last stays at or left of 50.
    expect(spreadLabels([45, 55], 10, 0, [100, 50])).toEqual([40, 50]);
    // No room for three labels with gaps of 10 between 0 and 15.
    expect(spreadLabels([5, 6, 7], 10, 0, 15)).toBeNull();
    expect(spreadLabels([], 10, 0, 15)).toEqual([]);
  });

  it("measures the reach of a rotated label from its anchor", () => {
    const flat = rotatedLabelExtent(40, 10, 0);
    expect(flat.left).toBeCloseTo(0);
    expect(flat.right).toBeCloseTo(40);
    expect(flat.up).toBeGreaterThan(0);
    expect(flat.down).toBeGreaterThan(0);
    const up = rotatedLabelExtent(40, 10, 60);
    expect(up.up).toBeGreaterThan(40 * Math.sin(Math.PI / 3));
    expect(up.right).toBeLessThan(40);
    // A longer label reaches higher and further right.
    const longer = rotatedLabelExtent(60, 10, 60);
    expect(longer.up).toBeGreaterThan(up.up);
    expect(longer.right).toBeGreaterThan(up.right);
    expect(longer.left).toBeCloseTo(up.left);
  });

  it("takes the room given above the stems", () => {
    const opts = { showPtms: true, showLegend: true };
    const room = layoutLollipop(900, 440, opts, 1, undefined, 0, 0, 120);
    expect(room.top).toBe(120);
    const plain = layoutLollipop(900, 440, opts);
    expect(layoutLollipop(900, 440, opts, 1, undefined, 0, 0, -5).top).toBe(
      plain.top,
    );
    expect(room.baseline).toBe(plain.baseline);
  });
});

describe("lollipop head weight and counts", () => {
  it("weighs a head from near 0 for the rarest to 1 for a hotspot", () => {
    expect(headWeight(0, 86)).toBe(0);
    expect(headWeight(-1, 86)).toBe(0);
    expect(headWeight(5, 0)).toBe(0);
    expect(headWeight(Number.NaN, 86)).toBe(0);
    expect(headWeight(86, 86)).toBe(1);
    expect(headWeight(1, 86)).toBeLessThan(0.3);
    expect(headWeight(4, 86)).toBeGreaterThan(headWeight(1, 86));
    // 16% of the largest count and more weigh in full.
    expect(headWeight(0.16 * 86, 86)).toBeCloseTo(1);
  });

  it("fits a count in a head with a pixel to spare", () => {
    // Two digits about 10 px wide at 9 px.
    expect(countFits(10, 9, 5)).toBe(false);
    expect(countFits(10, 9, 11)).toBe(true);
    // The box (6 x 4.24) just fits a radius of 7.35.
    expect(countFits(10, 9, 7.4)).toBe(true);
    expect(countFits(10, 9, 7.3)).toBe(false);
  });

  it("gives the smallest head that holds a count", () => {
    // "100" about 21 px wide in 11 px digits needs more than the default
    // largest radius of 11.
    const r = countRadius(21, 11);
    expect(r).toBeGreaterThan(11);
    expect(countFits(21, 11, r)).toBe(true);
    expect(countFits(21, 11, r - 0.02)).toBe(false);
  });
});

describe("lollipop classes from the data", () => {
  it("takes each class once, the most frequent first", () => {
    expect(
      classesByFrequency([
        "Splice_Site",
        "Missense_Mutation",
        "Frame_Shift_Del",
        "Missense_Mutation",
        null,
        "Frame_Shift_Del",
        "Missense_Mutation",
        null,
        null,
        null,
      ]),
    ).toEqual(["Missense_Mutation", "Frame_Shift_Del", "Splice_Site"]);
  });

  it("orders equal counts by name in code point order, as R and Python do", () => {
    expect(classesByFrequency(["b", "a", "B", "a", "b", "B"])).toEqual([
      "B",
      "a",
      "b",
    ]);
    expect(classesByFrequency([])).toEqual([]);
    expect(classesByFrequency([null, undefined])).toEqual([]);
  });

  it("gives the MAF classes the fixed colours the oncoplot gives them", () => {
    const colours = defaultClassColors(MAF_CLASSES);
    expect(colours[0]).toBe("#009E73");
    expect(new Set(colours).size).toBe(MAF_CLASSES.length);
  });
});

describe("lollipop domain fills of a plot", () => {
  it("keeps the whole palette when no class colour is near it", () => {
    expect(domainFills(DOMAIN_PALETTE, ["#000000", "#D55E00"])).toEqual([
      ...DOMAIN_PALETTE,
    ]);
    // A colour it cannot read, such as a var(), is near none.
    expect(domainFills(DOMAIN_PALETTE, ["var(--c)", null])).toEqual([
      ...DOMAIN_PALETTE,
    ]);
  });

  it("leaves out the fills near a class colour, and keeps neighbours distinct", () => {
    // Grey, the colour of a class with no colour of its own, is near the
    // khaki, the clay and the sage grey.
    const fills = domainFills(DOMAIN_PALETTE, ["#999999"]);
    for (const c of fills) {
      expect(colorDistance(c, "#999999")).toBeGreaterThanOrEqual(0.1);
    }
    expect(fills).toEqual([
      "#73BDBF",
      "#A3E4D3",
      "#F4C9AA",
      "#BBDDE4",
      "#C3D9AD",
    ]);
  });

  it("keeps the whole palette when every fill is near a class colour", () => {
    expect(domainFills(DOMAIN_PALETTE, DOMAIN_PALETTE)).toEqual([
      ...DOMAIN_PALETTE,
    ]);
  });
});

describe("lollipop domain names in a row", () => {
  it("leaves names that do not touch at their centres", () => {
    expect(spreadSpans([100, 300], [50, 50], 8, 0, 500)).toEqual([100, 300]);
  });

  it("spreads names that would touch, the gap between them, about their centres", () => {
    const at = spreadSpans([100, 110], [60, 40], 8, 0, 500) as number[];
    expect((at[1] as number) - (at[0] as number)).toBeCloseTo(30 + 20 + 8);
    expect(((at[0] as number) + (at[1] as number)) / 2).toBeCloseTo(105);
  });

  it("keeps the names inside the row, or gives null when they do not fit", () => {
    expect(spreadSpans([10], [60], 8, 0, 500)).toEqual([30]);
    expect(spreadSpans([100, 110], [300, 300], 8, 0, 500)).toBeNull();
    expect(spreadSpans([], [], 8, 0, 500)).toEqual([]);
  });
});

describe("lollipop heads moved clear of each other", () => {
  const room = { gap: 1.5, maxShift: 20, left: 0, right: 1000 };

  it("leaves heads that do not touch on their stems", () => {
    const heads = [
      { x: 100, y: 50, r: 5, weight: 10 },
      { x: 200, y: 50, r: 5, weight: 1 },
      { x: 100, y: 80, r: 5, weight: 1 },
    ];
    expect(dodgeHeads(heads, room)).toEqual([100, 200, 100]);
  });

  it("moves the lighter of two heads that would overlap, and keeps their ys", () => {
    const heads = [
      { x: 100, y: 50, r: 6, weight: 20, stem: 1 },
      { x: 100, y: 46, r: 3, weight: 1, stem: 1 },
    ];
    const [a, b] = dodgeHeads(heads, room) as [number, number];
    expect(Math.hypot(a - b, 4)).toBeGreaterThanOrEqual(6 + 3 + 1.5 - 0.01);
    expect(Math.abs(a - 100)).toBeLessThan(Math.abs(b - 100));
  });

  it("keeps the heaviest head of a stem in the middle, the next at its right, then left", () => {
    const heads = [1, 3, 2].map((weight) => ({
      x: 100,
      y: 50,
      r: 4,
      weight,
      stem: 1,
    }));
    const [light, heavy, mid] = dodgeHeads(heads, room) as number[];
    expect(light as number).toBeLessThan(heavy as number);
    expect(heavy as number).toBeLessThan(mid as number);
  });

  it("keeps heads clear of a wall above their stems, and lets the others be", () => {
    const walls = [{ x: 100, stem: 7, bottom: 40 }];
    const heads = [
      // Another stem, its head across the wall: moved off it.
      { x: 101, y: 30, r: 4, weight: 1, stem: 8 },
      // Another stem, its head under the end of the wall: left.
      { x: 101, y: 80, r: 4, weight: 1, stem: 8 },
      // The stem of the wall: left.
      { x: 100, y: 60, r: 4, weight: 1, stem: 7 },
    ];
    const [moved, low, own] = dodgeHeads(heads, { ...room, walls }) as number[];
    expect(Math.abs((moved as number) - 100)).toBeGreaterThanOrEqual(
      4 + 1.5 - 0.01,
    );
    expect(moved as number).toBeGreaterThan(100);
    expect(low).toBe(101);
    expect(own).toBe(100);
  });

  it("leaves out the lightest head when they do not all fit", () => {
    // Room for two heads across, between the bounds.
    const heads = [3, 1, 2].map((weight) => ({ x: 10, y: 50, r: 4, weight }));
    const xs = dodgeHeads(heads, { ...room, left: 0, right: 20 });
    expect(xs[1]).toBeNull();
    const a = xs[0] as number;
    const b = xs[2] as number;
    expect(Math.abs(a - b)).toBeGreaterThanOrEqual(8 + 1.5 - 0.01);
  });

  it("puts a heavy head across a wall when there is no other room", () => {
    const walls = [{ x: 100, stem: 5 }];
    const heads = [{ x: 100.5, y: 50, r: 4, weight: 10, stem: 6 }];
    const tight = { ...room, maxShift: 3, walls };
    expect(dodgeHeads(heads, tight)).toEqual([null]);
    expect(dodgeHeads(heads, { ...tight, refill: 10 })).toEqual([100.5]);
  });

  it("places the same heads the same way each time", () => {
    const heads = Array.from({ length: 60 }, (_, i) => ({
      x: 100 + (i % 7) * 3,
      y: 50 + (i % 5) * 4,
      r: 3 + (i % 3),
      weight: 1 + (i % 4),
      stem: i % 7,
    }));
    expect(dodgeHeads(heads, room)).toEqual(dodgeHeads(heads, room));
  });
});

describe("lollipop layout with lifted stems and rows of names", () => {
  it("lifts the count axis over the band, and moves the band up for the rows", () => {
    const opts = { showPtms: true, showLegend: true };
    const a = layoutLollipop(900, 440, opts);
    const b = layoutLollipop(
      900,
      440,
      opts,
      1,
      undefined,
      0,
      0,
      undefined,
      undefined,
      {
        lift: 10,
        nameRow: 15,
      },
    );
    expect(b.backboneBottom).toBe(a.backboneBottom - 15);
    expect(b.backboneTop).toBe(a.backboneTop - 15);
    expect(b.baseline).toBe(b.backboneTop - 10);
    expect(b.stemH).toBe(a.stemH - 25);
    expect(b.axisY).toBe(a.axisY);
  });
});
