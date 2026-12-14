import { afterEach, describe, expect, it, vi } from "vitest";
import {
  colormapLUT,
  createHic,
  cssColorToUnitRGB,
} from "../../src/components/hic.js";
import type { PlotomicsInstance } from "../../src/core/index.js";
import { canvasPNG, drawnPixels } from "./helpers.js";

// Hi-C draws through WebGL, so these checks need a real browser: the matrix
// must reach the canvas, the axis labels must state the right coordinates, and
// an option change must reach the drawn cells.

function container(width: number, height: number) {
  const el = document.createElement("div");
  el.style.cssText = `width:${width}px;height:${height}px;`;
  document.body.appendChild(el);
  return el;
}

/** A symmetric distance-decay matrix, row-major. */
function decay(n: number) {
  const values = new Float64Array(n * n);
  for (let r = 0; r < n; r += 1) {
    for (let c = 0; c < n; c += 1)
      values[r * n + c] = 1000 / (Math.abs(r - c) + 1);
  }
  return values;
}

/** Text of the x-axis tick labels, left to right. */
function xTicks(el: HTMLElement): string[] {
  return Array.from(el.querySelectorAll('svg text[text-anchor="middle"]'))
    .map((t) => t.textContent ?? "")
    .filter((s) => s !== "" && !s.startsWith("contacts"));
}

/** Hover the centre of cell (row, col) and return the tooltip text. */
function hover(el: HTMLElement, n: number, row: number, col: number): string {
  // Same layout as the component: margins 16/96/46/60, square plot, centered.
  const r = el.getBoundingClientRect();
  const innerW = r.width - 60 - 96;
  const innerH = r.height - 16 - 46;
  const size = Math.min(innerW, innerH);
  const left = 60 + (innerW - size) / 2;
  const top = 16 + (innerH - size) / 2;
  el.dispatchEvent(
    new MouseEvent("mousemove", {
      clientX: r.left + left + ((col + 0.5) / n) * size,
      clientY: r.top + top + ((row + 0.5) / n) * size,
      bubbles: true,
    }),
  );
  const tip = Array.from(el.children).find((c) => c.tagName === "DIV");
  return tip?.textContent ?? "";
}

let instances: PlotomicsInstance<unknown>[] = [];

afterEach(() => {
  for (const instance of instances) instance.destroy();
  instances = [];
  document.body.replaceChildren();
});

describe("hic in a browser", () => {
  it("draws the matrix and labels the axes in kb", async () => {
    const el = container(600, 400);
    const hic = createHic(el, {
      data: {
        columns: { values: decay(64) },
        meta: { n: 64, binSize: 10_000 },
      },
    });
    instances.push(hic);

    const png = await canvasPNG(el);
    expect(png).toBeTruthy();
    // The plot square is 338 px wide; most of it is colored.
    expect(await drawnPixels(png as Blob)).toBeGreaterThan(338 * 338 * 0.5);
    expect(xTicks(el)).toEqual([
      "0",
      "100kb",
      "200kb",
      "300kb",
      "400kb",
      "500kb",
      "600kb",
    ]);
  });

  it("does not throw on missing cells, and shows them as NA", () => {
    const el = container(600, 400);
    const values: (number | null)[] = Array.from(decay(4));
    values[1 * 4 + 2] = null; // R sends NA as null
    const hic = createHic(el, {
      data: { columns: { values: values as number[] }, meta: { n: 4 } },
    });
    instances.push(hic);
    expect(hover(el, 4, 1, 2)).toContain("NA");
  });

  it("applies a symmetric change to a sparse matrix right away", () => {
    const el = container(600, 400);
    const hic = createHic(el, {
      data: { columns: { i: [0], j: [1], v: [7] }, meta: { n: 4 } },
    });
    instances.push(hic);
    expect(hover(el, 4, 1, 0)).toContain("contacts: 7");

    hic.setOptions({ symmetric: false });
    expect(hover(el, 4, 1, 0)).toContain("contacts: 0");
    expect(hover(el, 4, 0, 1)).toContain("contacts: 7");
  });

  it("keeps the overlay and does not throw when WebGL setup fails", () => {
    const proto = WebGLRenderingContext.prototype;
    const real = proto.getShaderParameter;
    // Every shader "fails to compile".
    proto.getShaderParameter = () => false;
    try {
      const el = container(600, 400);
      const hic = createHic(el, {
        data: {
          columns: { values: decay(64) },
          meta: { n: 64, binSize: 10_000 },
        },
      });
      instances.push(hic);
      expect(xTicks(el)).toContain("100kb");
      expect(() => hic.setOptions({ vmin: 1 })).not.toThrow();
    } finally {
      proto.getShaderParameter = real;
    }
  });

  it("reads CSS colours for the background, with white for transparent", () => {
    expect(cssColorToUnitRGB("#000")).toEqual([0, 0, 0]);
    expect(cssColorToUnitRGB("white")).toEqual([1, 1, 1]);
    expect(cssColorToUnitRGB("rgb(255, 0, 0)")).toEqual([1, 0, 0]);
    expect(cssColorToUnitRGB("transparent")).toEqual([1, 1, 1]);
  });

  it("draws a diverging map with a negative vmin", async () => {
    const el = container(600, 400);
    // Observed/expected style values from -2 to 2.
    const n = 32;
    const values = new Float64Array(n * n).map(
      (_, k) => ((k % n) / (n - 1)) * 4 - 2,
    );
    const hic = createHic(el, {
      data: { columns: { values }, meta: { n } },
      options: { colormap: "rdbu", transform: "linear", vmin: -2, vmax: 2 },
    });
    instances.push(hic);

    const png = (await canvasPNG(el)) as Blob;
    // Before the fix, every value at or below 0 was drawn as background.
    // The plot square is 318 px inside the default theme padding.
    expect(await drawnPixels(png)).toBeGreaterThan(318 * 318 * 0.9);
  });
});

