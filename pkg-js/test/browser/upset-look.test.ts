import { afterEach, describe, expect, it } from "vitest";
import { createUpset, emptyDotBytes } from "../../src/components/upset.js";
import type {
  PlotomicsInstance,
  PlotomicsTheme,
} from "../../src/core/index.js";

// The colours of the UpSet plot, its row bands, and the hover that keeps a
// column or a set at full strength and fades the rest. The plot is drawn
// with colorBy "none", every mark in the bar colour; upset-colours.test.ts
// checks the colours by set, by degree and of highlights.

/** Four intersections of three sets: {A}, {A, B}, {B, C}, {C}. */
const data = {
  columns: { size: [40, 30, 20, 10] },
  meta: {
    sets: ["A", "B", "C"],
    membership: [1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1],
  },
};

const light: Partial<PlotomicsTheme> = {
  background: "#ffffff",
  foreground: "#111111",
  axis: "#334455",
  grid: "#dddddd",
  muted: "#777777",
  padding: 0,
};

let instances: PlotomicsInstance<unknown>[] = [];
afterEach(() => {
  for (const i of instances) i.destroy();
  instances = [];
  document.body.replaceChildren();
});

function mount(theme: Partial<PlotomicsTheme> = light) {
  const el = document.createElement("div");
  el.style.cssText = "width:500px;height:400px;";
  document.body.appendChild(el);
  const plot = createUpset(el, { data, options: { theme, colorBy: "none" } });
  instances.push(plot);
  return { el, plot };
}

const texts = (el: HTMLElement) =>
  Array.from(el.querySelectorAll("svg text")) as SVGTextElement[];

function textOf(el: HTMLElement, s: string): SVGTextElement {
  return texts(el).find((t) => t.textContent === s) as SVGTextElement;
}

/** The count above the bar of column `i`, which is centred on it. */
function countText(el: HTMLElement, i: number): SVGTextElement {
  return texts(el).find(
    (t) =>
      t.textContent === String(data.columns.size[i]) &&
      t.getAttribute("text-anchor") === "middle",
  ) as SVGTextElement;
}

/**
 * Where the marks sit, in px of the plot box: the middle of column `i`,
 * the middle of row `k`, and a point inside the bar of column `i`. The set
 * names end 10 px left of the matrix, which runs to 2 px from the right of
 * the box; each count sits 3 px over its bar.
 */
function geometry(el: HTMLElement) {
  const box = Number(el.querySelector("svg")?.getAttribute("width"));
  const left = Number(textOf(el, "A").getAttribute("x")) + 10;
  const colW = (box - left - 2) / data.columns.size.length;
  const a = textOf(el, "A");
  const b = textOf(el, "B");
  const rowH = Number(b.getAttribute("y")) - Number(a.getAttribute("y"));
  const rowA =
    Number(a.getAttribute("y")) - 0.35 * Number(a.getAttribute("font-size"));
  return {
    left,
    colW,
    cx: (i: number) => left + (i + 0.5) * colW,
    cy: (k: number) => rowA + k * rowH,
    rowH,
    inBar: (i: number) => {
      const count = countText(el, i);
      return {
        x: left + (i + 0.5) * colW,
        y: Number(count.getAttribute("y")) + 10,
      };
    },
  };
}

/** RGBA of a canvas at a point in CSS px. */
function px(canvas: HTMLCanvasElement, x: number, y: number): number[] {
  const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
  const k = canvas.width / canvas.clientWidth;
  const d = ctx.getImageData(Math.floor(x * k), Math.floor(y * k), 1, 1).data;
  return [d[0], d[1], d[2], d[3]] as number[];
}

/** The colour the screen shows at a point: the hover layer over the plot. */
function shown(el: HTMLElement, x: number, y: number): number[] {
  const [plot, hover] = Array.from(el.querySelectorAll("canvas"));
  const base = px(plot as HTMLCanvasElement, x, y);
  if (!hover) return base.slice(0, 3);
  const top = px(hover, x, y);
  const a = (top[3] as number) / 255;
  return [0, 1, 2].map((k) =>
    Math.round((top[k] as number) * a + (base[k] as number) * (1 - a)),
  );
}

const far = (a: number[], b: number[]) =>
  Math.max(...a.slice(0, 3).map((v, i) => Math.abs(v - (b[i] as number))));

const hex = (s: string) =>
  [1, 3, 5].map((i) => Number.parseInt(s.slice(i, i + 2), 16));

/** Move the pointer to a point in px of the plot box. */
function moveTo(el: HTMLElement, x: number, y: number) {
  const r = (el.querySelector("svg") as SVGSVGElement).getBoundingClientRect();
  el.dispatchEvent(
    new MouseEvent("mousemove", {
      clientX: r.left + x,
      clientY: r.top + y,
      bubbles: true,
    }),
  );
}

