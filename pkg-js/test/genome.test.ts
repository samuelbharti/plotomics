import { describe, expect, it } from "vitest";
import {
  divergingSteps,
  fittedLimit,
  logRange,
  logTickLabel,
  logTicks,
  niceCeil,
  numbers,
  placePeakLabels,
  regionRange,
  valueRange,
  withRoom,
} from "../src/components/genome.js";
import {
  ASSEMBLIES,
  chromAt,
  chromIndex,
  chromKey,
  chromLabel,
  chromNamesThatFit,
  formatLocus,
  formatPosition,
  genomeLayout,
  genomePosition,
  genomeSizes,
  locate,
  pickChromosomes,
  positionStep,
  positionTicks,
  shortChromLabel,
} from "../src/core/genome.js";

// The genome axis: chromosome names and positions to one coordinate and
// back, its ticks and names, and the pure helpers of the genome plot.

const hg19 = genomeLayout(ASSEMBLIES.hg19);

describe("the built-in assemblies", () => {
  it("hold chromosomes 1 to 22, X and Y with the lengths of the cytoband tables", () => {
    for (const name of ["hg19", "hg38"] as const) {
      const a = ASSEMBLIES[name];
      expect(a.names).toHaveLength(24);
      expect(a.names.slice(-2)).toEqual(["X", "Y"]);
      expect(a.lengths).toHaveLength(24);
    }
    expect(ASSEMBLIES.hg19.lengths[0]).toBe(249250621);
    expect(ASSEMBLIES.hg38.lengths[0]).toBe(248956422);
    expect(ASSEMBLIES.hg19.lengths[22]).toBe(155270560);
    expect(ASSEMBLIES.hg38.lengths[23]).toBe(57227415);
    // The whole of hg19: 3.1 Gb from chromosome 1 to Y.
    expect(hg19.total).toBe(3095677412);
  });

  it("genomeSizes takes chromSizes over the assembly, and hg38 for a name it does not know", () => {
    const mouse = { names: ["chr1", "chr2"], lengths: [195471971, 182113224] };
    expect(genomeSizes("hg19", mouse)).toBe(mouse);
    expect(genomeSizes("hg19", null)).toBe(ASSEMBLIES.hg19);
    expect(genomeSizes("mm10")).toBe(ASSEMBLIES.hg38);
    expect(genomeSizes("hg19", { names: [], lengths: [] })).toBe(
      ASSEMBLIES.hg19,
    );
  });
});

describe("chromosome names", () => {
  it("chromKey drops the chr prefix and the case, and reads MT as M", () => {
    expect(chromKey("chr7")).toBe("7");
    expect(chromKey("Chr7")).toBe("7");
    expect(chromKey(" 7 ")).toBe("7");
    expect(chromKey("chrX")).toBe("X");
    expect(chromKey("x")).toBe("X");
    expect(chromKey("MT")).toBe("M");
    expect(chromKey("chrM")).toBe("M");
    expect(chromKey(7)).toBe("7");
    expect(chromKey(null)).toBe("");
  });

  it("chromIndex finds a chromosome by any of its names, and 23 and 24 as X and Y", () => {
    expect(chromIndex(hg19, "chr1")).toBe(0);
    expect(chromIndex(hg19, "1")).toBe(0);
    expect(chromIndex(hg19, 22)).toBe(21);
    expect(chromIndex(hg19, "chrX")).toBe(22);
    expect(chromIndex(hg19, "23")).toBe(22);
    expect(chromIndex(hg19, 24)).toBe(23);
    expect(chromIndex(hg19, "chr6_ssto_hap7")).toBe(-1);
    expect(chromIndex(hg19, "")).toBe(-1);
    // A genome with a chromosome 23 keeps it.
    const g = genomeLayout({
      names: ["22", "23", "X"],
      lengths: [10, 20, 30],
    });
    expect(chromIndex(g, "23")).toBe(1);
  });

  it("genomeLayout leaves out names given twice and lengths that are not positive", () => {
    const g = genomeLayout({
      names: ["chr1", "1", "2", "3", "4"],
      lengths: [100, 50, 0, Number.NaN, 30],
    });
    expect(g.names).toEqual(["chr1", "4"]);
    expect(Array.from(g.offsets)).toEqual([0, 100, 130]);
    expect(g.total).toBe(130);
  });

  it("pickChromosomes keeps the ones named, in that order", () => {
    const sizes = pickChromosomes(ASSEMBLIES.hg19, ["chr2", "1", "chrZ"]);
    expect(sizes.names).toEqual(["2", "1"]);
    expect(sizes.lengths).toEqual([243199373, 249250621]);
    expect(pickChromosomes(ASSEMBLIES.hg19, null)).toBe(ASSEMBLIES.hg19);
  });

  it("pickChromosomes reads 23 as X and 24 as Y, as the rows do", () => {
    const keep = Array.from({ length: 23 }, (_, i) => i + 1);
    const sizes = pickChromosomes(ASSEMBLIES.hg19, keep);
    expect(sizes.names).toHaveLength(23);
    expect(sizes.names[22]).toBe("X");
    expect(sizes.lengths[22]).toBe(155270560);
    expect(pickChromosomes(ASSEMBLIES.hg19, ["24", "23"]).names).toEqual([
      "Y",
      "X",
    ]);
    // A chromosome named twice is kept once, where it is first named.
    expect(pickChromosomes(ASSEMBLIES.hg19, ["X", "7", "23"]).names).toEqual([
      "X",
      "7",
    ]);
    // Sizes with a chromosome 23 of their own keep it.
    const own = { names: ["22", "23", "X"], lengths: [10, 20, 30] };
    expect(pickChromosomes(own, ["23"]).names).toEqual(["23"]);
  });

  it("prints names with chr on positions and without it under the whole genome", () => {
    expect(chromLabel("7")).toBe("chr7");
    expect(chromLabel("chr7")).toBe("chr7");
    expect(shortChromLabel("chr7")).toBe("7");
    expect(shortChromLabel("X")).toBe("X");
  });
});

