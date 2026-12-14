import { afterEach, describe, expect, it } from "vitest";
import { createProfile } from "../../src/components/profile.js";
import {
  createTreemap,
  mixBytes,
  tintAmount,
} from "../../src/components/treemap.js";
import {
  anyFaint,
  createUpset,
  DOT_CONTRAST,
  degreeColours,
  dotGrounds,
  dotNeedsRing,
  upsetSetColours,
} from "../../src/components/upset.js";
import { createViolin } from "../../src/components/violin.js";
import {
  categoricalColors,
  darkTheme,
  type PlotomicsInstance,
  type PlotomicsTheme,
  resolveTheme,
  rgbToHex,
} from "../../src/core/index.js";
import { contrastRatio } from "../../src/core/paint.js";

// The set plots at the sizes omics data reaches: 30 gene sets over 20,000
// genes with every intersection that holds a gene, 200,000 open chromatin
// peaks over 30 cell types in colour, 60,000 genes in 600 gene sets under
// 20 pathways (and under 200 pathways for the colours), 50 genes in 30
// clusters as violins, and 1,536 mutation contexts as a profile. Each
// check draws, hovers, updates and exports at that size, and looks for the
// row bands, the counts, the colours, the hover fade and the tinted tiles.
// Only the UpSet colours are timed, against the plot in one colour.

let instances: PlotomicsInstance<unknown>[] = [];
afterEach(() => {
  for (const i of instances) i.destroy();
  instances = [];
  document.body.replaceChildren();
});

function mount(w: number, h: number): HTMLElement {
  const el = document.createElement("div");
  el.style.cssText = `width:${w}px;height:${h}px;`;
  document.body.appendChild(el);
  return el;
}

