import { afterEach, describe, expect, it } from "vitest";
import {
  createTreemap,
  mixBytes,
  tintAmount,
} from "../../src/components/treemap.js";
import {
  type PlotomicsInstance,
  defaultTheme,
  ramp,
  rgbToHex,
  textSizes,
  textWidth,
} from "../../src/core/index.js";
import { canvasPNG, drawnPixels } from "./helpers.js";

function container() {
  const el = document.createElement("div");
  el.style.cssText = "width:600px;height:400px;";
  document.body.appendChild(el);
  return el;
}

/** Two pathways of five genes each. */
function pathways(withValue: boolean) {
  const id = ["root", "P1", "P2"];
  const parent = ["", "root", "root"];
  const value = [0, 0, 0];
  for (let i = 0; i < 10; i += 1) {
    id.push(`g${i}`);
    parent.push(i < 5 ? "P1" : "P2");
    value.push(i + 1);
  }
  const labels = ["All", "Pathway one", "Pathway two", ...id.slice(3)];
  return {
    columns: withValue ? { id, parent, value } : { id, parent },
    meta: { labels },
  };
}

/** Every colour on the tile canvas, as hex. */
function tileColours(el: HTMLElement): Set<string> {
  const canvas = el.querySelector("canvas") as HTMLCanvasElement;
  const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const out = new Set<string>();
  for (let i = 0; i < data.length; i += 4) {
    out.add(rgbToHex([data[i] ?? 0, data[i + 1] ?? 0, data[i + 2] ?? 0]));
  }
  return out;
}

const texts = (el: HTMLElement) =>
  Array.from(el.querySelectorAll("svg text")).map((t) => t.textContent ?? "");

let instances: PlotomicsInstance<unknown>[] = [];
afterEach(() => {
  for (const i of instances) i.destroy();
  instances = [];
  document.body.replaceChildren();
});

describe("treemap in a browser", () => {
  it("draws tiles when there is no value column", async () => {
    const el = container();
    const tm = createTreemap(el, { data: pathways(false) });
    instances.push(tm);
    const png = await canvasPNG(el);
    // Before the fix every leaf weighed 0 and the canvas was empty.
    expect(await drawnPixels(png as Blob)).toBeGreaterThan(10_000);
  });

  it("names the top-level groups and puts the group in the tooltip", () => {
    const el = container();
    const tm = createTreemap(el, { data: pathways(true) });
    instances.push(tm);
    expect(texts(el)).toContain("Pathway one");
    expect(texts(el)).toContain("Pathway two");

    // Hover the middle of the plot, which falls on a gene tile.
    const canvas = el.querySelector("canvas") as HTMLCanvasElement;
    const r = canvas.getBoundingClientRect();
    canvas.dispatchEvent(
      new MouseEvent("mousemove", {
        clientX: r.left + r.width * 0.25,
        clientY: r.top + r.height * 0.6,
        bubbles: true,
      }),
    );
    const tip = Array.from(el.children).find((c) => c.tagName === "DIV");
    expect(tip?.textContent).toContain("group: Pathway two");
  });

  it("shows a value key when colored by value", () => {
    const el = container();
    const tm = createTreemap(el, {
      data: pathways(true),
      options: { colorBy: "value" },
    });
    instances.push(tm);
    expect(el.querySelector("svg linearGradient")).not.toBeNull();
    expect(texts(el)).toContain("10");
  });

  it("prints one value on the key when every tile has it", () => {
    const el = container();
    const tm = createTreemap(el, {
      data: { columns: { id: ["r", "a", "b"], parent: ["", "r", "r"] } },
      options: { colorBy: "value" },
    });
    instances.push(tm);
    expect(texts(el)).toContain("1");
    expect(texts(el)).not.toContain("2");
  });

  it("names a group only when it has a header strip", () => {
    // From a layout where rounding turned a 47.6 px group into 48 px.
    const id = ["root"];
    const parent = [""];
    const value = [0];
    const groups: [string, number[]][] = [
      ["G0", [13, 16, 16, 19]],
      ["G1", [4]],
      ["G2", [13, 10, 12, 19]],
      ["G3", [8]],
      ["G4", [1, 18]],
    ];
    for (const [g, leaves] of groups) {
      id.push(g);
      parent.push("root");
      value.push(0);
      leaves.forEach((v, k) => {
        id.push(`${g.toLowerCase()}_${k}`);
        parent.push(g);
        value.push(v);
      });
    }
    const el = container();
    const tm = createTreemap(el, { data: { columns: { id, parent, value } } });
    instances.push(tm);
    // Every named group label must clear the labels of its own tiles.
    const all = Array.from(el.querySelectorAll("svg text")) as SVGTextElement[];
    for (const [g] of groups) {
      const name = all.find((t) => t.textContent === g);
      if (!name) continue;
      const nb = name.getBBox();
      for (const leaf of all.filter((t) =>
        t.textContent?.startsWith(`${g.toLowerCase()}_`),
      )) {
        const lb = leaf.getBBox();
        const overlap =
          nb.x < lb.x + lb.width &&
          lb.x < nb.x + nb.width &&
          nb.y < lb.y + lb.height &&
          lb.y < nb.y + nb.height;
        expect(overlap).toBe(false);
      }
    }
  });

  it("colours tiles and the value key with the ltc and ltcdiv ramps", () => {
    for (const name of ["ltc", "ltcdiv"] as const) {
      const el = container();
      const tm = createTreemap(el, {
        data: pathways(true),
        options: { colorBy: "value", colormap: name },
      });
      instances.push(tm);
      const fn = ramp(name);
      // The key shows the whole ramp in nine stops.
      const stops = Array.from(
        el.querySelectorAll("svg linearGradient stop"),
      ).map((s) => s.getAttribute("stop-color"));
      expect(stops).toEqual(Array.from({ length: 9 }, (_, i) => fn(i / 8)));
      // Leaf values are weights, never below 0: the smallest leaf takes
      // the low end of the ramp and the largest the high end.
      const colours = tileColours(el);
      expect(colours.has(fn(0))).toBe(true);
      expect(colours.has(fn(1))).toBe(true);
    }
  });
});

