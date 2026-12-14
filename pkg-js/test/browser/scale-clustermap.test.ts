/**
 * The clustermap at omics scale: the top 2000 variable genes across 200
 * samples, with the rows cut into groups, the samples split by a label and
 * annotation strips on both axes. The checks are that every part is drawn,
 * the tooltip names the groups and annotations, the updates and exports
 * run, and the legend keeps an entry for every strip in a small widget.
 * Nothing here asserts on time.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Dendrogram } from "../../src/components/clustermap-cluster.js";
import { readAnnotations } from "../../src/components/clustermap-groups.js";
import { linkageTree } from "../../src/components/clustermap-hclust.js";
import { createClustermap } from "../../src/components/clustermap.js";
import type { PlotomicsInstance } from "../../src/core/index.js";

// Count the clustering runs and the reads of the strips; both still run.
vi.mock("../../src/components/clustermap-groups.js", { spy: true });
vi.mock("../../src/components/clustermap-hclust.js", { spy: true });

const NROWS = 2000;
const NCOLS = 200;
const COL_GROUPS = 20;

/** Colours set here, so no check leans on the default palette. */
const theme = {
  categorical: [
    "#aa0000",
    "#00aa00",
    "#0000aa",
    "#aaaa00",
    "#00aaaa",
    "#aa00aa",
    "#555555",
    "#999999",
    "#cc6600",
    "#6600cc",
    "#00cc66",
    "#cc0066",
  ],
  muted: "#777777",
};

/** A seeded generator of numbers in [0, 1). */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const random = rng(7);
const pad = (n: number, width: number) => String(n).padStart(width, "0");
const pick = <T>(list: T[]) => list[Math.floor(random() * list.length)] as T;

/** Eight blocks of genes over twenty groups of samples, with noise. */
const values = new Float32Array(NROWS * NCOLS);
{
  const means = Array.from({ length: 8 }, () =>
    Array.from({ length: COL_GROUPS }, () => 4 * random() - 2),
  );
  for (let i = 0; i < NROWS; i += 1) {
    for (let j = 0; j < NCOLS; j += 1) {
      const mean = means[(i * 5) % 8]?.[j % COL_GROUPS] as number;
      values[i * NCOLS + j] = random() < 0.0005 ? Number.NaN : mean + random();
    }
  }
}
const rowLabels = Array.from(
  { length: NROWS },
  (_, i) => `GENE${pad(i + 1, 5)}`,
);
const colLabels = Array.from({ length: NCOLS }, (_, j) => `S${pad(j + 1, 4)}`);
/** The sample groups, interleaved, so the split reorders the columns. */
const colGroups = colLabels.map(
  (_, j) => `group ${pad((j % COL_GROUPS) + 1, 2)}`,
);

/**
 * A balanced tree over a shuffled leaf order, as a host passes in for an
 * axis too large to cluster in the page.
 */
function balancedTree(n: number): Dendrogram {
  const shuffle = rng(3);
  const order = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i -= 1) {
    const j = Math.floor(shuffle() * (i + 1));
    [order[i], order[j]] = [order[j] as number, order[i] as number];
  }
  const merges: Dendrogram["merges"] = [];
  const build = (lo: number, hi: number, depth: number): number => {
    if (hi - lo === 1) return order[lo] as number;
    const mid = (lo + hi) >> 1;
    const left = build(lo, mid, depth + 1);
    const right = build(mid, hi, depth + 1);
    merges.push({ left, right, height: 30 / (depth + 1) + shuffle() });
    return n + merges.length - 1;
  };
  build(0, n, 0);
  return { n, merges, order };
}
const rowTree = balancedTree(NROWS);

const colAnnotations = [
  {
    name: "subtype",
    values: colLabels.map(
      () => `subtype ${pad(1 + Math.floor(random() * 30), 2)}`,
    ),
  },
  {
    name: "batch",
    values: colLabels.map(() => pick(["batch 1", "batch 2", "batch 3"])),
  },
  {
    name: "site",
    values: colLabels.map(() =>
      pick(["liver", "lung", "colon", "breast", "skin"]),
    ),
  },
  {
    name: "age",
    values: colLabels.map(() =>
      random() < 0.02 ? null : 30 + Math.floor(50 * random()),
    ),
  },
  {
    name: "purity",
    values: colLabels.map(() => Math.round(random() * 1000) / 1000),
  },
];
const rowAnnotations = [
  {
    name: "pathway",
    values: rowLabels.map(() =>
      pick(["cell cycle", "immune", "metabolism", "signalling"]),
    ),
  },
  {
    name: "mean expression",
    values: rowLabels.map(() => Math.round(random() * 1e4) / 100),
  },
];
const ANNOTATION_NAMES = [...colAnnotations, ...rowAnnotations].map(
  (a) => a.name,
);

