import Sigma from "sigma";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createEmbedding } from "../../src/components/embedding.js";
import { createNetwork } from "../../src/components/network.js";
import { createVolcano } from "../../src/components/volcano.js";
import type { PlotomicsInstance } from "../../src/core/index.js";
import { canvasPNG, drawnPixels, markBox } from "./helpers.js";

// The volcano, the embedding and the network as a Shiny app or a notebook
// updates them: new data or options with the same values keep the view the
// user zoomed to. Also the volcano's selection and its chosen labels, and
// no turning (Alt and a drag) of a plot that draws axes.

const poll = { timeout: 10_000, interval: 50 };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const frame = () => new Promise((r) => requestAnimationFrame(() => r(null)));
async function frames(n: number) {
  for (let i = 0; i < n; i += 1) await frame();
}

let instances: PlotomicsInstance<unknown>[] = [];
afterEach(() => {
  for (const i of instances) i.destroy();
  instances = [];
  document.body.replaceChildren();
});

function container(width = 640, height = 480) {
  const el = document.createElement("div");
  el.style.cssText = `width:${width}px;height:${height}px;`;
  document.body.appendChild(el);
  return el;
}

/** Deterministic values spread over [lo, hi]. */
function spread(n: number, lo: number, hi: number, seed: number) {
  let s = seed;
  return Array.from({ length: n }, () => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return lo + (s / 2147483648) * (hi - lo);
  });
}

