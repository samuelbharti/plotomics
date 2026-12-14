import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type UpsetOptions,
  createUpset,
  degreeColours,
  emptyDotBytes,
} from "../../src/components/upset.js";
import {
  type PlotomicsInstance,
  type PlotomicsTheme,
  TOL_BRIGHT,
  darkTheme,
} from "../../src/core/index.js";

// The colours of the UpSet plot: by set (the default), by the number of
// sets a bar joins, and of highlighted intersections, on screen, on hover
// and in the exports. upset-look.test.ts checks the plot in one colour.

/** Four intersections of three sets: {A}, {A, B}, {B, C}, {C}. */
const data = {
  columns: { size: [40, 30, 20, 10] },
  meta: {
    sets: ["A", "B", "C"],
    setSizes: [70, 55, 33],
    membership: [1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1],
    total: 120,
  },
};

const light: Partial<PlotomicsTheme> = {
  background: "#ffffff",
  foreground: "#111111",
  axis: "#334455",
  grid: "#dddddd",
  muted: "#777777",
  padding: 0,
};

const BAR = "#334455";
const [BLUE, RED, GREEN, YELLOW] = TOL_BRIGHT as [
  string,
  string,
  string,
  string,
];

let instances: PlotomicsInstance<unknown>[] = [];
afterEach(() => {
  for (const i of instances) i.destroy();
  instances = [];
  document.body.replaceChildren();
});

function mount(
  options: Partial<UpsetOptions> = {},
  theme: Partial<PlotomicsTheme> = light,
  size: [number, number] = [500, 400],
) {
  const el = document.createElement("div");
  el.style.cssText = `width:${size[0]}px;height:${size[1]}px;`;
  document.body.appendChild(el);
  const plot = createUpset(el, { data, options: { ...options, theme } });
  instances.push(plot);
  return { el, plot };
}

const texts = (el: HTMLElement) =>
  Array.from(el.querySelectorAll("svg text")) as SVGTextElement[];

function textOf(el: HTMLElement, s: string, anchor = "end"): SVGTextElement {
  return texts(el).find(
    (t) => t.textContent === s && t.getAttribute("text-anchor") === anchor,
  ) as SVGTextElement;
}

/**
 * Where the marks sit, in px of the plot box: the middle of column `i`,
 * the middle of row `k`, a point inside the bar of column `i` (10 px
 * under its count) and a point inside the set-size bar of set `k` (6 px
 * left of its size, which starts 3 px right of the bar).
 */
function geometry(el: HTMLElement) {
  const box = Number(el.querySelector("svg")?.getAttribute("width"));
  const a = textOf(el, "A");
  const b = textOf(el, "B");
  const left = Number(a.getAttribute("x")) + 10;
  const colW = (box - left - 2) / data.columns.size.length;
  const rowH = Number(b.getAttribute("y")) - Number(a.getAttribute("y"));
  const rowA =
    Number(a.getAttribute("y")) - 0.35 * Number(a.getAttribute("font-size"));
  const cy = (k: number) => rowA + k * rowH;
  return {
    left,
    colW,
    rowH,
    cx: (i: number) => left + (i + 0.5) * colW,
    cy,
    inBar: (i: number) => {
      const count = textOf(el, String(data.columns.size[i]), "middle");
      return {
        x: left + (i + 0.5) * colW,
        y: Number(count.getAttribute("y")) + 10,
      };
    },
    inSetBar: (k: number) => {
      const t = textOf(el, String(data.meta.setSizes[k]), "start");
      return { x: Number(t.getAttribute("x")) - 6, y: cy(k) };
    },
  };
}

/** RGBA of a canvas at a point in CSS px. */
function px(canvas: HTMLCanvasElement, x: number, y: number): number[] {
  const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
  const k = canvas.width / canvas.clientWidth;
  const d = ctx.getImageData(Math.floor(x * k), Math.floor(y * k), 1, 1).data;
  return [d[0], d[1], d[2], d[3]] as number[];
}

/** The colour the screen shows at a point: the hover layer over the plot. */
function shown(el: HTMLElement, x: number, y: number): number[] {
  const [plot, hover] = Array.from(el.querySelectorAll("canvas"));
  const base = px(plot as HTMLCanvasElement, x, y);
  if (!hover) return base.slice(0, 3);
  const top = px(hover, x, y);
  const a = (top[3] as number) / 255;
  return [0, 1, 2].map((k) =>
    Math.round((top[k] as number) * a + (base[k] as number) * (1 - a)),
  );
}

const far = (a: number[], b: number[]) =>
  Math.max(...a.slice(0, 3).map((v, i) => Math.abs(v - (b[i] as number))));