/** A seeded uniform random number generator. */
function seeded(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

const hex = (s: string) =>
  [1, 3, 5].map((i) => Number.parseInt(s.slice(i, i + 2), 16));
const far = (a: number[], b: number[]) =>
  Math.max(...[0, 1, 2].map((i) => Math.abs((a[i] ?? 0) - (b[i] ?? 0))));

/** RGBA of a canvas at a point in CSS px. */
function px(canvas: HTMLCanvasElement, x: number, y: number): number[] {
  const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
  const k = canvas.width / canvas.clientWidth;
  const d = ctx.getImageData(Math.floor(x * k), Math.floor(y * k), 1, 1).data;
  return [d[0], d[1], d[2], d[3]] as number[];
}

const svgTexts = (el: HTMLElement) =>
  Array.from(el.querySelectorAll("svg text")) as SVGTextElement[];

/** The text of the tooltip while it shows, else "". */
function tooltip(el: HTMLElement): string {
  const tip = Array.from(el.children).find((c) => c.tagName === "DIV") as
    | HTMLElement
    | undefined;
  return tip && tip.style.opacity === "1" ? (tip.textContent ?? "") : "";
}

/** Move the pointer to a point of the element, in px of the element. */
function moveTo(el: HTMLElement, x: number, y: number) {
  const r = el.getBoundingClientRect();
  el.dispatchEvent(
    new MouseEvent("mousemove", {
      clientX: r.left + x,
      clientY: r.top + y,
      bubbles: true,
    }),
  );
}

/** Wait, a frame at a time, until `ok()` holds; fail after `ms`. */
async function until(ok: () => boolean, ms = 3000): Promise<void> {
  const end = performance.now() + ms;
  while (!ok()) {
    if (performance.now() > end) throw new Error("timed out");
    await new Promise((r) => requestAnimationFrame(r));
  }
}

// ---------------------------------------------------------------------------
// UpSet
// ---------------------------------------------------------------------------

/**
 * 30 gene sets over 20,000 genes: a low rate per set, and ten modules of
 * three sets that tend to hold the same genes. Every intersection that
 * holds a gene, the largest first: some 5,000 of them.
 */
function geneSets(n = 20000, nSets = 30) {
  const rand = seeded(11);
  const base = Array.from(
    { length: nSets },
    (_, k) => 0.01 + (0.07 * ((k * 7) % nSets)) / nSets,
  );
  const modules = Array.from({ length: 10 }, (_, m) => [
    m % nSets,
    (m * 3 + 1) % nSets,
    (m * 7 + 2) % nSets,
  ]);
  const counts = new Map<number, number>();
  const setSizes = new Array<number>(nSets).fill(0);
  for (let g = 0; g < n; g += 1) {
    const mod =
      rand() < 0.6 ? modules[Math.floor(rand() * modules.length)] : null;
    let key = 0;
    for (let k = 0; k < nSets; k += 1) {
      if (rand() < (mod?.includes(k) ? 0.55 : (base[k] as number))) {
        key |= 1 << k;
      }
    }
    if (key === 0) continue;
    for (let k = 0; k < nSets; k += 1) {
      if (key & (1 << k)) setSizes[k] = (setSizes[k] as number) + 1;
    }
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const rows = [...counts].sort((a, b) => b[1] - a[1] || a[0] - b[0]);
  const membership: number[] = [];
  for (const [key] of rows) {
    for (let k = 0; k < nSets; k += 1) membership.push(key & (1 << k) ? 1 : 0);
  }
  return {
    columns: { size: rows.map((r) => r[1]) },
    meta: {
      sets: Array.from({ length: nSets }, (_, k) => `SET_${k + 1}`),
      setSizes,
      membership,
      total: n,
    },
  };
}

/** The first `n` intersections of `data`. */
function first(data: ReturnType<typeof geneSets>, n: number) {
  const nSets = data.meta.sets.length;
  return {
    columns: { size: data.columns.size.slice(0, n) },
    meta: {
      ...data.meta,
      membership: data.meta.membership.slice(0, n * nSets),
    },
  };
}

const upsetTheme: Partial<PlotomicsTheme> = {
  background: "#ffffff",
  foreground: "#111111",
  axis: "#334455",
  grid: "#dddddd",
  muted: "#777777",
  padding: 0,
};

/**
 * Where the matrix sits, in px of the plot box: the set names end 10 px
 * left of it, it ends 2 px from the right, and its columns share the
 * width equally.
 */
function upsetGeometry(el: HTMLElement, shown: number) {
  const name = (k: number) =>
    svgTexts(el).find(
      (t) => t.textContent === `SET_${k + 1}`,
    ) as SVGTextElement;
  const box = Number(el.querySelector("svg")?.getAttribute("width"));
  const left = Number(name(0).getAttribute("x")) + 10;
  const colW = (box - left - 2) / shown;
  const rowY = (k: number) =>
    Number(name(k).getAttribute("y")) -
    0.35 * Number(name(k).getAttribute("font-size"));
  const rect = (
    el.querySelector("svg") as SVGSVGElement
  ).getBoundingClientRect();
  const move = (x: number, y: number) =>
    el.dispatchEvent(
      new MouseEvent("mousemove", {
        clientX: rect.left + x,
        clientY: rect.top + y,
        bubbles: true,
      }),
    );
  return { left, colW, rowY, name, move };
}

/** The counts above the bars: centred, and not the rotated axis title. */
const countTexts = (el: HTMLElement) =>
  svgTexts(el).filter(
    (t) =>
      t.getAttribute("text-anchor") === "middle" &&
      !t.getAttribute("transform"),
  );

describe("UpSet plot at scale", () => {
  const all = geneSets();

  it("draws the first columns that fit of every intersection of 30 sets", async () => {
    const n = all.columns.size.length;
    expect(n).toBeGreaterThan(2000);
    const el = mount(1000, 520);
    const plot = createUpset(el, {
      data: all,
      options: { theme: upsetTheme },
    });
    instances.push(plot);
    const corner = svgTexts(el)
      .map((t) => t.textContent ?? "")
      .find((s) => s.startsWith("first "));
    const m = /^first ([\d,]+) of ([\d,]+) intersections/.exec(corner ?? "");
    expect(m?.[2]).toBe(n.toLocaleString());
    const shown = Number(m?.[1]?.replace(/,/g, ""));
    expect(shown).toBeGreaterThan(100);
    expect(shown).toBeLessThan(n);
    // Every set keeps its name, in text of 10 px or more: the bars give
    // up height to the matrix. 3 px columns leave no room for counts.
    const g = upsetGeometry(el, shown);
    for (let k = 0; k < 30; k += 1) {
      expect(g.name(k)).toBeDefined();
      expect(
        Number(g.name(k).getAttribute("font-size")),
      ).toBeGreaterThanOrEqual(10);
    }
    expect(countTexts(el)).toHaveLength(0);

    // A column hover fades the plot and names the column's sets.
    const hover = el.querySelectorAll("canvas")[1] as HTMLCanvasElement;
    g.move(g.left + 2.5 * g.colW, g.rowY(15));
    expect(px(hover, 2, 2)[3]).toBeGreaterThan(0);
    expect(tooltip(el)).toMatch(/^[\d,]+ \([\d.]+%\)SET_\d+/);
    // A set hover keeps that set's name and fades the others.
    g.move(g.left - 20, g.rowY(4));
    expect(g.name(4).getAttribute("opacity")).toBeNull();
    expect(g.name(5).getAttribute("opacity")).toBe("0.3");

    // Updates and exports at this size, with the hover left out of both.
    plot.setData(all);
    plot.resize(700, 400);
    plot.setOptions({ barFraction: 0.5 });
    plot.resize(1000, 520);
    const svg = plot.exportSVG?.() ?? "";
    expect(svg).toContain("<image");
    expect(svg).not.toContain('opacity="0.3"');
    const png = (await plot.exportPNG?.(1)) as Blob;
    expect(png.size).toBeGreaterThan(1000);
  });

  it("prints the 40 largest counts without overlap, over row bands", () => {
    const el = mount(1000, 520);
    instances.push(
      createUpset(el, {
        data: first(all, 40),
        options: { theme: upsetTheme },
      }),
    );
    const counts = countTexts(el);
    expect(counts).toHaveLength(40);
    const boxes = counts.map((t) => t.getBBox()).sort((a, b) => a.x - b.x);
    for (let i = 1; i < boxes.length; i += 1) {
      const a = boxes[i - 1] as DOMRect;
      const b = boxes[i] as DOMRect;
      expect(a.x + a.width, `count ${i}`).toBeLessThanOrEqual(b.x);
    }
    // Between two columns, a band row shows the grid colour at 60%, the
    // next row the background.
    const g = upsetGeometry(el, 40);
    const plot = el.querySelector("canvas") as HTMLCanvasElement;
    const band = [0, 1, 2].map((k) =>
      Math.round(255 + 0.6 * ((hex("#dddddd")[k] as number) - 255)),
    );
    for (const i of [0, 10, 39]) {
      const x = g.left + i * g.colW + 2;
      expect(far(px(plot, x, g.rowY(0)), band)).toBeLessThan(3);
      expect(far(px(plot, x, g.rowY(1)), [255, 255, 255])).toBeLessThan(3);
      expect(far(px(plot, x, g.rowY(28)), band)).toBeLessThan(3);
      expect(far(px(plot, x, g.rowY(29)), [255, 255, 255])).toBeLessThan(3);
    }
  });
});

// ---------------------------------------------------------------------------
// UpSet colours
// ---------------------------------------------------------------------------

/** Thirty cell types in six lineages: T and NK, B, myeloid, progenitors, stroma, epithelium. */
const CELL_TYPES = [
  "naive CD4 T",
  "memory CD4 T",
  "regulatory T",
  "naive CD8 T",
  "effector CD8 T",
  "MAIT",
  "gamma-delta T",
  "NK",
  "naive B",
  "memory B",
  "plasmablast",
  "classical monocyte",
  "non-classical monocyte",
  "cDC1",
  "cDC2",
  "plasmacytoid DC",
  "macrophage",
  "neutrophil",
  "basophil",
  "mast cell",
  "HSC",
  "erythroid progenitor",
  "megakaryocyte",
  "endothelial",
  "fibroblast",
  "smooth muscle",
  "keratinocyte",
  "hepatocyte",
  "alveolar type 2",
  "enterocyte",
];
const LINEAGES = [
  [0, 1, 2, 3, 4, 5, 6, 7],
  [8, 9, 10],
  [11, 12, 13, 14, 15, 16, 17, 18, 19],
  [20, 21, 22],
  [23, 24, 25],
  [26, 27, 28, 29],
];

/**
 * 200,000 open chromatin peaks over the 30 cell types, as an atlas of
 * accessible regions gives them: 45% of the peaks open in some of the
 * cell types of one lineage, the first lineages more often, and each cell
 * type opens peaks of its own at a rate that falls from 9% for the first
 * to under 1% for the last. Every intersection that holds a peak, the
 * largest first: the set sizes are skewed and most of the intersections
 * hold a handful of peaks.
 */
function peakSets(n = 200_000) {
  const rand = seeded(5);
  const nSets = CELL_TYPES.length;
  const rate = Array.from(
    { length: nSets },
    (_, k) => 0.003 + 0.09 * 0.85 ** k,
  );
  const counts = new Map<number, number>();
  for (let e = 0; e < n; e += 1) {
    let key = 0;
    if (rand() < 0.45) {
      const lineage = LINEAGES[
        Math.floor(rand() ** 1.6 * LINEAGES.length)
      ] as number[];
      for (const k of lineage) if (rand() < 0.55) key |= 1 << k;
    }
    for (let k = 0; k < nSets; k += 1) {
      if (rand() < (rate[k] as number)) key |= 1 << k;
    }
    if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const rows = [...counts].sort((a, b) => b[1] - a[1] || a[0] - b[0]);
  const setSizes = new Array<number>(nSets).fill(0);
  const membership: number[] = [];
  for (const [key, c] of rows) {
    for (let k = 0; k < nSets; k += 1) {
      const on = key & (1 << k) ? 1 : 0;
      membership.push(on);
      if (on) setSizes[k] = (setSizes[k] as number) + c;
    }
  }
  return {
    columns: { size: rows.map((r) => r[1]) },
    meta: { sets: CELL_TYPES, setSizes, membership, total: n },
  };
}

/** The middle of `values`. */
function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)] as number;
}