/** The colour of the canvas at a point in CSS px of the plot area, as hex. */
function canvasHex(el: HTMLElement, x: number, y: number): string {
  const canvas = el.querySelector("canvas") as HTMLCanvasElement;
  const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
  const ratio = canvas.width / canvas.clientWidth;
  const d = ctx.getImageData(
    Math.floor(x * ratio),
    Math.floor(y * ratio),
    1,
    1,
  ).data;
  return rgbToHex([d[0] ?? 0, d[1] ?? 0, d[2] ?? 0]);
}

/** "#rrggbb" as RGB bytes. */
function hexBytes(hex: string): number[] {
  return [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
}

/** The tile label `name`: where its tile starts, in the plot area. */
function tileAt(el: HTMLElement, name: string): { x: number; y: number } {
  const t = Array.from(el.querySelectorAll("svg text")).find(
    (s) => s.textContent === name,
  ) as SVGTextElement;
  const canvas = el.querySelector("canvas") as HTMLCanvasElement;
  return {
    x: Number(t.getAttribute("x")) + 2,
    y: Number(t.getAttribute("y")) + 6 - Number.parseFloat(canvas.style.top),
  };
}

describe("treemap palette", () => {
  const mk = (a: number, b: number, c: number) => ({
    columns: {
      id: ["root", "Apoptosis", "Bcell", "Cycle", "a1", "b1", "c1"],
      parent: ["", "root", "root", "root", "Apoptosis", "Bcell", "Cycle"],
      value: [0, 0, 0, 0, a, b, c],
    },
  });

  it("gives the top-level groups the palette in row order, at any size", () => {
    // Before the fix the largest group took the first colour, and the
    // colours swapped when new data changed the sizes.
    const el = container();
    const palette = ["#cc3311", "#0077bb", "#009988"];
    const tm = createTreemap(el, {
      data: mk(1, 10, 5),
      options: { theme: { categorical: palette } },
    });
    instances.push(tm);
    // Each leaf is a tint of its group's colour.
    const tints = palette.map((c) =>
      rgbToHex(mixBytes(hexBytes(c), [255, 255, 255], tintAmount(2, true))),
    );
    const colours = () =>
      ["a1", "b1", "c1"].map((n) => {
        const at = tileAt(el, n);
        return canvasHex(el, at.x, at.y);
      });
    expect(colours()).toEqual(tints);
    tm.setData(mk(10, 1, 5));
    expect(colours()).toEqual(tints);
  });
});

describe("treemap levels", () => {
  /** Three levels: 3 groups of 3 subgroups of 4 leaves. */
  function deep() {
    const id = ["root"];
    const parent = [""];
    const value = [0];
    const labels = ["All"];
    for (let a = 0; a < 3; a += 1) {
      id.push(`A${a}`);
      parent.push("root");
      value.push(0);
      labels.push(`Level1 ${a}`);
      for (let b = 0; b < 3; b += 1) {
        id.push(`A${a}B${b}`);
        parent.push(`A${a}`);
        value.push(0);
        labels.push(`Level2 ${a}.${b}`);
        for (let c = 0; c < 4; c += 1) {
          id.push(`A${a}B${b}C${c}`);
          parent.push(`A${a}B${b}`);
          value.push(1 + ((a * 7 + b * 5 + c * 3) % 9));
          labels.push(`leaf ${a}.${b}.${c}`);
        }
      }
    }
    return { columns: { id, parent, value }, meta: { labels } };
  }

  it("frames and names the groups of every level that has room", () => {
    // Before the fix only the first level had a frame and a name.
    const el = document.createElement("div");
    el.style.cssText = "width:900px;height:480px;";
    document.body.appendChild(el);
    instances.push(createTreemap(el, { data: deep() }));
    const shown = texts(el);
    expect(shown.filter((t) => t.startsWith("Level1 "))).toHaveLength(3);
    expect(
      shown.filter((t) => t.startsWith("Level2 ")).length,
    ).toBeGreaterThanOrEqual(6);
  });

  it("zooms one level down on a click", () => {
    // Before the fix a click from the root went straight to the second
    // level, past the first.
    const el = document.createElement("div");
    el.style.cssText = "width:900px;height:480px;";
    document.body.appendChild(el);
    instances.push(createTreemap(el, { data: deep() }));
    const canvas = el.querySelector("canvas") as HTMLCanvasElement;
    const r = canvas.getBoundingClientRect();
    canvas.dispatchEvent(
      new MouseEvent("click", {
        clientX: r.left + 30,
        clientY: r.top + 60,
        bubbles: true,
      }),
    );
    // The breadcrumb, which takes clicks: the root, then the group of the
    // first level that holds the tile.
    const crumbs = (
      Array.from(el.querySelectorAll("svg text")) as SVGTextElement[]
    )
      .filter((t) => t.style.pointerEvents === "auto")
      .map((t) => t.textContent);
    expect(crumbs).toHaveLength(2);
    expect(crumbs[0]).toBe("All");
    expect(crumbs[1]).toMatch(/^Level1 /);
  });
});

describe("treemap zoom motion", () => {
  /** Two groups of three subgroups of four leaves. */
  function twoLevels() {
    const id = ["root"];
    const parent = [""];
    const value = [0];
    const labels = ["All"];
    for (let a = 0; a < 2; a += 1) {
      id.push(`A${a}`);
      parent.push("root");
      value.push(0);
      labels.push(`Group ${a}`);
      for (let b = 0; b < 3; b += 1) {
        id.push(`A${a}B${b}`);
        parent.push(`A${a}`);
        value.push(0);
        labels.push(`Subgroup ${a}.${b}`);
        for (let c = 0; c < 4; c += 1) {
          id.push(`A${a}B${b}C${c}`);
          parent.push(`A${a}B${b}`);
          value.push(1 + ((a * 7 + b * 5 + c * 3) % 9));
          labels.push(`leaf ${a}.${b}.${c}`);
        }
      }
    }
    return { columns: { id, parent, value }, meta: { labels } };
  }

  function mountTree() {
    const el = document.createElement("div");
    el.style.cssText = "width:900px;height:480px;";
    document.body.appendChild(el);
    const plot = createTreemap(el, { data: twoLevels() });
    instances.push(plot);
    return {
      el,
      plot,
      canvas: el.querySelector("canvas") as HTMLCanvasElement,
    };
  }

  /** A hash of the pixels of a canvas. */
  function pixels(canvas: HTMLCanvasElement): string {
    const d = (
      canvas.getContext("2d") as CanvasRenderingContext2D
    ).getImageData(0, 0, canvas.width, canvas.height).data;
    let h = 2166136261;
    for (let i = 0; i < d.length; i += 1) {
      h ^= d[i] as number;
      h = Math.imul(h, 16777619);
    }
    return `${d.length}:${h >>> 0}`;
  }
  const crumbs = (el: HTMLElement) =>
    (Array.from(el.querySelectorAll("svg text")) as SVGTextElement[])
      .filter((t) => t.style.pointerEvents === "auto")
      .map((t) => t.textContent);
  const leafLabels = (el: HTMLElement) =>
    texts(el).filter((t) => t.startsWith("leaf "));
  function clickAt(canvas: HTMLCanvasElement, x: number, y: number) {
    const r = canvas.getBoundingClientRect();
    canvas.dispatchEvent(
      new MouseEvent("click", {
        clientX: r.left + x,
        clientY: r.top + y,
        bubbles: true,
      }),
    );
  }
  async function until(ok: () => boolean) {
    for (let k = 0; k < 100 && !ok(); k += 1) {
      await new Promise((r) => setTimeout(r, 20));
    }
  }

  it("moves into a group and back over several frames, labels last", async () => {
    // Before the change a zoom jumped: the new tiles and their labels were
    // drawn at once.
    const { el, plot, canvas } = mountTree();
    let frames = 0;
    const raf = window.requestAnimationFrame;
    window.requestAnimationFrame = (cb) =>
      raf.call(window, (t) => {
        frames += 1;
        cb(t);
      });
    try {
      const atRoot = pixels(canvas);
      clickAt(canvas, 30, 60);
      // The breadcrumb follows at once; the labels of the tiles wait for
      // the end of the move.
      const opened = crumbs(el);
      expect(opened[0]).toBe("All");
      expect(opened[1]).toMatch(/^Group \d$/);
      expect(leafLabels(el)).toEqual([]);
      await until(() => leafLabels(el).length > 0);
      expect(frames).toBeGreaterThanOrEqual(3);
      expect(leafLabels(el).length).toBeGreaterThan(4);
      // The move ends on the view a full draw gives.
      const zoomed = pixels(canvas);
      expect(zoomed).not.toEqual(atRoot);
      plot.resize(900, 480);
      expect(pixels(canvas)).toEqual(zoomed);

      // Back to the root through the breadcrumb.
      frames = 0;
      const root = (
        Array.from(el.querySelectorAll("svg text")) as SVGTextElement[]
      ).find((t) => t.textContent === "All");
      root?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      expect(crumbs(el)).toEqual(["All"]);
      expect(texts(el)).not.toContain(opened[1]);
      await until(() => texts(el).includes(opened[1] as string));
      expect(frames).toBeGreaterThanOrEqual(3);
      expect(pixels(canvas)).toEqual(atRoot);
    } finally {
      window.requestAnimationFrame = raf;
    }
  });

  it("jumps to the end at once under reduced motion", () => {
    const real = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      ...real.call(window, query),
      matches: query.includes("prefers-reduced-motion: reduce"),
    })) as typeof window.matchMedia;
    try {
      const { el, canvas } = mountTree();
      clickAt(canvas, 30, 60);
      expect(crumbs(el)).toHaveLength(2);
      expect(leafLabels(el).length).toBeGreaterThan(4);
    } finally {
      window.matchMedia = real;
    }
  });

  it("shows the end of a zoom on its way in an export", () => {
    const { el, plot, canvas } = mountTree();
    clickAt(canvas, 30, 60);
    expect(leafLabels(el)).toEqual([]);
    const svg = plot.exportSVG?.() ?? "";
    expect(svg).toMatch(/leaf \d\.\d\.\d/);
    expect(leafLabels(el).length).toBeGreaterThan(4);
  });
});

