import { afterEach, describe, expect, it } from "vitest";
import {
  type TrackInstance,
  type TrackOptions,
  createTrack,
} from "../../src/components/track.js";
import { type PlotomicsData, formatValue } from "../../src/core/index.js";
import type { AxisView } from "../../src/core/stack.js";
import { canvasPNG, drawnPixels } from "./helpers.js";

// The track: bars, a line or an area along an axis of numbers or slots,
// drawn per pixel column past one item per pixel, with an exact tooltip,
// a zoom that reports its range, a range from outside, and both exports.

let tracks: TrackInstance[] = [];
afterEach(() => {
  for (const t of tracks) t.destroy();
  tracks = [];
  document.body.replaceChildren();
});

function box(width = 800, height = 240): HTMLElement {
  const el = document.createElement("div");
  el.style.cssText = `width:${width}px;height:${height}px;`;
  document.body.appendChild(el);
  return el;
}

function make(
  el: HTMLElement,
  data: PlotomicsData,
  options: Partial<TrackOptions> = {},
): TrackInstance {
  const t = createTrack(el, { data, options });
  tracks.push(t);
  return t;
}

/** The plot area in page px. */
function pageArea(t: TrackInstance, el: HTMLElement) {
  const a = t.plotArea();
  const r = el.getBoundingClientRect();
  return { ...a, left: r.left + a.left, top: r.top + a.top };
}

function hover(el: HTMLElement, x: number, y: number): string {
  el.dispatchEvent(
    new MouseEvent("mousemove", { clientX: x, clientY: y, bubbles: true }),
  );
  const tip = Array.from(el.children).find((c) => c.tagName === "DIV") as
    | HTMLElement
    | undefined;
  return tip && tip.style.opacity === "1" ? tip.innerHTML : "";
}

const wheel = (el: HTMLElement, x: number, y: number, deltaY: number) =>
  el.querySelector("canvas")?.dispatchEvent(
    new WheelEvent("wheel", {
      deltaY,
      clientX: x,
      clientY: y,
      bubbles: true,
      cancelable: true,
    }),
  );

const texts = (el: HTMLElement) =>
  Array.from(el.querySelectorAll("svg text")).map((t) => t.textContent ?? "");

/** The pixels of a canvas as [r, g, b, a] rows, in canvas px. */
async function pixels(el: HTMLElement) {
  const canvas = el.querySelector("canvas") as HTMLCanvasElement;
  const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
  const k = canvas.width / canvas.getBoundingClientRect().width;
  return { data: ctx.getImageData(0, 0, canvas.width, canvas.height), k };
}