const hex = (s: string) =>
  [1, 3, 5].map((i) => Number.parseInt(s.slice(i, i + 2), 16));

/** `c` at opacity `a` over white. */
const over = (c: string, a: number, bg = [255, 255, 255]) =>
  hex(c).map((v, k) => Math.round(v * a + (bg[k] as number) * (1 - a)));

/** Move the pointer to a point in px of the plot box. */
function moveTo(el: HTMLElement, x: number, y: number) {
  const r = (el.querySelector("svg") as SVGSVGElement).getBoundingClientRect();
  el.dispatchEvent(
    new MouseEvent("mousemove", {
      clientX: r.left + x,
      clientY: r.top + y,
      bubbles: true,
    }),
  );
}

/** The canvas pixels of the whole plot, as RGBA bytes. */
function canvasPixels(el: HTMLElement): Uint8ClampedArray {
  const c = el.querySelector("canvas") as HTMLCanvasElement;
  const ctx = c.getContext("2d") as CanvasRenderingContext2D;
  return ctx.getImageData(0, 0, c.width, c.height).data;
}

/** A rectangle in px of the plot box. */
interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Where an element of the overlay is, in px of the plot box. */
function boxOf(el: HTMLElement, node: Element): Box {
  const svg = (
    el.querySelector("svg") as SVGSVGElement
  ).getBoundingClientRect();
  const r = node.getBoundingClientRect();
  return { x: r.left - svg.left, y: r.top - svg.top, w: r.width, h: r.height };
}

const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** The legend group: the one `g` of the overlay. */
const legendOf = (el: HTMLElement) =>
  el.querySelector("svg > g") as SVGGElement | null;

/**
 * The legend of `el` lies inside the plot box, on no bar, dot, band or
 * gridline, and under no other text.
 */
function expectClear(el: HTMLElement) {
  const legend = legendOf(el) as SVGGElement;
  expect(legend).not.toBeNull();
  const lb = boxOf(el, legend);
  const width = Number(el.querySelector("svg")?.getAttribute("width"));
  const height = Number(el.querySelector("svg")?.getAttribute("height"));
  expect(lb.x).toBeGreaterThanOrEqual(0);
  expect(lb.y).toBeGreaterThanOrEqual(0);
  expect(lb.x + lb.w).toBeLessThanOrEqual(width + 0.5);
  expect(lb.y + lb.h).toBeLessThanOrEqual(height + 0.5);
  expect(marksIn(el, lb)).toBe(0);
  for (const t of texts(el)) {
    if (legend.contains(t)) continue;
    expect(overlaps(lb, boxOf(el, t)), t.textContent ?? "").toBe(false);
  }
}

/** How many canvas pixels in `b` differ from the background by more than 3. */
function marksIn(el: HTMLElement, b: Box, bg = [255, 255, 255]): number {
  const c = el.querySelector("canvas") as HTMLCanvasElement;
  const ctx = c.getContext("2d") as CanvasRenderingContext2D;
  const k = c.width / c.clientWidth;
  const x0 = Math.max(0, Math.floor(b.x * k));
  const y0 = Math.max(0, Math.floor(b.y * k));
  const w = Math.min(c.width - x0, Math.ceil(b.w * k));
  const h = Math.min(c.height - y0, Math.ceil(b.h * k));
  if (w <= 0 || h <= 0) return 0;
  const d = ctx.getImageData(x0, y0, w, h).data;
  let n = 0;
  for (let i = 0; i < d.length; i += 4) {
    if (far([d[i], d[i + 1], d[i + 2]] as number[], bg) > 3) n += 1;
  }
  return n;
}