describe("genome coordinates", () => {
  it("genomePosition adds the start of the chromosome and holds the position inside it", () => {
    expect(genomePosition(hg19, 0, 1000)).toBe(1000);
    expect(genomePosition(hg19, 1, 5)).toBe(249250621 + 5);
    expect(genomePosition(hg19, 0, -10)).toBe(0);
    expect(genomePosition(hg19, 0, 3e8)).toBe(249250621);
  });

  it("chromAt and locate give back the chromosome and the position", () => {
    const g = genomePosition(hg19, 6, 55_019_017);
    expect(chromAt(hg19, g)).toBe(6);
    expect(locate(hg19, g)).toEqual({ chrom: 6, pos: 55_019_017 });
    expect(chromAt(hg19, 0)).toBe(0);
    expect(chromAt(hg19, -5)).toBe(0);
    expect(chromAt(hg19, hg19.total + 5)).toBe(23);
    // A boundary belongs to the chromosome that starts there.
    expect(chromAt(hg19, hg19.offsets[1] as number)).toBe(1);
    expect(chromAt(genomeLayout({ names: [], lengths: [] }), 5)).toBe(-1);
  });

  it("formats positions and loci as a genome browser does", () => {
    expect(formatPosition(55_019_017)).toBe("55.02 Mb");
    expect(formatPosition(540_000)).toBe("540 kb");
    expect(formatPosition(870)).toBe("870 bp");
    expect(formatPosition(Number.NaN)).toBe("NA");
    expect(formatLocus("7", 55_019_017)).toBe("chr7:55,019,017");
    expect(formatLocus("chr7", 55_019_017, 55_211_628)).toBe(
      "chr7:55,019,017-55,211,628",
    );
  });

  it("regionRange reads a chromosome or a locus", () => {
    const c7 = [hg19.offsets[6], hg19.offsets[7]];
    expect(regionRange(hg19, "7")).toEqual(c7);
    expect(regionRange(hg19, "chr7")).toEqual(c7);
    const o = hg19.offsets[6] as number;
    expect(regionRange(hg19, "chr7:50,000,000-60,000,000")).toEqual([
      o + 50_000_000,
      o + 60_000_000,
    ]);
    // Dots between groups of three digits split the thousands too.
    expect(regionRange(hg19, "chr7:55.000.000-56.000.000")).toEqual([
      o + 55_000_000,
      o + 56_000_000,
    ]);
    // A position that is not whole base pairs does not parse.
    expect(regionRange(hg19, "chr7:55.5-56")).toBeNull();
    expect(regionRange(hg19, "chr7:55.000.00-56.000.000")).toBeNull();
    expect(regionRange(hg19, "chr7:60000000-50000000")).toBeNull();
    expect(regionRange(hg19, "chrZ")).toBeNull();
    expect(regionRange(hg19, "")).toBeNull();
    expect(regionRange(hg19, null)).toBeNull();
  });
});

