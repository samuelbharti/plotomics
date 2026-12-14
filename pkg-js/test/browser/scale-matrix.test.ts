/**
 * The heatmap, the Hi-C map and the dot plot at omics scale: a 1000 x 1000
 * expression matrix, a contact map of 1024 bins and 200 genes across 50
 * groups. The checks are that each draws, hovers, moves its colour bar to
 * every position, takes a new padding as a resize does, resets its view
 * and exports. Nothing here asserts on time.
 */
import { afterEach, describe, expect, it } from "vitest";
import { createDotplot } from "../../src/components/dotplot.js";
import { createHeatmap } from "../../src/components/heatmap.js";
import { createHic } from "../../src/components/hic.js";
import type { PlotomicsInstance } from "../../src/core/index.js";

/** A seeded generator, so every run draws the same data. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function container(width: number, height: number): HTMLElement {
  const el = document.createElement("div");
  el.style.cssText = `width:${width}px;height:${height}px;`;
  document.body.appendChild(el);
  return el;
}

let instances: PlotomicsInstance<unknown>[] = [];
afterEach(() => {
  for (const p of instances) p.destroy();
  instances = [];
});

/** The tooltip text after a move to a point of the first canvas. */
function hover(el: HTMLElement, fx: number, fy: number): string {
  const r = (
    el.querySelector("canvas") as HTMLCanvasElement
  ).getBoundingClientRect();
  el.dispatchEvent(
    new MouseEvent("mousemove", {
      clientX: r.left + fx * r.width,
      clientY: r.top + fy * r.height,
      bubbles: true,
    }),
  );
  const tip = Array.from(el.children).find((c) => c.tagName === "DIV");
  return tip?.textContent ?? "";
}

/** The box of the colour bar, a rect filled with its gradient. */
function bar(el: HTMLElement): DOMRect | undefined {
  return Array.from(el.querySelectorAll("svg rect"))
    .find((r) => (r.getAttribute("fill") ?? "").startsWith("url("))
    ?.getBoundingClientRect();
}

/** Every text of the overlay stays inside the widget. */
function textsInside(el: HTMLElement) {
  const box = el.getBoundingClientRect();
  for (const t of Array.from(el.querySelectorAll("svg text"))) {
    const r = t.getBoundingClientRect();
    expect(r.left, t.textContent ?? "").toBeGreaterThanOrEqual(box.left - 1);
    expect(r.right, t.textContent ?? "").toBeLessThanOrEqual(box.right + 1);
    expect(r.top, t.textContent ?? "").toBeGreaterThanOrEqual(box.top - 1);
    expect(r.bottom, t.textContent ?? "").toBeLessThanOrEqual(box.bottom + 1);
  }
}

describe("heatmap at 1000 x 1000", () => {
  const n = 1000;
  const random = rng(11);
  const values = new Float32Array(n * n);
  for (let i = 0; i < values.length; i += 1) values[i] = random() * 4 - 2;
  const data = {
    columns: { values: values as unknown as number[] },
    meta: {
      nrows: n,
      ncols: n,
      rowLabels: Array.from({ length: n }, (_, i) => `GENE${i}`),
      colLabels: Array.from({ length: n }, (_, j) => `S${j}`),
    },
  };

  it("draws, hovers, moves its colour bar, takes a padding and exports", async () => {
    const el = container(1000, 700);
    const plot = createHeatmap(el, { data });
    instances.push(plot);
    expect(hover(el, 0.5, 0.5)).toMatch(/GENE\d+/);
    const right = (el.querySelector("canvas") as HTMLCanvasElement).clientWidth;
    for (const position of ["bottom", "top"] as const) {
      plot.setOptions({ legendPosition: position });
      const canvas = el.querySelector("canvas") as HTMLCanvasElement;
      expect(canvas.clientWidth).toBeGreaterThan(right);
      expect((bar(el) as DOMRect).width).toBeGreaterThan(
        (bar(el) as DOMRect).height,
      );
      textsInside(el);
    }
    plot.setOptions({ legendPosition: "none" });
    expect(bar(el)).toBeUndefined();
    // A new padding, as the titles set it, shrinks the matrix.
    const wide = (el.querySelector("canvas") as HTMLCanvasElement).clientWidth;
    plot.setOptions({ theme: { padding: 40 } });
    expect(
      (el.querySelector("canvas") as HTMLCanvasElement).clientWidth,
    ).toBeLessThan(wide);
    expect(plot.exportSVG?.()).toMatch(/<image/);
    const png = (await plot.exportPNG?.(1)) as Blob;
    expect(png.size).toBeGreaterThan(0);
  });
});