describe("treemap roots and problems", () => {
  it("draws several rows with no parent under one named root", () => {
    // Before the fix two roots drew a blank plot.
    const el = container();
    instances.push(
      createTreemap(el, {
        data: {
          columns: {
            id: ["P1", "P2", "g1", "g2"],
            parent: ["", "", "P1", "P2"],
            value: [0, 0, 3, 4],
          },
        },
        options: { rootLabel: "Pathways" },
      }),
    );
    expect(texts(el)).toContain("Pathways");
    expect(texts(el)).toContain("P1");
    expect(texts(el)).toContain("P2");
  });

  it("names a cycle in the console and in the plot", () => {
    const error = console.error;
    const seen: string[] = [];
    console.error = (...args: unknown[]) => {
      seen.push(args.join(" "));
    };
    try {
      const el = container();
      instances.push(
        createTreemap(el, {
          data: {
            columns: { id: ["r", "a", "b"], parent: ["", "b", "a"] },
          },
        }),
      );
      expect(seen.some((s) => s.includes("cycle at 'a'"))).toBe(true);
      expect(texts(el).some((t) => t.includes("cycle at 'a'"))).toBe(true);
    } finally {
      console.error = error;
    }
  });

  it("says in the console that a leaf below 0 draws no tile", () => {
    const warn = console.warn;
    const seen: string[] = [];
    console.warn = (...args: unknown[]) => {
      seen.push(args.join(" "));
    };
    try {
      const el = container();
      instances.push(
        createTreemap(el, {
          data: {
            columns: {
              id: ["root", "a", "b", "c"],
              parent: ["", "root", "root", "root"],
              value: [0, 5, -3, 2],
            },
          },
        }),
      );
      expect(seen.some((s) => s.includes("1 leaf value(s) are below 0"))).toBe(
        true,
      );
    } finally {
      console.warn = warn;
    }
  });

  it("gives the share of the parent and of the total on hover", () => {
    const el = container();
    instances.push(createTreemap(el, { data: pathways(true) }));
    const canvas = el.querySelector("canvas") as HTMLCanvasElement;
    const r = canvas.getBoundingClientRect();
    canvas.dispatchEvent(
      new MouseEvent("mousemove", {
        clientX: r.left + r.width * 0.25,
        clientY: r.top + r.height * 0.6,
        bubbles: true,
      }),
    );
    const tip = Array.from(el.children).find((c) => c.tagName === "DIV");
    // The leaves of Pathway two weigh 6 to 10, 40 in all, of 55.
    const m =
      /value: (\d+)share: ([\d.]+)% of Pathway two, ([\d.]+)% of total/.exec(
        tip?.textContent ?? "",
      );
    expect(m).not.toBeNull();
    const v = Number(m?.[1]);
    expect(m?.[2]).toBe(((100 * v) / 40).toFixed(1));
    expect(m?.[3]).toBe(((100 * v) / 55).toFixed(1));
  });
});