describe("upset colours by set", () => {
  it("gives a set's size bar, its filled dots and the bar of the set alone its colour", () => {
    // Before the change every bar and filled dot was dark grey.
    const { el } = mount();
    const g = geometry(el);
    for (const [k, col, colour] of [
      [0, 0, BLUE],
      [2, 3, GREEN],
    ] as const) {
      const b = g.inBar(col);
      expect(far(shown(el, b.x, b.y), hex(colour)), `bar ${col}`).toBeLessThan(
        3,
      );
      expect(
        far(shown(el, g.cx(col), g.cy(k)), hex(colour)),
        `dot ${k}`,
      ).toBeLessThan(3);
      const s = g.inSetBar(k);
      expect(far(shown(el, s.x, s.y), hex(colour)), `set ${k}`).toBeLessThan(3);
    }
    // B has no bar of its own; its set-size bar and its dots take red.
    const s = g.inSetBar(1);
    expect(far(shown(el, s.x, s.y), hex(RED))).toBeLessThan(3);
    expect(far(shown(el, g.cx(1), g.cy(1)), hex(RED))).toBeLessThan(3);
    expect(far(shown(el, g.cx(2), g.cy(1)), hex(RED))).toBeLessThan(3);
    // The dot of A in the column of A and B keeps blue.
    expect(far(shown(el, g.cx(1), g.cy(0)), hex(BLUE))).toBeLessThan(3);
    // The empty dots keep their grey.
    const empty = emptyDotBytes(hex("#dddddd"), hex("#777777"));
    expect(far(shown(el, g.cx(0), g.cy(2)), empty)).toBeLessThan(3);
  });

  it("keeps the bars of two or more sets and the lines between dots in the bar colour", () => {
    for (const bar of [BAR, "#aa5500"]) {
      const { el } = mount(bar === BAR ? {} : { barColor: bar });
      const g = geometry(el);
      for (const i of [1, 2]) {
        const b = g.inBar(i);
        expect(far(shown(el, b.x, b.y), hex(bar)), `${bar} ${i}`).toBeLessThan(
          3,
        );
      }
      // The line between the dots of A and B, between the rows.
      expect(
        far(shown(el, g.cx(1), g.cy(0) + g.rowH / 2), hex(bar)),
      ).toBeLessThan(3);
      // A one-set bar keeps its set colour.
      const b = g.inBar(0);
      expect(far(shown(el, b.x, b.y), hex(BLUE))).toBeLessThan(3);
      instances.pop()?.destroy();
      el.remove();
    }
  });

  it("follows the theme palette, and takes setColors over it by name", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const palette = ["#e6194b", "#3cb44b", "#4363d8"];
      const { el, plot } = mount(
        { setColors: { B: "#8a2be2", nope: "#000000" } },
        { ...light, categorical: palette },
      );
      const g = geometry(el);
      const b = g.inBar(0);
      expect(far(shown(el, b.x, b.y), hex("#e6194b"))).toBeLessThan(3);
      const c = g.inBar(3);
      expect(far(shown(el, c.x, c.y), hex("#4363d8"))).toBeLessThan(3);
      const s = g.inSetBar(1);
      expect(far(shown(el, s.x, s.y), hex("#8a2be2"))).toBeLessThan(3);
      expect(far(shown(el, g.cx(2), g.cy(1)), hex("#8a2be2"))).toBeLessThan(3);
      // A name that is no set is named once, however often the plot draws.
      plot.resize(480, 400);
      plot.resize(500, 400);
      const named = warn.mock.calls.filter((c) =>
        String(c[0]).includes("setColors names no set: nope"),
      );
      expect(named).toHaveLength(1);
    } finally {
      warn.mockRestore();
    }
  });

  it("draws the set colours on a dark background", () => {
    const { el } = mount({}, { ...darkTheme, padding: 0 });
    const g = geometry(el);
    const b = g.inBar(0);
    expect(far(shown(el, b.x, b.y), hex(BLUE))).toBeLessThan(3);
    const s = g.inSetBar(2);
    expect(far(shown(el, s.x, s.y), hex(GREEN))).toBeLessThan(3);
    // The bars of two sets take the axis colour of the dark theme.
    const two = g.inBar(1);
    expect(far(shown(el, two.x, two.y), hex(darkTheme.axis))).toBeLessThan(3);
  });
});