describe("UpSet colours at scale", () => {
  const peaks = peakSets();
  const nSets = CELL_TYPES.length;

  it("builds 200,000 peaks into skewed sets and a long tail of intersections", () => {
    const sizes = peaks.columns.size;
    expect(sizes.length).toBeGreaterThan(10_000);
    expect(sizes.filter((s) => s < 5).length / sizes.length).toBeGreaterThan(
      0.5,
    );
    expect((sizes[0] as number) / (sizes[99] as number)).toBeGreaterThan(5);
    const ss = peaks.meta.setSizes;
    expect(Math.max(...ss) / Math.min(...ss)).toBeGreaterThan(4);
  });

  it("draws each colour mode about as fast as the plot in one colour", () => {
    // colorBy "none" draws as the plot did before it had colours, so it is
    // the reference. Each draw is a resize, which draws the whole plot:
    // the first columns that fit of some 14,000 intersections. The median
    // of 15 draws is compared, with room for a busy machine.
    const time = (options: Record<string, unknown>) => {
      const el = mount(1100, 620);
      const plot = createUpset(el, {
        data: peaks,
        options: { theme: upsetTheme, ...options },
      });
      instances.push(plot);
      const t: number[] = [];
      for (let r = 0; r < 15; r += 1) {
        const t0 = performance.now();
        plot.resize(1100, 620);
        t.push(performance.now() - t0);
      }
      return median(t);
    };
    time({ colorBy: "none" });
    const none = time({ colorBy: "none" });
    for (const options of [
      { colorBy: "set" },
      { colorBy: "degree" },
      { highlight: [["naive CD4 T", "memory CD4 T"], ["HSC"]] },
    ]) {
      const ms = time(options);
      expect(
        ms,
        `${JSON.stringify(options)}: ${ms} ms, none ${none} ms`,
      ).toBeLessThan(2 * none + 4);
    }
  });

  it("keeps every dot in its cell and the legend clear of every mark", () => {
    // The 40 largest intersections, as upset_intersections() keeps them by
    // default, in a 1100 x 620 widget.
    const top = first(peaks, 40);
    const colours = upsetSetColours(CELL_TYPES, resolveTheme({}).categorical);
    for (const colorBy of ["set", "degree"] as const) {
      const el = mount(1100, 620);
      instances.push(
        createUpset(el, {
          data: top,
          options: { theme: upsetTheme, colorBy },
        }),
      );
      const name = (k: number) =>
        svgTexts(el).find(
          (t) =>
            t.textContent === CELL_TYPES[k] &&
            t.getAttribute("text-anchor") === "end",
        ) as SVGTextElement;
      const box = Number(el.querySelector("svg")?.getAttribute("width"));
      const left = Number(name(0).getAttribute("x")) + 10;
      const colW = (box - left - 2) / 40;
      const rowH =
        Number(name(1).getAttribute("y")) - Number(name(0).getAttribute("y"));
      const cy = (k: number) =>
        Number(name(k).getAttribute("y")) -
        0.35 * Number(name(k).getAttribute("font-size"));
      expect(rowH).toBeGreaterThan(8);
      const plot = el.querySelector("canvas") as HTMLCanvasElement;
      const bar = hex("#334455");
      const grounds = dotGrounds(hex("#ffffff"), hex("#dddddd"));
      const r = Math.min(5, colW / 2 - 1, rowH / 2 - 1);
      // The set colours of the dots drawn: some read faintly on the rows,
      // so every dot in a set colour takes the ring.
      const drawn = new Set<number>();
      for (let i = 0; i < 40; i += 1) {
        for (let k = 0; k < nSets; k += 1) {
          if (top.meta.membership[i * nSets + k]) drawn.add(k);
        }
      }
      const fills = [...drawn].map((k) => hex(colours[k] as string));
      expect(fills.some((c) => !dotNeedsRing(c, grounds))).toBe(true);
      expect(anyFaint(fills, grounds)).toBe(true);
      let checked = 0;
      let ringed = 0;
      for (let i = 0; i < 40; i += 1) {
        const cx = left + (i + 0.5) * colW;
        const rows: number[] = [];
        for (let k = 0; k < nSets; k += 1) {
          if (top.meta.membership[i * nSets + k]) rows.push(k);
        }
        for (const [j, k] of rows.entries()) {
          const dot = colorBy === "set" ? hex(colours[k] as string) : bar;
          expect(far(px(plot, cx, cy(k)), dot), `dot ${i} ${k}`).toBeLessThan(
            3,
          );
          // A dot in a set colour has a ring in the bar colour inside it:
          // some pixel along its radius lies nearer the bar colour than
          // half the way from the fill, with the smoothing of an edge that
          // falls between pixels. A fill near the bar colour hides it.
          if (colorBy === "set" && far(dot, bar) > 60) {
            let near = 255;
            for (let d = 0; d <= r; d += 0.25) {
              near = Math.min(near, far(px(plot, cx + d, cy(k)), bar));
            }
            expect(near, `ring of ${i} ${k}`).toBeLessThan(far(dot, bar) / 2);
            ringed += 1;
          }
          // Just past the edges of the cell, the plot shows the white
          // background, the grey band or a gridline, no ink of the dot:
          // left and right always, over the first dot (but the first row,
          // where the bar stands) and under the last, where no line runs.
          const edges: [number, number][] = [
            [left + i * colW - 0.5, cy(k)],
            [left + (i + 1) * colW + 0.5, cy(k)],
          ];
          if (j === 0 && k > 0) edges.push([cx, cy(k) - rowH / 2 - 0.5]);
          if (j === rows.length - 1) edges.push([cx, cy(k) + rowH / 2 + 0.5]);
          for (const [x, y] of edges) {
            const p = px(plot, x, y).slice(0, 3);
            const grey =
              Math.min(...p) >= 200 && Math.max(...p) - Math.min(...p) <= 3;
            expect(grey, `edge of ${i} ${k} at ${x}, ${y}: ${p}`).toBe(true);
            checked += 1;
          }
        }
      }
      expect(checked).toBeGreaterThan(100);
      if (colorBy === "set") expect(ringed).toBeGreaterThan(0);

      // Text never overlaps text: its letters reach 0.8 of its size above
      // the baseline and 0.2 below. The legend, at the top in degree mode,
      // lies on no mark. The rotated y title has a column of its own.
      const words = svgTexts(el).filter(
        (t) => t.textContent && !t.getAttribute("transform"),
      );
      const boxes = words.map((t) => {
        const r = t.getBoundingClientRect();
        const shift = /translate\(\S+ (\S+)\)/.exec(
          t.closest("g")?.getAttribute("transform") ?? "",
        );
        const base = Number(t.getAttribute("y")) + Number(shift?.[1] ?? 0);
        const size = Number(t.getAttribute("font-size"));
        return {
          left: r.left,
          right: r.right,
          top: base - 0.8 * size,
          bottom: base + 0.2 * size,
        };
      });
      for (let a = 0; a < boxes.length; a += 1) {
        for (let b = a + 1; b < boxes.length; b += 1) {
          const p = boxes[a] as (typeof boxes)[number];
          const q = boxes[b] as (typeof boxes)[number];
          const hit =
            p.left < q.right - 0.5 &&
            q.left < p.right - 0.5 &&
            p.top < q.bottom - 0.5 &&
            q.top < p.bottom - 0.5;
          expect(
            hit,
            `${words[a]?.textContent} over ${words[b]?.textContent}`,
          ).toBe(false);
        }
      }
      const legend = el.querySelector("svg > g") as SVGGElement | null;
      if (colorBy === "set") {
        expect(legend).toBeNull();
        continue;
      }
      expect(legend).not.toBeNull();
      const svgBox = (
        el.querySelector("svg") as SVGSVGElement
      ).getBoundingClientRect();
      const lb = (legend as SVGGElement).getBoundingClientRect();
      const k = plot.width / plot.clientWidth;
      const ctx = plot.getContext("2d") as CanvasRenderingContext2D;
      const d = ctx.getImageData(
        Math.floor((lb.left - svgBox.left) * k),
        Math.floor((lb.top - svgBox.top) * k),
        Math.ceil(lb.width * k),
        Math.ceil(lb.height * k),
      ).data;
      let marks = 0;
      for (let p = 0; p < d.length; p += 4) {
        if (far([d[p], d[p + 1], d[p + 2]] as number[], [255, 255, 255]) > 3) {
          marks += 1;
        }
      }
      expect(marks).toBe(0);
      // Its entries name the numbers of sets the 40 bars join.
      const degrees = new Set<number>();
      for (let i = 0; i < 40; i += 1) {
        let n = 0;
        for (let s = 0; s < nSets; s += 1) {
          n += top.meta.membership[i * nSets + s] as number;
        }
        degrees.add(n);
      }
      const entries = Array.from(
        (legend as SVGGElement).querySelectorAll("rect"),
      ).map((r) => r.getAttribute("fill"));
      expect(entries).toEqual([...degreeColours([...degrees]).values()]);
    }
  });

  it("keeps the colours in the exports of every intersection", async () => {
    const el = mount(1100, 620);
    const plot = createUpset(el, {
      data: peaks,
      options: {
        theme: upsetTheme,
        highlight: [["naive CD4 T", "memory CD4 T"]],
      },
    });
    instances.push(plot);
    // The largest intersection holds one set; its bar takes the colour of
    // that set, in the PNG as on screen.
    const members = CELL_TYPES.map(
      (_, k) => peaks.meta.membership[k] as number,
    );
    expect(members.reduce((a, b) => a + b, 0)).toBe(1);
    const colour = upsetSetColours(CELL_TYPES, resolveTheme({}).categorical)[
      members.indexOf(1)
    ] as string;
    // 4 px over the top of the first matrix row, in the middle of the
    // first column.
    const name = (k: number) =>
      svgTexts(el).find(
        (t) => t.textContent === CELL_TYPES[k],
      ) as SVGTextElement;
    const y0 = Number(name(0).getAttribute("y"));
    const rowH = Number(name(1).getAttribute("y")) - y0;
    const left = Number(name(0).getAttribute("x")) + 10;
    const x = left + 1.5;
    const y =
      y0 - 0.35 * Number(name(0).getAttribute("font-size")) - rowH / 2 - 4;
    const canvas = el.querySelector("canvas") as HTMLCanvasElement;
    expect(far(px(canvas, x, y), hex(colour))).toBeLessThan(3);
    const png = (await plot.exportPNG?.(1)) as Blob;
    const bitmap = await createImageBitmap(png);
    const c = document.createElement("canvas");
    c.width = bitmap.width;
    c.height = bitmap.height;
    const ctx = c.getContext("2d") as CanvasRenderingContext2D;
    ctx.drawImage(bitmap, 0, 0);
    const d = ctx.getImageData(Math.floor(x), Math.floor(y), 1, 1).data;
    expect(far([d[0], d[1], d[2]] as number[], hex(colour))).toBeLessThan(3);
    expect(plot.exportSVG?.() ?? "").toContain("<image");
  });
});