/**
 * The colours down the column of the map at `fx` of its width, top to
 * bottom, one per device pixel row, as [r, g, b], and where each row sits as
 * a fraction of the map's height.
 */
async function mapColumn(el: HTMLElement, fx: number) {
  const canvas = el.querySelector("canvas") as HTMLCanvasElement;
  const frame = (
    el.querySelector('svg rect[fill="none"]') as SVGRectElement
  ).getBoundingClientRect();
  const box = canvas.getBoundingClientRect();
  const ratio = canvas.width / box.width;
  const bitmap = await createImageBitmap(canvas);
  const copy = document.createElement("canvas");
  copy.width = bitmap.width;
  copy.height = bitmap.height;
  const ctx = copy.getContext("2d") as CanvasRenderingContext2D;
  ctx.drawImage(bitmap, 0, 0);
  const x = Math.round((frame.left - box.left + frame.width * fx) * ratio);
  // One device pixel in from the frame on both ends.
  const y0 = Math.ceil((frame.top - box.top) * ratio) + 1;
  const y1 = Math.floor((frame.bottom - box.top) * ratio) - 1;
  const px = ctx.getImageData(x, y0, 1, y1 - y0).data;
  const colours: [number, number, number][] = [];
  for (let k = 0; k < px.length; k += 4) {
    colours.push([px[k] as number, px[k + 1] as number, px[k + 2] as number]);
  }
  const fraction = (row: number) =>
    ((y0 + row + 0.5) / ratio - (frame.top - box.top)) / frame.height;
  return { colours, fraction, pixel: 1 / (frame.height * ratio) };
}

const near = (a: number[], b: number[]) =>
  a.every((v, i) => Math.abs(v - (b[i] as number)) <= 3);

describe("hic missing bins", () => {
  /** 1000 bins of 100 contacts, with bins 500 to 500 + k - 1 missing. */
  function missingRows(k: number) {
    const n = 1000;
    const values: (number | null)[] = new Array(n * n).fill(100);
    for (let b = 500; b < 500 + k; b += 1) {
      for (let c = 0; c < n; c += 1) {
        values[b * n + c] = null; // R sends NA as null
        values[c * n + b] = null;
      }
    }
    return { columns: { values: values as number[] }, meta: { n } };
  }

  const lut = colormapLUT("viridis");
  // Every cell holds 100, the top of the scale.
  const top = [lut[255 * 4], lut[255 * 4 + 1], lut[255 * 4 + 2]] as number[];
  const white = [255, 255, 255];

  /** Wheel the map in about its centre `steps` times. */
  function zoomIn(el: HTMLElement, steps: number) {
    const canvas = el.querySelector("canvas") as HTMLCanvasElement;
    const frame = (
      el.querySelector('svg rect[fill="none"]') as SVGRectElement
    ).getBoundingClientRect();
    for (let s = 0; s < steps; s += 1) {
      canvas.dispatchEvent(
        new WheelEvent("wheel", {
          deltaY: -100,
          clientX: frame.left + frame.width / 2,
          clientY: frame.top + frame.height / 2,
          bubbles: true,
          cancelable: true,
        }),
      );
    }
  }

  it("draws no colour of the scale for a missing bin in the overview", async () => {
    const el = container(460, 460);
    instances.push(createHic(el, { data: missingRows(2) }));
    const { colours } = await mapColumn(el, 0.25);
    // Each pixel is a cell of 100 or the background, never a blend of the
    // two that reads as a smaller value.
    const other = colours.filter((c) => !near(c, top) && !near(c, white));
    expect(other).toEqual([]);
  });

  it("draws missing bins as background at every zoom", async () => {
    const el = container(460, 460);
    instances.push(createHic(el, { data: missingRows(6) }));
    for (let zoom = 0; zoom <= 20; zoom += 4) {
      if (zoom > 0) zoomIn(el, 4);
      const { colours, fraction, pixel } = await mapColumn(el, 0.25);
      const other = colours.filter((c) => !near(c, top) && !near(c, white));
      expect(other, `zoom step ${zoom}`).toEqual([]);
      // The view stays centred on bin 500, so the missing bins 500 to 505
      // run down from the middle of the map. Some rows there are background,
      // and no row anywhere else is.
      const span = 1000 / 1.15 ** zoom;
      const from = 0.5;
      const to = 0.5 + 6 / span;
      const blank = colours
        .map((c, i) => (near(c, white) ? fraction(i) : -1))
        .filter((f) => f >= 0);
      expect(blank.length, `zoom step ${zoom}`).toBeGreaterThan(0);
      // The wheel sits on the frame centre, which can be a fraction of a
      // pixel off bin 500 in the overview. Each zoom about that point scales
      // the offset, so the slack grows with the zoom: half an overview pixel.
      const slack = 2 * pixel + 0.5 * 1.15 ** zoom * pixel;
      for (const f of blank) {
        expect(f, `zoom step ${zoom}`).toBeGreaterThan(from - slack);
        expect(f, `zoom step ${zoom}`).toBeLessThan(to + slack);
      }
    }
  });
});