describe("the genome axis", () => {
  it("positionStep gives round steps of at least 1 kb", () => {
    expect(positionStep(100_000_000, 800, 90)).toBe(10_000_000);
    expect(positionStep(100_000_000, 400, 90)).toBe(20_000_000);
    expect(positionStep(10_000, 800, 90)).toBe(1000);
    expect(positionStep(0, 800, 90)).toBe(1000);
  });

  it("positionTicks names the chromosome on its first tick in view", () => {
    const o = hg19.offsets[6] as number;
    const ticks = positionTicks(hg19, [o + 48e6, o + 72e6], 10e6);
    expect(ticks.map((t) => t.label)).toEqual(["chr7 50 Mb", "60 Mb", "70 Mb"]);
    expect(ticks.map((t) => t.first)).toEqual([true, false, false]);
    // Across a boundary, each chromosome names its first tick.
    const b = hg19.offsets[7] as number;
    const across = positionTicks(hg19, [b - 6e6, b + 6e6], 5e6);
    expect(across.filter((t) => t.first).map((t) => t.label)).toEqual([
      "chr7 155 Mb",
      "chr8 0 Mb",
    ]);
    expect(positionTicks(hg19, [0, 1e6], 0)).toEqual([]);
  });

  it("positionTicks gives no tick to the chromosome a view ends on", () => {
    // The whole of chr7, as a double-click or region "7" shows it, ends
    // where chr8 starts: no "chr8 0 Mb" at its right edge.
    const view: [number, number] = [
      hg19.offsets[6] as number,
      hg19.offsets[7] as number,
    ];
    const ticks = positionTicks(hg19, view, 20e6);
    expect(ticks.every((t) => t.chrom === 6)).toBe(true);
    expect(ticks.map((t) => t.label)).toContain("chr7 0 Mb");
    expect(ticks.filter((t) => t.first)).toHaveLength(1);
    // The last chromosome of the genome still gets its ticks.
    const last = hg19.names.length - 1;
    const end = positionTicks(
      hg19,
      [hg19.offsets[last] as number, hg19.total],
      10e6,
    );
    expect(end[0]?.label).toBe("chrY 0 Mb");
  });

  it("positionTicks gives decimals for steps under 1 Mb", () => {
    const ticks = positionTicks(hg19, [1_000_000, 1_600_000], 200_000);
    expect(ticks.map((t) => t.label)).toEqual([
      "chr1 1.0 Mb",
      "1.2 Mb",
      "1.4 Mb",
      "1.6 Mb",
    ]);
  });

  it("chromNamesThatFit keeps names left to right with a gap between them", () => {
    const view: [number, number] = [0, hg19.total];
    const px = 600;
    const x = (g: number) => (g / hg19.total) * px;
    // Every name 14 px wide: the large chromosomes fit, the small ones
    // near the end do not all fit.
    const names = chromNamesThatFit(hg19, view, x, px, () => 14);
    const kept = names.map((n) => hg19.names[n.chrom]);
    expect(kept.slice(0, 5)).toEqual(["1", "2", "3", "4", "5"]);
    expect(kept.length).toBeLessThan(24);
    for (let k = 1; k < names.length; k += 1) {
      const gap = (names[k]?.at as number) - (names[k - 1]?.at as number);
      expect(gap).toBeGreaterThanOrEqual(14 + 4);
    }
    // Wide enough, all 24 fit.
    const wide = chromNamesThatFit(
      hg19,
      view,
      (g) => (g / hg19.total) * 4000,
      4000,
      () => 14,
    );
    expect(wide).toHaveLength(24);
    // A name wider than the axis is left out.
    expect(chromNamesThatFit(hg19, view, x, 10, () => 14)).toEqual([]);
  });
});

