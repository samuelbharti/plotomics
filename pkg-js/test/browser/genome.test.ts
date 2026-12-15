import { afterEach, describe, expect, it, vi } from "vitest";
import cnFile from "../../../docs/data/laml-cn.json";
import gisticFile from "../../../docs/data/laml-gistic.json";
import {
  type LamlCn,
  type LamlGistic,
  lamlCnHeatmap,
  lamlCohortSegments,
  lamlCopyNumber,
  lamlGistic,
} from "../../dev/real-data.js";
import {
  type GenomeInstance,
  type GenomeOptions,
  MIN_SPAN,
  createGenome,
} from "../../src/components/genome.js";
import { ASSEMBLIES, genomeLayout } from "../../src/core/genome.js";
import {
  type PlotomicsData,
  defaultTheme,
  formatValue,
} from "../../src/core/index.js";
import { canvasPNG, drawnPixels } from "./helpers.js";
import { checkTexts } from "./overlap.js";

// The genome plot: copy number segments and GISTIC bars of TCGA LAML on
// the genome axis, its chromosome names and positions, the tooltip, the
// zoom by wheel and double-click, the peak labels clear of each other and
// of the bars, other genomes, and both exports.

let plots: GenomeInstance[] = [];
afterEach(() => {
  for (const p of plots) p.destroy();
  plots = [];
  document.body.replaceChildren();
});

function box(width = 800, height = 420): HTMLElement {
  const el = document.createElement("div");
  el.style.cssText = `width:${width}px;height:${height}px;`;
  document.body.appendChild(el);
  return el;
}

function make(
  el: HTMLElement,
  data: PlotomicsData,
  options: Partial<GenomeOptions> = {},
): GenomeInstance {
  const p = createGenome(el, { data, options });
  plots.push(p);
  return p;
}

const cn = lamlCopyNumber(cnFile as LamlCn);
const cohort = lamlCohortSegments(cnFile as LamlCn);
const gistic = lamlGistic(gisticFile as LamlGistic);
const heat = lamlCnHeatmap(cnFile as LamlCn);
const hg19 = genomeLayout(ASSEMBLIES.hg19);

/** The plot area in page px. */
function pageArea(p: GenomeInstance, el: HTMLElement) {
  const a = p.plotArea();
  const r = el.getBoundingClientRect();
  return { ...a, left: r.left + a.left, top: r.top + a.top };
}

/** The page px of genome coordinate `g` in the view of `p`. */
function pageX(p: GenomeInstance, el: HTMLElement, g: number): number {
  const a = pageArea(p, el);
  const [v0, v1] = p.view();
  return a.left + ((g - v0) / (v1 - v0)) * a.width;
}

function hover(el: HTMLElement, x: number, y: number): string {
  el.dispatchEvent(
    new MouseEvent("mousemove", { clientX: x, clientY: y, bubbles: true }),
  );
  const tip = Array.from(el.children).find((c) => c.tagName === "DIV") as
    | HTMLElement
    | undefined;
  return tip && tip.style.opacity === "1" ? tip.innerHTML : "";
}

const canvasOf = (el: HTMLElement) =>
  el.querySelector("canvas") as HTMLCanvasElement;

function wheel(el: HTMLElement, x: number, y: number, deltaY: number) {
  canvasOf(el).dispatchEvent(
    new WheelEvent("wheel", {
      deltaY,
      clientX: x,
      clientY: y,
      bubbles: true,
      cancelable: true,
    }),
  );
}

function dblclick(el: HTMLElement, x: number, y: number) {
  canvasOf(el).dispatchEvent(
    new MouseEvent("dblclick", { clientX: x, clientY: y, bubbles: true }),
  );
}

const texts = (el: HTMLElement) =>
  Array.from(el.querySelectorAll("svg text")).map((t) => t.textContent ?? "");