describe("hic axis text in narrow widgets", () => {
  /** 200 bins of 250 kb on chr1, 50 Mb in all. */
  const genome = {
    columns: { values: decay(200) },
    meta: { n: 200, binSize: 250_000, chrom: "chr1" },
  };

  const leftLabels = (el: HTMLElement) =>
    Array.from(
      el.querySelectorAll('svg text[text-anchor="end"]'),
    ) as SVGTextElement[];

  for (const fontSize of [12, 16]) {
    it(`writes each left tick label whole with its unit at font size ${fontSize}`, () => {
      for (let w = 300; w <= 700; w += 20) {
        const el = container(w, 480);
        const hic = createHic(el, {
          data: genome,
          options: { theme: { fontSize } },
        });
        const labels = leftLabels(el);
        expect(labels.length, `${w} px`).toBeGreaterThan(1);
        const box = el.getBoundingClientRect();
        for (const t of labels) {
          // "12.5Mb", not "12.5..." cut to fit a margin made for "10Mb".
          expect(t.textContent, `${w} px`).toMatch(/^(0|\d+(\.\d+)?(Mb|kb))$/);
          expect(t.getBoundingClientRect().left, `${w} px`).toBeGreaterThan(
            box.left,
          );
        }
        hic.destroy();
        el.remove();
      }
    });
  }

  it("keeps a long axis title clear of the other titles and labels", () => {
    const label = "chr1, GM12878 in situ, KR balanced";
    const overlap = (a: DOMRect, b: DOMRect) =>
      a.left < b.right - 0.5 &&
      b.left < a.right - 0.5 &&
      a.top < b.bottom - 0.5 &&
      b.top < a.bottom - 0.5;
    for (const [w, h] of [
      [400, 480],
      [300, 480],
      [300, 700],
      [360, 600],
      [500, 900],
      [800, 480],
      [600, 300],
    ] as const) {
      for (const fontSize of [12, 16]) {
        const el = container(w, h);
        const hic = createHic(el, {
          data: genome,
          options: { label, theme: { fontSize } },
        });
        const texts = Array.from(el.querySelectorAll("svg text")).filter(
          (t) => t.textContent,
        );
        const titles = texts.filter((t) =>
          /^(chr1|contacts)/.test(t.textContent ?? ""),
        );
        expect(titles.length).toBeGreaterThan(0);
        for (const a of titles) {
          for (const b of texts) {
            if (a === b) continue;
            expect(
              overlap(a.getBoundingClientRect(), b.getBoundingClientRect()),
              `${w} x ${h}, font ${fontSize}: "${a.textContent}" and "${b.textContent}"`,
            ).toBe(false);
          }
        }
        hic.destroy();
        el.remove();
      }
    }
  });
});

describe("hic y axis title", () => {
  const genome = {
    columns: { values: decay(200) },
    meta: { n: 200, binSize: 250_000, chrom: "chr1" },
  };

  it("sits next to the tick labels at every width, not at the edge of the widget", () => {
    // In a wide widget the square map is centred, and before the fix the
    // title stayed at the left edge: at 1440 px about 240 px from the
    // labels of its axis.
    for (const [w, h] of [
      [300, 480],
      [640, 480],
      [1024, 480],
      [1440, 480],
      [1600, 480],
      [800, 900],
    ] as const) {
      for (const fontSize of [8, 12, 20]) {
        const el = container(w, h);
        const hic = createHic(el, {
          data: genome,
          options: { label: "chr (synthetic)", theme: { fontSize } },
        });
        const what = `${w} x ${h}, font ${fontSize}`;
        const texts = Array.from(
          el.querySelectorAll("svg text"),
        ) as SVGTextElement[];
        const title = texts.find((t) =>
          (t.getAttribute("transform") ?? "").startsWith("rotate(-90"),
        );
        const labels = texts.filter(
          (t) => t.getAttribute("text-anchor") === "end",
        );
        expect(labels.length, what).toBeGreaterThan(1);
        if (!title) {
          // A margin too narrow for the title leaves it out.
          expect(w, what).toBeLessThan(400);
          hic.destroy();
          el.remove();
          continue;
        }
        const t = title.getBoundingClientRect();
        const labelsLeft = Math.min(
          ...labels.map((l) => l.getBoundingClientRect().left),
        );
        const box = el.getBoundingClientRect();
        // Clear of the labels and inside the widget, a few px from the
        // labels: the 4 px the margin keeps, and what the widest label
        // the axis can show leaves over the ones it shows.
        expect(t.right, what).toBeLessThanOrEqual(labelsLeft + 0.5);
        expect(t.left, what).toBeGreaterThanOrEqual(box.left);
        expect(labelsLeft - t.right, what).toBeLessThan(fontSize * 1.2 + 6);
        hic.destroy();
        el.remove();
      }
    }
  });
});

