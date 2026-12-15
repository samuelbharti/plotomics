import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createClustermap } from "../../src/components/clustermap.js";
import { createHeatmap } from "../../src/components/heatmap.js";
import { createHic } from "../../src/components/hic.js";
import { createLollipop } from "../../src/components/lollipop.js";
import { type TrackInstance, createTrack } from "../../src/components/track.js";
import type { PlotomicsData } from "../../src/core/index.js";
import {
  type AxisView,
  type StackInstance,
  type StackablePlot,
  createStack,
} from "../../src/core/stack.js";
import { anywidgetStack, createUmdStack } from "../../src/lib/stack-host.js";
import { registerComponent } from "../../src/lib/umd.js";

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

// Plots lined up on a shared axis: the plot areas line up, a zoom in one
// moves the others, a track follows a clustermap's leaf order, the stack
// draws one legend, and its exports hold every plot.

let stacks: { destroy(): void }[] = [];
afterEach(() => {
  for (const s of stacks) s.destroy();
  stacks = [];
  document.body.replaceChildren();
});

function box(width: number, height: number): HTMLElement {
  const el = document.createElement("div");
  el.style.cssText = `width:${width}px;height:${height}px;`;
  document.body.appendChild(el);
  return el;
}

function keep<T extends { destroy(): void }>(s: T): T {
  stacks.push(s);
  return s;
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

function matrix(nrows: number, ncols: number): PlotomicsData {
  const values = new Float32Array(nrows * ncols).map((_, i) => Math.sin(i));
  return {
    columns: { values },
    meta: {
      nrows,
      ncols,
      rowLabels: Array.from({ length: nrows }, (_, i) => `gene${i + 1}`),
      colLabels: Array.from({ length: ncols }, (_, j) => `S${j + 1}`),
    },
  };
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

/** The tooltip text of a plot element after a move to (x, y), or "". */
function hover(el: HTMLElement, x: number, y: number): string {
  el.dispatchEvent(
    new MouseEvent("mousemove", { clientX: x, clientY: y, bubbles: true }),
  );
  const tip = Array.from(el.children).find((c) => c.tagName === "DIV") as
    | HTMLElement
    | undefined;
  return tip && tip.style.opacity === "1" ? tip.innerHTML : "";
}

function trackOverHeatmap(el: HTMLElement, ncols = 20): StackInstance {
  const y = Array.from({ length: ncols }, (_, i) => i + 1);
  return keep(
    createStack(el, {
      plots: [
        (c) =>
          createTrack(c, {
            data: {
              columns: {
                y,
                label: y.map((v) => `S${v}`),
              },
            },
          }),
        (c) => createHeatmap(c, { data: matrix(10, ncols) }),
      ],
      sizes: [1, 3],
    }),
  );
}

describe("createStack", () => {
  it("lines a track up with the columns of a heatmap", () => {
    const el = box(900, 600);
    const stack = trackOverHeatmap(el);
    const [track, heatmap] = stack.plots as [StackablePlot, StackablePlot];
    const [c0, c1] = cells(el) as [HTMLElement, HTMLElement];
    const t = pageArea(track, c0);
    const h = pageArea(heatmap, c1);
    expect(Math.abs(t.left - h.left)).toBeLessThan(0.75);
    expect(Math.abs(t.width - h.width)).toBeLessThan(0.75);
    expect(t.x).toEqual([0, 20]);
    expect(h.x).toEqual([0, 20]);
    // The track sits over the heatmap, the two cells one under the other.
    expect(c0.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      c1.getBoundingClientRect().top,
    );
    // The stack's own plot area is the lined-up one.
    const area = stack.plotArea();
    expect(area.x).toEqual([0, 20]);
    expect(Math.abs(area.width - h.width)).toBeLessThan(0.75);
  });

  it("moves the track with a zoom in the heatmap, and back with a double-click", () => {
    const el = box(900, 600);
    const views: AxisView[] = [];
    const stack = trackOverHeatmap(el);
    stack.setOptions({ onView: (v) => views.push(v) });
    const [track, heatmap] = stack.plots as [StackablePlot, StackablePlot];
    const canvas = cells(el)[1]?.querySelector("canvas") as HTMLCanvasElement;
    const r = canvas.getBoundingClientRect();
    wheel(canvas, r.left + r.width / 4, r.top + r.height / 2, -600);
    const hx = heatmap.plotArea?.().x as [number, number];
    expect(hx[1] - hx[0]).toBeLessThan(20);
    expect(track.plotArea?.().x?.[0]).toBeCloseTo(hx[0], 6);
    expect(track.plotArea?.().x?.[1]).toBeCloseTo(hx[1], 6);
    expect(views[views.length - 1]?.x?.[0]).toBeCloseTo(hx[0], 6);
    canvas.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    expect(heatmap.plotArea?.().x).toEqual([0, 20]);
    expect(track.plotArea?.().x).toEqual([0, 20]);
  });

  it("moves the heatmap with a zoom in the track", () => {
    const el = box(900, 600);
    const stack = trackOverHeatmap(el);
    const [track, heatmap] = stack.plots as [StackablePlot, StackablePlot];
    const cell = cells(el)[0] as HTMLElement;
    const a = pageArea(track, cell);
    const canvas = cell.querySelector("canvas") as HTMLCanvasElement;
    wheel(canvas, a.left + a.width * 0.75, a.top + a.height / 2, -600);
    const tx = track.plotArea?.().x as [number, number];
    expect(tx[1] - tx[0]).toBeLessThan(20);
    const hx = heatmap.plotArea?.().x as [number, number];
    expect(hx[0]).toBeCloseTo(tx[0], 6);
    expect(hx[1]).toBeCloseTo(tx[1], 6);
    // The areas stay lined up after the zoom.
    const h = pageArea(heatmap, cells(el)[1] as HTMLElement);
    expect(Math.abs(pageArea(track, cell).left - h.left)).toBeLessThan(0.75);
    stack.resetView();
    expect(heatmap.plotArea?.().x).toEqual([0, 20]);
    expect(track.plotArea?.().x).toEqual([0, 20]);
  });

  it("takes xDomain for every plot that shares the axis", () => {
    const el = box(900, 600);
    const stack = trackOverHeatmap(el);
    stack.setOptions({ xDomain: [5, 10] });
    for (const p of stack.plots) expect(p.plotArea?.().x).toEqual([5, 10]);
    const again = keep(
      createStack(box(900, 600), {
        plots: [
          (c) => createTrack(c, { data: { columns: { y: [1, 2, 3, 4] } } }),
          (c) => createHeatmap(c, { data: matrix(3, 4) }),
        ],
        xDomain: [1, 3],
      }),
    );
    for (const p of again.plots) expect(p.plotArea?.().x).toEqual([1, 3]);
  });

  it("lines a coverage track up with a Hi-C map in genome coordinates", () => {
    const el = box(760, 800);
    const n = 64;
    const start = 1_000_000;
    const bin = 5000;
    const dense = new Float32Array(n * n).map((_, i) => 1 + (i % 7));
    const x = Array.from({ length: 640 }, (_, k) => start + k * 500);
    const stack = keep(
      createStack(el, {
        plots: [
          (c) =>
            createTrack(c, {
              data: { columns: { x, y: x.map((_, k) => 10 + (k % 13)) } },
              options: { type: "area" },
            }),
          (c) =>
            createHic(c, {
              data: {
                columns: { values: dense },
                meta: { n, binSize: bin, start },
              },
            }),
        ],
        sizes: [1, 3],
      }),
    );
    const [track, hic] = stack.plots as [StackablePlot, StackablePlot];
    const [c0, c1] = cells(el) as [HTMLElement, HTMLElement];
    const t = pageArea(track, c0);
    const h = pageArea(hic, c1);
    expect(Math.abs(t.left - h.left)).toBeLessThan(0.75);
    expect(Math.abs(t.width - h.width)).toBeLessThan(0.75);
    // The track shows the extent of the map, its own positions inside it.
    expect(h.x).toEqual([start, start + n * bin]);
    expect(t.x).toEqual(h.x);
    const canvas = c1.querySelector("canvas") as HTMLCanvasElement;
    wheel(canvas, h.left + h.width / 2, h.top + h.height / 2, 300);
    wheel(canvas, h.left + h.width / 2, h.top + h.height / 2, -300);
    wheel(canvas, h.left + h.width / 2, h.top + h.height / 2, -300);
    const zoomed = hic.plotArea?.().x as [number, number];
    expect(zoomed[1] - zoomed[0]).toBeLessThan(n * bin);
    expect(track.plotArea?.().x?.[0]).toBeCloseTo(zoomed[0], 3);
    expect(track.plotArea?.().x?.[1]).toBeCloseTo(zoomed[1], 3);
    // The map's tick labels may widen its margin on a zoom; the stack
    // lines the areas up again.
    const h2 = pageArea(hic, c1);
    expect(Math.abs(pageArea(track, c0).left - h2.left)).toBeLessThan(0.75);
    expect(Math.abs(pageArea(track, c0).width - h2.width)).toBeLessThan(0.75);
  });

  it("puts a track over a clustermap in its leaf order", () => {
    const el = box(900, 700);
    const nr = 12;
    const nc = 8;
    const values: number[] = [];
    for (let i = 0; i < nr; i += 1) {
      for (let j = 0; j < nc; j += 1)
        values.push((j % 2 ? 3 : -3) + i * 0.1 + j * 0.01);
    }
    const colLabels = Array.from({ length: nc }, (_, j) => `C${j}`);
    const stack = keep(
      createStack(el, {
        plots: [
          (c) =>
            createTrack(c, {
              data: {
                columns: {
                  y: colLabels.map((_, j) => j + 1),
                  label: colLabels,
                },
              },
            }),
          (c) =>
            createClustermap(c, {
              data: {
                columns: { values },
                meta: { nrows: nr, ncols: nc, colLabels },
              },
            }),
        ],
        sizes: [1, 3],
      }),
    );
    const [track, clustermap] = stack.plots as [StackablePlot, StackablePlot];
    const order = clustermap.leafOrder?.()?.columns as number[];
    expect([...order].sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    // Clustering puts the odd and the even columns together, so the order
    // is not the data order.
    expect(order).not.toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    const [c0, c1] = cells(el) as [HTMLElement, HTMLElement];
    const t = pageArea(track, c0);
    const h = pageArea(clustermap, c1);
    expect(Math.abs(t.left - h.left)).toBeLessThan(0.75);
    expect(Math.abs(t.width - h.width)).toBeLessThan(0.75);
    // The bar in slot k is column order[k].
    for (let k = 0; k < nc; k += 1) {
      const tip = hover(
        c0,
        t.left + ((k + 0.5) / nc) * t.width,
        t.top + t.height - 2,
      );
      expect(tip).toContain(`C${order[k]}`);
    }
    // A track with an order set does not zoom, since the clustermap does not.
    const canvas = c0.querySelector("canvas") as HTMLCanvasElement;
    wheel(canvas, t.left + t.width / 2, t.top + t.height / 2, -600);
    expect(track.plotArea?.().x).toEqual([0, nc]);
  });

  it("draws one legend for the groups of its plots, and none in the plots", () => {
    const el = box(900, 500);
    const stack = keep(
      createStack(el, {
        plots: [
          (c) =>
            createTrack(c, {
              data: {
                columns: { y: [1, 2, 3, 4], group: ["a", "a", "b", "b"] },
              },
              options: {
                legendTitle: "condition",
                theme: { categorical: ["#ff0000", "#0000ff"] },
              },
            }),
          (c) => createHeatmap(c, { data: matrix(3, 4) }),
        ],
      }),
    );
    const legend = el.querySelector(
      "[data-plotomics-stack-legend]",
    ) as SVGSVGElement;
    const texts = Array.from(legend.querySelectorAll("text")).map(
      (t) => t.textContent,
    );
    expect(texts).toEqual(expect.arrayContaining(["condition", "a", "b"]));
    const cell = cells(el)[0] as HTMLElement;
    const inPlot = Array.from(cell.querySelectorAll("svg text")).map(
      (t) => t.textContent,
    );
    expect(inPlot).not.toContain("condition");
    // The legend keeps the plot's own colours.
    const fills = Array.from(legend.querySelectorAll("[fill]")).map((n) =>
      n.getAttribute("fill"),
    );
    expect(fills).toEqual(expect.arrayContaining(["#ff0000", "#0000ff"]));
    // The legend takes room at the right: the cells end before it.
    const lr = legend.querySelector("g")?.getBoundingClientRect() as DOMRect;
    expect(cell.getBoundingClientRect().right).toBeLessThanOrEqual(lr.left);
    stack.setOptions({ legendPosition: "none" });
    expect(legend.querySelectorAll("text").length).toBe(0);
  });

  it("lines a side track up with the rows, in a stack in a stack", () => {
    const el = box(1000, 700);
    const nr = 15;
    const nc = 10;
    const stack = keep(
      createStack(el, {
        plots: [
          (c) =>
            createTrack(c, {
              data: { columns: { y: Array.from({ length: nc }, (_, i) => i) } },
            }),
          (c) =>
            createStack(c, {
              direction: "horizontal",
              sizes: [4, 1],
              plots: [
                (d) => createHeatmap(d, { data: matrix(nr, nc) }),
                (d) =>
                  createTrack(d, {
                    data: {
                      columns: { y: Array.from({ length: nr }, (_, i) => i) },
                    },
                    options: { orientation: "vertical" },
                  }),
              ],
            }),
        ],
        sizes: [1, 3],
      }),
    );
    const [top, inner] = stack.plots as [StackablePlot, StackInstance];
    const [heatmap, side] = (inner as StackInstance).plots as [
      StackablePlot,
      StackablePlot,
    ];
    const all = cells(el);
    // Cells: the top track, the inner stack, then the heatmap and the side
    // track in it.
    const [cTop, , cHeat, cSide] = all as HTMLElement[];
    const t = pageArea(top, cTop as HTMLElement);
    const h = pageArea(heatmap, cHeat as HTMLElement);
    const s = pageArea(side, cSide as HTMLElement);
    expect(Math.abs(t.left - h.left)).toBeLessThan(0.75);
    expect(Math.abs(t.width - h.width)).toBeLessThan(0.75);
    expect(Math.abs(s.top - h.top)).toBeLessThan(0.75);
    expect(Math.abs(s.height - h.height)).toBeLessThan(0.75);
    expect(s.y).toEqual([0, nr]);
    // A zoom in the heatmap moves both tracks.
    const canvas = (cHeat as HTMLElement).querySelector(
      "canvas",
    ) as HTMLCanvasElement;
    wheel(canvas, h.left + h.width / 3, h.top + h.height / 3, -500);
    const hv = heatmap.plotArea?.() as {
      x: [number, number];
      y: [number, number];
    };
    expect(top.plotArea?.().x?.[0]).toBeCloseTo(hv.x[0], 6);
    expect(top.plotArea?.().x?.[1]).toBeCloseTo(hv.x[1], 6);
    expect(side.plotArea?.().y?.[0]).toBeCloseTo(hv.y[0], 6);
    expect(side.plotArea?.().y?.[1]).toBeCloseTo(hv.y[1], 6);
    // A double-click in the top track resets all three.
    (cTop as HTMLElement)
      .querySelector("canvas")
      ?.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    expect(heatmap.plotArea?.().x).toEqual([0, nc]);
    expect(heatmap.plotArea?.().y).toEqual([0, nr]);
    expect(side.plotArea?.().y).toEqual([0, nr]);
  });

  it("keeps a track over a lollipop plot on the whole protein", () => {
    const el = box(900, 600);
    const length = 400;
    const stack = keep(
      createStack(el, {
        plots: [
          (c) =>
            createTrack(c, {
              data: { columns: { x: [1, 100, 200, 400], y: [1, 3, 2, 5] } },
            }),
          (c) =>
            createLollipop(c, {
              data: {
                columns: { position: [50, 200], count: [3, 1] },
                meta: { length },
              },
            }),
        ],
        sizes: [1, 2],
      }),
    );
    const [track, lollipop] = stack.plots as [StackablePlot, StackablePlot];
    const [c0, c1] = cells(el) as [HTMLElement, HTMLElement];
    const t = pageArea(track, c0);
    const l = pageArea(lollipop, c1);
    expect(Math.abs(t.left - l.left)).toBeLessThan(0.75);
    expect(Math.abs(t.width - l.width)).toBeLessThan(0.75);
    expect(t.x).toEqual([1, length]);
    // The lollipop plot does not zoom, so the track stays on it.
    const canvas = c0.querySelector("canvas") as HTMLCanvasElement;
    wheel(canvas, t.left + t.width / 2, t.top + t.height / 2, -600);
    expect(track.plotArea?.().x).toEqual([1, length]);
  });

  it("lines the plots up again after new data in one of them", () => {
    const el = box(900, 600);
    const stack = trackOverHeatmap(el, 6);
    const [track, heatmap] = stack.plots as [TrackInstance, StackablePlot];
    // Long labels widen the heatmap's left margin.
    const data = matrix(10, 6);
    (data.meta as { rowLabels: string[] }).rowLabels = Array.from(
      { length: 10 },
      (_, i) => `a much longer gene name ${i}`,
    );
    heatmap.setData(data);
    const [c0, c1] = cells(el) as [HTMLElement, HTMLElement];
    const t = pageArea(track, c0);
    const h = pageArea(heatmap, c1);
    expect(Math.abs(t.left - h.left)).toBeLessThan(0.75);
    expect(Math.abs(t.width - h.width)).toBeLessThan(0.75);
    // A resize of the stack lines them up at the new size.
    el.style.width = "700px";
    stack.resize(700, 600);
    const t2 = pageArea(track, c0);
    const h2 = pageArea(heatmap, c1);
    expect(Math.abs(t2.left - h2.left)).toBeLessThan(0.75);
    expect(Math.abs(t2.width - h2.width)).toBeLessThan(0.75);
    expect(h2.width).toBeLessThan(h.width);
  });

  it("exports every plot, the legend and the title in one SVG and one PNG", async () => {
    const el = box(800, 600);
    const stack = keep(
      createStack(el, {
        title: "Library size and expression",
        plots: [
          (c) =>
            createTrack(c, {
              data: {
                columns: { y: [1, 2, 3, 4], group: ["a", "a", "b", "b"] },
              },
              options: { yLabel: "reads" },
            }),
          (c) => createHeatmap(c, { data: matrix(3, 4) }),
        ],
      }),
    );
    const svg = stack.exportSVG?.() ?? "";
    const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
    const root = doc.documentElement;
    expect(root.getAttribute("width")).toBe("800");
    expect(root.getAttribute("height")).toBe("600");
    // One nested SVG per plot, each with its raster image.
    const nested = Array.from(root.children).filter(
      (c) => c.localName === "svg",
    );
    expect(nested.length).toBe(2);
    for (const n of nested) expect(n.querySelector("image")).not.toBeNull();
    const texts = Array.from(root.querySelectorAll("text")).map(
      (t) => t.textContent,
    );
    expect(texts).toEqual(
      expect.arrayContaining([
        "Library size and expression",
        "reads",
        "a",
        "b",
      ]),
    );
    const png = await stack.exportPNG?.(1);
    expect(png).not.toBeNull();
    const bitmap = await createImageBitmap(png as Blob);
    expect(bitmap.width).toBe(
      Math.round(800 * Math.min(2, window.devicePixelRatio || 1)),
    );
    bitmap.close();
  });

  it("draws a stack Python sends, its columns packed in buffers", () => {
    const el = box(800, 600);
    const y = new Float64Array([4, 3, 2, 1]);
    const values = new Float32Array(12).map((_, i) => i);
    const pack = (arr: Float64Array | Float32Array) => new DataView(arr.buffer);
    const factory = anywidgetStack({
      heatmap: createHeatmap as never,
      track: createTrack as never,
    });
    const host = keep(
      factory(el, {
        data: {
          columns: {},
          meta: {
            plots: [
              {
                name: "track",
                buffer: pack(y),
                schema: {
                  columns: [
                    { name: "y", dtype: "float64", length: 4, byteOffset: 0 },
                  ],
                },
                data: { columns: { label: ["a", "b", "c", "d"] }, meta: {} },
                options: {},
              },
              {
                name: "heatmap",
                buffer: pack(values),
                schema: {
                  columns: [
                    {
                      name: "values",
                      dtype: "float32",
                      length: 12,
                      byteOffset: 0,
                    },
                  ],
                },
                data: { columns: {}, meta: { nrows: 3, ncols: 4 } },
                options: {},
              },
            ],
          },
        },
        options: { sizes: [1, 3] },
      }),
    );
    const [track, heatmap] = host.stack.plots as [StackablePlot, StackablePlot];
    expect(track.plotArea?.().x).toEqual([0, 4]);
    expect(heatmap.plotArea?.().x).toEqual([0, 4]);
    const [c0] = cells(el) as [HTMLElement];
    const t = pageArea(track, c0);
    expect(hover(c0, t.left + t.width / 8, t.top + t.height - 2)).toContain(
      "a",
    );
    expect(() =>
      factory(box(100, 100), {
        data: { columns: {}, meta: { plots: [{ name: "volcano" }] } },
      }),
    ).toThrow('a stack cannot hold a "volcano" plot');
  });

  it("draws a stack R sends, each plot through its own binding", () => {
    registerComponent("heatmap", createHeatmap);
    registerComponent("track", createTrack);
    registerComponent("stack", createUmdStack);
    const el = box(800, 600);
    const g = (
      window as unknown as {
        plotomics: {
          htmlwidget(name: string): {
            factory(
              el: HTMLElement,
              w: number,
              h: number,
            ): {
              renderValue(x: unknown): void;
              resize(w: number, h: number): void;
            };
          };
        };
      }
    ).plotomics;
    const binding = g.htmlwidget("stack").factory(el, 800, 600);
    const payload = (n: number) => ({
      data: {
        columns: {},
        meta: {
          plots: [
            {
              name: "track",
              data: {
                columns: { y: Array.from({ length: n }, (_, i) => i + 1) },
                meta: {},
              },
              options: {},
            },
            {
              name: "stack",
              data: {
                columns: {},
                meta: {
                  plots: [
                    {
                      name: "heatmap",
                      data: {
                        columns: {
                          values: Array.from({ length: 3 * n }, (_, i) => i),
                        },
                        meta: { nrows: 3, ncols: n },
                      },
                      options: {},
                    },
                  ],
                },
              },
              options: { direction: "horizontal" },
            },
          ],
        },
      },
      options: { sizes: [1, 3], title: "From R" },
    });
    binding.renderValue(payload(5));
    const stackCells = cells(el);
    // The track, the inner stack, and the heatmap in the inner stack.
    expect(stackCells.length).toBe(3);
    expect(el.querySelector("[data-plotomics-titles]")?.textContent).toContain(
      "From R",
    );
    const texts = () =>
      Array.from(stackCells[2]?.querySelectorAll("canvas") ?? []).length;
    expect(texts()).toBeGreaterThan(0);
    // New data from R draws the stack again, with the new plots.
    binding.renderValue(payload(7));
    expect(cells(el).length).toBe(3);
    binding.resize(700, 500);
    stacks.push({ destroy: () => el.replaceChildren() });
  });
});