describe("treemap value key", () => {
  it("prints both ends as the values they are, in one notation", () => {
    // Before the fix the key read "4.0e-3" and "15.75".
    const el = container();
    instances.push(
      createTreemap(el, {
        data: {
          columns: {
            id: ["root", "P1", "P2", "a", "b", "c", "d"],
            parent: ["", "root", "root", "P1", "P1", "P2", "P2"],
            value: [0, 0, 0, 0.004, 3, 7.5, 15.75],
          },
        },
        options: { colorBy: "value" },
      }),
    );
    const drawn = texts(el);
    expect(drawn).toContain("0.004");
    expect(drawn).toContain("15.75");
    expect(drawn.filter((t) => /\de[+-]/.test(t))).toEqual([]);
  });
});

describe("treemap value key in one notation", () => {
  const tree = (values: number[]) => ({
    columns: {
      id: ["root", ...values.map((_, i) => `leaf${i}`)],
      parent: ["", ...values.map(() => "root")],
      value: [0, ...values],
    },
  });

  it("prints small ends in the exponent form", () => {
    // Before the fix the key read "0.000123457" and "0.00121".
    const el = container();
    instances.push(
      createTreemap(el, {
        data: tree([0.000123457, 0.0005, 0.00121]),
        options: { colorBy: "value" },
      }),
    );
    expect(texts(el)).toContain("1.23457e-4");
    expect(texts(el)).toContain("1.21e-3");
  });

  it("never mixes the exponent form with fixed point", () => {
    // Before the fix the key read "5e-7" next to "3".
    const el = container();
    instances.push(
      createTreemap(el, {
        data: tree([5e-7, 3]),
        options: { colorBy: "value" },
      }),
    );
    expect(texts(el)).toContain("5e-7");
    expect(texts(el)).toContain("3e+0");
  });
});