describe("hic cells with no contacts", () => {
  /** A seeded random number in [0, 1). */
  function seeded(seed: number) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /**
   * Raw counts: a symmetric map of Poisson draws with a mean of
   * scale / (d + 1)^1.1 at d bins from the diagonal, so far contacts are
   * mostly zero.
   */
  function rawCounts(n: number, scale: number, seed: number) {
    const rand = seeded(seed);
    const poisson = (mean: number) => {
      if (mean > 30) {
        // Normal approximation for a large mean.
        const u = Math.max(rand(), 1e-12);
        const z = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
        return Math.max(0, Math.round(mean + Math.sqrt(mean) * z));
      }
      const floor = Math.exp(-mean);
      let k = 0;
      for (let p = rand(); p > floor; p *= rand()) k += 1;
      return k;
    };
    const values = new Float32Array(n * n);
    for (let r = 0; r < n; r += 1) {
      for (let c = r; c < n; c += 1) {
        const v = poisson(scale / (c - r + 1) ** 1.1);
        values[r * n + c] = v;
        values[c * n + r] = v;
      }
    }
    return { columns: { values }, meta: { n } };
  }

  /** The share of the map's pixels that are background, and their mean grey. */
  async function mapStats(el: HTMLElement) {
    const canvas = el.querySelector("canvas") as HTMLCanvasElement;
    const frame = (
      el.querySelector('svg rect[fill="none"]') as SVGRectElement
    ).getBoundingClientRect();
    const box = canvas.getBoundingClientRect();
    const ratio = canvas.width / box.width;
    const bitmap = await createImageBitmap(canvas);
    const copy = document.createElement("canvas");
    copy.width = bitmap.width;
    copy.height = bitmap.height;
    const ctx = copy.getContext("2d") as CanvasRenderingContext2D;
    ctx.drawImage(bitmap, 0, 0);
    const x0 = Math.ceil((frame.left - box.left) * ratio) + 1;
    const y0 = Math.ceil((frame.top - box.top) * ratio) + 1;
    const x1 = Math.floor((frame.right - box.left) * ratio) - 1;
    const y1 = Math.floor((frame.bottom - box.top) * ratio) - 1;
    const px = ctx.getImageData(x0, y0, x1 - x0, y1 - y0).data;
    let blank = 0;
    let grey = 0;
    for (let k = 0; k < px.length; k += 4) {
      const [r, g, b] = [px[k], px[k + 1], px[k + 2]] as number[];
      if (r === 255 && g === 255 && b === 255) blank += 1;
      grey += ((r as number) + (g as number) + (b as number)) / 3;
    }
    const count = px.length / 4;
    return { blank: blank / count, grey: grey / count };
  }

  // A cell with no contacts is background, as a missing one is, but in the
  // overview it is blended into its neighbours as the value under the scale.
  // Drawn as missing, it took the whole pixel it fell on: far contacts
  // shrank to specks and single zeros near the diagonal turned to white
  // specks. The bounds hold the overview with zeros blended in (57.9%
  // background and a mean grey of 170.1; then 0.08% background) and leave
  // out the overview that drew zeros as missing (82.1% and 223.4; then 3.1%).
  // On the log10 scale the smallest count takes the lowest colour, so a
  // pixel is background only where nearly all of it has no contacts; with
  // the background wherever zeros outweighed it, 82.1% was background again.
  it("dims the far contacts of raw counts, not blanks them", async () => {
    const el = container(700, 700);
    instances.push(createHic(el, { data: rawCounts(2000, 30, 1) }));
    const { blank, grey } = await mapStats(el);
    expect(blank).toBeGreaterThan(0.5);
    expect(blank).toBeLessThan(0.66);
    expect(grey).toBeGreaterThan(165);
    expect(grey).toBeLessThan(185);
  });

  it("draws no white specks for single zeros near the diagonal", async () => {
    const el = container(700, 700);
    instances.push(createHic(el, { data: rawCounts(800, 2000, 2) }));
    const { blank } = await mapStats(el);
    expect(blank).toBeLessThan(0.002);
  });
});

describe("hic axis units", () => {
  // Before the fix each label picked its own unit, so one axis read
  // "800kb, 1.0Mb". Each axis now labels every tick in one unit.
  const unitOf = (s: string) => /(Mb|kb)$/.exec(s)?.[1] ?? "";

  it("labels every tick of an axis in one unit", () => {
    for (const [n, binSize, w] of [
      [200, 10_000, 800],
      [200, 10_000, 400],
      [100, 5_000, 800],
      [300, 50_000, 800],
      [150, 1_000, 800],
      [64, 1_000_000, 600],
    ] as const) {
      const el = container(w, 480);
      const hic = createHic(el, {
        data: { columns: { values: decay(n) }, meta: { n, binSize } },
      });
      const bottom = xTicks(el);
      const left = Array.from(
        el.querySelectorAll('svg text[text-anchor="end"]'),
      )
        .map((t) => t.textContent ?? "")
        .filter((s) => s !== "");
      for (const labels of [bottom, left]) {
        const where = `${n} bins of ${binSize} bp at ${w} px: ${labels.join(", ")}`;
        expect(labels.length, where).toBeGreaterThan(1);
        const units = new Set(labels.filter((s) => s !== "0").map(unitOf));
        expect(units.size, where).toBe(1);
        // Exact: the labels step evenly in their unit.
        const values = labels.map((s) => Number.parseFloat(s));
        const steps = new Set(
          values.slice(1).map((v, i) => (v - (values[i] as number)).toFixed(6)),
        );
        expect(steps.size, where).toBe(1);
      }
      // The left axis states the same ticks, top to bottom.
      expect(left).toEqual(bottom);
      hic.destroy();
      el.remove();
    }
  });
});