describe("upset colours by degree", () => {
  const ramp = (dark = false) => degreeColours([1, 2], dark);

  it("colours each bar by the number of sets it joins, with a legend", () => {
    const { el } = mount({ colorBy: "degree" });
    const g = geometry(el);
    const one = ramp().get(1) as string;
    const two = ramp().get(2) as string;
    expect(far(hex(one), hex(two))).toBeGreaterThan(60);
    for (const [i, colour] of [
      [0, one],
      [1, two],
      [2, two],
      [3, one],
    ] as const) {
      const b = g.inBar(i);
      expect(far(shown(el, b.x, b.y), hex(colour)), `bar ${i}`).toBeLessThan(3);
    }
    // The set rows keep the bar colour: the filled dots, and the set-size
    // bars at 55%.
    expect(far(shown(el, g.cx(0), g.cy(0)), hex(BAR))).toBeLessThan(3);
    const s = g.inSetBar(0);
    expect(far(shown(el, s.x, s.y), over(BAR, 0.55))).toBeLessThan(3);
    // The legend: its title and an entry for 1 and 2 sets, in their colours.
    const legend = legendOf(el) as SVGGElement;
    expect(legend).not.toBeNull();
    const words = Array.from(legend.querySelectorAll("text")).map(
      (t) => t.textContent,
    );
    expect(words).toEqual(["Number of sets:", "1", "2"]);
    const fills = Array.from(legend.querySelectorAll("rect"))
      .map((r) => r.getAttribute("fill"))
      .filter((f) => f !== "none");
    expect(fills).toEqual([one, two]);
  });

  for (const position of ["top", "right", "bottom"] as const) {
    it(`puts the legend at the ${position}, clear of every mark and label`, () => {
      const { el } = mount({ colorBy: "degree", legendPosition: position });
      expectClear(el);
    });
  }

  const note = (el: HTMLElement) => textOf(el, "120 total");
  const y = (t: SVGTextElement) => Number(t.getAttribute("y"));

  /**
   * Whether the legend of `el` lies on the line of the corner note, as in
   * `plain`, the plot in one colour: the note stays where it is, the set
   * rows move down a few px at most, and the legend text starts above the
   * note's.
   */
  function expectInline(el: HTMLElement, plain: HTMLElement) {
    expect(y(note(el))).toBe(y(note(plain)));
    const moved = y(textOf(el, "A")) - y(textOf(plain, "A"));
    expect(moved).toBeGreaterThanOrEqual(0);
    expect(moved).toBeLessThan(3);
    const words = Array.from(
      (legendOf(el) as SVGGElement).querySelectorAll("text"),
    );
    expect(words.length).toBeGreaterThan(0);
    for (const t of words) {
      expect(boxOf(el, t).y).toBeLessThan(boxOf(el, note(el)).y + 8);
    }
  }

  it("lays the top legend on the line of the corner note at 800 px, and on a row of its own when that line is too short", () => {
    const wide: [number, number] = [800, 400];
    const plain = mount({ colorBy: "none" }, light, wide);
    const top = mount({ colorBy: "degree" }, light, wide);
    expectInline(top.el, plain.el);
    expectClear(top.el);
    // A width where the legend fits a row of its own but not the line of
    // the note: half the note and its gap short of it.
    const lw = boxOf(top.el, legendOf(top.el) as SVGGElement).w;
    const nw = boxOf(top.el, note(top.el)).w;
    const narrow = Math.ceil(geometry(top.el).left + lw + 2 + (nw + 12) / 2);
    const tight = mount({ colorBy: "degree" }, light, [narrow, 400]);
    const tightPlain = mount({ colorBy: "none" }, light, [narrow, 400]);
    expect(legendOf(tight.el)).not.toBeNull();
    expect(y(note(tight.el)) - y(note(tightPlain.el))).toBeGreaterThan(
      boxOf(tight.el, legendOf(tight.el) as SVGGElement).h,
    );
    expectClear(tight.el);
  });

  for (const [name, theme] of [
    ["at font size 12", { ...light, fontSize: 12 }],
    ["at font size 14", { ...light, fontSize: 14 }],
    ["at font size 20", { ...light, fontSize: 20 }],
    ["in Verdana", { ...light, fontFamily: "Verdana" }],
  ] as const) {
    it(`lays the top legend on the line of the corner note ${name}, clear of the counts and the bars`, () => {
      const size: [number, number] = [800, 400];
      const plain = mount({ colorBy: "none" }, theme, size);
      const top = mount({ colorBy: "degree" }, theme, size);
      expectInline(top.el, plain.el);
      expectClear(top.el);
      // With no counts, the tallest bar reaches the top of its panel.
      const bare = mount({ colorBy: "degree", showCounts: false }, theme, size);
      expectClear(bare.el);
    });
  }

  it("draws no legend at none, nor in the other modes", () => {
    for (const options of [
      { colorBy: "degree", legendPosition: "none" },
      { colorBy: "set", legendPosition: "right" },
      { colorBy: "none", legendPosition: "top" },
    ] as Partial<UpsetOptions>[]) {
      const { el } = mount(options);
      expect(legendOf(el), JSON.stringify(options)).toBeNull();
    }
  });

  it("turns the ramp round on a dark background", () => {
    const { el } = mount({ colorBy: "degree" }, { ...darkTheme, padding: 0 });
    const g = geometry(el);
    const b = g.inBar(0);
    expect(
      far(shown(el, b.x, b.y), hex(ramp(true).get(1) as string)),
    ).toBeLessThan(3);
    const c = g.inBar(1);
    expect(
      far(shown(el, c.x, c.y), hex(ramp(true).get(2) as string)),
    ).toBeLessThan(3);
    // The legend text takes the dark theme's colours.
    const legend = legendOf(el) as SVGGElement;
    const fills = new Set(
      Array.from(legend.querySelectorAll("text")).map((t) =>
        t.getAttribute("fill"),
      ),
    );
    expect([...fills].sort()).toEqual(
      [darkTheme.foreground, darkTheme.muted].sort(),
    );
  });
});