describe("treemap value key in a narrow widget", () => {
  const tree = (values: number[]) => ({
    columns: {
      id: ["root", ...values.map((_, i) => `leaf${i}`)],
      parent: ["", ...values.map(() => "root")],
      value: [0, ...values],
    },
  });
  /**
   * The width of a widget, with no theme padding, whose breadcrumb strip
   * holds the key with ends `short` but not with ends `long`: the root
   * crumb, set bold, then 8 px, the low end, 4 px, the 90 px ramp, 4 px,
   * the high end and 8 px. Labels are measured in the plot's own font, so
   * the case holds in any font.
   */
  function widthBetween(short: string[], long: string[], fontSize: number) {
    const sizes = textSizes({ fontSize });
    const w = (s: string, size: number) =>
      textWidth(s, size, defaultTheme.fontFamily);
    const crumbs = 8 + 1.1 * w("root", sizes.axisTitle) + 6;
    const need = (ends: string[]) =>
      crumbs + 24 + 90 + ends.reduce((sum, s) => sum + w(s, sizes.label), 0);
    expect(need(long) - need(short)).toBeGreaterThanOrEqual(8);
    return Math.ceil((need(short) + need(long)) / 2);
  }
  const keyLabels = (el: HTMLElement) =>
    Array.from(el.querySelectorAll("svg text"))
      .map((t) => t.textContent ?? "")
      .filter((s) => /e[+-]\d+$/.test(s));

  const cases: [number[], number, string[], RegExp, RegExp][] = [
    // Before the fix the key went away at 250 px, fontSize 12, and at
    // 300 px, fontSize 16, where main showed "1.2e-4" and "1.2e-3".
    [
      [0.000123457, 0.0005, 0.00121],
      12,
      ["1.23457e-4", "1.21e-3"],
      /^1\.2\d*e-4$/,
      /^1\.2\d*e-3$/,
    ],
    [
      [0.000123457, 0.0005, 0.00121],
      16,
      ["1.23457e-4", "1.21e-3"],
      /^1\.2\d*e-4$/,
      /^1\.2\d*e-3$/,
    ],
    [
      [1.23457e-6, 3, 15.75],
      12,
      ["1.23457e-6", "1.575e+1"],
      /^1\.2\d*e-6$/,
      /^1\.[56]\d*e\+1$/,
    ],
  ];
  for (const [values, fontSize, full, lo, hi] of cases) {
    it(`prints ${values[0]} to ${values[values.length - 1]} to fewer digits before leaving the key out, fontSize ${fontSize}`, () => {
      // The ends to two significant digits, the fewest the key prints.
      const short = full.map((s) => Number(s).toExponential(1));
      const width = widthBetween(short, full, fontSize);
      const el = document.createElement("div");
      el.style.cssText = `width:${width}px;height:300px;`;
      document.body.appendChild(el);
      instances.push(
        createTreemap(el, {
          data: tree(values),
          options: { colorBy: "value", theme: { fontSize, padding: 0 } },
        }),
      );
      const labels = keyLabels(el);
      expect(labels.length, `${width} px`).toBe(2);
      expect(labels[0]).toMatch(lo);
      expect(labels[1]).toMatch(hi);
      expect(labels).not.toEqual(full);
    });
  }

  it("prints a zero end as 0", () => {
    // Before the fix the key read "0e+0" next to "5e-7".
    const el = container();
    instances.push(
      createTreemap(el, {
        data: tree([0, 5e-7, 2e-7]),
        options: { colorBy: "value" },
      }),
    );
    const drawn = texts(el);
    expect(drawn).toContain("0");
    expect(drawn).toContain("5e-7");
    expect(drawn).not.toContain("0e+0");
  });
});

