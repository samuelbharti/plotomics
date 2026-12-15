import { afterEach, beforeAll, describe, expect, it } from "vitest";
import brcaFile from "../../../docs/data/brca-snv.json";
import gwasMeta from "../../../docs/data/gwas-t2d.json";
import {
  type BrcaSnv,
  type Gwas,
  type GwasMeta,
  brcaRainfall,
  gwasManhattan,
  readGwas,
} from "../../dev/real-data.js";
import {
  type GenomeInstance,
  type GenomeOptions,
  MIN_SPAN,
  createGenome,
} from "../../src/components/genome.js";
import { ASSEMBLIES, genomeLayout } from "../../src/core/genome.js";
import { type PlotomicsData, defaultTheme } from "../../src/core/index.js";
import { checkTexts } from "./overlap.js";

// The points of the genome plot: a Manhattan plot of a type 2 diabetes
// GWAS and a rainfall plot of a breast cancer, drawn with WebGL. The
// points land where the axis says, down to a 10 kb view of a 3 Gb genome,
// the labels keep clear of the points and of each other, the log axis
// reads in powers of ten, and both exports hold the points.

let plots: GenomeInstance[] = [];
afterEach(() => {
  for (const p of plots) p.destroy();
  plots = [];
  document.body.replaceChildren();
});

let gwas: Gwas;
beforeAll(async () => {
  const { default: url } = await import("../../../docs/data/gwas-t2d.bin?url");
  const buf = await (await fetch(url)).arrayBuffer();
  gwas = readGwas(gwasMeta as GwasMeta, buf);
});

const rain = brcaRainfall(brcaFile as BrcaSnv);
const hg38 = genomeLayout(ASSEMBLIES.hg38);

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

function pageArea(p: GenomeInstance, el: HTMLElement) {
  const a = p.plotArea();
  const r = el.getBoundingClientRect();
  return { ...a, left: r.left + a.left, top: r.top + a.top };
}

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

/** The first canvas, which takes the wheel and the clicks. */
const canvasOf = (el: HTMLElement) =>
  el.querySelector("canvas") as HTMLCanvasElement;
/** The WebGL canvas of the points. */
const glOf = (el: HTMLElement) =>
  el.querySelectorAll("canvas")[1] as HTMLCanvasElement | undefined;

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

/** The pixels of a canvas, read through a 2-D canvas. */
function pixels(c: HTMLCanvasElement): ImageData {
  const out = document.createElement("canvas");
  out.width = c.width;
  out.height = c.height;
  const ctx = out.getContext("2d") as CanvasRenderingContext2D;
  ctx.drawImage(c, 0, 0);
  return ctx.getImageData(0, 0, c.width, c.height);
}

/** The pixels of a canvas with any paint on them. */
function inked(c: HTMLCanvasElement): number {
  const d = pixels(c).data;
  let n = 0;
  for (let i = 3; i < d.length; i += 4) if ((d[i] as number) > 0) n += 1;
  return n;
}

/**
 * The topmost paint of a canvas within `r` px of page x: its page y and
 * the page x at the middle of its top row.
 */
function inkTop(c: HTMLCanvasElement, x: number, r: number) {
  const img = pixels(c);
  const b = c.getBoundingClientRect();
  const k = c.width / b.width;
  const x0 = Math.max(0, Math.round((x - r - b.left) * k));
  const x1 = Math.min(img.width - 1, Math.round((x + r - b.left) * k));
  for (let py = 0; py < img.height; py += 1) {
    let sum = 0;
    let n = 0;
    for (let px = x0; px <= x1; px += 1) {
      if ((img.data[4 * (py * img.width + px) + 3] as number) > 64) {
        sum += px;
        n += 1;
      }
    }
    if (n > 0) return { x: b.left + (sum / n + 0.5) / k, y: b.top + py / k };
  }
  return null;
}

/**
 * The coloured pixels under a text node, with the canvas of the bands
 * under the canvas of the points, both over white.
 */
function colouredUnder(el: HTMLElement, node: Element): number {
  const base = canvasOf(el);
  const gl = glOf(el);
  const c = base.getBoundingClientRect();
  const k = base.width / c.width;
  const out = document.createElement("canvas");
  out.width = base.width;
  out.height = base.height;
  const ctx = out.getContext("2d") as CanvasRenderingContext2D;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.drawImage(base, 0, 0);
  if (gl) ctx.drawImage(gl, 0, 0);
  const r = node.getBoundingClientRect();
  const x = Math.round((r.left - c.left + 1) * k);
  const y = Math.round((r.top - c.top + 1) * k);
  const w = Math.max(1, Math.round((r.width - 2) * k));
  const h = Math.max(1, Math.round((r.height - 2) * k));
  const px = ctx.getImageData(x, y, w, h).data;
  let n = 0;
  for (let i = 0; i < px.length; i += 4) {
    const rgb = [px[i], px[i + 1], px[i + 2]] as number[];
    if (Math.max(...rgb) - Math.min(...rgb) > 24) n += 1;
  }
  return n;
}