describe("hic colour bar labels", () => {
  /** The colour bar labels, top to bottom, with their boxes. */
  const barLabels = (el: HTMLElement) =>
    (
      Array.from(
        el.querySelectorAll("svg text[data-ramp-tick]"),
      ) as SVGTextElement[]
    )
      .filter((t) => t.textContent)
      .sort(
        (a, b) => Number(a.getAttribute("y")) - Number(b.getAttribute("y")),
      );
  /** A label as the value it states: "5k" is 5000. */
  const valueStated = (s: string) =>
    Number.parseFloat(s) * (s.endsWith("M") ? 1e6 : s.endsWith("k") ? 1e3 : 1);

  for (const transform of ["linear", "log"] as const) {
    for (const [vmin, vmax] of [
      [5, 12_345.6],
      [5, 6_565.99],
      [0, 12_345.6],
      [0, 0.05],
      [0, 7],
    ] as const) {
      it(`labels round values in one format, ${transform} from ${vmin} to ${vmax}`, () => {
        for (const [w, h, fontSize] of [
          [600, 480, 12],
          [300, 240, 16],
        ] as const) {
          const el = container(w, h);
          const hic = createHic(el, {
            data: {
              columns: { values: decay(64) },
              meta: { n: 64, binSize: 10_000 },
            },
            options: { transform, vmin, vmax, theme: { fontSize } },
          });
          const labels = barLabels(el);
          const texts = labels.map((t) => t.textContent ?? "");
          const where = `${w} x ${h}: ${texts.join(", ")}`;
          expect(labels.length, where).toBeGreaterThan(0);
          // Before the fix: "1.2e+4" over "5", or "6565.99" over "5".
          for (const s of texts) {
            expect(s, where).toMatch(/^-?\d+(\.\d+)?[kM]?$/);
          }
          const units = new Set(
            texts
              .filter((s) => s !== "0")
              .map((s) => s.slice(-1))
              .filter((u) => u === "k" || u === "M"),
          );
          expect(units.size, where).toBeLessThanOrEqual(1);
          const decimals = new Set(
            texts
              .filter((s) => s !== "0")
              .map((s) => /\.(\d+)/.exec(s)?.[1]?.length ?? 0),
          );
          expect(decimals.size, where).toBeLessThanOrEqual(1);
          // Inside the scale, the high values at the top.
          const values = texts.map(valueStated);
          const lo = transform === "log" ? Math.max(0, vmin) : vmin;
          for (const v of values) {
            expect(v, where).toBeGreaterThanOrEqual(lo - 1e-9);
            expect(v, where).toBeLessThanOrEqual(vmax + 1e-9);
          }
          for (let i = 1; i < values.length; i += 1) {
            expect(values[i] as number, where).toBeLessThan(
              values[i - 1] as number,
            );
          }
          // Inside the widget and clear of each other.
          const box = el.getBoundingClientRect();
          const rects = labels.map((t) => t.getBoundingClientRect());
          for (const r of rects) {
            expect(r.right, where).toBeLessThanOrEqual(box.right + 0.5);
          }
          for (let i = 1; i < rects.length; i += 1) {
            expect(rects[i]?.top as number, where).toBeGreaterThanOrEqual(
              (rects[i - 1]?.bottom as number) - 0.5,
            );
          }
          hic.destroy();
          el.remove();
        }
      });
    }
  }

  it("labels a log bar at powers of ten from the smallest count", () => {
    const el = container(600, 480);
    instances.push(
      createHic(el, {
        data: {
          columns: { values: decay(64) },
          meta: { n: 64, binSize: 10_000 },
        },
        options: { transform: "log", vmin: 0, vmax: 12_345.6 },
      }),
    );
    // The log10 scale starts at the smallest count, 1000 / 64; 0 is not on
    // it, and a cell of 0 is drawn as background.
    expect(barLabels(el).map((t) => t.textContent)).toEqual([
      "10k",
      "5k",
      "2k",
      "1k",
      "500",
      "200",
      "100",
    ]);
  });

  // Before the fix a large log scale printed every power in full, and a
  // narrow margin cut them: "10 | 1000 | 1000..." for vmax 1e5 at 300 x 225
  // px and fontSize 20, where the cut "100000" read as a second 1000, and no
  // label at all for vmax 1e9 or 1e15.
  for (const vmax of [1e5, 1e6, 1e9, 1e10, 1e15]) {
    it(`labels a bar to ${vmax} whole and short at small sizes`, () => {
      for (const transform of ["log", "linear"] as const) {
        for (const [w, h, fontSize] of [
          [300, 225, 16],
          [300, 225, 20],
          [400, 300, 16],
          [300, 480, 8],
          [600, 480, 12],
        ] as const) {
          const el = container(w, h);
          const hic = createHic(el, {
            data: {
              columns: { values: decay(64) },
              meta: { n: 64, binSize: 10_000 },
            },
            options: { transform, vmin: 0, vmax, theme: { fontSize } },
          });
          const labels = barLabels(el);
          const texts = labels.map((t) => t.textContent ?? "");
          const where = `${transform}, ${w} x ${h}, font ${fontSize}: ${texts.join(" | ")}`;
          expect(labels.length, where).toBeGreaterThan(0);
          // Whole, never cut, each in at most five characters.
          for (const s of texts) {
            expect(s, where).toMatch(
              /^(0|\d+(\.\d+)?[kM]?|\d+(\.\d+)?e[+-]\d+)$/,
            );
          }
          // One notation for the bar: all in the exponent form, or none.
          const exponent = texts
            .filter((s) => s !== "0")
            .map((s) => /e/.test(s));
          expect(new Set(exponent).size, where).toBeLessThanOrEqual(1);
          // Each states its own value: inside the scale, falling downward.
          const values = texts.map(valueStated);
          for (const v of values) {
            expect(v, where).toBeGreaterThanOrEqual(0);
            expect(v, where).toBeLessThanOrEqual(vmax);
          }
          for (let i = 1; i < values.length; i += 1) {
            expect(values[i] as number, where).toBeLessThan(
              values[i - 1] as number,
            );
          }
          // The top of the bar keeps its label: the top power of ten of a
          // log scale, and a round value in its upper half for a linear one.
          if (transform === "log") {
            expect(values[0], where).toBe(10 ** Math.floor(Math.log10(vmax)));
          } else {
            expect(values[0] as number, where).toBeGreaterThanOrEqual(vmax / 2);
          }
          // Inside the widget and clear of each other.
          const box = el.getBoundingClientRect();
          const rects = labels.map((t) => t.getBoundingClientRect());
          for (const r of rects) {
            expect(r.right, where).toBeLessThanOrEqual(box.right + 0.5);
          }
          for (let i = 1; i < rects.length; i += 1) {
            expect(rects[i]?.top as number, where).toBeGreaterThanOrEqual(
              (rects[i - 1]?.bottom as number) - 0.5,
            );
          }
          hic.destroy();
          el.remove();
        }
      }
    });
  }
});