describe("upset highlights", () => {
  it("colours the bar, the filled dots and the line of a named intersection", () => {
    // The sets in any order; with no colour the first palette colour the
    // sets leave, yellow, which differs from blue, red, green and the bar.
    const { el } = mount({
      highlight: [["B", "A"], { sets: ["C", "B"], color: "#ff00ff" }],
    });
    const g = geometry(el);
    for (const [i, rows, colour] of [
      [1, [0, 1], YELLOW],
      [2, [1, 2], "#ff00ff"],
    ] as const) {
      const b = g.inBar(i);
      expect(far(shown(el, b.x, b.y), hex(colour)), `bar ${i}`).toBeLessThan(3);
      for (const k of rows) {
        expect(
          far(shown(el, g.cx(i), g.cy(k)), hex(colour)),
          `dot ${i} ${k}`,
        ).toBeLessThan(3);
      }
      expect(
        far(shown(el, g.cx(i), g.cy(rows[0]) + g.rowH / 2), hex(colour)),
        `line ${i}`,
      ).toBeLessThan(3);
    }
    // The set rows keep their colours.
    const s = g.inSetBar(1);
    expect(far(shown(el, s.x, s.y), hex(RED))).toBeLessThan(3);
  });

  it("goes over the set colours and the degree colours, the later entry first", () => {
    const { el } = mount({
      highlight: [
        { sets: ["A"], color: "#000000" },
        { sets: "A", color: "#ff8800" },
      ],
    });
    const g = geometry(el);
    const b = g.inBar(0);
    expect(far(shown(el, b.x, b.y), hex("#ff8800"))).toBeLessThan(3);
    expect(far(shown(el, g.cx(0), g.cy(0)), hex("#ff8800"))).toBeLessThan(3);
    // The set-size bar of A and its dot in another column keep blue.
    const s = g.inSetBar(0);
    expect(far(shown(el, s.x, s.y), hex(BLUE))).toBeLessThan(3);
    expect(far(shown(el, g.cx(1), g.cy(0)), hex(BLUE))).toBeLessThan(3);

    const degree = mount({
      colorBy: "degree",
      highlight: [{ sets: ["B", "C"], color: "#ff8800" }],
    });
    const d = geometry(degree.el);
    const c = d.inBar(2);
    expect(far(shown(degree.el, c.x, c.y), hex("#ff8800"))).toBeLessThan(3);
    const other = d.inBar(1);
    expect(
      far(
        shown(degree.el, other.x, other.y),
        hex(degreeColours([1, 2]).get(2) as string),
      ),
    ).toBeLessThan(3);
  });

  it("names a set that does not exist in a console warning", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      mount({ highlight: [["A", "Z"]] });
      expect(
        warn.mock.calls.some((c) =>
          String(c[0]).includes("highlight names no set: Z"),
        ),
      ).toBe(true);
    } finally {
      warn.mockRestore();
    }
  });
});

