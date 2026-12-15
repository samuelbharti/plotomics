import { afterEach, describe, expect, it } from "vitest";
import gwasMeta from "../../../docs/data/gwas-t2d.json";
import cnFile from "../../../docs/data/laml-cn.json";
import variantsFile from "../../../docs/data/laml-variants.json";
import {
  type GwasMeta,
  type LamlCn,
  type LamlVariants,
  cnHeatmapScale,
  gwasManhattan,
  karyotypeScale,
  lamlCohortSegments,
  manhattanScale,
  readGwas,
  segmentsScale,
} from "../../dev/real-data.js";
import {
  type GenomeInstance,
  createGenome,
} from "../../src/components/genome.js";
import { createKaryotype } from "../../src/components/karyotype.js";
import { defaultTheme } from "../../src/core/index.js";
import { canvasPNG, drawnPixels } from "./helpers.js";
import { checkTexts } from "./overlap.js";

// The genome plot at the size of a cohort: the 6,470 segments of the 191
// TCGA LAML patients, and 500,000 segments of those patients drawn again
// with their breakpoints and means moved a little; and 1,000,000 points of
// a Manhattan plot, drawn from the variants of a type 2 diabetes GWAS. The
// first draw, a hover and a zoom stay quick, and no two names on the axis
// overlap.

let plots: { destroy(): void }[] = [];
afterEach(() => {
  for (const p of plots) p.destroy();
  plots = [];
  document.body.replaceChildren();
});