/** The texts under the genome axis: the chromosome names or positions. */
function axisTexts(p: GenomeInstance, el: HTMLElement): string[] {
  const a = pageArea(p, el);
  return Array.from(el.querySelectorAll("svg text"))
    .filter((t) => {
      const r = t.getBoundingClientRect();
      return (
        r.top > a.top + a.height &&
        r.top < a.top + a.height + 30 &&
        !t.hasAttribute("transform")
      );
    })
    .map((t) => t.textContent ?? "");
}

/** The rows of a small data set: one segment on each of a few chromosomes. */
function few(): PlotomicsData {
  return {
    columns: {
      chrom: ["chr1", "7", "chr7", "X"],
      start: [1_000_000, 20_000_000, 100_000_000, 10_000_000],
      end: [200_000_000, 60_000_000, 150_000_000, 150_000_000],
      value: [0.8, -1.2, 0.4, -0.6],
      label: ["s1", "s1", "s1", "s1"],
    },
  };
}

describe("createGenome segments", () => {
  it("draws the segments of a TCGA LAML patient on hg19 with the chromosome names", async () => {
    const el = box();
    const p = make(el, cn.data, cn.options);
    expect(await drawnPixels((await canvasPNG(el)) as Blob)).toBeGreaterThan(
      2000,
    );
    const names = axisTexts(p, el);
    for (const n of ["1", "2", "3", "10", "X", "Y"]) {
      expect(names).toContain(n);
    }
    // The whole of hg19 in view.
    expect(p.view()).toEqual([0, hg19.total]);
    // The colour bar of the log2 ratio.
    expect(texts(el)).toContain("log2 copy number ratio:");
    const r = checkTexts(el, defaultTheme.axis);
    expect([r.overlaps, r.outside, r.onAxis]).toEqual([[], [], []]);
  });

  it("leaves out Y when no row is on it, and keeps it when asked for", () => {
    const el = box();
    const p = make(el, few(), { assembly: "hg19" });
    expect(axisTexts(p, el)).not.toContain("Y");
    expect(p.view()[1]).toBe(hg19.total - (hg19.lengths[23] as number));
    p.setOptions({ chromosomes: ["1", "7", "X", "Y"] });
    expect(axisTexts(p, el)).toEqual(["1", "7", "X", "Y"]);
  });

  it("keeps X with no segment on it, as bars do, and leaves it out of points", () => {
    const el = box();
    const data = {
      columns: {
        chrom: ["1", "22"],
        start: [1e6, 1e6],
        end: [2e6, 2e6],
        value: [0.5, -0.5],
      },
    };
    const p = make(el, data, { assembly: "hg19" });
    const throughX = hg19.offsets[23] as number;
    expect(axisTexts(p, el)).toContain("X");
    expect(p.view()[1]).toBe(throughX);
    p.setOptions({ kind: "bars" });
    expect(p.view()[1]).toBe(throughX);
    // A GWAS often leaves X out: points draw only the chromosomes it has.
    p.setOptions({ kind: "points" });
    expect(axisTexts(p, el)).not.toContain("X");
    expect(p.view()[1]).toBe(hg19.offsets[22]);
    p.setOptions({ kind: "segments" });
    expect(p.view()[1]).toBe(throughX);
  });

  it("names the segment under the pointer: its label, locus and value", () => {
    const el = box();
    const p = make(el, few(), { assembly: "hg19", yLabel: "log2 ratio" });
    const a = pageArea(p, el);
    // The middle of the chr7 loss at -1.2, found by its place on the axis.
    const g = (hg19.offsets[6] as number) + 40_000_000;
    let tip = "";
    for (let y = a.top; y < a.top + a.height && !tip.includes("chr7"); y += 2) {
      tip = hover(el, pageX(p, el, g), y);
    }
    expect(tip).toContain("<b>s1</b>");
    expect(tip).toContain("chr7:20,000,000-60,000,000");
    expect(tip).toContain(`log2 ratio: ${formatValue(-1.2)}`);
    // Far from any segment: no tooltip.
    expect(hover(el, a.left + 2, a.top + 2)).toBe("");
  });

  it("zooms by the wheel to kb scale and no further, with positions on the axis", () => {
    const el = box();
    const p = make(el, cn.data, cn.options);
    const a = pageArea(p, el);
    const g = (hg19.offsets[6] as number) + 55_000_000;
    const y = a.top + a.height / 2;
    wheel(el, pageX(p, el, g), y, -2000);
    const [v0, v1] = p.view();
    expect(v1 - v0).toBeLessThan(hg19.total / 5);
    // The point under the pointer stays put.
    expect(g).toBeGreaterThan(v0);
    expect(g).toBeLessThan(v1);
    for (let k = 0; k < 20; k += 1) wheel(el, pageX(p, el, g), y, -2000);
    const [w0, w1] = p.view();
    expect(w1 - w0).toBeCloseTo(MIN_SPAN, 0);
    expect(g).toBeGreaterThanOrEqual(w0);
    expect(g).toBeLessThanOrEqual(w1);
    // Zoomed in, the axis gives the position, with the chromosome first.
    const labels = axisTexts(p, el);
    expect(labels.some((t) => /^chr7 [\d.]+ Mb$/.test(t))).toBe(true);
    const r = checkTexts(el, defaultTheme.axis);
    expect([r.overlaps, r.outside, r.onAxis]).toEqual([[], [], []]);
    // The wheel out stops at the whole genome.
    for (let k = 0; k < 40; k += 1) wheel(el, pageX(p, el, g), y, 2000);
    expect(p.view()).toEqual([0, hg19.total]);
  });

  it("zooms to a chromosome on a double-click, and back to the genome on the next", () => {
    const el = box();
    const p = make(el, cn.data, cn.options);
    const a = pageArea(p, el);
    const g = (hg19.offsets[4] as number) + 90_000_000;
    dblclick(el, pageX(p, el, g), a.top + a.height / 2);
    expect(p.view()).toEqual([hg19.offsets[4], hg19.offsets[5]]);
    const labels = axisTexts(p, el);
    expect(labels.some((t) => /^chr5 0 Mb$/.test(t))).toBe(true);
    // The view ends where chr6 starts, and the axis gives chr6 no tick.
    expect(labels.some((t) => t.startsWith("chr6"))).toBe(false);
    // The reset button shows while zoomed.
    const reset = el.querySelector("button") as HTMLButtonElement;
    expect(reset.style.display).not.toBe("none");
    dblclick(el, a.left + a.width / 2, a.top + a.height / 2);
    expect(p.view()).toEqual([0, hg19.total]);
  });

  it("drags to pan, held to the ends of the genome", () => {
    const el = box();
    const p = make(el, cn.data, { ...cn.options, region: "chr7" });
    const a = pageArea(p, el);
    const before = p.view();
    const y = a.top + a.height / 2;
    const x = a.left + a.width / 2;
    canvasOf(el).dispatchEvent(
      new MouseEvent("mousedown", { clientX: x, clientY: y, bubbles: true }),
    );
    el.dispatchEvent(
      new MouseEvent("mousemove", {
        clientX: x - 200,
        clientY: y,
        bubbles: true,
      }),
    );
    window.dispatchEvent(new MouseEvent("mouseup"));
    const after = p.view();
    expect(after[0]).toBeGreaterThan(before[0]);
    expect(after[1] - after[0]).toBeCloseTo(before[1] - before[0], 0);
    // Past the end, the view stops at the last chromosome.
    canvasOf(el).dispatchEvent(
      new MouseEvent("mousedown", { clientX: x, clientY: y, bubbles: true }),
    );
    el.dispatchEvent(
      new MouseEvent("mousemove", {
        clientX: x - 50_000,
        clientY: y,
        bubbles: true,
      }),
    );
    window.dispatchEvent(new MouseEvent("mouseup"));
    expect(p.view()[1]).toBe(hg19.total);
    p.resetView();
    expect(p.view()).toEqual([0, hg19.total]);
  });

  it("shows a region first, and moves to another on setOptions", () => {
    const el = box();
    const p = make(el, cn.data, {
      ...cn.options,
      region: "chr7:50,000,000-60,000,000",
    });
    const o = hg19.offsets[6] as number;
    expect(p.view()).toEqual([o + 50_000_000, o + 60_000_000]);
    p.setOptions({ region: "chr17" });
    expect(p.view()).toEqual([hg19.offsets[16], hg19.offsets[17]]);
    p.setOptions({ region: null });
    expect(p.view()).toEqual([0, hg19.total]);
  });

  it("holds a region shorter than the least span to it at first, as after new data", () => {
    const el = box();
    const p = make(el, cn.data, {
      ...cn.options,
      region: "chr7:55019017-55019100",
    });
    const o = hg19.offsets[6] as number;
    const first = p.view();
    expect(first[1] - first[0]).toBeCloseTo(MIN_SPAN, 0);
    expect(first[0]).toBe(o + 55_019_017);
    // The axis gives positions on chr7.
    expect(axisTexts(p, el).some((t) => /^chr7 [\d.]+ Mb$/.test(t))).toBe(true);
    p.setData(cn.data);
    expect(p.view()).toEqual(first);
  });

  it("names a region it cannot read in a console warning, once, and shows the genome", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const el = box();
      const p = make(el, cn.data, { ...cn.options, region: "chr7:55.5-56" });
      expect(p.view()).toEqual([0, hg19.total]);
      p.setData(cn.data);
      const about = (s: string) =>
        warn.mock.calls.filter((c) => String(c[0]).includes(`"${s}"`));
      expect(about("chr7:55.5-56")).toHaveLength(1);
      // Dots between groups of three digits split the thousands.
      p.setOptions({ region: "chr7:55.000.000-56.000.000" });
      const o = hg19.offsets[6] as number;
      expect(p.view()).toEqual([o + 55_000_000, o + 56_000_000]);
      expect(warn).toHaveBeenCalledTimes(1);
    } finally {
      warn.mockRestore();
    }
  });

  it("draws another genome from its chromosome sizes", () => {
    const el = box();
    const names = Array.from({ length: 19 }, (_, i) => `chr${i + 1}`);
    const lengths = names.map((_, i) => 195_000_000 - i * 5_000_000);
    const p = make(
      el,
      {
        columns: {
          chrom: ["chr1", "chr19", "chrX"],
          start: [1e6, 1e6, 1e6],
          end: [5e7, 5e7, 5e7],
          value: [1, -1, 1],
        },
      },
      {
        chromSizes: { names: [...names, "chrX"], lengths: [...lengths, 171e6] },
      },
    );
    const shown = axisTexts(p, el);
    expect(shown).toContain("1");
    expect(shown).toContain("19");
    expect(shown).toContain("X");
    expect(p.view()[1]).toBe(lengths.reduce((s, v) => s + v, 0) + 171e6);
  });

  it("colours by group with a legend, and fades the other patients on hover", async () => {
    const el = box();
    const two = cohort.data.columns.group as string[];
    const keep = two
      .map((g, i) => [g, i] as const)
      .filter(([g]) => g === two[0] || g === two[two.length - 1])
      .map(([, i]) => i);
    const pick = <T>(col: ArrayLike<T>) => keep.map((i) => col[i] as T);
    const cols = cohort.data.columns;
    const p = make(
      el,
      {
        columns: {
          chrom: pick(cols.chrom as string[]),
          start: pick(cols.start as number[]),
          end: pick(cols.end as number[]),
          value: pick(cols.value as number[]),
          label: pick(cols.label as string[]),
          group: pick(cols.group as string[]),
        },
      },
      { ...cohort.options, colorBy: "group", segmentWidth: 10 },
    );
    const legend = texts(el);
    expect(legend).toContain(two[0]);
    expect(legend).toContain(two[two.length - 1]);
    const before = await drawnPixels((await canvasPNG(el)) as Blob);
    expect(before).toBeGreaterThan(500);
    // Hover a segment of one patient: the tooltip names it.
    const a = pageArea(p, el);
    let tip = "";
    for (let j = 0; j < 60 && !tip; j += 1) {
      for (let i = 0; i < 60 && !tip; i += 1) {
        tip = hover(
          el,
          a.left + ((i + 0.5) / 60) * a.width,
          a.top + ((j + 0.5) / 60) * a.height,
        );
      }
    }
    expect(tip).toMatch(/TCGA-AB-\d{4}/);
  });

  it("exports an SVG with the marks and the text, and a PNG", async () => {
    const el = box();
    const p = make(el, cn.data, cn.options);
    const svg = p.exportSVG?.() ?? "";
    expect(svg).toContain("<image");
    expect(svg).toContain("data:image/png");
    expect(svg).toContain(">log2 copy number ratio<");
    expect(svg).toContain(">Copy number of TCGA-AB-3009<");
    const png = (await p.exportPNG?.(1)) as Blob;
    const bitmap = await createImageBitmap(png);
    expect(bitmap.width).toBe(800);
    expect(bitmap.height).toBe(420);
    bitmap.close();
  });

  it("takes new data and new options", async () => {
    const el = box();
    const p = make(el, cn.data, cn.options);
    p.setData(few());
    expect(axisTexts(p, el)).not.toContain("Y");
    p.setOptions({ assembly: "hg38" });
    const hg38 = genomeLayout(ASSEMBLIES.hg38);
    expect(p.view()[1]).toBe(hg38.total - (hg38.lengths[23] as number));
    p.setOptions({ yDomain: [-3, 3], colorLimit: 2 });
    expect(texts(el)).toContain("3");
    expect(texts(el)).toContain("-3");
    p.setData({ columns: { chrom: [], start: [], end: [], value: [] } });
    expect(await drawnPixels((await canvasPNG(el)) as Blob)).toBeGreaterThan(0);
  });
});

