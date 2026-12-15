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
import {
  type PlotomicsData,
  defaultTheme,
  textSizes,
} from "../../src/core/index.js";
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

/** The RGB of a hex colour, as "r,g,b". */
function rgbOf(hex: string): string {
  const n = Number.parseInt(hex.slice(1), 16);
  return `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`;
}

/** The number of pixels of a canvas within 3 of each RGB of `want`. */
function pixelsOf(c: HTMLCanvasElement, want: string[]): number[] {
  const d = pixels(c).data;
  const targets = want.map((w) => w.split(",").map(Number));
  const out = want.map(() => 0);
  for (let i = 0; i < d.length; i += 4) {
    if ((d[i + 3] as number) < 250) continue;
    targets.forEach((rgb, k) => {
      if (
        Math.abs((d[i] as number) - (rgb[0] as number)) <= 3 &&
        Math.abs((d[i + 1] as number) - (rgb[1] as number)) <= 3 &&
        Math.abs((d[i + 2] as number) - (rgb[2] as number)) <= 3
      ) {
        out[k] = (out[k] as number) + 1;
      }
    });
  }
  return out;
}

/** The RGB of the pixel of a canvas at page x, y, as "r,g,b". */
function pixelAt(c: HTMLCanvasElement, x: number, y: number): string {
  const img = pixels(c);
  const b = c.getBoundingClientRect();
  const k = c.width / b.width;
  const px = Math.round((x - b.left) * k);
  const py = Math.round((y - b.top) * k);
  const i = 4 * (py * img.width + px);
  return `${img.data[i]},${img.data[i + 1]},${img.data[i + 2]}`;
}

/**
 * The page y of a value on the value axis, read from its lowest and its
 * highest tick: each tick label sits right after its tick line.
 */
function valueY(el: HTMLElement): (v: number) => number {
  const svg = el.querySelector("svg") as SVGSVGElement;
  const top = svg.getBoundingClientRect().top;
  const ticks: [number, number][] = [];
  for (const t of Array.from(svg.querySelectorAll("text"))) {
    const l = t.previousElementSibling;
    const v = Number(t.textContent);
    if (t.getAttribute("text-anchor") !== "end" || !l) continue;
    if (l.tagName !== "line" || t.textContent === "" || !Number.isFinite(v)) {
      continue;
    }
    const y = Number(l.getAttribute("y1"));
    if (y === Number(l.getAttribute("y2"))) ticks.push([v, top + y]);
  }
  const [v0, y0] = ticks[0] as [number, number];
  const [v1, y1] = ticks[ticks.length - 1] as [number, number];
  return (v) => y0 + ((v - v0) * (y1 - y0)) / (v1 - v0);
}

/** Double-click the plot at page x, y. */
function dblclickAt(el: HTMLElement, x: number, y: number) {
  canvasOf(el).dispatchEvent(
    new MouseEvent("dblclick", { clientX: x, clientY: y, bubbles: true }),
  );
}

