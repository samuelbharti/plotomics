import { afterEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { createDotplot } from "../../src/components/dotplot.js";
import {
  type ViolinOptions,
  createViolin,
} from "../../src/components/violin.js";
import {
  type PlotomicsData,
  type PlotomicsInstance,
  defaultTheme,
  ramp,
  textSizes,
} from "../../src/core/index.js";

/** The size of row and group labels at the default theme. */
const LABEL = textSizes(defaultTheme).label;

function container(width = 600, height = 400) {
  const el = document.createElement("div");
  el.style.cssText = `width:${width}px;height:${height}px;`;
  document.body.appendChild(el);
  return el;
}

function hoverAt(el: HTMLElement, x: number, y: number): string {
  const r = el.getBoundingClientRect();
  el.dispatchEvent(
    new MouseEvent("mousemove", {
      clientX: r.left + x,
      clientY: r.top + y,
      bubbles: true,
    }),
  );
  const tip = Array.from(el.children).find((c) => c.tagName === "DIV") as
    | HTMLElement
    | undefined;
  return tip && tip.style.opacity === "1" ? (tip.textContent ?? "") : "";
}

function svgTexts(el: HTMLElement): string[] {
  return Array.from(el.querySelectorAll("svg text")).map(
    (t) => t.textContent ?? "",
  );
}

function pixel(el: HTMLElement, x: number, y: number): number[] {
  const canvas = el.querySelector("canvas") as HTMLCanvasElement;
  const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
  const ratio = canvas.width / canvas.clientWidth;
  const d = ctx.getImageData(
    Math.floor(x * ratio),
    Math.floor(y * ratio),
    1,
    1,
  ).data;
  return [d[0] as number, d[1] as number, d[2] as number];
}

let instances: PlotomicsInstance<unknown>[] = [];
afterEach(() => {
  for (const i of instances) i.destroy();
  instances = [];
  document.body.replaceChildren();
});

describe("dotplot with missing values", () => {
  // R sends NA and NaN as null.
  const data = {
    columns: {
      gene: ["A", "B", "A", "B"],
      cluster: ["x", "x", "y", "y"],
      pct: [80, 100, 20, 90],
      value: [1, null, 2, 3] as unknown as number[],
    },
  };

  it("renders, keeps the scale finite and draws the missing dot as a ring", () => {
    const el = container();
    instances.push(createDotplot(el, { data }));
    const texts = svgTexts(el);
    // The colour bar runs from the finite minimum to the maximum.
    expect(texts).toContain("1.0");
    expect(texts).toContain("3.0");
    expect(texts).toContain("no value");
    // B in x is the missing one: inside it is background, its rim is ink.
    // The gridline runs through its centre, so look 4 px above it.
    const svg = el.querySelector("svg") as SVGSVGElement;
    const labels = Array.from(svg.querySelectorAll("text"));
    const b = labels.find((t) => t.textContent === "B") as SVGTextElement;
    const x = labels.find((t) => t.textContent === "x") as SVGTextElement;
    const cy = Number(b.getAttribute("y")) - 3;
    const cx = Number(x.getAttribute("x"));
    expect(pixel(el, cx, cy - 4)).toEqual([255, 255, 255]);
    // The rim of the ring carries ink: scan right from inside it.
    let rim = false;
    for (let dx = 1; dx < 30 && !rim; dx += 1) {
      const [r, g, b] = pixel(el, cx + dx, cy - 4);
      rim = !(r === 255 && g === 255 && b === 255);
    }
    expect(rim).toBe(true);
    expect(hoverAt(el, cx, cy)).toContain("mean expression NA");
  });
});

describe("dotplot with a given domain that has a missing end", () => {
  it("falls back to the data for that end and still draws", () => {
    const el = container();
    const data = {
      columns: {
        gene: ["A", "B"],
        cluster: ["x", "x"],
        pct: [80, 100],
        value: [1, 3],
      },
    };
    instances.push(
      createDotplot(el, {
        data,
        options: { valueDomain: [null, 5] as unknown as [number, number] },
      }),
    );
    // The colour bar runs from 1 to 5, labelled 1, 2, 3, 4 and 5.
    const texts = svgTexts(el);
    expect(texts).toContain("1");
    expect(texts).toContain("5");
  });
});

/** The colour bar's labels: numbers in the SVG that are not percentages. */
function barLabels(el: HTMLElement): SVGTextElement[] {
  return (
    Array.from(el.querySelectorAll("svg text")) as SVGTextElement[]
  ).filter((t) => /^-?\d+(\.\d+)?$/.test(t.textContent ?? ""));
}

/** RGB of a PNG at a point given in CSS px of a widget `cssWidth` wide. */
async function pngPixel(
  png: Blob,
  cssWidth: number,
  x: number,
  y: number,
): Promise<number[]> {
  const bitmap = await createImageBitmap(png);
  const k = bitmap.width / cssWidth;
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  const d = ctx.getImageData(Math.floor(x * k), Math.floor(y * k), 1, 1).data;
  return [d[0] as number, d[1] as number, d[2] as number];
}

/** The widget as the screen shows it, as a PNG. */
async function screenPNG(el: HTMLElement): Promise<Blob> {
  const shot = await page.screenshot({ element: el, save: false });
  const bytes = Uint8Array.from(atob(shot), (c) => c.charCodeAt(0));
  return new Blob([bytes], { type: "image/png" });
}

const far = (a: number[], b: number[]) =>
  Math.max(...a.map((v, i) => Math.abs(v - (b[i] as number))));

/**
 * Where the plot box sits in the element: the layers, and every coordinate
 * they draw at, start inside the theme padding.
 */
function boxOffset(el: HTMLElement): { x: number; y: number } {
  const box = (
    el.querySelector("svg") as SVGSVGElement
  ).getBoundingClientRect();
  const e = el.getBoundingClientRect();
  return { x: box.left - e.left, y: box.top - e.top };
}

describe("dotplot colour bar", () => {
  const four = (value: number[]) => ({
    columns: {
      gene: ["A", "B", "A", "B"],
      cluster: ["x", "x", "y", "y"],
      pct: [100, 100, 100, 100],
      value,
    },
  });

  it("labels round values with the decimals the step needs", () => {
    // Before the fix a domain of [0, 0.004] read "0.00" at both ends.
    const el = container();
    instances.push(createDotplot(el, { data: four([0, 0.001, 0.003, 0.004]) }));
    const labels = barLabels(el).map((t) => t.textContent);
    expect(labels).toEqual(["0.000", "0.001", "0.002", "0.003", "0.004"]);
  });

  it("gives every label of a bar the same decimals", () => {
    // Before the fix the bar from 0 to 3 read "3.0" and "0.00".
    const el = container();
    instances.push(
      createDotplot(el, {
        data: four([0.2, 1, 2, 2.9]),
        options: { valueDomain: [0, 3] },
      }),
    );
    const labels = barLabels(el).map((t) => t.textContent ?? "");
    expect(labels).toEqual(["0", "1", "2", "3"]);
    const decimals = labels.map((s) => s.split(".")[1]?.length ?? 0);
    expect(new Set(decimals).size).toBe(1);
  });

  it("centres each label on its value along the bar", () => {
    const el = container();
    instances.push(createDotplot(el, { data: four([1, 2, 3, 5]) }));
    const at = (s: string) =>
      Number(
        barLabels(el)
          .find((t) => t.textContent === s)
          ?.getAttribute("y"),
      );
    expect(at("3")).toBeCloseTo((at("1") + at("5")) / 2, 1);
    expect(at("2")).toBeCloseTo((3 * at("1") + at("5")) / 4, 1);
  });

  it("titles the bar mean expression when no label is given, as R and Python do", () => {
    const el = container();
    instances.push(createDotplot(el, { data: four([1, 2, 3, 4]) }));
    const texts = svgTexts(el);
    expect(texts).toContain("mean expression");
    expect(texts).not.toContain("value");
    const svg = el.querySelector("svg") as SVGSVGElement;
    const labels = Array.from(svg.querySelectorAll("text"));
    const a = labels.find((t) => t.textContent === "A") as SVGTextElement;
    const x = labels.find((t) => t.textContent === "x") as SVGTextElement;
    const tip = hoverAt(
      el,
      Number(x.getAttribute("x")),
      Number(a.getAttribute("y")) - 3,
    );
    expect(tip).toMatch(/mean expression 1(<|$)/);
  });

  /** Colour of a dot of group x, 4 px above its centre, off the gridline. */
  const dotColour = (el: HTMLElement, gene: string) => {
    const labels = Array.from(
      (el.querySelector("svg") as SVGSVGElement).querySelectorAll("text"),
    );
    const at = (s: string) =>
      labels.find((t) => t.textContent === s) as SVGTextElement;
    return pixel(
      el,
      Number(at("x").getAttribute("x")),
      Number(at(gene).getAttribute("y")) - 0.35 * LABEL - 4,
    );
  };
  const two = (value: number[]) => ({
    columns: {
      gene: ["A", "B"],
      cluster: ["x", "x"],
      pct: [100, 100],
      value,
    },
  });

  it("draws values too close for a round step as it draws equal values", {
    timeout: 10_000,
  }, () => {
    // The tick loop for 0.3 to 0.1 + 0.2 once never ended. After that fix
    // the bar had one label at an end, and the two dots took the two ends
    // of the ramp.
    for (const [a, b] of [
      [0.3, 0.1 + 0.2],
      // As R sends 8 and 8 + 2e-15.
      [8, 8.000000000000002],
    ] as const) {
      const near = container();
      const same = container();
      instances.push(
        createDotplot(near, { data: two([a, b]) }),
        createDotplot(same, { data: two([a, a]) }),
      );
      const placed = (el: HTMLElement) =>
        barLabels(el).map((t) => [t.textContent, t.getAttribute("y")]);
      expect(placed(near).length).toBeGreaterThan(1);
      expect(placed(near)).toEqual(placed(same));
      expect(far(dotColour(near, "A"), dotColour(near, "B"))).toBeLessThan(4);
    }
  });

  it("puts the one label of a flat domain in the middle of the bar", () => {
    // Before the fix a valueDomain of 0.3 to 0.1 + 0.2 put "0.3" at the top
    // of the bar and the two dots at the two ends of the ramp.
    const el = container();
    instances.push(
      createDotplot(el, {
        data: two([0.3, 0.1 + 0.2]),
        options: { valueDomain: [0.3, 0.1 + 0.2] },
      }),
    );
    const only = barLabels(el);
    expect(only.map((t) => t.textContent)).toEqual(["0.3"]);
    // The bar is one gradient rect, in the group of its label.
    const bar = Array.from(el.querySelectorAll("svg rect")).find((r) =>
      (r.getAttribute("fill") ?? "").startsWith("url("),
    ) as SVGRectElement;
    const top = Number(bar.getAttribute("y"));
    const bottom = top + Number(bar.getAttribute("height"));
    const centre = Number(only[0]?.getAttribute("y")) - 0.35 * LABEL;
    expect(centre).toBeCloseTo((top + bottom) / 2, 0);
    const rgb = (hex: string) =>
      [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
    const middle = rgb(ramp("viridis")(0.5));
    expect(far(dotColour(el, "A"), middle)).toBeLessThan(4);
    expect(far(dotColour(el, "B"), middle)).toBeLessThan(4);
  });

  it("follows a reversed domain with the labels and the dots", () => {
    // Before the fix every label sat at the middle of the bar and every
    // dot took the middle colour.
    const el = container();
    instances.push(
      createDotplot(el, {
        data: four([1, 2, 3, 5]),
        options: { valueDomain: [5, 1] },
      }),
    );
    const at = (s: string) =>
      Number(
        barLabels(el)
          .find((t) => t.textContent === s)
          ?.getAttribute("y"),
      );
    // The top of the bar is the high end of the domain, here 1.
    expect(at("1")).toBeLessThan(at("3"));
    expect(at("3")).toBeLessThan(at("5"));
    expect(at("3")).toBeCloseTo((at("1") + at("5")) / 2, 6);
    // Gene A in x has the value 1, gene B in y the value 5. Look 4 px above
    // each centre, off the gridline.
    const labels = Array.from(
      (el.querySelector("svg") as SVGSVGElement).querySelectorAll("text"),
    );
    const place = (s: string) =>
      labels.find((t) => t.textContent === s) as SVGTextElement;
    const dot = (gene: string, group: string) =>
      pixel(
        el,
        Number(place(group).getAttribute("x")),
        Number(place(gene).getAttribute("y")) - 0.35 * LABEL - 4,
      );
    const rgb = (hex: string) =>
      [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
    const paint = ramp("viridis");
    expect(far(dot("A", "x"), rgb(paint(1)))).toBeLessThan(4);
    expect(far(dot("B", "y"), rgb(paint(0)))).toBeLessThan(4);
  });
});

describe("dotplot gridlines", () => {
  const data = {
    columns: {
      gene: ["A", "B", "A", "B"],
      cluster: ["x", "x", "y", "y"],
      pct: [100, 100, 100, 100],
      value: [1, 2, 3, 4],
    },
  };

  /** Centre of the dot of gene A in group x, in CSS px. */
  function centreA(el: HTMLElement): { cx: number; cy: number } {
    const labels = Array.from(
      (el.querySelector("svg") as SVGSVGElement).querySelectorAll("text"),
    );
    const a = labels.find((t) => t.textContent === "A") as SVGTextElement;
    const x = labels.find((t) => t.textContent === "x") as SVGTextElement;
    // The row label's baseline is 0.35 of the label size below it.
    return {
      cx: Number(x.getAttribute("x")),
      cy: Number(a.getAttribute("y")) - 0.35 * LABEL,
    };
  }

  /**
   * Whether the gridline is drawn under the dot in `png`: the pixels across
   * the dot's centre, where the gridline runs, have the dot's colour, and
   * the gridline shows beside the dot.
   */
  async function gridUnderDot(el: HTMLElement, png: Blob) {
    const { cx, cy } = centreA(el);
    const fill = pixel(el, cx, cy - 5);
    const o = boxOffset(el);
    const across = [];
    for (let dy = -2; dy <= 2; dy += 1) {
      across.push(far(await pngPixel(png, 400, cx + o.x, cy + dy + o.y), fill));
    }
    let beside = 255;
    for (let dy = -2; dy <= 2; dy += 1) {
      const p = await pngPixel(png, 400, cx + 30 + o.x, cy + dy + o.y);
      beside = Math.min(beside, far(p, [0xe5, 0xe7, 0xeb]));
    }
    return { across: Math.max(...across), beside };
  }

  it("draws the gridlines under the dots on screen and in the PNG", async () => {
    // Before the fix the gridlines were SVG lines over the canvas, so a
    // pale line crossed every dot.
    const el = container(400, 300);
    const plot = createDotplot(el, { data, options: { showLegend: false } });
    instances.push(plot);
    for (const png of [await screenPNG(el), await plot.exportPNG?.(1)]) {
      const r = await gridUnderDot(el, png as Blob);
      expect(r.across).toBeLessThan(12);
      expect(r.beside).toBeLessThan(12);
    }
  });

  it("keeps the gridlines under the dots in the SVG export", () => {
    const el = container(400, 300);
    const plot = createDotplot(el, { data, options: { showLegend: false } });
    instances.push(plot);
    const doc = new DOMParser().parseFromString(
      plot.exportSVG?.() ?? "",
      "image/svg+xml",
    );
    const nodes = Array.from(doc.documentElement.children);
    const image = nodes.findIndex((n) => n.localName === "image");
    expect(image).toBeGreaterThanOrEqual(0);
    const gridAfter = nodes
      .slice(image + 1)
      .filter((n) => n.getAttribute("stroke") === "#e5e7eb");
    expect(gridAfter).toEqual([]);
  });

  it("draws no gridline with showGrid off", async () => {
    const el = container(400, 300);
    const plot = createDotplot(el, {
      data,
      options: { showLegend: false, showGrid: false },
    });
    instances.push(plot);
    const { cx, cy } = centreA(el);
    for (let dy = -2; dy <= 2; dy += 1) {
      expect(pixel(el, cx + 30, cy + dy)).toEqual([255, 255, 255]);
    }
  });
});

describe("violin value axis and missing medians", () => {
  const data = {
    columns: {
      feature: ["CD3E", "CD3E", "MS4A1", "MS4A1"],
      group: ["T", "B", "T", "B"],
    },
    meta: {
      grid: [0, 1, 2],
      // Each row has its own range: 0 to 10 and 0 to 2.5.
      grids: [0, 5, 10, 0, 1.25, 2.5],
      density: [0, 1, 0, 0, 0.5, 0, 0, 1, 0, 0, 0.2, 0],
      median: [5, null, 1, 1.5] as unknown as number[],
    },
  };

  it("labels each row with its own range", () => {
    const el = container();
    instances.push(createViolin(el, { data }));
    const texts = svgTexts(el);
    // Round values of each row, in the format its step needs.
    expect(texts).toContain("10");
    expect(texts).toContain("2.5");
    expect(texts).toContain("0");
    expect(texts).toContain("0.0");
  });

  it("labels round values of a row in one format, each at its value", () => {
    // Before the fix the axis printed its raw ends, each in its own
    // format: "4.02" over "-2.9".
    const el = container(800, 700);
    instances.push(
      createViolin(el, {
        data: {
          columns: { feature: ["CD3D", "CD3D"], group: ["T", "B"] },
          meta: {
            grid: [-2.9, 0.56, 4.02],
            density: [0.2, 1, 0.1, 0.1, 1, 0.2],
          },
        },
      }),
    );
    const labels = Array.from(
      el.querySelectorAll('svg text[text-anchor="start"]'),
    ) as SVGTextElement[];
    const texts = labels.map((t) => t.textContent ?? "");
    expect(texts).toEqual(["-2", "0", "2", "4"]);
    // Each value has a short tick at its place: evenly spaced, the highest
    // at the top, and its label beside it.
    const ticks = (
      Array.from(el.querySelectorAll("svg line")) as SVGLineElement[]
    )
      .filter(
        (l) =>
          Number(l.getAttribute("x2")) - Number(l.getAttribute("x1")) === 4,
      )
      .map((l) => Number(l.getAttribute("y1")));
    expect(ticks).toHaveLength(4);
    const steps = ticks.slice(1).map((y, i) => (ticks[i] as number) - y);
    for (const s of steps) expect(s).toBeCloseTo(steps[0] as number, 6);
    expect(steps[0]).toBeGreaterThan(0);
    // 0 sits 2.9 / 6.92 of the way up the row's grid.
    const top = Number(
      (el.querySelector("svg line") as SVGLineElement).getAttribute("y1"),
    );
    labels.forEach((t, i) => {
      const middle = Number(t.getAttribute("y")) - 0.35 * LABEL;
      expect(Math.abs(middle - (ticks[i] as number))).toBeLessThanOrEqual(
        0.4 * LABEL,
      );
    });
    expect(top).toBeLessThan(ticks[3] as number);
    // A label at an end of a row stays inside it.
    const tight = container(400, 260);
    instances.push(
      createViolin(tight, {
        data: {
          columns: {
            feature: ["A", "A", "B", "B"],
            group: ["T", "B", "T", "B"],
          },
          meta: {
            grid: [0, 5, 10],
            density: [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0],
          },
        },
        options: { theme: { fontSize: 16 } },
      }),
    );
    // The box of a label, trimmed to one em across its line, as the text
    // size tests measure it.
    const boxes = (
      Array.from(
        tight.querySelectorAll('svg text[text-anchor="start"]'),
      ) as SVGTextElement[]
    )
      .map((t) => {
        const r = t.getBoundingClientRect();
        const trim = 0.18 * Number(t.getAttribute("font-size"));
        return { top: r.top + trim, bottom: r.bottom - trim };
      })
      .sort((a, b) => a.top - b.top);
    expect(boxes.length).toBeGreaterThan(2);
    for (let i = 1; i < boxes.length; i += 1) {
      expect(boxes[i]?.top as number).toBeGreaterThanOrEqual(
        (boxes[i - 1]?.bottom as number) - 0.5,
      );
    }
  });

  it("says no data for a missing median and does not throw", () => {
    const el = container();
    instances.push(createViolin(el, { data }));
    const svg = el.querySelector("svg") as SVGSVGElement;
    const labels = Array.from(svg.querySelectorAll("text"));
    const row = labels.find((t) => t.textContent === "CD3E") as SVGTextElement;
    const grp = labels.find((t) => t.textContent === "B") as SVGTextElement;
    const tip = hoverAt(
      el,
      Number(grp.getAttribute("x")),
      Number(row.getAttribute("y")) - 3,
    );
    expect(tip).toContain("CD3E");
    expect(tip).toContain("no data");
  });

  it("draws no median tick for a missing median", () => {
    // A null median used to draw a background-coloured tick at value 0,
    // the bottom of the row. The bottom of B's violin must keep its colour.
    const el = container(400, 300);
    const one = {
      columns: { feature: ["CD3E", "CD3E"], group: ["T", "B"] },
      meta: {
        grid: [0, 1, 2],
        density: [1, 1, 1, 1, 1, 1],
        median: [1, null] as unknown as number[],
      },
    };
    instances.push(createViolin(el, { data: one }));
    const svg = el.querySelector("svg") as SVGSVGElement;
    const labels = Array.from(svg.querySelectorAll("text"));
    const b = labels.find((n) => n.textContent === "B") as SVGTextElement;
    // The label of the lowest value, 0, sits on the bottom of the row.
    const zero = labels.find((n) =>
      /^0(\.0+)?$/.test(n.textContent ?? ""),
    ) as SVGTextElement;
    const yBot = Number(zero.getAttribute("y"));
    const xb = Number(b.getAttribute("x"));
    const inside = pixel(el, xb, yBot - 20);
    const bottom = pixel(el, xb, yBot - 1);
    for (let k = 0; k < 3; k += 1) {
      expect(
        Math.abs((bottom[k] as number) - (inside[k] as number)),
      ).toBeLessThan(30);
    }
  });

  it("keeps long axis values inside the element and thins tight rows", () => {
    const n = 100;
    const feats = Array.from({ length: n }, (_, i) => `G${i}`);
    const el = container(800, 480);
    instances.push(
      createViolin(el, {
        data: {
          columns: { feature: feats, group: feats.map(() => "T") },
          meta: {
            grid: [-0.0000456, 123456789],
            density: feats.flatMap(() => [1, 1]),
          },
        },
      }),
    );
    const axis = Array.from(
      el.querySelectorAll('svg text[text-anchor="start"]'),
    ).filter((t) => t.textContent) as SVGTextElement[];
    expect(axis.length).toBeGreaterThan(0);
    for (const t of axis) {
      const b = t.getBBox();
      expect(b.x + b.width).toBeLessThanOrEqual(800);
    }
    // 100 rows of 4 px: labels only on every 3rd row.
    expect(axis.length).toBeLessThanOrEqual(Math.ceil(n / 3));
  });

  it("can hide the value axis", () => {
    const el = container();
    instances.push(
      createViolin(el, { data, options: { showValueAxis: false } }),
    );
    expect(svgTexts(el)).not.toContain("10");
  });
});

describe("violin value axis style", () => {
  it("draws each row's axis with a line, 4 px ticks out and muted labels", () => {
    // Before the change the ticks were 3 px and the labels 5 px right of
    // the line.
    const el = container(600, 300);
    const theme = { axis: "#334455", muted: "#777777", padding: 0 };
    instances.push(
      createViolin(el, {
        data: {
          columns: { feature: ["A", "A"], group: ["T", "B"] },
          meta: { grid: [0, 5, 10], density: [0, 1, 0, 0, 1, 0] },
        },
        options: { theme },
      }),
    );
    const lines = Array.from(el.querySelectorAll("svg line"));
    const at = (n: Element, a: string) => Number(n.getAttribute(a));
    const axis = lines.find((l) => at(l, "x1") === at(l, "x2")) as Element;
    expect(axis.getAttribute("stroke")).toBe(theme.axis);
    const x = at(axis, "x1");
    const ticks = lines.filter((l) => at(l, "y1") === at(l, "y2"));
    expect(ticks.length).toBeGreaterThan(1);
    for (const t of ticks) {
      expect([at(t, "x1"), at(t, "x2")]).toEqual([x, x + 4]);
      expect(t.getAttribute("stroke")).toBe(theme.axis);
    }
    const labels = Array.from(
      el.querySelectorAll('svg text[text-anchor="start"]'),
    );
    expect(labels.length).toBe(ticks.length);
    for (const t of labels) {
      expect(at(t, "x")).toBe(x + 7);
      expect(t.getAttribute("fill")).toBe(theme.muted);
    }
  });
});

describe("violin group emphasis", () => {
  const colours = ["#d62728", "#2ca02c", "#1f77b4"];
  const data = {
    columns: {
      feature: ["CD3E", "CD3E", "CD3E"],
      group: ["T", "B", "NK"],
    },
    meta: { grid: [0, 1, 2], density: [0, 1, 0, 0, 1, 0, 0, 1, 0] },
  };
  const theme = { categorical: colours, background: "#ffffff", padding: 0 };

  function mountViolin() {
    const el = container(600, 300);
    const plot = createViolin(el, {
      data,
      options: { theme, showValueAxis: false },
    });
    instances.push(plot);
    return { el, plot };
  }

  /** The group labels, by column. */
  const labels = (el: HTMLElement) =>
    (Array.from(el.querySelectorAll("svg text")) as SVGTextElement[]).filter(
      (t) => (t.getAttribute("transform") ?? "").startsWith("rotate"),
    );

  /** The middle of the violin of column `c`, in px of the plot box. */
  function centre(el: HTMLElement, c: number) {
    const feature = (
      Array.from(el.querySelectorAll("svg text")) as SVGTextElement[]
    ).find((t) => t.textContent === "CD3E") as SVGTextElement;
    return {
      x: Number(labels(el)[c]?.getAttribute("x")),
      y: Number(feature.getAttribute("y")) - 0.35 * LABEL,
    };
  }

  /** RGB the screen shows at a point: the emphasis layer while it shows. */
  function shown(el: HTMLElement, x: number, y: number): number[] {
    const [plot, fade] = Array.from(
      el.querySelectorAll("canvas"),
    ) as HTMLCanvasElement[];
    const canvas =
      plot?.style.visibility === "hidden"
        ? (fade as HTMLCanvasElement)
        : (plot as HTMLCanvasElement);
    const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
    const k = canvas.width / canvas.clientWidth;
    const d = ctx.getImageData(Math.floor(x * k), Math.floor(y * k), 1, 1).data;
    const a = (d[3] as number) / 255;
    return [0, 1, 2].map((i) =>
      Math.round((d[i] as number) * a + 255 * (1 - a)),
    );
  }

  const fadedFrom = (c: number[]) =>
    c.map((v) => Math.round(0.25 * v + 0.75 * 255));

  /** Move the pointer to a point of the element and click there. */
  function click(el: HTMLElement, x: number, y: number) {
    hoverAt(el, x, y);
    const r = el.getBoundingClientRect();
    el.dispatchEvent(
      new MouseEvent("click", {
        clientX: r.left + x,
        clientY: r.top + y,
        bubbles: true,
      }),
    );
  }

  it("fades the other groups while one is hovered", () => {
    // Before the change a hover changed nothing but the tooltip.
    const { el } = mountViolin();
    const drawn = [0, 1, 2].map((c) => {
      const p = centre(el, c);
      return shown(el, p.x, p.y);
    });
    const b = centre(el, 1);
    hoverAt(el, b.x, b.y);
    for (const c of [0, 2]) {
      const p = centre(el, c);
      expect(
        far(shown(el, p.x, p.y), fadedFrom(drawn[c] as number[])),
      ).toBeLessThan(4);
      expect(labels(el)[c]?.getAttribute("opacity")).toBe("0.25");
    }
    expect(far(shown(el, b.x, b.y), drawn[1] as number[])).toBeLessThan(3);
    expect(labels(el)[1]?.getAttribute("opacity")).toBeNull();
    // Over a group label, under the grid, the group is hovered too.
    const nk = centre(el, 2);
    hoverAt(el, nk.x, 290);
    expect(labels(el)[1]?.getAttribute("opacity")).toBe("0.25");
    expect(labels(el)[2]?.getAttribute("opacity")).toBeNull();
    el.dispatchEvent(new MouseEvent("mouseleave"));
    for (const c of [0, 1, 2]) {
      const p = centre(el, c);
      expect(far(shown(el, p.x, p.y), drawn[c] as number[])).toBeLessThan(3);
      expect(labels(el)[c]?.getAttribute("opacity")).toBeNull();
    }
  });

  it("pins a group on a click and clears it on a second click, empty space or new data", async () => {
    const { el, plot } = mountViolin();
    const t = centre(el, 0);
    const nk = centre(el, 2);
    const faded = () => labels(el).map((l) => l.getAttribute("opacity"));
    click(el, nk.x, nk.y);
    el.dispatchEvent(new MouseEvent("mouseleave"));
    expect(faded()).toEqual(["0.25", "0.25", null]);
    // Hovering another group leaves the pin.
    hoverAt(el, t.x, t.y);
    expect(faded()).toEqual(["0.25", "0.25", null]);
    // The exports show the pin as the screen does.
    const png = (await plot.exportPNG?.(1)) as Blob;
    const p = await pngPixel(png, 600, t.x, t.y);
    expect(far(p, shown(el, t.x, t.y))).toBeLessThan(4);
    expect(plot.exportSVG?.() ?? "").toContain('opacity="0.25"');
    // A second click clears the pin; the hover stays while the pointer
    // is over the group.
    click(el, nk.x, nk.y);
    expect(faded()).toEqual(["0.25", "0.25", null]);
    el.dispatchEvent(new MouseEvent("mouseleave"));
    expect(faded()).toEqual([null, null, null]);

    click(el, t.x, t.y);
    expect(faded()).toEqual([null, "0.25", "0.25"]);
    click(el, 2, 2);
    expect(faded()).toEqual([null, null, null]);

    click(el, t.x, t.y);
    plot.setData(data);
    expect(faded()).toEqual([null, null, null]);
    expect(
      (el.querySelector("canvas") as HTMLCanvasElement).style.visibility,
    ).toBe("");
  });
});

describe("violin medians", () => {
  /**
   * Where the value `v` of row 0 and the middle of column `group` are, in
   * the plot's own coordinates. The row's value axis runs from 2 px under
   * the top of the row to 2 px over its bottom, the band the violins are
   * drawn in, over a grid from `lo` to `hi`; the group labels sit under the
   * middle of their column.
   */
  function at(
    el: HTMLElement,
    group: string,
    v: number,
    lo: number,
    hi: number,
  ) {
    const svg = el.querySelector("svg") as SVGSVGElement;
    const axis = Array.from(svg.querySelectorAll("line")).find(
      (l) => l.getAttribute("x1") === l.getAttribute("x2"),
    ) as SVGLineElement;
    const top = Number(axis.getAttribute("y1"));
    const bottom = Number(axis.getAttribute("y2"));
    // The group labels are the turned ones.
    const label = Array.from(svg.querySelectorAll("text[transform]")).find(
      (t) => t.textContent === group,
    ) as SVGTextElement;
    return {
      x: Number(label.getAttribute("x")),
      y: bottom - ((v - lo) / (hi - lo)) * (bottom - top),
    };
  }

  /** The pixel within 2 px of `y`, above or below, farthest from `from`. */
  function farthest(el: HTMLElement, x: number, y: number, from: number[]) {
    let best = pixel(el, x, y);
    for (let dy = -2; dy <= 2; dy += 1) {
      const p = pixel(el, x, y + dy);
      if (far(p, from) > far(best, from)) best = p;
    }
    return best;
  }

  const grid = Array.from({ length: 41 }, (_, k) => k / 10);
  const bump = grid.map((g) => Math.exp(-((g - 2) ** 2) / 0.5));

  it("draws a violin whose values are all equal as a line at its median", () => {
    // Before the fix such a group, a gene silent in a cluster, drew nothing.
    const el = container(600, 300);
    instances.push(
      createViolin(el, {
        data: {
          columns: { feature: ["A", "A"], group: ["x", "y"] },
          meta: {
            grid,
            density: [...bump, ...grid.map(() => 0)],
            median: [2, 1],
            groupColors: ["#0072B2", "#D55E00"],
          },
        },
      }),
    );
    const p = at(el, "y", 1, 0, 4);
    const line = farthest(el, p.x, p.y, [255, 255, 255]);
    expect(far(line, [0xd5, 0x5e, 0x00])).toBeLessThan(40);
    // Nothing is drawn off the line, as there is no violin.
    expect(far(pixel(el, p.x, p.y - 10), [255, 255, 255])).toBeLessThan(12);
  });

  it("draws the median tick in a colour that reads on the violin", () => {
    // Before the fix the tick took the background colour: none on a clear
    // background, and white on a pale violin on a white one.
    for (const background of ["transparent", "#ffffff"]) {
      const el = container(600, 300);
      instances.push(
        createViolin(el, {
          data: {
            columns: { feature: ["A", "A"], group: ["x", "y"] },
            meta: {
              grid,
              density: [...bump, ...bump],
              median: [2, 2],
              groupColors: ["#0072B2", "#F0E442"],
            },
          },
          options: { theme: { background } },
        }),
      );
      const dark = at(el, "x", 2, 0, 4);
      const light = at(el, "y", 2, 0, 4);
      // The violin around each tick, 6 px above it.
      const darkFill = pixel(el, dark.x, dark.y - 6);
      const lightFill = pixel(el, light.x, light.y - 6);
      const darkTick = farthest(el, dark.x, dark.y, darkFill);
      const lightTick = farthest(el, light.x, light.y, lightFill);
      expect(far(darkTick, darkFill), background).toBeGreaterThan(80);
      expect(far(lightTick, lightFill), background).toBeGreaterThan(80);
      // White on the blue violin, dark on the yellow one.
      expect(Math.min(...darkTick)).toBeGreaterThan(200);
      expect(Math.max(...lightTick)).toBeLessThan(120);
    }
  });

  const wide = Array.from({ length: 41 }, (_, k) => k * 50);
  const hump = wide.map((g) => Math.exp(-((g - 1000) ** 2) / 50000));

  it("gives the median in full in the tooltip", () => {
    // Before the fix 1057 read "1057.00" and 0.004 read "0.00".
    const el = container(600, 300);
    instances.push(
      createViolin(el, {
        data: {
          columns: { feature: ["A", "A"], group: ["x", "y"] },
          meta: {
            grid: wide,
            density: [...hump, ...hump],
            median: [1057, 0.004],
          },
        },
      }),
    );
    const o = boxOffset(el);
    const x = at(el, "x", 1000, 0, 2000);
    const y = at(el, "y", 1000, 0, 2000);
    expect(hoverAt(el, x.x + o.x, x.y + o.y)).toContain(
      `median ${(1057).toLocaleString()}`,
    );
    expect(hoverAt(el, y.x + o.x, y.y + o.y)).toContain("median 0.004");
  });

  it("writes NA for a missing name", () => {
    // Before the fix the missing names were blank on the axes.
    const el = container(600, 300);
    instances.push(
      createViolin(el, {
        data: {
          columns: {
            feature: [null, null] as unknown as string[],
            group: ["x", null] as unknown as string[],
          },
          meta: { grid: wide, density: [...hump, ...hump], median: [1, 1] },
        },
      }),
    );
    expect(svgTexts(el).filter((t) => t === "NA")).toHaveLength(2);
    const y = at(el, "NA", 1000, 0, 2000);
    const o = boxOffset(el);
    expect(hoverAt(el, y.x + o.x, y.y + o.y)).toContain("NA in NA");
  });
});

describe("violin row separators", () => {
  const data = {
    columns: {
      feature: ["CD3E", "CD3E", "MS4A1", "MS4A1"],
      group: ["T", "B", "T", "B"],
    },
    meta: {
      grid: [0, 1, 2],
      density: [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0],
    },
  };
  const GRID = [0xe5, 0xe7, 0xeb];

  /**
   * The line between the two rows, in the plot's own coordinates: its y,
   * and an x between the two violins, where nothing else is drawn.
   */
  function between(el: HTMLElement) {
    const texts = Array.from(
      (el.querySelector("svg") as SVGSVGElement).querySelectorAll("text"),
    );
    const at = (s: string, a: string) =>
      Number(texts.find((t) => t.textContent === s)?.getAttribute(a));
    // A row label's baseline is 0.35 of the label size below the
    // middle of its row; the group labels sit under the middle of their
    // column.
    const y = (at("CD3E", "y") + at("MS4A1", "y")) / 2 - 0.35 * LABEL;
    return { x: (at("T", "x") + at("B", "x")) / 2, y: Math.round(y) + 0.5 };
  }

  it("draws them on the canvas under the violins, on screen and in both exports", async () => {
    // Before the fix they were SVG lines over the canvas, where they could
    // cross the tips of the violins.
    const el = container(600, 400);
    const plot = createViolin(el, { data, options: { showValueAxis: false } });
    instances.push(plot);
    const isGrid = (n: Element) => n.getAttribute("stroke") === "#e5e7eb";
    const overlay = el.querySelector("svg") as SVGSVGElement;
    expect(Array.from(overlay.querySelectorAll("line")).filter(isGrid)).toEqual(
      [],
    );
    const doc = new DOMParser().parseFromString(
      plot.exportSVG?.() ?? "",
      "image/svg+xml",
    );
    const nodes = Array.from(doc.documentElement.children);
    const image = nodes.findIndex((n) => n.localName === "image");
    expect(image).toBeGreaterThanOrEqual(0);
    expect(nodes.slice(image + 1).filter(isGrid)).toEqual([]);

    const { x, y } = between(el);
    expect(far(pixel(el, x, y), GRID)).toBeLessThan(12);
    const o = boxOffset(el);
    for (const png of [await screenPNG(el), await plot.exportPNG?.(1)]) {
      const p = await pngPixel(png as Blob, 600, x + o.x, y + o.y);
      expect(far(p, GRID)).toBeLessThan(12);
    }
  });
});

describe("violin shape", () => {
  /**
   * Features by groups, by default six by five as in the violin demo of
   * pkg-js/dev. In each row one violin peaks at density 1 and the others
   * at 0.5.
   */
  function panel(nFeatures = 6, nGroups = 5): PlotomicsData {
    const feats = ["CD3D", "MS4A1", "LYZ", "COL1A1", "EPCAM", "NKG7"];
    const groups = ["T cell", "B cell", "Myeloid", "Fibroblast", "Tumour"];
    const featName = (i: number) => feats[i] ?? `GENE${i + 1}`;
    const groupName = (j: number) => groups[j] ?? `Cluster ${j + 1}`;
    const grid = Array.from({ length: 61 }, (_, k) => k / 10);
    const feature: string[] = [];
    const group: string[] = [];
    const density: number[] = [];
    for (let i = 0; i < nFeatures; i += 1) {
      const centre = 1 + (i % 5);
      for (let j = 0; j < nGroups; j += 1) {
        feature.push(featName(i));
        group.push(groupName(j));
        const peak = j === i % 5 ? 1 : 0.5;
        for (const v of grid) {
          density.push(peak * Math.exp(-((v - centre) ** 2) / (2 * 0.5 ** 2)));
        }
      }
    }
    return { columns: { feature, group }, meta: { grid, density } };
  }

  interface RowShape {
    rowH: number;
    cellW: number;
    widths: number[];
  }

  /**
   * The height of each row, the width of a column and the width in px of
   * each violin in the row. Each row's value axis runs from 2 px under
   * the top of the row to 2 px over its bottom, the band the violins are
   * drawn in; the group labels sit under the column centres.
   */
  function shapes(el: HTMLElement): RowShape[] {
    const canvas = el.querySelector("canvas") as HTMLCanvasElement;
    const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
    const ratio = canvas.width / canvas.clientWidth;
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    const inked = (x: number, y: number) => {
      const i = (y * canvas.width + x) * 4;
      return img[i] !== 255 || img[i + 1] !== 255 || img[i + 2] !== 255;
    };
    const svg = el.querySelector("svg") as SVGSVGElement;
    const at = (n: Element, name: string) => Number(n.getAttribute(name));
    const axes = Array.from(svg.querySelectorAll("line")).filter(
      (l) => at(l, "x1") === at(l, "x2"),
    );
    const centres = Array.from(svg.querySelectorAll("text"))
      .filter((t) => (t.getAttribute("transform") ?? "").startsWith("rotate"))
      .map((t) => at(t, "x"));
    const cellW = (centres[1] as number) - (centres[0] as number);
    return axes.map((axis) => {
      const y0 = Math.floor(at(axis, "y1") * ratio);
      const y1 = Math.ceil(at(axis, "y2") * ratio);
      const widths = centres.map((cx) => {
        const x0 = Math.ceil((cx - cellW / 2) * ratio);
        const x1 = Math.floor((cx + cellW / 2) * ratio);
        let lo = Number.POSITIVE_INFINITY;
        let hi = Number.NEGATIVE_INFINITY;
        for (let y = y0; y <= y1; y += 1) {
          for (let x = x0; x < x1; x += 1) {
            if (!inked(x, y)) continue;
            lo = Math.min(lo, x);
            hi = Math.max(hi, x);
          }
        }
        return hi < lo ? 0 : (hi - lo + 1) / ratio;
      });
      return { rowH: at(axis, "y2") - at(axis, "y1") + 4, cellW, widths };
    });
  }

  /**
   * Draw a violin plot and check that the widest violin of every row is
   * `want(row)` px wide, within one px of antialiasing on each side.
   */
  function expectWidest(
    width: number,
    height: number,
    data: PlotomicsData,
    options: Partial<ViolinOptions>,
    want: (row: RowShape) => number,
  ): RowShape[] {
    const el = container(width, height);
    instances.push(createViolin(el, { data, options }));
    const rows = shapes(el);
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      const widest = Math.max(...row.widths);
      expect(Math.abs(widest - want(row)), `widest ${widest}`).toBeLessThan(
        2.5,
      );
    }
    return rows;
  }

  it.each([
    [800, 560],
    [1440, 900],
    [1920, 560],
    [2560, 560],
  ])(
    "draws the widest violin 0.8 times as wide as its row is tall, %i x %i px",
    (width, height) => {
      // Filling 85% of its column, the widest violin here was 121 px wide
      // in an 84 px row at 800 x 560, and 229 px wide in a 140 px row at
      // 1440 x 900. A floor of 0.4 times that width outgrew the cap in
      // wide widgets: 122 px in an 84 px row at 1920 x 560.
      const rows = expectWidest(
        width,
        height,
        panel(),
        {},
        (r) => 0.8 * r.rowH,
      );
      expect(rows).toHaveLength(6);
    },
  );

  it("keeps one density scale across a row", () => {
    const el = container(1440, 900);
    instances.push(createViolin(el, { data: panel() }));
    for (const { widths } of shapes(el)) {
      const widest = Math.max(...widths);
      // Half the density of the widest violin, half its width.
      const rest = widths.filter((w) => w !== widest);
      expect(rest).toHaveLength(4);
      for (const w of rest) {
        expect(Math.abs(w - widest / 2)).toBeLessThanOrEqual(2);
      }
    }
  });

  it("fills violinWidth of a column narrower than the cap", () => {
    // 20 groups at 800 px: columns of about 34 px, rows of about 88 px.
    const rows = expectWidest(
      800,
      560,
      panel(6, 20),
      {},
      (r) => 0.85 * r.cellW,
    );
    for (const r of rows) expect(0.85 * r.cellW).toBeLessThan(0.8 * r.rowH);
  });

  it("takes violinWidth when it is under the cap", () => {
    const rows = expectWidest(
      800,
      560,
      panel(),
      { violinWidth: 0.3 },
      (r) => 0.3 * r.cellW,
    );
    for (const r of rows) expect(0.3 * r.cellW).toBeLessThan(0.8 * r.rowH);
  });

  it("never caps a violin under four times the label size", () => {
    // 20 features at 1440 x 560: rows of about 25 px, so the cap of 0.8
    // times the row is under the floor of 4 x 13 = 52 px.
    const rows = expectWidest(1440, 560, panel(20, 5), {}, () => 4 * LABEL);
    expect(rows).toHaveLength(20);
    for (const r of rows) expect(0.8 * r.rowH).toBeLessThan(4 * LABEL - 5);
  });

  it("grows the floor with the label size", () => {
    const theme = { fontSize: 16 };
    const floor = 4 * textSizes({ ...defaultTheme, ...theme }).label;
    const rows = expectWidest(800, 560, panel(20, 5), { theme }, () => floor);
    for (const r of rows) expect(0.8 * r.rowH).toBeLessThan(floor - 5);
  });

  it("keeps the floor within violinWidth of a narrow column", () => {
    // 20 features by 20 groups: columns of about 33 px.
    const rows = expectWidest(
      800,
      560,
      panel(20, 20),
      {},
      (r) => 0.85 * r.cellW,
    );
    for (const r of rows) expect(0.85 * r.cellW).toBeLessThan(4 * LABEL - 5);
  });

  it("takes the cap from violinAspect", () => {
    expectWidest(800, 560, panel(), { violinAspect: 1.2 }, (r) => 1.2 * r.rowH);
  });

  it.each([
    ["null", null],
    ["Infinity", Number.POSITIVE_INFINITY],
  ])("turns the cap off with violinAspect %s", (_, violinAspect) => {
    expectWidest(800, 560, panel(), { violinAspect }, (r) => 0.85 * r.cellW);
  });

  it("goes back to the default cap when violinAspect is unset", () => {
    const el = container(800, 560);
    const plot = createViolin(el, {
      data: panel(),
      options: { violinAspect: null },
    });
    instances.push(plot);
    plot.setOptions({ violinAspect: undefined });
    const rows = shapes(el);
    expect(rows).toHaveLength(6);
    for (const r of rows) {
      expect(Math.abs(Math.max(...r.widths) - 0.8 * r.rowH)).toBeLessThan(2.5);
    }
  });
});

describe("dotplot colour bar units", () => {
  it("prints every colour bar label in one unit", () => {
    // Before the fix the bar read "980k" under "1.00M".
    const el = container();
    instances.push(
      createDotplot(el, {
        data: {
          columns: {
            gene: ["A", "B", "A", "B"],
            cluster: ["x", "x", "y", "y"],
            pct: [100, 100, 100, 100],
            value: [980000, 990000, 1010000, 1020000],
          },
        },
      }),
    );
    const labels = svgTexts(el).filter((s) => /^[\d.]+[kM]?$/.test(s));
    expect(labels.length).toBeGreaterThanOrEqual(2);
    expect(labels.some((s) => s.endsWith("k"))).toBe(false);
    for (const s of labels) expect(s).toMatch(/M$/);
  });
});

describe("dotplot colour bar far from 0", () => {
  it("labels no value outside a narrow range far from 0", () => {
    // Before the fix the bar of 150000123 to 150001123 read 150001200,
    // over its own title.
    const el = container();
    instances.push(
      createDotplot(el, {
        data: {
          columns: {
            gene: ["A", "B", "A", "B"],
            cluster: ["x", "x", "y", "y"],
            pct: [100, 100, 100, 100],
            value: [150000123, 150000400, 150000800, 150001123],
          },
        },
      }),
    );
    const values = svgTexts(el)
      .filter((s) => /^\d{6,}$/.test(s))
      .map(Number);
    expect(values.length).toBeGreaterThanOrEqual(2);
    for (const v of values) {
      expect(v).toBeGreaterThanOrEqual(150000123);
      expect(v).toBeLessThanOrEqual(150001123);
    }
  });
});

describe("dotplot with a diverging ramp", () => {
  it("puts the middle colour on 0", () => {
    // Values from -2.5 to 4.5; before the fix the middle colour sat at 1.
    const gene: string[] = [];
    const cluster: string[] = [];
    const value: number[] = [];
    for (const [g, v] of [
      ["A", -2.5],
      ["B", 0],
      ["C", 4.5],
    ] as const) {
      gene.push(g);
      cluster.push("x");
      value.push(v);
    }
    const el = container();
    instances.push(
      createDotplot(el, {
        data: { columns: { gene, cluster, pct: [100, 100, 100], value } },
        options: { colormap: "rdbu", showGrid: false },
      }),
    );
    const labels = Array.from(el.querySelectorAll("svg text"));
    const b = labels.find((t) => t.textContent === "B") as SVGTextElement;
    const x = labels.find((t) => t.textContent === "x") as SVGTextElement;
    const fill = pixel(
      el,
      Number(x.getAttribute("x")),
      Number(b.getAttribute("y")) - 0.35 * LABEL,
    );
    expect(far(fill, [247, 247, 247])).toBeLessThanOrEqual(2);
    // The bar is symmetric about 0.
    const ticks = svgTexts(el).filter((s) => /^-?\d+(\.\d+)?$/.test(s));
    expect(ticks).toContain("-4");
    expect(ticks).toContain("4");
  });
});

describe("dotplot names and sizes", () => {
  it("writes a missing gene or group name as NA on the axes", () => {
    // R and Python send a missing name as null; before the fix its label
    // was blank.
    const el = container();
    instances.push(
      createDotplot(el, {
        data: {
          columns: {
            gene: ["A", null, "A", null] as unknown as string[],
            cluster: ["x", "x", null, null] as unknown as string[],
            pct: [50, 60, 70, 80],
            value: [1, 2, 3, 4],
          },
        },
      }),
    );
    const texts = svgTexts(el);
    expect(texts.filter((s) => s === "NA").length).toBe(2);
    expect(texts).not.toContain("null");
  });

  it("draws the largest dot at sizeMax and keys the legend from it", () => {
    const data = {
      columns: {
        gene: ["A", "B"],
        cluster: ["x", "x"],
        pct: [40, 100],
        value: [1, 2],
      },
    };
    const ink = (el: HTMLElement, name: string) => {
      const labels = Array.from(el.querySelectorAll("svg text"));
      const row = labels.find((t) => t.textContent === name) as SVGTextElement;
      const x = labels.find((t) => t.textContent === "x") as SVGTextElement;
      const cx = Number(x.getAttribute("x"));
      const cy = Number(row.getAttribute("y")) - 0.35 * LABEL;
      // Half the width of the dot along its row.
      let r = 0;
      while (
        r < 40 &&
        far(pixel(el, cx + r + 1, cy - 1), [255, 255, 255]) > 30
      ) {
        r += 1;
      }
      return r;
    };
    const el = container();
    const plot = createDotplot(el, {
      data,
      options: { showGrid: false, sizeMax: 40 },
    });
    instances.push(plot);
    // 40% and 100% both draw at the largest size.
    expect(Math.abs(ink(el, "A") - ink(el, "B"))).toBeLessThanOrEqual(1);
    const texts = svgTexts(el);
    for (const s of ["40%", "20%", "10%"]) expect(texts).toContain(s);
    plot.setOptions({ sizeMax: 100 });
    expect(ink(el, "A")).toBeLessThan(ink(el, "B") - 2);
    expect(svgTexts(el)).toContain("100%");
  });
});

describe("dotplot PNG export", () => {
  it("draws the dots at the scale of the image", async () => {
    // Before the fix the dots were drawn at screen size and scaled up, so
    // at scale 2 every edge pixel came as a square of four.
    const el = container(300, 240);
    const plot = createDotplot(el, {
      data: {
        columns: {
          gene: ["A", "B"],
          cluster: ["x", "y"],
          pct: [100, 100],
          value: [1, 2],
        },
      },
      options: { showGrid: false, showLegend: false, maxRadius: 20 },
    });
    instances.push(plot);
    const png = (await plot.exportPNG?.(2)) as Blob;
    const bitmap = await createImageBitmap(png);
    const c = document.createElement("canvas");
    c.width = bitmap.width;
    c.height = bitmap.height;
    const ctx = c.getContext("2d") as CanvasRenderingContext2D;
    ctx.drawImage(bitmap, 0, 0);
    // The dot of A in x, inside the padding: blocks of 2 x 2 pixels at even
    // places are not all one colour along its edge.
    const labels = Array.from(el.querySelectorAll("svg text"));
    const a = labels.find((t) => t.textContent === "A") as SVGTextElement;
    const x = labels.find((t) => t.textContent === "x") as SVGTextElement;
    const o = boxOffset(el);
    const k = bitmap.width / 300;
    const cx = Math.round((Number(x.getAttribute("x")) + o.x) * k);
    const cy = Math.round(
      (Number(a.getAttribute("y")) - 0.35 * LABEL + o.y) * k,
    );
    const half = Math.round(24 * k);
    const x0 = (cx - half) & ~1;
    const y0 = (cy - half) & ~1;
    const d = ctx.getImageData(x0, y0, 2 * half, 2 * half).data;
    const w = 2 * half;
    let mixed = 0;
    for (let y = 0; y + 1 < w; y += 2) {
      for (let xx = 0; xx + 1 < w; xx += 2) {
        const at = (dx: number, dy: number) =>
          d[((y + dy) * w + xx + dx) * 4] as number;
        const v = at(0, 0);
        if (at(1, 0) !== v || at(0, 1) !== v || at(1, 1) !== v) mixed += 1;
      }
    }
    expect(mixed).toBeGreaterThan(10);
  });
});

describe("dotplot legend position and grid", () => {
  const grid = {
    columns: {
      gene: ["A", "A", "B", "B", "C", "C"],
      cluster: [
        "T cells",
        "B cells",
        "T cells",
        "B cells",
        "T cells",
        "B cells",
      ],
      pct: [100, 20, 50, 80, 10, 60],
      value: [1, 2, 3, 4, 5, 6],
    },
  };
  const make = (legendPosition?: "right" | "top" | "bottom" | "none") => {
    const el = container();
    instances.push(
      createDotplot(el, {
        data: grid,
        options: legendPosition ? { legendPosition } : {},
      }),
    );
    return el;
  };
  const bar = (el: HTMLElement) =>
    Array.from(el.querySelectorAll("svg rect"))
      .find((r) => (r.getAttribute("fill") ?? "").startsWith("url("))
      ?.getBoundingClientRect();
  const named = (el: HTMLElement, s: string) =>
    (
      Array.from(el.querySelectorAll("svg text")).find(
        (t) => t.textContent === s,
      ) as SVGTextElement
    ).getBoundingClientRect();

  it("puts the legends in a band under the column labels, or above the grid", () => {
    const right = make();
    expect(bar(right)?.left).toBeGreaterThan(named(right, "T cells").right);
    const bottom = make("bottom");
    const b = bar(bottom) as DOMRect;
    expect(b.width).toBeGreaterThan(b.height);
    for (const label of ["T cells", "B cells"]) {
      expect(b.top).toBeGreaterThan(named(bottom, label).bottom);
    }
    // The size legend in the band too, its title with a colon.
    const sizeTitle = named(bottom, "% expressing:");
    expect(sizeTitle.top).toBeGreaterThan(named(bottom, "T cells").bottom);
    expect(sizeTitle.bottom).toBeLessThanOrEqual(
      bottom.getBoundingClientRect().bottom,
    );
    // The grid takes the width the legends left.
    expect(named(bottom, "B cells").right).toBeGreaterThan(
      named(right, "B cells").right + 40,
    );
    const top = make("top");
    expect((bar(top) as DOMRect).bottom).toBeLessThan(named(top, "A").top);
    const none = make("none");
    expect(bar(none)).toBeUndefined();
    expect(none.querySelectorAll("svg circle")).toHaveLength(0);
  });

  it("draws the gridlines at the grid opacity", () => {
    const el = container();
    instances.push(
      createDotplot(el, {
        data: grid,
        options: { maxRadius: 4, theme: { grid: "#000000" } },
      }),
    );
    // A row's gridline, just right of the left edge of the grid, where no
    // dot is.
    const a = Array.from(el.querySelectorAll("svg text")).find(
      (t) => t.textContent === "A",
    ) as SVGTextElement;
    const x = Number(a.getAttribute("x")) + 7 + 2;
    const size = Number(a.getAttribute("font-size"));
    const centre = Number(a.getAttribute("y")) - 0.35 * size;
    // The darkest pixel a few px around the row centre is the line: where
    // the centre falls between two pixels depends on the fonts of the
    // machine.
    let darkest = [255, 255, 255];
    for (let dy = -3; dy <= 3; dy += 1) {
      const p = pixel(el, x, Math.round(centre) + dy);
      if (p[0] + p[1] + p[2] < darkest[0] + darkest[1] + darkest[2])
        darkest = p;
    }
    const [r, g, b] = darkest;
    // Before, the line was the grid colour itself: black.
    for (const v of [r, g, b]) {
      expect(v).toBeGreaterThan(80);
      expect(v).toBeLessThan(130);
    }
  });
});