describe("upset colours on hover, in exports and through updates", () => {
  it("fades the coloured marks as it fades the grey ones", () => {
    const { el } = mount();
    const g = geometry(el);
    // Over column 1, {A, B}: its bar stays, the blue bar of A fades.
    moveTo(el, g.cx(1), g.cy(2));
    const kept = g.inBar(1);
    expect(far(shown(el, kept.x, kept.y), hex(BAR))).toBeLessThan(3);
    const a = g.inBar(0);
    expect(far(shown(el, a.x, a.y), over(BLUE, 0.3))).toBeLessThan(3);
    expect(far(shown(el, g.cx(1), g.cy(0)), hex(BLUE))).toBeLessThan(3);
    // The set-size bar of A, a set of the column, stays; that of C fades.
    const sa = g.inSetBar(0);
    expect(far(shown(el, sa.x, sa.y), hex(BLUE))).toBeLessThan(3);
    const sc = g.inSetBar(2);
    expect(far(shown(el, sc.x, sc.y), over(GREEN, 0.3))).toBeLessThan(3);
    // Over the name of C: its bar stays green, the bar of A fades.
    moveTo(el, Number(textOf(el, "C").getAttribute("x")) - 4, g.cy(2));
    const c = g.inBar(3);
    expect(far(shown(el, c.x, c.y), hex(GREEN))).toBeLessThan(3);
    expect(far(shown(el, a.x, a.y), over(BLUE, 0.3))).toBeLessThan(3);
    el.dispatchEvent(new MouseEvent("mouseleave"));
    expect(far(shown(el, a.x, a.y), hex(BLUE))).toBeLessThan(3);
  });

  it("hovers nothing over the legend", () => {
    const { el } = mount({ colorBy: "degree", legendPosition: "right" });
    const g = geometry(el);
    moveTo(el, g.cx(1), g.cy(2));
    expect(el.querySelectorAll("svg [opacity]").length).toBeGreaterThan(0);
    const lb = boxOf(el, legendOf(el) as SVGGElement);
    moveTo(el, lb.x + lb.w / 2, lb.y + lb.h / 2);
    expect(el.querySelectorAll("svg [opacity]").length).toBe(0);
  });

  it("keeps the colours in the PNG and SVG exports", async () => {
    const { el, plot } = mount({ highlight: [["A", "B"]] });
    const g = geometry(el);
    const png = (await plot.exportPNG?.(1)) as Blob;
    const bitmap = await createImageBitmap(png);
    const c = document.createElement("canvas");
    c.width = bitmap.width;
    c.height = bitmap.height;
    const ctx = c.getContext("2d") as CanvasRenderingContext2D;
    ctx.drawImage(bitmap, 0, 0);
    const at = (p: { x: number; y: number }) => {
      const d = ctx.getImageData(Math.floor(p.x), Math.floor(p.y), 1, 1).data;
      return [d[0], d[1], d[2]] as number[];
    };
    expect(far(at(g.inBar(0)), hex(BLUE))).toBeLessThan(3);
    expect(far(at(g.inBar(1)), hex(YELLOW))).toBeLessThan(3);
    expect(far(at(g.inSetBar(2)), hex(GREEN))).toBeLessThan(3);

    const degree = mount({ colorBy: "degree" });
    const svg = degree.plot.exportSVG?.() ?? "";
    expect(svg).toContain("Number of sets:");
    for (const colour of ramp2()) expect(svg).toContain(`fill="${colour}"`);
  });

  it("draws as a fresh plot after setOptions and resize", () => {
    const fresh = mount({ colorBy: "degree", highlight: [["C"]] });
    const { el, plot } = mount();
    plot.setOptions({ colorBy: "none" });
    plot.resize(420, 360);
    plot.setOptions({ colorBy: "degree", highlight: [["C"]] });
    plot.resize(500, 400);
    expect(canvasPixels(el)).toEqual(canvasPixels(fresh.el));
    expect((el.querySelector("svg") as SVGSVGElement).innerHTML).toBe(
      (fresh.el.querySelector("svg") as SVGSVGElement).innerHTML,
    );
  });

  it("draws colorBy none in the bar colour, whatever setColors and legendPosition say", () => {
    const plain = mount({ colorBy: "none" });
    const busy = mount({
      colorBy: "none",
      setColors: { A: "#ff0000" },
      legendPosition: "right",
    });
    expect(canvasPixels(busy.el)).toEqual(canvasPixels(plain.el));
    const g = geometry(plain.el);
    const b = g.inBar(0);
    expect(far(shown(plain.el, b.x, b.y), hex(BAR))).toBeLessThan(3);
    const s = g.inSetBar(0);
    expect(far(shown(plain.el, s.x, s.y), over(BAR, 0.55))).toBeLessThan(3);
  });
});

/**
 * How close the screen comes to colour `c` on a line from (x, y): the
 * least distance of the pixels up to `r` px to the right, or to the left
 * when `dir` is -1.
 */
function nearest(
  el: HTMLElement,
  x: number,
  y: number,
  r: number,
  c: string,
  dir = 1,
): number {
  let best = 255;
  for (let d = 0; d <= r; d += 0.25) {
    best = Math.min(best, far(shown(el, x + dir * d, y), hex(c)));
  }
  return best;
}

/**
 * How far two plots of one size differ on a line from (x, y), `r` px to
 * the right: the largest distance of the pixels.
 */
function gap(
  a: HTMLElement,
  b: HTMLElement,
  x: number,
  y: number,
  r: number,
): number {
  let most = 0;
  for (let d = 0; d <= r; d += 0.25) {
    most = Math.max(most, far(shown(a, x + d, y), shown(b, x + d, y)));
  }
  return most;
}