/**
 * Pixels in the box of `node` on the canvas whose colour, over the white
 * background, is not a grey: the bars, in full colour or faded.
 */
function colouredUnder(el: HTMLElement, node: Element): number {
  const canvas = canvasOf(el);
  const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
  const c = canvas.getBoundingClientRect();
  const k = canvas.width / c.width;
  const r = node.getBoundingClientRect();
  // The box of the letters: a px in from each side.
  const x = Math.round((r.left - c.left + 1) * k);
  const y = Math.round((r.top - c.top + 1) * k);
  const w = Math.max(1, Math.round((r.width - 2) * k));
  const h = Math.max(1, Math.round((r.height - 2) * k));
  const px = ctx.getImageData(x, y, w, h).data;
  let n = 0;
  for (let i = 0; i < px.length; i += 4) {
    const a = (px[i + 3] as number) / 255;
    const rgb = [px[i], px[i + 1], px[i + 2]].map(
      (v) => 255 + ((v as number) - 255) * a,
    );
    if (Math.max(...rgb) - Math.min(...rgb) > 24) n += 1;
  }
  return n;
}

describe("createGenome bars", () => {
  it("draws the GISTIC scores with the threshold lines and labels on the peaks", () => {
    const el = box(1000, 480);
    const p = make(el, gistic.data, gistic.options);
    const all = texts(el);
    for (const t of ["amplification", "deletion", "q \u2265 0.25"]) {
      expect(all).toContain(t);
    }
    expect(all.filter((t) => t === "q = 0.25")).toHaveLength(2);
    const labels = Array.from(el.querySelectorAll("[data-genome-label]")).map(
      (t) => t.textContent,
    );
    // The two highest peaks: KMT2A on 11q23.3 and the deletion on 5q31.2.
    expect(labels).toContain("11q23.3 KMT2A");
    expect(labels).toContain("5q31.2");
    expect(labels.length).toBeGreaterThanOrEqual(10);
    expect(p.view()).toEqual([0, hg19.total - (hg19.lengths[23] as number)]);
  });

  it("keeps the peak labels off the bars and off each other, at every size and text size", async () => {
    for (const [w, h] of [
      [1000, 480],
      [800, 420],
      [500, 360],
    ] as const) {
      for (const fontSize of [12, 14, 20]) {
        const at = `${w}x${h}, font ${fontSize}`;
        const el = box(w, h);
        const p = make(el, gistic.data, {
          ...gistic.options,
          theme: { fontSize },
        });
        const labels = Array.from(el.querySelectorAll("[data-genome-label]"));
        if (w >= 800) expect(labels.length, at).toBeGreaterThan(4);
        for (const t of labels) {
          expect(colouredUnder(el, t), `${at} ${t.textContent}`).toBe(0);
        }
        const r = checkTexts(el, defaultTheme.axis);
        expect([r.overlaps, r.outside, r.onAxis], at).toEqual([[], [], []]);
        // Each label inside the plot area.
        const a = pageArea(p, el);
        for (const t of labels) {
          const b = t.getBoundingClientRect();
          expect(b.top, at).toBeGreaterThanOrEqual(a.top - 0.5);
          expect(b.bottom, at).toBeLessThanOrEqual(a.top + a.height + 0.5);
        }
        p.destroy();
        plots = [];
        el.remove();
      }
    }
  });

  it("reads the bar under the pointer, the taller of two in one pixel", () => {
    const el = box();
    const p = make(el, gistic.data, gistic.options);
    const a = pageArea(p, el);
    // The top of the KMT2A peak on chromosome 11.
    const kmt2a = (hg19.offsets[10] as number) + 118_300_000;
    const tips: string[] = [];
    for (let y = a.top; y < a.top + a.height / 2; y += 2) {
      tips.push(hover(el, pageX(p, el, kmt2a), y));
    }
    const hit = tips.find((t) => t.includes("chr11"));
    expect(hit).toBeDefined();
    expect(hit).toContain("<b>amplification</b>");
    expect(hit).toMatch(/G-score: 0\.\d/);
    expect(hit).toMatch(/q-value: \d/);
  });

  it("gives the G-score of a deletion as the file has it, with its q-value", () => {
    const el = box();
    const p = make(el, gistic.data, gistic.options);
    const a = pageArea(p, el);
    // The 5q31.2 deletion peak, under the axis.
    const del5q = (hg19.offsets[4] as number) + 138_614_000;
    const tips: string[] = [];
    for (let y = a.top + a.height / 2; y < a.top + a.height; y += 2) {
      tips.push(hover(el, pageX(p, el, del5q), y));
    }
    const hit = tips.find((t) => t.includes("deletion"));
    expect(hit).toBeDefined();
    expect(hit).toContain("<b>deletion</b>");
    expect(hit).toMatch(/G-score: 0\.\d/);
    expect(hit).not.toContain("G-score: -");
    expect(hit).toMatch(/q-value: \d/);
  });

  it("zooms to a chromosome and keeps its peak label", () => {
    const el = box();
    const p = make(el, gistic.data, gistic.options);
    const a = pageArea(p, el);
    dblclick(el, pageX(p, el, (hg19.offsets[10] as number) + 5e7), a.top + 40);
    expect(p.view()).toEqual([hg19.offsets[10], hg19.offsets[11]]);
    const labels = Array.from(el.querySelectorAll("[data-genome-label]")).map(
      (t) => t.textContent,
    );
    expect(labels).toEqual(["11q23.3 KMT2A"]);
  });
});

