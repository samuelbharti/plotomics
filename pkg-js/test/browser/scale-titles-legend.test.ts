import { afterEach, describe, expect, it } from "vitest";
import { createEmbedding } from "../../src/components/embedding.js";
import { createHeatmap } from "../../src/components/heatmap.js";
import { createHic } from "../../src/components/hic.js";
import { type KmOptions, createKm } from "../../src/components/km.js";
import { createNetwork } from "../../src/components/network.js";
import { createTreemap } from "../../src/components/treemap.js";
import { createVolcano } from "../../src/components/volcano.js";
import {
  DEFAULT_PADDING,
  type PlotomicsData,
  type PlotomicsInstance,
  defaultTheme,
  layoutTitles,
} from "../../src/core/index.js";

// The titles, the default palette and the KM legend on large data. The
// sizes are below the full omics sizes where a plot draws with WebGL, so
// the file stays quick on a CI runner; the plots and the checks are the
// same.

type Inst = PlotomicsInstance<unknown>;

const TEXTS = {
  title: "Expression atlas of the cohort",
  subtitle: "Simulated data: every point, cell, bin, leaf or node of the set",
  caption: "Source: simulated data",
};

let alive: Inst[] = [];
afterEach(() => {
  for (const i of alive) i.destroy();
  alive = [];
  document.body.replaceChildren();
});

function mount(width: number, height: number): HTMLElement {
  const el = document.createElement("div");
  el.style.cssText = `width:${width}px;height:${height}px;`;
  document.body.appendChild(el);
  return el;
}

/** Wait `ms`, then a frame: WebGL plots draw on later frames. */
async function settle(ms: number): Promise<void> {
  await new Promise((r) => setTimeout(r, ms));
  await new Promise((r) => requestAnimationFrame(() => r(null)));
}

// ---------------------------------------------------------------------------
// Data
// ---------------------------------------------------------------------------

/** A deterministic random number generator, uniform in [0, 1). */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normal(r: () => number): number {
  return (
    Math.sqrt(-2 * Math.log(Math.max(r(), 1e-12))) * Math.cos(2 * Math.PI * r())
  );
}

const pad2 = (i: number) => String(i).padStart(2, "0");

/** `n` cells in `k` clusters on a ring. */
function embeddingData(n: number, k: number): PlotomicsData {
  const r = rng(7);
  const x = new Float64Array(n);
  const y = new Float64Array(n);
  const color: string[] = new Array(n);
  for (let i = 0; i < n; i += 1) {
    const c = i % k;
    x[i] = Math.cos((2 * Math.PI * c) / k) * 20 + normal(r) * 1.5;
    y[i] = Math.sin((2 * Math.PI * c) / k) * 20 + normal(r) * 1.5;
    color[i] = `cluster ${pad2(c + 1)}`;
  }
  return { columns: { x, y, color } };
}

function volcanoData(n: number): PlotomicsData {
  const r = rng(11);
  const x = new Float64Array(n);
  const y = new Float64Array(n);
  const label: string[] = new Array(n);
  for (let i = 0; i < n; i += 1) {
    x[i] = normal(r) * 1.2;
    y[i] = Math.abs(x[i] as number) * (1 + 4 * r()) + r() * 2;
    label[i] = `GENE${i}`;
  }
  return { columns: { x, y, label } };
}

function matrixData(rows: number, cols: number): PlotomicsData {
  const values = new Float64Array(rows * cols);
  for (let i = 0; i < values.length; i += 1) {
    values[i] =
      Math.sin(Math.floor(i / cols) / 37) * Math.cos((i % cols) / 23) * 3;
  }
  return {
    columns: { values },
    meta: {
      nrows: rows,
      ncols: cols,
      rowLabels: Array.from({ length: rows }, (_, i) => `GENE_${i + 1}`),
      colLabels: Array.from({ length: cols }, (_, i) => `sample_${i + 1}`),
    },
  };
}