describe("treemap value key whose ends round to one value", () => {
  const tree = (values: number[]) => ({
    columns: {
      id: ["root", ...values.map((_, i) => `leaf${i}`)],
      parent: ["", ...values.map(() => "root")],
      value: [0, ...values],
    },
  });
  /**
   * The width of a widget, with no theme padding, whose breadcrumb strip
   * holds the key with ends `short` but not with ends `long`, as in the
   * tests above. Measured in the plot's own font.
   */
  function widthBetween(short: string[], long: string[], fontSize: number) {
    const sizes = textSizes({ fontSize });
    const w = (s: string, size: number) =>
      textWidth(s, size, defaultTheme.fontFamily);
    const crumbs = 8 + 1.1 * w("root", sizes.axisTitle) + 6;
    const need = (ends: string[]) =>
      crumbs + 24 + 90 + ends.reduce((sum, s) => sum + w(s, sizes.label), 0);
    expect(need(long) - need(short)).toBeGreaterThanOrEqual(6);
    return Math.ceil((need(short) + need(long)) / 2);
  }

  const cases: [number[], number, string[], string[]][] = [
    // Before the fix the key read "100" at both ends at 250 px, fontSize
    // 16, and "1.2e-4" at both ends at 300 px, fontSize 20.
    [[100.1, 100.25, 100.4], 16, ["100", "100"], ["100.1", "100.4"]],
    [
      [0.000123457, 0.0001237, 0.000123999],
      20,
      ["1.2e-4", "1.2e-4"],
      ["1.23e-4", "1.24e-4"],
    ],
  ];
  for (const [values, fontSize, same, differ] of cases) {
    it(`leaves the key out when fewer digits print ${same[0]} at both ends, fontSize ${fontSize}`, () => {
      // Too narrow for the ends that still differ, wide enough for those
      // that read the same.
      const width = widthBetween(same, differ, fontSize);
      const el = document.createElement("div");
      el.style.cssText = `width:${width}px;height:300px;`;
      document.body.appendChild(el);
      instances.push(
        createTreemap(el, {
          data: tree(values),
          options: { colorBy: "value", theme: { fontSize, padding: 0 } },
        }),
      );
      expect(el.querySelector("svg linearGradient"), `${width} px`).toBeNull();
      expect(texts(el)).not.toContain(same[0]);
    });
  }
});