function data(scale = 1) {
  return {
    columns: { values: scale === 1 ? values : values.map((v) => v * scale) },
    meta: {
      nrows: NROWS,
      ncols: NCOLS,
      rowLabels,
      colLabels,
      rowLinkage: rowTree,
    },
  };
}

let instances: PlotomicsInstance<unknown>[] = [];
afterEach(() => {
  for (const i of instances) i.destroy();
  instances = [];
  document.body.replaceChildren();
});

function container(width: number, height: number): HTMLElement {
  const el = document.createElement("div");
  el.style.cssText = `width:${width}px;height:${height}px;`;
  document.body.appendChild(el);
  return el;
}

function heatCanvas(el: HTMLElement): HTMLCanvasElement {
  return el.querySelector("canvas") as HTMLCanvasElement;
}

/**
 * Runs of drawn pixels through the heatmap, 2 px in from its edge, inside
 * the first group: down it, one run per group of rows, or across it, one
 * per group of columns. The gaps between groups are clear.
 */
function runs(el: HTMLElement, across: boolean): number {
  const c = heatCanvas(el);
  const ctx = c.getContext("2d") as CanvasRenderingContext2D;
  const d = across
    ? ctx.getImageData(0, 2, c.width, 1).data
    : ctx.getImageData(2, 0, 1, c.height).data;
  let n = 0;
  let on = false;
  for (let k = 3; k < d.length; k += 4) {
    const drawn = (d[k] as number) > 0;
    if (drawn && !on) n += 1;
    on = drawn;
  }
  return n;
}

/** The text of the tooltip after a pointer move to a point in client px. */
function hover(el: HTMLElement, x: number, y: number): string {
  el.dispatchEvent(
    new MouseEvent("mousemove", { clientX: x, clientY: y, bubbles: true }),
  );
  const tip = Array.from(el.children).find(
    (c) => c.tagName === "DIV" && (c as HTMLElement).style.opacity === "1",
  );
  return tip?.textContent ?? "";
}

/** The names over the legend entries, which are bold; the strips' are not. */
function legendNames(el: HTMLElement): string[] {
  return Array.from(el.querySelectorAll('svg text[font-weight="600"]')).map(
    (t) => (t.textContent ?? "").replace(/…$/, ""),
  );
}

/** Entries of the legend besides the annotations'. */
const OTHER_ENTRIES = ["value", "row groups", "column groups"];

/** Whether every annotation has a legend entry, its name maybe cut short. */
function everyEntry(el: HTMLElement): boolean {
  const names = legendNames(el).filter(
    (t) => !OTHER_ENTRIES.some((name) => t.length > 0 && name.startsWith(t)),
  );
  return (
    names.length === ANNOTATION_NAMES.length &&
    ANNOTATION_NAMES.every((name) =>
      names.some((t) => t.length > 0 && name.startsWith(t)),
    )
  );
}

/** Subpaths of the dendrogram paths: one per bracket of one colour. */
function brackets(el: HTMLElement): number {
  let n = 0;
  for (const p of Array.from(el.querySelectorAll("svg path"))) {
    n += p.getAttribute("d")?.match(/M/g)?.length ?? 0;
  }
  return n;
}