function hicData(n: number): PlotomicsData {
  const values = new Float64Array(n * n);
  for (let i = 0; i < n; i += 1) {
    for (let j = 0; j < n; j += 1) {
      values[i * n + j] = 2000 / (Math.abs(i - j) + 1) ** 1.1;
    }
  }
  return { columns: { values }, meta: { n, binSize: 10_000 } };
}

/** `groups` pathways of `perGroup` genes each, under one root. */
function treemapData(groups: number, perGroup: number): PlotomicsData {
  const r = rng(19);
  const id = ["root"];
  const parent = [""];
  const value = [0];
  const labels = ["All pathways"];
  for (let g = 0; g < groups; g += 1) {
    id.push(`P${g}`);
    parent.push("root");
    value.push(0);
    labels.push(`Pathway ${g + 1}`);
  }
  for (let g = 0; g < groups; g += 1) {
    for (let k = 0; k < perGroup; k += 1) {
      id.push(`g${g}_${k}`);
      parent.push(`P${g}`);
      value.push(1 + Math.floor(r() * 50));
      labels.push(`GENE${g}_${k}`);
    }
  }
  return { columns: { id, parent, value }, meta: { labels } };
}

/** `nodes` nodes on a grid, `edges` edges between near nodes, 12 modules. */
function networkData(nodes: number, edges: number): PlotomicsData {
  const r = rng(23);
  const side = Math.ceil(Math.sqrt(nodes));
  const id = Array.from({ length: nodes }, (_, i) => `N${i}`);
  const pairs: [string, string][] = [];
  for (let e = 0; e < edges; e += 1) {
    const a = Math.floor(r() * nodes);
    const b = Math.min(
      nodes - 1,
      Math.max(0, a + Math.floor((r() - 0.5) * 4 * side)),
    );
    pairs.push([id[a] as string, id[b === a ? (a + 1) % nodes : b] as string]);
  }
  return {
    columns: {
      id,
      x: id.map((_, i) => i % side),
      y: id.map((_, i) => Math.floor(i / side)),
      size: id.map(() => 4),
    },
    meta: {
      edges: pairs,
      nodeGroup: id.map((_, i) => `module ${(i % 12) + 1}`),
    },
  };
}

/**
 * Kaplan-Meier estimates of `strata` strata of `patients` patients each,
 * with a Greenwood band, the censoring ticks and a risk table.
 */
function kmData(strata: number, patients: number): PlotomicsData {
  const r = rng(29);
  const time: number[] = [];
  const surv: number[] = [];
  const lower: number[] = [];
  const upper: number[] = [];
  const group: string[] = [];
  const censorTime: number[] = [];
  const censorSurv: number[] = [];
  const censorGroup: string[] = [];
  const groups = Array.from(
    { length: strata },
    (_, s) => `stratum ${pad2(s + 1)}`,
  );
  const riskTimes = [0, 12, 24, 36, 48, 60, 72, 84, 96, 108, 120];
  const riskCounts: number[] = [];
  groups.forEach((g, s) => {
    const rate = 0.006 + 0.002 * (s % 20);
    const pts = Array.from({ length: patients }, () => {
      const event = -Math.log(Math.max(r(), 1e-9)) / rate;
      const cens = r() * 130;
      return {
        t: Math.round(Math.min(event, cens) * 10) / 10,
        d: event <= cens,
      };
    }).sort((a, b) => a.t - b.t);
    let atRisk = patients;
    let s0 = 1;
    let green = 0;
    time.push(0);
    surv.push(1);
    lower.push(1);
    upper.push(1);
    group.push(g);
    for (let i = 0; i < pts.length; ) {
      const t = (pts[i] as { t: number }).t;
      let d = 0;
      let c = 0;
      for (; i < pts.length && (pts[i] as { t: number }).t === t; i += 1) {
        if ((pts[i] as { d: boolean }).d) d += 1;
        else c += 1;
      }
      if (d > 0) {
        s0 *= 1 - d / atRisk;
        if (atRisk > d) green += d / (atRisk * (atRisk - d));
        const se = Math.sqrt(green);
        time.push(t);
        surv.push(s0);
        lower.push(Math.max(0, s0 * Math.exp(-1.96 * se)));
        upper.push(Math.min(1, s0 * Math.exp(1.96 * se)));
        group.push(g);
      }
      for (let k = 0; k < c; k += 1) {
        censorTime.push(t);
        censorSurv.push(s0);
        censorGroup.push(g);
      }
      atRisk -= d + c;
    }
    for (const rt of riskTimes) {
      riskCounts.push(pts.filter((p) => p.t >= rt).length);
    }
  });
  return {
    columns: { time, surv, lower, upper, group },
    meta: {
      groups,
      riskTimes,
      riskCounts,
      censorTime,
      censorSurv,
      censorGroup,
      pLabel: "log-rank p < 0.001",
    },
  };
}

