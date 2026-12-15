import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { createHeatmap } from "../../src/components/heatmap.js";
import { createHic } from "../../src/components/hic.js";
import { createTrack } from "../../src/components/track.js";
import type { PlotomicsData } from "../../src/core/index.js";
import {
  type StackInstance,
  type StackablePlot,
  createStack,
} from "../../src/core/stack.js";

// The heatmap and the Hi-C map animate a reset of the view. Under reduced
// motion the reset is instant, so a check can read the view right after it.
const realMatchMedia = window.matchMedia.bind(window);
beforeEach(() => {
  vi.spyOn(window, "matchMedia").mockImplementation((query: string) =>
    query.includes("prefers-reduced-motion")
      ? ({
          matches: true,
          media: query,
          onchange: null,
          addListener: () => {},
          removeListener: () => {},
          addEventListener: () => {},
          removeEventListener: () => {},
          dispatchEvent: () => false,
        } as MediaQueryList)
      : realMatchMedia(query),
  );
});
afterEach(() => {
  vi.restoreAllMocks();
});

// Stacks at omics scale: a 1,000 x 1,000 heatmap under a track of 1,000
// bars, and a 1,024 x 1,024 Hi-C map under a coverage line of a million
// points. A zoom in one plot moves the other, and the checks read what is
// drawn. The times of each step are logged, not checked.

const N = 1000;
const BINS = 1024;
const BIN_SIZE = 10_000;
const POINTS = 1_000_000;

const times: Record<string, Record<string, number>> = {};
let stacks: StackInstance[] = [];

afterEach(() => {
  for (const s of stacks) s.destroy();
  stacks = [];
  document.body.replaceChildren();
});

afterAll(() => {
  const cases = Object.keys(times);
  const steps = Array.from(
    new Set(cases.flatMap((c) => Object.keys(times[c] ?? {}))),
  );
  const rows = steps.map(
    (s) =>
      `${s.padEnd(28)}${cases.map((c) => `${(times[c]?.[s]?.toFixed(1) ?? "-").padStart(16)}`).join("")}`,
  );
  console.info(
    [
      `${"step (ms)".padEnd(28)}${cases.map((c) => c.padStart(16)).join("")}`,
      ...rows,
    ].join("\n"),
  );
});

/** Keep `ms` as the time of `step` in the case `name`. */
function note(name: string, step: string, ms: number) {
  const steps = times[name] ?? {};
  steps[step] = ms;
  times[name] = steps;
}

/** Time `fn` into `times[name][step]`, and give back what it gave. */
function timed<T>(name: string, step: string, fn: () => T): T {
  const t0 = performance.now();
  const out = fn();
  note(name, step, performance.now() - t0);
  return out;
}

async function timedAsync<T>(
  name: string,
  step: string,
  fn: () => Promise<T>,
): Promise<T> {
  const t0 = performance.now();
  const out = await fn();
  note(name, step, performance.now() - t0);
  return out;
}

const frame = () => new Promise((r) => requestAnimationFrame(() => r(null)));

function box(width: number, height: number): HTMLElement {
  const el = document.createElement("div");
  el.style.cssText = `width:${width}px;height:${height}px;`;
  document.body.appendChild(el);
  return el;
}

const cells = (el: HTMLElement) =>
  Array.from(el.querySelectorAll<HTMLElement>("[data-plotomics-stack-cell]"));

/** The plot area of a plot of a stack in page px. */
function pageArea(plot: StackablePlot, cell: HTMLElement) {
  const a = plot.plotArea?.();
  if (!a) throw new Error("no plot area");
  const r = cell.getBoundingClientRect();
  return { ...a, left: r.left + a.left, top: r.top + a.top };
}

const wheel = (target: Element, x: number, y: number, deltaY: number) =>
  target.dispatchEvent(
    new WheelEvent("wheel", {
      deltaY,
      clientX: x,
      clientY: y,
      bubbles: true,
      cancelable: true,
    }),
  );