describe("clustermap at 2000 x 200", () => {
  it("draws, hovers, updates and exports without a split", async () => {
    const el = container(1400, 900);
    const plot = createClustermap(el, { data: data(), options: { theme } });
    instances.push(plot);
    expect(runs(el, false)).toBe(1);
    expect(runs(el, true)).toBe(1);
    // A grey path for each tree, not a line per branch: every merge of the
    // 2000 rows and the 200 columns is one subpath.
    expect(el.querySelectorAll("svg line")).toHaveLength(0);
    expect(el.querySelectorAll("svg path")).toHaveLength(2);
    expect(brackets(el)).toBe(NROWS - 1 + NCOLS - 1);
    const heat = heatCanvas(el).getBoundingClientRect();
    expect(
      hover(el, heat.left + heat.width / 2, heat.top + heat.height / 2),
    ).toMatch(/^GENE\d{5} × S\d{4}value: /);
    plot.setData(data(2));
    el.style.cssText = "width:800px;height:600px;";
    plot.resize(800, 600);
    expect(runs(el, false)).toBe(1);
    const svgText = plot.exportSVG?.() ?? "";
    expect(svgText.match(/<image/g)).toHaveLength(1);
    expect(svgText).not.toMatch(/<line[\s>]/);
    const png = (await plot.exportPNG?.(1)) as Blob;
    expect(png.size).toBeGreaterThan(0);
  });

  it("cuts the rows into 8 groups and splits the samples into 20, with seven strips", async () => {
    const el = container(1400, 900);
    const plot = createClustermap(el, {
      data: data(),
      options: {
        theme,
        rowSplit: 8,
        colSplit: colGroups,
        colAnnotations,
        rowAnnotations,
      },
    });
    instances.push(plot);
    expect(runs(el, false)).toBe(8);
    expect(runs(el, true)).toBe(COL_GROUPS);
    // The strips have their canvas, and each a legend entry.
    const strips = el.querySelectorAll("canvas")[1] as HTMLCanvasElement;
    expect(strips.style.display).toBe("block");
    expect(everyEntry(el)).toBe(true);
    // Every branch drawn: the row tree whole, and a tree per sample group
    // of ten, in a path per colour of each axis.
    expect(brackets(el)).toBeGreaterThanOrEqual(NROWS - 1 + COL_GROUPS * 9);
    expect(el.querySelectorAll("svg path").length).toBeLessThanOrEqual(
      2 * (theme.categorical.length + 1),
    );
    // The first cell names its groups and the value of every annotation.
    const heat = heatCanvas(el).getBoundingClientRect();
    const tip = hover(el, heat.left + 1, heat.top + 1);
    // Its row is one of the first group of the cut: the first 250 leaves
    // of the tree, as the tree is balanced.
    const firstGroup = new Set(
      rowTree.order.slice(0, NROWS / 8).map((i) => rowLabels[i]),
    );
    expect(firstGroup.has(tip.slice(0, tip.indexOf(" × ")))).toBe(true);
    expect(tip).toContain("row group: cluster 1");
    expect(tip).toContain("column group: group 01");
    for (const name of ANNOTATION_NAMES) expect(tip).toContain(`${name}: `);
    // A cell of the first row strip names its row and the value.
    expect(hover(el, heat.right + 8, heat.top + 1)).toContain("pathway: ");
    // An update of the split alone, new data, and a smaller widget.
    plot.setOptions({ rowSplit: 4 });
    expect(runs(el, false)).toBe(4);
    plot.setOptions({ colSplit: null });
    expect(runs(el, true)).toBe(1);
    plot.setOptions({ colSplit: colGroups });
    plot.setData(data(2));
    expect(runs(el, true)).toBe(COL_GROUPS);
    el.style.cssText = "width:800px;height:600px;";
    plot.resize(800, 600);
    expect(runs(el, false)).toBe(4);
    expect(everyEntry(el)).toBe(true);
    // Both exports keep the strips, as a second image in the SVG.
    const svgText = plot.exportSVG?.() ?? "";
    expect(svgText.match(/<image/g)).toHaveLength(2);
    expect(svgText).not.toMatch(/<line[\s>]/);
    const png = (await plot.exportPNG?.(1)) as Blob;
    expect(png.size).toBeGreaterThan(0);
  });
});

describe("clustermap layout at 2000 x 200 with a 30-level strip", () => {
  for (const [width, height] of [
    [1400, 900],
    [800, 600],
    [600, 400],
  ] as [number, number][]) {
    it(`keeps the heatmap and a legend entry for every strip at ${width} x ${height}`, () => {
      const el = container(width, height);
      instances.push(
        createClustermap(el, {
          data: data(),
          options: {
            theme,
            rowSplit: 8,
            colSplit: colGroups,
            colAnnotations,
            rowAnnotations,
          },
        }),
      );
      const box = el.getBoundingClientRect();
      const heat = heatCanvas(el).getBoundingClientRect();
      // The legend never takes the heatmap's place: it keeps a quarter of
      // the widget's width or more.
      expect(heat.width).toBeGreaterThan(0.25 * box.width);
      expect(everyEntry(el)).toBe(true);
      // The 30 subtypes show in full, or end with a line for the rest.
      const texts = Array.from(el.querySelectorAll("svg text")).map(
        (t) => t.textContent ?? "",
      );
      const level = Array.from(el.querySelectorAll("svg text")).find((t) =>
        (t.textContent ?? "").startsWith("subtype "),
      );
      // The entry of the subtypes: the group that holds a level and a title.
      let entry = level?.parentElement ?? null;
      while (entry && !entry.querySelector('text[font-weight="600"]')) {
        entry = entry.parentElement;
      }
      const lines = Array.from(entry?.querySelectorAll("text") ?? []).map(
        (t) => t.textContent ?? "",
      );
      const shown = lines.filter((t) => t.startsWith("subtype ")).length;
      const more = lines.find((t) => /^\+\d+ more$/.test(t));
      expect(shown + (more ? Number(more.slice(1, -5)) : 0)).toBe(30);
      // 2000 rows are too tight for labels; every k-th sample is named.
      expect(texts.some((t) => t.startsWith("GENE"))).toBe(false);
      const samples = texts.filter((t) => /^S\d{4}$/.test(t)).length;
      expect(samples).toBeLessThanOrEqual(NCOLS);
      // No text leaves the widget.
      for (const t of Array.from(el.querySelectorAll("svg text"))) {
        const r = t.getBoundingClientRect();
        expect(r.left).toBeGreaterThanOrEqual(box.left - 1);
        expect(r.right).toBeLessThanOrEqual(box.right + 1);
        expect(r.top).toBeGreaterThanOrEqual(box.top - 1);
        expect(r.bottom).toBeLessThanOrEqual(box.bottom + 1);
      }
      // Twenty groups of ten samples, each with its gap.
      expect(runs(el, true)).toBe(COL_GROUPS);
    });
  }
});