// ---------------------------------------------------------------------------
// Titles over the largest plots
// ---------------------------------------------------------------------------

interface Big {
  name: string;
  /** Whether it draws with WebGL, on later frames. */
  gl: boolean;
  make(el: HTMLElement, options: object): Inst;
}

const BIG: Big[] = [
  {
    name: "embedding, 200k points in 40 clusters",
    gl: true,
    make: (el, options) =>
      createEmbedding(el, {
        data: embeddingData(200_000, 40),
        options,
      }) as unknown as Inst,
  },
  {
    name: "volcano, 100k points with top-N labels",
    gl: true,
    make: (el, options) =>
      createVolcano(el, {
        data: volcanoData(100_000),
        options: { ...options, labelTopN: 10 },
      }) as unknown as Inst,
  },
  {
    name: "heatmap, 1000 x 1000 cells",
    gl: false,
    make: (el, options) =>
      createHeatmap(el, {
        data: matrixData(1000, 1000),
        options,
      }) as unknown as Inst,
  },
  {
    name: "hic, 1024 x 1024 bins",
    gl: false,
    make: (el, options) =>
      createHic(el, { data: hicData(1024), options }) as unknown as Inst,
  },
  {
    name: "treemap, 60k leaves",
    gl: false,
    make: (el, options) =>
      createTreemap(el, {
        data: treemapData(200, 300),
        options,
      }) as unknown as Inst,
  },
  {
    name: "network, 2000 nodes and 8000 edges",
    gl: true,
    make: (el, options) =>
      createNetwork(el, {
        data: networkData(2000, 8000),
        options,
      }) as unknown as Inst,
  },
];

const W = 900;
const H = 600;

function titleLayer(el: HTMLElement): SVGSVGElement | null {
  return el.querySelector("svg[data-plotomics-titles]");
}

function titleLines(el: HTMLElement): [string | null, string | null][] {
  return Array.from(titleLayer(el)?.querySelectorAll("text") ?? []).map((t) => [
    t.getAttribute("data-plotomics-title"),
    t.textContent,
  ]);
}

/**
 * The PNG `run` makes, and how often it encodes a canvas as an image and
 * decodes an image into a bitmap.
 */
async function pngCodec(run: () => Promise<Blob | null | undefined>) {
  let encodes = 0;
  let decodes = 0;
  const toBlob = HTMLCanvasElement.prototype.toBlob;
  const bitmap = window.createImageBitmap;
  HTMLCanvasElement.prototype.toBlob = function (
    this: HTMLCanvasElement,
    ...args: Parameters<HTMLCanvasElement["toBlob"]>
  ) {
    encodes += 1;
    return toBlob.apply(this, args);
  };
  window.createImageBitmap = ((...args: Parameters<typeof bitmap>) => {
    decodes += 1;
    return bitmap.apply(window, args);
  }) as typeof bitmap;
  try {
    const png = (await run()) as Blob;
    return { png, encodes, decodes };
  } finally {
    HTMLCanvasElement.prototype.toBlob = toBlob;
    window.createImageBitmap = bitmap;
  }
}