function tooltip(el: HTMLElement): string {
  const tip = Array.from(el.children).find((c) => c.tagName === "DIV") as
    | HTMLElement
    | undefined;
  return tip && tip.style.opacity === "1" ? (tip.textContent ?? "") : "";
}

const faded = (t: SVGTextElement) => t.getAttribute("opacity") === "0.3";

describe("upset bar axis", () => {
  it("draws a thin axis line, ticks pointing out and light gridlines", () => {
    // Before the change the bar axis had labels and gridlines in the full
    // grid colour, and no line or ticks.
    const { el } = mount();
    const g = geometry(el);
    const lines = Array.from(el.querySelectorAll("svg line"));
    const axis = lines.find(
      (l) => l.getAttribute("x1") === l.getAttribute("x2"),
    ) as SVGLineElement;
    expect(axis).toBeDefined();
    const ax = Number(axis.getAttribute("x1"));
    expect(Math.abs(ax - (g.left - 0.5))).toBeLessThanOrEqual(0.5);
    expect(axis.getAttribute("stroke")).toBe(light.axis);
    expect(axis.getAttribute("stroke-width")).toBe("1");
    // Each tick runs 4 px left of the line, level with its label.
    const ticks = lines.filter(
      (l) => l.getAttribute("y1") === l.getAttribute("y2"),
    );
    const labels = texts(el).filter(
      (t) =>
        t.getAttribute("text-anchor") === "end" &&
        /^\d+$/.test(t.textContent ?? "") &&
        Number(t.getAttribute("x")) < g.left,
    );
    expect(ticks.length).toBeGreaterThanOrEqual(labels.length);
    expect(labels.length).toBeGreaterThan(1);
    for (const t of ticks) {
      expect(Number(t.getAttribute("x2"))).toBe(ax);
      expect(Number(t.getAttribute("x1"))).toBe(ax - 4);
    }
    for (const t of labels) {
      expect(t.getAttribute("fill")).toBe(light.muted);
      expect(Math.abs(Number(t.getAttribute("x")) - (ax - 7.5))).toBeLessThan(
        0.6,
      );
    }
    // A gridline between two bars: the grid colour at 0.6 over white.
    const plot = el.querySelector("canvas") as HTMLCanvasElement;
    const top = labels
      .map(
        (t) =>
          Number(t.getAttribute("y")) -
          0.35 * Number(t.getAttribute("font-size")),
      )
      .sort((a, b) => a - b)[0] as number;
    const grid = [0, 1, 2].map((k) =>
      Math.round(255 + 0.6 * ((hex("#dddddd")[k] as number) - 255)),
    );
    const x = g.left + 3 * g.colW + 1;
    expect(far(px(plot, x, Math.round(top) + 0.5), grid)).toBeLessThan(3);
  });

  it("runs the title up beside the bars when the panel has room", () => {
    const { el } = mount();
    const title = textOf(el, "intersection size");
    expect(title).toBeDefined();
    expect(title.getAttribute("transform")).toMatch(/^rotate\(-90 /);
  });

  it("lays a title too long for a short panel flat, whole and clear of the ticks", () => {
    // Eight cell types and 40 intersections in 400 x 200 px leave the
    // bars too little height for "intersection size" up the side, and the
    // long set names and the set sizes a wide column left of the bars.
    const sets = [
      "CD4 T cells",
      "CD8 T cells",
      "NK cells",
      "B cells",
      "CD14+ Monocytes",
      "FCGR3A+ Monocytes",
      "Dendritic cells",
      "Megakaryocytes",
    ];
    const n = 40;
    const membership: number[] = [];
    for (let j = 0; j < n; j += 1) {
      for (let s = 0; s < sets.length; s += 1) {
        membership.push(((j + 1) >> s) & 1);
      }
    }
    const el = document.createElement("div");
    el.style.cssText = "width:400px;height:200px;";
    document.body.appendChild(el);
    const plot = createUpset(el, {
      data: {
        columns: { size: Array.from({ length: n }, (_, j) => 500 - 12 * j) },
        meta: {
          sets,
          membership,
          setSizes: [890, 944, 1144, 737, 1031, 1697, 2148, 884],
        },
      },
      options: { theme: light, colorBy: "none" },
    });
    instances.push(plot);
    const title = textOf(el, "intersection size");
    expect(title).toBeDefined();
    expect(title.getAttribute("transform")).toBeNull();
    const box = title.getBBox();
    const svgBox = (el.querySelector("svg") as SVGSVGElement).getBBox();
    expect(box.x).toBeGreaterThanOrEqual(svgBox.x);
    // On the line of the top tick label, at least 8 px left of every one.
    const labels = texts(el).filter(
      (t) =>
        t.getAttribute("text-anchor") === "end" &&
        t !== title &&
        /^\d+$/.test(t.textContent ?? ""),
    );
    expect(labels.length).toBeGreaterThan(1);
    const boxes = labels.map((t) => t.getBBox());
    const topLabel = boxes.sort((a, b) => a.y - b.y)[0] as DOMRect;
    expect(
      Math.abs(box.y + box.height / 2 - (topLabel.y + topLabel.height / 2)),
    ).toBeLessThan(2);
    for (const b of boxes) expect(box.x + box.width).toBeLessThan(b.x - 8);
    // No other text overlaps it.
    for (const t of texts(el)) {
      if (t === title) continue;
      const b = t.getBBox();
      const clear =
        b.x >= box.x + box.width ||
        b.x + b.width <= box.x ||
        b.y >= box.y + box.height ||
        b.y + b.height <= box.y;
      expect(clear, t.textContent ?? "").toBe(true);
    }
  });
});

describe("upset colours", () => {
  it("draws bars, filled dots and their line in the axis colour, and empty dots lighter", () => {
    // Before the change they took the foreground and the grid colour.
    const { el } = mount();
    const g = geometry(el);
    const bar = hex("#334455");
    const b = g.inBar(0);
    expect(far(shown(el, b.x, b.y), bar)).toBeLessThan(3);
    // The filled dot of set A in column 0, and the line from A to B in
    // column 1, between the two dots.
    expect(far(shown(el, g.cx(0), g.cy(0)), bar)).toBeLessThan(3);
    expect(far(shown(el, g.cx(1), g.cy(0) + g.rowH / 2), bar)).toBeLessThan(3);
    // The empty dot of set C in column 0.
    const empty = emptyDotBytes(hex("#dddddd"), hex("#777777"));
    expect(far(shown(el, g.cx(0), g.cy(2)), empty)).toBeLessThan(3);
  });

  it("lays a band in the grid colour at 60% behind every other set row, in any theme", () => {
    // Before the change the band was the grid colour at 25%, which hardly
    // showed.
    for (const [bg, grid] of [
      ["#ffffff", "#dddddd"],
      ["#0b0f19", "#1f2937"],
    ] as const) {
      const { el } = mount({ ...light, background: bg, grid });
      const g = geometry(el);
      const band = hex(bg).map((v, k) =>
        Math.round(v + 0.6 * ((hex(grid)[k] as number) - v)),
      );
      // Between two columns, on rows A and C, and on row B, with no band.
      const x = g.left + g.colW;
      expect(far(shown(el, x, g.cy(0)), band), bg).toBeLessThan(3);
      expect(far(shown(el, x, g.cy(2)), band), bg).toBeLessThan(3);
      expect(far(shown(el, x, g.cy(1)), hex(bg)), bg).toBeLessThan(3);
      instances.pop()?.destroy();
      el.remove();
    }
  });
});

describe("upset hover", () => {
  it("keeps a hovered column and its sets, and fades the rest", () => {
    const { el } = mount();
    const g = geometry(el);
    moveTo(el, g.cx(1), g.cy(2));
    const bar = hex("#334455");
    const fade = bar.map((v) => Math.round(255 * 0.7 + v * 0.3));
    const kept = g.inBar(1);
    expect(far(shown(el, kept.x, kept.y), bar)).toBeLessThan(3);
    for (const i of [0, 2, 3]) {
      const b = g.inBar(i);
      expect(far(shown(el, b.x, b.y), fade), `column ${i}`).toBeLessThan(3);
    }
    // The filled dots of the column stay; those of the others fade.
    expect(far(shown(el, g.cx(1), g.cy(1)), bar)).toBeLessThan(3);
    expect(far(shown(el, g.cx(2), g.cy(1)), fade)).toBeLessThan(3);
    // The names of its sets, A and B, stay; C fades, and so do the counts
    // of the other columns.
    expect(faded(textOf(el, "A"))).toBe(false);
    expect(faded(textOf(el, "B"))).toBe(false);
    expect(faded(textOf(el, "C"))).toBe(true);
    expect(faded(countText(el, 1))).toBe(false);
    expect(faded(countText(el, 0))).toBe(true);
    expect(tooltip(el)).toContain("A + B");
    expect(tooltip(el)).toContain("30");
  });

  it("keeps a hovered set's row and the columns that hold it", () => {
    const { el } = mount();
    const g = geometry(el);
    const name = textOf(el, "B");
    moveTo(el, Number(name.getAttribute("x")) - 4, g.cy(1));
    const bar = hex("#334455");
    const fade = bar.map((v) => Math.round(255 * 0.7 + v * 0.3));
    for (const i of [1, 2]) {
      const b = g.inBar(i);
      expect(far(shown(el, b.x, b.y), bar), `column ${i}`).toBeLessThan(3);
    }
    for (const i of [0, 3]) {
      const b = g.inBar(i);
      expect(far(shown(el, b.x, b.y), fade), `column ${i}`).toBeLessThan(3);
    }
    // The row of B lies on a band at full strength, its empty dots kept.
    const empty = emptyDotBytes(hex("#dddddd"), hex("#777777"));
    expect(far(shown(el, g.cx(0), g.cy(1)), empty)).toBeLessThan(3);
    expect(
      far(shown(el, g.left + g.colW, g.cy(1)), hex("#dddddd")),
    ).toBeLessThan(3);
    expect(faded(textOf(el, "B"))).toBe(false);
    expect(faded(textOf(el, "A"))).toBe(true);
    expect(faded(textOf(el, "C"))).toBe(true);
    expect(tooltip(el)).toContain("B");
  });

  it("clears the fade when the pointer leaves", () => {
    const { el } = mount();
    const g = geometry(el);
    moveTo(el, g.cx(0), g.cy(1));
    el.dispatchEvent(new MouseEvent("mouseleave"));
    const hover = el.querySelectorAll("canvas")[1] as HTMLCanvasElement;
    const ctx = hover.getContext("2d") as CanvasRenderingContext2D;
    const d = ctx.getImageData(0, 0, hover.width, hover.height).data;
    let alpha = 0;
    for (let i = 3; i < d.length; i += 4)
      alpha = Math.max(alpha, d[i] as number);
    expect(alpha).toBe(0);
    expect(el.querySelectorAll("svg [opacity]").length).toBe(0);
  });

  it("draws the hover layer once for each target, and never the plot canvas", () => {
    const { el } = mount();
    const g = geometry(el);
    const [plot, hover] = Array.from(el.querySelectorAll("canvas"));
    const count = (canvas: HTMLCanvasElement) => {
      const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
      const seen = { n: 0 };
      for (const name of ["clearRect", "fillRect", "arc", "stroke"] as const) {
        const original = ctx[name].bind(ctx) as (...a: unknown[]) => void;
        (ctx as unknown as Record<string, unknown>)[name] = (
          ...a: unknown[]
        ) => {
          seen.n += 1;
          original(...a);
        };
      }
      return seen;
    };
    const onPlot = count(plot as HTMLCanvasElement);
    const onHover = count(hover as HTMLCanvasElement);
    // Ten moves inside column 0 draw the hover layer once.
    for (let j = 0; j < 10; j += 1) moveTo(el, g.cx(0) + j / 10, g.cy(0) + j);
    const once = onHover.n;
    expect(once).toBeGreaterThan(0);
    moveTo(el, g.cx(0) - 1, g.cy(1));
    expect(onHover.n).toBe(once);
    // Across every column and set: the plot canvas is never drawn.
    for (let i = 0; i < 4; i += 1) moveTo(el, g.cx(i), g.cy(1));
    for (const s of ["A", "B", "C"]) {
      moveTo(el, Number(textOf(el, s).getAttribute("x")) - 4, g.cy(1));
    }
    el.dispatchEvent(new MouseEvent("mouseleave"));
    expect(onPlot.n).toBe(0);
  });

  it("fades the plot canvas itself on a background that paints nothing", () => {
    const { el } = mount({ ...light, background: "transparent" });
    const g = geometry(el);
    const plot = el.querySelector("canvas") as HTMLCanvasElement;
    moveTo(el, g.cx(1), g.cy(2));
    expect(plot.style.opacity).toBe("0.3");
    // The kept bar is drawn again over it at full strength.
    const hover = el.querySelectorAll("canvas")[1] as HTMLCanvasElement;
    const b = g.inBar(1);
    expect(far(px(hover, b.x, b.y), hex("#334455"))).toBeLessThan(3);
    expect(px(hover, b.x, b.y)[3]).toBe(255);
    el.dispatchEvent(new MouseEvent("mouseleave"));
    expect(plot.style.opacity).toBe("");
  });

  it("exports the plot with no hover", async () => {
    const { el, plot } = mount();
    const g = geometry(el);
    moveTo(el, g.cx(1), g.cy(2));
    expect(plot.exportSVG?.() ?? "").not.toContain("opacity=");
    const png = (await plot.exportPNG?.(1)) as Blob;
    const bitmap = await createImageBitmap(png);
    const c = document.createElement("canvas");
    c.width = bitmap.width;
    c.height = bitmap.height;
    const ctx = c.getContext("2d") as CanvasRenderingContext2D;
    ctx.drawImage(bitmap, 0, 0);
    const k = bitmap.width / 500;
    const b = g.inBar(0);
    const d = ctx.getImageData(
      Math.floor(b.x * k),
      Math.floor(b.y * k),
      1,
      1,
    ).data;
    expect(far([d[0], d[1], d[2]] as number[], hex("#334455"))).toBeLessThan(3);
  });
});