describe("upset dot rings", () => {
  it("rings every coloured dot of the plot when one set colour reads faintly", () => {
    const pale = "#a2c8c8";
    const { el } = mount({ setColors: { A: pale } });
    const g = geometry(el);
    // The pale dot of A in column 0: its middle in its colour, its edge in
    // the bar colour, inside the 5 px of the dot.
    expect(far(shown(el, g.cx(0), g.cy(0)), hex(pale))).toBeLessThan(3);
    expect(nearest(el, g.cx(0), g.cy(0), 4.5, BAR)).toBeLessThan(30);
    expect(far(shown(el, g.cx(0) + 6, g.cy(0)), hex(pale))).toBeGreaterThan(40);
    // Tol green reads on the rows, but the dot of C in column 3 takes the
    // same ring, so no set looks picked out.
    expect(far(shown(el, g.cx(3), g.cy(2)), hex(GREEN))).toBeLessThan(3);
    expect(nearest(el, g.cx(3), g.cy(2), 4.5, BAR)).toBeLessThan(30);
    // The set bar of A keeps its pale colour.
    const s = g.inSetBar(0);
    expect(far(shown(el, s.x, s.y), hex(pale))).toBeLessThan(3);
  });

  it("rings no dot when every set colour reads on the rows", () => {
    const strong = { A: "#4477aa", B: "#aa3377", C: "#228833" };
    const { el } = mount({ setColors: strong });
    const g = geometry(el);
    expect(far(shown(el, g.cx(0), g.cy(0)), hex(strong.A))).toBeLessThan(3);
    expect(nearest(el, g.cx(0), g.cy(0), 4.5, BAR)).toBeGreaterThan(60);
    expect(far(shown(el, g.cx(3), g.cy(2)), hex(strong.C))).toBeLessThan(3);
    expect(nearest(el, g.cx(3), g.cy(2), 4.5, BAR)).toBeGreaterThan(60);
  });

  it("rings a pale highlight colour, and no dot in the bar colour", () => {
    const pale = "#e3afaf";
    const { el } = mount({
      colorBy: "none",
      barColor: "#eeeeee",
      highlight: [{ sets: ["A", "B"], color: pale }],
    });
    const g = geometry(el);
    for (const k of [0, 1]) {
      expect(far(shown(el, g.cx(1), g.cy(k)), hex(pale))).toBeLessThan(3);
      // A bar colour that reads faintly too gives the ring the foreground.
      expect(nearest(el, g.cx(1), g.cy(k), 4.5, "#111111")).toBeLessThan(30);
    }
    // The dot of A alone, in the pale bar colour of "none", has no ring.
    expect(far(shown(el, g.cx(0), g.cy(0)), hex("#eeeeee"))).toBeLessThan(3);
    expect(nearest(el, g.cx(0), g.cy(0), 4.5, "#111111")).toBeGreaterThan(100);
  });

  it("rings no dot too small to show its colour inside the ring", () => {
    const pale = "#a2c8c8";
    const { el } = mount({ setColors: { A: pale }, dotRadius: 2 });
    const g = geometry(el);
    expect(far(shown(el, g.cx(0), g.cy(0)), hex(pale))).toBeLessThan(3);
    // Out to its edge and past it, the pixels mix the pale fill and the
    // light row behind it, both 132 or more from the bar colour, with no
    // ring between.
    expect(nearest(el, g.cx(0), g.cy(0), 2.5, BAR)).toBeGreaterThan(110);
  });

  it("rings a set colour too dark for a dark background", () => {
    const deep = "#390000";
    const { el } = mount(
      { setColors: { A: deep } },
      { ...darkTheme, padding: 0 },
    );
    const g = geometry(el);
    expect(far(shown(el, g.cx(0), g.cy(0)), hex(deep))).toBeLessThan(3);
    expect(nearest(el, g.cx(0), g.cy(0), 4.5, darkTheme.axis)).toBeLessThan(30);
  });

  it("keeps the ring on hover and in the PNG export", async () => {
    const pale = "#a2c8c8";
    const { el, plot } = mount({ setColors: { A: pale } });
    const g = geometry(el);
    // Over column 0, {A}: its dot is drawn again over the fade.
    moveTo(el, g.cx(0), g.cy(2));
    expect(el.querySelectorAll("svg [opacity]").length).toBeGreaterThan(0);
    expect(far(shown(el, g.cx(0), g.cy(0)), hex(pale))).toBeLessThan(3);
    expect(nearest(el, g.cx(0), g.cy(0), 4.5, BAR)).toBeLessThan(30);
    const png = (await plot.exportPNG?.(1)) as Blob;
    const image = await createImageBitmap(png);
    const c = document.createElement("canvas");
    c.width = image.width;
    c.height = image.height;
    const ctx = c.getContext("2d") as CanvasRenderingContext2D;
    ctx.drawImage(image, 0, 0);
    let best = 255;
    for (let d = 0; d <= 4.5; d += 0.25) {
      const p = ctx.getImageData(
        Math.floor(g.cx(0) + d),
        Math.floor(g.cy(0)),
        1,
        1,
      ).data;
      best = Math.min(best, far([p[0], p[1], p[2]] as number[], hex(BAR)));
    }
    expect(best).toBeLessThan(30);
  });
});