/** Dark pixels of a PNG of an element `cssW` px wide, rows `top` to `bottom`. */
async function inkIn(png: Blob, cssW: number, top: number, bottom: number) {
  const bitmap = await createImageBitmap(png);
  const c = document.createElement("canvas");
  c.width = bitmap.width;
  c.height = bitmap.height;
  const ctx = c.getContext("2d") as CanvasRenderingContext2D;
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  const k = c.width / cssW;
  const y0 = Math.floor(top * k);
  const y1 = Math.min(c.height, Math.ceil(bottom * k));
  const d = ctx.getImageData(0, y0, Math.floor(c.width / 2), y1 - y0).data;
  let n = 0;
  for (let i = 0; i < d.length; i += 4) {
    if (
      (d[i] as number) < 120 &&
      (d[i + 1] as number) < 120 &&
      (d[i + 2] as number) < 120
    ) {
      n += 1;
    }
  }
  return { n, width: c.width, height: c.height };
}

describe.each(BIG)("titles over the $name", (big) => {
  it("draws, follows setOptions and resize, and keeps them in both exports", async () => {
    const el = mount(W, H);
    const inst = big.make(el, TEXTS);
    alive.push(inst);
    await settle(big.gl ? 300 : 30);
    expect(titleLines(el)).toEqual([
      ["title", TEXTS.title],
      ["subtitle", TEXTS.subtitle],
      ["caption", TEXTS.caption],
    ]);

    // Nothing of the plot runs into the title block or the caption.
    const room = layoutTitles(TEXTS, W, H, defaultTheme);
    const box = el.getBoundingClientRect();
    const top = box.top + DEFAULT_PADDING + room.top;
    const bottom = box.bottom - DEFAULT_PADDING - room.bottom;
    const layer = titleLayer(el);
    const over: string[] = [];
    for (const node of [
      ...Array.from(el.querySelectorAll("svg *")),
      ...Array.from(el.querySelectorAll("canvas")),
    ]) {
      if (layer?.contains(node)) continue;
      if (!(node instanceof SVGGraphicsElement || node.localName === "canvas"))
        continue;
      const r = node.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      if (r.top < top - 0.5 || r.bottom > bottom + 0.5) {
        over.push(`${node.localName} ${node.textContent ?? ""}`.trim());
      }
    }
    expect(over).toEqual([]);

    // A new title of the same height changes the text alone.
    inst.setOptions({ title: "Expression atlas, renamed" } as never);
    expect(titleLines(el)[0]).toEqual(["title", "Expression atlas, renamed"]);
    // No subtitle: the plot takes the room back.
    inst.setOptions({ subtitle: "" } as never);
    expect(titleLines(el).map(([role]) => role)).toEqual(["title", "caption"]);
    await settle(big.gl ? 100 : 0);

    el.style.width = "700px";
    el.style.height = "480px";
    inst.resize(700, 480);
    await settle(big.gl ? 200 : 0);
    expect(titleLayer(el)?.getAttribute("width")).toBe("700");
    const caption = titleLayer(el)?.querySelector(
      '[data-plotomics-title="caption"]',
    );
    expect(Number(caption?.getAttribute("y"))).toBeLessThan(480);

    const svg = inst.exportSVG?.() as string;
    const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
    expect(
      Array.from(doc.querySelectorAll("[data-plotomics-title]")).map(
        (t) => t.textContent,
      ),
    ).toEqual(["Expression atlas, renamed", TEXTS.caption]);

    // The text goes into the plot's own image, encoded once.
    const { png, encodes, decodes } = await pngCodec(async () =>
      inst.exportPNG?.(2),
    );
    expect([encodes, decodes]).toEqual([1, 0]);
    const ink = await inkIn(png, 700, DEFAULT_PADDING, DEFAULT_PADDING + 18);
    expect(ink.width).toBe(1400);
    expect(ink.height).toBe(960);
    expect(ink.n).toBeGreaterThan(100);
  });
});