describe("treemap tooltip values", () => {
  /** Four genes under one root with the given values. */
  const genes = (value: number[]) => ({
    columns: {
      id: ["root", "a", "b", "c", "d"],
      parent: ["", "root", "root", "root", "root"],
      value: [0, ...value],
    },
    meta: { labels: ["All", "GENE_A", "GENE_B", "GENE_C", "GENE_D"] },
  });

  /** The value lines the tooltip shows as the pointer crosses the tiles. */
  function tipValues(el: HTMLElement): Set<string> {
    const canvas = el.querySelector("canvas") as HTMLCanvasElement;
    const r = canvas.getBoundingClientRect();
    const seen = new Set<string>();
    for (let i = 1; i < 150; i += 1) {
      for (let j = 1; j < 100; j += 1) {
        canvas.dispatchEvent(
          new MouseEvent("mousemove", {
            clientX: r.left + (r.width * i) / 150,
            clientY: r.top + (r.height * j) / 100,
            bubbles: true,
          }),
        );
        const tip = Array.from(el.children).find((c) => c.tagName === "DIV");
        // The share line follows the value line.
        const line = /value: (.*?)(?:share: |$)/.exec(tip?.textContent ?? "");
        if (line) seen.add(line[1] as string);
      }
    }
    return seen;
  }

  it("shows a count in full, with thousands separators", () => {
    const el = container();
    instances.push(
      createTreemap(el, { data: genes([45678, 2500000, 1234567, 1000000]) }),
    );
    const seen = tipValues(el);
    // Before the fix these read "4.6e+4", "2.5e+6", "1.2e+6" and "1.0e+6".
    for (const v of [45678, 2500000, 1234567, 1000000]) {
      expect(seen, String(v)).toContain(v.toLocaleString());
    }
  });

  it("shows other values to six significant digits", () => {
    const el = container();
    instances.push(
      createTreemap(el, { data: genes([1234.56789, 999.5, 1500.25, 1100]) }),
    );
    const seen = tipValues(el);
    // Before the fix these read "1.2e+3", "999.5" and "1.5e+3".
    expect(seen).toContain((1234.57).toLocaleString());
    expect(seen).toContain("999.5");
    expect(seen).toContain((1500.25).toLocaleString());
    const small = container();
    instances.push(
      createTreemap(small, {
        data: genes([0.000123456789, 0.0002, 0.00015, 0.00018]),
      }),
    );
    // Before the fix it read "1.2e-4".
    expect(tipValues(small)).toContain(
      (0.000123457).toLocaleString(undefined, {
        maximumFractionDigits: 9,
      }),
    );
  });
});

