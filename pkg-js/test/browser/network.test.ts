import Graph from "graphology";
import Sigma from "sigma";
import { afterEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { createNetwork, edgeColour } from "../../src/components/network.js";
import {
  DEFAULT_PADDING,
  FADED_OPACITY,
  HALO_WIDTH,
  type PlotomicsInstance,
  darkTheme,
  defaultTheme,
} from "../../src/core/index.js";
import { HOST_BACKGROUNDS, drawnPixels, gradientPixels } from "./helpers.js";

// Sigma draws with WebGL, so export and the renderer's own checks need a
// real browser.

function container(width = 600, height = 400) {
  const el = document.createElement("div");
  el.style.cssText = `width:${width}px;height:${height}px;`;
  document.body.appendChild(el);
  return el;
}

const poll = { timeout: 10_000, interval: 50 };

const GENES = [
  "TP53",
  "MDM2",
  "CDKN1A",
  "BRCA1",
  "ATM",
  "CHEK2",
  "RB1",
  "E2F1",
  "MYC",
  "PTEN",
  "AKT1",
  "EGFR",
];

/** Twelve genes on a ring, at the default node size, with optional groups. */
function ring(groups?: (string | null)[]) {
  const n = GENES.length;
  const x = GENES.map((_, i) => Math.cos((2 * Math.PI * i) / n) * 10);
  const y = GENES.map((_, i) => Math.sin((2 * Math.PI * i) / n) * 10);
  const edges = GENES.map((g, i) => [g, GENES[(i + 1) % n]]);
  return {
    columns: { id: GENES, x, y },
    meta: { edges, ...(groups ? { nodeGroup: groups as string[] } : {}) },
  };
}

const PATHWAYS = ["p53 pathway", "Cell cycle", "PI3K signalling"];
/** Groups for {@link ring}: three pathways, and no group for the last gene. */
const ringGroups = () =>
  GENES.map((_, i) => (i === GENES.length - 1 ? null : PATHWAYS[i % 3]));

/** Record the text sigma draws on its labels canvas. */
function recordLabels() {
  const drawn: string[] = [];
  const proto = CanvasRenderingContext2D.prototype;
  const real = proto.fillText;
  proto.fillText = function (
    this: CanvasRenderingContext2D,
    text: string,
    x: number,
    y: number,
    maxWidth?: number,
  ) {
    if (this.canvas.className === "sigma-labels") drawn.push(text);
    return maxWidth === undefined
      ? real.call(this, text, x, y)
      : real.call(this, text, x, y, maxWidth);
  };
  return {
    drawn,
    restore() {
      proto.fillText = real;
    },
  };
}

const legendTexts = (el: HTMLElement) =>
  Array.from(el.querySelectorAll("svg text")) as SVGTextElement[];
/** The colours of the legend swatches, in order. */
const swatches = (el: HTMLElement) =>
  Array.from(el.querySelectorAll("svg [data-legend-key] circle")).map((c) =>
    c.getAttribute("fill")?.toLowerCase(),
  );
/** Group colours for the tests, in place of the theme's. */
const GROUP_COLOURS = ["#cc0000", "#0000cc", "#00aa00"];
/** Right edge of the graph: sigma's canvases end there. */
const graphRight = (el: HTMLElement) =>
  (
    el.querySelector("canvas.sigma-nodes") as HTMLCanvasElement
  ).getBoundingClientRect().right;

/** A 40-node spiral with given coordinates and a chain of edges. */
function spiral() {
  const n = 40;
  const id = Array.from({ length: n }, (_, i) => `N${i}`);
  const x = Float64Array.from({ length: n }, (_, i) => Math.cos(i / 3) * i);
  const y = Float64Array.from({ length: n }, (_, i) => Math.sin(i / 3) * i);
  const edges = id.slice(1).map((s, i) => [s, id[i]]);
  return { columns: { id, x, y }, meta: { edges } };
}

let instances: PlotomicsInstance<unknown>[] = [];
afterEach(() => {
  for (const i of instances) i.destroy();
  instances = [];
  document.body.replaceChildren();
});

describe("network in a browser", () => {
  it("exports the nodes and edges that are on screen", async () => {
    const net = createNetwork(container(), { data: spiral() });
    instances.push(net);
    await new Promise((r) => setTimeout(r, 300));

    const png = await net.exportPNG?.(1);
    // Before the fix every pixel was the background colour.
    expect(await drawnPixels(png as Blob)).toBeGreaterThan(1000);

    const svg = net.exportSVG?.() ?? "";
    expect(svg).toContain("data:image/png;base64,");
  });

  it("returns no image, without throwing, when the view is hidden", async () => {
    const el = container();
    const net = createNetwork(el, { data: spiral() });
    instances.push(net);
    el.style.display = "none";
    expect(net.exportSVG?.()).toBeNull();
    expect(await net.exportPNG?.(1)).toBeNull();
  });

  it("renders a correlation network with negative weights", () => {
    const n = 40;
    const id = Array.from({ length: n }, (_, i) => `N${i}`);
    const source: string[] = [];
    const target: string[] = [];
    const weight: number[] = [];
    for (let i = 0; i < n; i += 1) {
      for (const j of [i + 1, i + 7]) {
        if (j >= n) continue;
        source.push(`N${i}`);
        target.push(`N${j}`);
        weight.push(((i * 37 + j * 11) % 19) / 10 - 0.9);
      }
    }
    // Before the fix, sigma threw "Coordinates of node ... are invalid".
    expect(() => {
      instances.push(
        createNetwork(container(), {
          data: { columns: { id, source, target, weight } },
        }),
      );
    }).not.toThrow();
  });
});

describe("network labels and group legend", () => {
  it("labels nodes of the default size at the starting zoom", async () => {
    const rec = recordLabels();
    try {
      instances.push(createNetwork(container(), { data: ring() }));
      // Before the fix a threshold of 8 hid the label of every 4 px node
      // until about 4x zoom.
      await expect
        .poll(
          () => new Set(rec.drawn.filter((t) => GENES.includes(t))).size,
          poll,
        )
        .toBeGreaterThan(3);
    } finally {
      rec.restore();
    }
  });

  it("keeps the label grid thinning a crowded graph", async () => {
    const rec = recordLabels();
    try {
      const n = 400;
      const id = Array.from({ length: n }, (_, i) => `G${i}`);
      const x = id.map((_, i) => (i % 20) * 0.5);
      const y = id.map((_, i) => Math.floor(i / 20) * 0.5);
      instances.push(
        createNetwork(container(), { data: { columns: { id, x, y } } }),
      );
      await expect.poll(() => rec.drawn.length, poll).toBeGreaterThan(0);
      expect(new Set(rec.drawn).size).toBeLessThan(n / 4);
    } finally {
      rec.restore();
    }
  });

  it("draws a legend of the node groups right of the graph", () => {
    const el = container();
    instances.push(
      createNetwork(el, {
        data: ring(ringGroups()),
        options: { theme: { categorical: GROUP_COLOURS } },
      }),
    );
    const texts = legendTexts(el);
    // Before the fix the network had no legend.
    expect(texts.map((t) => t.textContent)).toEqual([...PATHWAYS, "NA"]);
    expect(swatches(el)).toEqual([...GROUP_COLOURS, "#7c8598"]);
    const right = graphRight(el);
    const box = el.getBoundingClientRect();
    expect(right).toBeLessThan(box.right);
    for (const t of texts) {
      const r = t.getBoundingClientRect();
      expect(r.left).toBeGreaterThanOrEqual(right);
      expect(r.right).toBeLessThanOrEqual(box.right);
    }
  });

  it("cuts a long group name to the gutter, and keeps the gutter on resize", () => {
    const el = container(400, 400);
    const long = "Regulation of cyclin-dependent protein kinase activity";
    const groups = GENES.map((_, i) => (i % 2 ? long : "DNA repair"));
    const net = createNetwork(el, { data: ring(groups) });
    instances.push(net);
    const shown = legendTexts(el).map((t) => t.textContent ?? "");
    expect(shown[0]).toBe("DNA repair");
    expect(shown[1]?.endsWith("\u2026")).toBe(true);
    for (const w of [400, 560]) {
      el.style.width = `${w}px`;
      net.resize(w, 400);
      const box = el.getBoundingClientRect();
      const right = graphRight(el);
      for (const t of legendTexts(el)) {
        const r = t.getBoundingClientRect();
        expect(r.left).toBeGreaterThanOrEqual(right);
        expect(r.right).toBeLessThanOrEqual(box.right);
      }
    }
  });

  it("gives the graph the whole width without groups or with showLegend false", () => {
    for (const [data, options] of [
      [ring(), {}],
      [ring(ringGroups()), { showLegend: false }],
    ] as const) {
      const el = container();
      instances.push(createNetwork(el, { data, options }));
      expect(legendTexts(el)).toEqual([]);
      // The graph runs to the right edge of the plot box, inside the theme
      // padding.
      expect(graphRight(el)).toBeCloseTo(
        el.getBoundingClientRect().right - DEFAULT_PADDING,
        0,
      );
    }
  });

  it("exports the legend with the graph", async () => {
    const el = container();
    const net = createNetwork(el, { data: ring(ringGroups()) });
    instances.push(net);
    await new Promise((r) => setTimeout(r, 300));
    const png = (await net.exportPNG?.(1)) as Blob;
    const bitmap = await createImageBitmap(png);
    const k = bitmap.width / el.getBoundingClientRect().width;
    const c = document.createElement("canvas");
    c.width = bitmap.width;
    c.height = bitmap.height;
    const ctx = c.getContext("2d") as CanvasRenderingContext2D;
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    const box = el.getBoundingClientRect();
    const texts = legendTexts(el);
    expect(texts.length).toBe(4);
    for (const t of texts) {
      const r = t.getBoundingClientRect();
      const d = ctx.getImageData(
        Math.floor((r.left - box.left) * k),
        Math.floor((r.top - box.top) * k),
        Math.max(1, Math.ceil(r.width * k)),
        Math.max(1, Math.ceil(r.height * k)),
      ).data;
      let ink = 0;
      for (let i = 0; i < d.length; i += 4) {
        if (
          255 -
            Math.min(d[i] as number, d[i + 1] as number, d[i + 2] as number) >
          60
        ) {
          ink += 1;
        }
      }
      expect(ink, t.textContent ?? "").toBeGreaterThan(3);
    }
    // The graph is still in the PNG, left of the legend.
    expect(await drawnPixels(png)).toBeGreaterThan(1000);
    const svg = net.exportSVG?.() ?? "";
    expect(svg).toContain(">p53 pathway</text>");
    expect(svg).toContain("data:image/png;base64,");
  });
});

/**
 * A network with no theme padding, for tests that read its layout at the
 * widget's own size.
 */
function flush(el: HTMLElement, args: Parameters<typeof createNetwork>[1]) {
  return createNetwork(el, {
    ...args,
    options: { ...args.options, theme: { padding: 0 } },
  });
}

describe("network legend in a small widget", () => {
  /** Four nodes with the given groups. */
  function grouped(groups: (string | null)[]) {
    return {
      columns: { id: ["a", "b", "c", "d"], x: [0, 1, 2, 3], y: [0, 1, 0, 1] },
      meta: { nodeGroup: groups as string[] },
    };
  }

  it("keeps every legend row inside a short widget", () => {
    const el = container(600, 47);
    instances.push(flush(el, { data: grouped(["A", "B", "C", null]) }));
    // Before the fix, with 11 px labels, the rows were "A", "+2 more" and
    // "NA", the last at baseline 44 in a 40 px widget. 47 px is that height
    // for the 13 px labels of the default theme.
    expect(legendTexts(el).map((t) => t.textContent)).toEqual(["A", "+2 more"]);
    const box = el.getBoundingClientRect();
    for (const t of legendTexts(el)) {
      expect(t.getBoundingClientRect().bottom).toBeLessThanOrEqual(
        box.bottom + 0.5,
      );
    }
  });

  it("leaves the legend out of a widget too short for one row", () => {
    const el = container(600, 24);
    instances.push(flush(el, { data: grouped(["A", "B", "C", null]) }));
    expect(legendTexts(el)).toEqual([]);
    expect(graphRight(el)).toBeCloseTo(el.getBoundingClientRect().right, 0);
  });

  it("leaves the legend out when its gutter cannot show the names", () => {
    const el = container(120, 300);
    const groups = ["Cytotoxic T cells", "B cells", "B cells", "B cells"];
    instances.push(flush(el, { data: grouped(groups) }));
    // Before the fix the legend read "\u2026" twice and the graph kept 78 px.
    expect(legendTexts(el)).toEqual([]);
    expect(graphRight(el)).toBeCloseTo(el.getBoundingClientRect().right, 0);
  });

  it("keeps a legend whose names show a few characters", () => {
    const el = container(200, 300);
    const groups = ["Cytotoxic T cells", "B cells", "B cells", "B cells"];
    instances.push(flush(el, { data: grouped(groups) }));
    const shown = legendTexts(el).map((t) => t.textContent ?? "");
    expect(shown.length).toBe(2);
    expect(shown[0]?.endsWith("\u2026")).toBe(true);
    for (const s of shown) expect(s.length).toBeGreaterThanOrEqual(4);
    expect(graphRight(el)).toBeLessThan(el.getBoundingClientRect().right - 50);
  });
});

describe("network legend as the widget grows taller", () => {
  it("never loses the legend at a greater height", () => {
    // Before the fix, at 150 px wide, heights 36 to 49 showed "B" and
    // "+2 more" cut, and from 50 px "Wolfram cells" came in and the legend
    // went away.
    for (const width of [150, 300]) {
      const shown: number[] = [];
      for (let height = 20; height <= 120; height += 2) {
        const el = container(width, height);
        const net = createNetwork(el, {
          data: {
            columns: { id: ["a", "b", "c"], x: [0, 1, 2], y: [0, 1, 0] },
            meta: { nodeGroup: ["B", "C", "Wolfram cells"] },
          },
        });
        if (legendTexts(el).length > 0) shown.push(height);
        else {
          // The graph runs to the right edge of the plot box, inside the
          // theme padding, also where the padding takes the whole height.
          expect(graphRight(el)).toBeCloseTo(
            el.getBoundingClientRect().right - DEFAULT_PADDING,
            0,
          );
        }
        net.destroy();
        el.remove();
      }
      const first = shown[0] ?? Number.POSITIVE_INFINITY;
      const gaps: number[] = [];
      for (let height = 20; height <= 120; height += 2) {
        if (height > first && !shown.includes(height)) gaps.push(height);
      }
      expect(gaps, `${width} px`).toEqual([]);
    }
  });
});

describe("network default edge colour", () => {
  /** Two nodes on one line, joined by one edge 3.85 px wide. */
  const pair = () => ({
    columns: {
      id: ["A", "B"],
      x: [0, 10],
      y: [0, 0],
      source: ["A"],
      target: ["B"],
      weight: [1],
    },
  });

  /** Red, green and blue bytes of a hex colour. */
  const bytes = (hex: string) =>
    [1, 3, 5].map((k) => Number.parseInt(hex.slice(k, k + 2), 16));

  /** Relative luminance of red, green and blue bytes (WCAG 2). */
  function luminance(rgb: readonly number[]): number {
    const lin = (v: number) =>
      v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4;
    return (
      0.2126 * lin(rgb[0] as number) +
      0.7152 * lin(rgb[1] as number) +
      0.0722 * lin(rgb[2] as number)
    );
  }
  const contrast = (a: readonly number[], b: readonly number[]) => {
    const [la, lb] = [luminance(a), luminance(b)];
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
  };

  /**
   * The colour of the edge in the exported PNG: of the pixels in the middle
   * column, which the edge crosses, the one furthest from the background.
   */
  async function edgePixel(
    net: PlotomicsInstance<unknown>,
    background: readonly number[],
  ): Promise<number[]> {
    await new Promise((r) => setTimeout(r, 300));
    const png = (await net.exportPNG?.(1)) as Blob;
    const bitmap = await createImageBitmap(png);
    const c = document.createElement("canvas");
    c.width = bitmap.width;
    c.height = bitmap.height;
    const ctx = c.getContext("2d") as CanvasRenderingContext2D;
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    const d = ctx.getImageData(Math.floor(c.width / 2), 0, 1, c.height).data;
    let best = [...background];
    let far = 0;
    for (let i = 0; i < d.length; i += 4) {
      const px = [d[i], d[i + 1], d[i + 2]] as number[];
      const dist = px.reduce(
        (s, v, k) => s + Math.abs(v - (background[k] as number)),
        0,
      );
      if (dist > far) {
        far = dist;
        best = px;
      }
    }
    return best;
  }

  it("draws edges quieter than the nodes and the labels in both themes", async () => {
    for (const theme of [defaultTheme, darkTheme]) {
      const el = container();
      const net = createNetwork(el, { data: pair(), options: { theme } });
      instances.push(net);
      const bg = bytes(theme.background);
      const edge = await edgePixel(net, bg);
      const node = bytes("#7c8598");
      const label = bytes(theme.foreground);
      const name = theme === darkTheme ? "dark" : "light";
      // Before the fix the dark theme drew the edges in #d6dae1, at a
      // contrast of 13.7 on the background, where the nodes have 5.2.
      expect(contrast(edge, bg), name).toBeGreaterThan(1.2);
      expect(contrast(edge, bg), name).toBeLessThan(contrast(node, bg));
      expect(contrast(edge, bg), name).toBeLessThan(contrast(label, bg));
    }
  });

  it("reads a theme given as var() for the edge colour", async () => {
    const bg = bytes(darkTheme.background);
    const literal = createNetwork(container(), {
      data: pair(),
      options: { theme: darkTheme },
    });
    instances.push(literal);
    const want = await edgePixel(literal, bg);
    const el = container();
    el.style.setProperty("--net-bg", darkTheme.background);
    el.style.setProperty("--net-fg", darkTheme.foreground);
    const net = createNetwork(el, {
      data: pair(),
      options: {
        theme: { background: "var(--net-bg)", foreground: "var(--net-fg)" },
      },
    });
    instances.push(net);
    const edge = await edgePixel(net, bg);
    // The colours the page gives the properties draw the edge the same
    // colours given directly draw.
    for (const k of [0, 1, 2]) {
      expect(Math.abs((edge[k] as number) - (want[k] as number))).toBeLessThan(
        4,
      );
    }
    expect(contrast(edge, bg)).toBeGreaterThan(1.2);
    expect(contrast(edge, bg)).toBeLessThan(contrast(bytes("#7c8598"), bg));
  });

  it("keeps a given edge colour", async () => {
    const el = container();
    const net = createNetwork(el, {
      data: pair(),
      options: { theme: darkTheme, defaultEdgeColor: "#d62728" },
    });
    instances.push(net);
    const edge = await edgePixel(net, bytes(darkTheme.background));
    expect(edge[0]).toBeGreaterThan(190);
    expect(edge[1]).toBeLessThan(70);
  });
});

/** A seeded stream of numbers in [0, 1) (mulberry32). */
function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 300 proteins in six groups with 900 edges, most of them inside a group,
 * laid out by ForceAtlas2.
 */
function proteins() {
  const rand = seeded(9);
  const n = 300;
  const groups = [
    "Ribosome",
    "Proteasome",
    "Spliceosome",
    "DNA replication",
    "Cell cycle",
    "mTOR signaling",
  ];
  const id = Array.from({ length: n }, (_, i) => `PROT${i + 1}`);
  const source: string[] = [];
  const target: string[] = [];
  for (let e = 0; e < 900; e += 1) {
    const a = Math.floor(rand() * n);
    let b =
      rand() < 0.7
        ? (a + groups.length * (1 + Math.floor(rand() * 5))) % n
        : Math.floor(rand() * n);
    if (b === a) b = (a + 1) % n;
    source.push(id[a] as string);
    target.push(id[b] as string);
    // A draw for a weight the graph does not use, so the layout matches
    // the one the defect was found on.
    rand();
  }
  return {
    columns: { id, source, target },
    meta: { nodeGroup: id.map((_, i) => groups[i % groups.length] as string) },
  };
}

interface TextBox {
  text: string;
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** Record the boxes of the text in the last frame of sigma's labels canvas. */
function recordLabelBoxes() {
  const proto = CanvasRenderingContext2D.prototype;
  const realText = proto.fillText;
  const realClear = proto.clearRect;
  let boxes: TextBox[] = [];
  proto.clearRect = function (
    this: CanvasRenderingContext2D,
    ...args: Parameters<typeof realClear>
  ) {
    if (this.canvas.className === "sigma-labels") boxes = [];
    return realClear.apply(this, args);
  };
  proto.fillText = function (
    this: CanvasRenderingContext2D,
    text: string,
    x: number,
    y: number,
    maxWidth?: number,
  ) {
    if (this.canvas.className === "sigma-labels") {
      const m = this.measureText(text);
      boxes.push({
        text,
        left: x - m.actualBoundingBoxLeft,
        right: x + m.actualBoundingBoxRight,
        top: y - m.actualBoundingBoxAscent,
        bottom: y + m.actualBoundingBoxDescent,
      });
    }
    return maxWidth === undefined
      ? realText.call(this, text, x, y)
      : realText.call(this, text, x, y, maxWidth);
  };
  return {
    boxes: () => boxes,
    restore() {
      proto.fillText = realText;
      proto.clearRect = realClear;
    },
  };
}

describe("network labels in a crowded graph", () => {
  it("never draws a node label over another, nor leaves out one with room", async () => {
    for (const [width, fontSize] of [
      [400, 12],
      [400, 16],
      [800, 12],
      [800, 14],
      [800, 16],
    ] as const) {
      const rec = recordLabelBoxes();
      try {
        const el = container(width, 480);
        const net = createNetwork(el, {
          data: proteins(),
          options: { theme: { fontSize } },
        });
        await expect.poll(() => rec.boxes().length, poll).toBeGreaterThan(0);
        await new Promise((r) => setTimeout(r, 300));
        const boxes = rec.boxes();
        const hits: string[] = [];
        for (let i = 0; i < boxes.length; i += 1) {
          for (let j = i + 1; j < boxes.length; j += 1) {
            const a = boxes[i] as TextBox;
            const b = boxes[j] as TextBox;
            const ix = Math.min(a.right, b.right) - Math.max(a.left, b.left);
            const iy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
            if (ix > 0 && iy > 0) hits.push(`${a.text} on ${b.text}`);
          }
        }
        const at = `${width} px, fontSize ${fontSize}`;
        // Before the fix "PROT206" ran into "PROT281" at 400 px,
        // fontSize 16.
        expect(hits, at).toEqual([]);
        // The labels that do not collide are still drawn.
        expect(boxes.length, at).toBeGreaterThan(3);
        if (width === 800 && fontSize === 14) {
          // Before the fix PROT109 was left out with 8.6 px between its
          // letters and those of PROT103: the check took the full height
          // of the font, not the letters.
          expect(
            boxes.map((b) => b.text),
            at,
          ).toContain("PROT109");
        }
        net.destroy();
        el.remove();
      } finally {
        rec.restore();
      }
    }
  });
});

describe("network labels that collide", () => {
  it("keeps the label of the larger node", async () => {
    const rec = recordLabelBoxes();
    try {
      // A small node with a long label, and right of it, in the next cell
      // of sigma's label grid, a hub whose label runs into it.
      instances.push(
        createNetwork(container(600, 400), {
          data: {
            columns: {
              id: ["tiny", "HUB", "c1", "c2", "c3", "c4"],
              x: [0, 3.2, -20, 20, -20, 20],
              y: [0, 0.2, -10, -10, 10, 10],
              size: [4, 16, 4, 4, 4, 4],
            },
            meta: {
              nodeLabels: [
                "small neighbour gene label",
                "HUB GENE",
                "c1",
                "c2",
                "c3",
                "c4",
              ],
              edges: [
                ["HUB", "tiny"],
                ["HUB", "c1"],
                ["HUB", "c2"],
                ["HUB", "c3"],
                ["HUB", "c4"],
              ],
            },
          },
          options: { layout: "precomputed" },
        }),
      );
      await expect.poll(() => rec.boxes().length, poll).toBeGreaterThan(0);
      await new Promise((r) => setTimeout(r, 300));
      const shown = rec.boxes().map((b) => b.text);
      // Before the fix only the small node's label was drawn: sigma asks
      // for its cell first, and the first label drawn kept its room.
      expect(shown).toContain("HUB GENE");
      expect(shown).not.toContain("small neighbour gene label");
    } finally {
      rec.restore();
    }
  });
});

describe("network labels during a zoom", () => {
  /** A frame of sigma's labels canvas. */
  interface Frame {
    /** The labels sigma asked for: each is measured to be placed. */
    asked: Set<string>;
    /** The labels drawn, with the boxes of their letters. */
    drawn: Map<string, TextBox>;
  }

  /** The labels sigma asks for and those drawn, frame by frame. */
  function recordFrames() {
    const proto = CanvasRenderingContext2D.prototype;
    const realText = proto.fillText;
    const realClear = proto.clearRect;
    const realMeasure = proto.measureText;
    const frames: Frame[] = [];
    const empty = (): Frame => ({ asked: new Set(), drawn: new Map() });
    let current = empty();
    const labels = (c: CanvasRenderingContext2D) =>
      c.canvas.className === "sigma-labels";
    proto.clearRect = function (
      this: CanvasRenderingContext2D,
      ...args: Parameters<typeof realClear>
    ) {
      if (labels(this)) {
        frames.push(current);
        current = empty();
      }
      return realClear.apply(this, args);
    };
    proto.measureText = function (this: CanvasRenderingContext2D, text) {
      if (labels(this)) current.asked.add(text);
      return realMeasure.call(this, text);
    };
    proto.fillText = function (
      this: CanvasRenderingContext2D,
      text: string,
      x: number,
      y: number,
    ) {
      if (labels(this)) {
        const m = realMeasure.call(this, text);
        current.drawn.set(text, {
          text,
          left: x - m.actualBoundingBoxLeft,
          right: x + m.actualBoundingBoxRight,
          top: y - m.actualBoundingBoxAscent,
          bottom: y + m.actualBoundingBoxDescent,
        });
      }
      return realText.call(this, text, x, y);
    };
    return {
      frames: () => [...frames, current],
      restore() {
        proto.fillText = realText;
        proto.clearRect = realClear;
        proto.measureText = realMeasure;
      },
    };
  }

  it("never lets a label on screen blink out for a label that comes in", {
    timeout: 120_000,
  }, async () => {
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    // Each size twice: the frames a zoom draws depend on the timing.
    for (const [width, fontSize] of [
      [400, 12],
      [800, 16],
      [1200, 20],
      [600, 14],
      [400, 12],
      [800, 16],
      [1200, 20],
      [600, 14],
    ] as const) {
      const rec = recordFrames();
      try {
        const el = container(width, 480);
        const net = createNetwork(el, {
          data: proteins(),
          options: { theme: { fontSize } },
        });
        await expect.poll(() => rec.frames().length, poll).toBeGreaterThan(1);
        await wait(300);
        const from = rec.frames().length;
        const mouse = el.querySelector(
          "canvas.sigma-mouse",
        ) as HTMLCanvasElement;
        const r = mouse.getBoundingClientRect();
        const at = {
          clientX: r.left + r.width * 0.4,
          clientY: r.top + r.height * 0.45,
        };
        // Six wheel steps in and ten out.
        for (const [steps, deltaY] of [
          [6, -200],
          [10, 200],
        ] as const) {
          for (let i = 0; i < steps; i += 1) {
            mouse.dispatchEvent(
              new WheelEvent("wheel", {
                ...at,
                deltaY,
                bubbles: true,
                cancelable: true,
              }),
            );
            await wait(60);
          }
          await wait(500);
        }
        const frames = rec.frames().slice(from);
        const blinks: string[] = [];
        for (let i = 1; i < frames.length - 1; i += 1) {
          const [before, now, after] = [
            frames[i - 1] as Frame,
            frames[i] as Frame,
            frames[i + 1] as Frame,
          ];
          for (const [t, a] of before.drawn) {
            const b = after.drawn.get(t);
            // A label drawn before and after this frame, and asked for in
            // it, was left out by the overlap check. A label sigma's grid
            // did not ask for is left out by sigma, as without the check.
            if (!b || now.drawn.has(t) || !now.asked.has(t)) continue;
            // Where it would have been: halfway between the frames around.
            const was = {
              left: (a.left + b.left) / 2,
              right: (a.right + b.right) / 2,
              top: (a.top + b.top) / 2,
              bottom: (a.bottom + b.bottom) / 2,
            };
            const near = (o: TextBox) =>
              o.left < was.right + 4 &&
              was.left < o.right + 4 &&
              o.top < was.bottom + 4 &&
              was.top < o.bottom + 4;
            const newcomers = [...now.drawn.values()].filter(
              (o) => !before.drawn.has(o.text) && near(o),
            );
            if (newcomers.length > 0) {
              blinks.push(
                `${t} in frame ${i}, for ${newcomers.map((o) => o.text)}`,
              );
            }
          }
        }
        // Before the fix PROT14 left frame 27 at 400 px, fontSize 12, as
        // PROT182, PROT140 and PROT131 came in and took its room.
        expect(blinks, `${width} px, fontSize ${fontSize}`).toEqual([]);
        expect(frames.length).toBeGreaterThan(10);
        net.destroy();
        el.remove();
      } finally {
        rec.restore();
      }
    }
  });
});

describe("network labels after a new render", () => {
  it("draws the same labels again after new options and new data", async () => {
    const rec = recordLabelBoxes();
    const shown = () =>
      rec
        .boxes()
        .map((b) => b.text)
        .sort();
    const settle = () => new Promise((r) => setTimeout(r, 300));
    try {
      const net = createNetwork(container(800, 480), {
        data: proteins(),
        options: { theme: { fontSize: 16 } },
      });
      instances.push(net);
      await expect.poll(() => rec.boxes().length, poll).toBeGreaterThan(3);
      await settle();
      const first = shown();
      // The new renderer draws its first frame as it is created. The
      // labels of the old one's last frame have to keep no room on it.
      net.setOptions({ theme: { fontSize: 16 } });
      await settle();
      expect(shown()).toEqual(first);
      net.setData(proteins());
      await settle();
      expect(shown()).toEqual(first);
    } finally {
      rec.restore();
    }
  });
});

describe("network edge colour that cannot be read", () => {
  it("mixes the default foreground, and leaves a colour that paints nothing clear", () => {
    const el = container(100, 100);
    // A foreground the page cannot read takes the default one for the
    // background, as the labels do. Before the fix it was black, and the
    // edges were #090c14 on the background #0b0f19.
    const dark = edgeColour(
      { foreground: "var(--nope)", background: darkTheme.background },
      null,
      el,
    );
    expect(dark).toBe(edgeColour(darkTheme, null, el));
    expect(dark).not.toBe("#090c14");
    // A given colour that paints nothing, or cannot be read, is clear.
    // Before the fix it went to sigma as it was, which draws it black.
    for (const given of ["none", "grey85", "var(--nope)"]) {
      expect(edgeColour(defaultTheme, given, el), given).toBe(
        "rgba(0, 0, 0, 0)",
      );
    }
    expect(edgeColour(defaultTheme, "#d62728", el)).toBe("#d62728");
  });
});

describe("network recolour on resize()", () => {
  /** Twelve genes in two groups, with three levels, in var() colours. */
  function levelled(el: HTMLElement) {
    el.style.setProperty("--a", "#e6194b");
    el.style.setProperty("--b", "#3cb44b");
    el.style.setProperty("--c", "#4363d8");
    const data = ring(GENES.map((_, i) => (i % 2 ? "High" : "Low")));
    return createNetwork(el, {
      data: {
        ...data,
        meta: { ...data.meta, nodeGroupLevels: ["High", "Mid", "Low"] },
      },
      options: {
        theme: { categorical: ["var(--a)", "var(--b)", "var(--c)"] },
      },
    });
  }
  const fills = swatches;

  it("keeps the order and the colours of the group levels", () => {
    const el = container();
    const net = levelled(el);
    instances.push(net);
    expect(legendTexts(el).map((t) => t.textContent)).toEqual([
      "High",
      "Mid",
      "Low",
    ]);
    expect(fills(el)).toEqual(["#e6194b", "#3cb44b", "#4363d8"]);
    // The page changes a colour, and the plot reads it again on a resize.
    el.style.setProperty("--a", "#123456");
    net.resize(600, 400);
    // Before the fix the recolour lost the levels: the legend read the
    // groups in the order the nodes have them, and Low took High's colour.
    expect(legendTexts(el).map((t) => t.textContent)).toEqual([
      "High",
      "Mid",
      "Low",
    ]);
    expect(fills(el)).toEqual(["#123456", "#3cb44b", "#4363d8"]);
  });

  it("gives the edges the theme edge colour again", async () => {
    const el = container();
    el.style.setProperty("--bg", darkTheme.background);
    el.style.setProperty("--fg", darkTheme.foreground);
    // Two nodes on one line, joined by one edge 3.85 px wide.
    const net = createNetwork(el, {
      data: {
        columns: {
          id: ["A", "B"],
          x: [0, 10],
          y: [0, 0],
          source: ["A"],
          target: ["B"],
          weight: [1],
        },
      },
      options: { theme: { background: "var(--bg)", foreground: "var(--fg)" } },
    });
    instances.push(net);
    await new Promise((r) => setTimeout(r, 300));
    // The page turns light, and a resize reads the colours again.
    el.style.setProperty("--bg", defaultTheme.background);
    el.style.setProperty("--fg", defaultTheme.foreground);
    net.resize(600, 400);
    await new Promise((r) => setTimeout(r, 300));
    const png = (await net.exportPNG?.(1)) as Blob;
    const bitmap = await createImageBitmap(png);
    const c = document.createElement("canvas");
    c.width = bitmap.width;
    c.height = bitmap.height;
    const ctx = c.getContext("2d") as CanvasRenderingContext2D;
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    // The edge crosses the middle column: its pixel furthest from white.
    const d = ctx.getImageData(Math.floor(c.width / 2), 0, 1, c.height).data;
    let edge = [255, 255, 255];
    let far = 0;
    for (let i = 0; i < d.length; i += 4) {
      const px = [d[i], d[i + 1], d[i + 2]] as number[];
      const dist = px.reduce((sum, v) => sum + (255 - v), 0);
      if (dist > far) {
        far = dist;
        edge = px;
      }
    }
    const want = edgeColour(defaultTheme, null, el);
    const rgb = [1, 3, 5].map((k) => Number.parseInt(want.slice(k, k + 2), 16));
    // Before the fix the recolour looked for the edges by the colour the
    // option gave, not the one the build used, and left them dark.
    for (const k of [0, 1, 2]) {
      expect(Math.abs((edge[k] as number) - (rgb[k] as number))).toBeLessThan(
        5,
      );
    }
  });

  it("keeps the labels and the hub rule after a recolour", async () => {
    const rec = recordLabelBoxes();
    try {
      const el = container(600, 400);
      el.style.setProperty("--fg", "#1a1a1a");
      const net = createNetwork(el, {
        data: {
          columns: {
            id: ["tiny", "HUB", "c1", "c2", "c3", "c4"],
            x: [0, 3.2, -20, 20, -20, 20],
            y: [0, 0.2, -10, -10, 10, 10],
            size: [4, 16, 4, 4, 4, 4],
          },
          meta: {
            nodeLabels: [
              "small neighbour gene label",
              "HUB GENE",
              "c1",
              "c2",
              "c3",
              "c4",
            ],
            edges: [
              ["HUB", "tiny"],
              ["HUB", "c1"],
            ],
          },
        },
        options: { layout: "precomputed", theme: { foreground: "var(--fg)" } },
      });
      instances.push(net);
      await expect.poll(() => rec.boxes().length, poll).toBeGreaterThan(0);
      await new Promise((r) => setTimeout(r, 300));
      const before = rec
        .boxes()
        .map((b) => b.text)
        .sort();
      expect(before).toContain("HUB GENE");
      el.style.setProperty("--fg", "#7a1f1f");
      net.resize(600, 400);
      await new Promise((r) => setTimeout(r, 300));
      // The recolour keeps the renderer, its label drawer and the labels.
      expect(
        rec
          .boxes()
          .map((b) => b.text)
          .sort(),
      ).toEqual(before);
      expect(rec.boxes().map((b) => b.text)).not.toContain(
        "small neighbour gene label",
      );
    } finally {
      rec.restore();
    }
  });
});

describe("network group levels", () => {
  it("orders the legend and the colours by the given levels", () => {
    const el = container();
    const groups = GENES.map((_, i) => (i % 2 ? "p53 pathway" : "Cell cycle"));
    const data = ring(groups);
    instances.push(
      createNetwork(el, {
        data: {
          ...data,
          meta: {
            ...data.meta,
            nodeGroupLevels: ["p53 pathway", "DNA repair", "Cell cycle"],
          },
        },
        options: { theme: { categorical: GROUP_COLOURS } },
      }),
    );
    // Before the fix the legend read "Cell cycle", "p53 pathway": the
    // order the nodes have them, and the unused level was left out.
    expect(legendTexts(el).map((t) => t.textContent)).toEqual([
      "p53 pathway",
      "DNA repair",
      "Cell cycle",
    ]);
    expect(swatches(el)).toEqual(GROUP_COLOURS);
  });
});

describe("network destroy", () => {
  it("puts back the background the element had", () => {
    const options = { theme: { background: "#0b0f19" } };
    const el = container();
    el.style.backgroundColor = "rgb(250, 240, 230)";
    createNetwork(el, { data: ring(), options }).destroy();
    expect(el.style.backgroundColor).toBe("rgb(250, 240, 230)");
    // Before the fix the element kept the theme background.
    const bare = container();
    createNetwork(bare, { data: ring(), options }).destroy();
    expect(bare.getAttribute("style") ?? "").not.toContain("background");
  });

  it("covers the element's own background, and leaves it as it was", async () => {
    for (const [name, setup] of HOST_BACKGROUNDS) {
      const el = container();
      setup(el);
      const style = getComputedStyle(el);
      const [image, colour] = [style.backgroundImage, style.backgroundColor];
      const net = createNetwork(el, { data: ring() });
      await new Promise((r) => setTimeout(r, 300));
      // The plot's frame paints the theme background over the element.
      expect(await gradientPixels(el), name).toBeLessThan(50);
      net.destroy();
      // Before the fix a var() shorthand followed by a colour came back
      // with no image: the browser reads such a shorthand back as empty.
      expect(style.backgroundImage, name).toBe(image);
      expect(style.backgroundColor, name).toBe(colour);
      el.remove();
    }
  });
});

describe("network with a label grid it cannot read", () => {
  it("draws its labels, by node size, and never throws", async () => {
    // Sigma's label grid is its own, outside its types. Catch the renderer
    // the network builds, and give it a grid whose cells are not lists.
    const proto = Sigma.prototype as unknown as {
      render: (...args: unknown[]) => unknown;
    };
    const realRender = proto.render;
    let renderer: Record<string, unknown> | null = null;
    proto.render = function (this: Record<string, unknown>, ...args) {
      renderer = this;
      return realRender.apply(this, args);
    };
    const errors: string[] = [];
    const onError = (e: ErrorEvent) => {
      errors.push(e.message);
      e.preventDefault();
    };
    window.addEventListener("error", onError);
    try {
      for (const cells of [{ 0: 5, 1: 7 }, { 0: { key: "PROT1" } }]) {
        const rec = recordLabelBoxes();
        try {
          const el = container(800, 480);
          const net = createNetwork(el, {
            data: proteins(),
            options: { theme: { fontSize: 16 } },
          });
          await expect.poll(() => rec.boxes().length, poll).toBeGreaterThan(0);
          const r = renderer as unknown as Record<string, unknown>;
          const grid = r.labelGrid as Record<
            string,
            (...args: unknown[]) => unknown
          >;
          // Sigma keeps using its grid; the cells read malformed.
          const odd = {
            resizeAndClear: (...a: unknown[]) => grid.resizeAndClear?.(...a),
            add: (...a: unknown[]) => grid.add?.(...a),
            organize: () => grid.organize?.(),
            getLabelsToDisplay: (...a: unknown[]) =>
              grid.getLabelsToDisplay?.(...a),
            cells,
          };
          Object.defineProperty(r, "labelGrid", {
            configurable: true,
            get: () => odd,
            set: () => {},
          });
          const at = JSON.stringify(cells);
          // Before the fix this threw "cell.forEach is not a function", and
          // so did every frame after it, which drew no label.
          expect(() => net.resize(800, 480), at).not.toThrow();
          const mouse = el.querySelector(
            "canvas.sigma-mouse",
          ) as HTMLCanvasElement;
          const box = mouse.getBoundingClientRect();
          for (let i = 0; i < 3; i += 1) {
            mouse.dispatchEvent(
              new WheelEvent("wheel", {
                clientX: box.left + box.width / 2,
                clientY: box.top + box.height / 2,
                deltaY: -200,
                bubbles: true,
                cancelable: true,
              }),
            );
            await new Promise((res) => setTimeout(res, 60));
          }
          await new Promise((res) => setTimeout(res, 500));
          expect(errors, at).toEqual([]);
          expect(rec.boxes().length, at).toBeGreaterThan(3);
          net.destroy();
          el.remove();
        } finally {
          rec.restore();
        }
      }
    } finally {
      proto.render = realRender;
      window.removeEventListener("error", onError);
    }
  });
});

describe("network colours of the color column", () => {
  /** Two nodes on one line, joined by one edge 3.85 px wide, in `color`. */
  const pair = (color: string) => ({
    columns: {
      id: ["A", "B"],
      x: [0, 10],
      y: [0, 0],
      source: ["A"],
      target: ["B"],
      weight: [1],
      color: [color],
    },
  });

  /** The pixel of the middle column furthest from white: the edge. */
  async function edgePixel(net: PlotomicsInstance<unknown>) {
    await new Promise((r) => setTimeout(r, 300));
    const png = (await net.exportPNG?.(1)) as Blob;
    const bitmap = await createImageBitmap(png);
    const c = document.createElement("canvas");
    c.width = bitmap.width;
    c.height = bitmap.height;
    const ctx = c.getContext("2d") as CanvasRenderingContext2D;
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    const d = ctx.getImageData(Math.floor(c.width / 2), 0, 1, c.height).data;
    let best = [255, 255, 255];
    let far = 0;
    for (let i = 0; i < d.length; i += 4) {
      const px = [d[i], d[i + 1], d[i + 2]] as number[];
      const dist = px.reduce((sum, v) => sum + (255 - v), 0);
      if (dist > far) {
        far = dist;
        best = px;
      }
    }
    return { rgb: best, far };
  }

  it("passes hex sigma reads unread, and draws each hex form right", async () => {
    // Each colour read takes a 1 x 1 canvas; count those reads.
    const proto = CanvasRenderingContext2D.prototype;
    const realRead = proto.getImageData;
    let reads = 0;
    proto.getImageData = function (
      this: CanvasRenderingContext2D,
      ...args: Parameters<typeof realRead>
    ) {
      if (this.canvas.width === 1 && this.canvas.height === 1) reads += 1;
      return realRead.apply(this, args);
    } as typeof realRead;
    const ring = (color?: string[]) => {
      const n = 300;
      const id = Array.from({ length: n }, (_, i) => `N${i}`);
      return {
        columns: {
          id,
          x: id.map((_, i) => Math.cos(i / 10) * i),
          y: id.map((_, i) => Math.sin(i / 10) * i),
          source: id,
          target: id.map((_, i) => id[(i + 1) % n] as string),
          ...(color ? { color } : {}),
        },
      };
    };
    const hex = (i: number) =>
      `#${(((i * 2654435761) >>> 8) & 0xffffff).toString(16).padStart(6, "0")}`;
    try {
      const count = (color?: string[]) => {
        reads = 0;
        instances.push(
          createNetwork(container(), {
            data: ring(color),
            options: { layout: "precomputed" },
          }),
        );
        return reads;
      };
      const none = count();
      // 300 distinct hex colours of 3, 6 and 8 digits, as a colour scale
      // on the edge weight gives. Before the fix each was read on a canvas.
      const forms = Array.from({ length: 300 }, (_, i) =>
        i % 3 === 0
          ? `#${hex(i).slice(1, 4)}`
          : i % 3 === 1
            ? hex(i)
            : `${hex(i)}cc`,
      );
      expect(count(forms)).toBe(none);
    } finally {
      proto.getImageData = realRead;
    }
    // Sigma reads 6 and 8 digits as they are; 4 digits are read for it.
    for (const [given, red] of [
      ["#d62728", true],
      ["#d62728ff", true],
      ["#f00f", true],
      ["#d6272800", false],
    ] as const) {
      const net = createNetwork(container(), { data: pair(given) });
      instances.push(net);
      const { rgb, far } = await edgePixel(net);
      if (red) {
        expect(rgb[0], given).toBeGreaterThan(190);
        expect(rgb[1], given).toBeLessThan(70);
      } else {
        expect(far, given).toBeLessThan(30);
      }
    }
  });

  it("reads var() and leaves a colour that paints nothing undrawn", async () => {
    const el = container();
    el.style.setProperty("--edge", "#d62728");
    const net = createNetwork(el, { data: pair("var(--edge)") });
    instances.push(net);
    // Before the fix sigma drew var() black.
    const red = await edgePixel(net);
    expect(red.rgb[0], "var()").toBeGreaterThan(190);
    expect(red.rgb[1], "var()").toBeLessThan(70);
    // The page changes the colour, and a resize reads it again.
    el.style.setProperty("--edge", "#1f77b4");
    net.resize(600, 400);
    const blue = await edgePixel(net);
    expect(blue.rgb[2], "var() after a resize").toBeGreaterThan(150);
    expect(blue.rgb[0], "var() after a resize").toBeLessThan(70);

    for (const given of ["none", "grey85"]) {
      const other = createNetwork(container(), { data: pair(given) });
      instances.push(other);
      // Before the fix sigma drew it black; now no edge is drawn.
      expect((await edgePixel(other)).far, given).toBeLessThan(30);
    }
  });
});

// ---- legend positions, group emphasis, hover, halos and padding ----

/** The ring of {@link ring} in three groups, with large nodes. */
function bigRing() {
  const data = ring(ringGroups());
  return {
    ...data,
    columns: { ...data.columns, size: GENES.map(() => 12) },
  };
}
const groupOptions = {
  theme: { categorical: GROUP_COLOURS, background: "#ffffff" },
};

/** The widget as the screen shows it: strong red and strong blue pixels. */
async function strongPixels(el: HTMLElement) {
  const shot = await page.screenshot({ element: el, save: false });
  const bytes = Uint8Array.from(atob(shot), (c) => c.charCodeAt(0));
  return countStrong(new Blob([bytes], { type: "image/png" }));
}

/** Strong red and strong blue pixels of a PNG. */
async function countStrong(png: Blob) {
  const bitmap = await createImageBitmap(png);
  const c = document.createElement("canvas");
  c.width = bitmap.width;
  c.height = bitmap.height;
  const ctx = c.getContext("2d") as CanvasRenderingContext2D;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  const d = ctx.getImageData(0, 0, c.width, c.height).data;
  let red = 0;
  let blue = 0;
  for (let i = 0; i < d.length; i += 4) {
    const [r, g, b] = [d[i] as number, d[i + 1] as number, d[i + 2] as number];
    if (r > 150 && g < 80 && b < 80) red += 1;
    if (b > 150 && r < 80 && g < 80) blue += 1;
  }
  return { red, blue };
}

const nodesCanvas = (el: HTMLElement) =>
  el.querySelector("canvas.sigma-nodes") as HTMLCanvasElement;
const entry = (el: HTMLElement, key: string) =>
  el.querySelector(`[data-legend-key="${key}"]`) as SVGGElement;

describe("network legend position", () => {
  it("puts the legend at the right by default, above, below, or nowhere", () => {
    const el = container();
    const net = createNetwork(el, { data: ring(ringGroups()) });
    instances.push(net);
    const graph = () => nodesCanvas(el).getBoundingClientRect();
    const legend = () =>
      (
        entry(el, "p53 pathway").parentNode as SVGGElement
      ).getBoundingClientRect();
    expect(legend().left).toBeGreaterThanOrEqual(graph().right);
    const full = el.getBoundingClientRect().height - 2 * DEFAULT_PADDING;

    net.setOptions({ legendPosition: "top" });
    expect(legend().bottom).toBeLessThanOrEqual(graph().top);
    expect(graph().height).toBeLessThan(full);
    expect(graph().right).toBeCloseTo(
      el.getBoundingClientRect().right - DEFAULT_PADDING,
      0,
    );

    net.setOptions({ legendPosition: "bottom" });
    expect(legend().top).toBeGreaterThanOrEqual(graph().bottom);

    net.setOptions({ legendPosition: "none" });
    expect(legendTexts(el)).toEqual([]);
    expect(graph().height).toBeCloseTo(full, 0);
  });
});

describe("network group emphasis", () => {
  it("fades the other groups from a legend hover, and pins a group on a click", async () => {
    const el = container();
    const net = createNetwork(el, { data: bigRing(), options: groupOptions });
    instances.push(net);
    await new Promise((r) => setTimeout(r, 300));
    const both = await strongPixels(el);
    expect(both.red).toBeGreaterThan(50);
    expect(both.blue).toBeGreaterThan(50);

    // Hovering "p53 pathway", the red group, fades the blue one.
    entry(el, "p53 pathway").dispatchEvent(new MouseEvent("mouseenter"));
    expect(nodesCanvas(el).style.opacity).toBe(String(FADED_OPACITY));
    expect(entry(el, "Cell cycle").getAttribute("opacity")).toBe(
      String(FADED_OPACITY),
    );
    let now = await strongPixels(el);
    expect(now.red).toBeGreaterThan(50);
    expect(now.blue).toBeLessThan(5);
    entry(el, "p53 pathway").dispatchEvent(new MouseEvent("mouseleave"));
    expect(nodesCanvas(el).style.opacity).toBe("");

    // A click pins it after the pointer leaves, and so the PNG shows it.
    const e = entry(el, "p53 pathway");
    e.dispatchEvent(new MouseEvent("mouseenter"));
    e.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    e.dispatchEvent(new MouseEvent("mouseleave"));
    expect(nodesCanvas(el).style.opacity).toBe(String(FADED_OPACITY));
    const png = (await net.exportPNG?.(1)) as Blob;
    now = await countStrong(png);
    expect(now.red).toBeGreaterThan(50);
    expect(now.blue).toBeLessThan(5);

    // A second click clears it; so does new data.
    entry(el, "p53 pathway").dispatchEvent(
      new MouseEvent("click", { bubbles: true }),
    );
    expect(nodesCanvas(el).style.opacity).toBe("");
    entry(el, "Cell cycle").dispatchEvent(
      new MouseEvent("click", { bubbles: true }),
    );
    expect(nodesCanvas(el).style.opacity).toBe(String(FADED_OPACITY));
    net.setData(bigRing());
    expect(nodesCanvas(el).style.opacity).toBe("");
  });
});

describe("network hover cost", () => {
  it("fades the graph on a hover without processing it again", async () => {
    const el = container(640, 480);
    const id = Array.from({ length: 96 }, (_, i) => `N${i}`);
    const net = createNetwork(el, {
      data: {
        columns: {
          id,
          x: id.map((_, i) => i % 12),
          y: id.map((_, i) => Math.floor(i / 12)),
          size: id.map(() => 16),
        },
        meta: { edges: id.slice(1).map((s, i) => [s, id[i]]) },
      },
    });
    instances.push(net);
    await new Promise((r) => setTimeout(r, 300));
    const proto = Sigma.prototype as unknown as {
      refresh: (...a: unknown[]) => unknown;
    };
    const real = proto.refresh;
    let refreshes = 0;
    proto.refresh = function (this: unknown, ...a: unknown[]) {
      refreshes += 1;
      return real.apply(this, a);
    };
    try {
      const mouse = el.querySelector("canvas.sigma-mouse") as HTMLCanvasElement;
      const r = mouse.getBoundingClientRect();
      let hovered = false;
      for (let j = 0; j < 8 && !hovered; j += 1) {
        for (let i = 0; i < 12 && !hovered; i += 1) {
          const at = {
            clientX: r.left + ((i + 0.5) / 12) * r.width,
            clientY: r.top + ((j + 0.5) / 8) * r.height,
            bubbles: true,
          };
          mouse.dispatchEvent(new MouseEvent("mousemove", at));
          hovered = nodesCanvas(el).style.opacity === String(FADED_OPACITY);
        }
      }
      expect(hovered).toBe(true);
      // Before the fix each hover processed every node and edge again.
      expect(refreshes).toBe(0);
      const focus = el.querySelector(
        "canvas.plotomics-focus",
      ) as HTMLCanvasElement;
      const png = await new Promise<Blob | null>((res) =>
        focus.toBlob(res, "image/png"),
      );
      expect(await drawnPixels(png as Blob)).toBeGreaterThan(50);
    } finally {
      proto.refresh = real;
    }
  });
});

describe("network label halos", () => {
  it("strokes each label in the background under its letters", async () => {
    const strokes: { text: string; style: string; width: number }[] = [];
    const fills: string[] = [];
    const proto = CanvasRenderingContext2D.prototype;
    const realStroke = proto.strokeText;
    const realFill = proto.fillText;
    proto.strokeText = function (
      this: CanvasRenderingContext2D,
      text: string,
      x: number,
      y: number,
    ) {
      if (this.canvas.className === "sigma-labels") {
        strokes.push({
          text,
          style: String(this.strokeStyle),
          width: this.lineWidth,
        });
      }
      return realStroke.call(this, text, x, y);
    };
    proto.fillText = function (
      this: CanvasRenderingContext2D,
      text: string,
      x: number,
      y: number,
    ) {
      if (this.canvas.className === "sigma-labels") fills.push(text);
      return realFill.call(this, text, x, y);
    };
    try {
      instances.push(
        createNetwork(container(), {
          data: ring(),
          options: { theme: { background: "#fdf6e3" } },
        }),
      );
      await expect.poll(() => fills.length, poll).toBeGreaterThan(3);
    } finally {
      proto.strokeText = realStroke;
      proto.fillText = realFill;
    }
    // Every label drawn has its halo first.
    expect(strokes.map((s) => s.text)).toEqual(fills);
    for (const s of strokes) {
      expect(s.style).toBe("#fdf6e3");
      expect(s.width).toBe(HALO_WIDTH);
    }
  });
});

describe("network padding change", () => {
  it("moves the graph for new padding without building it again", () => {
    const el = container();
    const net = createNetwork(el, { data: ring(ringGroups()) });
    instances.push(net);
    const proto = Graph.prototype as unknown as {
      addNode: (...a: unknown[]) => unknown;
    };
    const real = proto.addNode;
    let added = 0;
    proto.addNode = function (this: unknown, ...a: unknown[]) {
      added += 1;
      return real.apply(this, a);
    };
    try {
      const top = nodesCanvas(el).getBoundingClientRect().top;
      net.setOptions({ theme: { padding: 30 } });
      expect(nodesCanvas(el).getBoundingClientRect().top).toBeCloseTo(
        top + 30 - DEFAULT_PADDING,
        0,
      );
      // Before the fix the graph was built again, node by node.
      expect(added).toBe(0);
    } finally {
      proto.addNode = real;
    }
  });
});

describe("network redraws after a resize", () => {
  /** Count the times sigma indexes the whole graph, and its new settings. */
  function countIndexing() {
    const proto = Sigma.prototype as unknown as {
      refresh: (...a: unknown[]) => unknown;
      setSettings: (...a: unknown[]) => unknown;
    };
    const refresh = proto.refresh;
    const setSettings = proto.setSettings;
    const counts = { indexed: 0, settings: 0 };
    proto.refresh = function (this: unknown, ...a: unknown[]) {
      const o = a[0] as { partialGraph?: unknown } | undefined;
      if (!o?.partialGraph) counts.indexed += 1;
      return refresh.apply(this, a);
    };
    proto.setSettings = function (this: unknown, ...a: unknown[]) {
      counts.settings += 1;
      return setSettings.apply(this, a);
    };
    return {
      counts,
      restore() {
        proto.refresh = refresh;
        proto.setSettings = setSettings;
      },
    };
  }

  it("indexes the graph once, and sets bounds only when they change", async () => {
    // A resize set the camera bounds again, which made sigma index the
    // graph, and then refreshed it, which indexed it a second time: about
    // 30 ms each at 5,000 nodes and 20,000 edges.
    const el = container(600, 400);
    const net = createNetwork(el, { data: ring() });
    await new Promise((r) => setTimeout(r, 50));
    const spy = countIndexing();
    try {
      net.resize(600, 400);
      expect(spy.counts).toEqual({ indexed: 1, settings: 0 });
      el.style.height = "300px";
      net.resize(600, 300);
      expect(spy.counts).toEqual({ indexed: 2, settings: 1 });
    } finally {
      spy.restore();
    }
    // The graph is drawn at the new size.
    const canvas = el.querySelector("canvas") as HTMLCanvasElement;
    expect(canvas.clientHeight).toBe(300 - 2 * DEFAULT_PADDING);
    net.destroy();
  });
});