function centre(target: Element) {
  const r = target.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

/** `times` wheel steps on `target` at its centre. */
function wheel(target: Element, deltaY: number, times = 1) {
  const c = centre(target);
  for (let i = 0; i < times; i += 1) {
    target.dispatchEvent(
      new WheelEvent("wheel", {
        deltaY,
        clientX: c.x,
        clientY: c.y,
        bubbles: true,
        cancelable: true,
      }),
    );
  }
}

/** Wait for the overlay to follow the camera. */
async function settle() {
  await frames(4);
  await wait(150);
  await frames(2);
}

interface View {
  x: [number, number];
  y: [number, number];
}

/** Numeric tick labels with `anchor`, as [value, place along the axis]. */
function tickLabels(el: HTMLElement, anchor: "middle" | "end") {
  return (Array.from(el.querySelectorAll("svg text")) as SVGTextElement[])
    .filter(
      (t) =>
        t.getAttribute("text-anchor") === anchor &&
        /^-?[\d.]+(e[+-]\d+)?$/.test(t.textContent ?? ""),
    )
    .map((t) => {
      const size = Number(t.getAttribute("font-size"));
      // A y label's baseline sits 0.35 of its size below its tick.
      const at =
        anchor === "middle"
          ? Number(t.getAttribute("x"))
          : Number(t.getAttribute("y")) - Math.round(size * 0.35);
      return [Number(t.textContent), at] as const;
    });
}

/** The data range the plot area of a scatter plot shows, from its ticks. */
function scatterView(el: HTMLElement): View {
  const canvas = el.querySelector("canvas") as HTMLCanvasElement;
  const left = Number.parseFloat(canvas.style.left);
  const top = Number.parseFloat(canvas.style.top);
  const w = Number.parseFloat(canvas.style.width);
  const h = Number.parseFloat(canvas.style.height);
  const range = (
    ticks: (readonly [number, number])[],
    start: number,
    size: number,
  ): [number, number] => {
    if (ticks.length < 2) return [Number.NaN, Number.NaN];
    const [v0, p0] = ticks[0] as readonly [number, number];
    const [v1, p1] = ticks[ticks.length - 1] as readonly [number, number];
    const perUnit = (p1 - p0) / (v1 - v0);
    const a = v0 + (start - p0) / perUnit;
    const b = v0 + (start + size - p0) / perUnit;
    return a < b ? [a, b] : [b, a];
  };
  return {
    x: range(tickLabels(el, "middle"), left, w),
    y: range(tickLabels(el, "end"), top, h),
  };
}

const span = (r: [number, number]) => r[1] - r[0];

/** Whether two views agree to `tol` of the range of `home`. */
function sameView(a: View, b: View, home: View, tol = 1e-6): boolean {
  return (["x", "y"] as const).every(
    (k) =>
      Math.abs(a[k][0] - b[k][0]) <= tol * span(home[k]) &&
      Math.abs(a[k][1] - b[k][1]) <= tol * span(home[k]),
  );
}

/** Wait until the plot in `el` has drawn `min` pixels of points. */
async function drawn(el: HTMLElement, min = 100) {
  await expect
    .poll(async () => {
      const png = await canvasPNG(el);
      return png ? drawnPixels(png) : 0;
    }, poll)
    .toBeGreaterThan(min);
  await wait(300);
  await frames(2);
}

function volcanoData(scale = 1) {
  const x = spread(2000, -4, 4, 1).map((v) => v * scale);
  const y = spread(2000, 0, 20, 2);
  return { columns: { x, y, label: x.map((_, i) => `G${i}`) } };
}

function embeddingData(scale = 1) {
  return {
    columns: {
      x: spread(800, -8, 12, 3).map((v) => v * scale),
      y: spread(800, -6, 9, 4),
    },
  };
}

const SCATTERS = [
  {
    name: "volcano",
    data: volcanoData,
    make: (el: HTMLElement) =>
      createVolcano(el, {
        data: volcanoData(),
        options: { labelTopN: 5 },
      }),
    options: { labelTopN: 5 },
  },
  {
    name: "embedding",
    data: embeddingData,
    make: (el: HTMLElement) =>
      createEmbedding(el, {
        data: embeddingData(),
        options: { showAxes: true, showLegend: false },
      }),
    options: { showAxes: true, showLegend: false },
  },
] as const;

describe.each(SCATTERS)("$name drawn again with the same values", (c) => {
  it("keeps the zoomed view, and fits data with a new extent", async () => {
    const el = container();
    const plot = c.make(el) as PlotomicsInstance<unknown>;
    instances.push(plot);
    await drawn(el);
    const canvas = el.querySelector("canvas") as HTMLCanvasElement;
    const home = scatterView(el);
    wheel(canvas, -120, 3);
    await settle();
    const zoomed = scatterView(el);
    expect(span(zoomed.x)).toBeLessThan(0.9 * span(home.x));

    // A Shiny render sends the data and the options again, as new objects,
    // with a new function to report the selection.
    plot.setData(c.data());
    plot.setOptions({ ...c.options, onSelect: () => {} });
    await settle();
    await wait(300);
    // Before the fix the view went back to all of the data.
    expect(sameView(scatterView(el), zoomed, home, 1e-3)).toBe(true);

    // Data with another extent is fitted.
    plot.setData(c.data(3));
    await expect
      .poll(() => span(scatterView(el).x), poll)
      .toBeGreaterThan(2 * span(home.x));
  });
});

describe("embedding with axes", () => {
  it("does not turn with Alt and a drag, also when the view is free", async () => {
    const el = container(600, 400);
    // A flat line of points, with equal units on both axes.
    const x = spread(600, -10, 10, 5);
    const y = spread(600, -0.2, 0.2, 6);
    const plot = createEmbedding(el, {
      data: { columns: { x, y } },
      options: {
        showAxes: true,
        showLegend: false,
        aspect: "equal",
        boundedView: false,
      },
    });
    instances.push(plot);
    await drawn(el);
    const flat = await markBox((await canvasPNG(el)) as Blob);
    expect(flat && flat.bottom - flat.top).toBeLessThan(0.2);

    // Alt held, drag a quarter turn about the centre.
    const canvas = el.querySelector("canvas") as HTMLCanvasElement;
    const c = centre(canvas);
    const opts = (x: number, y: number, buttons: number) => ({
      clientX: x,
      clientY: y,
      bubbles: true,
      buttons,
      altKey: true,
    });
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Alt", altKey: true }),
    );
    window.dispatchEvent(new MouseEvent("mousemove", opts(c.x + 120, c.y, 0)));
    await frames(2);
    canvas.dispatchEvent(new MouseEvent("mousedown", opts(c.x + 120, c.y, 1)));
    await frames(1);
    for (let k = 1; k <= 8; k += 1) {
      const a = (k / 8) * (Math.PI / 2);
      window.dispatchEvent(
        new MouseEvent(
          "mousemove",
          opts(c.x + 120 * Math.cos(a), c.y - 120 * Math.sin(a), 1),
        ),
      );
      await frames(2);
    }
    window.dispatchEvent(new MouseEvent("mouseup", opts(c.x, c.y - 120, 0)));
    window.dispatchEvent(new KeyboardEvent("keyup", { key: "Alt" }));
    await settle();
    // Before the fix the line turned with the drag, under axes that did not.
    const after = await markBox((await canvasPNG(el)) as Blob);
    expect(after && after.bottom - after.top).toBeLessThan(0.2);
  });
});

/** Lasso the middle of the canvas with Shift held. */
async function lasso(canvas: HTMLCanvasElement) {
  const r = canvas.getBoundingClientRect();
  const at = (fx: number, fy: number) => ({
    clientX: r.left + fx * r.width,
    clientY: r.top + fy * r.height,
    bubbles: true,
    buttons: 1,
    shiftKey: true,
  });
  canvas.dispatchEvent(new MouseEvent("mousedown", at(0.3, 0.3)));
  for (const [fx, fy] of [
    [0.7, 0.3],
    [0.7, 0.7],
    [0.3, 0.7],
    [0.3, 0.31],
  ] as const) {
    for (let s = 1; s <= 10; s += 1) {
      window.dispatchEvent(new MouseEvent("mousemove", at(fx, fy)));
      await wait(5);
    }
  }
  window.dispatchEvent(
    new MouseEvent("mouseup", { ...at(0.3, 0.31), buttons: 0 }),
  );
}

