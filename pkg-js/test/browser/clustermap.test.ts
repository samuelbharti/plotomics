import { afterEach, describe, expect, it, vi } from "vitest";
import { createClustermap } from "../../src/components/clustermap.js";
import { linkageTree } from "../../src/components/clustermap-hclust.js";
import {
  type PlotomicsInstance,
  defaultTheme,
  ramp,
  textSizes,
  textWidth,
  viridis,
} from "../../src/core/index.js";

// Count the clustering runs; the real clustering still runs.
vi.mock("../../src/components/clustermap-hclust.js", { spy: true });

function container(width = 600, height = 480) {
  const el = document.createElement("div");
  el.style.cssText = `width:${width}px;height:${height}px;`;
  document.body.appendChild(el);
  return el;
}

function svgTexts(el: HTMLElement): string[] {
  return Array.from(el.querySelectorAll("svg text")).map(
    (t) => t.textContent ?? "",
  );
}

/** The tick labels of the colour bars, top first. */
function rampTicks(el: HTMLElement): SVGTextElement[] {
  return (
    Array.from(
      el.querySelectorAll("svg text[data-ramp-tick]"),
    ) as SVGTextElement[]
  ).sort((a, b) => Number(a.getAttribute("y")) - Number(b.getAttribute("y")));
}

/** RGB of the heatmap canvas at a fraction of its width and height. */
function cellPixel(el: HTMLElement, fx: number, fy: number): number[] {
  const c = el.querySelector("canvas") as HTMLCanvasElement;
  const ctx = c.getContext("2d") as CanvasRenderingContext2D;
  const d = ctx.getImageData(
    Math.floor(fx * c.width),
    Math.floor(fy * c.height),
    1,
    1,
  ).data;
  return [d[0] as number, d[1] as number, d[2] as number];
}

/** The colour bar's gradient stops, low end first. */
function stops(el: HTMLElement): string[] {
  return Array.from(el.querySelectorAll("linearGradient stop")).map(
    (s) => s.getAttribute("stop-color") ?? "",
  );
}