// ---------------------------------------------------------------------------
// The default palette at many groups
// ---------------------------------------------------------------------------

describe("the default palette at many groups", () => {
  it("gives 40 embedding clusters distinct legend colours, 20 listed", async () => {
    const el = mount(W, H);
    alive.push(
      createEmbedding(el, {
        data: embeddingData(200_000, 40),
      }) as unknown as Inst,
    );
    await settle(300);
    const rows = Array.from(el.querySelectorAll("svg text")).filter((t) =>
      /^cluster \d+$/.test(t.textContent ?? ""),
    );
    const fills = rows.map((t) =>
      t.previousElementSibling?.getAttribute("fill")?.toLowerCase(),
    );
    expect(rows.length).toBe(20);
    expect(new Set(fills).size).toBe(20);
    const more = Array.from(el.querySelectorAll("svg text")).find((t) =>
      /^\+\d+ more$/.test(t.textContent ?? ""),
    );
    expect(more?.textContent).toBe("+20 more");
  });

  it("gives 25 KM strata 20 distinct colours, never one shared by neighbours", () => {
    const el = mount(900, 700);
    alive.push(createKm(el, { data: kmData(25, 80) }) as unknown as Inst);
    const strokes = Array.from(el.querySelectorAll("[data-legend-key]")).map(
      (g) => g.querySelector("line")?.getAttribute("stroke")?.toLowerCase(),
    );
    expect(strokes.length).toBe(25);
    expect(new Set(strokes.slice(0, 20)).size).toBe(20);
    for (let i = 1; i < strokes.length; i += 1) {
      expect(strokes[i], `strata ${i} and ${i + 1}`).not.toBe(strokes[i - 1]);
    }
  });
});

// ---------------------------------------------------------------------------
// The KM legend with 20 strata of 500 patients each
// ---------------------------------------------------------------------------