/** The tooltip text of a cell after a move to (x, y), or "". */
function hover(el: HTMLElement, x: number, y: number): string {
  el.dispatchEvent(
    new MouseEvent("mousemove", { clientX: x, clientY: y, bubbles: true }),
  );
  const tip = Array.from(el.children).find((c) => c.tagName === "DIV") as
    | HTMLElement
    | undefined;
  return tip && tip.style.opacity === "1" ? tip.innerHTML : "";
}

const width = (r: readonly [number, number] | undefined) =>
  r ? r[1] - r[0] : Number.NaN;

function matrix(): PlotomicsData {
  const values = new Float32Array(N * N);
  for (let i = 0; i < N; i += 1) {
    for (let j = 0; j < N; j += 1)
      values[i * N + j] = Math.sin(i * 0.05) * Math.cos(j * 0.03);
  }
  return {
    columns: { values },
    meta: {
      nrows: N,
      ncols: N,
      rowLabels: Array.from({ length: N }, (_, i) => `gene${i + 1}`),
      colLabels: Array.from({ length: N }, (_, j) => `S${j + 1}`),
    },
  };
}

function bars(shift: number): PlotomicsData {
  const y = new Float64Array(N);
  for (let j = 0; j < N; j += 1) y[j] = 1 + ((j * 7 + shift) % 13);
  return {
    columns: {
      y,
      label: Array.from({ length: N }, (_, j) => `S${j + 1}`),
      group: Array.from({ length: N }, (_, j) =>
        j < N / 2 ? "case" : "control",
      ),
    },
  };
}

function contacts(): PlotomicsData {
  const values = new Float32Array(BINS * BINS);
  for (let i = 0; i < BINS; i += 1) {
    for (let j = 0; j < BINS; j += 1)
      values[i * BINS + j] = 1000 / (1 + Math.abs(i - j));
  }
  return { columns: { values }, meta: { n: BINS, binSize: BIN_SIZE } };
}

function coverage(scale: number): PlotomicsData {
  const x = new Float64Array(POINTS);
  const y = new Float32Array(POINTS);
  const step = (BINS * BIN_SIZE) / POINTS;
  for (let i = 0; i < POINTS; i += 1) {
    x[i] = i * step;
    y[i] = scale * (20 + 10 * Math.sin(i / 5000) + (i % 97) / 10);
  }
  return { columns: { x, y } };
}

