import { afterEach, describe, expect, it, vi } from "vitest";
import clonesFile from "../../../docs/data/aml1-clones.json";
import {
  type Aml1Clones,
  aml1Drivers,
  aml1Fishplot,
  fishplotScale,
} from "../../dev/real-data.js";
import {
  type FishplotOptions,
  createFishplot,
} from "../../src/components/fishplot.js";
import {
  FADED_OPACITY,
  type PlotomicsData,
  type PlotomicsInstance,
} from "../../src/core/index.js";

// The fish plot on real data: the five clones of AML1, a relapsed acute
// myeloid leukaemia, in its primary tumour and its relapse, as clonevol
// infers them; and 60 clones at 40 time points built from them.

const aml1 = clonesFile as unknown as Aml1Clones;

let instances: PlotomicsInstance<unknown>[] = [];
afterEach(() => {
  for (const i of instances) i.destroy();
  instances = [];
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

function container(width = 800, height = 480) {
  const el = document.createElement("div");
  el.style.cssText = `width:${width}px;height:${height}px;`;
  document.body.appendChild(el);
  return el;
}

function draw(
  el: HTMLElement,
  options: Partial<FishplotOptions> = {},
  plot = aml1Fishplot(aml1),
): PlotomicsInstance<FishplotOptions> {
  const fish = createFishplot(el, {
    data: plot.data,
    options: { ...plot.options, ...options },
  });
  instances.push(fish as PlotomicsInstance<unknown>);
  return fish;
}

/** The tooltip, the first div of the element. */
function tipText(el: HTMLElement): string {
  const tip = Array.from(el.children).find((c) => c.tagName === "DIV");
  return (tip as HTMLElement | undefined)?.style.opacity === "0"
    ? ""
    : (tip?.textContent ?? "");
}

/** Move the pointer to `x`, `y` in the element, over `target`. */
function move(el: HTMLElement, x: number, y: number, target: Element = el) {
  const r = el.getBoundingClientRect();
  target.dispatchEvent(
    new MouseEvent("mousemove", {
      clientX: r.left + x,
      clientY: r.top + y,
      bubbles: true,
    }),
  );
}

function click(el: HTMLElement, x: number, y: number, target: Element = el) {
  const r = el.getBoundingClientRect();
  target.dispatchEvent(
    new MouseEvent("click", {
      clientX: r.left + x,
      clientY: r.top + y,
      bubbles: true,
    }),
  );
}

/** The time point marks, in px of the element: x of each, and the top and bottom. */
function marks(el: HTMLElement) {
  const box = el.getBoundingClientRect();
  const lines = Array.from(
    el.querySelectorAll("[data-fish-axis] line[stroke-dasharray]"),
  );
  return lines.map((l) => {
    const r = l.getBoundingClientRect();
    return {
      x: r.left - box.left,
      top: r.top - box.top,
      bottom: r.bottom - box.top,
    };
  });
}

/** The opacity of the tree node of each clone, by id. */
function treeOpacity(el: HTMLElement): Record<string, string> {
  const out: Record<string, string> = {};
  for (const g of el.querySelectorAll("[data-fish-tree] [data-clone]")) {
    out[g.getAttribute("data-clone") as string] =
      g.getAttribute("opacity") ?? "1";
  }
  return out;
}

function legendOpacity(el: HTMLElement): Record<string, string> {
  const out: Record<string, string> = {};
  for (const g of el.querySelectorAll("[data-legend-key]")) {
    out[g.getAttribute("data-legend-key") as string] =
      g.getAttribute("opacity") ?? "1";
  }
  return out;
}

/** The colour of the canvas at `x`, `y` in px of the element, as hex. */
function pixel(el: HTMLElement, x: number, y: number): string {
  const canvas = el.querySelector("canvas") as HTMLCanvasElement;
  const box = el.getBoundingClientRect();
  const c = canvas.getBoundingClientRect();
  const k = canvas.width / c.width;
  const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
  const d = ctx.getImageData(
    Math.round((x - (c.left - box.left)) * k),
    Math.round((y - (c.top - box.top)) * k),
    1,
    1,
  ).data;
  return `#${[d[0], d[1], d[2]].map((v) => (v as number).toString(16).padStart(2, "0")).join("")}`;
}

interface Box {
  what: string;
  left: number;
  right: number;
  top: number;
  bottom: number;
}

const boxOf = (what: string, r: DOMRect): Box => ({
  what,
  left: r.left,
  right: r.right,
  top: r.top,
  bottom: r.bottom,
});

const hit = (a: Box, b: Box) =>
  a.left < b.right - 0.5 &&
  b.left < a.right - 0.5 &&
  a.top < b.bottom - 0.5 &&
  b.top < a.bottom - 0.5;

/**
 * What runs into what: two texts, a text and a tree node, a tree label and
 * a tree edge across, and any text or node outside the element.
 */
function overlaps(el: HTMLElement): string[] {
  const out: string[] = [];
  const frame = el.getBoundingClientRect();
  const texts = Array.from(el.querySelectorAll("svg text"))
    .filter((t) => (t.textContent ?? "").length > 0)
    .map((t) => boxOf(`text "${t.textContent}"`, t.getBoundingClientRect()));
  const nodes = Array.from(
    el.querySelectorAll("[data-fish-tree] [data-clone] circle:first-child"),
  ).map((c) =>
    boxOf(
      `node ${c.parentElement?.getAttribute("data-clone")}`,
      c.getBoundingClientRect(),
    ),
  );
  for (const b of [...texts, ...nodes]) {
    if (
      b.left < frame.left - 0.5 ||
      b.right > frame.right + 0.5 ||
      b.top < frame.top - 0.5 ||
      b.bottom > frame.bottom + 0.5
    ) {
      out.push(`${b.what} outside`);
    }
  }
  for (let i = 0; i < texts.length; i += 1) {
    const a = texts[i] as Box;
    for (let j = i + 1; j < texts.length; j += 1) {
      const b = texts[j] as Box;
      if (hit(a, b)) out.push(`${a.what} and ${b.what}`);
    }
    for (const n of nodes) if (hit(a, n)) out.push(`${a.what} and ${n.what}`);
  }
  // The edges that run across between levels of the tree.
  const svg = el.querySelector("[data-fish-tree]")?.closest("svg");
  const s = svg?.getBoundingClientRect();
  const labels = Array.from(
    el.querySelectorAll("[data-fish-tree] [data-clone] text"),
  ).map((t) => boxOf(`label "${t.textContent}"`, t.getBoundingClientRect()));
  for (const path of el.querySelectorAll("[data-fish-tree] path")) {
    const m = /M([\d.]+) [\d.]+V([\d.]+)H([\d.]+)/.exec(
      path.getAttribute("d") ?? "",
    );
    if (!m || !s) continue;
    const [x1, y, x2] = [Number(m[1]), Number(m[2]), Number(m[3])];
    const edge = boxOf("edge", new DOMRect(0, 0, 0, 0));
    edge.left = s.left + Math.min(x1, x2);
    edge.right = s.left + Math.max(x1, x2) + 0.6;
    edge.top = s.top + y - 0.6;
    edge.bottom = s.top + y + 0.6;
    for (const l of labels) if (hit(l, edge)) out.push(`${l.what} and an edge`);
  }
  return out;
}

describe("fishplot of AML1", () => {
  it("draws the clones with a legend, a tree and the time points", () => {
    const el = container();
    draw(el);
    expect(
      Array.from(el.querySelectorAll("[data-legend-key]")).map((g) =>
        g.getAttribute("data-legend-key"),
      ),
    ).toEqual(["1", "2", "3", "4", "5"]);
    expect(Object.keys(treeOpacity(el))).toEqual(["1", "2", "3", "4", "5"]);
    expect(
      Array.from(el.querySelectorAll("[data-time]")).map((t) => t.textContent),
    ).toEqual(["primary", "relapse"]);
    expect(el.querySelector("[data-time-title]")?.textContent).toBe("sample");
    expect(el.querySelector("[data-tree-title]")?.textContent).toBe(
      "clone tree",
    );
    // Four edges, each from a parent down to its child.
    expect(el.querySelectorAll("[data-fish-tree] path")).toHaveLength(4);
    // The shapes take the colours clonevol gave the clones: clone 5 fills
    // the middle at the relapse, clone 2 the upper half at the primary.
    const [p, r] = marks(el);
    if (!p || !r) throw new Error("no time point marks");
    const h = p.bottom - p.top;
    expect(pixel(el, r.x - 4, p.top + h / 2)).toBe("#ff99ff");
    expect(pixel(el, p.x + 3, p.top + 0.3 * h)).toBe("#a6cee3");
    expect(overlaps(el)).toEqual([]);
  });

  it("names a clone, its parent and its fractions under the pointer", () => {
    const el = container();
    draw(el);
    const [p, r] = marks(el);
    if (!p || !r) throw new Error("no time point marks");
    const h = p.bottom - p.top;
    move(el, p.x + 3, p.top + 0.3 * h);
    const tip = tipText(el);
    expect(tip).toContain("2");
    expect(tip).toContain("parent: 1");
    expect(tip).toContain("primary: 51.92%");
    expect(tip).toContain("relapse: 0%");
    move(el, r.x - 4, p.top + h / 2);
    expect(tipText(el)).toContain("relapse: 93%");
    expect(tipText(el)).toContain("parent: 4");
    // The founding clone.
    move(el, p.x + 3, p.top + 0.5);
    expect(tipText(el)).toContain("founding clone");
    // Off the shapes: no tooltip.
    move(el, 2, 2);
    expect(tipText(el)).toBe("");
  });

  it("picks out a clone and its descendants from the shapes, the tree and the legend", () => {
    const el = container();
    draw(el);
    const faded = String(FADED_OPACITY);
    const [p] = marks(el);
    if (!p) throw new Error("no time point marks");
    const h = p.bottom - p.top;
    const before = pixel(el, p.x + 3, p.top + 0.3 * h);
    // Clone 3 in the tree: 3, 4 and 5 stay, 1 and 2 fade.
    const node = el.querySelector(
      '[data-fish-tree] [data-clone="3"] circle:last-child',
    ) as SVGCircleElement;
    const nb = node.getBoundingClientRect();
    const eb = el.getBoundingClientRect();
    move(
      el,
      nb.left + nb.width / 2 - eb.left,
      nb.top + nb.height / 2 - eb.top,
      node,
    );
    expect(treeOpacity(el)).toEqual({
      "1": faded,
      "2": faded,
      "3": "1",
      "4": "1",
      "5": "1",
    });
    expect(legendOpacity(el)).toEqual({
      "1": faded,
      "2": faded,
      "3": "1",
      "4": faded,
      "5": faded,
    });
    expect(tipText(el)).toContain("parent: 1");
    // Clone 2 fades on the canvas too.
    expect(pixel(el, p.x + 3, p.top + 0.3 * h)).not.toBe(before);
    // A click keeps it; a move off the plot does not clear it.
    click(el, 0, 0, node);
    move(el, 2, 2);
    expect(treeOpacity(el)["2"]).toBe(faded);
    // A click on empty space clears it.
    click(el, 2, 2);
    expect(Object.values(treeOpacity(el))).toEqual(["1", "1", "1", "1", "1"]);
    // The legend entry of clone 4: 4 and 5 stay.
    const entry = el.querySelector('[data-legend-key="4"]') as Element;
    entry.dispatchEvent(new MouseEvent("mouseenter"));
    expect(treeOpacity(el)).toEqual({
      "1": faded,
      "2": faded,
      "3": faded,
      "4": "1",
      "5": "1",
    });
    entry.dispatchEvent(new MouseEvent("mouseleave"));
    expect(Object.values(treeOpacity(el))).toEqual(["1", "1", "1", "1", "1"]);
  });

  it("shows the driver genes of a clone after its id in the tree and in the tooltip", () => {
    const notesOf = (el: HTMLElement) => {
      const out: Record<string, string> = {};
      for (const t of el.querySelectorAll("[data-clone-note]")) {
        const id = t.parentElement?.getAttribute("data-clone") as string;
        out[id] = t.textContent ?? "";
      }
      return out;
    };
    const idsOf = (el: HTMLElement) =>
      Array.from(
        el.querySelectorAll("[data-fish-tree] [data-clone] text:first-of-type"),
      ).map((t) => t.textContent);
    // The genes come from the driver column of the AML1 variants.
    expect(aml1Drivers(aml1)).toEqual([
      "SMC3, PTPRT",
      null,
      null,
      null,
      "MYO18B, ETV6",
    ]);
    const genes: Record<string, string> = {
      "1": "SMC3, PTPRT",
      "5": "MYO18B, ETV6",
    };
    // The default fonts, and Verdana, as wide as the fonts of a Linux
    // browser.
    for (const [w, h, fontFamily] of [
      [900, 560, undefined],
      [900, 560, "Verdana"],
      [640, 480, undefined],
      [640, 480, "Verdana"],
    ] as const) {
      const el = container(w, h);
      const fish = draw(el, fontFamily ? { theme: { fontFamily } } : {});
      const notes = notesOf(el);
      // Whole on a wide plot; on a narrower one cut short with an
      // ellipsis where the room ends.
      if (w === 900) expect(notes).toEqual(genes);
      expect(Object.keys(notes)).toEqual(["1", "5"]);
      for (const [id, text] of Object.entries(notes)) {
        const whole = genes[id] as string;
        const cut =
          text.endsWith("\u2026") && whole.startsWith(text.slice(0, -1));
        expect(text === whole || cut, `${id}: ${text}`).toBe(true);
      }
      // Every clone keeps its id, and each annotation follows its id
      // inside the plot.
      expect(idsOf(el)).toEqual(["1", "2", "3", "4", "5"]);
      const frame = el.getBoundingClientRect();
      for (const t of el.querySelectorAll("[data-clone-note]")) {
        const id = t.parentElement?.querySelector("text") as SVGTextElement;
        const a = id.getBoundingClientRect();
        const b = t.getBoundingClientRect();
        expect(b.left).toBeGreaterThan(a.right);
        expect(Math.abs(b.top - a.top)).toBeLessThan(1);
        expect(b.right).toBeLessThanOrEqual(frame.right + 0.5);
      }
      expect(overlaps(el)).toEqual([]);
      fish.destroy();
      instances = instances.filter((i) => i !== fish);
      el.remove();
    }
    // The tooltip of clone 5, from the tree.
    const el = container();
    const fish = draw(el);
    const node = el.querySelector(
      '[data-fish-tree] [data-clone="5"] circle:last-child',
    ) as SVGCircleElement;
    const nb = node.getBoundingClientRect();
    const eb = el.getBoundingClientRect();
    move(
      el,
      nb.left + nb.width / 2 - eb.left,
      nb.top + nb.height / 2 - eb.top,
      node,
    );
    expect(tipText(el)).toContain("MYO18B, ETV6");
    // A text longer than the room before the next node of its level is cut
    // short in the tree, and the tooltip shows all of it.
    const plot = aml1Fishplot(aml1);
    const all = aml1Drivers(aml1).filter(Boolean).join(", ");
    fish.setData({
      ...plot.data,
      columns: {
        ...plot.data.columns,
        annotation: ["", all, "", "", ""],
      },
    });
    const cut = notesOf(el)["2"] ?? "";
    expect(cut.endsWith("\u2026")).toBe(true);
    expect(all.startsWith(cut.slice(0, -1))).toBe(true);
    expect(overlaps(el)).toEqual([]);
    const two = el.querySelector(
      '[data-fish-tree] [data-clone="2"] circle:last-child',
    ) as SVGCircleElement;
    const tb = two.getBoundingClientRect();
    move(
      el,
      tb.left + tb.width / 2 - eb.left,
      tb.top + tb.height / 2 - eb.top,
      two,
    );
    expect(tipText(el)).toContain(all);
    // New data with no annotations draws none.
    const { annotation: _, ...bare } = plot.data.columns;
    fish.setData({ ...plot.data, columns: bare });
    expect(notesOf(el)).toEqual({});
  });

  it("keeps its text clear of other text at every font size, width and legend place", () => {
    const sizes = [12, 14, 16, 20];
    const places = ["right", "top", "bottom", "none"] as const;
    const found: string[] = [];
    for (const [w, h] of [
      [400, 300],
      [640, 480],
      [900, 560],
    ] as const) {
      for (const fontSize of sizes) {
        for (const legendPosition of places) {
          for (const showTree of [true, false]) {
            const el = container(w, h);
            const fish = draw(el, {
              theme: { fontSize },
              legendPosition,
              showTree,
            });
            for (const o of overlaps(el)) {
              found.push(`${w}x${h} font ${fontSize} ${legendPosition}: ${o}`);
            }
            fish.destroy();
            instances = instances.filter((i) => i !== fish);
            el.remove();
          }
        }
      }
    }
    expect(found).toEqual([]);
  });

  it("follows new options and new data", () => {
    const el = container();
    const fish = draw(el);
    fish.setOptions({ showTree: false, legendPosition: "none" });
    expect(el.querySelector("[data-fish-tree]")).toBeNull();
    expect(el.querySelector("[data-legend-key]")).toBeNull();
    // The shapes take the width the tree and the legend left.
    const [, r] = marks(el);
    expect(r?.x ?? 0).toBeGreaterThan(700);
    fish.setOptions({
      showTree: true,
      legendPosition: "right",
      shape: "polygon",
      padLeft: 0,
    });
    const [p] = marks(el);
    expect(p?.x ?? 99).toBeLessThan(12);
    // A clone picked out that the new data lacks is let go.
    const legend = el.querySelector('[data-legend-key="5"]') as Element;
    legend.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(treeOpacity(el)["1"]).toBe(String(FADED_OPACITY));
    const plot = aml1Fishplot(aml1);
    const columns = plot.data.columns;
    fish.setData({
      columns: {
        clone: (columns.clone as string[]).slice(0, 4),
        parent: (columns.parent as string[]).slice(0, 4),
        fraction: (columns.fraction as number[]).slice(0, 8),
      },
      meta: plot.data.meta,
    });
    expect(Object.values(treeOpacity(el))).toEqual(["1", "1", "1", "1"]);
  });

  it("warns about children that do not fit and draws them scaled down", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const el = container();
    const plot = aml1Fishplot(aml1);
    const fraction = [...(plot.data.columns.fraction as number[])];
    fraction[7] = 98; // clone 4 at the relapse, over clone 3's 96.725
    draw(
      el,
      {},
      {
        ...plot,
        data: { ...plot.data, columns: { ...plot.data.columns, fraction } },
      },
    );
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toContain(
      'at relapse the children of clone "3" add up to 98, more than its 96.725',
    );
    expect(el.querySelectorAll("[data-fish-tree] [data-clone]")).toHaveLength(
      5,
    );
    // A tree with no founding clone draws nothing, and says why.
    const el2 = container();
    const broken: PlotomicsData = {
      columns: { ...plot.data.columns, parent: ["2", "1", "1", "3", "4"] },
      meta: plot.data.meta,
    };
    draw(el2, {}, { ...plot, data: broken });
    expect(String(warn.mock.calls[1]?.[0])).toContain(
      "no clone is the founding clone",
    );
    expect(el2.querySelector("[data-fish-tree]")).toBeNull();
  });

  it("exports SVG and PNG with the shapes, the tree and the legend", async () => {
    const el = container();
    const fish = draw(el);
    const svg = fish.exportSVG?.() ?? "";
    expect(svg).toContain("<image");
    expect(svg).toContain("clone tree");
    expect(svg).toContain("relapse");
    expect(svg).toContain("Clonal evolution of a relapsed leukaemia");
    const png = (await fish.exportPNG?.(2)) as Blob;
    const bitmap = await createImageBitmap(png);
    expect(bitmap.width).toBe(1600);
    expect(bitmap.height).toBe(960);
  });
});

describe("fishplot scale test", () => {
  it("draws 60 clones at 40 time points and answers the pointer quickly", () => {
    const plot = fishplotScale(aml1);
    expect(plot.data.columns.clone).toHaveLength(60);
    expect(plot.data.meta?.times).toHaveLength(40);
    for (const fontSize of [12, 16]) {
      const el = container(1000, 640);
      const t0 = performance.now();
      draw(el, { theme: { fontSize } }, plot);
      const made = performance.now() - t0;
      expect(overlaps(el)).toEqual([]);
      const [p] = marks(el);
      const all = marks(el);
      const last = all[all.length - 1];
      if (!p || !last) throw new Error("no time point marks");
      const h = p.bottom - p.top;
      const moves = 50;
      const t1 = performance.now();
      let named = 0;
      for (let k = 0; k < moves; k += 1) {
        const x = p.x + ((last.x - p.x) * (k + 0.5)) / moves;
        move(el, x, p.top + (((k * 7) % 50) / 50) * h);
        if (tipText(el)) named += 1;
      }
      const hover = (performance.now() - t1) / moves;
      const labels = el.querySelectorAll("[data-time]").length;
      const notes = el.querySelectorAll("[data-clone-note]").length;
      console.log(
        `fishplot scale, font ${fontSize}: made in ${made.toFixed(0)} ms, ` +
          `${hover.toFixed(2)} ms a move, ${named} of ${moves} moves named a clone, ` +
          `${labels} time labels, ${notes} annotations in the tree`,
      );
      expect(notes).toBeGreaterThan(0);
      expect(named).toBeGreaterThan(moves * 0.8);
      expect(hover).toBeLessThan(16);
      expect(labels).toBeGreaterThan(4);
      // A dashed mark at each labelled time point, and a tick at all 40.
      expect(el.querySelectorAll("[data-time-mark]")).toHaveLength(labels);
      expect(
        el.querySelectorAll("[data-fish-axis] line:not([stroke-dasharray])"),
      ).toHaveLength(40);
    }
  });
});