const texts = (el: HTMLElement) =>
  Array.from(el.querySelectorAll("svg text")).map((t) => t.textContent ?? "");
const labelsOf = (el: HTMLElement) =>
  Array.from(el.querySelectorAll("[data-genome-label]"));

/** The genome coordinate of a position on a chromosome of hg38. */
const at = (chrom: string, pos: number) =>
  (hg38.offsets[hg38.index.get(chrom) as number] as number) + pos;

/** Hover down the column of page x until the tooltip holds `want`. */
function hoverColumn(
  p: GenomeInstance,
  el: HTMLElement,
  x: number,
  want: string,
): { tip: string; y: number } {
  const a = pageArea(p, el);
  for (let y = a.top; y < a.top + a.height; y += 1) {
    const tip = hover(el, x, y);
    if (tip.includes(want)) return { tip, y };
  }
  return { tip: "", y: -1 };
}

describe("createGenome points: Manhattan plot", () => {
  it("draws the variants on the GPU, by chromosome, with the lead variants labelled", () => {
    const el = box(1000, 480);
    const m = gwasManhattan(gwas);
    make(el, m.data, m.options);
    const gl = glOf(el);
    expect(gl).toBeDefined();
    expect(inked(gl as HTMLCanvasElement)).toBeGreaterThan(20_000);
    const all = texts(el);
    // The autosomes only: X has no variant in this GWAS.
    for (const c of ["1", "10", "22"]) expect(all).toContain(c);
    expect(all).not.toContain("X");
    expect(all).toContain("p = 5e-8");
    const labels = labelsOf(el).map((t) => t.textContent);
    expect(labels).toContain("rs35198068");
    const r = checkTexts(el, defaultTheme.axis);
    expect([r.overlaps, r.outside, r.onAxis]).toEqual([[], [], []]);
  });

  it("names the variant under the pointer: its rsID, locus and -log10 p", () => {
    const el = box(1000, 480);
    const m = gwasManhattan(gwas);
    const p = make(el, m.data, m.options);
    const g = at("10", 112_995_025);
    const { tip } = hoverColumn(p, el, pageX(p, el, g), "rs35198068");
    expect(tip).toContain("<b>rs35198068</b>");
    expect(tip).toContain("chr10:112,995,025");
    expect(tip).toContain("-log10 p: 40.59");
  });

  it("draws each point where the axis puts it, zoomed in to 10 kb", () => {
    const el = box(1000, 480);
    const m = gwasManhattan(gwas);
    const p = make(el, m.data, m.options);
    const g = at("10", 112_995_025);
    const a = pageArea(p, el);
    for (let i = 0; i < 80 && p.view()[1] - p.view()[0] > MIN_SPAN; i += 1) {
      wheel(el, pageX(p, el, g), a.top + a.height / 2, -400);
    }
    expect(p.view()[1] - p.view()[0]).toBeCloseTo(MIN_SPAN, -1);
    expect(p.view()[0]).toBeLessThan(g);
    expect(p.view()[1]).toBeGreaterThan(g);
    // At 10 kb across 1,000 px a px is about 10 bp. Float32 genome
    // coordinates step by 128 bp on chromosome 10 and would put the point
    // several px off.
    const x = pageX(p, el, g);
    const { tip } = hoverColumn(p, el, x, "rs35198068");
    expect(tip).toContain("chr10:112,995,025");
    // The lead variant is the highest point: the top of the paint.
    const top = inkTop(glOf(el) as HTMLCanvasElement, x, 12);
    expect(top).not.toBeNull();
    expect(Math.abs((top?.x ?? 0) - x)).toBeLessThan(1.5);
  });

  it("keeps the labels off the points and off each other at several sizes", () => {
    const m = gwasManhattan(gwas);
    for (const [w, h] of [
      [1000, 480],
      [800, 420],
      [500, 360],
    ] as const) {
      for (const fontSize of [12, 14, 20]) {
        const el = box(w, h);
        const p = make(el, m.data, {
          ...m.options,
          theme: { fontSize },
        });
        const labels = labelsOf(el);
        expect(labels.length).toBeGreaterThan(0);
        for (const t of labels) {
          expect([t.textContent, colouredUnder(el, t)]).toEqual([
            t.textContent,
            0,
          ]);
        }
        const r = checkTexts(el, defaultTheme.axis);
        expect([w, fontSize, r.overlaps, r.outside, r.onAxis]).toEqual([
          w,
          fontSize,
          [],
          [],
          [],
        ]);
        p.destroy();
        plots = plots.filter((q) => q !== p);
        el.remove();
      }
    }
  });

  it("exports the points in the PNG and in the SVG", async () => {
    const el = box(800, 420);
    const m = gwasManhattan(gwas);
    const p = make(el, m.data, m.options);
    const svg = p.exportSVG?.() ?? "";
    expect((svg.match(/<image /g) ?? []).length).toBe(2);
    const png = await p.exportPNG?.(1);
    expect(png).toBeTruthy();
    const img = await createImageBitmap(png as Blob);
    const c = document.createElement("canvas");
    c.width = img.width;
    c.height = img.height;
    const ctx = c.getContext("2d") as CanvasRenderingContext2D;
    ctx.drawImage(img, 0, 0);
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    // The dark blue of the odd chromosomes.
    let blue = 0;
    for (let i = 0; i < d.length; i += 4) {
      const [r, g, b] = [d[i], d[i + 1], d[i + 2]] as number[];
      if (b > r + 60 && b > g + 20) blue += 1;
    }
    expect(blue).toBeGreaterThan(5_000);
  });

  it("clears the points when the plot turns to segments", () => {
    const el = box();
    const m = gwasManhattan(gwas);
    const p = make(el, m.data, m.options);
    expect(inked(glOf(el) as HTMLCanvasElement)).toBeGreaterThan(0);
    p.setOptions({ kind: "segments" });
    expect(inked(glOf(el) as HTMLCanvasElement)).toBe(0);
    p.setOptions({ kind: "points" });
    expect(inked(glOf(el) as HTMLCanvasElement)).toBeGreaterThan(0);
  });

  it("draws new points after setData", () => {
    const el = box();
    const m = gwasManhattan(gwas);
    const p = make(el, m.data, m.options);
    const before = inked(glOf(el) as HTMLCanvasElement);
    p.setData({
      columns: { chrom: ["1", "2"], start: [1e6, 2e6], value: [3, 4] },
    });
    const after = inked(glOf(el) as HTMLCanvasElement);
    expect(after).toBeGreaterThan(0);
    expect(after).toBeLessThan(before / 10);
  });
});