describe("stacks at scale", () => {
  it("lines a 1,000 x 1,000 heatmap up with a track of 1,000 bars", async () => {
    const name = "heatmap + bars";
    const el = box(1100, 800);
    const data = matrix();
    const stack = timed(name, "first draw", () =>
      createStack(el, {
        sizes: [1, 4],
        plots: [
          (c) =>
            createTrack(c, {
              data: bars(0),
              options: { theme: { categorical: ["#cc3311", "#0077bb"] } },
            }),
          (c) => createHeatmap(c, { data }),
        ],
      }),
    );
    stacks.push(stack);
    const [track, heatmap] = stack.plots as [StackablePlot, StackablePlot];
    const [c0, c1] = cells(el) as [HTMLElement, HTMLElement];
    expect(track.plotArea?.().x).toEqual([0, N]);
    expect(heatmap.plotArea?.().x).toEqual([0, N]);
    const lined = () => {
      const t = pageArea(track, c0);
      const h = pageArea(heatmap, c1);
      return (
        Math.abs(t.left - h.left) < 0.75 && Math.abs(t.width - h.width) < 0.75
      );
    };
    expect(lined()).toBe(true);

    // A zoom in the heatmap moves the track, and one in the track moves the
    // heatmap.
    const canvas = c1.querySelector("canvas") as HTMLCanvasElement;
    const r = canvas.getBoundingClientRect();
    timed(name, "zoom, others follow", () =>
      wheel(canvas, r.left + r.width / 3, r.top + r.height / 2, -900),
    );
    await timedAsync(name, "zoom to next frame", frame);
    const hx = heatmap.plotArea?.().x as [number, number];
    expect(width(hx)).toBeLessThan(N / 2);
    expect(track.plotArea?.().x?.[0]).toBeCloseTo(hx[0], 6);
    expect(track.plotArea?.().x?.[1]).toBeCloseTo(hx[1], 6);
    const t = pageArea(track, c0);
    timed(name, "zoom the track", () =>
      wheel(
        c0.querySelector("canvas") as HTMLCanvasElement,
        t.left + t.width / 2,
        t.top + t.height / 2,
        300,
      ),
    );
    const tx = track.plotArea?.().x as [number, number];
    expect(width(tx)).toBeGreaterThan(width(hx));
    expect(heatmap.plotArea?.().x?.[0]).toBeCloseTo(tx[0], 6);

    // A hover names the bar under the pointer, here on a whole px.
    const ta = pageArea(track, c0);
    const px = Math.round(ta.left + ta.width / 2);
    const tip = timed(name, "hover", () =>
      hover(c0, px, ta.top + ta.height - 1),
    );
    const mid = Math.floor(tx[0] + ((px - ta.left) / ta.width) * width(tx));
    expect(tip).toContain(`S${mid + 1}`);
    const next = timed(name, "hover, next bar", () =>
      hover(c0, ta.left + ta.width / 2 + 5, ta.top + ta.height - 1),
    );
    expect(next).not.toBe("");

    // A click on a legend entry fades the other group in the track.
    const entryOf = (key: string) =>
      el.querySelector(
        `[data-plotomics-stack-legend] [data-legend-key="${key}"]`,
      );
    expect(entryOf("case")).not.toBeNull();
    timed(name, "click a legend entry", () =>
      entryOf("case")?.dispatchEvent(
        new MouseEvent("click", { bubbles: true }),
      ),
    );
    expect(entryOf("control")?.getAttribute("opacity")).not.toBeNull();
    expect(entryOf("case")?.getAttribute("opacity")).toBeNull();
    entryOf("case")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(entryOf("control")?.getAttribute("opacity")).toBeNull();

    // A double-click goes back to the whole matrix in both.
    timed(name, "double-click reset", () =>
      canvas.dispatchEvent(new MouseEvent("dblclick", { bubbles: true })),
    );
    expect(heatmap.plotArea?.().x).toEqual([0, N]);
    expect(track.plotArea?.().x).toEqual([0, N]);

    // New bars, new options and a new size line the plots up again.
    timed(name, "setData (track)", () => track.setData(bars(5)));
    expect(lined()).toBe(true);
    timed(name, "setOptions (gap)", () => stack.setOptions({ gap: 24 }));
    expect(
      c1.getBoundingClientRect().top - c0.getBoundingClientRect().bottom,
    ).toBeCloseTo(24, 0);
    timed(name, "resize", () => stack.resize(900, 700));
    expect(lined()).toBe(true);
    expect(pageArea(heatmap, c1).width).toBeLessThan(900);

    const svg = timed(name, "export SVG", () => stack.exportSVG?.() ?? "");
    const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
    const nested = Array.from(doc.documentElement.children).filter(
      (c) => c.localName === "svg",
    );
    expect(nested.length).toBe(2);
    const png = await timedAsync(name, "export PNG", async () =>
      stack.exportPNG?.(1),
    );
    const bitmap = await createImageBitmap(png as Blob);
    expect(bitmap.width).toBe(
      Math.round(900 * Math.min(2, window.devicePixelRatio || 1)),
    );
    bitmap.close();
  });

  it("lines a 1,024 x 1,024 Hi-C map up with a coverage line of a million points", async () => {
    const name = "Hi-C + 1M line";
    const el = box(900, 1000);
    const map = contacts();
    const line = coverage(1);
    const stack = timed(name, "first draw", () =>
      createStack(el, {
        sizes: [1, 4],
        plots: [
          (c) =>
            createTrack(c, {
              data: line,
              options: { type: "line", yLabel: "coverage" },
            }),
          (c) => createHic(c, { data: map }),
        ],
      }),
    );
    stacks.push(stack);
    const [track, hic] = stack.plots as [StackablePlot, StackablePlot];
    const [c0, c1] = cells(el) as [HTMLElement, HTMLElement];
    const home: [number, number] = [0, BINS * BIN_SIZE];
    expect(hic.plotArea?.().x).toEqual(home);
    expect(track.plotArea?.().x).toEqual(home);
    const lined = () => {
      const t = pageArea(track, c0);
      const h = pageArea(hic, c1);
      return (
        Math.abs(t.left - h.left) < 0.75 && Math.abs(t.width - h.width) < 0.75
      );
    };
    expect(lined()).toBe(true);

    // A zoom in the map moves the line, and one in the line moves the map.
    const canvas = c1.querySelector("canvas") as HTMLCanvasElement;
    const h = pageArea(hic, c1);
    timed(name, "zoom, others follow", () =>
      wheel(canvas, h.left + h.width / 2, h.top + h.height / 2, -100),
    );
    await timedAsync(name, "zoom to next frame", frame);
    for (let k = 0; k < 9; k += 1)
      wheel(canvas, h.left + h.width / 2, h.top + h.height / 2, -100);
    const hx = hic.plotArea?.().x as [number, number];
    expect(width(hx)).toBeLessThan(home[1] / 3);
    expect(Math.abs((track.plotArea?.().x?.[0] ?? 0) - hx[0])).toBeLessThan(1);
    expect(Math.abs((track.plotArea?.().x?.[1] ?? 0) - hx[1])).toBeLessThan(1);
    const t = pageArea(track, c0);
    timed(name, "zoom the track", () =>
      wheel(
        c0.querySelector("canvas") as HTMLCanvasElement,
        t.left + t.width / 2,
        t.top + t.height / 2,
        300,
      ),
    );
    const tx = track.plotArea?.().x as [number, number];
    expect(width(tx)).toBeGreaterThan(width(hx));
    expect(Math.abs((hic.plotArea?.().x?.[0] ?? 0) - tx[0])).toBeLessThan(1);

    // A hover names the point under the pointer, at its exact position.
    const ta = pageArea(track, c0);
    const tip = timed(name, "hover", () =>
      hover(c0, ta.left + ta.width / 2, ta.top + ta.height / 2),
    );
    const shown = Number(
      /position: ([\d,.]+)/.exec(tip)?.[1]?.replace(/,/g, ""),
    );
    const step = home[1] / POINTS;
    expect(Math.abs(shown - (tx[0] + tx[1]) / 2)).toBeLessThan(
      width(tx) / ta.width + step,
    );

    // A double-click goes back to the whole map in both.
    timed(name, "double-click reset", () =>
      canvas.dispatchEvent(new MouseEvent("dblclick", { bubbles: true })),
    );
    expect(hic.plotArea?.().x).toEqual(home);
    expect(track.plotArea?.().x).toEqual(home);

    timed(name, "setData (track)", () => track.setData(coverage(2)));
    expect(lined()).toBe(true);
    // The tooltip gives the new coverage of the point.
    const after = hover(c0, ta.left + ta.width / 2, ta.top + ta.height / 2);
    const at = Number(
      /position: ([\d,.]+)/.exec(after)?.[1]?.replace(/,/g, ""),
    );
    const value = Number(
      /coverage: ([\d,.]+)/.exec(after)?.[1]?.replace(/,/g, ""),
    );
    const i = Math.round(at / step);
    const want = 2 * (20 + 10 * Math.sin(i / 5000) + (i % 97) / 10);
    expect(Math.abs(value - want)).toBeLessThan(0.5);
    timed(name, "setOptions (gap)", () => stack.setOptions({ gap: 24 }));
    expect(
      c1.getBoundingClientRect().top - c0.getBoundingClientRect().bottom,
    ).toBeCloseTo(24, 0);
    timed(name, "resize", () => stack.resize(700, 800));
    expect(lined()).toBe(true);

    const svg = timed(name, "export SVG", () => stack.exportSVG?.() ?? "");
    const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
    const nested = Array.from(doc.documentElement.children).filter(
      (c) => c.localName === "svg",
    );
    expect(nested.length).toBe(2);
    const png = await timedAsync(name, "export PNG", async () =>
      stack.exportPNG?.(1),
    );
    const bitmap = await createImageBitmap(png as Blob);
    expect(bitmap.width).toBe(
      Math.round(700 * Math.min(2, window.devicePixelRatio || 1)),
    );
    bitmap.close();
  });
});