/**
 * `n` genes in `nSets` gene sets named "gene set 1" on: each set holds a
 * gene at a rate that falls from 6% for the first to under 1% for the
 * last. Every intersection that holds a gene, the largest first.
 */
function manySets(nSets: number, n = 50_000) {
  const rand = seeded(17);
  const rate = Array.from(
    { length: nSets },
    (_, k) => 0.005 + 0.055 * 0.93 ** k,
  );
  const counts = new Map<string, number>();
  for (let e = 0; e < n; e += 1) {
    const on: number[] = [];
    for (let k = 0; k < nSets; k += 1) {
      if (rand() < (rate[k] as number)) on.push(k);
    }
    if (!on.length) continue;
    const key = on.join(",");
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const rows = [...counts].sort(
    (a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1),
  );
  const sets = Array.from({ length: nSets }, (_, k) => `gene set ${k + 1}`);
  const setSizes = new Array<number>(nSets).fill(0);
  const membership: number[] = [];
  for (const [key, c] of rows) {
    const row = new Array<number>(nSets).fill(0);
    for (const k of key.split(",")) row[Number(k)] = 1;
    for (let k = 0; k < nSets; k += 1) {
      if (row[k]) setSizes[k] = (setSizes[k] as number) + c;
    }
    membership.push(...row);
  }
  return {
    columns: { size: rows.map((r) => r[1]) },
    meta: { sets, setSizes, membership, total: n },
  };
}

describe("UpSet bar edges at scale", () => {
  for (const nSets of [35, 60]) {
    it(`edges every bar of ${nSets} set colours on a dark background`, () => {
      const data = first(manySets(nSets), 40);
      const page = hex(darkTheme.background);
      const edge = hex(darkTheme.axis);
      const colours = upsetSetColours(data.meta.sets, darkTheme.categorical);
      // Some of the colours sink into the background.
      const faint = colours.filter(
        (c) => contrastRatio(hex(c), page) < DOT_CONTRAST,
      );
      expect(faint.length).toBeGreaterThan(0);
      // Every edge is one rect of a path stroked in the edge colour.
      const proto = CanvasRenderingContext2D.prototype;
      const rect = proto.rect;
      const styles: string[] = [];
      proto.rect = function (
        this: CanvasRenderingContext2D,
        ...a: Parameters<typeof rect>
      ) {
        styles.push(String(this.strokeStyle));
        rect.apply(this, a);
      };
      const el = mount(1100, 260 + 14 * nSets);
      try {
        instances.push(
          createUpset(el, {
            data,
            options: { theme: { ...darkTheme, padding: 0 } },
          }),
        );
      } finally {
        proto.rect = rect;
      }
      // The set-size bars of all the sets and the bars of the sets alone
      // among the 40 largest intersections, as upset_intersections() keeps
      // them by default.
      expect(styles.length).toBeGreaterThan(nSets);
      expect(new Set(styles)).toEqual(new Set([darkTheme.axis]));
      // Each set-size bar ends 3 px left of its size, with the edge in its
      // last px: a pixel there lies at least half in the edge colour, as
      // near it as the blend of the fill, the edge and the background
      // allows when the bar ends between pixels.
      const plot = el.querySelector("canvas") as HTMLCanvasElement;
      const label = (k: number) =>
        svgTexts(el).find(
          (t) =>
            t.textContent === data.meta.sets[k] &&
            t.getAttribute("text-anchor") === "end",
        ) as SVGTextElement;
      const size = (k: number) =>
        svgTexts(el).find(
          (t) =>
            t.getAttribute("text-anchor") === "start" &&
            Math.abs(
              Number(t.getAttribute("y")) - Number(label(k).getAttribute("y")),
            ) < 0.5,
        ) as SVGTextElement;
      for (let k = 0; k < nSets; k += 1) {
        const fill = hex(colours[k] as string);
        const y =
          Number(label(k).getAttribute("y")) -
          0.35 * Number(label(k).getAttribute("font-size"));
        const end = Number(size(k).getAttribute("x")) - 3;
        let near = 255;
        for (let d = -3; d <= 0.5; d += 0.25) {
          near = Math.min(near, far(px(plot, end + d, y), edge));
        }
        const a = far(page, edge);
        const b = far(fill, edge);
        expect(near, `edge of ${colours[k]}`).toBeLessThanOrEqual(
          (a * b) / (a + b) + 4,
        );
      }
    });
  }
});

// ---------------------------------------------------------------------------
// Treemap
// ---------------------------------------------------------------------------

/** Root, 20 pathways, 30 gene sets each, 100 genes each: 60,000 leaves. */
function geneTree(groups = 20, subsets = 30, genes = 100) {
  const rand = seeded(5);
  const id = ["root"];
  const parent = [""];
  const value = [0];
  const labels = ["All pathways"];
  let gene = 0;
  for (let a = 0; a < groups; a += 1) {
    id.push(`P${a}`);
    parent.push("root");
    value.push(0);
    labels.push(`Pathway ${a + 1}`);
    for (let b = 0; b < subsets; b += 1) {
      id.push(`P${a}S${b}`);
      parent.push(`P${a}`);
      value.push(0);
      labels.push(`Set ${a + 1}.${b + 1}`);
      for (let c = 0; c < genes; c += 1) {
        gene += 1;
        id.push(`G${gene}`);
        parent.push(`P${a}S${b}`);
        value.push(1 + Math.round(200 * rand() ** 3));
        labels.push(`GENE${gene}`);
      }
    }
  }
  return { columns: { id, parent, value }, meta: { labels } };
}

const palette = [
  "#1f77b4",
  "#ff7f0e",
  "#2ca02c",
  "#d62728",
  "#9467bd",
  "#8c564b",
  "#e377c2",
  "#7f7f7f",
  "#bcbd22",
  "#17becf",
  "#aec7e8",
  "#ffbb78",
  "#98df8a",
  "#ff9896",
  "#c5b0d5",
  "#c49c94",
  "#f7b6d2",
  "#c7c7c7",
  "#dbdb8d",
  "#9edae5",
];
const treeTheme = {
  categorical: palette,
  background: "#ffffff",
  foreground: "#111111",
};

/** The share of the tile canvas in each colour, by hex. */
function shares(el: HTMLElement): Map<string, number> {
  const canvas = el.querySelector("canvas") as HTMLCanvasElement;
  const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
  const d = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  const counts = new Map<string, number>();
  for (let i = 0; i < d.length; i += 4) {
    const c = rgbToHex([d[i] ?? 0, d[i + 1] ?? 0, d[i + 2] ?? 0]);
    counts.set(c, (counts.get(c) ?? 0) + 1);
  }
  const n = d.length / 4;
  for (const [c, k] of counts) counts.set(c, k / n);
  return counts;
}

/** WCAG contrast of every tile label with the canvas just left of it. */
function labelContrasts(el: HTMLElement): number[] {
  const canvas = el.querySelector("canvas") as HTMLCanvasElement;
  const top = Number.parseFloat(canvas.style.top);
  const lum = (c: number[]) => {
    const lin = (v: number) => {
      const x = v / 255;
      return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
    };
    return (
      0.2126 * lin(c[0] ?? 0) +
      0.7152 * lin(c[1] ?? 0) +
      0.0722 * lin(c[2] ?? 0)
    );
  };
  // The labels on the tiles: not the breadcrumb, above the canvas.
  return svgTexts(el)
    .filter((t) => t.textContent && Number(t.getAttribute("y")) > top)
    .map((t) => {
      const fill = px(
        canvas,
        Number(t.getAttribute("x")) - 2,
        Number(t.getAttribute("y")) - top - 4,
      );
      const a = lum(fill);
      const b = lum(hex(t.getAttribute("fill") ?? "#000000"));
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    });
}

describe("treemap at scale", () => {
  const tree = geneTree();

  it("draws 60,000 genes as tinted tiles, edge to edge where crowded", () => {
    const el = mount(1200, 800);
    instances.push(
      createTreemap(el, { data: tree, options: { theme: treeTheme } }),
    );
    // Each pathway's header strip takes its colour, in row order.
    const canvas = el.querySelector("canvas") as HTMLCanvasElement;
    const top = Number.parseFloat(canvas.style.top);
    for (const [a, colour] of [
      [0, palette[0]],
      [19, palette[19]],
    ] as const) {
      const t = svgTexts(el).find((s) => s.textContent === `Pathway ${a + 1}`);
      expect(t, `Pathway ${a + 1}`).toBeDefined();
      const x = Number(t?.getAttribute("x")) - 2;
      const y = Number(t?.getAttribute("y")) - top - 4;
      expect(
        rgbToHex(px(canvas, x, y).slice(0, 3) as [number, number, number]),
      ).toBe(colour);
    }
    // The genes take a light tint of their pathway's colour, and with
    // 100 genes to a few hundred px² the tiles go edge to edge: the
    // tints cover most of the plot, and the background shows only between
    // the gene sets. With a 1 px gap around every gene, half of it was
    // background.
    const seen = shares(el);
    const tints = palette.map((c) =>
      rgbToHex(mixBytes(hex(c), [255, 255, 255], tintAmount(3, true))),
    );
    const tinted = tints.reduce((sum, c) => sum + (seen.get(c) ?? 0), 0);
    expect(tinted).toBeGreaterThan(0.6);
    expect(seen.get("#ffffff") ?? 0).toBeLessThan(0.4);
    // Every label reads on its tile.
    const contrasts = labelContrasts(el);
    expect(contrasts.length).toBeGreaterThanOrEqual(20);
    expect(Math.min(...contrasts)).toBeGreaterThanOrEqual(3);
  });

  it("hovers, zooms in and out, updates and exports at that size", async () => {
    const el = mount(1200, 800);
    const plot = createTreemap(el, {
      data: tree,
      options: { theme: treeTheme },
    });
    instances.push(plot);
    const canvas = el.querySelector("canvas") as HTMLCanvasElement;
    const at = (fx: number, fy: number) => {
      const r = canvas.getBoundingClientRect();
      return {
        clientX: r.left + r.width * fx,
        clientY: r.top + r.height * fy,
        bubbles: true,
      };
    };
    // The first point along the middle row that is on a gene, not in the
    // gap between two gene sets.
    let tip = "";
    for (let fx = 0.4; fx < 0.5 && !tip; fx += 0.005) {
      canvas.dispatchEvent(new MouseEvent("mousemove", at(fx, 0.5)));
      tip = tooltip(el);
    }
    expect(tip).toMatch(/^GENE\d+group: Pathway \d+value: /);

    const crumbs = () =>
      svgTexts(el)
        .filter((t) => t.style.cursor === "pointer")
        .map((t) => t.textContent);
    // A click starts the zoom into a pathway; a second click, while it
    // moves, finishes it and zooms on into a gene set. The breadcrumb
    // follows each click at once, the tile labels the end of the motion.
    canvas.dispatchEvent(new MouseEvent("click", at(0.3, 0.4)));
    canvas.dispatchEvent(new MouseEvent("click", at(0.3, 0.4)));
    expect(crumbs()).toHaveLength(3);
    const genes = () =>
      svgTexts(el).filter((t) => /^GENE\d+/.test(t.textContent ?? ""));
    await until(() => genes().length > 0);
    // Zoomed into one gene set, the genes have room: they are named, in
    // text that reads, and the 1 px borders are back.
    expect(genes().length).toBeGreaterThan(10);
    expect(Math.min(...labelContrasts(el))).toBeGreaterThanOrEqual(3);
    expect(shares(el).get("#ffffff") ?? 0).toBeGreaterThan(0.005);
    const root = svgTexts(el).find((t) => t.textContent === "All pathways");
    root?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(crumbs()).toEqual(["All pathways"]);
    await until(() =>
      svgTexts(el).some((t) => /^Pathway \d+$/.test(t.textContent ?? "")),
    );

    plot.setData(tree);
    plot.resize(900, 600);
    plot.setOptions({ colorBy: "value" });
    plot.setOptions({ colorBy: "parent" });
    const svg = plot.exportSVG?.() ?? "";
    expect(svg).toContain("<image");
    expect(svg).toContain("Pathway 1");
    const png = (await plot.exportPNG?.(1)) as Blob;
    expect(png.size).toBeGreaterThan(1000);
  });

  it("colours 200 pathways as the theme's palette gives 200 colours", () => {
    // 60,000 genes in 600 gene sets under 200 pathways, in the default
    // palette: pathway i takes colour i of the palette the theme gives for
    // 200 groups, past the first 20 too. At 1600 x 1000 px most pathways
    // have room for the name that finds them.
    const el = mount(1600, 1000);
    instances.push(
      createTreemap(el, {
        data: geneTree(200, 3, 100),
        options: { theme: { background: "#ffffff", foreground: "#111111" } },
      }),
    );
    const colours = categoricalColors(resolveTheme({}).categorical, 200);
    const canvas = el.querySelector("canvas") as HTMLCanvasElement;
    const top = Number.parseFloat(canvas.style.top);
    let past20 = 0;
    for (const t of svgTexts(el)) {
      const m = /^Pathway (\d+)$/.exec(t.textContent ?? "");
      if (!m) continue;
      const a = Number(m[1]) - 1;
      const x = Number(t.getAttribute("x")) - 2;
      const y = Number(t.getAttribute("y")) - top - 4;
      expect(
        rgbToHex(px(canvas, x, y).slice(0, 3) as [number, number, number]),
        `Pathway ${a + 1}`,
      ).toBe(colours[a]);
      if (a >= 20) past20 += 1;
    }
    expect(past20).toBeGreaterThan(50);
  });

  it("sets the canvas fill once for each run of tiles that share it", () => {
    // 60,000 tiles in 600 gene sets: one fill for each set, not one for
    // each tile.
    const proto = CanvasRenderingContext2D.prototype;
    const own = Object.getOwnPropertyDescriptor(proto, "fillStyle");
    if (!own?.set) throw new Error("no fillStyle setter");
    let sets = 0;
    Object.defineProperty(proto, "fillStyle", {
      ...own,
      set(v: string | CanvasGradient | CanvasPattern) {
        sets += 1;
        own.set?.call(this, v);
      },
    });
    try {
      const el = mount(1200, 800);
      instances.push(
        createTreemap(el, { data: tree, options: { theme: treeTheme } }),
      );
    } finally {
      Object.defineProperty(proto, "fillStyle", own);
    }
    expect(sets).toBeGreaterThan(20);
    expect(sets).toBeLessThan(2000);
  });
});

// ---------------------------------------------------------------------------
// Violin
// ---------------------------------------------------------------------------

/** 50 genes in 30 clusters, each density on a 64-point grid. */
function violinData(nF = 50, nG = 30, n = 64) {
  const rand = seeded(3);
  const feature: string[] = [];
  const group: string[] = [];
  const density: number[] = [];
  const median: number[] = [];
  const features = Array.from({ length: nF }, (_, i) => `GENE${i + 1}`);
  const groups = Array.from({ length: nG }, (_, j) => `cluster ${j + 1}`);
  for (let i = 0; i < nF; i += 1) {
    for (let j = 0; j < nG; j += 1) {
      feature.push(features[i] as string);
      group.push(groups[j] as string);
      const peak = rand();
      const wide = 0.08 + 0.2 * rand();
      for (let k = 0; k < n; k += 1) {
        density.push(Math.exp(-(((k / (n - 1) - peak) / wide) ** 2)));
      }
      median.push(peak * (i + 1));
    }
  }
  // Each gene on its own value range: 0 to 1 for GENE1, 0 to 50 for GENE50.
  const grids: number[] = [];
  for (let i = 0; i < nF; i += 1) {
    for (let k = 0; k < n; k += 1) grids.push((k / (n - 1)) * (i + 1));
  }
  return {
    columns: { feature, group },
    meta: {
      grid: Array.from({ length: n }, (_, k) => k / (n - 1)),
      grids,
      density,
      median,
      features,
      groups,
    },
  };
}

describe("violin plot at scale", () => {
  it("draws 50 genes in 30 clusters, fades the other clusters on hover, updates and exports", async () => {
    const el = mount(1200, 900);
    const plot = createViolin(el, {
      data: violinData(),
      options: {
        theme: { categorical: palette, background: "#ffffff", padding: 0 },
      },
    });
    instances.push(plot);
    const text = (s: string) =>
      svgTexts(el).find((t) => t.textContent === s) as SVGTextElement;
    for (const s of ["GENE1", "GENE50", "cluster 1", "cluster 30"]) {
      expect(text(s), s).toBeDefined();
    }
    // A hover over cluster 5 in the row of GENE10 fades the other clusters.
    const x = Number(text("cluster 5").getAttribute("x"));
    const y = Number(text("GENE10").getAttribute("y")) - 4;
    moveTo(el, x, y);
    expect(tooltip(el)).toContain("GENE10 in cluster 5");
    expect(text("cluster 5").getAttribute("opacity")).toBeNull();
    expect(text("cluster 4").getAttribute("opacity")).toBe("0.25");
    expect(text("cluster 30").getAttribute("opacity")).toBe("0.25");
    el.dispatchEvent(new MouseEvent("mouseleave"));
    expect(text("cluster 4").getAttribute("opacity")).toBeNull();

    // Updates and exports at this size.
    plot.setOptions({
      theme: { categorical: palette, background: "#ffffff", padding: 30 },
    });
    plot.resize(900, 700);
    plot.setData(violinData());
    plot.resize(1200, 900);
    const svg = plot.exportSVG?.() ?? "";
    expect(svg).toContain("<image");
    expect(svg).toContain("cluster 30");
    const png = (await plot.exportPNG?.(1)) as Blob;
    expect(png.size).toBeGreaterThan(1000);
  });
});

// ---------------------------------------------------------------------------
// Profile
// ---------------------------------------------------------------------------

/** 1,536 contexts: 6 substitution classes of 256 pentanucleotides. */
function profileData() {
  const subs = ["C>A", "C>G", "C>T", "T>A", "T>C", "T>G"];
  const b = ["A", "C", "G", "T"];
  const value: number[] = [];
  const group: string[] = [];
  const label: string[] = [];
  const rand = seeded(9);
  for (const s of subs) {
    for (const p of b)
      for (const q of b)
        for (const r of b)
          for (const t of b) {
            group.push(s);
            label.push(`${p}${q}[${s}]${r}${t}`);
            value.push(Math.round(200 * rand() ** 2));
          }
  }
  return { columns: { value, group, label } };
}

describe("profile at scale", () => {
  it("draws 1,536 contexts with a value axis, hovers, updates and exports", async () => {
    const el = mount(1200, 400);
    const theme = {
      categorical: palette,
      background: "#ffffff",
      axis: "#334455",
      muted: "#777777",
      padding: 0,
    };
    const plot = createProfile(el, { data: profileData(), options: { theme } });
    instances.push(plot);
    // The six classes name their blocks; the value axis has its line.
    for (const s of ["C>A", "T>G"]) {
      expect(svgTexts(el).some((t) => t.textContent === s)).toBe(true);
    }
    const lines = Array.from(el.querySelectorAll("svg line"));
    const axis = lines.find(
      (l) =>
        l.getAttribute("x1") === l.getAttribute("x2") &&
        l.getAttribute("stroke") === theme.axis,
    );
    expect(axis).toBeDefined();
    // Every column of the plot names its context.
    for (const fx of [0.1, 0.5, 0.9]) {
      moveTo(el, 1200 * fx, 250);
      expect(tooltip(el)).toMatch(/^[ACGT]{2}\[[CT]>[ACGT]\][ACGT]{2} [CT]>/);
    }

    plot.setOptions({ theme: { ...theme, padding: 30 } });
    plot.resize(900, 300);
    plot.setData(profileData());
    const svg = plot.exportSVG?.() ?? "";
    // The class names, with ">" written as XML text writes it.
    expect(svg).toContain("T&gt;G");
    const png = (await plot.exportPNG?.(1)) as Blob;
    expect(png.size).toBeGreaterThan(1000);
  });
});