describe("createGenome points: rainfall plot", () => {
  it("reads the distances on a log axis in powers of ten", () => {
    const el = box(1000, 480);
    make(el, rain.data, rain.options);
    const all = texts(el);
    for (const t of ["1", "10", "100", "1k", "10k", "100k", "1M"]) {
      expect(all).toContain(t);
    }
    for (const c of ["C>A", "C>G", "C>T", "T>A", "T>C", "T>G"]) {
      expect(all).toContain(c);
    }
    const r = checkTexts(el, defaultTheme.axis);
    expect([r.overlaps, r.outside, r.onAxis]).toEqual([[], [], []]);
  });

  it("names the SNV under the pointer with its distance and class", () => {
    const el = box(1000, 480);
    const p = make(el, rain.data, rain.options);
    // The cluster of SNVs on chromosome 8.
    const cols = rain.data.columns;
    const i = (cols.chrom as string[]).findIndex(
      (c, k) => c === "8" && ((cols.value as number[])[k] as number) < 200,
    );
    expect(i).toBeGreaterThanOrEqual(0);
    const hg19 = genomeLayout(ASSEMBLIES.hg19);
    const g =
      (hg19.offsets[hg19.index.get("8") as number] as number) +
      ((cols.start as number[])[i] as number);
    const { tip } = hoverColumn(p, el, pageX(p, el, g), "distance");
    expect(tip).toContain("intermutation distance (bp): ");
    expect(tip).toMatch(/group: [CT]&gt;[ACGT]/);
  });

  it("leaves out the rows at 0 or below on a log scale", () => {
    const el = box();
    const p = make(
      el,
      {
        columns: {
          chrom: ["1", "1", "2"],
          start: [1e6, 2e6, 3e6],
          value: [0, -5, 100],
        },
      },
      { kind: "points", yScale: "log", assembly: "hg19" },
    );
    const hg19 = genomeLayout(ASSEMBLIES.hg19);
    const g1 = hg19.offsets[0] as number;
    const g2 = hg19.offsets[1] as number;
    for (const g of [g1 + 1e6, g1 + 2e6]) {
      expect(hoverColumn(p, el, pageX(p, el, g), "chr1").tip).toBe("");
    }
    expect(hoverColumn(p, el, pageX(p, el, g2 + 3e6), "chr2").tip).toContain(
      "chr2:3,000,000",
    );
  });
});