describe("clustermap clustered in the page at 2000 x 200", () => {
  it("clusters the 2000 rows and the 200 columns, with a tree each", () => {
    const el = container(1000, 700);
    instances.push(
      createClustermap(el, {
        data: {
          columns: { values },
          meta: { nrows: NROWS, ncols: NCOLS, rowLabels, colLabels },
        },
        options: { theme, rowSplit: 8 },
      }),
    );
    // Every merge of both trees is drawn, and the row tree is cut: a
    // merge above the cut is drawn in parts, one per colour.
    expect(brackets(el)).toBeGreaterThanOrEqual(NROWS - 1 + NCOLS - 1);
    expect(runs(el, false)).toBe(8);
  });
});

describe("clustermap split of 2000 rows by labels", () => {
  /** The rows split by `label`, clustered in the page; no column tree. */
  function splitBy(label: (i: number) => string): HTMLElement {
    const el = container(1000, 700);
    instances.push(
      createClustermap(el, {
        data: {
          columns: { values },
          meta: { nrows: NROWS, ncols: NCOLS, rowLabels, colLabels },
        },
        options: {
          theme,
          clusterCols: false,
          rowSplit: rowLabels.map((_, i) => label(i)),
          rowAnnotations,
        },
      }),
    );
    return el;
  }

  it("clusters each of 20 groups of 100 rows, with a tree each", () => {
    const el = splitBy((i) => `g${pad(i % 20, 2)}`);
    expect(runs(el, false)).toBe(20);
    // A tree of 100 leaves has 99 brackets.
    expect(brackets(el)).toBe(NROWS - 20);
  });

  it("clusters both of two groups of 1000 rows", () => {
    // The time grows with the square of the rows, so two groups of 1000
    // take less than one axis of 3000.
    const el = splitBy((i) => (i < NROWS / 2 ? "first" : "second"));
    expect(runs(el, false)).toBe(2);
    expect(brackets(el)).toBe(NROWS - 2);
  });

  it("clusters a group of 1800 rows beside 20 small ones", () => {
    // 1800 rows in one group and 20 groups of 10.
    const el = splitBy((i) =>
      i % 10 === 0 ? `g${pad((i / 10) % 20, 2)}` : "most",
    );
    expect(runs(el, false)).toBe(21);
    expect(brackets(el)).toBe(1799 + 20 * 9);
    const heat = heatCanvas(el).getBoundingClientRect();
    expect(
      hover(el, heat.left + heat.width / 2, heat.top + heat.height / 2),
    ).toContain("row group: most");
  });
});

describe("clustermap padding at 2000 x 200", () => {
  it("takes a new padding as a resize: no clustering and no strips read again", () => {
    const el = container(1000, 700);
    const plot = createClustermap(el, {
      data: data(),
      options: { theme, rowSplit: 8, colAnnotations, rowAnnotations },
    });
    instances.push(plot);
    const reads = vi.mocked(readAnnotations);
    const runs = vi.mocked(linkageTree);
    reads.mockClear();
    runs.mockClear();
    const before = heatCanvas(el).getBoundingClientRect();
    // As the titles set it. Before, the strips were read again.
    plot.setOptions({ theme: { ...theme, padding: 40 } });
    expect(reads).not.toHaveBeenCalled();
    expect(runs).not.toHaveBeenCalled();
    expect(heatCanvas(el).getBoundingClientRect().width).toBeLessThan(
      before.width,
    );
    expect(everyEntry(el)).toBe(true);
    // New strips are read.
    plot.setOptions({ rowAnnotations: [...rowAnnotations] });
    expect(reads).toHaveBeenCalled();
  });
});