describe("hic at 1024 bins", () => {
  const n = 1024;
  const values = new Float64Array(n * n);
  for (let a = 0; a < n; a += 1) {
    for (let b = 0; b < n; b += 1) {
      values[a * n + b] = 1000 / (Math.abs(a - b) + 1) ** 1.1;
    }
  }
  const data = {
    columns: { values: values as unknown as number[] },
    meta: { n, binSize: 10_000, chrom: "chr2" },
  };

  it("draws, hovers, moves its colour bar, resets its view and exports", async () => {
    const el = container(900, 700);
    const plot = createHic(el, { data });
    instances.push(plot);
    expect(hover(el, 0.5, 0.5)).toContain("contacts");
    for (const position of ["bottom", "top", "right"] as const) {
      plot.setOptions({ legendPosition: position });
      expect(bar(el)).toBeDefined();
      textsInside(el);
    }
    // Zoom in on the middle, then reset: the view goes home in a moment.
    const canvas = el.querySelector("canvas") as HTMLCanvasElement;
    const frame = (
      el.querySelector('svg rect[fill="none"]') as SVGRectElement
    ).getBoundingClientRect();
    const ticks = () =>
      Array.from(el.querySelectorAll('svg text[text-anchor="middle"]'))
        .map((t) => t.textContent)
        .join(" ");
    const home = ticks();
    for (let i = 0; i < 8; i += 1) {
      canvas.dispatchEvent(
        new WheelEvent("wheel", {
          deltaY: -200,
          clientX: frame.left + frame.width / 2,
          clientY: frame.top + frame.height / 2,
          bubbles: true,
          cancelable: true,
        }),
      );
    }
    expect(ticks()).not.toBe(home);
    (plot as unknown as { resetView(): void }).resetView();
    await expect.poll(ticks, { timeout: 2000 }).toBe(home);
    plot.setOptions({ theme: { padding: 40 } });
    expect(plot.exportSVG?.()).toMatch(/<image/);
    const png = (await plot.exportPNG?.(1)) as Blob;
    expect(png.size).toBeGreaterThan(0);
  });
});

describe("dotplot of 200 genes across 50 groups", () => {
  const random = rng(13);
  const gene: string[] = [];
  const cluster: string[] = [];
  const pct: number[] = [];
  const value: number[] = [];
  for (let g = 0; g < 200; g += 1) {
    for (let c = 0; c < 50; c += 1) {
      gene.push(`GENE${g}`);
      cluster.push(`cluster ${c}`);
      pct.push(random() * 100);
      value.push(random() * 3);
    }
  }
  const data = { columns: { gene, cluster, pct, value } };

  it("draws, hovers, moves its legends, takes a padding and exports", async () => {
    const el = container(1000, 800);
    const plot = createDotplot(el, { data });
    instances.push(plot);
    expect(hover(el, 0.4, 0.4)).toMatch(/GENE\d+/);
    for (const position of ["bottom", "top", "right"] as const) {
      plot.setOptions({ legendPosition: position });
      expect(bar(el)).toBeDefined();
      expect(el.querySelectorAll("svg circle").length).toBeGreaterThan(0);
      textsInside(el);
    }
    plot.setOptions({ legendPosition: "none" });
    expect(bar(el)).toBeUndefined();
    plot.setOptions({ theme: { padding: 40 } });
    expect(plot.exportSVG?.()).toMatch(/<image/);
    const png = (await plot.exportPNG?.(1)) as Blob;
    expect(png.size).toBeGreaterThan(0);
  });
});
