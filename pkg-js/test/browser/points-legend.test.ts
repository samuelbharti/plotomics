import { afterEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import {
  type EmbeddingOptions,
  createEmbedding,
} from "../../src/components/embedding.js";
import {
  type SpatialOptions,
  createSpatial,
} from "../../src/components/spatial.js";
import {
  FADED_OPACITY,
  LINK_FADE,
  type PlotomicsInstance,
  createLinkPort,
} from "../../src/core/index.js";
import { groupCentres } from "../../src/core/legend-data.js";

// The embedding and the spatial map: group names on the plot, the shared
// legend and its emphasis, the reset of the view, and the camera.

// Count the centre computations; the real one still runs.
vi.mock("../../src/core/legend-data.js", { spy: true });

const poll = { timeout: 10_000, interval: 50 };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const frame = () => new Promise((r) => requestAnimationFrame(() => r(null)));

function container(width = 500, height = 400) {
  const el = document.createElement("div");
  el.style.cssText = `position:absolute;left:0;top:0;width:${width}px;height:${height}px;`;
  document.body.appendChild(el);
  return el;
}

let instances: PlotomicsInstance<unknown>[] = [];
afterEach(() => {
  for (const i of instances) i.destroy();
  instances = [];
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

/** A box relative to the widget `el`. */
function boxIn(el: HTMLElement, node: Element) {
  const a = el.getBoundingClientRect();
  const b = node.getBoundingClientRect();
  return {
    x0: b.left - a.left,
    y0: b.top - a.top,
    x1: b.right - a.left,
    y1: b.bottom - a.top,
  };
}

const entries = (el: HTMLElement) =>
  Array.from(el.querySelectorAll("[data-legend-key]")) as SVGGElement[];
const entry = (el: HTMLElement, key: string) =>
  el.querySelector(`[data-legend-key="${key}"]`) as SVGGElement;
const names = (el: HTMLElement) =>
  Array.from(el.querySelectorAll("[data-label-key]")) as SVGTextElement[];
/** The keys of the legend entries, or of the names, that are faded. */
const faded = (nodes: Element[], attr: string) =>
  nodes
    .filter((g) => g.getAttribute("opacity") === String(FADED_OPACITY))
    .map((g) => g.getAttribute(attr));

/**
 * The pixels of the canvas within 12 per channel of `hex`, and their
 * middle, in px from the top left corner of the widget. The canvas is
 * read as seen on a white page: a faded point is a paler colour.
 */
function colourPixels(el: HTMLElement, hex: string) {
  const canvas = el.querySelector("canvas") as HTMLCanvasElement;
  const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
  const ratio = canvas.width / canvas.clientWidth;
  const want = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
  const d = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  let n = 0;
  let sx = 0;
  let sy = 0;
  for (let i = 0; i < d.length; i += 4) {
    const near = [0, 1, 2].every(
      (k) => Math.abs(onWhite(d, i + k, i + 3) - (want[k] as number)) <= 12,
    );
    if (!near) continue;
    n += 1;
    sx += ((i / 4) % canvas.width) + 0.5;
    sy += Math.floor(i / 4 / canvas.width) + 0.5;
  }
  const c = boxIn(el, canvas);
  return {
    n,
    at: n ? { x: c.x0 + sx / n / ratio, y: c.y0 + sy / n / ratio } : null,
  };
}

/** Channel `k` of the pixel data `d`, with alpha at `a`, over white. */
function onWhite(d: Uint8ClampedArray, k: number, a: number): number {
  return 255 - ((255 - (d[k] as number)) * (d[a] as number)) / 255;
}

/** A mouse event of `type` on the canvas at (x, y) px in the widget. */
function mouse(el: HTMLElement, type: string, x: number, y: number) {
  const canvas = el.querySelector("canvas") as HTMLCanvasElement;
  const r = el.getBoundingClientRect();
  canvas.dispatchEvent(
    new MouseEvent(type, {
      clientX: r.left + x,
      clientY: r.top + y,
      bubbles: true,
      buttons: type === "mousedown" ? 1 : 0,
    }),
  );
}

/**
 * Count the uploads of textures with `floor` texels or more: the points
 * go to the graphics card in one. Returns the count so far and a stop.
 */
function countUploads(floor: number) {
  let n = 0;
  const undo: (() => void)[] = [];
  for (const ctx of [WebGLRenderingContext, WebGL2RenderingContext]) {
    const proto = ctx.prototype as unknown as {
      texImage2D: (...a: unknown[]) => void;
    };
    const was = proto.texImage2D;
    proto.texImage2D = function (this: unknown, ...a: unknown[]) {
      const w = a[3];
      const h = a[4];
      if (typeof w === "number" && typeof h === "number" && w * h >= floor) {
        n += 1;
      }
      return was.apply(this, a);
    };
    undo.push(() => {
      proto.texImage2D = was;
    });
  }
  return {
    count: () => n,
    stop: () => {
      for (const u of undo) u();
    },
  };
}
// ---------------------------------------------------------------------------
// The axes follow the camera wherever the plot moves it
// ---------------------------------------------------------------------------

/**
 * Points spread over [0, 10] x [0, 10] in blue, and one marker point in
 * red at (7, 6).
 */
function markerData() {
  const x: number[] = [];
  const y: number[] = [];
  const color: string[] = [];
  for (let i = 0; i <= 10; i += 1) {
    for (let j = 0; j <= 10; j += 1) {
      x.push(i);
      y.push(j);
      color.push("grid");
    }
  }
  x.push(7);
  y.push(6);
  color.push("marker");
  return { columns: { x, y, color } };
}

/** The middle of the red pixels of the canvas, in CSS px of the canvas. */
function redCentre(el: HTMLElement): [number, number] | null {
  const canvas = el.querySelector("canvas") as HTMLCanvasElement;
  const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
  const { width, height } = canvas;
  const d = ctx.getImageData(0, 0, width, height).data;
  let sx = 0;
  let sy = 0;
  let n = 0;
  for (let i = 0; i < d.length; i += 4) {
    const red =
      (d[i] as number) > 180 &&
      (d[i + 1] as number) < 90 &&
      (d[i + 2] as number) < 90;
    if (!red) continue;
    sx += (i / 4) % width;
    sy += Math.floor(i / 4 / width);
    n += 1;
  }
  if (!n) return null;
  const k = canvas.clientWidth / width;
  return [(sx / n + 0.5) * k, (sy / n + 0.5) * k];
}

/**
 * Where the axes put the data point (`vx`, `vy`), in CSS px of the canvas:
 * read from the first and last tick label on each axis.
 */
function axesPlace(el: HTMLElement, vx: number, vy: number) {
  const canvas = el.querySelector("canvas") as HTMLCanvasElement;
  const left = Number.parseFloat(canvas.style.left);
  const top = Number.parseFloat(canvas.style.top);
  const ticks = (anchor: string) =>
    Array.from(el.querySelectorAll("svg text"))
      .filter(
        (t) =>
          t.getAttribute("text-anchor") === anchor &&
          /^-?[\d.]+$/.test(t.textContent ?? ""),
      )
      .map((t) => ({
        v: Number(t.textContent),
        x: Number(t.getAttribute("x")),
        y: Number(t.getAttribute("y")),
      }));
  const xs = ticks("middle");
  const ys = ticks("end");
  if (xs.length < 2 || ys.length < 2) return null;
  const at = (list: { v: number; p: number }[], v: number): number => {
    const a = list[0] as { v: number; p: number };
    const b = list[list.length - 1] as { v: number; p: number };
    return a.p + ((v - a.v) / (b.v - a.v)) * (b.p - a.p);
  };
  // A y label's baseline sits a third of a label below its tick.
  const mid = Math.round(11 * 0.35);
  return [
    at(
      xs.map((t) => ({ v: t.v, p: t.x })),
      vx,
    ) - left,
    at(
      ys.map((t) => ({ v: t.v, p: t.y - mid })),
      vy,
    ) - top,
  ] as [number, number];
}

/** How far the red marker is from where the axes put it, in px. */
function axesMiss(el: HTMLElement): number {
  const seen = redCentre(el);
  const want = axesPlace(el, 7, 6);
  if (!seen || !want) return Number.POSITIVE_INFINITY;
  return Math.hypot(seen[0] - want[0], seen[1] - want[1]);
}

function zoomIn(el: HTMLElement) {
  const canvas = el.querySelector("canvas") as HTMLCanvasElement;
  const r = canvas.getBoundingClientRect();
  canvas.dispatchEvent(
    new WheelEvent("wheel", {
      deltaY: -400,
      clientX: r.left + r.width * 0.6,
      clientY: r.top + r.height * 0.45,
      bubbles: true,
      cancelable: true,
    }),
  );
}

describe("embedding axes after the camera moves", () => {
  const make = (el: HTMLElement) =>
    createEmbedding(el, {
      data: markerData(),
      options: {
        showAxes: true,
        pointSize: 9,
        pointScaleMode: "constant",
        opacity: 1,
        boundedView: false,
        categories: ["grid", "marker"],
        theme: { categorical: ["#3355ff", "#ff0000"] },
      },
    });

  it("puts the marker where the axes say after a zoom", async () => {
    const el = container(600, 420);
    instances.push(make(el));
    await expect.poll(() => axesMiss(el), poll).toBeLessThan(3);
    zoomIn(el);
    await wait(400);
    await expect.poll(() => axesMiss(el), poll).toBeLessThan(3);
  });

  it("keeps the axes on the points through a resize away from home", async () => {
    const el = container(600, 420);
    const inst = make(el);
    instances.push(inst);
    await expect.poll(() => axesMiss(el), poll).toBeLessThan(3);
    zoomIn(el);
    await wait(400);
    el.style.height = "300px";
    inst.resize(600, 300);
    await wait(500);
    expect(axesMiss(el)).toBeLessThan(3);
  });

  it("keeps the axes on the points through a new padding away from home", async () => {
    const el = container(600, 420);
    const inst = make(el);
    instances.push(inst);
    await expect.poll(() => axesMiss(el), poll).toBeLessThan(3);
    zoomIn(el);
    await wait(400);
    inst.setOptions({ theme: { padding: { top: 60, bottom: 30 } } });
    await wait(500);
    expect(axesMiss(el)).toBeLessThan(3);
  });

  it("keeps the axes on the points when the legend leaves, away from home", async () => {
    const el = container(600, 420);
    const inst = make(el);
    instances.push(inst);
    await expect.poll(() => axesMiss(el), poll).toBeLessThan(3);
    zoomIn(el);
    await wait(400);
    inst.setOptions({ showLegend: false });
    await wait(500);
    expect(axesMiss(el)).toBeLessThan(3);
  });
});

// ---------------------------------------------------------------------------
// The legend of the clusters and their names on the plot
// ---------------------------------------------------------------------------

const RED = "#ff0000";
const GREEN = "#00aa00";
const BLUE = "#0000ff";

/** A 5 x 5 grid of points round each centre, one cluster per centre. */
function clusterData(centres: Record<string, [number, number]>, step = 0.3) {
  const x: number[] = [];
  const y: number[] = [];
  const color: string[] = [];
  for (const [name, [cx, cy]] of Object.entries(centres)) {
    for (let i = -2; i <= 2; i += 1) {
      for (let j = -2; j <= 2; j += 1) {
        x.push(cx + i * step);
        y.push(cy + j * step);
        color.push(name);
      }
    }
  }
  return { columns: { x, y, color } };
}

const threeClusters = () => clusterData({ A: [0, 0], B: [10, 0], C: [5, 8] });

function makeClusters(
  el: HTMLElement,
  options: Partial<EmbeddingOptions> = {},
  data = threeClusters(),
) {
  const inst = createEmbedding(el, {
    data,
    options: {
      pointSize: 8,
      pointScaleMode: "constant",
      opacity: 1,
      categories: ["A", "B", "C"],
      theme: { categorical: [RED, GREEN, BLUE] },
      ...options,
    },
  });
  instances.push(inst);
  return inst;
}

describe("embedding legend", () => {
  it("lists the clusters right of the points by default", async () => {
    const el = container(600, 400);
    makeClusters(el);
    await expect.poll(() => entries(el).length, poll).toBe(3);
    const canvas = boxIn(el, el.querySelector("canvas") as Element);
    expect(entries(el).map((g) => g.getAttribute("data-legend-key"))).toEqual([
      "A",
      "B",
      "C",
    ]);
    for (const g of entries(el)) {
      expect(boxIn(el, g).x0).toBeGreaterThanOrEqual(canvas.x1);
    }
    const fills = entries(el).map((g) =>
      g.querySelector("circle")?.getAttribute("fill")?.toLowerCase(),
    );
    expect(fills).toEqual([RED, GREEN, BLUE]);
  });

  it("puts the legend above or below the points, or nowhere", async () => {
    const top = container(600, 400);
    makeClusters(top, { legendPosition: "top" });
    await expect.poll(() => entries(top).length, poll).toBe(3);
    const c1 = boxIn(top, top.querySelector("canvas") as Element);
    for (const g of entries(top)) {
      expect(boxIn(top, g).y1).toBeLessThanOrEqual(c1.y0);
    }

    const bottom = container(600, 400);
    makeClusters(bottom, { legendPosition: "bottom" });
    await expect.poll(() => entries(bottom).length, poll).toBe(3);
    const c2 = boxIn(bottom, bottom.querySelector("canvas") as Element);
    for (const g of entries(bottom)) {
      expect(boxIn(bottom, g).y0).toBeGreaterThanOrEqual(c2.y1);
      expect(boxIn(bottom, g).y1).toBeLessThanOrEqual(400);
    }

    const none = container(600, 400);
    makeClusters(none, { legendPosition: "none" });
    // With no legend the plot area takes the whole width.
    await expect
      .poll(() => boxIn(none, none.querySelector("canvas") as Element).x1, poll)
      .toBe(590);
    expect(entries(none)).toHaveLength(0);
  });

  it("names each cluster at its centre with the legend on the data", async () => {
    const el = container(600, 400);
    makeClusters(el, { legendPosition: "data" });
    await expect.poll(() => names(el).length, poll).toBe(3);
    expect(entries(el)).toHaveLength(0);
    // The plot area takes the whole width, as with no legend.
    expect(boxIn(el, el.querySelector("canvas") as Element).x1).toBe(590);
    for (const [key, hex] of [
      ["A", RED],
      ["B", GREEN],
      ["C", BLUE],
    ] as const) {
      const at = await vi.waitFor(() => {
        const p = colourPixels(el, hex).at;
        if (!p) throw new Error("no points drawn yet");
        return p;
      }, poll);
      const name = el.querySelector(`[data-label-key="${key}"]`) as Element;
      expect(name.textContent).toBe(key);
      const b = boxIn(el, name);
      expect(Math.abs((b.x0 + b.x1) / 2 - at.x)).toBeLessThan(3);
      expect(Math.abs((b.y0 + b.y1) / 2 - at.y)).toBeLessThan(4);
      // A halo in the background colour keeps the name readable.
      expect(name.getAttribute("stroke")).toBe("#ffffff");
      expect(name.getAttribute("paint-order")).toBe("stroke");
    }
  });

  it("keeps the names from overlapping, and leaves out a small cluster's", async () => {
    // Two clusters with centres closer than a name is wide, and one point
    // of a third cluster: under 0.2 percent of the points.
    const data = clusterData({ A: [0, 0], B: [0.4, 0.1], C: [10, 10] });
    const big: string[] = data.columns.color;
    for (let k = 0; k < 600; k += 1) {
      data.columns.x.push(10 + (k % 25) * 0.05);
      data.columns.y.push(10 + Math.floor(k / 25) * 0.05);
      big.push("C");
    }
    data.columns.x.push(5);
    data.columns.y.push(5);
    big.push("tiny");
    const el = container(600, 400);
    makeClusters(el, { legendPosition: "data", categories: null }, data);
    await expect.poll(() => names(el).length, poll).toBeGreaterThanOrEqual(2);
    const keys = names(el).map((t) => t.getAttribute("data-label-key"));
    expect(keys).toContain("C");
    expect(keys).not.toContain("tiny");
    const boxes = names(el).map((t) => boxIn(el, t));
    for (let i = 0; i < boxes.length; i += 1) {
      for (let j = i + 1; j < boxes.length; j += 1) {
        const a = boxes[i] as ReturnType<typeof boxIn>;
        const b = boxes[j] as ReturnType<typeof boxIn>;
        const overlap =
          a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
        expect(overlap).toBe(false);
      }
    }
  });

  it("moves the names with a zoom and works out the centres once", async () => {
    const centres = vi.mocked(groupCentres);
    centres.mockClear();
    const el = container(600, 400);
    makeClusters(el, { legendPosition: "data" });
    await expect.poll(() => names(el).length, poll).toBe(3);
    await wait(200);
    expect(centres).toHaveBeenCalledTimes(1);
    const before = names(el).map((t) => t.getAttribute("x"));
    const canvas = el.querySelector("canvas") as HTMLCanvasElement;
    const r = canvas.getBoundingClientRect();
    canvas.dispatchEvent(
      new WheelEvent("wheel", {
        deltaY: -100,
        clientX: r.left + r.width * 0.5,
        clientY: r.top + r.height * 0.5,
        bubbles: true,
        cancelable: true,
      }),
    );
    await expect
      .poll(() => names(el).map((t) => t.getAttribute("x")), poll)
      .not.toEqual(before);
    await wait(300);
    expect(centres).toHaveBeenCalledTimes(1);
  });

  it("fades the other clusters while a legend entry is hovered", async () => {
    const el = container(600, 400);
    makeClusters(el);
    await expect
      .poll(() => colourPixels(el, GREEN).n, poll)
      .toBeGreaterThan(20);
    await userEvent.hover(entry(el, "A"));
    expect(faded(entries(el), "data-legend-key")).toEqual(["B", "C"]);
    await expect.poll(() => colourPixels(el, GREEN).n, poll).toBe(0);
    expect(colourPixels(el, BLUE).n).toBe(0);
    expect(colourPixels(el, RED).n).toBeGreaterThan(20);
    // Straight on to the next entry: the emphasis moves to B.
    await userEvent.hover(entry(el, "B"));
    expect(faded(entries(el), "data-legend-key")).toEqual(["A", "C"]);
    await expect.poll(() => colourPixels(el, RED).n, poll).toBe(0);
    expect(colourPixels(el, GREEN).n).toBeGreaterThan(20);
    await userEvent.unhover(entry(el, "B"));
    expect(faded(entries(el), "data-legend-key")).toEqual([]);
    await expect
      .poll(() => colourPixels(el, GREEN).n, poll)
      .toBeGreaterThan(20);
  });

  it("fades the other clusters, and their names, while a point is hovered", async () => {
    const el = container(600, 400);
    makeClusters(el, { legendPosition: "data" });
    await expect.poll(() => colourPixels(el, RED).n, poll).toBeGreaterThan(20);
    const a = colourPixels(el, RED).at as { x: number; y: number };
    const b = colourPixels(el, GREEN).at as { x: number; y: number };
    mouse(el, "mousemove", a.x, a.y);
    await expect
      .poll(() => faded(names(el), "data-label-key"), poll)
      .toEqual(["B", "C"]);
    await expect.poll(() => colourPixels(el, GREEN).n, poll).toBe(0);
    // Off the points, between two clusters, the emphasis goes.
    mouse(el, "mousemove", (a.x + b.x) / 2, (a.y + b.y) / 2);
    await expect
      .poll(() => faded(names(el), "data-label-key"), poll)
      .toEqual([]);
  });

  it("pins a cluster on a click, and clears it on a second click, on empty space or with new data", async () => {
    const el = container(600, 400);
    const inst = makeClusters(el);
    await expect.poll(() => colourPixels(el, BLUE).n, poll).toBeGreaterThan(20);
    const a = colourPixels(el, RED).at as { x: number; y: number };
    const b = colourPixels(el, BLUE).at as { x: number; y: number };
    const legendFaded = () => faded(entries(el), "data-legend-key");
    await userEvent.click(entry(el, "A"));
    await userEvent.unhover(entry(el, "A"));
    expect(legendFaded()).toEqual(["B", "C"]);
    await userEvent.click(entry(el, "A"));
    await userEvent.unhover(entry(el, "A"));
    expect(legendFaded()).toEqual([]);

    // A click on empty space clears a pin.
    await userEvent.click(entry(el, "B"));
    await userEvent.unhover(entry(el, "B"));
    expect(legendFaded()).toEqual(["A", "C"]);
    const gap = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    mouse(el, "mousedown", gap.x, gap.y);
    mouse(el, "mouseup", gap.x, gap.y);
    mouse(el, "click", gap.x, gap.y);
    await expect.poll(legendFaded, poll).toEqual([]);
    // The scatterplot answers a click on empty space a moment later.
    await wait(400);

    // New data clears a pin.
    await userEvent.click(entry(el, "C"));
    await userEvent.unhover(entry(el, "C"));
    expect(legendFaded()).toEqual(["A", "B"]);
    inst.setData(threeClusters());
    await expect.poll(legendFaded, poll).toEqual([]);
  });

  it("fades the clusters without sending the points to the graphics card again", async () => {
    const el = container(600, 400);
    makeClusters(el);
    await expect
      .poll(() => colourPixels(el, GREEN).n, poll)
      .toBeGreaterThan(20);
    await wait(200);
    const uploads = countUploads(75);
    try {
      await userEvent.hover(entry(el, "A"));
      await expect.poll(() => colourPixels(el, GREEN).n, poll).toBe(0);
      await userEvent.unhover(entry(el, "A"));
      await expect
        .poll(() => colourPixels(el, GREEN).n, poll)
        .toBeGreaterThan(20);
      expect(uploads.count()).toBe(0);
    } finally {
      uploads.stop();
    }
  });

  it("multiplies the fade of a link selection with the fade of an emphasis", async () => {
    // A in the left half and B in the right; the points of the top half
    // are selected through the link group.
    const x: number[] = [];
    const y: number[] = [];
    const color: string[] = [];
    for (const [name, x0] of [
      ["A", 0],
      ["B", 10],
    ] as const) {
      for (const y0 of [0, 10]) {
        for (let i = 0; i < 3; i += 1) {
          for (let j = 0; j < 3; j += 1) {
            x.push(x0 + i);
            y.push(y0 + j);
            color.push(name);
          }
        }
      }
    }
    const group = `points-legend-${Math.random().toString(36).slice(2)}`;
    const el = container(600, 400);
    makeClusters(
      el,
      {
        categories: ["A", "B"],
        theme: { categorical: [RED, BLUE] },
        pointSize: 10,
        linkGroup: group,
      },
      { columns: { x, y, color } },
    );
    await expect.poll(() => colourPixels(el, RED).n, poll).toBeGreaterThan(20);
    const port = createLinkPort({ receive() {} });
    port.join(group);
    port.send({
      channel: "select",
      keys: y.flatMap((v, i) => (v >= 10 ? [String(i)] : [])),
    });

    // The strongest colour in each quarter of the canvas: 1 for a point
    // drawn in full, 0 for none.
    const strength = () => {
      const canvas = el.querySelector("canvas") as HTMLCanvasElement;
      const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
      const { width, height } = canvas;
      const d = ctx.getImageData(0, 0, width, height).data;
      const low = [255, 255, 255, 255];
      for (let i = 0; i < d.length; i += 4) {
        const p = i / 4;
        const q =
          (p % width < width / 2 ? 0 : 1) +
          (Math.floor(p / width) < height / 2 ? 0 : 2);
        const v = Math.min(
          onWhite(d, i, i + 3),
          onWhite(d, i + 1, i + 3),
          onWhite(d, i + 2, i + 3),
        );
        if (v < (low[q] as number)) low[q] = v;
      }
      // Top left, top right, bottom left, bottom right.
      return low.map((v) => 1 - v / 255);
    };
    const near = (got: number[], want: number[]) =>
      got.every((v, i) => Math.abs(v - (want[i] as number)) < 0.06);

    // The selection alone: the top half in full, the bottom half faded.
    await expect
      .poll(() => near(strength(), [1, 1, LINK_FADE, LINK_FADE]), poll)
      .toBe(true);
    // With B emphasized, A takes FADED_OPACITY too: on its own where it
    // is selected and times LINK_FADE where it is not.
    await userEvent.hover(entry(el, "B"));
    await expect
      .poll(
        () =>
          near(strength(), [
            FADED_OPACITY,
            1,
            FADED_OPACITY * LINK_FADE,
            LINK_FADE,
          ]),
        poll,
      )
      .toBe(true);
    await userEvent.unhover(entry(el, "B"));
    port.leave();
  });
});

// ---------------------------------------------------------------------------
// The reset of the view and a new padding
// ---------------------------------------------------------------------------

describe("embedding view reset", () => {
  const make = (el: HTMLElement) => {
    const inst = createEmbedding(el, {
      data: markerData(),
      options: {
        pointSize: 9,
        pointScaleMode: "constant",
        opacity: 1,
        boundedView: false,
        categories: ["grid", "marker"],
        theme: { categorical: ["#3355ff", "#ff0000"] },
      },
    });
    instances.push(inst);
    return inst;
  };
  const gap = (a: number[] | null, b: number[] | null) =>
    a && b
      ? Math.hypot(
          (a[0] as number) - (b[0] as number),
          (a[1] as number) - (b[1] as number),
        )
      : Number.POSITIVE_INFINITY;

  it("moves back home over a few frames", async () => {
    const el = container(600, 420);
    const inst = make(el);
    await expect.poll(() => redCentre(el), poll).not.toBeNull();
    await wait(200);
    const home = redCentre(el);
    zoomIn(el);
    await wait(500);
    const away = redCentre(el);
    expect(gap(home, away)).toBeGreaterThan(20);
    inst.resetView();
    // The marker passes through places between the two on its way.
    const seen: ([number, number] | null)[] = [];
    for (let i = 0; i < 40; i += 1) {
      await frame();
      seen.push(redCentre(el));
    }
    const between = seen.filter((p) => gap(p, home) > 3 && gap(p, away) > 3);
    // A slow machine can draw the reset in two or three frames, so one place
    // between the ends is the proof of motion. A jump shows none.
    expect(between.length).toBeGreaterThan(0);
    await expect.poll(() => gap(redCentre(el), home), poll).toBeLessThan(1);
  });

  it("jumps home when the page asks for less motion", async () => {
    const media = window.matchMedia.bind(window);
    vi.spyOn(window, "matchMedia").mockImplementation((q: string) =>
      q.includes("prefers-reduced-motion")
        ? ({ matches: true, media: q } as MediaQueryList)
        : media(q),
    );
    const el = container(600, 420);
    const inst = make(el);
    await expect.poll(() => redCentre(el), poll).not.toBeNull();
    await wait(200);
    const home = redCentre(el);
    zoomIn(el);
    await wait(500);
    inst.resetView();
    await frame();
    await frame();
    expect(gap(redCentre(el), home)).toBeLessThan(1);
  });
});

describe("embedding padding", () => {
  it("takes a new padding without sending the points to the graphics card again", async () => {
    const el = container(600, 400);
    const inst = makeClusters(el);
    await expect.poll(() => colourPixels(el, RED).n, poll).toBeGreaterThan(20);
    await wait(300);
    const canvas = el.querySelector("canvas") as HTMLCanvasElement;
    const wide = canvas.clientWidth;
    const uploads = countUploads(75);
    try {
      inst.setOptions({ theme: { padding: 40 } });
      await expect.poll(() => canvas.clientWidth, poll).toBe(wide - 60);
      await wait(300);
      expect(uploads.count()).toBe(0);
      // The points are still there, in their colours.
      expect(colourPixels(el, RED).n).toBeGreaterThan(20);
    } finally {
      uploads.stop();
    }
  });
});

// ---------------------------------------------------------------------------
// The spatial map: its legend, the names on the tissue and the emphasis
// ---------------------------------------------------------------------------

/**
 * Spots on a 12 x 8 grid over a 120 x 80 image: level A on the left four
 * columns, B on the middle four and C on the right four.
 */
function tissueSpots() {
  const x: number[] = [];
  const y: number[] = [];
  const color: string[] = [];
  for (let i = 0; i < 12; i += 1) {
    for (let j = 0; j < 8; j += 1) {
      x.push(5 + i * 10);
      y.push(5 + j * 10);
      color.push(["A", "B", "C"][Math.floor(i / 4)] as string);
    }
  }
  return {
    columns: { x, y, color },
    meta: { imgWidth: 120, imgHeight: 80, spotDiameter: 6 },
  };
}

function makeSpatial(
  el: HTMLElement,
  options: Partial<SpatialOptions> = {},
  data: ReturnType<typeof tissueSpots> = tissueSpots(),
) {
  const inst = createSpatial(el, {
    data,
    options: {
      showImage: false,
      spotOpacity: 1,
      theme: { categorical: [RED, GREEN, BLUE] },
      ...options,
    },
  });
  instances.push(inst);
  return inst;
}

/** The box of the canvas pixels that are not white, in the widget. */
function inkBox(el: HTMLElement) {
  const canvas = el.querySelector("canvas") as HTMLCanvasElement;
  const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
  const ratio = canvas.width / canvas.clientWidth;
  const d = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  let x0 = Number.POSITIVE_INFINITY;
  let y0 = Number.POSITIVE_INFINITY;
  let x1 = Number.NEGATIVE_INFINITY;
  let y1 = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < d.length; i += 4) {
    const white = [0, 1, 2].every((k) => onWhite(d, i + k, i + 3) > 250);
    if (white) continue;
    const p = i / 4;
    const x = (p % canvas.width) / ratio;
    const y = Math.floor(p / canvas.width) / ratio;
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x + 1 / ratio);
    y1 = Math.max(y1, y + 1 / ratio);
  }
  const c = boxIn(el, canvas);
  return { x0: c.x0 + x0, y0: c.y0 + y0, x1: c.x0 + x1, y1: c.y0 + y1 };
}

describe("spatial legend", () => {
  it("lists the levels right of the tissue by default, and above, below or nowhere", () => {
    const right = container(600, 400);
    makeSpatial(right);
    expect(
      entries(right).map((g) => g.getAttribute("data-legend-key")),
    ).toEqual(["A", "B", "C"]);
    const spots = inkBox(right);
    for (const g of entries(right)) {
      expect(boxIn(right, g).x0).toBeGreaterThanOrEqual(spots.x1);
    }
    const fills = entries(right).map((g) =>
      g.querySelector("circle")?.getAttribute("fill")?.toLowerCase(),
    );
    expect(fills).toEqual([RED, GREEN, BLUE]);

    const top = container(600, 400);
    makeSpatial(top, { legendPosition: "top" });
    const below = inkBox(top).y0;
    expect(entries(top)).toHaveLength(3);
    for (const g of entries(top)) {
      expect(boxIn(top, g).y1).toBeLessThanOrEqual(below);
    }

    const bottom = container(600, 400);
    makeSpatial(bottom, { legendPosition: "bottom" });
    const above = inkBox(bottom).y1;
    expect(entries(bottom)).toHaveLength(3);
    for (const g of entries(bottom)) {
      expect(boxIn(bottom, g).y0).toBeGreaterThanOrEqual(above);
      expect(boxIn(bottom, g).y1).toBeLessThanOrEqual(400);
    }

    const none = container(600, 400);
    makeSpatial(none, { legendPosition: "none" });
    expect(entries(none)).toHaveLength(0);
    expect(none.querySelectorAll("svg text")).toHaveLength(0);
  });

  it("names each level on the tissue at the centre of its spots", () => {
    const el = container(600, 400);
    makeSpatial(el, { legendPosition: "data" });
    expect(entries(el)).toHaveLength(0);
    expect(names(el).map((t) => t.textContent)).toEqual(["A", "B", "C"]);
    for (const [key, hex] of [
      ["A", RED],
      ["B", GREEN],
      ["C", BLUE],
    ] as const) {
      const at = colourPixels(el, hex).at as { x: number; y: number };
      const name = el.querySelector(`[data-label-key="${key}"]`) as Element;
      const b = boxIn(el, name);
      expect(Math.abs((b.x0 + b.x1) / 2 - at.x)).toBeLessThan(3);
      expect(Math.abs((b.y0 + b.y1) / 2 - at.y)).toBeLessThan(4);
      expect(name.getAttribute("stroke")).toBe("#ffffff");
      expect(name.getAttribute("paint-order")).toBe("stroke");
    }
  });

  it("fades the other levels while a legend entry or a spot is hovered", async () => {
    const el = container(600, 400);
    makeSpatial(el);
    expect(colourPixels(el, GREEN).n).toBeGreaterThan(20);
    await userEvent.hover(entry(el, "A"));
    expect(faded(entries(el), "data-legend-key")).toEqual(["B", "C"]);
    expect(colourPixels(el, GREEN).n).toBe(0);
    expect(colourPixels(el, BLUE).n).toBe(0);
    expect(colourPixels(el, RED).n).toBeGreaterThan(20);
    await userEvent.unhover(entry(el, "A"));
    expect(faded(entries(el), "data-legend-key")).toEqual([]);
    expect(colourPixels(el, GREEN).n).toBeGreaterThan(20);

    // A spot of C emphasizes C; off the spots it goes. The middles of the
    // spots of A and of C lie 80 units from each other, and the spot at
    // (95, 35) is 5 units left of and above the middle of C.
    const a = colourPixels(el, RED).at as { x: number; y: number };
    const c = colourPixels(el, BLUE).at as { x: number; y: number };
    const unit = (c.x - a.x) / 80;
    mouse(el, "mousemove", c.x - 5 * unit, c.y - 5 * unit);
    expect(faded(entries(el), "data-legend-key")).toEqual(["A", "B"]);
    expect(colourPixels(el, RED).n).toBe(0);
    mouse(el, "mousemove", 3, 3);
    expect(faded(entries(el), "data-legend-key")).toEqual([]);
  });

  it("pins a level on a click, and clears it on a click on no spot or with new data", async () => {
    const el = container(600, 400);
    const inst = makeSpatial(el);
    const legendFaded = () => faded(entries(el), "data-legend-key");
    await userEvent.click(entry(el, "B"));
    await userEvent.unhover(entry(el, "B"));
    expect(legendFaded()).toEqual(["A", "C"]);
    // The click on the entry selects no spot.
    expect(inst.selectedIndices).toEqual([]);
    await userEvent.click(entry(el, "B"));
    await userEvent.unhover(entry(el, "B"));
    expect(legendFaded()).toEqual([]);

    await userEvent.click(entry(el, "C"));
    await userEvent.unhover(entry(el, "C"));
    mouse(el, "mousedown", 3, 3);
    window.dispatchEvent(
      new MouseEvent("mouseup", {
        clientX: el.getBoundingClientRect().left + 3,
        clientY: el.getBoundingClientRect().top + 3,
        bubbles: true,
      }),
    );
    expect(legendFaded()).toEqual([]);

    await userEvent.click(entry(el, "A"));
    await userEvent.unhover(entry(el, "A"));
    expect(legendFaded()).toEqual(["B", "C"]);
    inst.setData(tissueSpots());
    expect(legendFaded()).toEqual([]);
  });

  it("multiplies the fade of a link selection with the fade of an emphasis", async () => {
    // A on the left half and B on the right; the spots of the top half
    // are selected through the link group.
    const x: number[] = [];
    const y: number[] = [];
    const color: string[] = [];
    for (let i = 0; i < 8; i += 1) {
      for (let j = 0; j < 8; j += 1) {
        x.push(5 + i * 10);
        y.push(5 + j * 10);
        color.push(i < 4 ? "A" : "B");
      }
    }
    const group = `points-legend-${Math.random().toString(36).slice(2)}`;
    // The 80 x 80 image fills the height of the 600 x 400 widget, from
    // 100 px in.
    const left = 100;
    const el = container(600, 400);
    makeSpatial(
      el,
      {
        linkGroup: group,
        legendPosition: "none",
        theme: { categorical: [RED, BLUE], padding: 0 },
      },
      {
        columns: { x, y, color },
        meta: { imgWidth: 80, imgHeight: 80, spotDiameter: 6 },
      },
    );
    const port = createLinkPort({ receive() {} });
    port.join(group);
    port.send({
      channel: "select",
      keys: y.flatMap((v, i) => (v < 40 ? [String(i)] : [])),
    });
    // The strongest colour in each quarter of the 400 x 400 tissue.
    const strength = () => {
      const canvas = el.querySelector("canvas") as HTMLCanvasElement;
      const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
      const ratio = canvas.width / canvas.clientWidth;
      const d = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      const low = [255, 255, 255, 255];
      for (let i = 0; i < d.length; i += 4) {
        const px = ((i / 4) % canvas.width) / ratio - left;
        const py = Math.floor(i / 4 / canvas.width) / ratio;
        if (px < 0 || px >= 400) continue;
        const q = (px < 200 ? 0 : 1) + (py < 200 ? 0 : 2);
        const v = Math.min(
          onWhite(d, i, i + 3),
          onWhite(d, i + 1, i + 3),
          onWhite(d, i + 2, i + 3),
        );
        if (v < (low[q] as number)) low[q] = v;
      }
      return low.map((v) => 1 - v / 255);
    };
    const near = (got: number[], want: number[]) =>
      got.every((v, i) => Math.abs(v - (want[i] as number)) < 0.06);
    await expect
      .poll(() => near(strength(), [1, 1, LINK_FADE, LINK_FADE]), poll)
      .toBe(true);
    // A spot of B, on the right half at the bottom, emphasizes B.
    mouse(el, "mousemove", left + 300 + 25, 375);
    expect(
      near(strength(), [
        FADED_OPACITY,
        1,
        FADED_OPACITY * LINK_FADE,
        LINK_FADE,
      ]),
    ).toBe(true);
    port.leave();
  });

  it("takes a new padding as a resize, with the spots in their colours", () => {
    const el = container(600, 400);
    const inst = makeSpatial(el);
    const canvas = el.querySelector("canvas") as HTMLCanvasElement;
    const wide = canvas.clientWidth;
    inst.setOptions({ theme: { padding: 40 } });
    expect(canvas.clientWidth).toBe(wide - 60);
    expect(colourPixels(el, RED).n).toBeGreaterThan(20);
    expect(entries(el)).toHaveLength(3);
  });
});