/** The frame of the map, in client px. */
function mapRect(el: HTMLElement): DOMRect {
  return (
    el.querySelector('svg rect[fill="none"]') as SVGRectElement
  ).getBoundingClientRect();
}

/** The tooltip, or null. */
function tipOf(el: HTMLElement): HTMLElement | null {
  return (Array.from(el.children).find((c) => c.tagName === "DIV") ??
    null) as HTMLElement | null;
}

/** Hover cell (row, col) of an n x n map; the tooltip text when shown. */
function hoverCell(el: HTMLElement, n: number, row: number, col: number) {
  const r = mapRect(el);
  el.dispatchEvent(
    new MouseEvent("mousemove", {
      clientX: r.left + ((col + 0.5) / n) * r.width,
      clientY: r.top + ((row + 0.5) / n) * r.height,
      bubbles: true,
    }),
  );
  const tip = tipOf(el);
  return tip && tip.style.opacity === "1" ? (tip.textContent ?? "") : "";
}

/** RGB of the map canvas at a client px point. */
function mapPixel(el: HTMLElement, x: number, y: number): number[] {
  const canvas = el.querySelector("canvas") as HTMLCanvasElement;
  const box = canvas.getBoundingClientRect();
  const ratio = canvas.width / box.width;
  const copy = document.createElement("canvas");
  copy.width = canvas.width;
  copy.height = canvas.height;
  const ctx = copy.getContext("2d") as CanvasRenderingContext2D;
  ctx.drawImage(canvas, 0, 0);
  const d = ctx.getImageData(
    Math.floor((x - box.left) * ratio),
    Math.floor((y - box.top) * ratio),
    1,
    1,
  ).data;
  return [d[0] as number, d[1] as number, d[2] as number];
}

/** The colour bar's labels with their y, top to bottom. */
function barTicks(el: HTMLElement): { label: string; y: number }[] {
  return (
    Array.from(
      el.querySelectorAll("svg text[data-ramp-tick]"),
    ) as SVGTextElement[]
  )
    .filter((t) => t.textContent)
    .map((t) => ({
      label: t.textContent ?? "",
      y: Number(t.getAttribute("y")),
    }))
    .sort((a, b) => a.y - b.y);
}

describe("hic colour scale", () => {
  it("centres a diverging map on 0", () => {
    // Observed/expected log2 ratios: all 0 but one cell of -2 and one of 1.
    const n = 8;
    const values = new Float64Array(n * n);
    values[0] = -2;
    values[n * n - 1] = 1;
    const el = container(500, 400);
    instances.push(
      createHic(el, {
        data: { columns: { values }, meta: { n } },
        options: { colormap: "rdbu", transform: "linear", vmin: -2 },
      }),
    );
    // Before the fix the scale ran from -2 to 1, so a cell of 0 was pink.
    const r = mapRect(el);
    const white = mapPixel(el, r.left + r.width * 0.5, r.top + r.height * 0.3);
    for (const v of white) expect(Math.abs(v - 247)).toBeLessThanOrEqual(4);
    // The bar runs from -2 to 2, with 0 in the middle.
    const ticks = barTicks(el);
    expect(ticks[0]?.label).toBe("2");
    expect(ticks[ticks.length - 1]?.label).toBe("-2");
    const zero = ticks.find((t) => t.label === "0")?.y as number;
    const mid =
      ((ticks[0]?.y as number) + (ticks[ticks.length - 1]?.y as number)) / 2;
    expect(Math.abs(zero - mid)).toBeLessThan(0.5);
  });

  it("spreads balanced values below 1 on the log scale", () => {
    // Before the fix the log scale was log1p, nearly linear below 1, so a
    // balanced map took round linear ticks and few colours.
    const values = decay(64).map((v) => v * 1e-4);
    const el = container(600, 480);
    instances.push(
      createHic(el, { data: { columns: { values }, meta: { n: 64 } } }),
    );
    const ticks = barTicks(el);
    const y = (s: string) => ticks.find((t) => t.label === s)?.y as number;
    for (const s of ["0.01", "0.02", "0.05"])
      expect(ticks.map((t) => t.label)).toContain(s);
    // On a log10 bar, 0.02 to 0.05 is 1.32 times 0.01 to 0.02.
    expect((y("0.02") - y("0.05")) / (y("0.01") - y("0.02"))).toBeCloseTo(
      Math.log10(2.5) / Math.log10(2),
      1,
    );
  });

  it("titles the colour bar with legendTitle", () => {
    const el = container(600, 480);
    const hic = createHic(el, {
      data: { columns: { values: decay(16) }, meta: { n: 16 } },
      options: { legendTitle: "observed / expected" },
    });
    instances.push(hic);
    const texts = () =>
      Array.from(el.querySelectorAll("svg text")).map((t) => t.textContent);
    expect(texts()).toContain("observed / expected");
    hic.setOptions({ legendTitle: null });
    expect(texts()).toContain("contacts (log)");
  });
});

