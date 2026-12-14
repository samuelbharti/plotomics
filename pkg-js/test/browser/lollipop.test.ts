import { afterEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { createLollipop } from "../../src/components/lollipop.js";
import { createOncoplot } from "../../src/components/oncoplot.js";
import { PLOTS } from "./plots.js";
import {
  DEFAULT_PADDING,
  GRID_OPACITY,
  OKABE_ITO,
  TOL_BRIGHT,
  PALETTE_20,
  type PlotomicsInstance,
  defaultTheme,
  textSizes,
  textWidth,
} from "../../src/core/index.js";

/** Width of the plot box of a 900 px widget: less the theme padding. */
const BOX_W = 900 - 2 * DEFAULT_PADDING;

function container(width = 900, height = 440) {
  const el = document.createElement("div");
  el.style.cssText = `width:${width}px;height:${height}px;`;
  document.body.appendChild(el);
  return el;
}

/** Hover at (x, y) of the plot, which starts inside the theme padding. */
function hoverAt(el: HTMLElement, x: number, y: number): string {
  const r = (el.querySelector("svg") as SVGSVGElement).getBoundingClientRect();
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
  // A hidden tooltip keeps its last text, so read it only while shown.
  return tip && tip.style.opacity === "1" ? (tip.textContent ?? "") : "";
}

function svgTexts(el: HTMLElement): SVGTextElement[] {
  return Array.from(el.querySelectorAll("svg text")) as SVGTextElement[];
}

function overlaps(a: DOMRect, b: DOMRect): boolean {
  return (
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y
  );
}

/** Canvas pixel at a CSS-pixel point, as [r, g, b]. */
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

/** Head fills are drawn at 92% opacity, so match the hue, not the exact value. */
const isRed = ([r, g, b]: number[]) =>
  (r as number) > 180 && (g as number) < 120 && (b as number) < 120;
const isBlue = ([r, g, b]: number[]) =>
  (b as number) > 180 && (r as number) < 120 && (g as number) < 120;

/** TP53-like hotspots, listed by count (not by position). */
const HOTSPOTS = {
  columns: {
    position: [175, 248, 273, 248, 245, 249],
    count: [25, 20, 18, 19, 9, 8],
    class: [
      "Missense",
      "Missense",
      "Missense",
      "Missense",
      "Missense",
      "Missense",
    ],
    label: ["R175H", "R248Q", "R273H", "R248W", "G245S", "R249S"],
  },
  meta: {
    length: 393,
    gene: "TP53",
    classes: ["Missense"],
    classColors: ["#ff0000"],
    labelIndex: [0, 1, 2, 3, 4, 5],
  },
};

/** The y tick labels: right-aligned numbers left of the stems. */
function yTicks(el: HTMLElement): SVGTextElement[] {
  return svgTexts(el).filter(
    (t) =>
      t.getAttribute("text-anchor") === "end" &&
      /^[\d.]+[kM]?$/.test(t.textContent ?? ""),
  );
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

/** A base64 PNG as a Blob. */
function base64PNG(b64: string): Blob {
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  return new Blob([bytes], { type: "image/png" });
}

/** The widget as the screen shows it, as a PNG. */
async function screenPNG(el: HTMLElement): Promise<Blob> {
  return base64PNG(await page.screenshot({ element: el, save: false }));
}

/** The canvas image inside an SVG export, as a PNG. */
function svgImagePNG(svgText: string): Blob {
  const doc = new DOMParser().parseFromString(svgText, "image/svg+xml");
  const image = doc.querySelector("image") as Element;
  const href = image.getAttribute("href") ?? "";
  return base64PNG(href.slice(href.indexOf(",") + 1));
}

const far = (a: number[], b: number[]) =>
  Math.max(...a.map((v, i) => Math.abs(v - (b[i] as number))));

/** WCAG contrast ratio of two colours given as [r, g, b]. */
function contrast(a: number[], b: number[]): number {
  const lum = (c: number[]) => {
    const [r, g, bl] = c.map((v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

function hexRGB(hex: string): number[] {
  const h = hex.replace("#", "");
  return [0, 2, 4].map((i) => Number.parseInt(h.slice(i, i + 2), 16));
}

let instances: PlotomicsInstance<unknown>[] = [];
afterEach(() => {
  for (const i of instances) i.destroy();
  instances = [];
  document.body.replaceChildren();
});

describe("lollipop labels without meta.labelIndex", () => {
  const { labelIndex: _, ...meta } = HOTSPOTS.meta;
  const drawn = (el: HTMLElement) =>
    svgTexts(el)
      .map((t) => t.textContent ?? "")
      .filter((s) => HOTSPOTS.columns.label.includes(s))
      .sort();

  it("labels the most recurrent variants, as the wrappers do", () => {
    const el = container();
    instances.push(
      createLollipop(el, {
        data: { columns: HOTSPOTS.columns, meta },
        options: { labelTopN: 3 },
      }),
    );
    // Counts 25, 20 and 19.
    expect(drawn(el)).toEqual(["R175H", "R248Q", "R248W"]);
  });

  it("labels up to 12 by default, and none for an empty labelIndex", () => {
    const el = container();
    instances.push(
      createLollipop(el, { data: { columns: HOTSPOTS.columns, meta } }),
    );
    expect(drawn(el)).toEqual([...HOTSPOTS.columns.label].sort());

    const none = container();
    instances.push(
      createLollipop(none, {
        data: { columns: HOTSPOTS.columns, meta: { ...meta, labelIndex: [] } },
      }),
    );
    expect(drawn(none)).toEqual([]);
  });
});

describe("lollipop in a browser", () => {
  it("draws every label clear of the others and of every head", () => {
    const el = container();
    instances.push(
      createLollipop(el, {
        data: HOTSPOTS,
        options: { labelLayout: "beside" },
      }),
    );
    const names = HOTSPOTS.columns.label;
    const labels = svgTexts(el).filter((t) =>
      names.includes(t.textContent ?? ""),
    );
    // All six are drawn, although the rows are not in position order.
    expect(labels.map((t) => t.textContent).sort()).toEqual([...names].sort());
    const boxes = labels.map((t) => t.getBBox());
    for (let i = 0; i < boxes.length; i += 1) {
      const b = boxes[i] as DOMRect;
      expect(b.y).toBeGreaterThanOrEqual(0);
      for (let j = i + 1; j < boxes.length; j += 1) {
        expect(overlaps(b, boxes[j] as DOMRect)).toBe(false);
      }
      // No head ink under a label.
      for (let x = Math.ceil(b.x); x < b.x + b.width; x += 2) {
        for (let y = Math.ceil(b.y); y < b.y + b.height; y += 2) {
          expect(isRed(pixel(el, x, y))).toBe(false);
        }
      }
    }
  });

  it("stacks variants at one residue and names the head on top", () => {
    const el = container(900, 440);
    instances.push(
      createLollipop(el, {
        data: {
          columns: {
            position: [248, 248],
            count: [1, 1],
            class: ["Missense", "Nonsense"],
            label: ["R248Q", "R248*"],
          },
          meta: {
            length: 393,
            classes: ["Missense", "Nonsense"],
            classColors: ["#ff0000", "#0000ff"],
          },
        },
      }),
    );
    // x of residue 248 and y of counts 1 and 2 (the stem holds both).
    const x = 52 + ((248 - 1) / (393 - 1)) * (BOX_W - 52 - 16);
    const zero = svgTexts(el).find(
      (t) => t.textContent === "0",
    ) as SVGTextElement;
    const two = svgTexts(el).find(
      (t) => t.textContent === "2",
    ) as SVGTextElement;
    const y0 = Number(zero.getAttribute("y")) - 3;
    const y2 = Number(two.getAttribute("y")) - 3;
    const y1 = (y0 + y2) / 2;
    expect(isRed(pixel(el, x, y1))).toBe(true);
    expect(isBlue(pixel(el, x, y2))).toBe(true);
    const top = hoverAt(el, x, y2);
    expect(top).toContain("R248*");
    expect(top).toContain("residue 248: 2 samples in total");
    expect(hoverAt(el, x, y1)).toContain("R248Q");
  });

  it("labels a head low in a stack beside itself", () => {
    const el = container(900, 440);
    instances.push(
      createLollipop(el, {
        data: {
          columns: {
            position: [175, 248, 248, 248, 248, 248],
            count: [25, 20, 1, 1, 1, 1],
            class: [
              "Missense",
              "Missense",
              "Nonsense",
              "Nonsense",
              "Nonsense",
              "Nonsense",
            ],
            label: ["R175H", "R248Q", "R248*", "R248fs", "R248X", "R248Y"],
          },
          meta: {
            length: 393,
            classes: ["Missense", "Nonsense"],
            classColors: ["#ff0000", "#0000ff"],
            labelIndex: [0, 1],
          },
        },
        options: { labelLayout: "beside" },
      }),
    );
    const texts = svgTexts(el);
    const r248q = texts.find(
      (t) => t.textContent === "R248Q",
    ) as SVGTextElement;
    expect(texts.some((t) => t.textContent === "R175H")).toBe(true);
    expect(r248q).toBeDefined();
    // Its baseline sits by its own head (count 20), not above the stack.
    const zero = texts.find((t) => t.textContent === "0") as SVGTextElement;
    const top = texts.find((t) => t.textContent === "25") as SVGTextElement;
    const y0 = Number(zero.getAttribute("y")) - 3;
    const y25 = Number(top.getAttribute("y")) - 3;
    const head = y0 - (20 / 25) * (y0 - y25);
    expect(Math.abs(Number(r248q.getAttribute("y")) - 3 - head)).toBeLessThan(
      4,
    );
    expect(["start", "end"]).toContain(r248q.getAttribute("text-anchor"));
  });

  it("moves a stacked head clear of the one under it and names it wherever it shows", () => {
    // Before the fix the head of R248* lay over the head of R248Q.
    const el = container(900, 440);
    const plot = createLollipop(el, {
      data: {
        columns: {
          position: [175, 248, 248],
          count: [100, 20, 1],
          class: ["Missense", "Missense", "Nonsense"],
          label: ["R175H", "R248Q", "R248*"],
        },
        meta: {
          length: 393,
          classes: ["Missense", "Nonsense"],
          classColors: ["#ff0000", "#0000ff"],
        },
      },
    });
    instances.push(plot);
    const heads = plot.marks().heads;
    const under = heads.find((h) => h.index === 1);
    const top = heads.find((h) => h.index === 2);
    if (!under || !top) throw new Error("both heads are drawn");
    expect(Math.hypot(top.x - under.x, top.y - under.y)).toBeGreaterThan(
      top.r + under.r,
    );
    // The marks are in px of the element, the pixels in px of the canvas.
    const canvas = el.querySelector("canvas") as HTMLCanvasElement;
    const o = canvas.getBoundingClientRect();
    const e = el.getBoundingClientRect();
    const cx = top.x - (o.left - e.left);
    const cy = top.y - (o.top - e.top);
    let blue = 0;
    for (let x = Math.ceil(cx - top.r); x <= cx + top.r; x += 1) {
      for (let y = Math.ceil(cy - top.r); y <= cy + top.r; y += 1) {
        if (!isBlue(pixel(el, x, y))) continue;
        blue += 1;
        expect(hoverAt(el, x, y)).toContain("R248*");
      }
    }
    expect(blue).toBeGreaterThan(0);
  });

  it("draws the other variants at a residue when one count is missing", () => {
    const el = container(900, 440);
    instances.push(
      createLollipop(el, {
        data: {
          columns: {
            position: [248, 248, 175],
            count: [Number.NaN, 5, 3],
            class: ["Missense", "Missense", "Missense"],
            label: ["R248Q", "R248W", "R175H"],
          },
          meta: {
            length: 393,
            classes: ["Missense"],
            classColors: ["#ff0000"],
            labelIndex: [0, 1, 2],
          },
        },
      }),
    );
    const x = 52 + ((248 - 1) / (393 - 1)) * (BOX_W - 52 - 16);
    let red = 0;
    for (let y = 0; y < 440; y += 1) if (isRed(pixel(el, x, y))) red += 1;
    expect(red).toBeGreaterThan(0);
    const ys = svgTexts(el).map((t) => t.getAttribute("y"));
    expect(ys).not.toContain("NaN");
    expect(svgTexts(el).some((t) => t.textContent === "R248Q")).toBe(false);
  });

  it("caps the legend in a small widget and keeps room for the stems", () => {
    const classes = Array.from({ length: 10 }, (_, i) => `Variant_Class_${i}`);
    const el = container(250, 200);
    instances.push(
      createLollipop(el, {
        data: {
          columns: {
            position: [10, 20],
            count: [10, 1],
            class: [classes[0] as string, classes[1] as string],
          },
          meta: { length: 100, classes },
        },
      }),
    );
    const texts = svgTexts(el);
    expect(texts.some((t) => /^\+\d+ more$/.test(t.textContent ?? ""))).toBe(
      true,
    );
    // The stems keep room for the count labels 0 and 10: the 11 px label
    // size and 2 px between their baselines.
    const zero = texts.find((t) => t.textContent === "0") as SVGTextElement;
    const ten = texts.find((t) => t.textContent === "10") as SVGTextElement;
    expect(
      Number(zero.getAttribute("y")) - Number(ten.getAttribute("y")),
    ).toBeGreaterThanOrEqual(11 + 2);
    // In the plot box, 20 px less than the widget with the default padding.
    for (const t of texts) {
      const b = t.getBBox();
      expect(b.y + b.height).toBeLessThanOrEqual(200 - 2 * DEFAULT_PADDING);
    }
  });

  it("keeps the axis text clear of a wrapped legend, inside the element", () => {
    const classes = [
      "Missense_Mutation",
      "Nonsense_Mutation",
      "Frame_Shift_Del",
      "Frame_Shift_Ins",
      "Splice_Site",
      "In_Frame_Del",
      "In_Frame_Ins",
      "Translation_Start_Site",
    ];
    const el = container(500, 440);
    instances.push(
      createLollipop(el, {
        data: {
          columns: {
            position: [10, 20],
            count: [2, 1],
            class: [classes[0] as string, classes[1] as string],
          },
          meta: { length: 100, gene: "TP53", classes },
        },
      }),
    );
    const title = svgTexts(el).find(
      (t) => t.textContent === "TP53 - amino-acid position",
    ) as SVGTextElement;
    expect(title).toBeDefined();
    const legend = svgTexts(el).filter((t) =>
      classes.includes(t.textContent ?? ""),
    );
    expect(legend).toHaveLength(classes.length);
    expect(
      new Set(legend.map((t) => t.getAttribute("y"))).size,
    ).toBeGreaterThan(1);
    const tb = title.getBBox();
    const ticks = svgTexts(el).filter(
      (t) => t.textContent === "1" || t.textContent === "100",
    );
    for (const t of [...legend, ...ticks]) {
      const b = t.getBBox();
      expect(overlaps(tb, b)).toBe(false);
      expect(b.x + b.width).toBeLessThanOrEqual(500);
      expect(b.y + b.height).toBeLessThanOrEqual(440);
    }
  });

  it("keeps the axis text inside the element without a legend", () => {
    const el = container(600, 300);
    instances.push(
      createLollipop(el, {
        data: {
          columns: { position: [10], count: [1] },
          meta: { length: 100, uniprot: "P04637" },
        },
        options: { showLegend: false },
      }),
    );
    const title = svgTexts(el).find(
      (t) => t.textContent === "P04637 - amino-acid position",
    ) as SVGTextElement;
    expect(title).toBeDefined();
    const b = title.getBBox();
    expect(b.y + b.height).toBeLessThanOrEqual(300);
  });

  it("labels the count axis with round whole numbers that fit", () => {
    // Before the fix the axis had two labels: 0 and the tallest stem.
    const small = {
      columns: {
        position: [100, 100, 200],
        count: [1, 1, 1],
        class: ["Missense", "Missense", "Missense"],
      },
      meta: { length: 393, classes: ["Missense"] },
    };
    // A tall widget, the default height of R and Python (440 px), and a
    // short widget.
    for (const [w, h] of [
      [800, 560],
      [900, 440],
      [800, 300],
    ] as const) {
      for (const [data, tallest] of [
        [HOTSPOTS, 39],
        [small, 2],
      ] as const) {
        const el = container(w, h);
        const plot = createLollipop(el, { data });
        const ticks = yTicks(el);
        expect(ticks.length).toBeGreaterThanOrEqual(3);
        const values = ticks.map((t) => t.textContent ?? "");
        // Whole numbers only: a count of samples has no halves.
        for (const v of values) expect(v).toMatch(/^\d+$/);
        const n = values.map(Number);
        expect(n[0]).toBe(0);
        const step = (n[1] as number) - (n[0] as number);
        expect(step).toBeGreaterThanOrEqual(1);
        // A round step: 1, 2 or 5 times a power of ten.
        const mantissa = step / 10 ** Math.floor(Math.log10(step));
        expect([1, 2, 5]).toContain(mantissa);
        for (let i = 1; i < n.length; i += 1) {
          expect((n[i] as number) - (n[i - 1] as number)).toBe(step);
        }
        // The axis covers the tallest stem.
        expect(n[n.length - 1]).toBeGreaterThanOrEqual(tallest);
        // Each label sits above the one before it, with no two touching.
        const boxes = ticks.map((t) => t.getBBox());
        for (let i = 1; i < boxes.length; i += 1) {
          const b = boxes[i] as DOMRect;
          const prev = boxes[i - 1] as DOMRect;
          expect(b.y + b.height).toBeLessThanOrEqual(prev.y);
          expect(b.y).toBeGreaterThanOrEqual(0);
        }
        plot.destroy();
        el.remove();
      }
    }
  });

  it("draws gridlines under the stems on screen and in both exports", async () => {
    // Before the fix there were no gridlines.
    const el = container(800, 440);
    const plot = createLollipop(el, {
      data: {
        columns: {
          position: [100, 300],
          count: [10, 20],
          class: ["Missense", "Missense"],
        },
        meta: { length: 393, classes: ["Missense"], classColors: ["#ff0000"] },
      },
    });
    instances.push(plot);
    const ticks = yTicks(el);
    expect(ticks.map((t) => t.textContent)).toEqual([
      "0",
      "5",
      "10",
      "15",
      "20",
    ]);
    // A label's baseline is 0.35 of the 11 px label size below its line.
    const lineY = (label: string) =>
      Number(
        ticks.find((t) => t.textContent === label)?.getAttribute("y") ?? 0,
      ) -
      0.35 * 11;
    // In the plot box, which starts inside the theme padding; the images
    // keep the padding around it.
    const P = DEFAULT_PADDING;
    const x = (residue: number) =>
      52 + ((residue - 1) / (393 - 1)) * (800 - 2 * P - 52 - 16);
    const grid = [0xe5, 0xe7, 0xeb];
    // Each image with the offset of the plot box in it and its width: the
    // canvas image in the SVG export is the plot box alone.
    const images: [Blob, number, number][] = [
      [await screenPNG(el), P, 800],
      [(await plot.exportPNG?.(1)) as Blob, P, 800],
      [svgImagePNG(plot.exportSVG?.() ?? ""), 0, 800 - 2 * P],
    ];
    for (const [png, o, w] of images) {
      for (const label of ["5", "10", "15", "20"]) {
        // The gridline shows where no stem stands, at residue 200.
        let nearest = 255;
        for (let dy = -2; dy <= 2; dy += 1) {
          const p = await pngPixel(png, w, x(200) + o, lineY(label) + dy + o);
          nearest = Math.min(nearest, far(p, grid));
        }
        expect(nearest).toBeLessThan(12);
      }
      // The head at count 10 sits on the line through 10 and covers it,
      // left of the count written in its middle.
      for (let dy = -2; dy <= 2; dy += 1) {
        const p = await pngPixel(png, w, x(100) - 7 + o, lineY("10") + dy + o);
        expect(isRed(p)).toBe(true);
      }
      // The stem at residue 300 crosses the line through 5 and covers it.
      let crossing = 0;
      for (let dx = -1; dx <= 1; dx += 1) {
        const p = await pngPixel(png, w, x(300) + dx + o, lineY("5") + o);
        crossing = Math.max(crossing, far(p, grid));
      }
      expect(crossing).toBeGreaterThan(20);
    }
  });

  it("writes each domain name in a colour that reads on its fill", () => {
    // Before the fix every name was near-white, which is unreadable on the
    // yellow, orange and sky blue of the default palette.
    const names = ["TAD", "PRD", "DBD", "L2", "L3", "OD", "CTD", "NLS"];
    const el = container(900, 440);
    instances.push(
      createLollipop(el, {
        data: {
          columns: { position: [10], count: [1] },
          meta: {
            length: 800,
            domains: names.map((name, i) => ({
              name,
              start: 1 + i * 100,
              end: 90 + i * 100,
            })),
          },
        },
      }),
    );
    const labels = svgTexts(el).filter((t) =>
      names.includes(t.textContent ?? ""),
    );
    expect(labels).toHaveLength(names.length);
    for (const t of labels) {
      // The canvas under the name holds the domain's fill.
      const fill = pixel(
        el,
        Number(t.getAttribute("x")),
        Number(t.getAttribute("y")) - 4,
      );
      const ink = hexRGB(t.getAttribute("fill") ?? "");
      expect(contrast(ink, fill)).toBeGreaterThanOrEqual(3);
    }
  });

  it("fills the domains from a palette of their own, not the class colours", () => {
    // Before the fix the domains took the class palette in order, so in a
    // TP53 plot the first domain was Missense blue and the DNA-binding
    // domain Frameshift green.
    const names = ["D1", "D2", "D3", "D4", "D5", "D6", "D7", "D8"];
    const hex = (c: number[]) =>
      `#${c.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
    for (const nClasses of [4, 8, 12]) {
      const classes = Array.from({ length: nClasses }, (_, i) => `C${i + 1}`);
      const el = container(900, 440);
      const plot = createLollipop(el, {
        data: {
          columns: { position: [790], count: [1], class: ["C1"] },
          meta: {
            length: 800,
            classes,
            domains: names.map((name, i) => ({
              name,
              start: 1 + i * 95,
              end: 90 + i * 95,
            })),
          },
        },
      });
      // The default class colours: the palettes, and the legend dots drawn.
      const classFills = new Set(
        [
          ...TOL_BRIGHT,
          ...OKABE_ITO,
          ...PALETTE_20,
          ...Array.from(el.querySelectorAll("svg circle")).map(
            (c) => c.getAttribute("fill") ?? "",
          ),
        ].map((c) => c.toLowerCase()),
      );
      const fills = names.map((name) => {
        const t = svgTexts(el).find(
          (s) => s.textContent === name,
        ) as SVGTextElement;
        return pixel(
          el,
          Number(t.getAttribute("x")),
          Number(t.getAttribute("y")) - 4,
        );
      });
      for (const f of fills) expect(classFills.has(hex(f))).toBe(false);
      for (let i = 1; i < fills.length; i += 1) {
        const a = fills[i - 1] as number[];
        const b = fills[i] as number[];
        const diff = a.reduce(
          (s, v, k) => s + Math.abs(v - (b[k] as number)),
          0,
        );
        expect(diff).toBeGreaterThanOrEqual(60);
      }
      plot.destroy();
      el.remove();
    }
  });

  it("writes a name too long for its domain whole under the band", () => {
    // Before the fix such a name was cut to fit its domain, or left out.
    const small = textSizes(defaultTheme).small;
    const w = (s: string) => textWidth(s, small, defaultTheme.fontFamily);
    const narrow = Math.ceil(6 + w("Tra\u2026")) + 1;
    const el = container(852, 440);
    const plot = createLollipop(el, {
      data: {
        columns: { position: [700], count: [1] },
        meta: {
          length: 785,
          domains: [
            { name: "Proline rich", start: 20, end: 220 },
            {
              name: "Transactivation domain 2",
              start: 300,
              end: 300 + narrow,
            },
            { name: "Tetramerisation", start: 500, end: 510 },
          ],
        },
      },
    });
    instances.push(plot);
    const { band, domains } = plot.marks();
    if (!band) throw new Error("the band is drawn");
    const e = el.getBoundingClientRect();
    const texts = svgTexts(el);
    const inside = texts.find((t) => t.textContent === "Proline rich");
    expect(inside).toBeDefined();
    const box = (t: SVGTextElement) => {
      const r = t.getBoundingClientRect();
      return { x0: r.left - e.left, x1: r.right - e.left, y0: r.top - e.top };
    };
    const ib = box(inside as SVGTextElement);
    expect(ib.y0).toBeLessThan(band.y1);
    for (const [k, name] of [
      [1, "Transactivation domain 2"],
      [2, "Tetramerisation"],
    ] as const) {
      const t = texts.find((s) => s.textContent === name);
      expect(t, name).toBeDefined();
      const b = box(t as SVGTextElement);
      const d = domains.find((x) => x.index === k);
      if (!d) throw new Error(`${name} is drawn`);
      // Under the band, and under its own domain.
      expect(b.y0, name).toBeGreaterThanOrEqual(band.y1);
      expect(b.x0, name).toBeLessThan(d.x1);
      expect(b.x1, name).toBeGreaterThan(d.x0);
    }
    // The tooltip on the narrow domain gives its name too.
    const o = (
      el.querySelector("svg") as SVGSVGElement
    ).getBoundingClientRect();
    const d = domains.find((x) => x.index === 1);
    if (!d) throw new Error("the domain is drawn");
    expect(
      hoverAt(
        el,
        (d.x0 + d.x1) / 2 - (o.left - e.left),
        (d.y0 + d.y1) / 2 - (o.top - e.top),
      ),
    ).toContain("Transactivation domain 2");
  });

  it("cuts the names the rows under the band cannot hold, and leaves out one too narrow for three characters", () => {
    // Six narrow numbered domains side by side: two rows under the band
    // hold some of their names whole, and the others go back into their
    // domains, cut to "Tra" and an ellipsis with their numbers, or left
    // out where even that does not fit.
    const small = textSizes(defaultTheme).small;
    const w = (s: string) => textWidth(s, small, defaultTheme.fontFamily);
    const cut = Math.ceil(6 + w("Tra\u2026 1")) + 1;
    const tight = Math.ceil(6 + w("Te\u2026")) + 1;
    const crowd = (name: string, from: number, width: number) =>
      Array.from({ length: 6 }, (_, k) => ({
        name: `${name} ${k + 1}`,
        start: from + k * (width + 3),
        end: from + k * (width + 3) + width,
      }));
    for (const [stem, rest, width] of [
      ["Transactivation domain", "Tra", cut],
      ["Tetramerisation motif", "Tet", tight],
    ] as const) {
      const el = container(852, 440);
      const plot = createLollipop(el, {
        data: {
          columns: { position: [760], count: [1] },
          meta: { length: 785, domains: crowd(stem, 300, width) },
        },
      });
      instances.push(plot);
      const { band, domains } = plot.marks();
      if (!band) throw new Error("the band is drawn");
      const e = el.getBoundingClientRect();
      const shown = svgTexts(el).filter((t) =>
        (t.textContent ?? "").startsWith(stem.slice(0, 2)),
      );
      let whole = 0;
      let cuts = 0;
      for (const t of shown) {
        const s = t.textContent ?? "";
        const r = t.getBoundingClientRect();
        if (s.startsWith(stem)) {
          whole += 1;
          expect(r.top - e.top, s).toBeGreaterThanOrEqual(band.y1);
          continue;
        }
        // A cut name keeps three characters and its number, in its domain.
        expect(s).toMatch(new RegExp(`^${rest}\\u2026 \\d$`));
        cuts += 1;
        const d = domains.find((x) => x.index === Number(s.slice(-1)) - 1);
        if (!d) throw new Error(`${s} has its domain`);
        expect(r.left - e.left, s).toBeGreaterThanOrEqual(d.x0 - 0.5);
        expect(r.right - e.left, s).toBeLessThanOrEqual(d.x1 + 0.5);
      }
      expect(whole, stem).toBeGreaterThan(0);
      if (stem === "Transactivation domain") {
        // Every name shows, whole or cut.
        expect(whole + cuts).toBe(6);
        expect(cuts).toBeGreaterThan(0);
      } else {
        // No cut fits: the names the rows do not hold are left out.
        expect(cuts).toBe(0);
        expect(whole).toBeLessThan(6);
      }
    }
  });

  it("draws no gridline for a grid colour that paints nothing, and reads var()", () => {
    // Before the fix the canvas kept its last stroke colour for a grid
    // colour it could not read: black on the first draw, the stem colour
    // after setOptions.
    const data = {
      columns: { position: [100, 300], count: [10, 20] },
      meta: { length: 393 },
    };
    /** The pixels across the gridline through 10, where no stem stands. */
    const acrossGrid = (el: HTMLElement) => {
      const ten = yTicks(el).find(
        (t) => t.textContent === "10",
      ) as SVGTextElement;
      const y = Number(ten.getAttribute("y")) - 0.35 * 11;
      const x = 52 + ((200 - 1) / (393 - 1)) * (800 - 52 - 16);
      return [-2, -1, 0, 1, 2].map((dy) => pixel(el, x, y + dy));
    };
    const white = [255, 255, 255];
    for (const grid of ["none", "grey90", "transparent", ""]) {
      const el = container(800, 440);
      instances.push(
        createLollipop(el, { data, options: { theme: { grid } } }),
      );
      for (const p of acrossGrid(el)) expect(p).toEqual(white);
    }
    const el = container(800, 440);
    const plot = createLollipop(el, { data });
    instances.push(plot);
    expect(acrossGrid(el).some((p) => far(p, white) > 12)).toBe(true);
    plot.setOptions({ theme: { grid: "none" } });
    for (const p of acrossGrid(el)) expect(p).toEqual(white);
    // A var() grid colour takes the custom property of the plot element,
    // drawn at the grid opacity over the white background.
    const styled = container(800, 440);
    styled.style.setProperty("--lollipop-grid", "#ff00ff");
    instances.push(
      createLollipop(styled, {
        data,
        options: { theme: { grid: "var(--lollipop-grid)" } },
      }),
    );
    const faint = [255, Math.round(255 * (1 - GRID_OPACITY)), 255];
    expect(acrossGrid(styled).some((p) => far(p, faint) < 12)).toBe(true);
  });

  it("uses the given domain colours, with names that read on each", () => {
    // Before the fix a fill that was not a 3- or 6-digit hex colour, such
    // as "gold", kept the light name: 1.3 to 1 on gold.
    const fills = [
      "#1B2A41",
      "#F5E6A8",
      "gold",
      "yellow",
      "#FFD700CC",
      "rgb(20 30 60)",
    ];
    const names = fills.map((_, i) => `N${i + 1}`);
    const el = container(900, 440);
    instances.push(
      createLollipop(el, {
        data: {
          columns: { position: [790], count: [1] },
          meta: {
            length: 800,
            domains: names.map((name, i) => ({
              name,
              start: 1 + i * 120,
              end: 100 + i * 120,
            })),
            domainColors: fills,
          },
        },
      }),
    );
    const label = (name: string) =>
      svgTexts(el).find((t) => t.textContent === name) as SVGTextElement;
    // The canvas under a name holds its domain's fill.
    const under = (name: string) =>
      pixel(
        el,
        Number(label(name).getAttribute("x")),
        Number(label(name).getAttribute("y")) - 4,
      );
    // Each opaque colour is drawn as given, not from the domain palette.
    for (const [name, rgb] of [
      ["N1", [0x1b, 0x2a, 0x41]],
      ["N2", [0xf5, 0xe6, 0xa8]],
      ["N3", [255, 215, 0]],
      ["N4", [255, 255, 0]],
      ["N6", [20, 30, 60]],
    ] as const) {
      expect(under(name)).toEqual(rgb);
    }
    // A dark fill takes the light name, a light one the dark name.
    for (const name of ["N1", "N6"]) {
      expect(label(name).getAttribute("fill")).toBe("#FBF7EF");
    }
    for (const name of ["N2", "N3", "N4", "N5"]) {
      expect(label(name).getAttribute("fill")).toBe("#233038");
    }
    for (const name of names) {
      const ink = hexRGB(label(name).getAttribute("fill") ?? "");
      expect(contrast(ink, under(name))).toBeGreaterThanOrEqual(3);
    }
  });

  it("keeps two count labels clear of each other when the stems have little room", () => {
    // Before the fix a top count of 3 on a short stem area read 0, 2 and 4,
    // with each label over the next.
    for (const [h, fontSize, top] of [
      [180, 16, 3],
      [220, 22, 23],
    ] as const) {
      const el = container(800, h);
      instances.push(
        createLollipop(el, {
          data: {
            columns: {
              position: [100, 200],
              count: [top, 1],
              class: ["Missense", "Missense"],
            },
            meta: { length: 393, classes: ["Missense"] },
          },
          options: { theme: { fontSize } },
        }),
      );
      const ys = yTicks(el).map((t) => Number(t.getAttribute("y")));
      // A stem area too short for two labels keeps its top label alone.
      expect(ys.length).toBeGreaterThanOrEqual(1);
      // The digits of neighbouring labels do not touch.
      const size = textSizes({ fontSize }).label;
      for (let i = 1; i < ys.length; i += 1) {
        expect(
          (ys[i - 1] as number) - (ys[i] as number),
        ).toBeGreaterThanOrEqual(size);
      }
    }
  });

  it("scales counts below 1 to the stem height, with decimal ticks", () => {
    // Before the fix whole-number steps put a top of 0.3 on an axis from 0
    // to 1, with the tallest stem at 30 percent of the height.
    const el = container(800, 440);
    instances.push(
      createLollipop(el, {
        data: {
          columns: { position: [100, 200, 300], count: [0.3, 0.12, 0.05] },
          meta: { length: 393 },
        },
        options: { yLabel: "frequency" },
      }),
    );
    const values = yTicks(el).map((t) => Number(t.textContent));
    expect(values.length).toBeGreaterThanOrEqual(3);
    expect(values[0]).toBe(0);
    const top = values[values.length - 1] as number;
    expect(top).toBeGreaterThanOrEqual(0.3);
    expect(top).toBeLessThan(0.5);
  });

  it("shows no domain tooltip when domains are hidden", () => {
    const el = container(600, 300);
    const data = {
      columns: { position: [10], count: [1] },
      meta: { length: 100, domains: [{ name: "DBD", start: 20, end: 80 }] },
    };
    const plot = createLollipop(el, { data });
    instances.push(plot);
    // Find the backbone band by its domain label, then hover it.
    const label = svgTexts(el).find(
      (t) => t.textContent === "DBD",
    ) as SVGTextElement;
    const x = Number(label.getAttribute("x"));
    const y = Number(label.getAttribute("y")) - 3;
    expect(hoverAt(el, x, y)).toContain("DBD");
    plot.setOptions({ showDomains: false });
    expect(hoverAt(el, x, y)).not.toContain("DBD");
  });
});

describe("lollipop counts from Python and large counts", () => {
  /** The y tick labels of a plot of `data`, as numbers, and the plot. */
  function axisOf(data: Record<string, unknown>, options = {}) {
    const el = container(800, 440);
    const plot = createLollipop(el, {
      data: data as never,
      options,
    });
    instances.push(plot);
    return { el, labels: yTicks(el) };
  }

  it("fits the axis to float32 counts, with no extra step", () => {
    // Before the fix Python's 0.3 gave an axis to 0.35, 0.1 one to 0.12,
    // and a 0.3 + 0.1 stack one to 0.5; R gives 0.3, 0.1 and 0.4.
    for (const [position, count, top] of [
      [[100], [0.3], 0.3],
      [[100], [0.1], 0.1],
      [[100, 100], [0.3, 0.1], 0.4],
    ] as const) {
      const { labels } = axisOf({
        columns: {
          position: new Float32Array(position),
          count: new Float32Array(count),
        },
        meta: { length: 393 },
      });
      const values = labels.map((t) => Number(t.textContent));
      expect(values.at(-1)).toBe(top);
    }
  });

  it("prints a float32 count to seven digits, with the y label as its unit", () => {
    // Before the fix the tooltip read "0.30000001192092896 samples".
    const { el, labels } = axisOf(
      {
        columns: {
          position: new Float32Array([100]),
          count: new Float32Array([0.3]),
          label: ["R175H"],
        },
        meta: { length: 393 },
      },
      { yLabel: "frequency" },
    );
    const top = labels.find((t) => Number(t.textContent) === 0.3);
    expect(top).toBeDefined();
    const y = Number(top?.getAttribute("y")) - 0.35 * 11;
    const x = 52 + ((100 - 1) / (393 - 1)) * (800 - 52 - 16);
    const tip = hoverAt(el, x, y);
    expect(tip).toContain("frequency: 0.3");
    expect(tip).not.toContain("0.3000");
    expect(tip).not.toContain("sample");
  });

  it("keeps the sample wording for the default y label", () => {
    const { el, labels } = axisOf({
      columns: { position: [100], count: [1], label: ["R175H"] },
      meta: { length: 393 },
    });
    const top = labels.find((t) => t.textContent === "1") as SVGTextElement;
    const y = Number(top.getAttribute("y")) - 0.35 * 11;
    const x = 52 + ((100 - 1) / (393 - 1)) * (800 - 52 - 16);
    expect(hoverAt(el, x, y)).toContain("1 sample");
  });

  it("prints every count label in one unit", () => {
    // Before the fix the axis read 200k to 800k, then 1.0M.
    const { labels } = axisOf({
      columns: { position: [100, 200], count: [1000000, 800000] },
      meta: { length: 393 },
    });
    const text = labels.map((t) => t.textContent ?? "");
    expect(text.at(-1)).toBe("1.0M");
    for (const s of text.slice(1)) expect(s).toMatch(/M$/);
  });

  it("draws no domain for a fill that paints nothing, and reads var()", () => {
    // A plain fillStyle keeps its last colour for "none" and var(), so the
    // first domain took the backbone colour and the second no magenta.
    const el = container(800, 440);
    el.style.setProperty("--lollipop-domain", "#ff00ff");
    instances.push(
      createLollipop(el, {
        data: {
          columns: { position: [300], count: [1] },
          meta: {
            length: 393,
            domains: [
              { name: "N1", start: 20, end: 120 },
              { name: "N2", start: 150, end: 250 },
            ],
            domainColors: ["none", "var(--lollipop-domain)"],
          },
        },
      }),
    );
    // Above the 8 px backbone bar, inside the domain band.
    const at = (name: string) => {
      const t = svgTexts(el).find(
        (s) => s.textContent === name,
      ) as SVGTextElement;
      return pixel(
        el,
        Number(t.getAttribute("x")),
        Number(t.getAttribute("y")) - 0.35 * 9 - 7,
      );
    };
    expect(at("N1")).toEqual([255, 255, 255]);
    expect(at("N2")).toEqual([255, 0, 255]);
  });
});

describe("lollipop count labels and legend rows on a short widget", () => {
  const CLASSES = [
    "Missense_Mutation",
    "Nonsense_Mutation",
    "Frame_Shift_Del",
    "Frame_Shift_Ins",
    "Splice_Site",
    "In_Frame_Del",
    "In_Frame_Ins",
    "Translation_Start_Site",
  ];
  /** One stem of each of the eight classes. */
  const eight = () => ({
    columns: {
      position: CLASSES.map((_, i) => 40 + i * 40),
      count: CLASSES.map((_, i) => 40 - i * 4),
      class: CLASSES,
    },
    meta: { length: 393, classes: CLASSES },
  });
  const counts = (el: HTMLElement) => yTicks(el).map((t) => t.textContent);
  /** Smallest distance between the baselines of two count labels. */
  function closest(el: HTMLElement): number {
    const ys = yTicks(el).map((t) => Number(t.getAttribute("y")));
    let d = Number.POSITIVE_INFINITY;
    for (let i = 1; i < ys.length; i += 1) {
      d = Math.min(d, Math.abs((ys[i] as number) - (ys[i - 1] as number)));
    }
    return d;
  }

  it("keeps 0 and the top where they are clear but closer than the full gap", () => {
    // Before the fix a 200 px widget at a 16 px font showed "50" alone,
    // where "0" and "50" were 19 px from each other with 14.7 px text.
    const plot = PLOTS.find((p) => p.name === "lollipop");
    for (const width of [640, 400, 900]) {
      const el = container(width, 200);
      instances.push(
        plot?.make(el, { fontSize: 16 }) as PlotomicsInstance<unknown>,
      );
      expect(counts(el), `${width} px`).toEqual(["0", "50"]);
      expect(closest(el)).toBeGreaterThanOrEqual(14.7 + 2);
    }
  });

  it("keeps the legend rows while 0 and the top count fit", () => {
    // Before the fix the legend gave up a row for three count labels: at
    // 640 x 200 it showed four classes and "+4 more".
    const el = container(640, 200);
    instances.push(
      createLollipop(el, {
        data: eight(),
        options: { theme: { fontSize: 12 } },
      }),
    );
    const texts = svgTexts(el).map((t) => t.textContent);
    for (const c of CLASSES) expect(texts).toContain(c);
    expect(texts.some((t) => /^\+\d+ more$/.test(t ?? ""))).toBe(false);
    // The stems take the room over them that no label needs, which holds
    // a count label more.
    expect(counts(el)).toEqual(["0", "20", "40"]);
  });

  it("keeps the count labels clear at 800 x 180 with a 16 px font", () => {
    // Eight classes, and the two stems of one class that #207 checked.
    const two = {
      columns: {
        position: [100, 200],
        count: [3, 1],
        class: ["Missense", "Missense"],
      },
      meta: { length: 393, classes: ["Missense"] },
    };
    for (const data of [eight(), two]) {
      const el = container(800, 180);
      instances.push(
        createLollipop(el, { data, options: { theme: { fontSize: 16 } } }),
      );
      expect(counts(el).length).toBeGreaterThanOrEqual(1);
      expect(closest(el)).toBeGreaterThanOrEqual(14.7 + 2);
    }
  });

  it("keeps the layout of the default height", () => {
    // At the R and Python default of 440 px the legend shows every class
    // and the count axis its five labels.
    for (const width of [640, 900]) {
      const el = container(width, 440);
      instances.push(
        createLollipop(el, {
          data: eight(),
          options: { theme: { fontSize: 12 } },
        }),
      );
      const texts = svgTexts(el).map((t) => t.textContent);
      for (const c of CLASSES) expect(texts).toContain(c);
      expect(counts(el)).toEqual(["0", "10", "20", "30", "40"]);
    }
  });
});

describe("lollipop labels at small sizes", () => {
  // TP53 hotspots with four domains and six PTMs, as R's example draws them.
  // Before the fix, at 300 x 200 px with fontSize 16, "R158H" was placed
  // beside a head near the baseline, over the DNA-binding domain.
  const labels = [
    "R175H",
    "R248Q",
    "R248W",
    "R273H",
    "R273C",
    "G245S",
    "R282W",
    "Y220C",
    "H179R",
    "R158H",
    "R213*",
    "R196*",
    "R342*",
    "R306*",
    "R337C",
    "R249S",
    "C176F",
    "C238Y",
    "X234_splice",
    "P152fs",
  ];
  const tp53 = {
    columns: {
      position: [
        175, 248, 248, 273, 273, 245, 282, 220, 179, 158, 213, 196, 342, 306,
        337, 249, 176, 238, 234, 152,
      ],
      count: [
        86, 62, 55, 50, 44, 30, 28, 25, 20, 18, 16, 14, 12, 10, 9, 8, 7, 6, 5,
        4,
      ],
      class: [
        ...new Array<string>(10).fill("Missense"),
        ...new Array<string>(4).fill("Nonsense"),
        ...new Array<string>(4).fill("Missense"),
        "Splice",
        "Frame_Shift_Del",
      ],
      label: labels,
    },
    meta: {
      length: 393,
      gene: "TP53",
      uniprot: "P04637",
      classes: ["Missense", "Nonsense", "Frame_Shift_Del", "Splice"],
      domains: [
        { name: "Transactivation domain 1", start: 6, end: 29 },
        { name: "Transactivation domain 2", start: 35, end: 59 },
        { name: "P53 DNA-binding domain", start: 95, end: 288 },
        { name: "P53 tetramerisation motif", start: 319, end: 357 },
      ],
      // One colour no head or label takes, to find the blocks by.
      domainColors: ["#ff00ff"],
      ptms: [15, 20, 46, 315, 382, 392].map((position) => ({
        position,
        type: "Phospho",
      })),
      labelIndex: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    },
  };

  /** The same hotspots, with every variant asked to be labelled. */
  const everyLabel = {
    ...tp53,
    meta: { ...tp53.meta, labelIndex: labels.map((_, i) => i) },
  };

  it("keeps every variant label clear of the domain blocks", () => {
    for (const [data, labelLayout] of [
      [tp53, "above"],
      [everyLabel, "above"],
      [tp53, "beside"],
      [everyLabel, "beside"],
    ] as const) {
      for (const [w, h, fontSize] of [
        [300, 200, 16],
        [300, 200, 12],
        [360, 240, 14],
        [400, 260, 16],
        [500, 300, 16],
        [900, 440, 12],
        [900, 440, 20],
        [250, 180, 8],
        [1600, 300, 16],
      ] as const) {
        const el = container(w, h);
        const plot = createLollipop(el, {
          data,
          options: { theme: { fontSize }, labelLayout },
        });
        const canvas = el.querySelector("canvas") as HTMLCanvasElement;
        const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
        const ratio = canvas.width / canvas.clientWidth;
        const d = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        const magenta = (x: number, y: number) => {
          const i = (y * canvas.width + x) * 4;
          return d[i] === 255 && d[i + 1] === 0 && d[i + 2] === 255;
        };
        const origin = canvas.getBoundingClientRect();
        const shown = svgTexts(el).filter((t) =>
          labels.includes(t.textContent ?? ""),
        );
        const where = `${w} x ${h}, font ${fontSize}, ${labelLayout}`;
        expect(shown.length, where).toBeGreaterThan(0);
        for (const t of shown) {
          // The box of the label, trimmed to one em across its line, as the
          // text size tests measure it.
          const r = t.getBoundingClientRect();
          const trim = 0.18 * Number(t.getAttribute("font-size"));
          const x0 = Math.ceil((r.left - origin.left) * ratio);
          const x1 = Math.floor((r.right - origin.left) * ratio);
          const y0 = Math.ceil((r.top + trim - origin.top) * ratio);
          const y1 = Math.floor((r.bottom - trim - origin.top) * ratio);
          let hit = 0;
          for (
            let y = Math.max(0, y0);
            y < Math.min(canvas.height, y1);
            y += 1
          ) {
            for (
              let x = Math.max(0, x0);
              x < Math.min(canvas.width, x1);
              x += 1
            ) {
              if (magenta(x, y)) hit += 1;
            }
          }
          expect(hit, `${where}: "${t.textContent}"`).toBe(0);
        }
        plot.destroy();
        el.remove();
      }
    }
  });

  it("shows a label whose letters clear the domain band", () => {
    // The bound once counted the whole font box, with room for a
    // descender: "P152fs" has none, and its letters cleared the band by
    // 1.5 to 2 px, but it was left out.
    for (const [w, h, fontSize, name] of [
      [900, 440, 20, "P152fs"],
      [400, 260, 16, "P152fs"],
    ] as const) {
      const el = container(w, h);
      const plot = createLollipop(el, {
        data: everyLabel,
        options: { theme: { fontSize }, labelLayout: "beside" },
      });
      const shown = svgTexts(el).map((t) => t.textContent);
      expect(shown, `${w} x ${h}, font ${fontSize}`).toContain(name);
      plot.destroy();
      el.remove();
    }
  });
});

describe("lollipop variants with a missing position", () => {
  // R sends NA as null; Python sends NaN.
  for (const [what, missingPos] of [
    ["null", null],
    ["NaN", Number.NaN],
  ] as const) {
    it(`leaves out a variant at a ${what} position, and it sets no axis`, () => {
      const el = container(900, 440);
      instances.push(
        createLollipop(el, {
          data: {
            columns: {
              position: [missingPos as unknown as number, 50, 50, 120],
              count: [9, 4, 2, 3],
              label: ["p.?", "A50B", "A50C", "C120D"],
            },
            meta: { length: 200, labelIndex: [0, 1, 2, 3] },
          },
        }),
      );
      // The tallest stem is the 6 samples at residue 50; the 9 of the
      // variant with no position set the axis before.
      const top = Math.max(...yTicks(el).map((t) => Number(t.textContent)));
      expect(top).toBeGreaterThanOrEqual(6);
      expect(top).toBeLessThan(9);
      expect(svgTexts(el).some((t) => t.textContent === "p.?")).toBe(false);
      // Nothing is drawn left of residue 1, where it stood.
      let tip = "";
      for (let y = 20; y < 380; y += 2) tip += hoverAt(el, 50, y);
      expect(tip).not.toContain("p.?");
    });
  }

  it("labels the most recurrent variants that are drawn", () => {
    const el = container(900, 440);
    instances.push(
      createLollipop(el, {
        data: {
          columns: {
            position: [Number.NaN, 50, 120],
            count: [9, 4, 3],
            label: ["p.?", "A50B", "C120D"],
          },
          meta: { length: 200 },
        },
        options: { labelTopN: 2 },
      }),
    );
    const shown = svgTexts(el)
      .map((t) => t.textContent ?? "")
      .filter((s) => ["p.?", "A50B", "C120D"].includes(s))
      .sort();
    expect(shown).toEqual(["A50B", "C120D"]);
  });
});

describe("lollipop with a missing class", () => {
  it("names it NA in the legend and the tooltip, and colours its head", () => {
    const el = container(900, 440);
    instances.push(
      createLollipop(el, {
        data: {
          columns: {
            position: [100, 300],
            count: [5, 5],
            class: ["Missense", null as unknown as string],
            label: ["A100B", "C300D"],
          },
          meta: {
            length: 393,
            classes: ["Missense", null as unknown as string],
            classColors: ["#ff0000", "#0000ff"],
            labelIndex: [],
          },
        },
      }),
    );
    expect(svgTexts(el).some((t) => t.textContent === "NA")).toBe(true);
    const x = 52 + ((300 - 1) / (393 - 1)) * (BOX_W - 52 - 16);
    let headY = -1;
    for (let y = 0; y < 440 && headY < 0; y += 1) {
      if (isBlue(pixel(el, x, y))) headY = y + 3;
    }
    // The head took the foreground colour before.
    expect(headY).toBeGreaterThan(0);
    expect(hoverAt(el, x, headY)).toContain("NA");
  });
});

describe("lollipop nested domains", () => {
  const outer = { name: "Outer", start: 10, end: 100 };
  const inner = { name: "Inner", start: 40, end: 70 };
  for (const [what, domains] of [
    ["outer first", [outer, inner]],
    ["inner first", [inner, outer]],
  ] as const) {
    it(`keeps both names clear and in view, ${what}`, () => {
      const el = container(800, 300);
      instances.push(
        createLollipop(el, {
          data: {
            columns: { position: [30, 90], count: [3, 2] },
            meta: {
              length: 120,
              domains: [...domains],
              domainColors: domains.map((d) =>
                d === inner ? "#0000ff" : "#ff0000",
              ),
            },
          },
        }),
      );
      const name = (s: string) =>
        svgTexts(el).find((t) => t.textContent === s) as SVGTextElement;
      const o = name("Outer");
      const i = name("Inner");
      expect(o).toBeDefined();
      expect(i).toBeDefined();
      expect(
        overlaps(o.getBoundingClientRect(), i.getBoundingClientRect()),
      ).toBe(false);
      // The inner domain is drawn over the outer one in either order.
      const ix = Number(i.getAttribute("x"));
      const iy = Number(i.getAttribute("y")) - 3;
      expect(isBlue(pixel(el, ix - 20, iy))).toBe(true);
      // The tooltip names the domain the pointer is on.
      expect(hoverAt(el, ix, iy)).toContain("Inner");
      expect(hoverAt(el, Number(o.getAttribute("x")), iy)).toContain("Outer");
    });
  }
});

describe("lollipop modification sites", () => {
  const ptms = [
    { position: 50, type: "Phosphorylation" },
    { position: 50, type: "Acetylation" },
    { position: 150, type: null },
  ];
  function make(el: HTMLElement) {
    const lp = createLollipop(el, {
      data: {
        columns: {
          position: [30, 90],
          count: [3, 2],
          class: ["Missense", "Missense"],
        },
        meta: { length: 200, classes: ["Missense"], ptms },
      },
    });
    instances.push(lp);
    return lp;
  }
  /** The axis line's y, and the x of a residue, from the residue ticks. */
  function axis(el: HTMLElement) {
    const tick = Array.from(el.querySelectorAll("svg line")).find(
      (l) => Number(l.getAttribute("y2")) - Number(l.getAttribute("y1")) === 4,
    ) as SVGLineElement;
    const at = (s: string) =>
      Number(
        svgTexts(el)
          .find(
            (t) =>
              t.textContent === s && t.getAttribute("text-anchor") === "middle",
          )
          ?.getAttribute("x"),
      );
    const x1 = at("1");
    const xn = at("200");
    return {
      axisY: Number(tick.getAttribute("y1")),
      px: (r: number) => x1 + ((r - 1) / 199) * (xn - x1),
    };
  }

  it("names the types and the residue of the site under the pointer", () => {
    const el = container(800, 300);
    make(el);
    const a = axis(el);
    const tip = hoverAt(el, a.px(50) + 2, a.axisY - 7);
    expect(tip).toContain("Phosphorylation, Acetylation");
    expect(tip).toContain("residue 50");
    // A site with no type reads NA.
    expect(hoverAt(el, a.px(150), a.axisY - 7)).toContain("NA");
    // Between the sites there is nothing to show.
    expect(hoverAt(el, a.px(100), a.axisY - 7)).toBe("");
  });

  it("ends the legend with a key naming the types", () => {
    const el = container(800, 300);
    const lp = make(el);
    const key = svgTexts(el).find((t) => t.textContent?.startsWith("PTM"));
    expect(key?.textContent).toBe("PTM: Phosphorylation, Acetylation, NA");
    const cls = svgTexts(el).find((t) => t.textContent === "Missense");
    expect(key?.getAttribute("y")).toBe(cls?.getAttribute("y"));
    expect(Number(key?.getAttribute("x"))).toBeGreaterThan(
      Number(cls?.getAttribute("x")),
    );
    // Without the track there is no key, and no tooltip over it.
    lp.setOptions({ showPtms: false });
    expect(svgTexts(el).some((t) => t.textContent?.startsWith("PTM"))).toBe(
      false,
    );
  });
});

/** The corners of a text's font box, trimmed as the text size tests trim it,
 * in the coordinates of its SVG, rotation included. */
function textQuad(t: SVGTextElement): DOMPoint[] {
  const b = t.getBBox();
  const trim = 0.18 * Number(t.getAttribute("font-size"));
  const m = t.getCTM() as DOMMatrix;
  return [
    [b.x, b.y + trim],
    [b.x + b.width, b.y + trim],
    [b.x + b.width, b.y + b.height - trim],
    [b.x, b.y + b.height - trim],
  ].map(([x, y]) => new DOMPoint(x, y).matrixTransform(m));
}

/** Whether two convex quads overlap, by the separating axis test. */
function quadsOverlap(a: DOMPoint[], b: DOMPoint[]): boolean {
  for (const q of [a, b]) {
    for (let i = 0; i < q.length; i += 1) {
      const p0 = q[i] as DOMPoint;
      const p1 = q[(i + 1) % q.length] as DOMPoint;
      const nx = p1.y - p0.y;
      const ny = p0.x - p1.x;
      const span = (r: DOMPoint[]) => {
        const v = r.map((p) => p.x * nx + p.y * ny);
        return [Math.min(...v), Math.max(...v)] as const;
      };
      const [amin, amax] = span(a);
      const [bmin, bmax] = span(b);
      if (amax <= bmin || bmax <= amin) return false;
    }
  }
  return true;
}

/** The anchor of a rotated label, from its rotate() transform. */
function anchorOf(t: SVGTextElement): { angle: number; x: number; y: number } {
  const m = /rotate\(\s*(-?[\d.]+)[\s,]+(-?[\d.]+)[\s,]+(-?[\d.]+)\s*\)/.exec(
    t.getAttribute("transform") ?? "",
  );
  return m
    ? { angle: Number(m[1]), x: Number(m[2]), y: Number(m[3]) }
    : { angle: 0, x: Number.NaN, y: Number.NaN };
}

/** The counts written in the heads: centred and bold. */
function headCounts(el: HTMLElement): SVGTextElement[] {
  return svgTexts(el).filter(
    (t) =>
      t.getAttribute("text-anchor") === "middle" &&
      t.hasAttribute("font-weight"),
  );
}

describe("lollipop labels above the plot", () => {
  // The TP53 hotspots of the small-size tests, at a common size.
  const names = [
    "R175H",
    "R248Q",
    "R248W",
    "R273H",
    "R273C",
    "G245S",
    "R282W",
    "Y220C",
    "H179R",
    "R158H",
    "R213*",
    "R196*",
  ];
  const data = {
    columns: {
      position: [175, 248, 248, 273, 273, 245, 282, 220, 179, 158, 213, 196],
      count: [86, 62, 55, 50, 44, 30, 28, 25, 20, 18, 16, 14],
      class: new Array<string>(12).fill("Missense"),
      label: names,
    },
    meta: {
      length: 393,
      classes: ["Missense"],
      classColors: ["#ff0000"],
      labelIndex: names.map((_, i) => i),
    },
  };

  it("sets every label above the heads, rotated, clear of the others and in view", () => {
    // Before the fix the labels sat beside their heads, upright.
    const el = container(900, 440);
    instances.push(createLollipop(el, { data }));
    const labels = svgTexts(el).filter((t) =>
      names.includes(t.textContent ?? ""),
    );
    expect(labels.map((t) => t.textContent).sort()).toEqual([...names].sort());
    const quads = labels.map(textQuad);
    // The top of the highest head, from the canvas.
    const canvas = el.querySelector("canvas") as HTMLCanvasElement;
    const ratio = canvas.width / canvas.clientWidth;
    const img = (
      canvas.getContext("2d") as CanvasRenderingContext2D
    ).getImageData(0, 0, canvas.width, canvas.height).data;
    let headTop = Infinity;
    for (let y = 0; y < canvas.height && headTop === Infinity; y += 1) {
      for (let x = 0; x < canvas.width; x += 1) {
        const k = (y * canvas.width + x) * 4;
        if (isRed([img[k], img[k + 1], img[k + 2]] as number[])) {
          headTop = y / ratio;
          break;
        }
      }
    }
    const svg = (
      el.querySelector("svg") as SVGSVGElement
    ).getBoundingClientRect();
    for (let i = 0; i < labels.length; i += 1) {
      const t = labels[i] as SVGTextElement;
      const a = anchorOf(t);
      expect(a.angle).toBeLessThanOrEqual(-45);
      expect(a.angle).toBeGreaterThanOrEqual(-60);
      const q = quads[i] as DOMPoint[];
      for (const p of q) {
        expect(p.x).toBeGreaterThanOrEqual(-0.5);
        expect(p.x).toBeLessThanOrEqual(svg.width + 0.5);
        expect(p.y).toBeGreaterThanOrEqual(-0.5);
        expect(p.y).toBeLessThan(headTop);
      }
      for (let j = i + 1; j < labels.length; j += 1) {
        expect(
          quadsOverlap(q, quads[j] as DOMPoint[]),
          `${t.textContent} and ${labels[j]?.textContent}`,
        ).toBe(false);
      }
      // A leader line starts just under the anchor.
      let ink = 0;
      for (let dx = -1; dx <= 1; dx += 1) {
        const c = pixel(el, a.x + dx, a.y + 4);
        ink = Math.max(ink, 255 - Math.min(...c));
      }
      expect(ink, `${t.textContent}`).toBeGreaterThan(20);
    }
  });

  it("keeps every text clear of the others and in view at each text size", () => {
    // The cases of the text size tests, which read the labels beside the
    // heads, with the labels above the plot.
    const full = {
      columns: data.columns,
      meta: {
        ...data.meta,
        gene: "TP53",
        uniprot: "P04637",
        domains: [
          { name: "P53 transactivation motif", start: 6, end: 29 },
          { name: "P53 DNA-binding domain", start: 95, end: 288 },
          { name: "P53 tetramerisation motif", start: 318, end: 358 },
        ],
        ptms: [
          { position: 15, type: "Phospho" },
          { position: 382, type: "Acetyl" },
        ],
      },
    };
    for (const [w, h, fontSize] of [
      [900, 440, 12],
      [900, 440, 16],
      [400, 440, 12],
      [400, 440, 16],
      [300, 440, 16],
    ] as const) {
      const el = container(w, h);
      instances.push(
        createLollipop(el, { data: full, options: { theme: { fontSize } } }),
      );
      const where = `${w} x ${h}, font ${fontSize}`;
      const all = svgTexts(el).filter((t) => (t.textContent ?? "") !== "");
      expect(
        all.filter((t) => anchorOf(t).angle === -60).length,
        where,
      ).toBeGreaterThan(0);
      const quads = all.map(textQuad);
      const svg = (
        el.querySelector("svg") as SVGSVGElement
      ).getBoundingClientRect();
      for (let i = 0; i < all.length; i += 1) {
        const q = quads[i] as DOMPoint[];
        const name = `${where}: ${all[i]?.textContent}`;
        for (const p of q) {
          expect(p.x, name).toBeGreaterThanOrEqual(-0.5);
          expect(p.x, name).toBeLessThanOrEqual(svg.width + 0.5);
          expect(p.y, name).toBeGreaterThanOrEqual(-0.5);
          expect(p.y, name).toBeLessThanOrEqual(svg.height + 0.5);
        }
        for (let j = i + 1; j < all.length; j += 1) {
          expect(
            quadsOverlap(q, quads[j] as DOMPoint[]),
            `${name} and ${all[j]?.textContent}`,
          ).toBe(false);
        }
      }
    }
  });

  it("keeps the most recurrent labels when they do not all fit across", () => {
    const n = 40;
    const crowd = {
      columns: {
        position: Array.from({ length: n }, (_, i) => 100 + i),
        count: Array.from({ length: n }, (_, i) => n - i),
        class: new Array<string>(n).fill("Missense"),
        label: Array.from({ length: n }, (_, i) => `V${100 + i}A`),
      },
      meta: {
        length: 393,
        classes: ["Missense"],
        classColors: ["#ff0000"],
        labelIndex: Array.from({ length: n }, (_, i) => i),
      },
    };
    const el = container(500, 440);
    instances.push(createLollipop(el, { data: crowd }));
    const shown = svgTexts(el)
      .map((t) => t.textContent ?? "")
      .filter((s) => /^V\d+A$/.test(s));
    expect(shown.length).toBeGreaterThan(3);
    expect(shown.length).toBeLessThan(n);
    // The count falls along the list, so the labels kept are the first ones.
    const kept = shown
      .map((s) => Number(s.slice(1, -1)) - 100)
      .sort((a, b) => a - b);
    expect(kept).toEqual(Array.from({ length: shown.length }, (_, i) => i));
    const quads = svgTexts(el)
      .filter((t) => /^V\d+A$/.test(t.textContent ?? ""))
      .map(textQuad);
    for (let i = 0; i < quads.length; i += 1) {
      for (let j = i + 1; j < quads.length; j += 1) {
        expect(
          quadsOverlap(quads[i] as DOMPoint[], quads[j] as DOMPoint[]),
        ).toBe(false);
      }
    }
  });

  it("puts the labels beside the heads when asked, or with no room above", () => {
    for (const [w, h, fontSize, labelLayout] of [
      [900, 440, 12, "beside"],
      [300, 200, 16, "above"],
    ] as const) {
      const el = container(w, h);
      const plot = createLollipop(el, {
        data,
        options: { labelLayout, theme: { fontSize } },
      });
      const labels = svgTexts(el).filter((t) =>
        names.includes(t.textContent ?? ""),
      );
      expect(labels.length, `${w} x ${h}`).toBeGreaterThan(0);
      for (const t of labels) expect(t.hasAttribute("transform")).toBe(false);
      plot.destroy();
      el.remove();
    }
  });
});

describe("lollipop counts in the heads", () => {
  it("writes the count in a head that holds it, in a colour that reads", () => {
    // Before the fix no head showed its count.
    const el = container(900, 440);
    instances.push(
      createLollipop(el, {
        data: {
          columns: {
            position: [100, 200, 300],
            count: [60, 40, 1],
            class: ["Missense", "Nonsense", "Missense"],
          },
          meta: {
            length: 393,
            classes: ["Missense", "Nonsense"],
            classColors: ["#1a237e", "#ffeb3b"],
          },
        },
      }),
    );
    const counts = headCounts(el);
    // The head seen once is too small for its count.
    expect(counts.map((t) => t.textContent).sort()).toEqual(["40", "60"]);
    for (const t of counts) {
      const x = Number(t.getAttribute("x"));
      const y = Number(t.getAttribute("y"));
      const r = t.getBBox();
      // The head colour beside the digits, and the ink of the digits.
      const head = pixel(
        el,
        r.x - 2,
        y - 0.35 * Number(t.getAttribute("font-size")),
      );
      const ink = hexRGB(t.getAttribute("fill") ?? "");
      expect(
        contrast(head, ink),
        `${t.textContent} at ${x}`,
      ).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("writes no count on a head another head covers", () => {
    const el = container(900, 440);
    instances.push(
      createLollipop(el, {
        data: {
          columns: {
            position: [175, 248, 248],
            count: [100, 20, 1],
            class: ["Missense", "Missense", "Nonsense"],
          },
          meta: {
            length: 393,
            classes: ["Missense", "Nonsense"],
            classColors: ["#ff0000", "#0000ff"],
          },
        },
      }),
    );
    expect(headCounts(el).map((t) => t.textContent)).toEqual(["100"]);
  });

  it("writes the count of each head with a quarter of the top count, in any font", () => {
    // Before the fix a head of the default radius 11 was too small for
    // "100" in fonts with wide digits, so the hotspots showed no count.
    // Verdana has digits about as wide as the default font of Linux.
    const data = {
      columns: {
        position: [60, 120, 180, 240, 300, 330, 360],
        count: [100, 60, 30, 25, 24, 10, 1],
        class: new Array<string>(7).fill("Missense"),
      },
      meta: { length: 393, classes: ["Missense"] },
    };
    for (const fontFamily of [defaultTheme.fontFamily, "Verdana"]) {
      const el = container(900, 440);
      const plot = createLollipop(el, {
        data,
        options: { theme: { fontFamily } },
      });
      const counts = headCounts(el);
      const shown = counts.map((t) => t.textContent);
      for (const c of ["100", "60", "30", "25"]) {
        expect(shown, fontFamily).toContain(c);
      }
      const box = el.getBoundingClientRect();
      for (const t of counts) {
        // The count text keeps the size of the theme, and lies in its head.
        expect(Number(t.getAttribute("font-size"))).toBeGreaterThanOrEqual(11);
        const r = t.getBoundingClientRect();
        const head = plot
          .marks()
          .heads.find(
            (h) =>
              Math.hypot(
                h.x - (r.left + r.right) / 2 + box.left,
                h.y - (r.top + r.bottom) / 2 + box.top,
              ) < 2,
          );
        expect(head, `${t.textContent} in ${fontFamily}`).toBeDefined();
        expect(r.width / 2 + 1).toBeLessThan((head as { r: number }).r);
      }
      plot.destroy();
      el.remove();
    }
  });

  it("grows a head past the largest radius for a wide count, up to twice it", () => {
    const one = (count: number) => ({
      columns: { position: [100], count: [count], class: ["Missense"] },
      meta: { length: 393, classes: ["Missense"] },
    });
    const el = container(900, 440);
    const plot = createLollipop(el, { data: one(12345) });
    instances.push(plot);
    expect(headCounts(el).map((t) => t.textContent)).toEqual(["12345"]);
    const r = (plot.marks().heads[0] as { r: number }).r;
    expect(r).toBeGreaterThan(11);
    expect(r).toBeLessThanOrEqual(22);
    // A count wider than a head twice the largest radius is not written,
    // and the head keeps the largest radius.
    plot.setData(one(123456789) as never);
    expect(headCounts(el)).toEqual([]);
    expect((plot.marks().heads[0] as { r: number }).r).toBeCloseTo(11, 5);
  });
});

describe("lollipop rare variants", () => {
  const x = (residue: number) =>
    52 + ((residue - 1) / (393 - 1)) * (BOX_W - 52 - 16);
  const lineY = (t: SVGTextElement) => Number(t.getAttribute("y")) - 0.35 * 11;
  const pair = (counts: number[]) => ({
    columns: {
      position: [100, 300],
      count: counts,
      class: ["Missense", "Missense"],
    },
    meta: { length: 393, classes: ["Missense"], classColors: ["#ff0000"] },
  });

  it("draws a rare head lighter than a hotspot's, in the same hue", () => {
    // Before the fix every head had one weight, so a dense run of one-off
    // variants read as a dark band.
    const el = container(900, 440);
    instances.push(createLollipop(el, { data: pair([60, 1]) }));
    const ticks = yTicks(el);
    const y0 = lineY(ticks[0] as SVGTextElement);
    const yTop = lineY(ticks.at(-1) as SVGTextElement);
    const top = Number((ticks.at(-1) as SVGTextElement).textContent);
    const yOf = (v: number) => y0 - (v / top) * (y0 - yTop);
    const rare = pixel(el, x(300), yOf(1));
    // The hotspot's head left of the count in its middle.
    const hot = pixel(el, x(100) - 8, yOf(60));
    expect(isRed(hot)).toBe(true);
    expect(rare[0]).toBeGreaterThan(200);
    expect(rare[1] as number).toBeGreaterThan((hot[1] as number) + 40);
    expect(Math.abs((rare[1] as number) - (rare[2] as number))).toBeLessThan(8);
  });

  it("draws the stem of a rare variant lighter than a hotspot's", () => {
    // A square-root axis gives the rare stem room to show under its head.
    const el = container(900, 440);
    instances.push(
      createLollipop(el, { data: pair([250, 1]), options: { yScale: "sqrt" } }),
    );
    const y0 = lineY(yTicks(el)[0] as SVGTextElement);
    /** The darkest pixel across a stem, 5 px over the baseline. */
    const stemInk = (residue: number) => {
      let ink = 0;
      for (let dx = -1; dx <= 1; dx += 1) {
        const c = pixel(el, x(residue) + dx, y0 - 5);
        ink = Math.max(ink, 765 - c.reduce((a, v) => a + v, 0));
      }
      return ink;
    };
    expect(stemInk(100)).toBeGreaterThan(60);
    expect(stemInk(300)).toBeGreaterThan(0);
    expect(stemInk(300)).toBeLessThan(0.6 * stemInk(100));
  });
});

describe("lollipop count axis scales", () => {
  const data = {
    columns: {
      position: [50, 100, 150, 200, 250, 300],
      count: [1, 2, 5, 12, 40, 160],
      class: new Array<string>(6).fill("Missense"),
    },
    meta: { length: 393, classes: ["Missense"], classColors: ["#ff0000"] },
  };
  const x = (residue: number) =>
    52 + ((residue - 1) / (393 - 1)) * (BOX_W - 52 - 16);
  const lineY = (t: SVGTextElement) => Number(t.getAttribute("y")) - 0.35 * 11;

  for (const [scale, first, place] of [
    ["sqrt", 0, (v: number, top: number) => Math.sqrt(v / top)],
    ["log", 1, (v: number, top: number) => Math.log10(v) / Math.log10(top)],
  ] as const) {
    it(`spaces the ticks and the heads on a ${scale} axis`, () => {
      // Before the fix the axis was linear only.
      const el = container(900, 440);
      instances.push(createLollipop(el, { data, options: { yScale: scale } }));
      const ticks = yTicks(el);
      const values = ticks.map((t) => Number(t.textContent));
      expect(values[0]).toBe(first);
      const top = values.at(-1) as number;
      expect(top).toBeGreaterThanOrEqual(160);
      // Between the ends, 1, 2 and 5 times a power of ten.
      for (const v of values.slice(1, -1)) {
        const m = v / 10 ** Math.floor(Math.log10(v) + 1e-9);
        expect([1, 2, 5]).toContain(Math.round(m * 1e6) / 1e6);
      }
      const y0 = lineY(ticks[0] as SVGTextElement);
      const yTop = lineY(ticks.at(-1) as SVGTextElement);
      for (const t of ticks.slice(1, -1)) {
        const share = (y0 - lineY(t)) / (y0 - yTop);
        expect(share).toBeCloseTo(place(Number(t.textContent), top), 2);
      }
      // The head of count 12 sits where the axis puts 12.
      const y12 = y0 - place(12, top) * (y0 - yTop);
      expect(isRed(pixel(el, x(200), y12))).toBe(true);
    });
  }

  it("reads an unknown scale as linear", () => {
    const linear = container(900, 440);
    const other = container(900, 440);
    instances.push(createLollipop(linear, { data }));
    instances.push(
      createLollipop(other, {
        data,
        options: { yScale: "cubic" as unknown as "linear" },
      }),
    );
    expect(yTicks(other).map((t) => t.textContent)).toEqual(
      yTicks(linear).map((t) => t.textContent),
    );
  });
});

/** Fixed class colours, so no check reads a colour of the default palette. */
const CLASS_PALETTE = ["#1b9e77", "#d95f02", "#7570b3"];

/** The keyed entries of the legend, in drawing order. */
function legendEntries(el: HTMLElement): SVGGElement[] {
  return Array.from(el.querySelectorAll("[data-legend-key]")) as SVGGElement[];
}

/** A colour as [r, g, b], from "#rrggbb". */
function rgb(hex: string): number[] {
  return [1, 3, 5].map((k) => Number.parseInt(hex.slice(k, k + 2), 16));
}

/** Two hotspots of two classes, labelled, and one modification site. */
const TWO_CLASSES = {
  columns: {
    position: [100, 300],
    count: [20, 20],
    class: ["Missense", "Nonsense"],
    label: ["R100H", "R300*"],
  },
  meta: {
    length: 400,
    classes: ["Missense", "Nonsense"],
    labelIndex: [0, 1],
    ptms: [{ position: 200, type: "Phospho" }],
  },
};

function twoClasses(
  options: Record<string, unknown> = {},
  width = 900,
  height = 440,
) {
  const el = container(width, height);
  const plot = createLollipop(el, {
    data: TWO_CLASSES,
    options: { theme: { categorical: CLASS_PALETTE }, ...options },
  });
  instances.push(plot);
  return { el, plot };
}

/** The centre of each head, left to right, from the count written in it. */
function headCentres(el: HTMLElement): { x: number; y: number }[] {
  return headCounts(el)
    .map((t) => ({
      x: Number(t.getAttribute("x")),
      y:
        Number(t.getAttribute("y")) -
        0.35 * Number(t.getAttribute("font-size")),
    }))
    .sort((a, b) => a.x - b.x);
}

/** How dark the stem is a little under a head: the ink across 5 px. */
function stemInk(el: HTMLElement, head: { x: number; y: number }): number {
  let ink = 0;
  for (let dx = -2; dx <= 2; dx += 1) {
    ink += 255 - Math.min(...pixel(el, head.x + dx, head.y + 30));
  }
  return ink;
}

describe("lollipop legend positions", () => {
  /** The box of the legend group. */
  const legendBox = (el: HTMLElement) =>
    (
      (legendEntries(el)[0] as SVGGElement).parentElement as Element
    ).getBoundingClientRect();
  const textBox = (el: HTMLElement, label: string) =>
    (
      svgTexts(el).find((t) => t.textContent === label) as SVGTextElement
    ).getBoundingClientRect();

  it("draws the classes with round swatches and the site key last, under the axis by default", () => {
    const { el } = twoClasses();
    const entries = legendEntries(el);
    expect(entries.map((g) => g.getAttribute("data-legend-key"))).toEqual([
      "0",
      "1",
      "ptm",
    ]);
    entries.slice(0, 2).forEach((g, k) => {
      const swatch = g.querySelector("circle");
      expect(swatch?.getAttribute("fill")).toBe(CLASS_PALETTE[k]);
    });
    // The site key shows the mark of a site, a tick over a dot.
    const key = entries[2] as SVGGElement;
    expect(key.textContent).toBe("PTM: Phospho");
    const mark = key.querySelector("g");
    expect(mark?.querySelector("line")).not.toBeNull();
    expect(mark?.querySelector("circle")?.getAttribute("r")).toBe("2");
    // Under the residue axis title.
    expect(legendBox(el).top).toBeGreaterThan(
      textBox(el, "amino-acid position").bottom,
    );
  });

  it("puts the legend above the plot, at the right, or nowhere", () => {
    const top = twoClasses({ legendPosition: "top" }).el;
    const box = legendBox(top);
    for (const t of svgTexts(top)) {
      if (t.closest("[data-legend-key]")) continue;
      expect(box.bottom).toBeLessThanOrEqual(t.getBoundingClientRect().top);
    }

    const right = twoClasses({ legendPosition: "right" }).el;
    const side = legendBox(right);
    expect(side.left).toBeGreaterThan(textBox(right, "400").right);
    expect(side.right).toBeLessThanOrEqual(
      right.getBoundingClientRect().right + 0.5,
    );
    // At the right the entries go one under the other.
    const ys = legendEntries(right).map((g) => g.getBoundingClientRect().top);
    expect(ys[1]).toBeGreaterThan(ys[0] as number);
    expect(ys[2]).toBeGreaterThan(ys[1] as number);

    const none = twoClasses({ legendPosition: "none" }).el;
    expect(legendEntries(none)).toEqual([]);
    expect(svgTexts(none).some((t) => t.textContent?.startsWith("PTM"))).toBe(
      false,
    );
  });
});

describe("lollipop class emphasis", () => {
  const faded = (el: HTMLElement) =>
    legendEntries(el).filter((g) => g.getAttribute("opacity") === "0.25")
      .length;
  const label = (el: HTMLElement, s: string) =>
    svgTexts(el).find((t) => t.textContent === s) as SVGTextElement;
  const click = (el: HTMLElement, x: number, y: number) => {
    const r = (
      el.querySelector("svg") as SVGSVGElement
    ).getBoundingClientRect();
    el.dispatchEvent(
      new MouseEvent("click", {
        clientX: r.left + x,
        clientY: r.top + y,
        bubbles: true,
      }),
    );
  };

  it("fades the heads, stems and labels of the other classes while a class is hovered", () => {
    const { el } = twoClasses();
    const [missense, nonsense] = headCentres(el) as [
      { x: number; y: number },
      { x: number; y: number },
    ];
    const head = (h: { x: number; y: number }) => pixel(el, h.x, h.y);
    // A hotspot's head in its class colour, a little lighter.
    const kept = head(missense);
    const shown = head(nonsense);
    expect(far(kept, rgb(CLASS_PALETTE[0] as string))).toBeLessThan(30);
    expect(far(shown, rgb(CLASS_PALETTE[1] as string))).toBeLessThan(30);
    const stem = stemInk(el, nonsense);
    expect(stem).toBeGreaterThan(100);

    const [entry] = legendEntries(el) as [SVGGElement];
    entry.dispatchEvent(new MouseEvent("mouseenter"));
    expect(faded(el)).toBe(2);
    expect(head(missense)).toEqual(kept);
    // A quarter of the head's colour over the white background.
    const want = shown.map((v) => Math.round(0.25 * v + 0.75 * 255));
    head(nonsense).forEach((v, k) => {
      expect(Math.abs(v - (want[k] as number))).toBeLessThanOrEqual(2);
    });
    expect(stemInk(el, nonsense)).toBeLessThan(0.5 * stem);
    expect(label(el, "R300*").getAttribute("opacity")).toBe("0.25");
    expect(label(el, "R100H").getAttribute("opacity")).toBeNull();

    entry.dispatchEvent(new MouseEvent("mouseleave"));
    expect(faded(el)).toBe(0);
    expect(head(nonsense)).toEqual(shown);
    expect(label(el, "R300*").getAttribute("opacity")).toBeNull();

    // The site key picks out the site track: every head fades.
    const key = legendEntries(el)[2] as SVGGElement;
    key.dispatchEvent(new MouseEvent("mouseenter"));
    expect(faded(el)).toBe(2);
    expect(head(missense)).not.toEqual(kept);
    key.dispatchEvent(new MouseEvent("mouseleave"));
  });

  it("pins a class on a click, in the legend or on a head, and clears it", () => {
    const { el, plot } = twoClasses();
    const [missense, nonsense] = headCentres(el) as [
      { x: number; y: number },
      { x: number; y: number },
    ];
    const shown = pixel(el, nonsense.x, nonsense.y);
    const [first] = legendEntries(el) as [SVGGElement];
    first.dispatchEvent(new MouseEvent("mouseenter"));
    first.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    first.dispatchEvent(new MouseEvent("mouseleave"));
    expect(faded(el)).toBe(2);
    expect(pixel(el, nonsense.x, nonsense.y)).not.toEqual(shown);
    // A click on empty space clears it.
    click(el, 4, 4);
    expect(faded(el)).toBe(0);
    expect(pixel(el, nonsense.x, nonsense.y)).toEqual(shown);

    // A click on the Nonsense head pins Nonsense.
    click(el, nonsense.x, nonsense.y);
    expect(faded(el)).toBe(2);
    expect(legendEntries(el)[1]?.getAttribute("opacity")).toBeNull();
    expect(label(el, "R100H").getAttribute("opacity")).toBe("0.25");
    // A second click on it clears it.
    click(el, nonsense.x, nonsense.y);
    expect(faded(el)).toBe(0);

    // New data clears a pin.
    click(el, missense.x, missense.y);
    expect(faded(el)).toBe(2);
    plot.setData(TWO_CLASSES);
    expect(faded(el)).toBe(0);
    expect(pixel(el, nonsense.x, nonsense.y)).toEqual(shown);
  });

  it("keeps a pinned class through a resize and in the exports", async () => {
    const { el, plot } = twoClasses();
    const [missense] = headCentres(el) as [{ x: number; y: number }];
    click(el, missense.x, missense.y);
    plot.resize(860, 420);
    expect(faded(el)).toBe(2);
    expect(label(el, "R300*").getAttribute("opacity")).toBe("0.25");
    const svg = plot.exportSVG?.() ?? "";
    expect(svg).toContain('opacity="0.25"');
    expect((await plot.exportPNG?.(1))?.type).toBe("image/png");
  });
});

describe("lollipop count axis", () => {
  it("draws the axis line and outward ticks in the axis colour, the numbers in the muted one", () => {
    const { el } = twoClasses({
      theme: {
        categorical: CLASS_PALETTE,
        axis: "#123456",
        muted: "#654321",
      },
    });
    const lines = Array.from(el.querySelectorAll("svg line"));
    const n = (l: Element, a: string) => Number(l.getAttribute(a));
    const axis = lines.find(
      (l) => n(l, "x1") === n(l, "x2") && n(l, "y2") - n(l, "y1") > 20,
    ) as Element;
    expect(axis).toBeDefined();
    expect(axis.getAttribute("stroke")).toBe("#123456");
    const labels = yTicks(el);
    expect(labels.length).toBeGreaterThan(1);
    // Just left of the stems, right of the numbers.
    for (const t of labels) {
      expect(Number(t.getAttribute("x"))).toBeLessThan(n(axis, "x1"));
      expect(t.getAttribute("fill")).toBe("#654321");
    }
    const ticks = lines.filter(
      (l) => n(l, "y1") === n(l, "y2") && n(l, "x2") === n(axis, "x1"),
    );
    expect(ticks.length).toBe(labels.length);
    for (const t of ticks) {
      expect(n(t, "x2") - n(t, "x1")).toBe(4);
      expect(t.getAttribute("stroke")).toBe("#123456");
    }
  });
});

describe("lollipop classes taken from the data", () => {
  /** Variants with MAF classes and no meta.classes. */
  const MAF = {
    columns: {
      position: [882, 635, 736, 300, 500, 700, 710, 720, 100],
      count: [18, 3, 3, 1, 1, 1, 1, 1, 1],
      class: [
        "Missense_Mutation",
        "Missense_Mutation",
        "Missense_Mutation",
        "Frame_Shift_Del",
        "Frame_Shift_Del",
        "Nonsense_Mutation",
        "Splice_Site",
        "Missense_Mutation",
        "Splice_Site",
      ],
      label: ["R882H", "R635W", "R736H", "a", "b", "c", "d", "e", "f"],
    },
    meta: { length: 912, gene: "DNMT3A" },
  };

  /** The legend entries, as [label, swatch colour]. */
  function legend(el: HTMLElement): [string, string][] {
    return Array.from(el.querySelectorAll("svg g[data-legend-key]")).map(
      (g) => [
        g.querySelector("text")?.textContent ?? "",
        (
          g
            .querySelector("circle, rect:not([fill='none'])")
            ?.getAttribute("fill") ?? ""
        ).toUpperCase(),
      ],
    );
  }

  /** Canvas pixels in the green of Missense_Mutation, at any opacity. */
  function greenPixels(el: HTMLElement): number {
    const canvas = el.querySelector("canvas") as HTMLCanvasElement;
    const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
    const d = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) {
      const [r, g, b] = [
        d[i] as number,
        d[i + 1] as number,
        d[i + 2] as number,
      ];
      if (g > r + 40 && g > b + 10) n += 1;
    }
    return n;
  }

  it("colours the heads and draws the legend with no classes given", () => {
    // Before the fix a lollipop with a class column and no meta.classes
    // drew grey heads and no legend.
    const el = container(900, 440);
    instances.push(createLollipop(el, { data: MAF }));
    expect(legend(el)).toEqual([
      ["Missense_Mutation", "#009E73"],
      ["Frame_Shift_Del", "#6A3D9A"],
      ["Splice_Site", "#E69F00"],
      ["Nonsense_Mutation", "#D55E00"],
    ]);
    expect(greenPixels(el)).toBeGreaterThan(200);
  });

  it("gives a class the colour the oncoplot gives it", () => {
    const lolli = container(900, 440);
    instances.push(createLollipop(lolli, { data: MAF }));
    const onco = container(700, 300);
    const classes = [
      "Splice_Site",
      "Nonsense_Mutation",
      "Missense_Mutation",
      "Frame_Shift_Del",
    ];
    instances.push(
      createOncoplot(onco, {
        data: {
          columns: { codes: [1, 2, 3, 4, 0, 1, 2, 3] },
          meta: {
            nrows: 2,
            ncols: 4,
            genes: ["DNMT3A", "TET2"],
            samples: ["S1", "S2", "S3", "S4"],
            classes,
          },
        },
      }),
    );
    const there = new Map(legend(onco));
    for (const [name, colour] of legend(lolli)) {
      expect(there.get(name)).toBe(colour);
    }
  });

  it("keeps the classes and colours that are given, and a theme palette", () => {
    const el = container(900, 440);
    const plot = createLollipop(el, {
      data: {
        ...MAF,
        meta: {
          ...MAF.meta,
          classes: [
            "Splice_Site",
            "Missense_Mutation",
            "Frame_Shift_Del",
            "Nonsense_Mutation",
          ],
          classColors: ["#111111", "#222222", "#333333", "#444444"],
        },
      },
    });
    instances.push(plot);
    expect(legend(el)).toEqual([
      ["Splice_Site", "#111111"],
      ["Missense_Mutation", "#222222"],
      ["Frame_Shift_Del", "#333333"],
      ["Nonsense_Mutation", "#444444"],
    ]);
    const themed = container(900, 440);
    instances.push(
      createLollipop(themed, {
        data: MAF,
        options: { theme: { categorical: ["#aa0000", "#00aa00", "#0000aa"] } },
      }),
    );
    expect(legend(themed).map(([, c]) => c)).toEqual([
      "#AA0000",
      "#00AA00",
      "#0000AA",
      "#AA0000",
    ]);
  });
});