describe("genome plot helpers", () => {
  it("numbers reads a column, a missing value as NaN", () => {
    const out = Array.from(numbers([1, null, "2"] as unknown[]));
    expect(out[0]).toBe(1);
    expect(Number.isNaN(out[1])).toBe(true);
    expect(Number.isNaN(out[2])).toBe(true);
    const typed = new Float32Array([1, 2]);
    expect(numbers(typed)).toBe(typed);
  });

  it("niceCeil rounds up to a short number", () => {
    expect(niceCeil(0.9)).toBe(1);
    expect(niceCeil(1.2)).toBe(1.5);
    expect(niceCeil(2.6)).toBe(3);
    expect(niceCeil(7)).toBe(8);
    expect(niceCeil(0.031)).toBe(0.04);
    expect(niceCeil(0)).toBe(1);
  });

  it("fittedLimit takes the 98th percentile of the absolute values", () => {
    const v = Array.from(
      { length: 100 },
      (_, i) => (i % 2 ? -1 : 1) * i * 0.01,
    );
    expect(fittedLimit(v)).toBe(1);
    // One outlier does not set the scale.
    expect(fittedLimit([...Array(99).fill(0.5), -6])).toBe(0.5);
    expect(fittedLimit([])).toBe(1);
    expect(fittedLimit([0, 0, Number.NaN])).toBe(1);
  });

  it("fittedLimit finds the same percentile as a sort, with ties and in order", () => {
    const bySort = (v: number[], q: number) => {
      const a = v.map(Math.abs).sort((x, y) => x - y);
      return a[Math.floor(q * (a.length - 1) + 0.5)] as number;
    };
    let seed = 7;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    for (const n of [1, 2, 3, 10, 101, 5000]) {
      const sets = [
        Array.from({ length: n }, () => rand() * 8 - 4),
        Array.from({ length: n }, () => Math.round(rand() * 3)),
        Array.from({ length: n }, (_, i) => i / n),
        Array.from({ length: n }, (_, i) => (n - i) / n),
      ];
      for (const v of sets) {
        for (const q of [0, 0.5, 0.98, 1]) {
          const want = bySort(v, q);
          const top = Math.max(...v.map(Math.abs));
          const expected =
            want > 0 ? niceCeil(want) : top > 0 ? niceCeil(top) : 1;
          expect(fittedLimit(v, q)).toBe(expected);
        }
      }
    }
  });

  it("valueRange has 0 in it and ends on round ticks", () => {
    expect(valueRange([0.2, 1.7])).toEqual([0, 2]);
    const [lo, hi] = valueRange([-5.82, 2.52]);
    expect(lo).toBeLessThanOrEqual(-5.82);
    expect(hi).toBeGreaterThanOrEqual(2.52);
    expect(valueRange([])).toEqual([-1, 1]);
    expect(valueRange([0])).toEqual([-1, 1]);
  });

  it("withRoom widens the range by the px asked for", () => {
    const [lo, hi] = withRoom([0, 1], 400, 40, 0);
    expect(lo).toBe(0);
    // 40 px of 400 over the old top: the top is a tenth past it.
    expect((hi - 1) / (hi - lo)).toBeCloseTo(0.1, 6);
    // No room taken when the plot is too short for it.
    expect(withRoom([0, 1], 100, 40, 40)).toEqual([0, 1]);
  });

  it("divergingSteps runs from the low colour through the middle to the high one", () => {
    const s = divergingSteps([0, 0, 255], [200, 200, 200], [255, 0, 0], 5);
    expect(s).toEqual([
      "rgb(0, 0, 255)",
      "rgb(100, 100, 228)",
      "rgb(200, 200, 200)",
      "rgb(228, 100, 100)",
      "rgb(255, 0, 0)",
    ]);
  });
});