describe("km legend with 20 strata of 500 patients each", () => {
  const DATA = kmData(20, 500);
  const make = (w: number, h: number, options: Partial<KmOptions> = {}) => {
    const el = mount(w, h);
    const km = createKm(el, {
      data: DATA,
      options: { showCI: true, legendTitle: "Stratum", ...options },
    });
    alive.push(km as unknown as Inst);
    return { el, km };
  };
  const entries = (el: HTMLElement) =>
    Array.from(el.querySelectorAll("[data-legend-key]")) as SVGGElement[];
  const faded = (el: HTMLElement) =>
    entries(el).filter((g) => g.getAttribute("opacity") === "0.25").length;
  type Box = { x0: number; x1: number; y0: number; y1: number };
  const box = (n: Element): Box => {
    const r = n.getBoundingClientRect();
    return { x0: r.left, x1: r.right, y0: r.top, y1: r.bottom };
  };
  const overlap = (a: Box, b: Box) =>
    a.x0 < b.x1 - 0.5 &&
    b.x0 < a.x1 - 0.5 &&
    a.y0 < b.y1 - 0.5 &&
    b.y0 < a.y1 - 0.5;
  /** The curve panel, from the y axis line and the time axis line. */
  function panel(el: HTMLElement): Box {
    const svg = el.querySelector("svg") as SVGSVGElement;
    const s = svg.getBoundingClientRect();
    const n = (l: Element, a: string) => Number(l.getAttribute(a));
    const lines = Array.from(svg.querySelectorAll("line")).filter(
      (l) => !l.closest("[data-legend-key]"),
    );
    const yAxis = lines.find(
      (l) => n(l, "x1") === n(l, "x2") && n(l, "y2") - n(l, "y1") > 20,
    ) as Element;
    const xAxis = lines.find(
      (l) => n(l, "y1") === n(l, "y2") && n(l, "x2") - n(l, "x1") > 20,
    ) as Element;
    return {
      x0: s.left + n(yAxis, "x1"),
      x1: s.left + n(xAxis, "x2"),
      y0: s.top + n(yAxis, "y1"),
      y1: s.top + n(xAxis, "y1"),
    };
  }

  const CASES = (["top", "bottom", "right"] as const).flatMap((position) =>
    (
      [
        [800, 600],
        [400, 300],
      ] as const
    ).map(([w, h]) => ({ position, w, h })),
  );

  it.each(CASES)(
    "fits the legend $position at $w x $h px, clear of the plot",
    ({ position, w, h }) => {
      const { el } = make(w, h, { legendPosition: position });
      const listed = entries(el);
      const legend = listed[0]?.parentElement as Element;
      const texts = Array.from(el.querySelectorAll("svg text"));
      const more = texts
        .map((t) => t.textContent ?? "")
        .find((t) => /^\+\d+ more$/.test(t));
      // Every stratum is listed or counted.
      const counted = more ? Number(more.slice(1, -5)) : 0;
      expect(listed.length).toBeGreaterThan(0);
      expect(listed.length + counted).toBe(20);
      if (w === 800) expect(more).toBeUndefined();
      // Inside the element, off the panel and off every other text.
      const lb = box(legend);
      const eb = box(el);
      expect(lb.x0).toBeGreaterThanOrEqual(eb.x0 - 0.5);
      expect(lb.x1).toBeLessThanOrEqual(eb.x1 + 0.5);
      expect(lb.y0).toBeGreaterThanOrEqual(eb.y0 - 0.5);
      expect(lb.y1).toBeLessThanOrEqual(eb.y1 + 0.5);
      expect(overlap(lb, panel(el))).toBe(false);
      const hit = texts
        .filter((t) => !legend.contains(t) && overlap(box(t), lb))
        .map((t) => t.textContent);
      expect(hit).toEqual([]);
    },
  );

  it("fades on hover, pins on a click and clears the pin with new data", () => {
    const { el, km } = make(800, 600);
    const [a, b] = entries(el) as [SVGGElement, SVGGElement];
    a.dispatchEvent(new MouseEvent("mouseenter"));
    expect(faded(el)).toBe(19);
    expect(a.getAttribute("opacity")).toBeNull();
    a.dispatchEvent(new MouseEvent("mouseleave"));
    expect(faded(el)).toBe(0);

    b.dispatchEvent(new MouseEvent("mouseenter"));
    b.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    b.dispatchEvent(new MouseEvent("mouseleave"));
    el.dispatchEvent(new MouseEvent("mouseleave"));
    expect(faded(el)).toBe(19);
    expect(b.getAttribute("opacity")).toBeNull();
    km.setData(DATA);
    expect(faded(el)).toBe(0);
  });

  it("fades the other strata while the pointer moves over the curves", () => {
    const { el } = make(800, 600);
    const p = panel(el);
    // Somewhere along the time axis the pointer comes onto a curve.
    let seen = 0;
    for (let k = 0; k < 40 && !seen; k += 1) {
      el.dispatchEvent(
        new MouseEvent("mousemove", {
          clientX: p.x0 + 4 + k * 3,
          clientY: p.y0 + 4 + k * 2,
          bubbles: true,
        }),
      );
      seen = faded(el);
    }
    expect(seen).toBe(19);
    el.dispatchEvent(new MouseEvent("mouseleave"));
    expect(faded(el)).toBe(0);
  });

  it("keeps the legend and the titles in both exports", async () => {
    const { km } = make(800, 600, { ...TEXTS, legendPosition: "right" });
    const svg = km.exportSVG?.() as string;
    const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
    expect(doc.querySelectorAll("[data-legend-key]").length).toBe(20);
    expect(doc.querySelectorAll("[data-plotomics-title]").length).toBe(3);
    const { png, encodes, decodes } = await pngCodec(async () =>
      km.exportPNG?.(2),
    );
    expect([encodes, decodes]).toEqual([1, 0]);
    const ink = await inkIn(png, 800, DEFAULT_PADDING, DEFAULT_PADDING + 18);
    expect(ink.width).toBe(1600);
    expect(ink.n).toBeGreaterThan(100);
  });
});
