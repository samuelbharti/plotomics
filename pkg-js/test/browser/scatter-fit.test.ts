import { afterEach, describe, expect, it } from "vitest";
import { createEmbedding } from "../../src/components/embedding.js";
import { createVolcano } from "../../src/components/volcano.js";
import type { PlotomicsInstance } from "../../src/core/index.js";
import { type MarkBox, canvasPNG, drawnPixels, markBox } from "./helpers.js";

// The volcano and the embedding draw with regl-scatterplot. These tests check
// that the first view shows all the data across the plot area, that the axes
// state the range the points are drawn at, and what a resize, an option
// change and a quick second update do.

/** Deterministic values spread evenly over [lo, hi]. */
function spread(n: number, lo: number, hi: number, seed: number) {
  let s = seed;
  return Float64Array.from({ length: n }, () => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return lo + (s / 2147483648) * (hi - lo);
  });
}

function container(width: number, height: number) {
  const el = document.createElement("div");
  el.style.cssText = `width:${width}px;height:${height}px;`;
  document.body.appendChild(el);
  return el;
}

/** The numbers on each axis. x labels are centred, y labels right-aligned. */
function ticks(el: HTMLElement): { x: number[]; y: number[] } {
  const read = (anchor: string) =>
    Array.from(el.querySelectorAll(`svg text[text-anchor="${anchor}"]`))
      .map((t) => Number(t.textContent))
      .filter((v) => Number.isFinite(v));
  return { x: read("middle"), y: read("end") };
}

const span = (values: number[]) => Math.max(...values) - Math.min(...values);

/** Where the points sit on the canvas (the PNG export adds the axes). */
async function box(el: HTMLElement) {
  const png = await canvasPNG(el);
  return png ? markBox(png) : null;
}

// With 4% padding on each side, the data starts 3.7% in from each edge. The
// inner bounds catch points that spill past the edges, which would also make
// the box reach from edge to edge.
const fillsPlotArea = (b: MarkBox | null) =>
  b !== null &&
  b.left > 0.01 &&
  b.left < 0.06 &&
  b.right > 0.94 &&
  b.right < 0.99 &&
  b.top > 0.01 &&
  b.top < 0.06 &&
  b.bottom > 0.94 &&
  b.bottom < 0.99;

const poll = { timeout: 10_000, interval: 100 };