describe("placePeakLabels", () => {
  const area = { x0: 0, y0: 0, x1: 400, y1: 300 };
  const flat =
    (top: number, bottom: number) => (_a: number, _b: number, s: 1 | -1) =>
      s === 1 ? top : bottom;

  it("puts a label over its mark and one under a mark below the axis", () => {
    const placed = placePeakLabels(
      [
        { x: 100, tip: 80, side: 1, text: "11q23.3 KMT2A", width: 80 },
        { x: 300, tip: 220, side: -1, text: "5q31.2", width: 40 },
      ],
      14,
      area,
      flat(150, 150),
    );
    expect(placed).toHaveLength(2);
    const [a, b] = placed;
    // Over the tip of its mark, 4 px clear.
    expect(a?.y1).toBe(76);
    expect(a?.x0).toBe(60);
    // Under the tip of its mark.
    expect(b?.y0).toBe(224);
  });

  it("moves a label aside or a row out before it would cover another", () => {
    const items = [0, 1, 2].map((k) => ({
      x: 200 + k,
      tip: 150,
      side: 1 as const,
      text: `peak ${k}`,
      width: 60,
    }));
    const placed = placePeakLabels(items, 14, area, flat(150, 150));
    expect(placed).toHaveLength(3);
    for (let i = 0; i < placed.length; i += 1) {
      for (let j = i + 1; j < placed.length; j += 1) {
        const p = placed[i] as (typeof placed)[0];
        const q = placed[j] as (typeof placed)[0];
        const clear =
          p.x1 + 4 <= q.x0 ||
          q.x1 + 4 <= p.x0 ||
          p.y1 + 4 <= q.y0 ||
          q.y1 + 4 <= p.y0;
        expect(clear).toBe(true);
      }
    }
  });

  it("moves aside from a tall mark next to its point, and leaves out a label with no room", () => {
    // A tall mark next to the point: the label takes the spot beside it,
    // not the one over it, 100 px up.
    const reach = (a: number, b: number, s: 1 | -1) =>
      s === 1 ? (a < 130 && b > 110 ? 40 : 150) : 150;
    const [p] = placePeakLabels(
      [{ x: 100, tip: 140, side: 1, text: "x", width: 50 }],
      14,
      area,
      reach,
    );
    expect(p?.y1).toBe(136);
    expect(p?.x1).toBeLessThanOrEqual(106);
    // Tall marks all around: no spot within three rows of the point.
    const wide = (a: number, b: number, s: 1 | -1) =>
      s === 1 ? (a < 230 && b > 0 ? 40 : 150) : 150;
    expect(
      placePeakLabels(
        [{ x: 100, tip: 140, side: 1, text: "x", width: 50, anchor: 138 }],
        14,
        area,
        wide,
      ),
    ).toEqual([]);
    // No room over a mark at the top of the plot.
    const none = placePeakLabels(
      [{ x: 100, tip: 5, side: 1, text: "x", width: 50 }],
      14,
      area,
      flat(5, 150),
    );
    expect(none).toEqual([]);
    // A label wider than the plot is left out.
    expect(
      placePeakLabels(
        [{ x: 100, tip: 150, side: 1, text: "x", width: 500 }],
        14,
        area,
        flat(150, 150),
      ),
    ).toEqual([]);
  });

  it("starts the leader at the top of the column, or at the anchor given", () => {
    // A taller mark over the same column, from 99 to 103 px.
    const reach = (a: number, b: number, s: 1 | -1) =>
      s === 1 ? (a <= 103 && b >= 99 ? 40 : 150) : 150;
    const item = { x: 100, tip: 140, side: 1 as const, text: "x", width: 50 };
    // A bar: its leader starts at the top of what is drawn at its x.
    const [bar] = placePeakLabels([item], 14, area, reach);
    expect(bar?.ay).toBe(40);
    // A point: its leader starts on the point, and the label goes beside
    // the taller mark, not over it.
    const [point] = placePeakLabels(
      [{ ...item, anchor: 138.5 }],
      14,
      area,
      reach,
    );
    expect([point?.ax, point?.ay]).toEqual([100, 138.5]);
    expect(point?.y1).toBe(134.5);
    const q = point as NonNullable<typeof point>;
    expect(q.x1 + 4 <= 99 || q.x0 - 4 >= 103).toBe(true);
  });

  it("keeps clear of the boxes to avoid", () => {
    const [p] = placePeakLabels(
      [{ x: 200, tip: 150, side: 1, text: "x", width: 40 }],
      14,
      area,
      flat(150, 150),
      [{ x0: 170, y0: 120, x1: 230, y1: 150 }],
    );
    expect(p).toBeDefined();
    const q = p as NonNullable<typeof p>;
    const clear = q.x1 + 4 <= 170 || q.x0 >= 234 || q.y1 + 4 <= 120;
    expect(clear).toBe(true);
  });
});

describe("the log scale of the genome plot", () => {
  it("logRange runs from the power of ten under the least to the one over the most", () => {
    // log10 of 3, 450 and 2,000,000
    const v = [Math.log10(3), Math.log10(450), Math.log10(2e6)];
    expect(logRange(v)).toEqual([0, 7]);
    expect(logRange([2, 3])).toEqual([2, 3]);
    expect(logRange([2, Number.NaN, Number.POSITIVE_INFINITY])).toEqual([2, 3]);
    expect(logRange([])).toEqual([0, 1]);
    expect(logRange([-1.5, -0.2])).toEqual([-2, 0]);
  });

  it("logTickLabel writes powers of ten short", () => {
    const k = [-2, -1, 0, 1, 2, 3, 4, 5, 6, 8, 9, 10];
    expect(k.map(logTickLabel)).toEqual([
      "0.01",
      "0.1",
      "1",
      "10",
      "100",
      "1k",
      "10k",
      "100k",
      "1M",
      "100M",
      "1G",
      "10G",
    ]);
  });

  it("logTicks keeps every power while they fit, then every second or more", () => {
    expect(logTicks(0, 8, 400, 30)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    expect(logTicks(0, 8, 160, 30)).toEqual([0, 2, 4, 6, 8]);
    expect(logTicks(0, 9, 90, 30)).toEqual([0, 3, 6, 9]);
    expect(logTicks(0.5, 3.5, 300, 30)).toEqual([1, 2, 3]);
    expect(logTicks(0.2, 0.8, 300, 30)).toEqual([]);
  });
});