describe("treemap tints and borders", () => {
  const theme = {
    categorical: ["#cc3311", "#0077bb"],
    background: "#ffffff",
    foreground: "#111111",
  };
  const white = [255, 255, 255];
  const tint = (c: string, t: number, toward = white) =>
    rgbToHex(mixBytes(hexBytes(c), toward, t));

  /** The label `name` and the point of the canvas just under its text. */
  function label(el: HTMLElement, name: string) {
    const t = Array.from(el.querySelectorAll("svg text")).find(
      (s) => s.textContent === name,
    ) as SVGTextElement;
    const canvas = el.querySelector("canvas") as HTMLCanvasElement;
    const top = Number.parseFloat(canvas.style.top);
    return {
      text: t,
      x: Number(t.getAttribute("x")),
      y: Number(t.getAttribute("y")) - top,
    };
  }

  it("draws a top-level header in its colour and its tiles in a lighter tint", () => {
    // Before the change the tiles took the full colour, as did the frame
    // around them.
    const el = container();
    instances.push(
      createTreemap(el, { data: pathways(true), options: { theme } }),
    );
    for (const [name, colour] of [
      ["Pathway one", "#cc3311"],
      ["Pathway two", "#0077bb"],
    ] as const) {
      const h = label(el, name);
      // Left of the text, inside the strip.
      expect(canvasHex(el, h.x - 2, h.y - 4), name).toBe(colour);
    }
    for (const [name, colour] of [
      ["g4", "#cc3311"],
      ["g9", "#0077bb"],
    ] as const) {
      const at = tileAt(el, name);
      expect(canvasHex(el, at.x, at.y), name).toBe(
        tint(colour, tintAmount(2, true)),
      );
    }
  });

  it("draws a 1 px border in the background colour around every tile", () => {
    // Before the change the gaps between tiles showed the group colour.
    const el = container();
    instances.push(
      createTreemap(el, { data: pathways(true), options: { theme } }),
    );
    const leaves = Array.from(el.querySelectorAll("svg text"))
      .map((t) => t.textContent ?? "")
      .filter((s) => /^g\d$/.test(s));
    expect(leaves.length).toBeGreaterThan(3);
    for (const name of leaves) {
      const at = tileAt(el, name);
      // A tile label starts 4 px right of its tile.
      const x0 = at.x - 2 - 4;
      expect(canvasHex(el, x0 - 1, at.y), name).toBe("#ffffff");
      expect(canvasHex(el, x0, at.y), name).not.toBe("#ffffff");
    }
  });

  it("tints each level down a step lighter", () => {
    // root > A > (B0, B1) > four leaves each.
    const id = ["root", "A", "B0", "B1"];
    const parent = ["", "root", "A", "A"];
    const value = [0, 0, 0, 0];
    const labels = ["All", "Level one", "Level two a", "Level two b"];
    for (const b of ["B0", "B1"]) {
      for (let c = 0; c < 4; c += 1) {
        id.push(`${b}C${c}`);
        parent.push(b);
        value.push(c + 3);
        labels.push(`${b.toLowerCase()}c${c}`);
      }
    }
    const el = document.createElement("div");
    el.style.cssText = "width:900px;height:480px;";
    document.body.appendChild(el);
    instances.push(
      createTreemap(el, {
        data: { columns: { id, parent, value }, meta: { labels } },
        options: { theme },
      }),
    );
    const top = label(el, "Level one");
    expect(canvasHex(el, top.x - 2, top.y - 4)).toBe("#cc3311");
    const sub = label(el, "Level two a");
    expect(canvasHex(el, sub.x - 2, sub.y - 4)).toBe(
      tint("#cc3311", tintAmount(2, false)),
    );
    const leaf = tileAt(el, "b0c3");
    expect(canvasHex(el, leaf.x, leaf.y)).toBe(
      tint("#cc3311", tintAmount(3, true)),
    );
  });

  it("writes each label in dark text or white, whichever reads on its tile", () => {
    // Before the change every label was white with a dark halo.
    const el = container();
    instances.push(
      createTreemap(el, {
        data: pathways(true),
        options: { theme: { ...theme, categorical: ["#202060", "#f0e442"] } },
      }),
    );
    expect(label(el, "Pathway one").text.getAttribute("fill")).toBe("#ffffff");
    expect(label(el, "Pathway two").text.getAttribute("fill")).toBe("#111111");
    // The tints of both are light enough for dark text.
    expect(label(el, "g4").text.getAttribute("fill")).toBe("#111111");
    expect(label(el, "g9").text.getAttribute("fill")).toBe("#111111");
    for (const t of Array.from(el.querySelectorAll("svg text"))) {
      expect(t.getAttribute("stroke")).toBeNull();
    }
  });

  it("mixes the tints toward a dark background", () => {
    const el = container();
    instances.push(
      createTreemap(el, {
        data: pathways(true),
        options: {
          theme: { ...theme, background: "#000000", foreground: "#eeeeee" },
        },
      }),
    );
    const at = tileAt(el, "g9");
    expect(canvasHex(el, at.x, at.y)).toBe(
      tint("#0077bb", tintAmount(2, true), [0, 0, 0]),
    );
    // White reads on the dark tile; on the light theme default it would
    // be dark text.
    expect(label(el, "g9").text.getAttribute("fill")).toBe("#ffffff");
  });

  it("keeps the ramp for colorBy value, with readable text", () => {
    const el = container();
    instances.push(
      createTreemap(el, {
        data: pathways(true),
        options: { theme, colorBy: "value", colormap: "viridis" },
      }),
    );
    const fn = ramp("viridis");
    // The largest leaf takes the light end of the ramp and dark text; the
    // headers take the axis colour and white text.
    const at = tileAt(el, "g9");
    expect(canvasHex(el, at.x, at.y)).toBe(fn(1));
    expect(label(el, "g9").text.getAttribute("fill")).toBe("#111111");
    expect(label(el, "Pathway one").text.getAttribute("fill")).toBe("#ffffff");
  });
});