/** Drag the plot sideways by `dx` px from page x, y. */
function drag(el: HTMLElement, x: number, y: number, dx: number) {
  canvasOf(el).dispatchEvent(
    new MouseEvent("mousedown", { clientX: x, clientY: y, bubbles: true }),
  );
  el.dispatchEvent(
    new MouseEvent("mousemove", { clientX: x + dx, clientY: y, bubbles: true }),
  );
  window.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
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

  it("keeps the labels off the points while the plot pans", () => {
    const el = box(800, 420);
    const m = gwasManhattan(gwas);
    const p = make(el, m.data, m.options);
    const a = pageArea(p, el);
    const lead = labelsOf(el)[0] as Element;
    const x = lead.getBoundingClientRect().left;
    for (let k = 0; k < 4; k += 1) wheel(el, x, a.top + a.height / 2, -500);
    for (const dx of [40, -90, 25, 60]) {
      drag(el, a.left + a.width / 2, a.top + a.height / 2, dx);
      const labels = labelsOf(el);
      for (const t of labels) {
        expect([t.textContent, colouredUnder(el, t)]).toEqual([
          t.textContent,
          0,
        ]);
      }
    }
    expect(labelsOf(el).length).toBeGreaterThan(0);
  });

  it("ends each leader on the point of its own variant, at 390, 400 and 1280 px wide", () => {
    // In a narrow plot a px holds 10 Mb, and rs35906730 shares its column
    // with rs35198068, 20 Mb along chromosome 10 and 33 units higher.
    const m = gwasManhattan(gwas);
    const meta = m.data.meta as Record<string, unknown[]>;
    const rad = (m.options.pointSize ?? 3) / 2;
    for (const [w, h] of [
      [390, 440],
      [400, 300],
      [1280, 520],
    ] as const) {
      const el = box(w, h);
      const p = make(el, m.data, m.options);
      const s = (
        el.querySelector("svg") as SVGSVGElement
      ).getBoundingClientRect();
      const yOf = valueY(el);
      const rows = 3 * (Math.ceil(1.25 * textSizes(defaultTheme).label) + 4);
      const labels = labelsOf(el);
      expect(labels.length).toBeGreaterThanOrEqual(5);
      for (const t of labels) {
        const id = t.textContent ?? "";
        const k = (meta.labelText as string[]).indexOf(id);
        const g = at(String(meta.labelChrom[k]), Number(meta.labelPos[k]));
        const x = pageX(p, el, g);
        const y = yOf(Number(meta.labelValue[k]));
        const l = t.previousElementSibling as SVGLineElement;
        const ax = s.left + Number(l.getAttribute("x1"));
        const ay = s.top + Number(l.getAttribute("y1"));
        const by = s.top + Number(l.getAttribute("y2"));
        // The leader starts at the top of the point, on the point.
        expect([w, id, Math.abs(ax - x) < 0.75]).toEqual([w, id, true]);
        expect([w, id, Math.abs(ay - (y - rad)) < 0.75]).toEqual([w, id, true]);
        // The point under that end is the variant itself.
        expect(hover(el, ax, ay + rad)).toContain(`<b>${id}</b>`);
        // And the label is no more than three rows up from it.
        expect([w, id, Math.abs(ay - by) <= rows]).toEqual([w, id, true]);
      }
      p.destroy();
      plots = plots.filter((q) => q !== p);
      el.remove();
    }
  });

  it("ends the value axis a row of labels over the highest variant", () => {
    const m = gwasManhattan(gwas);
    const el = box(400, 300);
    const p = make(el, m.data, m.options);
    const a = pageArea(p, el);
    const yOf = valueY(el);
    // The highest variant, rs35198068 at -log10 p 40.6, and its label over
    // it: the room over the label is under a row.
    const room = yOf(40.593) - a.top;
    const row = Math.ceil(1.25 * textSizes(defaultTheme).label) + 4;
    expect(room).toBeGreaterThan(row);
    expect(room).toBeLessThan(2 * row);
    const top = labelsOf(el)
      .find((t) => t.textContent === "rs35198068")
      ?.getBoundingClientRect();
    expect(top).toBeDefined();
    expect((top as DOMRect).top).toBeGreaterThanOrEqual(a.top - 1);
  });

  it("draws the line at p = 5e-8 over a GWAS whose top variant is p = 3e-6", () => {
    const m = gwasManhattan(gwas);
    const nlp = m.data.columns.value as ArrayLike<number>;
    let top = 0;
    for (let i = 0; i < nlp.length; i += 1) {
      top = Math.max(top, nlp[i] as number);
    }
    const k = -Math.log10(3e-6) / top;
    const value = Float32Array.from(nlp, (v) => v * k);
    const el = box(800, 420);
    make(el, { columns: { ...m.data.columns, value } }, m.options);
    expect(texts(el)).toContain("p = 5e-8");
    expect(texts(el)).toContain("p = 1e-5");
    const dashed = Array.from(
      el.querySelectorAll("svg line[stroke-dasharray]"),
    ).map((l) => l.getBoundingClientRect().top);
    expect(dashed).toHaveLength(2);
    // The line at 5e-8 is over the highest point, the one at 1e-5 under it.
    const ink = inkTop(glOf(el) as HTMLCanvasElement, 0, 1e5);
    expect(ink).not.toBeNull();
    const [hi, lo] = [Math.min(...dashed), Math.max(...dashed)];
    expect(hi).toBeLessThan((ink as { y: number }).y);
    expect(lo).toBeGreaterThan((ink as { y: number }).y);
  });

  it("draws points with no group in the muted colour, past the colours given", () => {
    const el = box();
    make(
      el,
      {
        columns: {
          chrom: ["1", "5", "9"],
          start: [5e7, 5e7, 5e7],
          value: [2, 2, 2],
          group: ["a", "b", null],
        },
        meta: {
          groups: ["a", "b"],
          groupColors: ["#ff0000", "#00ff00", "#0000ff", "#ffff00"],
        },
      },
      { kind: "points", assembly: "hg38", pointSize: 14 },
    );
    const [red, green, blue, muted] = pixelsOf(glOf(el) as HTMLCanvasElement, [
      "255,0,0",
      "0,255,0",
      "0,0,255",
      rgbOf(defaultTheme.muted),
    ]);
    expect(red).toBeGreaterThan(20);
    expect(green).toBeGreaterThan(20);
    expect(blue).toBe(0);
    expect(muted).toBeGreaterThan(20);
  });

  it("draws 300 groups in the colours of their legend", () => {
    const n = 300;
    const groups = Array.from({ length: n }, (_, k) => `g${k}`);
    const hex = (v: number) => v.toString(16).padStart(2, "0");
    const colours = groups.map(
      (_, k) =>
        `#${hex((k * 37) % 256)}${hex((k * 91 + 17) % 256)}${hex((k * 53 + 40) % 256)}`,
    );
    const len = hg38.lengths[0] as number;
    const el = box(900, 560);
    const p = make(
      el,
      {
        columns: {
          chrom: groups.map(() => "1"),
          start: groups.map((_, k) => ((k % 20) + 0.5) * (len / 20)),
          value: groups.map((_, k) => Math.floor(k / 20)),
          group: groups,
        },
        meta: { groups, groupColors: colours },
      },
      {
        kind: "points",
        assembly: "hg38",
        chromosomes: ["1"],
        yDomain: [-1, 15],
        pointSize: 10,
        legendPosition: "right",
      },
    );
    const a = pageArea(p, el);
    const gl = glOf(el) as HTMLCanvasElement;
    for (const k of [0, 100, 254, 255, 256, 257, 280, 299]) {
      const x = pageX(p, el, ((k % 20) + 0.5) * (len / 20));
      const y = a.top + a.height - ((Math.floor(k / 20) + 1) / 16) * a.height;
      expect([k, pixelAt(gl, x, y)]).toEqual([k, rgbOf(colours[k] as string)]);
      const swatch = el.querySelector(`[data-legend-key="g${k}"] rect`);
      if (swatch) {
        expect(swatch.getAttribute("fill")).toBe(colours[k]);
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

  it("marks the kataegis foci with a bracket each, no two texts on each other", () => {
    const el = box(1000, 480);
    const p = make(el, rain.data, rain.options);
    const brackets = () => el.querySelectorAll("[data-genome-bracket]").length;
    const regions = () =>
      Array.from(el.querySelectorAll("[data-genome-region]")).map(
        (t) => t.textContent,
      );
    // Seven foci: five on chromosome 8, close enough at the whole genome
    // that their brackets meet, so the texts that have no room are left out.
    expect(brackets()).toBeGreaterThan(0);
    const whole = regions();
    expect(whole).toContain("chr8, 6.4 kb");
    expect(whole).toContain("chr17, 4.1 kb");
    expect(whole.length).toBeLessThan(7);
    let r = checkTexts(el, defaultTheme.axis);
    expect([r.overlaps, r.outside, r.onAxis]).toEqual([[], [], []]);
    // The brackets sit over the plot, clear of the points.
    const a = pageArea(p, el);
    for (const b of el.querySelectorAll("[data-genome-bracket]")) {
      expect(b.getBoundingClientRect().bottom).toBeLessThanOrEqual(a.top);
    }
    // Chromosome 8 alone: the foci at 98.1, 98.4 and 98.5 Mb, 124.1 Mb
    // and 136.1 Mb have room for more of their texts.
    const hg19 = genomeLayout(ASSEMBLIES.hg19);
    const g8 = (hg19.offsets[hg19.index.get("8") as number] as number) + 5e7;
    dblclickAt(el, pageX(p, el, g8), a.top + a.height / 2);
    const on8 = regions();
    expect(on8).toEqual(
      expect.arrayContaining(["chr8, 6.4 kb", "chr8, 2.3 kb"]),
    );
    expect(on8.every((s) => (s as string).startsWith("chr8, "))).toBe(true);
    r = checkTexts(el, defaultTheme.axis);
    expect([r.overlaps, r.outside, r.onAxis]).toEqual([[], [], []]);
    // Without foci there is no lane.
    p.setData({ ...rain.data, meta: { groups: rain.data.meta?.groups } });
    expect(brackets()).toBe(0);
    expect(regions()).toEqual([]);
  });

  it("leaves out the labels at 0 or below on a log scale", () => {
    const el = box();
    make(
      el,
      {
        columns: {
          chrom: ["1", "2", "3"],
          start: [1e6, 3e6, 5e6],
          value: [10, 100, 1000],
        },
        meta: {
          labelChrom: ["1", "2", "3"],
          labelPos: [1e6, 3e6, 5e6],
          labelText: ["at zero", "below zero", "at 1000"],
          labelValue: [0, -5, 1000],
        },
      },
      { kind: "points", yScale: "log", assembly: "hg19" },
    );
    expect(labelsOf(el).map((t) => t.textContent)).toEqual(["at 1000"]);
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