/** The rows of the heatmap of the first `n` patients. */
function firstPatients(n: number): PlotomicsData {
  const groups = (heat.data.meta as { groups: string[] }).groups.slice(0, n);
  const keep = new Set(groups);
  const cols = heat.data.columns;
  const rows = (cols.group as string[]).flatMap((g, i) =>
    keep.has(g) ? [i] : [],
  );
  const pick = <T>(col: ArrayLike<T>) => rows.map((i) => col[i] as T);
  return {
    columns: {
      chrom: pick(cols.chrom as string[]),
      start: pick(cols.start as number[]),
      end: pick(cols.end as number[]),
      value: pick(cols.value as number[]),
      label: pick(cols.label as string[]),
      group: pick(cols.group as string[]),
    },
    meta: { groups },
  };
}

describe("createGenome matrix", () => {
  const patients = heat.data.meta?.groups as string[];

  it("draws a row per TCGA LAML patient, the chromosomes named over them", async () => {
    const el = box(900, 420);
    const p = make(el, heat.data, heat.options);
    expect(await drawnPixels((await canvasPNG(el)) as Blob)).toBeGreaterThan(
      50_000,
    );
    const shown = texts(el);
    expect(shown).toContain(`${patients.length} patients`);
    expect(shown).toContain("segment mean:");
    const a = pageArea(p, el);
    const x = Array.from(el.querySelectorAll("svg text")).find(
      (t) => t.textContent === "X",
    ) as SVGTextElement;
    expect(x.getBoundingClientRect().bottom).toBeLessThanOrEqual(a.top + 0.5);
    // 191 rows in a few hundred px: too thin to name each.
    expect(el.querySelectorAll("[data-genome-row]")).toHaveLength(0);
    const r = checkTexts(el, defaultTheme.axis);
    expect([r.overlaps, r.outside, r.onAxis]).toEqual([[], [], []]);
  });

  it("names the patient of the row, the locus and the value under the pointer", () => {
    const el = box(900, 420);
    const p = make(el, heat.data, heat.options);
    const a = pageArea(p, el);
    const rowH = a.height / patients.length;
    for (const r of [0, patients.length - 1]) {
      let tip = "";
      const y = a.top + (r + 0.5) * rowH;
      for (let i = 0; i < 200 && !tip; i += 1) {
        tip = hover(el, a.left + ((i + 0.5) / 200) * a.width, y);
      }
      expect(tip).toContain(`<b>${patients[r]}</b>`);
      expect(tip).toMatch(/chr[\dXY]+:[\d,]+-[\d,]+/);
      expect(tip).toContain("segment mean: ");
    }
    // Over the chromosome names: no tooltip.
    expect(hover(el, a.left + a.width / 2, a.top - 4)).toBe("");
  });

  it("names each row when there is room, and takes new data", () => {
    const el = box(900, 420);
    const p = make(el, firstPatients(3), {
      ...heat.options,
      yLabel: "3 patients",
    });
    const rows = Array.from(el.querySelectorAll("[data-genome-row]")).map(
      (t) => t.textContent,
    );
    expect(rows).toEqual(patients.slice(0, 3));
    const r = checkTexts(el, defaultTheme.axis);
    expect([r.overlaps, r.outside, r.onAxis]).toEqual([[], [], []]);
    p.setData(heat.data);
    expect(el.querySelectorAll("[data-genome-row]")).toHaveLength(0);
    p.setData(firstPatients(12));
    expect(el.querySelectorAll("[data-genome-row]")).toHaveLength(12);
  });

  it("zooms to a chromosome on a double-click, and back on the next", () => {
    const el = box(900, 420);
    const p = make(el, heat.data, heat.options);
    // No patient has a segment on Y, so the genome ends with X.
    const home = p.view();
    expect(home).toEqual([0, hg19.offsets[23]]);
    const a = pageArea(p, el);
    const g = (hg19.offsets[4] as number) + 90_000_000;
    dblclick(el, pageX(p, el, g), a.top + a.height / 2);
    expect(p.view()).toEqual([hg19.offsets[4], hg19.offsets[5]]);
    dblclick(el, a.left + a.width / 2, a.top + a.height / 2);
    expect(p.view()).toEqual(home);
  });
});