describe("hic tooltip and interaction", () => {
  it("states each value in full in the tooltip", () => {
    // Before the fix 12345 read 1.2e+4 and 0.004 read 4.0e-3.
    const el = container(600, 400);
    instances.push(
      createHic(el, {
        data: {
          columns: { values: [12_345, 2000.07, 2010.07, 0.004] },
          meta: { n: 2 },
        },
        options: { transform: "linear" },
      }),
    );
    expect(hoverCell(el, 2, 0, 0)).toContain("contacts: 12,345");
    expect(hoverCell(el, 2, 0, 1)).toContain("contacts: 2,000.07");
    expect(hoverCell(el, 2, 1, 0)).toContain("contacts: 2,010.07");
    expect(hoverCell(el, 2, 1, 1)).toContain("contacts: 0.004");
  });

  it("hides the tooltip while a drag pans the map", () => {
    const el = container(600, 400);
    const hic = createHic(el, {
      data: { columns: { values: decay(64) }, meta: { n: 64 } },
    });
    instances.push(hic);
    const canvas = el.querySelector("canvas") as HTMLCanvasElement;
    const r = mapRect(el);
    const at = (x: number, y: number) => ({
      clientX: x,
      clientY: y,
      bubbles: true,
      cancelable: true,
    });
    // Zoom in, so there is room to pan.
    canvas.dispatchEvent(
      new WheelEvent("wheel", {
        deltaY: -400,
        ...at(r.left + r.width / 2, r.top + r.height / 2),
      }),
    );
    expect(hoverCell(el, 64, 32, 32)).toContain("contacts");
    const x0 = r.left + r.width / 2;
    const y0 = r.top + r.height / 2;
    canvas.dispatchEvent(new MouseEvent("mousedown", at(x0, y0)));
    el.dispatchEvent(new MouseEvent("mousemove", at(x0 + 30, y0)));
    // Before the fix the tooltip stayed, naming a cell no longer under it.
    expect(tipOf(el)?.style.opacity).not.toBe("1");
    window.dispatchEvent(new MouseEvent("mouseup", at(x0 + 30, y0)));
  });

  it("zooms only over the map, and lets the wheel scroll the page elsewhere", () => {
    const el = container(600, 400);
    instances.push(
      createHic(el, {
        data: {
          columns: { values: decay(64) },
          meta: { n: 64, binSize: 10_000 },
        },
      }),
    );
    const canvas = el.querySelector("canvas") as HTMLCanvasElement;
    const bar = (
      Array.from(el.querySelectorAll("svg rect")).find((r) =>
        (r.getAttribute("fill") ?? "").startsWith("url("),
      ) as SVGRectElement
    ).getBoundingClientRect();
    const wheelAt = (x: number, y: number) => {
      const e = new WheelEvent("wheel", {
        deltaY: -200,
        clientX: x,
        clientY: y,
        bubbles: true,
        cancelable: true,
      });
      canvas.dispatchEvent(e);
      return e.defaultPrevented;
    };
    const before = xTicks(el);
    const r = mapRect(el);
    // Over the colour bar and over the axis labels under the map.
    expect(wheelAt(bar.left + bar.width / 2, bar.top + bar.height / 2)).toBe(
      false,
    );
    expect(wheelAt(r.left + r.width / 2, r.bottom + 15)).toBe(false);
    expect(xTicks(el)).toEqual(before);
    // Over the map it zooms.
    expect(wheelAt(r.left + r.width / 2, r.top + r.height / 2)).toBe(true);
    expect(xTicks(el)).not.toEqual(before);
  });
});