describe("createTrack", () => {
  it("draws a bar per slot, over the slots 0 to n", async () => {
    const el = box();
    const label = ["a", "b", "c", "d", "e"];
    const t = make(el, { columns: { y: [3, 1, 4, 1, 5], label } });
    const area = t.plotArea();
    expect(area.x).toEqual([0, 5]);
    expect(area.width).toBeGreaterThan(600);
    const png = await canvasPNG(el);
    expect(await drawnPixels(png as Blob)).toBeGreaterThan(1000);
    // The plot next to a track labels its slots, so the track does not,
    // unless asked to.
    expect(texts(el)).toContain("0");
    expect(texts(el)).not.toContain("a");
    t.setOptions({ positionAxis: true });
    expect(texts(el)).toEqual(expect.arrayContaining(label));
  });

  it("reads the exact value under the pointer, as the tooltip", () => {
    const el = box();
    const y = [0.125, 2.5, 1234567.5, Number.NaN];
    const t = make(el, { columns: { y, label: ["a", "b", "c", "d"] } });
    const a = pageArea(t, el);
    const at = (k: number) =>
      hover(el, a.left + ((k + 0.5) / 4) * a.width, a.top + a.height - 1);
    expect(at(1)).toContain("b");
    expect(at(1)).toContain(formatValue(2.5));
    expect(at(2)).toContain(formatValue(1234567.5));
    // A missing value reads NA.
    expect(at(3)).toContain("NA");
  });

  it("draws a million points per pixel column and keeps a one-point peak", async () => {
    const el = box(1000, 240);
    const n = 1_000_000;
    const x = new Float64Array(n);
    const y = new Float32Array(n);
    for (let i = 0; i < n; i += 1) {
      x[i] = 1e8 + i * 10;
      y[i] = 1 + (i % 7) * 0.1;
    }
    const peak = 654_321;
    y[peak] = 100;
    const t = make(el, { columns: { x, y } }, { type: "line" });
    const a = t.plotArea();
    expect(a.x?.[0]).toBe(1e8);
    expect(a.x?.[1]).toBe(1e8 + (n - 1) * 10);
    // The line reaches the top of the plot area at the peak, and nowhere
    // else: the gridline there is lighter than the line.
    const { data, k } = await pixels(el);
    const pa = pageArea(t, el);
    const cr = (
      el.querySelector("canvas") as HTMLCanvasElement
    ).getBoundingClientRect();
    const colOf = (i: number) =>
      Math.round((pa.left + (i / (n - 1)) * pa.width - cr.left) * k);
    const top = Math.round((pa.top - cr.top) * k);
    const solid = (col: number) => {
      let count = 0;
      for (let c = col - 3 * k; c <= col + 3 * k; c += 1) {
        for (let r = top; r < top + 6 * k; r += 1) {
          if (data.data[(r * data.width + Math.round(c)) * 4 + 3] === 255)
            count += 1;
        }
      }
      return count;
    };
    expect(solid(colOf(peak))).toBeGreaterThan(0);
    expect(solid(colOf(200_000))).toBe(0);
    // The tooltip names the nearest point, at its exact position.
    const want = 500_000;
    const tip = hover(
      el,
      pa.left + (want / (n - 1)) * pa.width,
      pa.top + pa.height / 2,
    );
    const shown = /position: ([\d,]+)/.exec(tip)?.[1]?.replace(/,/g, "");
    const index = (Number(shown) - 1e8) / 10;
    // Within the points under one pixel of the pointer.
    expect(Math.abs(index - want)).toBeLessThanOrEqual(n / pa.width + 1);
    expect(tip).toContain(`value: ${formatValue(y[index] as number)}`);
  });

  it("draws 5,000 bars", async () => {
    const el = box(1000, 240);
    const y = Array.from({ length: 5000 }, (_, i) => 1 + Math.sin(i / 50));
    const t = make(el, { columns: { y } });
    expect(t.plotArea().x).toEqual([0, 5000]);
    const png = await canvasPNG(el);
    expect(await drawnPixels(png as Blob)).toBeGreaterThan(20_000);
  });

  it("sorts positions given in any order", () => {
    const el = box();
    const t = make(
      el,
      {
        columns: { x: [30, 10, 20], y: [3, 1, 2], label: ["c", "a", "b"] },
      },
      { type: "line" },
    );
    expect(t.plotArea().x).toEqual([10, 30]);
    const a = pageArea(t, el);
    expect(hover(el, a.left + 1, a.top + a.height / 2)).toContain("a");
    expect(hover(el, a.left + a.width - 1, a.top + a.height / 2)).toContain(
      "c",
    );
    // Numeric positions get an axis with tick labels.
    expect(texts(el)).toEqual(expect.arrayContaining(["10", "20", "30"]));
  });

  it("zooms with the wheel, reports the range, and resets with a double-click", () => {
    const el = box();
    const views: AxisView[] = [];
    const t = make(
      el,
      { columns: { y: Array.from({ length: 100 }, (_, i) => i) } },
      { onView: (v) => views.push(v) },
    );
    const a = pageArea(t, el);
    wheel(el, a.left + a.width / 2, a.top + a.height / 2, -500);
    const x = t.plotArea().x as [number, number];
    expect(x[1] - x[0]).toBeLessThan(100);
    expect(views[views.length - 1]?.x).toEqual(x);
    const reset = el.querySelector(
      'button[aria-label="Reset view"]',
    ) as HTMLButtonElement;
    expect(reset.hidden).toBe(false);
    el.querySelector("canvas")?.dispatchEvent(
      new MouseEvent("dblclick", { bubbles: true }),
    );
    expect(t.plotArea().x).toEqual([0, 100]);
    expect(views[views.length - 1]?.x).toEqual([0, 100]);
    expect(reset.hidden).toBe(true);
    // With zoom off the wheel does nothing.
    t.setOptions({ zoom: false });
    wheel(el, a.left + a.width / 2, a.top + a.height / 2, -500);
    expect(t.plotArea().x).toEqual([0, 100]);
  });

  it("shows a range given from outside, past its own positions too", () => {
    const el = box();
    const t = make(el, { columns: { y: [1, 2, 3, 4] } }, { xDomain: [1, 3] });
    expect(t.plotArea().x).toEqual([1, 3]);
    expect(t.plotArea().anyRange).toBe(true);
    t.setOptions({ xDomain: [-2, 6] });
    expect(t.plotArea().x).toEqual([-2, 6]);
    // The value axis takes a fixed range too.
    t.setOptions({ yDomain: [0, 100] });
    expect(texts(el)).toContain("100");
    // New data shows all of it again.
    t.setData({ columns: { y: [1, 2] } });
    expect(t.plotArea().x).toEqual([0, 2]);
  });

  it("runs the positions down a vertical track", () => {
    const el = box(200, 600);
    const t = make(
      el,
      { columns: { y: [5, 1, 3] } },
      { orientation: "vertical", xLabel: "mean" },
    );
    const area = t.plotArea();
    expect(area.y).toEqual([0, 3]);
    expect(area.x).toBeUndefined();
    expect(area.height).toBeGreaterThan(area.width);
    expect(texts(el)).toContain("mean");
    const a = pageArea(t, el);
    // Slot 0 is at the top; its bar runs right from the baseline.
    expect(hover(el, a.left + 2, a.top + a.height / 6)).toContain(
      formatValue(5),
    );
    t.setOptions({ yDomain: [1, 2] });
    expect(t.plotArea().y).toEqual([1, 2]);
  });

  it("colours the groups from the theme, with a legend that fades the others", async () => {
    const el = box();
    const t = make(
      el,
      {
        columns: { y: [4, 4, 4, 4], group: ["a", "a", "b", "b"] },
        meta: { groups: ["b", "a"] },
      },
      {
        legendTitle: "condition",
        theme: { categorical: ["#ff0000", "#0000ff"] },
      },
    );
    expect(texts(el)).toEqual(expect.arrayContaining(["condition", "a", "b"]));
    expect(t.stackLegend()?.items.map((i) => [i.key, i.color])).toEqual([
      ["b", "#ff0000"],
      ["a", "#0000ff"],
    ]);
    const { data } = await pixels(el);
    let red = 0;
    let blue = 0;
    for (let i = 0; i < data.data.length; i += 4) {
      if (
        data.data[i] === 255 &&
        data.data[i + 2] === 0 &&
        data.data[i + 3] === 255
      )
        red += 1;
      if (
        data.data[i] === 0 &&
        data.data[i + 2] === 255 &&
        data.data[i + 3] === 255
      )
        blue += 1;
    }
    expect(red).toBeGreaterThan(100);
    expect(blue).toBeGreaterThan(100);
    // Focus on one group fades the other's bars.
    t.focusGroup("a");
    const faded = await pixels(el);
    let solidRed = 0;
    for (let i = 0; i < faded.data.data.length; i += 4) {
      if (
        faded.data.data[i] === 255 &&
        faded.data.data[i + 2] === 0 &&
        faded.data.data[i + 3] === 255
      )
        solidRed += 1;
    }
    expect(solidRed).toBe(0);
    t.setOptions({ legendPosition: "none" });
    expect(texts(el)).not.toContain("condition");
  });

  it("draws the slots in an order given, and does not zoom then", () => {
    const el = box();
    const t = make(el, { columns: { y: [1, 2, 3], label: ["a", "b", "c"] } });
    t.setOrder([2, 0, 1]);
    const a = pageArea(t, el);
    const at = (k: number) =>
      hover(el, a.left + ((k + 0.5) / 3) * a.width, a.top + a.height - 1);
    expect(at(0)).toContain("c");
    expect(at(1)).toContain("a");
    wheel(el, a.left + a.width / 2, a.top + a.height / 2, -500);
    expect(t.plotArea().x).toEqual([0, 3]);
    // An order that does not name each item once is not taken.
    t.setOrder([0, 0, 1]);
    expect(at(0)).toContain("a");
    t.setOrder(null);
    expect(at(0)).toContain("a");
  });

  it("exports the marks and the axes as SVG and PNG", async () => {
    const el = box(600, 240);
    const t = make(
      el,
      { columns: { y: [1, 2, 3] } },
      { yLabel: "depth", title: "Coverage" },
    );
    const svg = t.exportSVG?.() ?? "";
    const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
    expect(doc.documentElement.getAttribute("width")).toBe("600");
    expect(doc.querySelector("image")?.getAttribute("href")).toMatch(
      /^data:image\/png/,
    );
    const words = Array.from(doc.querySelectorAll("text")).map(
      (n) => n.textContent,
    );
    expect(words).toEqual(expect.arrayContaining(["depth", "Coverage"]));
    const png = await t.exportPNG?.(1);
    const bitmap = await createImageBitmap(png as Blob);
    expect(bitmap.width).toBe(
      Math.round(600 * Math.min(2, window.devicePixelRatio || 1)),
    );
    bitmap.close();
  });

  it("keeps the value labels at the ends of the axis inside its element", () => {
    const inside = (el: HTMLElement) => {
      const r = el.getBoundingClientRect();
      const boxes = Array.from(el.querySelectorAll("svg text")).map((t) =>
        t.getBoundingClientRect(),
      );
      expect(boxes.length).toBeGreaterThan(1);
      for (const b of boxes) {
        expect(b.left).toBeGreaterThanOrEqual(r.left - 1);
        expect(b.right).toBeLessThanOrEqual(r.right + 1);
        expect(b.top).toBeGreaterThanOrEqual(r.top - 1);
        expect(b.bottom).toBeLessThanOrEqual(r.bottom + 1);
      }
    };
    // No padding, as in a stack, where a plot next to another has none.
    const theme = { padding: 0 };
    const h = box(400, 120);
    make(h, { columns: { y: [0, 5, 10] } }, { theme });
    inside(h);
    const v = box(160, 300);
    make(
      v,
      { columns: { y: [-5000, 5000, 10000] } },
      { orientation: "vertical", theme },
    );
    inside(v);
  });

  it("follows a resize and leaves nothing behind", () => {
    const el = box(800, 240);
    const t = make(el, { columns: { y: [1, 2, 3] } });
    const before = t.plotArea().width;
    t.resize(400, 200);
    expect(t.plotArea().width).toBeLessThan(before);
    t.destroy();
    expect(el.querySelector("canvas")).toBeNull();
    // A second destroy does nothing.
    t.destroy();
  });
});