describe("volcano selection and chosen labels", () => {
  it("reports the rows a lasso selects, and none after a double-click", async () => {
    const el = container();
    const seen: number[][] = [];
    const data = volcanoData();
    const plot = createVolcano(el, {
      data,
      options: { labelTopN: 0, onSelect: (rows) => seen.push(rows) },
    });
    instances.push(plot);
    await drawn(el);
    const canvas = el.querySelector("canvas") as HTMLCanvasElement;
    await lasso(canvas);
    await expect
      .poll(() => plot.selectedIndices.length, poll)
      .toBeGreaterThan(10);
    const rows = seen[seen.length - 1] as number[];
    expect(rows).toEqual(plot.selectedIndices);
    // Rows of the data: each one lies in the middle of the x range.
    for (const i of rows) {
      expect(Math.abs(data.columns.x[i] as number)).toBeLessThan(2);
    }
    const c = centre(canvas);
    canvas.dispatchEvent(
      new MouseEvent("dblclick", { bubbles: true, clientX: c.x, clientY: c.y }),
    );
    await expect.poll(() => plot.selectedIndices, poll).toEqual([]);
    expect(seen[seen.length - 1]).toEqual([]);
  });

  it("labels the chosen genes whatever their statistics", async () => {
    const el = container();
    const data = {
      columns: {
        x: [0.1, -0.2, 3, -3, 0.05],
        y: [0.2, 0.1, 8, 7, 0.05],
        label: ["GAPDH", "ACTB", "MYC", "TP53", "NONE"],
      },
    };
    const plot = createVolcano(el, {
      data,
      options: { labelTopN: 0, selectLabels: ["GAPDH", "ACTB", "absent"] },
    });
    instances.push(plot);
    await drawn(el, 20);
    const texts = () =>
      Array.from(el.querySelectorAll("svg text")).map((t) => t.textContent);
    await expect.poll(texts, poll).toContain("GAPDH");
    expect(texts()).toContain("ACTB");
    // labelTopN 0 labels no other gene.
    expect(texts()).not.toContain("MYC");
    plot.setOptions({ selectLabels: null, labelTopN: 1 });
    await expect.poll(texts, poll).toContain("MYC");
    expect(texts()).toContain("TP53");
    expect(texts()).not.toContain("GAPDH");
  });
});

// ---------------------------------------------------------------------------
// The network: the view is read from sigma's camera.
// ---------------------------------------------------------------------------

const renderers = new Map<Element, Sigma>();
const proto = Sigma.prototype as unknown as {
  render: (...args: unknown[]) => unknown;
};
const realRender = proto.render;

/** The sigma renderer the network in `el` draws with now. */
function rendererOf(el: HTMLElement): Sigma {
  const mouse = el.querySelector("canvas.sigma-mouse") as HTMLElement;
  const r = renderers.get(mouse.parentElement as HTMLElement);
  if (!r) throw new Error("no renderer drew in the plot");
  return r;
}

const GENES = ["TP53", "MDM2", "CDKN1A", "BRCA1", "ATM", "CHEK2", "ARF"];

function networkData(groups: string[]) {
  return {
    columns: {
      id: GENES,
      source: ["TP53", "TP53", "MDM2", "BRCA1", "ATM", "ARF"],
      target: ["MDM2", "CDKN1A", "ARF", "ATM", "CHEK2", "TP53"],
    },
    meta: { nodeGroup: GENES.map((_, i) => groups[i % groups.length]) },
  };
}

describe("network updated with the same layout", () => {
  beforeAll(() => {
    proto.render = function (this: Sigma, ...args: unknown[]) {
      renderers.set(this.getContainer(), this);
      return realRender.apply(this, args);
    };
  });
  afterAll(() => {
    proto.render = realRender;
  });

  it("keeps the zoom and the places of the nodes", async () => {
    const el = container();
    const plot = createNetwork(el, {
      data: networkData(["a", "b"]),
      options: { iterations: 100 },
    });
    instances.push(plot);
    await wait(300);
    await frames(2);
    const mouse = el.querySelector("canvas.sigma-mouse") as HTMLElement;
    for (let i = 0; i < 3; i += 1) {
      wheel(mouse, -200);
      await wait(280);
    }
    await wait(200);
    const zoomed = rendererOf(el).getCamera().getState();
    expect(zoomed.ratio).toBeLessThan(0.9);
    const places = () => {
      const g = rendererOf(el).getGraph();
      return GENES.map((n) => [
        g.getNodeAttribute(n, "x") as number,
        g.getNodeAttribute(n, "y") as number,
      ]);
    };
    const before = places();

    // New options and new groups that move no node: a restyle.
    plot.setOptions({ labelThreshold: 2, palette: ["#e41a1c", "#377eb8"] });
    plot.setData(networkData(["c", "d", "e"]));
    plot.setOptions({ labelThreshold: 2, palette: ["#e41a1c", "#377eb8"] });
    await wait(300);
    await frames(2);
    const state = rendererOf(el).getCamera().getState();
    // Before the fix each call built the graph again and went home.
    expect(state.ratio).toBeCloseTo(zoomed.ratio, 6);
    expect(state.x).toBeCloseTo(zoomed.x, 6);
    expect(state.y).toBeCloseTo(zoomed.y, 6);
    expect(places()).toEqual(before);
    expect(
      Array.from(el.querySelectorAll("svg text")).map((t) => t.textContent),
    ).toContain("e");
  });
});