describe("hic genomic start", () => {
  it("labels the axes and the tooltip from the start coordinate", () => {
    const el = container(600, 400);
    instances.push(
      createHic(el, {
        data: {
          columns: { values: decay(64) },
          meta: { n: 64, binSize: 10_000, start: 1_000_000 },
        },
      }),
    );
    expect(xTicks(el)).toEqual([
      "1.0Mb",
      "1.1Mb",
      "1.2Mb",
      "1.3Mb",
      "1.4Mb",
      "1.5Mb",
      "1.6Mb",
    ]);
    expect(hoverCell(el, 64, 0, 0)).toContain("1.00Mb × 1.00Mb");
    expect(hoverCell(el, 64, 0, 63)).toContain("1.63Mb × 1.00Mb");
  });

  it("ticks round coordinates from a start that is not round", () => {
    const el = container(600, 400);
    instances.push(
      createHic(el, {
        data: {
          columns: { values: decay(64) },
          meta: { n: 64, binSize: 10_000, start: 1_234_567 },
        },
      }),
    );
    const labels = xTicks(el);
    expect(labels.length).toBeGreaterThan(2);
    for (const s of labels) {
      const bp = Math.round(Number.parseFloat(s) * 1e6);
      expect(bp % 100_000, s).toBe(0);
      expect(bp).toBeGreaterThanOrEqual(1_234_567);
      expect(bp).toBeLessThanOrEqual(1_874_567);
    }
  });
});

describe("hic view reset and colour bar position", () => {
  const genomeData = {
    columns: { values: decay(64) },
    meta: { n: 64, binSize: 10_000 },
  };
  /** Zoom in on the middle of the map. */
  const zoomIn = (el: HTMLElement) => {
    const canvas = el.querySelector("canvas") as HTMLCanvasElement;
    const r = mapRect(el);
    for (let i = 0; i < 6; i += 1) {
      canvas.dispatchEvent(
        new WheelEvent("wheel", {
          deltaY: -200,
          clientX: r.left + r.width / 2,
          clientY: r.top + r.height / 2,
          bubbles: true,
          cancelable: true,
        }),
      );
    }
  };

  it("animates the reset of the view, and jumps under reduced motion", async () => {
    const el = container(600, 480);
    const hic = createHic(el, { data: genomeData });
    instances.push(hic);
    const home = xTicks(el).join(" ");
    zoomIn(el);
    const zoomed = xTicks(el).join(" ");
    expect(zoomed).not.toBe(home);
    // Before, the view jumped home within the call.
    (hic as unknown as { resetView(): void }).resetView();
    expect(xTicks(el).join(" ")).toBe(zoomed);
    await expect.poll(() => xTicks(el).join(" "), { timeout: 2000 }).toBe(home);
    const media = vi.spyOn(window, "matchMedia").mockImplementation(
      (query: string) =>
        ({
          matches: query.includes("reduce"),
          media: query,
          addEventListener() {},
          removeEventListener() {},
        }) as unknown as MediaQueryList,
    );
    try {
      zoomIn(el);
      expect(xTicks(el).join(" ")).not.toBe(home);
      (hic as unknown as { resetView(): void }).resetView();
      expect(xTicks(el).join(" ")).toBe(home);
    } finally {
      media.mockRestore();
    }
  });

  it("draws its axes with the axis look: short ticks and muted labels", () => {
    const el = container(600, 480);
    instances.push(
      createHic(el, {
        data: genomeData,
        options: { theme: { axis: "#202020", muted: "#808080" } },
      }),
    );
    const labels = Array.from(
      el.querySelectorAll('svg text[text-anchor="middle"]'),
    ).filter((t) => t.textContent);
    expect(labels.length).toBeGreaterThan(1);
    for (const t of labels) expect(t.getAttribute("fill")).toBe("#808080");
    // Before, the ticks were 5 px and the labels in the axis colour.
    const r = mapRect(el);
    const ticks = Array.from(el.querySelectorAll("svg line")).filter(
      (l) => l.getAttribute("x1") === l.getAttribute("x2"),
    );
    expect(ticks.length).toBeGreaterThan(1);
    for (const l of ticks) {
      const len = Number(l.getAttribute("y2")) - Number(l.getAttribute("y1"));
      expect(len).toBe(4);
      expect(l.getAttribute("stroke")).toBe("#202020");
    }
    expect(r.width).toBeGreaterThan(0);
  });

  it("puts the colour bar where legendPosition says", () => {
    const make = (legendPosition?: "right" | "top" | "bottom" | "none") => {
      const el = container(600, 480);
      instances.push(
        createHic(el, {
          data: genomeData,
          options: legendPosition ? { legendPosition } : {},
        }),
      );
      return el;
    };
    const bar = (el: HTMLElement) =>
      (
        Array.from(el.querySelectorAll("svg rect")).find((r) =>
          (r.getAttribute("fill") ?? "").startsWith("url("),
        ) as SVGRectElement
      ).getBoundingClientRect();
    const right = make();
    expect(bar(right).left).toBeGreaterThan(mapRect(right).right);
    expect(bar(right).height).toBeGreaterThan(bar(right).width);
    // Under the axis labels, flat.
    const bottom = make("bottom");
    const lowest = Math.max(
      ...Array.from(bottom.querySelectorAll('svg text[text-anchor="middle"]'))
        .filter((t) => t.textContent && !t.hasAttribute("data-ramp-tick"))
        .map((t) => t.getBoundingClientRect().bottom),
    );
    expect(bar(bottom).top).toBeGreaterThan(lowest);
    expect(bar(bottom).width).toBeGreaterThan(bar(bottom).height);
    expect(bar(bottom).bottom).toBeLessThanOrEqual(
      bottom.getBoundingClientRect().bottom,
    );
    // Above the map.
    const top = make("top");
    expect(bar(top).bottom).toBeLessThan(mapRect(top).top);
    // None.
    const none = make("none");
    expect(none.querySelector("svg linearGradient")).toBeNull();
  });
});
