import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createClustermap } from "../../src/components/clustermap.js";
import { createHeatmap } from "../../src/components/heatmap.js";
import { createHic } from "../../src/components/hic.js";
import { createLollipop } from "../../src/components/lollipop.js";
import type { AxisView } from "../../src/core/stack.js";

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

// What a stack asks of the plots it lines up: where each draws its data
// (plotArea), a range given from outside (xDomain, yDomain), the range
// after a zoom (onView), and the clustermap's leaf order.

let plots: { destroy(): void }[] = [];
afterEach(() => {
  for (const p of plots) p.destroy();
  plots = [];
  document.body.replaceChildren();
});

function box(width = 700, height = 500): HTMLElement {
  const el = document.createElement("div");
  el.style.cssText = `width:${width}px;height:${height}px;`;
  document.body.appendChild(el);
  return el;
}

function keep<T extends { destroy(): void }>(p: T): T {
  plots.push(p);
  return p;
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

describe("the heatmap for a stack", () => {
  const data = () => ({
    columns: { values: new Float32Array(40 * 20).map((_, i) => i % 9) },
    meta: { nrows: 40, ncols: 20 },
  });

  it("gives the rect of its matrix and the columns and rows in view", () => {
    const el = box();
    const h = keep(createHeatmap(el, { data: data() }));
    const area = h.plotArea();
    const canvas = el.querySelector("canvas") as HTMLCanvasElement;
    const c = canvas.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    expect(area.left).toBeCloseTo(c.left - r.left, 1);
    expect(area.top).toBeCloseTo(c.top - r.top, 1);
    expect(area.width).toBeCloseTo(c.width, 1);
    expect(area.height).toBeCloseTo(c.height, 1);
    expect(area.x).toEqual([0, 20]);
    expect(area.y).toEqual([0, 40]);
  });

  it("shows the columns and rows of xDomain and yDomain", () => {
    const el = box();
    const h = keep(
      createHeatmap(el, { data: data(), options: { xDomain: [5, 10] } }),
    );
    expect(h.plotArea().x).toEqual([5, 10]);
    expect(h.plotArea().y).toEqual([0, 40]);
    h.setOptions({ yDomain: [10, 20] });
    expect(h.plotArea().x).toEqual([5, 10]);
    expect(h.plotArea().y).toEqual([10, 20]);
    // A range past the matrix stays inside it.
    h.setOptions({ xDomain: [15, 25] });
    expect(h.plotArea().x).toEqual([10, 20]);
    // New data shows the whole matrix.
    h.setData(data());
    expect(h.plotArea().x).toEqual([0, 20]);
  });

  it("reports a zoom, a pan and a reset through onView", () => {
    const el = box();
    const views: AxisView[] = [];
    const h = keep(
      createHeatmap(el, {
        data: data(),
        options: { onView: (v) => views.push(v) },
      }),
    );
    const canvas = el.querySelector("canvas") as HTMLCanvasElement;
    const c = canvas.getBoundingClientRect();
    wheel(canvas, c.left + c.width / 2, c.top + c.height / 2, -400);
    expect(views.length).toBe(1);
    expect(views[0]?.x).toEqual(h.plotArea().x);
    expect(views[0]?.y).toEqual(h.plotArea().y);
    canvas.dispatchEvent(
      new MouseEvent("mousedown", {
        clientX: c.left + 50,
        clientY: c.top + 50,
        bubbles: true,
      }),
    );
    el.dispatchEvent(
      new MouseEvent("mousemove", {
        clientX: c.left + 80,
        clientY: c.top + 50,
        bubbles: true,
      }),
    );
    window.dispatchEvent(new MouseEvent("mouseup"));
    expect(views.length).toBe(2);
    h.resetView();
    expect(views[2]?.x).toEqual([0, 20]);
    // A range from outside is not reported back.
    h.setOptions({ xDomain: [0, 5] });
    expect(views.length).toBe(3);
  });
});

describe("the Hi-C map for a stack", () => {
  const n = 50;
  const data = () => ({
    columns: { values: new Float32Array(n * n).map((_, i) => 1 + (i % 5)) },
    meta: { n, binSize: 10_000, start: 2_000_000 },
  });

  it("gives its square and the range in view in genome coordinates", () => {
    const el = box();
    const h = keep(createHic(el, { data: data() }));
    const area = h.plotArea();
    expect(area.width).toBe(area.height);
    expect(area.x).toEqual([2_000_000, 2_500_000]);
    expect(area.y).toEqual(area.x);
    h.setOptions({ xDomain: [2_100_000, 2_200_000] });
    expect(h.plotArea().x).toEqual([2_100_000, 2_200_000]);
    expect(h.plotArea().y).toEqual([2_100_000, 2_200_000]);
    // yDomain alone sets the square too; past the map it stays inside.
    h.setOptions({ xDomain: null, yDomain: [2_450_000, 2_600_000] });
    expect(h.plotArea().x).toEqual([2_350_000, 2_500_000]);
  });

  it("reports a zoom through onView", () => {
    const el = box();
    const views: AxisView[] = [];
    const h = keep(
      createHic(el, {
        data: data(),
        options: { onView: (v) => views.push(v) },
      }),
    );
    const a = h.plotArea();
    const r = el.getBoundingClientRect();
    const canvas = el.querySelector("canvas") as HTMLCanvasElement;
    wheel(
      canvas,
      r.left + a.left + a.width / 2,
      r.top + a.top + a.height / 2,
      -100,
    );
    expect(views.length).toBe(1);
    expect(views[0]?.x).toEqual(h.plotArea().x);
    const x = views[0]?.x as [number, number];
    expect(x[1] - x[0]).toBeLessThan(500_000);
    h.resetView();
    expect(views[1]?.x).toEqual([2_000_000, 2_500_000]);
  });

  it("reads bins on a map with no coordinates", () => {
    const el = box();
    const h = keep(
      createHic(el, {
        data: {
          columns: { values: new Float32Array(16).fill(1) },
          meta: { n: 4 },
        },
        options: { xDomain: [1, 3] },
      }),
    );
    // A view takes 4 bins at the least: here, the whole map.
    expect(h.plotArea().x).toEqual([0, 4]);
  });
});

describe("the clustermap for a stack", () => {
  it("gives its leaf order and the rect of its cells", () => {
    const el = box(700, 600);
    const values: number[] = [];
    const nc = 6;
    const nr = 8;
    for (let i = 0; i < nr; i += 1) {
      for (let j = 0; j < nc; j += 1)
        values.push((j % 2 ? 5 : -5) + i * 0.1 + j * 0.01);
    }
    const colLabels = Array.from({ length: nc }, (_, j) => `col${j}`);
    const cm = keep(
      createClustermap(el, {
        data: {
          columns: { values },
          meta: { nrows: nr, ncols: nc, colLabels },
        },
      }),
    );
    const order = cm.leafOrder();
    expect(order?.rows.slice().sort((a, b) => a - b)).toEqual([
      0, 1, 2, 3, 4, 5, 6, 7,
    ]);
    expect(order?.columns.slice().sort((a, b) => a - b)).toEqual([
      0, 1, 2, 3, 4, 5,
    ]);
    // The column labels are drawn left to right in the leaf order.
    const labels = Array.from(el.querySelectorAll("svg text"))
      .filter((t) => /^col\d$/.test(t.textContent ?? ""))
      .map((t) => ({ text: t.textContent, x: t.getBoundingClientRect().left }))
      .sort((a, b) => a.x - b.x)
      .map((t) => t.text);
    expect(labels).toEqual(order?.columns.map((j) => `col${j}`));
    const area = cm.plotArea();
    expect(area.width).toBeGreaterThan(100);
    expect(area.x).toBeUndefined();
    // Without data there is no order.
    const empty = keep(createClustermap(box(), {}));
    expect(empty.leafOrder()).toBeNull();
  });
});

describe("the lollipop plot for a stack", () => {
  it("gives its residues from 1 to the protein length across its area", () => {
    const el = box(800, 400);
    const lp = keep(
      createLollipop(el, {
        data: {
          columns: { position: [1, 250], count: [2, 3] },
          meta: { length: 250 },
        },
      }),
    );
    const area = lp.plotArea();
    expect(area.x).toEqual([1, 250]);
    expect(area.width).toBeGreaterThan(500);
    expect(area.left).toBeGreaterThan(0);
    expect(area.left + area.width).toBeLessThan(800);
  });
});