/** Zoom in at the centre of the plot with the mouse wheel. */
function zoomIn(el: HTMLElement) {
  const canvas = el.querySelector("canvas") as HTMLCanvasElement;
  const r = canvas.getBoundingClientRect();
  for (let i = 0; i < 5; i += 1) {
    canvas.dispatchEvent(
      new WheelEvent("wheel", {
        deltaY: -120,
        clientX: r.left + r.width / 2,
        clientY: r.top + r.height / 2,
        bubbles: true,
        cancelable: true,
      }),
    );
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Run `fn`, and hold back the timers it starts, as a busy page delays them.
 * Returns a function that starts them.
 */
function holdTimers(fn: () => void): () => void {
  const start = window.setTimeout;
  const held: Parameters<typeof window.setTimeout>[] = [];
  window.setTimeout = ((...args: Parameters<typeof window.setTimeout>) => {
    held.push(args);
    return 0;
  }) as typeof window.setTimeout;
  try {
    fn();
  } finally {
    window.setTimeout = start;
  }
  return () => {
    for (const args of held) start(...args);
  };
}

interface HeldFrames {
  /** Run the frame callbacks held so far, now, as one frame. */
  frame(): void;
  /** Hand the held callbacks to the browser, and let frames run again. */
  resume(): void;
}

/**
 * Hold back animation frames, as a busy page does while its timers still
 * run. Resolves once the frame asked for before the call has run, which
 * asks for the next one here.
 */
async function holdFrames(): Promise<HeldFrames> {
  const request = window.requestAnimationFrame;
  let held: FrameRequestCallback[] = [];
  window.requestAnimationFrame = (callback) => {
    held.push(callback);
    return 0;
  };
  await new Promise<void>((resolve) => request.call(window, () => resolve()));
  return {
    frame() {
      const now = performance.now();
      const callbacks = held;
      held = [];
      for (const callback of callbacks) callback(now);
    },
    resume() {
      window.requestAnimationFrame = request;
      for (const callback of held) request.call(window, callback);
      held = [];
    },
  };
}

// The camera applies a zoom on the next frame, and regl-scatterplot reports
// the new view on a timer after that frame. On a busy page, frames and
// timers wait their turn, so the refit that follows a resize (120 ms after
// it) can start before the camera applies a zoom made as the resize
// settles, or run between the frame that applies it and the report. Each
// case zooms in its own way, with frames held from the resize on.
const busyZooms: [string, (frames: HeldFrames, el: HTMLElement) => unknown][] =
  [
    [
      "made before the refit after a resize, and applied after it starts",
      async (_frames, el) => {
        zoomIn(el);
        await sleep(300);
      },
    ],
    [
      "made while the refit after a resize runs",
      async (_frames, el) => {
        await sleep(300);
        zoomIn(el);
      },
    ],
    [
      "applied before the refit after a resize, and reported after it",
      async (frames, el) => {
        // A frame applies the new size first. The camera reads its size
        // then, and a zoom before that would centre on the wrong point.
        frames.frame();
        zoomIn(el);
        const report = holdTimers(() => frames.frame());
        await sleep(300);
        report();
      },
    ],
  ];

/**
 * Resize `plot` to 500 x 500 px and zoom in, in the way `zoom` does, with
 * frames held from the resize on.
 */
async function resizeAndZoom(
  el: HTMLElement,
  plot: PlotomicsInstance<unknown>,
  zoom: (frames: HeldFrames, el: HTMLElement) => unknown,
) {
  const frames = await holdFrames();
  try {
    el.style.cssText = "width:500px;height:500px;";
    plot.resize(500, 500);
    await zoom(frames, el);
  } finally {
    frames.resume();
  }
}

const N = 2000;
let instances: PlotomicsInstance<unknown>[] = [];

afterEach(() => {
  for (const instance of instances) instance.destroy();
  instances = [];
  document.body.replaceChildren();
});

describe("scatter components frame their data", () => {
  it("volcano: shows every point and labels the axes with the data range", async () => {
    const el = container(800, 400);
    const volcano = createVolcano(el, {
      data: { columns: { x: spread(N, -4, 4, 1), y: spread(N, 0, 20, 2) } },
      options: { labelTopN: 0, showThresholdLines: false },
    });
    instances.push(volcano);

    await expect.poll(() => box(el), poll).toSatisfy(fillsPlotArea);
    expect(ticks(el).x).toContain(-4);
    expect(ticks(el).x).toContain(4);
    expect(ticks(el).y).toContain(20);
  });

  it("volcano: an option change keeps the zoomed view", async () => {
    const el = container(800, 400);
    const volcano = createVolcano(el, {
      data: { columns: { x: spread(N, -4, 4, 1), y: spread(N, 0, 20, 2) } },
      options: { labelTopN: 0 },
    });
    instances.push(volcano);
    await expect.poll(() => box(el), poll).toSatisfy(fillsPlotArea);

    zoomIn(el);
    await expect
      .poll(() => ticks(el).x, poll)
      .toSatisfy((x: number[]) => x.length > 0 && !x.includes(-4));
    const zoomed = ticks(el);

    volcano.setOptions({ fcThreshold: 2 });
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(ticks(el)).toEqual(zoomed);
  });

  it("embedding: frames data far from the origin, in wide and tall boxes", async () => {
    // UMAP-like coordinates, nowhere near [-1, 1].
    const columns = { x: spread(N, 5, 15, 3), y: spread(N, -20, -10, 4) };
    for (const [width, height] of [
      [800, 400],
      [400, 700],
    ] as const) {
      const el = container(width, height);
      const embedding = createEmbedding(el, {
        data: { columns },
        options: { showAxes: true },
      });
      instances.push(embedding);

      await expect.poll(() => box(el), poll).toSatisfy(fillsPlotArea);
      expect(ticks(el).x).toContain(6);
      expect(ticks(el).x).toContain(14);
      expect(ticks(el).y).toContain(-20);
      expect(ticks(el).y).toContain(-10);
    }
  });

  it("embedding with aspect 'equal': one data unit is as wide as it is tall", async () => {
    const el = container(600, 600);
    const embedding = createEmbedding(el, {
      data: { columns: { x: spread(N, 0, 20, 5), y: spread(N, 0, 10, 6) } },
      options: { showAxes: true, aspect: "equal" },
    });
    instances.push(embedding);

    // x spans 20 units across the width, so y spans half of that.
    await expect
      .poll(() => box(el), poll)
      .toSatisfy((b: MarkBox | null) => b !== null && b.left < 0.06);
    const b = (await box(el)) as MarkBox;
    const pxPerUnitX = b.widthPx / 20;
    const pxPerUnitY = b.heightPx / 10;
    expect(Math.abs(pxPerUnitX / pxPerUnitY - 1)).toBeLessThan(0.03);
  });

  it("embedding: turning the axes on refits the smaller plot area", async () => {
    const el = container(400, 700);
    const embedding = createEmbedding(el, {
      data: { columns: { x: spread(N, 5, 15, 3), y: spread(N, -20, -10, 4) } },
    });
    instances.push(embedding);
    await expect.poll(() => box(el), poll).toSatisfy(fillsPlotArea);

    embedding.setOptions({ showAxes: true });
    await expect.poll(() => box(el), poll).toSatisfy(fillsPlotArea);
    expect(ticks(el).x).toContain(6);
    expect(ticks(el).x).toContain(14);
  });

  it("embedding: refits on resize until panned or zoomed, then keeps the view", async () => {
    const el = container(800, 400);
    const embedding = createEmbedding(el, {
      data: { columns: { x: spread(N, 5, 15, 3), y: spread(N, -20, -10, 4) } },
      options: { showAxes: true },
    });
    instances.push(embedding);
    await expect.poll(() => box(el), poll).toSatisfy(fillsPlotArea);

    el.style.cssText = "width:500px;height:500px;";
    embedding.resize(500, 500);
    await expect.poll(() => box(el), poll).toSatisfy(fillsPlotArea);
    expect(ticks(el).x).toContain(6);
    expect(ticks(el).x).toContain(14);
    expect(ticks(el).y).toContain(-20);
    expect(ticks(el).y).toContain(-10);

    zoomIn(el);
    // Zoomed in, the axes no longer reach the ends of the data.
    await expect
      .poll(() => ticks(el).y, poll)
      .toSatisfy((y: number[]) => y.length > 0 && !y.includes(-20));
    const zoomed = ticks(el);

    el.style.cssText = "width:700px;height:500px;";
    embedding.resize(700, 500);
    // The plot area grew wider at the same height and the zoom is kept, so
    // the x axis covers more data and the y axis the same.
    await expect
      .poll(() => span(ticks(el).x), poll)
      .toBeGreaterThan(span(zoomed.x) * 1.2);
    const after = ticks(el);
    expect(after.y).toEqual(zoomed.y);
    expect(after.x).not.toContain(6);
    expect(after.x).not.toContain(14);
  });

  for (const [when, zoom] of busyZooms) {
    it(`embedding: keeps a zoom ${when}`, async () => {
      const el = container(800, 400);
      const embedding = createEmbedding(el, {
        data: {
          columns: { x: spread(N, 5, 15, 3), y: spread(N, -20, -10, 4) },
        },
        options: { showAxes: true },
      });
      instances.push(embedding);
      await expect.poll(() => box(el), poll).toSatisfy(fillsPlotArea);

      await resizeAndZoom(el, embedding, zoom);
      const zoomed = (y: number[]) => y.length > 0 && !y.includes(-20);
      await expect.poll(() => ticks(el).y, poll).toSatisfy(zoomed);
      // A refit that came late would undo it.
      await sleep(300);
      expect(ticks(el).y).toSatisfy(zoomed);
    });

    it(`volcano: keeps a zoom ${when}`, async () => {
      const el = container(800, 400);
      const volcano = createVolcano(el, {
        data: { columns: { x: spread(N, -4, 4, 1), y: spread(N, 0, 20, 2) } },
        options: { labelTopN: 0 },
      });
      instances.push(volcano);
      await expect.poll(() => box(el), poll).toSatisfy(fillsPlotArea);

      await resizeAndZoom(el, volcano, zoom);
      const zoomed = (x: number[]) => x.length > 0 && !x.includes(-4);
      await expect.poll(() => ticks(el).x, poll).toSatisfy(zoomed);
      await sleep(300);
      expect(ticks(el).x).toSatisfy(zoomed);
    });
  }

  it("embedding: the last of two quick setData calls wins, points and axes", async () => {
    const el = container(800, 400);
    const embedding = createEmbedding(el, {
      data: { columns: { x: spread(N, 5, 15, 3), y: spread(N, -20, -10, 4) } },
      options: { showAxes: true },
    });
    instances.push(embedding);

    // Once the first render has started: five points on a new range.
    await new Promise((resolve) => setTimeout(resolve, 0));
    embedding.setData({
      columns: {
        x: Float64Array.from([100, 125, 150, 175, 200]),
        y: Float64Array.from([0, 25, 50, 75, 100]),
      },
    });

    // Five points cover a few dozen pixels. The first 2,000 cover thousands.
    await expect
      .poll(async () => {
        const png = await canvasPNG(el);
        return png ? drawnPixels(png) : null;
      }, poll)
      .toSatisfy((n: number | null) => n !== null && n > 0 && n < 500);
    expect(ticks(el).x).toContain(100);
    expect(ticks(el).x).toContain(200);
    expect(ticks(el).y).not.toContain(-20);
  });
});