function box(width = 1000, height = 480): HTMLElement {
  const el = document.createElement("div");
  el.style.cssText = `width:${width}px;height:${height}px;`;
  document.body.appendChild(el);
  return el;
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

/** The first tooltip over a grid of points across the plot area. */
function firstTip(p: GenomeInstance, el: HTMLElement): string {
  const a = p.plotArea();
  const r = el.getBoundingClientRect();
  for (let j = 0; j < 40; j += 1) {
    for (let i = 0; i < 40; i += 1) {
      const tip = hover(
        el,
        r.left + a.left + ((i + 0.5) / 40) * a.width,
        r.top + a.top + ((j + 0.5) / 40) * a.height,
      );
      if (tip) return tip;
    }
  }
  return "";
}

const cn = cnFile as LamlCn;

/** The PNG of one canvas. */
const canvasOf = (c: HTMLCanvasElement): Promise<Blob | null> =>
  new Promise((resolve) => c.toBlob(resolve, "image/png"));

describe("the genome plot at scale", () => {
  it("draws every segment of the TCGA LAML cohort, by patient on hover", async () => {
    const el = box();
    const plot = lamlCohortSegments(cn);
    const p = createGenome(el, plot);
    plots.push(p);
    expect(await drawnPixels((await canvasPNG(el)) as Blob)).toBeGreaterThan(
      5000,
    );
    expect(firstTip(p, el)).toMatch(/TCGA-AB-\d{4}/);
    const r = checkTexts(el, defaultTheme.axis);
    expect([r.overlaps, r.outside, r.onAxis]).toEqual([[], [], []]);
  });

  it("draws 500,000 segments, hovers and zooms them quickly", async () => {
    const plot = segmentsScale(cn, 500_000);
    expect(plot.data.columns.value).toHaveLength(500_000);
    const el = box();
    const t0 = performance.now();
    const p = createGenome(el, plot);
    plots.push(p);
    const firstMs = performance.now() - t0;
    expect(await drawnPixels((await canvasPNG(el)) as Blob)).toBeGreaterThan(
      20_000,
    );
    // The first hover builds the map of what is under each pixel.
    const t1 = performance.now();
    const tip = firstTip(p, el);
    const hoverMs = performance.now() - t1;
    expect(tip).toMatch(/TCGA-AB-\d{4}\.\d+/);
    // A wheel step redraws the marks in view.
    const a = p.plotArea();
    const r = el.getBoundingClientRect();
    const t2 = performance.now();
    el.querySelector("canvas")?.dispatchEvent(
      new WheelEvent("wheel", {
        deltaY: -500,
        clientX: r.left + a.left + a.width / 2,
        clientY: r.top + a.top + a.height / 2,
        bubbles: true,
        cancelable: true,
      }),
    );
    const zoomMs = performance.now() - t2;
    expect(p.view()[1] - p.view()[0]).toBeLessThan(3e9);
    const c = checkTexts(el, defaultTheme.axis);
    expect([c.overlaps, c.outside, c.onAxis]).toEqual([[], [], []]);
    // Loose bounds for a shared CI machine; a fast desktop takes about a
    // tenth of each.
    expect(firstMs).toBeLessThan(5000);
    expect(hoverMs).toBeLessThan(3000);
    expect(zoomMs).toBeLessThan(2000);
  });

  it("draws 1,000,000 points of a Manhattan plot, hovers and zooms them quickly", async () => {
    const { default: url } = await import(
      "../../../docs/data/gwas-t2d.bin?url"
    );
    const buf = await (await fetch(url)).arrayBuffer();
    const plot = manhattanScale(readGwas(gwasMeta as GwasMeta, buf), 1_000_000);
    expect(plot.data.columns.value).toHaveLength(1_000_000);
    const el = box();
    const t0 = performance.now();
    const p = createGenome(el, plot);
    plots.push(p);
    const firstMs = performance.now() - t0;
    // The points are on the WebGL canvas over the canvas of the axes.
    const gl = el.querySelectorAll("canvas")[1] as HTMLCanvasElement;
    expect(await drawnPixels((await canvasOf(gl)) as Blob)).toBeGreaterThan(
      20_000,
    );
    const t1 = performance.now();
    const tip = firstTip(p, el);
    const hoverMs = performance.now() - t1;
    expect(tip).toMatch(/^<b>chr\d+:[\d,]+<\/b>/);
    const a = p.plotArea();
    const r = el.getBoundingClientRect();
    const t2 = performance.now();
    el.querySelector("canvas")?.dispatchEvent(
      new WheelEvent("wheel", {
        deltaY: -500,
        clientX: r.left + a.left + a.width / 2,
        clientY: r.top + a.top + a.height / 2,
        bubbles: true,
        cancelable: true,
      }),
    );
    const zoomMs = performance.now() - t2;
    expect(p.view()[1] - p.view()[0]).toBeLessThan(3e9);
    const c = checkTexts(el, defaultTheme.axis);
    expect([c.overlaps, c.outside, c.onAxis]).toEqual([[], [], []]);
    expect(firstMs).toBeLessThan(5000);
    expect(hoverMs).toBeLessThan(3000);
    expect(zoomMs).toBeLessThan(2000);
  });

  it("pans 1,000,000 labelled points about as fast as unlabelled ones", async () => {
    const { default: url } = await import(
      "../../../docs/data/gwas-t2d.bin?url"
    );
    const buf = await (await fetch(url)).arrayBuffer();
    const g = readGwas(gwasMeta as GwasMeta, buf);
    const plot = manhattanScale(g, 1_000_000);
    // The lead variants of the GWAS, labelled over the points.
    const meta = gwasManhattan(g).data.meta;
    /** The median time of a drag of the plot, after zooming in. */
    const panMs = (labelled: boolean) => {
      const el = box();
      const p = createGenome(el, {
        data: { ...plot.data, meta: labelled ? meta : {} },
        options: plot.options,
      });
      plots.push(p);
      const a = p.plotArea();
      const r = el.getBoundingClientRect();
      const x = r.left + a.left + a.width / 2;
      const y = r.top + a.top + a.height / 2;
      const canvas = el.querySelector("canvas") as HTMLCanvasElement;
      for (let k = 0; k < 2; k += 1) {
        canvas.dispatchEvent(
          new WheelEvent("wheel", {
            deltaY: -500,
            clientX: x,
            clientY: y,
            bubbles: true,
            cancelable: true,
          }),
        );
      }
      const times: number[] = [];
      for (let k = 0; k < 15; k += 1) {
        const t = performance.now();
        canvas.dispatchEvent(
          new MouseEvent("mousedown", {
            clientX: x,
            clientY: y,
            bubbles: true,
          }),
        );
        el.dispatchEvent(
          new MouseEvent("mousemove", {
            clientX: x + (k % 2 ? -30 : 30),
            clientY: y,
            bubbles: true,
          }),
        );
        window.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
        times.push(performance.now() - t);
      }
      const shown = el.querySelectorAll("[data-genome-label]").length;
      times.sort((u, v) => u - v);
      return { ms: times[Math.floor(times.length / 2)] as number, shown };
    };
    const plain = panMs(false);
    const labelled = panMs(true);
    expect(labelled.shown).toBeGreaterThan(0);
    // Labels read only the points near the edges of the view and of the
    // pixel columns, not every point at each frame.
    expect(labelled.ms).toBeLessThan(3 * plain.ms + 8);
  });

  it("moves the pointer over 150,000 segments of thousands of patients quickly", () => {
    const plot = segmentsScale(cn, 150_000);
    const cols = plot.data.columns;
    const el = box();
    const p = createGenome(el, {
      data: { columns: { ...cols, group: cols.label } },
      options: plot.options,
    });
    plots.push(p);
    // The first hover builds the map of what is under each pixel.
    expect(firstTip(p, el)).toMatch(/TCGA-AB-\d{4}\.\d+/);
    // Each move onto another patient fades the others. That redraw moves
    // no mark, so the map is not built again: count the maps built, each
    // an Int32Array with one entry per pixel of the plot box.
    const a = p.plotArea();
    const r = el.getBoundingClientRect();
    const Base = globalThis.Int32Array;
    const least = Math.floor(a.width * a.height);
    let built = 0;
    class Counted extends Base {
      constructor(...args: unknown[]) {
        super(...(args as [number]));
        if (typeof args[0] === "number" && args[0] >= least) built += 1;
      }
    }
    globalThis.Int32Array = Counted as Int32ArrayConstructor;
    const seen = new Set<string>();
    const t0 = performance.now();
    try {
      for (let j = 0; j < 8; j += 1) {
        for (let i = 0; i < 40; i += 1) {
          const tip = hover(
            el,
            r.left + a.left + ((i + 0.5) / 40) * a.width,
            r.top + a.top + ((j + 0.5) / 8) * a.height,
          );
          const m = /TCGA-AB-\d{4}\.\d+/.exec(tip);
          if (m) seen.add(m[0]);
        }
      }
    } finally {
      globalThis.Int32Array = Base;
    }
    const sweepMs = performance.now() - t0;
    expect(seen.size).toBeGreaterThan(20);
    expect(built).toBe(0);
    // About 70 ms a patient on a fast desktop, most of it the redraw of
    // the 150,000 segments; a loose bound for a shared CI machine.
    expect(sweepMs / seen.size).toBeLessThan(400);
  });

  it("draws the copy number of 2,000 patients as a heatmap, hovers and zooms it quickly", async () => {
    const plot = cnHeatmapScale(cn, 2000);
    expect(plot.data.meta?.groups).toHaveLength(2000);
    const el = box(1000, 600);
    const t0 = performance.now();
    const p = createGenome(el, plot);
    plots.push(p);
    const firstMs = performance.now() - t0;
    expect(await drawnPixels((await canvasPNG(el)) as Blob)).toBeGreaterThan(
      100_000,
    );
    // The first hover sorts the segments of each row by their start.
    const t1 = performance.now();
    const tip = firstTip(p, el);
    const hoverMs = performance.now() - t1;
    expect(tip).toMatch(/^<b>TCGA-AB-\d{4}\.\d+<\/b>/);
    expect(tip).toContain("segment mean: ");
    const a = p.plotArea();
    const r = el.getBoundingClientRect();
    const t2 = performance.now();
    el.querySelector("canvas")?.dispatchEvent(
      new WheelEvent("wheel", {
        deltaY: -500,
        clientX: r.left + a.left + a.width / 2,
        clientY: r.top + a.top + a.height / 2,
        bubbles: true,
        cancelable: true,
      }),
    );
    const zoomMs = performance.now() - t2;
    expect(p.view()[1] - p.view()[0]).toBeLessThan(2.5e9);
    const c = checkTexts(el, defaultTheme.axis);
    expect([c.overlaps, c.outside, c.onAxis]).toEqual([[], [], []]);
    // Loose bounds for a shared CI machine; a fast desktop takes about a
    // tenth of each.
    expect(firstMs).toBeLessThan(3000);
    expect(hoverMs).toBeLessThan(3000);
    expect(zoomMs).toBeLessThan(2000);
  });
});

describe("the karyotype at scale", () => {
  it("draws 100,000 variants with their strip, hovers and lays them out again quickly", async () => {
    const plot = karyotypeScale(variantsFile as LamlVariants, 100_000);
    expect(plot.data.columns.chrom).toHaveLength(100_000);
    const el = box(1000, 600);
    const t0 = performance.now();
    const p = createKaryotype(el, plot);
    plots.push(p);
    const firstMs = performance.now() - t0;
    expect(await drawnPixels((await canvasPNG(el)) as Blob)).toBeGreaterThan(
      20_000,
    );
    // The first tooltip over a grid of points across the plot.
    const r = el.getBoundingClientRect();
    const t1 = performance.now();
    let tip = "";
    for (let j = 0; j < 60 && !tip; j += 1) {
      for (let i = 0; i < 60 && !tip; i += 1) {
        tip = hover(
          el,
          r.left + ((i + 0.5) / 60) * r.width,
          r.top + ((j + 0.5) / 60) * r.height,
        );
      }
    }
    const hoverMs = performance.now() - t1;
    expect(tip).toMatch(/chr[\dXY]+:[\d,]+/);
    const t2 = performance.now();
    p.setOptions({ layout: "stacked" });
    const layoutMs = performance.now() - t2;
    const c = checkTexts(el, defaultTheme.axis);
    expect([c.overlaps, c.outside, c.onAxis]).toEqual([[], [], []]);
    expect(firstMs).toBeLessThan(3000);
    expect(hoverMs).toBeLessThan(3000);
    expect(layoutMs).toBeLessThan(3000);
  });
});