describe("upset bar edges", () => {
  const dark = { ...darkTheme, padding: 0 };
  const deep = "#390000";

  /** Half the width of an intersection bar, in px. */
  const half = (g: ReturnType<typeof geometry>) => (g.colW * 0.68) / 2;

  it("edges every coloured bar of the plot when one sinks into a dark background", () => {
    const edged = mount({ setColors: { A: deep } }, dark);
    // Tol yellow reads on the dark background, as do the other default
    // colours, so this plot has no edges.
    const plain = mount({ setColors: { A: YELLOW } }, dark);
    const g = geometry(edged.el);
    const edge = darkTheme.axis;
    // The bar of A alone, from its middle out past its left side: a pixel
    // at least half in the edge colour, which lies 150 or more from the
    // fill and from the background.
    const b = g.inBar(0);
    expect(far(shown(edged.el, b.x, b.y), hex(deep))).toBeLessThan(3);
    expect(nearest(edged.el, b.x, b.y, half(g) + 1, edge, -1)).toBeLessThan(
      100,
    );
    // The bar of C alone and the set-size bar of B read on their own, yet
    // take the same edge: the two plots differ only at their sides.
    const c = g.inBar(3);
    expect(far(shown(edged.el, c.x, c.y), hex(GREEN))).toBeLessThan(3);
    expect(gap(edged.el, plain.el, c.x, c.y, 1)).toBeLessThan(3);
    expect(gap(edged.el, plain.el, c.x, c.y, half(g) + 1)).toBeGreaterThan(25);
    const s = g.inSetBar(1);
    expect(far(shown(edged.el, s.x, s.y), hex(RED))).toBeLessThan(3);
    expect(gap(edged.el, plain.el, s.x - 4, s.y, 1)).toBeLessThan(3);
    expect(gap(edged.el, plain.el, s.x, s.y, 4)).toBeGreaterThan(25);
  });

  it("edges no bar in the bar colour, and none when every colour reads", () => {
    const strong = { A: "#4477aa", B: "#aa3377", C: "#228833" };
    const { el } = mount({ setColors: strong });
    const g = geometry(el);
    const b = g.inBar(0);
    expect(far(shown(el, b.x, b.y), hex(strong.A))).toBeLessThan(3);
    expect(nearest(el, b.x, b.y, half(g) + 1, BAR, -1)).toBeGreaterThan(60);
    // A pale highlight edges its own bar, not the bars in the bar colour:
    // a pixel at least half in the bar colour, 176 or more away without.
    const pink = "#e3afaf";
    const pale = mount({
      colorBy: "none",
      highlight: [{ sets: ["A", "B"], color: pink }],
    });
    const none = mount({ colorBy: "none" });
    const h = g.inBar(1);
    expect(far(shown(pale.el, h.x, h.y), hex(pink))).toBeLessThan(3);
    expect(nearest(pale.el, h.x, h.y, half(g) + 1, BAR, -1)).toBeLessThan(120);
    const a = g.inBar(0);
    expect(gap(pale.el, none.el, a.x - half(g) - 1, a.y, 2 * half(g) + 2)).toBe(
      0,
    );
  });

  it("edges the pale bars of a light background in the bar colour", () => {
    const pale = "#a2c8c8";
    const { el } = mount({ setColors: { A: pale } });
    const g = geometry(el);
    const b = g.inBar(0);
    expect(far(shown(el, b.x, b.y), hex(pale))).toBeLessThan(3);
    expect(nearest(el, b.x, b.y, half(g) + 1, BAR, -1)).toBeLessThan(100);
  });

  it("keeps the edges on hover and in the PNG export", async () => {
    const { el, plot } = mount({ setColors: { A: deep } }, dark);
    const g = geometry(el);
    const b = g.inBar(0);
    // Over column 0, {A}: its bar is drawn again over the fade.
    moveTo(el, g.cx(0), g.cy(2));
    expect(el.querySelectorAll("svg [opacity]").length).toBeGreaterThan(0);
    expect(far(shown(el, b.x, b.y), hex(deep))).toBeLessThan(3);
    expect(nearest(el, b.x, b.y, half(g) + 1, darkTheme.axis, -1)).toBeLessThan(
      100,
    );
    const png = (await plot.exportPNG?.(1)) as Blob;
    const image = await createImageBitmap(png);
    const c = document.createElement("canvas");
    c.width = image.width;
    c.height = image.height;
    const ctx = c.getContext("2d") as CanvasRenderingContext2D;
    ctx.drawImage(image, 0, 0);
    let best = 255;
    for (let d = 0; d <= half(g) + 1; d += 0.25) {
      const p = ctx.getImageData(
        Math.floor(b.x - d),
        Math.floor(b.y),
        1,
        1,
      ).data;
      best = Math.min(
        best,
        far([p[0], p[1], p[2]] as number[], hex(darkTheme.axis)),
      );
    }
    expect(best).toBeLessThan(100);
  });
});

/** The legend colours of "degree" mode for the test data. */
function ramp2(): string[] {
  return [...degreeColours([1, 2]).values()];
}