function hex(rgb: number[]): string {
  return `#${rgb.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

/**
 * Runs of pixels down column `x` of an image, from row `y0` up to row `y1`,
 * whose colour passes `hit`.
 */
function columnRuns(
  image: CanvasImageSource,
  width: number,
  height: number,
  x: number,
  hit: (rgb: number[]) => boolean,
  y0 = 0,
  y1 = height,
): number {
  const c = document.createElement("canvas");
  c.width = width;
  c.height = height;
  const ctx = c.getContext("2d") as CanvasRenderingContext2D;
  ctx.drawImage(image, 0, 0);
  const d = ctx.getImageData(Math.floor(x), 0, 1, height).data;
  let runs = 0;
  let inRun = false;
  for (let y = Math.floor(y0); y < Math.floor(y1); y += 1) {
    const on = hit([
      d[y * 4] as number,
      d[y * 4 + 1] as number,
      d[y * 4 + 2] as number,
    ]);
    if (on && !inRun) runs += 1;
    inRun = on;
  }
  return runs;
}

/** Any colour but that of 0 in viridis or white. */
function lit(rgb: number[]): boolean {
  const [r, g, b] = rgb;
  return (
    !(r === 68 && g === 1 && b === 84) && !(r === 255 && g === 255 && b === 255)
  );
}

/** A matrix of 0 with 1 in the given rows. */
function withRows(nrows: number, ncols: number, rows: number[]) {
  const values = new Float32Array(nrows * ncols);
  for (const r of rows) values.fill(1, r * ncols, (r + 1) * ncols);
  return values;
}

let instances: PlotomicsInstance<unknown>[] = [];
afterEach(() => {
  for (const i of instances) i.destroy();
  instances = [];
  document.body.replaceChildren();
});

describe("clustermap in a browser", () => {
  it("draws every row once when a row has a missing cell", () => {
    // The issue's matrix, with R's null for the NaN.
    const el = container();
    instances.push(
      createClustermap(el, {
        data: {
          columns: {
            values: [0, 0, 1, 1, null, 5, 10, 10] as unknown as number[],
          },
          meta: {
            nrows: 4,
            ncols: 2,
            rowLabels: ["r0", "r1", "r2", "r3"],
            colLabels: ["c0", "c1"],
          },
        },
      }),
    );
    const texts = svgTexts(el);
    for (const label of ["r0", "r1", "r2", "r3", "c0", "c1"]) {
      expect(texts.filter((t) => t === label)).toHaveLength(1);
    }
    expect(texts).toContain("NA");
    // Somewhere on the heatmap is the grey of the missing cell.
    let grey = false;
    for (let r = 0; r < 4 && !grey; r += 1) {
      for (let c = 0; c < 2 && !grey; c += 1) {
        const [R, G, B] = cellPixel(el, (c + 0.5) / 2, (r + 0.5) / 4);
        grey = R === 0xbb && G === 0xbb && B === 0xbb;
      }
    }
    expect(grey).toBe(true);
  });

  it("clusters again only when the data or a clustering option changes", () => {
    const values = Float32Array.from(
      { length: 8 * 5 },
      (_, i) => (i * 37) % 11,
    );
    const data = () => ({
      columns: { values: values.slice() },
      meta: { nrows: 8, ncols: 5 },
    });
    const all = {
      metric: "euclidean" as const,
      linkage: "average" as const,
      zScore: false,
      clusterRows: true,
      clusterCols: true,
      colormap: "viridis" as const,
      showLabels: true,
      legendTitle: "value",
    };
    const el = container();
    const runs = vi.mocked(linkageTree);
    runs.mockClear();
    const plot = createClustermap(el, { data: data(), options: all });
    instances.push(plot);
    expect(runs).toHaveBeenCalledTimes(2);
    // A Shiny re-render: the same data again, then every option.
    const rerender = (opts: typeof all) => {
      runs.mockClear();
      plot.setData(data());
      plot.setOptions(opts);
      return runs.mock.calls.length;
    };
    expect(rerender({ ...all, showLabels: false, legendTitle: "expr" })).toBe(
      0,
    );
    expect(rerender({ ...all, colormap: "rdbu" as never })).toBe(0);
    expect(rerender({ ...all, metric: "correlation" as never })).toBe(2);
    // Turning row clustering off leaves the columns as they were.
    expect(
      rerender({ ...all, metric: "correlation" as never, clusterRows: false }),
    ).toBe(0);
    // New values cluster again.
    runs.mockClear();
    values[0] = 99;
    plot.setData(data());
    expect(runs).toHaveBeenCalledTimes(1);
    expect(svgTexts(el).some((t) => t.startsWith("value"))).toBe(true);
  });

  it("keeps the NA key inside a narrow widget", () => {
    const el = container(300, 400);
    instances.push(
      createClustermap(el, {
        data: {
          columns: {
            values: [0, 0, 1, 1, null, 5, 10, 10] as unknown as number[],
          },
          meta: { nrows: 4, ncols: 2 },
        },
      }),
    );
    const na = Array.from(el.querySelectorAll("svg text")).find(
      (t) => t.textContent === "NA",
    ) as SVGTextElement;
    const b = na.getBBox();
    expect(b.x + b.width).toBeLessThanOrEqual(300);
  });

  it("gives each clustermap on a page its own colour bar gradient", () => {
    const a = container();
    const b = container();
    const data = {
      columns: { values: [1, 2, 3, 4] },
      meta: { nrows: 2, ncols: 2 },
    };
    instances.push(
      createClustermap(a, { data }),
      createClustermap(b, { data, options: { colormap: "rdbu" } }),
    );
    const idA = a.querySelector("linearGradient")?.getAttribute("id");
    const idB = b.querySelector("linearGradient")?.getAttribute("id");
    expect(idA).toBeTruthy();
    expect(idA).not.toBe(idB);
  });

  it("draws labels only where it made room for them", () => {
    const el = container(800, 560);
    // Rows tall enough for 11 px labels on their own, but not with the
    // column labels' gutter as well.
    const nrows = 40;
    const ncols = 70;
    instances.push(
      createClustermap(el, {
        data: {
          columns: {
            values: Array.from({ length: nrows * ncols }, (_, i) =>
              Math.sin(i * 0.37),
            ),
          },
          meta: {
            nrows,
            ncols,
            rowLabels: Array.from({ length: nrows }, (_, i) => `gene_${i}`),
            colLabels: Array.from({ length: ncols }, (_, j) => `sample_${j}`),
          },
        },
      }),
    );
    const box = el.getBoundingClientRect();
    const bar = Array.from(el.querySelectorAll("svg rect")).find((r) =>
      (r.getAttribute("fill") ?? "").startsWith("url("),
    ) as SVGRectElement;
    const barLeft = bar.getBoundingClientRect().left;
    const labels = Array.from(el.querySelectorAll("svg text")).filter((t) =>
      /^(gene|sample)|\u2026$/.test(t.textContent ?? ""),
    );
    expect(labels.length).toBeGreaterThan(0);
    for (const t of labels) {
      const r = t.getBoundingClientRect();
      // Before the fix one-letter stubs ran over the bar and off the bottom.
      expect(t.textContent).not.toMatch(/^.\u2026$/);
      expect(r.bottom).toBeLessThanOrEqual(box.bottom);
      if ((t.textContent ?? "").startsWith("gene")) {
        expect(r.right).toBeLessThanOrEqual(barLeft);
      }
    }
  });

  it("keeps a usable heatmap in a narrow widget with long row labels", () => {
    const el = container(250, 480);
    instances.push(
      createClustermap(el, {
        data: {
          columns: { values: Array.from({ length: 60 }, (_, i) => i % 7) },
          meta: {
            nrows: 10,
            ncols: 6,
            rowLabels: Array.from(
              { length: 10 },
              (_, i) => `ENSG00000141517.17_TP53_${i}`,
            ),
          },
        },
      }),
    );
    const canvas = el.querySelector("canvas") as HTMLCanvasElement;
    // Before the fix the row labels took the width and left 1 px.
    expect(canvas.clientWidth).toBeGreaterThanOrEqual(60);
  });

  it("keeps a long legend title inside the widget, clear of the ticks", () => {
    const el = container(800, 560);
    const values = Array.from({ length: 24 }, (_, i) => -3000 + i * 87);
    instances.push(
      createClustermap(el, {
        data: { columns: { values }, meta: { nrows: 6, ncols: 4 } },
        options: {
          clusterCols: false,
          zScore: false,
          legendTitle: "log2 normalised expression across every sample",
        },
      }),
    );
    const texts = Array.from(el.querySelectorAll("svg text"));
    const title = texts.find((t) =>
      (t.textContent ?? "").startsWith("log2"),
    ) as SVGTextElement;
    const tr = title.getBoundingClientRect();
    const box = el.getBoundingClientRect();
    expect(tr.top).toBeGreaterThanOrEqual(box.top);
    expect(tr.bottom).toBeLessThanOrEqual(box.bottom);
    expect(tr.right).toBeLessThanOrEqual(box.right);
    // Every tick label of the colour bar, -3000 to -1000, sits under it.
    const ticks = rampTicks(el);
    expect(ticks.map((t) => t.textContent)).toContain("-2000");
    for (const t of ticks) {
      expect(t.getBoundingClientRect().top).toBeGreaterThanOrEqual(
        tr.bottom - 1,
      );
    }
  });

  it("labels the middle of a symmetric colour range 0", () => {
    const el = container(600, 480);
    // Held in float32, the two ends are not exactly opposite, so before the
    // fix their middle printed as a tiny number such as -2.4e-7.
    const values = Array.from(
      { length: 3500 },
      (_, i) => Math.sin(i * 0.37) * 3,
    );
    instances.push(
      createClustermap(el, {
        data: { columns: { values }, meta: { nrows: 50, ncols: 70 } },
      }),
    );
    expect(svgTexts(el)).toContain("0");
  });
});

describe("clustermap colours in a browser", () => {
  const flat = { clusterRows: false, clusterCols: false };

  it("paints the cells with the colour bar's ramp", () => {
    for (const colormap of ["ltc", "ltcdiv"] as const) {
      const el = container();
      instances.push(
        createClustermap(el, {
          data: {
            columns: { values: [-3, -1, 1, 3] },
            meta: { nrows: 2, ncols: 2 },
          },
          options: { ...flat, colormap },
        }),
      );
      const s = stops(el);
      // The lowest cell is the bottom of the bar, the highest its top.
      expect(hex(cellPixel(el, 0.25, 0.25)), colormap).toBe(s[0]);
      expect(hex(cellPixel(el, 0.75, 0.75)), colormap).toBe(s[s.length - 1]);
    }
  });

  it("centres ltcdiv on 0, as rdbu is", () => {
    const el = container();
    instances.push(
      createClustermap(el, {
        data: {
          columns: { values: [0, 1, 2, 3] },
          meta: { nrows: 2, ncols: 2 },
        },
        options: { ...flat, colormap: "ltcdiv" },
      }),
    );
    // The 0 cell takes the cream middle of the ramp, and the scale runs
    // from -3 to 3, labelled at -2, 0 and 2.
    expect(cellPixel(el, 0.25, 0.25)).toEqual([244, 238, 224]);
    expect(svgTexts(el)).toContain("-2");
    expect(svgTexts(el)).toContain("2");
  });

  it("draws z-scores with rdbu unless a colormap is given", () => {
    const data = {
      columns: { values: [1, 2, 3, 4, 5, 6] },
      meta: { nrows: 2, ncols: 3 },
    };
    const a = container();
    const b = container();
    instances.push(
      createClustermap(a, { data, options: { ...flat, zScore: true } }),
      createClustermap(b, {
        data,
        options: { ...flat, zScore: true, colormap: "viridis" },
      }),
    );
    expect(stops(a)[0]).toBe("#2166ac");
    // The middle column has z = 0, the white middle of rdbu.
    expect(cellPixel(a, 0.5, 0.25)).toEqual([247, 247, 247]);
    expect(stops(b)[0]).toBe("#440154");
  });

  it("keeps lone outlier rows when rows outnumber the heatmap's pixels", async () => {
    // 3000 rows in about 450 px: about 7 rows to a pixel.
    const nrows = 3000;
    const ncols = 3;
    const outliers = [600, 1201, 1802, 2403];
    const values = new Float32Array(nrows * ncols);
    for (const r of outliers) values.fill(1, r * ncols, (r + 1) * ncols);
    const el = container();
    const plot = createClustermap(el, {
      data: { columns: { values }, meta: { nrows, ncols } },
      options: { ...flat, showLabels: false },
    });
    instances.push(plot);
    // Each pixel shows the mean of its rows: an outlier row fades with the
    // rows it shares a pixel with, but does not take the colour of 0.
    const canvas = el.querySelector("canvas") as HTMLCanvasElement;
    expect(
      columnRuns(canvas, canvas.width, canvas.height, canvas.width / 2, lit),
    ).toBe(outliers.length);
    // The exported image draws them too; the scan stays inside the frame.
    const blob = (await plot.exportPNG(1)) as Blob;
    const png = await createImageBitmap(blob);
    const k = png.width / el.clientWidth;
    // The canvas sits inside the theme padding, which the PNG keeps.
    const c = canvas.getBoundingClientRect();
    const e = el.getBoundingClientRect();
    const x = (c.left - e.left + c.width / 2) * k;
    const y0 = (c.top - e.top + 2) * k;
    const y1 = (c.bottom - e.top - 2) * k;
    expect(columnRuns(png, png.width, png.height, x, lit, y0, y1)).toBe(
      outliers.length,
    );
  });

  it("keeps lone outlier rows that come second in a block of two", () => {
    const probe = container();
    const p0 = createClustermap(probe, {
      data: {
        columns: { values: new Float32Array(30) },
        meta: { nrows: 10, ncols: 3 },
      },
      options: { ...flat, showLabels: false },
    });
    const h = (probe.querySelector("canvas") as HTMLCanvasElement).height;
    p0.destroy();
    probe.remove();
    // Almost two rows to a pixel: blocks of two rows, and a few of one.
    const nrows = 2 * h - 1;
    const rows: number[] = [];
    for (const i of [
      Math.floor(h / 5),
      Math.floor((2 * h) / 5),
      Math.floor((3 * h) / 5),
    ]) {
      const r0 = Math.floor((i * nrows) / h);
      const r1 = Math.floor(((i + 1) * nrows) / h);
      if (r1 - r0 === 2) rows.push(r0 + 1);
    }
    expect(rows.length).toBeGreaterThan(0);
    const el = container();
    instances.push(
      createClustermap(el, {
        data: {
          columns: { values: withRows(nrows, 3, rows) },
          meta: { nrows, ncols: 3 },
        },
        options: { ...flat, showLabels: false },
      }),
    );
    const canvas = el.querySelector("canvas") as HTMLCanvasElement;
    expect(
      columnRuns(canvas, canvas.width, canvas.height, canvas.width / 2, lit),
    ).toBe(rows.length);
  });

  it("draws noise as its average, not pushed to the ends of the ramp", () => {
    const nrows = 5000;
    const ncols = 400;
    const values = new Float32Array(nrows * ncols);
    let s = 7;
    for (let i = 0; i < values.length; i += 1) {
      s = (s * 16807) % 2147483647;
      values[i] = s / 2147483647;
    }
    const el = container();
    instances.push(
      createClustermap(el, {
        data: { columns: { values }, meta: { nrows, ncols } },
        options: { ...flat, showLabels: false },
      }),
    );
    // Find each sampled pixel's place on the ramp from the nearest of 1001
    // colours along it.
    const ramp = Array.from({ length: 1001 }, (_, i) => viridis(i / 1000));
    const canvas = el.querySelector("canvas") as HTMLCanvasElement;
    const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
    const d = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    let n = 0;
    let ends = 0;
    for (let y = 0; y < canvas.height; y += 4) {
      for (let x = 0; x < canvas.width; x += 4) {
        const o = (y * canvas.width + x) * 4;
        let best = Infinity;
        let t = 0;
        for (let i = 0; i < ramp.length; i += 1) {
          const [r, g, b] = ramp[i] as [number, number, number];
          const dist =
            (r - (d[o] as number)) ** 2 +
            (g - (d[o + 1] as number)) ** 2 +
            (b - (d[o + 2] as number)) ** 2;
          if (dist < best) {
            best = dist;
            t = i / 1000;
          }
        }
        n += 1;
        if (t <= 0.05 || t >= 0.95) ends += 1;
      }
    }
    // In the data, the outer 5% at each end of the range hold 10% of the
    // cells; pooled to their means, fewer pixels reach those ends.
    expect(ends / n).toBeLessThan(0.1);
  });
});

describe("clustermap colour bar labels", () => {
  /** The colour bar's tick labels, top first, with the y of each. */
  function barLabels(el: HTMLElement): { text: string; y: number }[] {
    return rampTicks(el).map((t) => ({
      text: t.textContent ?? "",
      y: Number(t.getAttribute("y")),
    }));
  }

  it("labels round values in one format, each at its value", () => {
    // In R: clustermap(matrix(c(0.004, 3, 100, 1532, 7, 0.5, 22, 900, 1, 2,
    // 3, 4), 4, 3)), here row by row. Before the fix the bar read its raw
    // ends and middle in mixed formats: "1.5e+3", "766" and "4.0e-3".
    const el = container(600, 480);
    instances.push(
      createClustermap(el, {
        data: {
          columns: {
            values: [0.004, 7, 1, 3, 0.5, 2, 100, 22, 3, 1532, 900, 4],
          },
          meta: { nrows: 4, ncols: 3 },
        },
      }),
    );
    const bar = barLabels(el);
    expect(bar.map((b) => b.text)).toEqual(["1500", "1000", "500"]);
    // Equal steps in value are equal steps along the bar.
    const [a, b, c] = bar.map((l) => l.y) as [number, number, number];
    expect(b - a).toBeCloseTo(c - b, 1);
  });

  it("labels z-scores on round values about 0", () => {
    // Rows with one or two high values, whose z-scores reach 2.66. Before
    // the fix the bar read "2.66", "0" and "-2.66".
    const values: number[] = [];
    for (let r = 0; r < 4; r += 1) {
      const row = new Array(10).fill(0);
      row[r] = 2;
      row[r + 1] = 1;
      values.push(...row);
    }
    const el = container(600, 480);
    instances.push(
      createClustermap(el, {
        data: { columns: { values }, meta: { nrows: 4, ncols: 10 } },
        options: { zScore: true },
      }),
    );
    expect(barLabels(el).map((b) => b.text)).toEqual([
      "2",
      "1",
      "0",
      "-1",
      "-2",
    ]);
  });
});

describe("clustermap colour bar in a small widget", () => {
  /** A 6 x 4 matrix of evenly spread values from `lo` to `hi`. */
  const spread = (lo: number, hi: number) =>
    Array.from({ length: 24 }, (_, i) => lo + (i / 23) * (hi - lo));
  const make = (
    el: HTMLElement,
    values: number[],
    fontSize: number,
  ): PlotomicsInstance<unknown> =>
    createClustermap(el, {
      data: { columns: { values }, meta: { nrows: 6, ncols: 4 } },
      options: { theme: { fontSize } },
    });
  /** The colour bar's tick labels, the lowest value first. */
  const tickLabels = (el: HTMLElement) => rampTicks(el).reverse();
  const titleBox = (el: HTMLElement) =>
    (
      Array.from(el.querySelectorAll("svg text")).find(
        (t) => t.textContent === "value",
      ) as SVGTextElement
    ).getBoundingClientRect();

  it("keeps the heatmap and short exact labels for tiny values", () => {
    // Values of about 1e-15. Before the fix the labels were 17 characters
    // long, the colour bar gutter took the width, and at 300 x 300 px,
    // fontSize 20, the heatmap was 1 px wide.
    const values = spread(-3e-15, 6.2e-15);
    const small = container(300, 300);
    instances.push(make(small, values, 20));
    // The gutter takes at most its share in any font, and its labels sit
    // under the title.
    const canvas = small.querySelector("canvas") as HTMLCanvasElement;
    expect(canvas.clientWidth).toBeGreaterThanOrEqual(60);
    const title = titleBox(small);
    for (const t of tickLabels(small)) {
      expect(t.getBoundingClientRect().top).toBeGreaterThanOrEqual(
        title.bottom - 1,
      );
    }
    // With room for them, the labels are whole, in one power of ten.
    const wide = container(400, 300);
    instances.push(make(wide, values, 20));
    expect(tickLabels(wide).map((t) => t.textContent)).toEqual([
      "-2e-15",
      "0",
      "2e-15",
      "4e-15",
      "6e-15",
    ]);
  });

  it("keeps the heatmap, and the colour bar inside the widget, when its labels are long", () => {
    // A narrow range far from 0 has long labels in any form.
    const el = container(260, 300);
    instances.push(make(el, spread(1000, 1000.0002), 20));
    const canvas = el.querySelector("canvas") as HTMLCanvasElement;
    expect(canvas.clientWidth).toBeGreaterThanOrEqual(60);
    const title = titleBox(el);
    const box = el.getBoundingClientRect();
    expect(title.right).toBeLessThanOrEqual(box.right);
    for (const t of tickLabels(el)) {
      expect(t.textContent?.endsWith("\u2026")).toBe(true);
      expect(t.getBoundingClientRect().right).toBeLessThanOrEqual(box.right);
      expect(t.getBoundingClientRect().top).toBeGreaterThanOrEqual(
        title.bottom - 1,
      );
    }
  });

  it("keeps two labels on a short bar", () => {
    // 300 x 150 px, fontSize 16, values 850 to 1.2e6. Before the fix the
    // bar showed "500k" alone.
    const el = container(300, 150);
    instances.push(make(el, spread(850, 1.2e6), 16));
    expect(tickLabels(el).map((t) => t.textContent)).toEqual(["0.5M", "1.0M"]);
  });

  it("keeps the bottom label and the NA key inside a short widget", () => {
    // 300 x 120 px, fontSize 12, values 0 to 1. Before the fix the bar
    // kept its 40 px floor and its bottom label was cut at the last row.
    for (const values of [
      spread(0, 1),
      spread(0, 1).map((v, i) => (i === 5 ? Number.NaN : v)),
    ]) {
      const el = container(300, 120);
      instances.push(make(el, values, 12));
      const box = el.getBoundingClientRect();
      for (const t of Array.from(el.querySelectorAll("svg text, svg rect"))) {
        const r = t.getBoundingClientRect();
        expect(r.bottom, t.textContent || t.tagName).toBeLessThanOrEqual(
          box.bottom,
        );
      }
      expect(tickLabels(el).length).toBeGreaterThanOrEqual(1);
    }
  });
});

describe("clustermap colour bar labels too long for the gutter", () => {
  /** 12 evenly spread values from `lo` to `hi`, in 4 rows of 3. */
  const spread = (lo: number, hi: number) =>
    Array.from({ length: 12 }, (_, i) => lo + (i / 11) * (hi - lo));
  /** The colour bar's tick labels, the lowest value first. */
  const tickLabels = (el: HTMLElement) =>
    rampTicks(el)
      .reverse()
      .map((t) => t.textContent ?? "");

  /**
   * The width of a widget, with no theme padding, whose colour bar gutter
   * at its largest share, 45% of the widget, leaves `room` px for the tick
   * labels: the gutter less 27 px of gap, bar, tick and gap. Labels are
   * measured in the plot's own font, so a case holds in any font.
   */
  function widthFor(room: number) {
    return Math.ceil((room + 27) / 0.45);
  }
  const widest = (labels: string[], fontSize: number) =>
    Math.max(
      ...labels.map((s) =>
        textWidth(s, textSizes({ fontSize }).label, defaultTheme.fontFamily),
      ),
    );
  const make = (w: number, lo: number, hi: number, fontSize: number) => {
    const el = container(w, 300);
    instances.push(
      createClustermap(el, {
        data: {
          columns: { values: spread(lo, hi) },
          meta: { nrows: 4, ncols: 3 },
        },
        options: { theme: { fontSize, padding: 0 } },
      }),
    );
    return el;
  };

  it("takes a coarser step before it cuts the labels", () => {
    // 123456.7 to 123458.4 at fontSize 20, in a widget whose gutter holds
    // "123457" but not "123457.5". Before the fix all three labels were
    // cut to "12345\u2026".
    const coarse = ["123457", "123458"];
    const fine = ["123457.0", "123457.5", "123458.0"];
    const [a, b] = [widest(coarse, 20), widest(fine, 20)];
    expect(b - a).toBeGreaterThanOrEqual(6);
    const el = make(widthFor((a + b) / 2), 123456.7, 123458.4, 20);
    expect(tickLabels(el)).toEqual(coarse);
  });

  const pairs: [number, number, number, string[]][] = [
    [1000, 1000.0001, 20, ["1000.0000", "1000.0001"]],
    [1000, 1000.0001, 16, ["1000.0000", "1000.0001"]],
    [0.5, 0.5001, 20, ["0.5000", "0.5001"]],
  ];
  for (const [lo, hi, fontSize, ends] of pairs) {
    it(`leaves out the labels of ${lo} to ${hi} when even the end pair cut reads one text, fontSize ${fontSize}`, () => {
      // The end pair differs in its last digit, so 6 px less than it needs
      // cuts both labels to one text. Before the fix the bar read that
      // text, such as "1000.0\u2026", two to seven times.
      const el = make(widthFor(widest(ends, fontSize) - 6), lo, hi, fontSize);
      expect(tickLabels(el)).toEqual([]);
      expect(
        Array.from(el.querySelectorAll("svg text")).some((t) =>
          (t.textContent ?? "").endsWith("\u2026"),
        ),
      ).toBe(false);
      // The bar and its title stay.
      expect(el.querySelector("svg linearGradient")).not.toBeNull();
      expect(
        Array.from(el.querySelectorAll("svg text")).map((t) => t.textContent),
      ).toContain("value");
    });
  }
});

/** Hover a point given as fractions of the heatmap canvas; tooltip text. */
function hoverCell(el: HTMLElement, fx: number, fy: number): string {
  const c = el.querySelector("canvas") as HTMLCanvasElement;
  const r = c.getBoundingClientRect();
  el.dispatchEvent(
    new MouseEvent("mousemove", {
      clientX: r.left + fx * r.width,
      clientY: r.top + fy * r.height,
      bubbles: true,
    }),
  );
  const tip = Array.from(el.children).find((c) => c.tagName === "DIV") as
    | HTMLElement
    | undefined;
  return tip && tip.style.opacity === "1" ? (tip.textContent ?? "") : "";
}

describe("clustermap tooltip", () => {
  const flat = { clusterRows: false, clusterCols: false };

  it("states each value in full, named as a value or a z-score", () => {
    // Before the fix 1057 read 1.1e+3, 2000.07 and 2010.07 both read
    // 2.0e+3, and z-scores had no "z:" in front.
    const el = container();
    const plot = createClustermap(el, {
      data: {
        columns: { values: [1057, 2000.07, 2010.07, 0.004] },
        meta: { nrows: 1, ncols: 4 },
      },
      options: flat,
    });
    instances.push(plot);
    expect(hoverCell(el, 0.125, 0.5)).toContain("value: 1,057");
    expect(hoverCell(el, 0.375, 0.5)).toContain("value: 2,000.07");
    expect(hoverCell(el, 0.625, 0.5)).toContain("value: 2,010.07");
    expect(hoverCell(el, 0.875, 0.5)).toContain("value: 0.004");
    plot.setOptions({ zScore: true });
    expect(hoverCell(el, 0.125, 0.5)).toMatch(/z: -?\d/);
  });

  it("numbers unlabelled rows and columns from 1", () => {
    const el = container();
    instances.push(
      createClustermap(el, {
        data: {
          columns: { values: [1, 2, 3, 4, 5, 6] },
          meta: { nrows: 2, ncols: 3 },
        },
        options: flat,
      }),
    );
    // Before the fix the first cell read "row 0 × col 0".
    expect(hoverCell(el, 1 / 6, 0.25)).toContain("row 1 × col 1");
    expect(hoverCell(el, 5 / 6, 0.75)).toContain("row 2 × col 3");
  });
});

describe("clustermap labels", () => {
  it("labels every k-th row and column when the cells are smaller than the text", () => {
    // Before the fix a clustermap with rows shorter than the text drew no
    // row label at all.
    const nrows = 120;
    const ncols = 150;
    const el = container(700, 640);
    instances.push(
      createClustermap(el, {
        data: {
          columns: {
            values: Array.from({ length: nrows * ncols }, (_, i) =>
              Math.sin(i * 0.37),
            ),
          },
          meta: {
            nrows,
            ncols,
            rowLabels: Array.from({ length: nrows }, (_, i) => `g${i}`),
            colLabels: Array.from({ length: ncols }, (_, j) => `s${j}`),
          },
        },
        options: { clusterRows: false, clusterCols: false },
      }),
    );
    const size = textSizes(defaultTheme).label;
    const texts = Array.from(el.querySelectorAll("svg text"));
    const rows = texts.filter((t) => /^g\d+$/.test(t.textContent ?? ""));
    const cols = texts.filter((t) => /^s\d+$/.test(t.textContent ?? ""));
    for (const [labels, n] of [
      [rows, nrows],
      [cols, ncols],
    ] as const) {
      expect(labels.length).toBeGreaterThan(n / 5);
      expect(labels.length).toBeLessThan(n);
    }
    // Every k-th one from the first, with room for the text between them.
    for (const labels of [rows, cols]) {
      const idx = labels.map((t) => Number((t.textContent ?? "").slice(1)));
      const k = (idx[1] as number) - (idx[0] as number);
      expect(k).toBeGreaterThan(1);
      expect(k).toBeLessThanOrEqual(4);
      expect(idx).toEqual(idx.map((_, i) => i * k));
    }
    const ys = rows.map((t) => Number(t.getAttribute("y")));
    for (let i = 1; i < ys.length; i += 1) {
      expect((ys[i] as number) - (ys[i - 1] as number)).toBeGreaterThanOrEqual(
        size - 1e-6,
      );
    }
  });

  it("centres each column label on its column", () => {
    // Before the fix the letters sat about 4 px left of the centre.
    const el = container();
    instances.push(
      createClustermap(el, {
        data: {
          columns: { values: [1, 2, 3, 4, 2, 1, 4, 3] },
          meta: {
            nrows: 2,
            ncols: 4,
            rowLabels: ["r1", "r2"],
            colLabels: ["AAAA", "BBBB", "CCCC", "DDDD"],
          },
        },
        options: { clusterRows: false, clusterCols: false },
      }),
    );
    const canvas = (
      el.querySelector("canvas") as HTMLCanvasElement
    ).getBoundingClientRect();
    const cols = Array.from(el.querySelectorAll("svg text")).filter((t) =>
      /^[A-D]{4}$/.test(t.textContent ?? ""),
    );
    expect(cols.length).toBe(4);
    cols.forEach((t, i) => {
      const r = t.getBoundingClientRect();
      const centre = canvas.left + ((i + 0.5) / 4) * canvas.width;
      expect(Math.abs((r.left + r.right) / 2 - centre)).toBeLessThan(1.5);
    });
  });
});

/** Whether an RGB pixel is within 1 of a hex colour on each channel. */
function nearHex(rgb: number[], colour: string): boolean {
  return [1, 3, 5].every(
    (i, k) =>
      Math.abs(
        Number.parseInt(colour.slice(i, i + 2), 16) - (rgb[k] as number),
      ) <= 1,
  );
}

describe("clustermap colour range options", () => {
  const flat = { clusterRows: false, clusterCols: false };
  // One row from 0 to 10.
  const data = {
    columns: { values: [0, 2, 5, 8, 10] },
    meta: { nrows: 1, ncols: 5 },
  };
  /** The colour bar's tick labels, top to bottom. */
  const barLabels = (el: HTMLElement) =>
    rampTicks(el).map((t) => Number(t.textContent));

  it("clamps the colours to vmin and vmax", () => {
    const el = container();
    instances.push(
      createClustermap(el, { data, options: { ...flat, vmin: 2, vmax: 8 } }),
    );
    const labels = barLabels(el);
    expect(labels.length).toBeGreaterThan(1);
    for (const v of labels) {
      expect(v).toBeGreaterThanOrEqual(2);
      expect(v).toBeLessThanOrEqual(8);
    }
    // 0 and 2 take the low end, 8 and 10 the high end.
    expect(cellPixel(el, 0.1, 0.5)).toEqual(cellPixel(el, 0.3, 0.5));
    expect(cellPixel(el, 0.7, 0.5)).toEqual(cellPixel(el, 0.9, 0.5));
    expect(hex(cellPixel(el, 0.1, 0.5))).toBe(ramp("viridis")(0));
  });

  it("puts the middle colour of a diverging ramp on center", () => {
    const el = container();
    const plot = createClustermap(el, {
      data,
      options: { ...flat, colormap: "rdbu", center: 5 },
    });
    instances.push(plot);
    // The cell of 5 takes the middle of rdbu; without center it took
    // the colour of 5 on a range from -10 to 10.
    expect(nearHex(cellPixel(el, 0.5, 0.5), ramp("rdbu")(0.5))).toBe(true);
    plot.setOptions({ center: null });
    expect(nearHex(cellPixel(el, 0.5, 0.5), ramp("rdbu")(0.75))).toBe(true);
    // A lone vmax is mirrored about the centre.
    plot.setOptions({ center: 5, vmax: 7 });
    const labels = barLabels(el);
    expect(Math.min(...labels)).toBeGreaterThanOrEqual(3);
    expect(Math.max(...labels)).toBeLessThanOrEqual(7);
  });
});

// ---------------------------------------------------------------------------
// Splits and annotation strips
// ---------------------------------------------------------------------------

/** Theme colours set here, so no test leans on the default palette. */
const PALETTE = [
  "#aa0000",
  "#00aa00",
  "#0000aa",
  "#aaaa00",
  "#00aaaa",
  "#aa00aa",
  "#555555",
  "#999999",
];
const GREY = "#777777";
const theme = { categorical: PALETTE, muted: GREY };

/**
 * Two blocks of rows over two blocks of columns: high where the blocks
 * match, with a little structure inside each block.
 */
function twoBlocks(nrows: number, ncols: number) {
  const values: number[] = [];
  for (let r = 0; r < nrows; r += 1) {
    for (let c = 0; c < ncols; c += 1) {
      const match = r < nrows / 2 === c < ncols / 2;
      values.push((match ? 5 : 0) + ((r * 7 + c * 3) % 5) * 0.1);
    }
  }
  return {
    columns: { values },
    meta: {
      nrows,
      ncols,
      rowLabels: Array.from({ length: nrows }, (_, i) => `r${i}`),
      colLabels: Array.from({ length: ncols }, (_, j) => `c${j}`),
    },
  };
}

/** Runs of drawn (not clear) pixels down the middle of the heatmap canvas. */
function drawnRuns(el: HTMLElement, fx = 0.5): number {
  const c = el.querySelector("canvas") as HTMLCanvasElement;
  const ctx = c.getContext("2d") as CanvasRenderingContext2D;
  const x = Math.floor(fx * c.width);
  const d = ctx.getImageData(x, 0, 1, c.height).data;
  let runs = 0;
  let inRun = false;
  for (let y = 0; y < c.height; y += 1) {
    const on = (d[y * 4 + 3] as number) > 0;
    if (on && !inRun) runs += 1;
    inRun = on;
  }
  return runs;
}

/** The strokes of the dendrogram branches. */
function strokes(el: HTMLElement): Set<string> {
  return new Set(
    Array.from(el.querySelectorAll("svg path")).map(
      (l) => l.getAttribute("stroke") ?? "",
    ),
  );
}

/** The RGB of the strip canvas under a point given in client px. */
function stripPixel(el: HTMLElement, clientX: number, clientY: number) {
  const c = el.querySelectorAll("canvas")[1] as HTMLCanvasElement;
  const r = c.getBoundingClientRect();
  const ctx = c.getContext("2d") as CanvasRenderingContext2D;
  const d = ctx.getImageData(
    Math.floor(((clientX - r.left) / r.width) * c.width),
    Math.floor(((clientY - r.top) / r.height) * c.height),
    1,
    1,
  ).data;
  return [d[0] as number, d[1] as number, d[2] as number, d[3] as number];
}

/** The y of each row label in the overlay, by its text. */
function labelYs(el: HTMLElement): Map<string, number> {
  const out = new Map<string, number>();
  for (const t of Array.from(el.querySelectorAll("svg text"))) {
    out.set(t.textContent ?? "", Number(t.getAttribute("y")));
  }
  return out;
}

describe("clustermap splits", () => {
  it("cuts the rows into k groups with gaps, the branches in their colours", () => {
    // Before, rowSplit was no option: one block, and every branch in the
    // foreground colour.
    const el = container();
    const plot = createClustermap(el, {
      data: twoBlocks(8, 6),
      options: { rowSplit: 2, clusterCols: false, theme },
    });
    instances.push(plot);
    expect(drawnRuns(el)).toBe(2);
    // Below the cut each group's colour; above it, the muted grey.
    expect(strokes(el)).toEqual(new Set([PALETTE[0], PALETTE[1], GREY]));
    // The rows of each block stay together, one block a group.
    const ys = labelYs(el);
    const top = [0, 1, 2, 3].map((r) => ys.get(`r${r}`) as number);
    const bottom = [4, 5, 6, 7].map((r) => ys.get(`r${r}`) as number);
    expect(
      Math.max(...top) < Math.min(...bottom) ||
        Math.max(...bottom) < Math.min(...top),
    ).toBe(true);
    // The gap is 4 px: neighbouring labels across it are a row and 4 px
    // from each other.
    const sorted = [...top, ...bottom].sort((a, b) => a - b);
    const cell = (sorted[1] as number) - (sorted[0] as number);
    expect((sorted[4] as number) - (sorted[3] as number)).toBeCloseTo(
      cell + 4,
      6,
    );
    // Without the split, one block again.
    plot.setOptions({ rowSplit: null });
    expect(drawnRuns(el)).toBe(1);
  });

  it("draws the branches of each colour as one path", () => {
    // Before, each branch was three lines: 3 x 39 for 40 rows.
    const el = container();
    const data = twoBlocks(40, 6);
    const plot = createClustermap(el, {
      data,
      options: { clusterCols: false, theme },
    });
    instances.push(plot);
    expect(el.querySelectorAll("svg line")).toHaveLength(0);
    let paths = Array.from(el.querySelectorAll("svg path"));
    expect(paths).toHaveLength(1);
    expect(paths[0]?.getAttribute("stroke")).toBe(GREY);
    // A bracket per merge: one move for each of the 39 merges.
    expect(paths[0]?.getAttribute("d")?.match(/M/g)).toHaveLength(39);
    // Cut into two groups: a path for each group's colour and the grey
    // above the cut, and no more.
    plot.setOptions({ rowSplit: 2 });
    paths = Array.from(el.querySelectorAll("svg path"));
    expect(new Set(paths.map((p) => p.getAttribute("stroke")))).toEqual(
      new Set([PALETTE[0], PALETTE[1], GREY]),
    );
    expect(paths).toHaveLength(3);
    // The export keeps them.
    const svgText = plot.exportSVG?.() ?? "";
    expect(svgText.match(/<path /g)).toHaveLength(3);
  });

  it("keeps one block when the cut axis has no dendrogram", () => {
    const el = container();
    instances.push(
      createClustermap(el, {
        data: twoBlocks(8, 6),
        options: { rowSplit: 2, clusterRows: false, theme },
      }),
    );
    expect(drawnRuns(el)).toBe(1);
  });

  it("splits by labels, clusters inside each group and draws a tree per group", () => {
    const el = container();
    const labels = ["b", "a", "b", "a", "b", "a", "b", "a"];
    const plot = createClustermap(el, {
      data: twoBlocks(8, 6),
      options: { rowSplit: labels, clusterCols: false, theme },
    });
    instances.push(plot);
    expect(drawnRuns(el)).toBe(2);
    let ys = labelYs(el);
    const yOf = (rows: number[]) => rows.map((r) => ys.get(`r${r}`) as number);
    // The groups in the order their labels first appear: "b" on top.
    expect(Math.max(...yOf([0, 2, 4, 6]))).toBeLessThan(
      Math.min(...yOf([1, 3, 5, 7])),
    );
    // One tree per group, each in its group's colour: nothing grey.
    expect(strokes(el)).toEqual(new Set([PALETTE[0], PALETTE[1]]));
    // Levels set the order of the groups.
    plot.setOptions({ rowSplit: { values: labels, levels: ["a", "b"] } });
    ys = labelYs(el);
    expect(Math.max(...yOf([1, 3, 5, 7]))).toBeLessThan(
      Math.min(...yOf([0, 2, 4, 6])),
    );
  });

  it("splits the columns and keeps each label on its column", () => {
    const el = container();
    instances.push(
      createClustermap(el, {
        data: twoBlocks(6, 8),
        options: { colSplit: 2, clusterRows: false, theme },
      }),
    );
    const c = el.querySelector("canvas") as HTMLCanvasElement;
    const ctx = c.getContext("2d") as CanvasRenderingContext2D;
    const row = ctx.getImageData(0, Math.floor(c.height / 2), c.width, 1).data;
    // A gap between the two groups of columns.
    let clear = 0;
    for (let x = 0; x < c.width; x += 1) if (row[x * 4 + 3] === 0) clear += 1;
    expect(clear).toBeGreaterThan(0);
    // The x of each column label, turned upright about its baseline.
    const box = c.getBoundingClientRect();
    const k = c.width / box.width;
    for (const t of Array.from(el.querySelectorAll("svg text"))) {
      if (!/^c\d$/.test(t.textContent ?? "")) continue;
      const r = t.getBoundingClientRect();
      const x = Math.floor(((r.left + r.right) / 2 - box.left) * k);
      // Every label sits over drawn cells, none over the gap.
      expect(row[x * 4 + 3]).toBeGreaterThan(0);
    }
  });

  it("pools rows inside each group when they outnumber the pixels", () => {
    // 3000 rows in two groups, a lone outlier row in each.
    const nrows = 3000;
    const ncols = 3;
    const values = withRows(nrows, ncols, [700, 2300]);
    const el = container();
    instances.push(
      createClustermap(el, {
        data: { columns: { values }, meta: { nrows, ncols } },
        options: {
          clusterRows: false,
          clusterCols: false,
          showLabels: false,
          rowSplit: Array.from({ length: nrows }, (_, i) =>
            i < 1500 ? "a" : "b",
          ),
          theme,
        },
      }),
    );
    const canvas = el.querySelector("canvas") as HTMLCanvasElement;
    expect(drawnRuns(el)).toBe(2);
    // The gap is clear, which reads black here: not a lit row.
    const shown = (rgb: number[]) => lit(rgb) && rgb.some((v) => v > 0);
    expect(
      columnRuns(canvas, canvas.width, canvas.height, canvas.width / 2, shown),
    ).toBe(2);
  });
});

describe("clustermap annotation strips", () => {
  const flat = { clusterRows: false, clusterCols: false, theme };
  const data = twoBlocks(4, 3);
  const rowAnnotations = [{ name: "type", values: ["x", "y", "x", null] }];
  const colAnnotations = [{ name: "dose", values: [1, 2, 3] }];

  it("draws a strip per variable, named, with its colours in the legend", () => {
    const el = container();
    instances.push(
      createClustermap(el, {
        data,
        options: { ...flat, rowAnnotations, colAnnotations },
      }),
    );
    const heat = (
      el.querySelector("canvas") as HTMLCanvasElement
    ).getBoundingClientRect();
    // The row strip: 4 px right of the heatmap, 12 px wide.
    const rowAt = (r: number) =>
      stripPixel(el, heat.right + 10, heat.top + ((r + 0.5) / 4) * heat.height);
    expect(hex(rowAt(0).slice(0, 3))).toBe(PALETTE[0]);
    expect(hex(rowAt(1).slice(0, 3))).toBe(PALETTE[1]);
    expect(hex(rowAt(2).slice(0, 3))).toBe(PALETTE[0]);
    // A missing value is grey.
    expect(hex(rowAt(3).slice(0, 3))).toBe("#bbbbbb");
    // The column strip, above the heatmap: darker for a larger dose.
    const light = (c: number) => {
      const [r, g, b] = stripPixel(
        el,
        heat.left + ((c + 0.5) / 3) * heat.width,
        heat.top - 10,
      );
      return (r as number) + (g as number) + (b as number);
    };
    expect(light(0)).toBeGreaterThan(light(1));
    expect(light(1)).toBeGreaterThan(light(2));
    // Nothing is drawn between the heatmap and its strips.
    expect(stripPixel(el, heat.right + 2, heat.top + 5)[3]).toBe(0);
    const texts = svgTexts(el);
    for (const s of ["type", "dose", "x", "y", "NA"]) {
      expect(texts).toContain(s);
    }
    // A swatch per level in the legend.
    const fills = Array.from(el.querySelectorAll("svg rect")).map((r) =>
      r.getAttribute("fill"),
    );
    expect(fills).toContain(PALETTE[0]);
    expect(fills).toContain(PALETTE[1]);
  });

  it("takes the colours given, and starts the palette after the split's groups", () => {
    const el = container();
    const plot = createClustermap(el, {
      data,
      options: {
        ...flat,
        rowAnnotations: [
          {
            name: "type",
            values: ["x", "y", "x", "y"],
            colors: ["#123456", "#654321"],
          },
        ],
      },
    });
    instances.push(plot);
    const rowAt = (r: number) => {
      const h = (
        el.querySelector("canvas") as HTMLCanvasElement
      ).getBoundingClientRect();
      return hex(
        stripPixel(el, h.right + 10, h.top + ((r + 0.5) / 4) * h.height).slice(
          0,
          3,
        ),
      );
    };
    expect(rowAt(0)).toBe("#123456");
    expect(rowAt(1)).toBe("#654321");
    // Split by labels into two groups: their colours are the first two of
    // the palette, so the strip takes the next ones.
    plot.setOptions({
      rowSplit: ["p", "p", "q", "q"],
      rowAnnotations: [{ name: "type", values: ["x", "y", "x", "y"] }],
    });
    expect(rowAt(0)).toBe(PALETTE[2]);
    expect(rowAt(1)).toBe(PALETTE[3]);
  });

  it("names the group and the annotation values in the tooltip", () => {
    const el = container();
    instances.push(
      createClustermap(el, {
        data,
        options: {
          ...flat,
          rowSplit: ["p", "p", "q", "q"],
          rowAnnotations,
          colAnnotations,
        },
      }),
    );
    const tip = hoverCell(el, 0.5, 0.1);
    expect(tip).toContain("r0 × c1");
    expect(tip).toContain("row group: p");
    expect(tip).toContain("type: x");
    expect(tip).toContain("dose: 2");
    expect(hoverCell(el, 0.1, 0.9)).toContain("type: NA");
    // A strip cell names its row and value.
    const heat = (
      el.querySelector("canvas") as HTMLCanvasElement
    ).getBoundingClientRect();
    el.dispatchEvent(
      new MouseEvent("mousemove", {
        clientX: heat.right + 10,
        clientY: heat.top + 2,
        bubbles: true,
      }),
    );
    const div = Array.from(el.children).find((c) => c.tagName === "DIV");
    expect(div?.textContent).toContain("r0");
    expect(div?.textContent).toContain("type: x");
  });

  it("gives every strip a legend entry in a small widget, cutting long lists", () => {
    // Before, an entry with no room left in the widget was left out, and
    // the last strips had no legend.
    const nrows = 20;
    const ncols = 30;
    const el = container(600, 400);
    const pick = (list: string[], n: number) =>
      Array.from({ length: n }, (_, i) => list[i % list.length] as string);
    const colAnnotations = [
      {
        name: "subtype",
        values: Array.from(
          { length: ncols },
          (_, j) => `subtype ${String(j + 1).padStart(2, "0")}`,
        ),
      },
      { name: "batch", values: pick(["batch 1", "batch 2", "batch 3"], ncols) },
      {
        name: "site",
        values: pick(["liver", "lung", "colon", "breast", "skin"], ncols),
      },
      { name: "age", values: Array.from({ length: ncols }, (_, j) => 30 + j) },
      {
        name: "purity",
        values: Array.from({ length: ncols }, (_, j) => j / ncols),
      },
    ];
    const rowAnnotations = [
      {
        name: "pathway",
        values: pick(
          ["cell cycle", "immune", "metabolism", "signalling"],
          nrows,
        ),
      },
      {
        name: "mean expression",
        values: Array.from({ length: nrows }, (_, i) => i),
      },
    ];
    instances.push(
      createClustermap(el, {
        data: twoBlocks(nrows, ncols),
        options: { clusterRows: false, theme, colAnnotations, rowAnnotations },
      }),
    );
    // The legend names its entries in bold, the strips' own names not; a
    // name may be cut short, with an ellipsis, to fit the widget.
    const names = Array.from(
      el.querySelectorAll('svg text[font-weight="600"]'),
    ).map((t) => (t.textContent ?? "").replace(/\u2026$/, ""));
    const expected = [
      "value",
      "subtype",
      "batch",
      "site",
      "age",
      "purity",
      "pathway",
      "mean expression",
    ];
    expect(names).toHaveLength(expected.length);
    for (const name of expected) {
      expect(names.some((t) => t.length > 0 && name.startsWith(t))).toBe(true);
    }
    // The 30 levels end with a line for the rest.
    const texts = svgTexts(el);
    const more = texts.find((t) => /^\+\d+ more$/.test(t)) ?? "";
    const shown = texts.filter((t) => t.startsWith("subtype ")).length;
    expect(shown).toBeGreaterThan(0);
    expect(shown + Number(more.slice(1, -5))).toBe(ncols);
    // Every entry stays inside the widget.
    const box = el.getBoundingClientRect();
    for (const t of Array.from(el.querySelectorAll("svg text"))) {
      const r = t.getBoundingClientRect();
      expect(r.left).toBeGreaterThanOrEqual(box.left - 1);
      expect(r.right).toBeLessThanOrEqual(box.right + 1);
      expect(r.top).toBeGreaterThanOrEqual(box.top - 1);
      expect(r.bottom).toBeLessThanOrEqual(box.bottom + 1);
    }
  });

  it("exports the strips and the gaps", async () => {
    const el = container();
    const plot = createClustermap(el, {
      data: twoBlocks(8, 6),
      options: {
        rowSplit: 2,
        clusterCols: false,
        theme,
        colAnnotations: [
          { name: "arm", values: ["u", "u", "u", "v", "v", "v"] },
        ],
      },
    });
    instances.push(plot);
    const svgText = plot.exportSVG?.() ?? "";
    expect(svgText.match(/<image/g)?.length).toBe(2);
    const blob = (await plot.exportPNG?.(1)) as Blob;
    const png = await createImageBitmap(blob);
    const k = png.width / el.clientWidth;
    const heat = (
      el.querySelector("canvas") as HTMLCanvasElement
    ).getBoundingClientRect();
    const e = el.getBoundingClientRect();
    const c = document.createElement("canvas");
    c.width = png.width;
    c.height = png.height;
    const ctx = c.getContext("2d") as CanvasRenderingContext2D;
    ctx.drawImage(png, 0, 0);
    const at = (x: number, y: number) =>
      Array.from(
        ctx.getImageData(
          Math.floor((x - e.left) * k),
          Math.floor((y - e.top) * k),
          1,
          1,
        ).data,
      ).slice(0, 3);
    // The column strip, above the first column; the split's two groups take
    // the first two palette colours.
    expect(hex(at(heat.left + 2, heat.top - 10))).toBe(PALETTE[2]);
    // Down the middle of the heatmap, the gap shows the background.
    const x = heat.left + heat.width / 2;
    let white = 0;
    for (let y = heat.top + 2; y < heat.bottom - 2; y += 0.5) {
      const [r, g, b] = at(x, y);
      if (r === 255 && g === 255 && b === 255) white += 1;
    }
    expect(white).toBeGreaterThan(0);
  });
});

describe("clustermap legend position", () => {
  const options = {
    theme,
    rowSplit: 2,
    rowAnnotations: [
      { name: "type", values: ["x", "y", "x", "y", "x", "y", "x", "y"] },
    ],
    colAnnotations: [{ name: "dose", values: [1, 2, 3, 4, 5, 6] }],
  };
  const make = (legendPosition?: "right" | "top" | "bottom" | "none") => {
    const el = container(800, 600);
    instances.push(
      createClustermap(el, {
        data: twoBlocks(8, 6),
        options: legendPosition ? { ...options, legendPosition } : options,
      }),
    );
    return el;
  };
  const heatBox = (el: HTMLElement) =>
    (el.querySelector("canvas") as HTMLCanvasElement).getBoundingClientRect();
  /** The titles of the legend's entries, which are bold. */
  const titles = (el: HTMLElement) =>
    Array.from(el.querySelectorAll('svg text[font-weight="600"]'));

  it("lists the groups of a split in their branches' colours", () => {
    const el = make();
    const texts = svgTexts(el);
    for (const s of ["row groups", "cluster 1", "cluster 2", "type", "dose"]) {
      expect(texts).toContain(s);
    }
    // The groups take the first two colours, and the strip the next two.
    const fills = Array.from(el.querySelectorAll("svg rect")).map((r) =>
      r.getAttribute("fill"),
    );
    expect(fills).toContain(PALETTE[0]);
    expect(fills).toContain(PALETTE[1]);
    expect(strokes(el)).toContain(PALETTE[0]);
  });

  it("puts the legend under the heatmap, which takes the width", () => {
    const right = heatBox(make("right"));
    const el = make("bottom");
    const heat = heatBox(el);
    expect(heat.width).toBeGreaterThan(right.width + 40);
    const box = el.getBoundingClientRect();
    expect(titles(el).length).toBe(4);
    for (const t of titles(el)) {
      const r = t.getBoundingClientRect();
      expect(r.top).toBeGreaterThan(heat.bottom);
      expect(r.bottom).toBeLessThanOrEqual(box.bottom);
    }
    // At the top or the bottom, a title ends with a colon, on the line of
    // its entry.
    expect(svgTexts(el)).toContain("value:");
  });

  it("puts the legend above the dendrogram at the top", () => {
    const el = make("top");
    const heat = heatBox(el);
    const tree = Math.min(
      ...Array.from(el.querySelectorAll("svg path")).map(
        (p) => p.getBoundingClientRect().top,
      ),
    );
    expect(titles(el).length).toBe(4);
    for (const t of titles(el)) {
      expect(t.getBoundingClientRect().bottom).toBeLessThanOrEqual(tree);
    }
    expect(heat.width).toBeGreaterThan(heatBox(make("right")).width + 40);
  });

  it("draws no legend with none, and gives the heatmap its room", () => {
    const el = make("none");
    expect(el.querySelector("svg linearGradient")).toBeNull();
    expect(titles(el)).toHaveLength(0);
    expect(heatBox(el).width).toBeGreaterThan(heatBox(make("right")).width);
  });
});
