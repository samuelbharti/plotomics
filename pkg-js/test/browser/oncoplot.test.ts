import { afterEach, describe, expect, it } from "vitest";
import { createOncoplot } from "../../src/components/oncoplot.js";
import {
  type PlotomicsInstance,
  defaultTheme,
  textSizes,
} from "../../src/core/index.js";

/** The size of gene names and burden ticks at the default theme. */
const LABEL = textSizes(defaultTheme).label;

function container(width = 600, height = 400) {
  const el = document.createElement("div");
  el.style.cssText = `width:${width}px;height:${height}px;`;
  document.body.appendChild(el);
  return el;
}

const CLASSES = [
  "Missense_Mutation",
  "Nonsense_Mutation",
  "Frame_Shift_Del",
  "Frame_Shift_Ins",
  "Splice_Site",
  "In_Frame_Del",
  "Amplification",
  "Deep_Deletion",
];

/** Two genes by three samples, with a Subtype strip. */
function smallData(tmb = [2, 1, 1]) {
  return {
    columns: {
      codes: [1, 0, 2, 0, 3, 0],
      tmb,
      freq: [66.7, 33.3],
    },
    meta: {
      nrows: 2,
      ncols: 3,
      genes: ["TP53", "KRAS"],
      samples: ["S1", "S2", "S3"],
      classes: CLASSES,
      annotations: [
        { name: "Subtype", levels: ["Basal", "LumA"], codes: [1, 0, -1] },
        { name: "Stage", levels: ["I", "II"], codes: [0, 1, 1] },
      ],
    },
  };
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
  return (
    Array.from(el.children).find((c) => c.tagName === "DIV")?.textContent ?? ""
  );
}

function svgTexts(el: HTMLElement): SVGTextElement[] {
  return Array.from(el.querySelectorAll("svg text")) as SVGTextElement[];
}

let instances: PlotomicsInstance<unknown>[] = [];
afterEach(() => {
  for (const i of instances) i.destroy();
  instances = [];
  document.body.replaceChildren();
});

describe("oncoplot in a browser", () => {
  it("wraps a long legend inside the element", () => {
    const el = container(500, 400);
    instances.push(createOncoplot(el, { data: smallData() }));
    const legend = svgTexts(el).filter((t) =>
      CLASSES.includes(t.textContent ?? ""),
    );
    expect(legend).toHaveLength(CLASSES.length);
    const rows = new Set(legend.map((t) => t.getAttribute("y")));
    expect(rows.size).toBeGreaterThan(1);
    for (const t of legend) {
      const b = t.getBBox();
      expect(b.x + b.width).toBeLessThanOrEqual(500);
      expect(b.y + b.height).toBeLessThanOrEqual(400);
    }
  });

  it("keys each annotation strip and names its value on hover", () => {
    const el = container(600, 400);
    const plot = createOncoplot(el, { data: smallData() });
    instances.push(plot);
    const heading = svgTexts(el).find((t) => t.textContent === "Subtype:");
    expect(heading).toBeDefined();
    expect(svgTexts(el).some((t) => t.textContent === "Basal")).toBe(true);
    expect(svgTexts(el).some((t) => t.textContent === "LumA")).toBe(true);

    // The strip sits under the grid; the grid's bottom is the last gene row.
    const kras = svgTexts(el).find(
      (t) => t.textContent === "KRAS",
    ) as SVGTextElement;
    const tp53 = svgTexts(el).find(
      (t) => t.textContent === "TP53",
    ) as SVGTextElement;
    const rowH =
      Number(kras.getAttribute("y")) - Number(tp53.getAttribute("y"));
    const gridBottom = Number(kras.getAttribute("y")) + rowH / 2;
    // The grid starts after the gene label column.
    const { left } = gridCorner(el);
    // The swatches beside "Basal" and "LumA" give the strip's colours.
    const swatch = (label: string) =>
      svgTexts(el)
        .find((n) => n.textContent === label)
        ?.closest("[data-legend-key]")
        ?.querySelector("rect")
        ?.getAttribute("fill");
    // Strips use their own palette, and the second strip continues it, so no
    // level shares a colour with a class or with the first strip.
    const classColours = CLASSES.map(swatch);
    const levels = ["Basal", "LumA", "I", "II"].map(swatch);
    expect(levels.every((c) => c !== undefined)).toBe(true);
    expect(new Set(levels).size).toBe(4);
    for (const c of levels) expect(classColours).not.toContain(c);

    // Hover the second sample's cell in the strip: S2 is Basal (code 0).
    // Three samples leave each cell at its default cap, 48 px wide.
    const cellW = 48;
    const tip = hoverAt(el, left + cellW * 1.5, gridBottom + 6 + 6);
    expect(tip).toContain("S2");
    expect(tip).toContain("Subtype: Basal");
    // S3 has no value.
    expect(hoverAt(el, left + cellW * 2.5, gridBottom + 12)).toContain(
      "Subtype: NA",
    );
  });

  it("draws a Multi-hit cell in dark grey without given colours", () => {
    const el = container(600, 400);
    const data = smallData();
    // Eight classes fill the palette; Multi-hit comes ninth.
    data.meta.classes = [...CLASSES, "Multi-hit"];
    data.columns.codes = [9, 1, 9, 1, 9, 1];
    instances.push(createOncoplot(el, { data }));
    const canvas = el.querySelector("canvas") as HTMLCanvasElement;
    const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
    const ratio = canvas.width / canvas.clientWidth;
    const tp53 = svgTexts(el).find(
      (t) => t.textContent === "TP53",
    ) as SVGTextElement;
    // Centre of the first cell, 48 px wide: TP53 in S1.
    const left = 96;
    const x = left + 48 / 2;
    const y = Number(tp53.getAttribute("y")) - 3;
    const [r, g, b] = ctx.getImageData(
      Math.floor(x * ratio),
      Math.floor(y * ratio),
      1,
      1,
    ).data;
    expect([r, g, b]).toEqual([0x3a, 0x3a, 0x3a]);
  });

  it("keeps a legend with hundreds of levels inside the element", () => {
    const n = 1000;
    const samples = Array.from({ length: n }, (_, i) => `S${i}`);
    const genes = Array.from({ length: 20 }, (_, i) => `G${i}`);
    const el = container(800, 560);
    instances.push(
      createOncoplot(el, {
        data: {
          columns: {
            codes: new Array(20 * n).fill(1),
            tmb: new Array(n).fill(20),
            freq: new Array(20).fill(100),
          },
          meta: {
            nrows: 20,
            ncols: n,
            genes,
            samples,
            classes: ["Missense"],
            annotations: [
              {
                name: "Age",
                levels: samples.map((_, i) => String(30 + i)),
                codes: samples.map((_, i) => i),
              },
            ],
          },
        },
      }),
    );
    for (const t of svgTexts(el))
      expect(t.getBBox().y).toBeGreaterThanOrEqual(0);
    // Every gene keeps its label, so the grid kept its height.
    const shown = svgTexts(el).filter((t) =>
      /^G\d+$/.test(t.textContent ?? ""),
    );
    expect(shown).toHaveLength(20);
    expect(
      svgTexts(el).some((t) => /^\+\d+ more$/.test(t.textContent ?? "")),
    ).toBe(true);
  });

  it("labels small float burdens without rounding them to 0", () => {
    const el = container();
    const tmb = Float32Array.from([0.004, 0.002, 0.001]);
    instances.push(createOncoplot(el, { data: smallData(Array.from(tmb)) }));
    expect(svgTexts(el).map((t) => t.textContent)).toContain("0.004");
  });

  it("labels float burdens without float32 noise", () => {
    const el = container();
    const tmb = Float32Array.from([0.3, 0.1, 0.2]);
    instances.push(createOncoplot(el, { data: smallData(Array.from(tmb)) }));
    const ticks = svgTexts(el)
      .map((t) => t.textContent ?? "")
      .filter((s) => /^[\d.]+$/.test(s));
    expect(Number(ticks[0])).toBe(0);
    expect(Number(ticks[ticks.length - 1])).toBeGreaterThanOrEqual(0.3);
    for (const s of ticks) expect(s).toMatch(/^\d+(\.\d{1,2})?$/);
  });

  it("labels every k-th gene when rows are too short for all", () => {
    const n = 120;
    const genes = Array.from({ length: n }, (_, i) => `G${i}`);
    const el = container(600, 400);
    instances.push(
      createOncoplot(el, {
        data: {
          columns: {
            codes: new Array(n * 3).fill(1),
            tmb: [n, n, n],
            freq: new Array(n).fill(100),
          },
          meta: {
            nrows: n,
            ncols: 3,
            genes,
            samples: ["S1", "S2", "S3"],
            classes: ["Missense"],
          },
        },
      }),
    );
    const shown = svgTexts(el).filter((t) =>
      /^G\d+$/.test(t.textContent ?? ""),
    );
    expect(shown.length).toBeGreaterThan(0);
    expect(shown.length).toBeLessThan(n);
    expect(shown[0]?.textContent).toBe("G0");
    // Neighbouring labels keep a gap of at least 9 px.
    const ys = shown.map((t) => Number(t.getAttribute("y")));
    for (let i = 1; i < ys.length; i += 1) {
      expect((ys[i] as number) - (ys[i - 1] as number)).toBeGreaterThanOrEqual(
        9,
      );
    }
  });
});

describe("oncoplot sample count", () => {
  /** The text under the grid that counts the samples. */
  const countText = (el: HTMLElement) =>
    Array.from(el.querySelectorAll("svg text"))
      .map((t) => t.textContent ?? "")
      .find((s) => /^\d+ /.test(s));

  const make = (ncols: number, xLabel?: string) => {
    const el = document.createElement("div");
    el.style.cssText = "width:600px;height:400px;";
    document.body.appendChild(el);
    const plot = createOncoplot(el, {
      data: {
        columns: { codes: Array.from({ length: 2 * ncols }, (_, i) => i % 2) },
        meta: {
          nrows: 2,
          ncols,
          genes: ["TP53", "KRAS"],
          samples: Array.from({ length: ncols }, (_, i) => `S${i + 1}`),
          classes: ["Missense_Mutation"],
        },
      },
      options: xLabel === undefined ? {} : { xLabel },
    });
    const text = countText(el);
    plot.destroy();
    el.remove();
    return text;
  };

  it("reads 1 sample for one column with the default label", () => {
    // Before the fix: "1 samples".
    expect(make(1)).toBe("1 sample");
    expect(make(2)).toBe("2 samples");
  });

  it("writes a label the caller set as given", () => {
    expect(make(1, "tumours")).toBe("1 tumours");
    expect(make(3, "patients")).toBe("3 patients");
  });
});

describe("oncoplot with a small grid", () => {
  /** The y of a text, by its content. */
  const yOf = (el: HTMLElement, s: string) =>
    Number(
      svgTexts(el)
        .find((t) => t.textContent === s)
        ?.getAttribute("y"),
    );
  /** The fill of the legend swatch of the entry of a label. */
  const swatch = (el: HTMLElement, label: string) =>
    svgTexts(el)
      .find((n) => n.textContent === label)
      ?.closest("[data-legend-key]")
      ?.querySelector("rect")
      ?.getAttribute("fill")
      ?.toLowerCase();

  it("stops the cells at 48 x 32 px and moves the rest up to the grid", () => {
    const el = container(600, 400);
    instances.push(createOncoplot(el, { data: smallData() }));
    // Each row is 32 px tall. Before the cap each was about 115 px.
    expect(yOf(el, "KRAS") - yOf(el, "TP53")).toBe(32);
    // The frequency values follow the grid of 3 x 48 px.
    const pct = svgTexts(el).filter((t) => t.textContent?.endsWith("%"));
    expect(pct.length).toBe(2);
    for (const t of pct) {
      expect(Number(t.getAttribute("x"))).toBeLessThan(96 + 3 * 48 + 96);
    }
    // The legend sits under the sample count, not at the bottom.
    const box = (s: string) =>
      (
        svgTexts(el).find((t) => t.textContent === s) as SVGTextElement
      ).getBoundingClientRect();
    const count = box("3 samples").bottom;
    const legend = box("Missense_Mutation").top;
    expect(legend).toBeGreaterThan(count);
    expect(legend - count).toBeLessThan(30);
  });

  it("fills the room as before when the caps are off", () => {
    const el = container(600, 400);
    instances.push(
      createOncoplot(el, {
        data: smallData(),
        options: { maxCellWidth: null, maxCellHeight: null },
      }),
    );
    expect(yOf(el, "KRAS") - yOf(el, "TP53")).toBeGreaterThan(32);
  });

  it("draws round burden ticks from 0 over light gridlines", () => {
    const el = container(600, 400);
    instances.push(createOncoplot(el, { data: smallData([7, 3, 1]) }));
    const ticks = svgTexts(el)
      .map((t) => t.textContent ?? "")
      .filter((s) => /^\d+$/.test(s));
    expect(ticks[0]).toBe("0");
    expect(ticks.length).toBeGreaterThanOrEqual(2);
    // Round values with the top one above the largest burden.
    expect(Number(ticks[ticks.length - 1])).toBeGreaterThanOrEqual(7);
    // A gridline in the gap between the first two bars, level with the
    // top tick.
    const canvas = el.querySelector("canvas") as HTMLCanvasElement;
    const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
    const ratio = canvas.width / canvas.clientWidth;
    const topTick = svgTexts(el).find(
      (t) => t.textContent === ticks[ticks.length - 1],
    ) as SVGTextElement;
    // The label's baseline sits 0.35 of its size below the line.
    const y = Math.round(Number(topTick.getAttribute("y")) - 0.35 * LABEL);
    const [r, g, b] = ctx.getImageData(
      Math.floor((gridCorner(el).left + 48) * ratio),
      Math.floor((y + 0.5) * ratio),
      1,
      1,
    ).data;
    // The grid colour #e5e7eb at 0.6 over the white background.
    const want = [0xe5, 0xe7, 0xeb].map((v) => 255 - 0.6 * (255 - v));
    [r, g, b].forEach((v, k) => {
      expect(Math.abs((v ?? 0) - (want[k] as number))).toBeLessThanOrEqual(1);
    });
  });

  it("gives a class the same colour in every plot", () => {
    const a = container(600, 400);
    const b = container(600, 400);
    const first = smallData();
    const second = smallData();
    second.meta.classes = [...CLASSES].reverse();
    instances.push(createOncoplot(a, { data: first }));
    instances.push(createOncoplot(b, { data: second }));
    for (const c of CLASSES) expect(swatch(b, c)).toBe(swatch(a, c));
    expect(swatch(a, "Missense_Mutation")).toBe("#009e73");
    expect(swatch(a, "Nonsense_Mutation")).toBe("#d55e00");
  });

  it("draws taller strips in stronger colours", () => {
    const el = container(600, 400);
    instances.push(createOncoplot(el, { data: smallData() }));
    // One strip name to the next is one strip: 18 px, up from 13.
    expect(yOf(el, "Stage") - yOf(el, "Subtype")).toBeCloseTo(18);
    expect(swatch(el, "Basal")).toBe("#4e79a7");
  });
});

/** The burden tick labelled "0", right-aligned 8 px left of the grid. */
function burdenZero(el: HTMLElement): SVGTextElement | undefined {
  return svgTexts(el).find(
    (t) => t.textContent === "0" && t.getAttribute("text-anchor") === "end",
  );
}

/** Left and top edges of the grid, read off the "0" of the burden axis. */
function gridCorner(el: HTMLElement): { left: number; top: number } {
  const zero = burdenZero(el) as SVGTextElement;
  // The "0" sits 6 px above the grid, centred on its line.
  return {
    left: Number(zero.getAttribute("x")) + 8,
    top: Number(zero.getAttribute("y")) - 0.35 * LABEL + 6,
  };
}

describe("oncoplot with a missing class", () => {
  it("names it NA in the legend and the tooltip", () => {
    const el = container(600, 400);
    const data = smallData();
    data.meta.classes = ["Missense_Mutation", null as unknown as string];
    instances.push(createOncoplot(el, { data }));
    expect(svgTexts(el).some((t) => t.textContent === "NA")).toBe(true);
    // Code 2, the missing class, is TP53 in S3.
    const { left, top } = gridCorner(el);
    const tip = hoverAt(el, left + 2 * 48 + 20, top + 10);
    expect(tip).toContain("TP53");
    expect(tip).toContain("S3");
    expect(tip).toContain("NA");
    expect(tip).not.toContain("altered");
  });
});

describe("oncoplot bar tooltips", () => {
  it("names the sample and its alterations by class over a burden bar", () => {
    const el = container(600, 400);
    instances.push(createOncoplot(el, { data: smallData([2, 1, 1]) }));
    const { left, top } = gridCorner(el);
    // In codes [1, 0, 2, 0, 3, 0], TP53 x S1 is Missense_Mutation, TP53 x
    // S3 Nonsense_Mutation and KRAS x S2 Frame_Shift_Del. The burden of S1
    // is given as 2.
    const s1 = hoverAt(el, left + 20, top - 20);
    expect(s1).toContain("S1");
    expect(s1).toContain("alterations: 2");
    expect(s1).toContain("Missense_Mutation: 1");
    const s2 = hoverAt(el, left + 48 + 20, top - 20);
    expect(s2).toContain("S2");
    expect(s2).toContain("Frame_Shift_Del: 1");
  });

  it("names the gene and the samples altered in it over a frequency bar", () => {
    const el = container(600, 400);
    instances.push(createOncoplot(el, { data: smallData() }));
    const label = svgTexts(el).find(
      (t) => t.textContent === "67%",
    ) as SVGTextElement;
    const x = Number(label.getAttribute("x")) - 6;
    const y = Number(label.getAttribute("y")) - 3;
    const tip = hoverAt(el, x, y);
    expect(tip).toContain("TP53");
    expect(tip).toContain("2 of 3 samples altered (66.7%)");
  });
});

describe("oncoplot sample names", () => {
  const rotated = (el: HTMLElement) =>
    svgTexts(el).filter((t) =>
      (t.getAttribute("transform") ?? "").startsWith("rotate(-90"),
    );

  it("writes each sample under its column when asked, below the strips", () => {
    const el = container(600, 400);
    const plot = createOncoplot(el, { data: smallData() });
    instances.push(plot);
    expect(rotated(el)).toHaveLength(0);
    plot.setOptions({ showSampleLabels: true });
    const names = rotated(el);
    expect(names.map((t) => t.textContent)).toEqual(["S1", "S2", "S3"]);
    const stage = svgTexts(el).find((t) => t.textContent === "Stage");
    const count = svgTexts(el).find((t) => t.textContent === "3 samples");
    for (const t of names) {
      const box = t.getBoundingClientRect();
      expect(box.top).toBeGreaterThan(
        (stage as SVGTextElement).getBoundingClientRect().bottom,
      );
      expect(box.bottom).toBeLessThan(
        (count as SVGTextElement).getBoundingClientRect().top,
      );
    }
    // Each name is centred on its column; the columns are 48 px wide.
    const mid = names.map((t) => {
      const b = t.getBoundingClientRect();
      return b.left + b.width / 2;
    });
    expect((mid[1] as number) - (mid[0] as number)).toBeCloseTo(48, 0);
    const { left } = gridCorner(el);
    const elLeft = (
      el.querySelector("svg") as SVGSVGElement
    ).getBoundingClientRect().left;
    expect(Math.abs((mid[0] as number) - elLeft - (left + 24))).toBeLessThan(2);
  });

  it("writes no names when the columns are too narrow for them", () => {
    const el = container(600, 400);
    const n = 400;
    instances.push(
      createOncoplot(el, {
        data: {
          columns: {
            codes: Array.from({ length: n }, (_, i) => (i % 3 === 0 ? 1 : 0)),
            tmb: Array.from({ length: n }, (_, i) => (i % 3 === 0 ? 1 : 0)),
            freq: [33.3],
          },
          meta: {
            nrows: 1,
            ncols: n,
            genes: ["TP53"],
            samples: Array.from({ length: n }, (_, i) => `S${i}`),
            classes: ["Missense_Mutation"],
          },
        },
        options: { showSampleLabels: true },
      }),
    );
    expect(rotated(el)).toHaveLength(0);
  });
});

describe("oncoplot burden axis text", () => {
  it("keeps the title off the level of every tick label", () => {
    const el = container(600, 400);
    instances.push(createOncoplot(el, { data: smallData([2, 1, 1]) }));
    const title = svgTexts(el).find(
      (t) => t.textContent === "alterations",
    ) as SVGTextElement;
    const titleBox = title.getBoundingClientRect();
    const ticks = svgTexts(el).filter(
      (t) =>
        /^\d+$/.test(t.textContent ?? "") &&
        t.getAttribute("text-anchor") === "end",
    );
    expect(ticks.length).toBeGreaterThanOrEqual(2);
    // The middle of the title is not within a tick label's height.
    const cy = titleBox.top + titleBox.height / 2;
    for (const t of ticks) {
      const b = t.getBoundingClientRect();
      expect(Math.abs(cy - (b.top + b.height / 2))).toBeGreaterThan(5);
    }
  });

  it("leaves out the 0 where it would touch the first gene on short rows", () => {
    const el = container(600, 400);
    const R = 80;
    const C = 30;
    instances.push(
      createOncoplot(el, {
        data: {
          columns: {
            codes: Array.from({ length: R * C }, (_, i) =>
              i % 7 === 0 ? 1 : 0,
            ),
            tmb: Array.from({ length: C }, (_, i) => i % 9),
            freq: Array.from({ length: R }, () => 10),
          },
          meta: {
            nrows: R,
            ncols: C,
            genes: Array.from({ length: R }, (_, i) => `GENE${i + 1}`),
            samples: Array.from({ length: C }, (_, i) => `S${i}`),
            classes: ["Missense_Mutation"],
          },
        },
      }),
    );
    expect(burdenZero(el)).toBeUndefined();
    const gene = svgTexts(el).find((t) => t.textContent === "GENE1");
    expect(gene).toBeDefined();
  });
});

/** Fixed class colours, so no check reads a colour of the default palette. */
const PALETTE = [
  "#1b9e77",
  "#d95f02",
  "#7570b3",
  "#e7298a",
  "#66a61e",
  "#e6ab02",
  "#a6761d",
  "#666666",
];

/** The keyed entries of the legends, in drawing order. */
function legendEntries(el: HTMLElement): SVGGElement[] {
  return Array.from(el.querySelectorAll("[data-legend-key]")) as SVGGElement[];
}

/** The pixel of the canvas at (x, y) of the plot box, as [r, g, b]. */
function pixelAt(el: HTMLElement, x: number, y: number): number[] {
  const canvas = el.querySelector("canvas") as HTMLCanvasElement;
  const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
  const ratio = canvas.width / canvas.clientWidth;
  return Array.from(
    ctx.getImageData(Math.floor(x * ratio), Math.floor(y * ratio), 1, 1).data,
  ).slice(0, 3);
}

/** A colour as [r, g, b], from "#rrggbb". */
function rgb(hex: string): number[] {
  return [1, 3, 5].map((k) => Number.parseInt(hex.slice(k, k + 2), 16));
}

describe("oncoplot legend positions", () => {
  const make = (position?: "top" | "bottom" | "right" | "none") => {
    const el = container(700, 420);
    const plot = createOncoplot(el, {
      data: smallData(),
      options: {
        theme: { categorical: PALETTE },
        ...(position ? { legendPosition: position } : {}),
      },
    });
    instances.push(plot);
    return el;
  };
  /** The box of the legend group that holds the entry of `label`. */
  const legendBox = (el: HTMLElement, label: string) => {
    const t = svgTexts(el).find((n) => n.textContent === label);
    const group = t?.closest("[data-legend-key]")?.parentElement as Element;
    return group.getBoundingClientRect();
  };
  const textBox = (el: HTMLElement, label: string) =>
    (
      svgTexts(el).find((n) => n.textContent === label) as SVGTextElement
    ).getBoundingClientRect();

  it("draws the classes and the strips with the shared legend, under the plot by default", () => {
    const el = make();
    const keys = legendEntries(el).map((g) =>
      g.getAttribute("data-legend-key"),
    );
    // The eight classes by code, then the levels of the two strips.
    expect(keys.slice(0, CLASSES.length)).toEqual(
      CLASSES.map((_, i) => String(i + 1)),
    );
    expect(keys.length).toBe(CLASSES.length + 4);
    // Square swatches in the class colours.
    const first = legendEntries(el)[0] as SVGGElement;
    expect(first.querySelector("rect")?.getAttribute("fill")).toBe(PALETTE[0]);
    // Under the sample count.
    expect(legendBox(el, "Missense_Mutation").top).toBeGreaterThan(
      textBox(el, "3 samples").bottom,
    );
  });

  it("puts the legend above the burden bars, at the right, or nowhere", () => {
    const top = make("top");
    expect(legendBox(top, "Missense_Mutation").bottom).toBeLessThan(
      textBox(top, "alterations").top,
    );
    expect(legendBox(top, "Missense_Mutation").bottom).toBeLessThan(
      textBox(top, "TP53").top,
    );

    const right = make("right");
    const box = legendBox(right, "Missense_Mutation");
    for (const pct of svgTexts(right).filter((t) =>
      t.textContent?.endsWith("%"),
    )) {
      expect(box.left).toBeGreaterThan(pct.getBoundingClientRect().right);
    }
    // At the right the entries go one under the other.
    const ys = legendEntries(right)
      .slice(0, 3)
      .map((g) => g.getBoundingClientRect().top);
    expect(ys[1]).toBeGreaterThan(ys[0] as number);
    expect(ys[2]).toBeGreaterThan(ys[1] as number);
    const elBox = right.getBoundingClientRect();
    for (const g of legendEntries(right)) {
      expect(g.getBoundingClientRect().right).toBeLessThanOrEqual(
        elBox.right + 0.5,
      );
    }

    const none = make("none");
    expect(legendEntries(none)).toEqual([]);
    expect(svgTexts(none).some((t) => t.textContent === "Subtype:")).toBe(
      false,
    );
  });
});

describe("oncoplot class emphasis", () => {
  /** Two genes by four samples, every cell altered, the classes in turn. */
  const data = () => ({
    columns: { codes: [1, 2, 3, 1, 2, 3, 1, 2], tmb: [2, 2, 2, 2] },
    meta: {
      nrows: 2,
      ncols: 4,
      genes: ["TP53", "KRAS"],
      samples: ["S1", "S2", "S3", "S4"],
      classes: ["Missense", "Nonsense", "Splice"],
    },
  });
  const setup = () => {
    const el = container(600, 400);
    const plot = createOncoplot(el, {
      data: data(),
      options: { theme: { categorical: PALETTE } },
    });
    instances.push(plot);
    const { left, top } = gridCorner(el);
    // The middle of the cell of row r and column c: 48 x 32 px cells.
    const cell = (r: number, c: number) =>
      pixelAt(el, left + 48 * c + 24, top + 32 * r + 16);
    return { el, plot, cell, left, top };
  };
  const faded = (el: HTMLElement) =>
    legendEntries(el).filter((g) => g.getAttribute("opacity") === "0.25")
      .length;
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

  it("fades the cells of the other classes while a class is hovered", () => {
    const { el, cell } = setup();
    // TP53 x S1 is a Missense cell, TP53 x S2 a Nonsense cell.
    const missense = cell(0, 0);
    const nonsense = cell(0, 1);
    expect(missense).toEqual(rgb(PALETTE[0] as string));
    expect(nonsense).toEqual(rgb(PALETTE[1] as string));
    const [entry] = legendEntries(el) as [SVGGElement];
    entry.dispatchEvent(new MouseEvent("mouseenter"));
    expect(faded(el)).toBe(2);
    expect(cell(0, 0)).toEqual(missense);
    // A quarter of the class colour over the colour of an empty cell.
    const empty = rgb("#EFE9DC");
    const want = rgb(PALETTE[1] as string).map((v, k) =>
      Math.round(0.25 * v + 0.75 * (empty[k] as number)),
    );
    cell(0, 1).forEach((v, k) => {
      expect(Math.abs(v - (want[k] as number))).toBeLessThanOrEqual(2);
    });
    entry.dispatchEvent(new MouseEvent("mouseleave"));
    expect(faded(el)).toBe(0);
    expect(cell(0, 1)).toEqual(nonsense);
  });

  it("pins a class on a click, in the legend or on a cell, and clears it", () => {
    const { el, plot, cell, left, top } = setup();
    const nonsense = cell(0, 1);
    const [first] = legendEntries(el) as [SVGGElement];
    first.dispatchEvent(new MouseEvent("mouseenter"));
    first.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    first.dispatchEvent(new MouseEvent("mouseleave"));
    expect(faded(el)).toBe(2);
    expect(cell(0, 1)).not.toEqual(nonsense);
    // A click on empty space clears it.
    click(el, 4, 4);
    expect(faded(el)).toBe(0);
    expect(cell(0, 1)).toEqual(nonsense);

    // A click on a Splice cell, TP53 x S3, pins Splice.
    click(el, left + 48 * 2 + 24, top + 16);
    expect(faded(el)).toBe(2);
    expect(legendEntries(el)[2]?.getAttribute("opacity")).toBeNull();
    // A second click on it clears it.
    click(el, left + 48 * 2 + 24, top + 16);
    expect(faded(el)).toBe(0);

    // New data clears a pin.
    click(el, left + 24, top + 16);
    expect(faded(el)).toBe(2);
    plot.setData(data());
    expect(faded(el)).toBe(0);
    expect(cell(0, 1)).toEqual(nonsense);
  });

  it("keeps a pinned class through a resize and in the exports", async () => {
    const { el, plot, left, top } = setup();
    click(el, left + 24, top + 16);
    plot.resize(640, 420);
    expect(faded(el)).toBe(2);
    const svg = plot.exportSVG?.() ?? "";
    expect(svg).toContain('opacity="0.25"');
    expect((await plot.exportPNG?.(1))?.type).toBe("image/png");
  });
});

describe("oncoplot axis and labels over data", () => {
  it("gives each frequency value a halo in the background colour", () => {
    const el = container(600, 400);
    instances.push(
      createOncoplot(el, {
        data: smallData(),
        options: { theme: { background: "#fdfcf8" } },
      }),
    );
    const pct = svgTexts(el).filter((t) => t.textContent?.endsWith("%"));
    expect(pct).toHaveLength(2);
    for (const t of pct) {
      expect(t.getAttribute("stroke")).toBe("#fdfcf8");
      expect(t.getAttribute("paint-order")).toBe("stroke");
    }
  });

  it("draws the burden axis line and outward ticks in the axis colour", () => {
    const el = container(600, 400);
    instances.push(
      createOncoplot(el, {
        data: smallData([7, 3, 1]),
        options: { theme: { axis: "#123456" } },
      }),
    );
    const lines = Array.from(el.querySelectorAll("svg line"));
    const n = (l: Element, a: string) => Number(l.getAttribute(a));
    const axis = lines.find(
      (l) => n(l, "x1") === n(l, "x2") && n(l, "y2") - n(l, "y1") > 20,
    ) as Element;
    expect(axis.getAttribute("stroke")).toBe("#123456");
    // Just left of the grid.
    const { left } = gridCorner(el);
    expect(n(axis, "x1")).toBeLessThan(left);
    expect(n(axis, "x1")).toBeGreaterThan(left - 4);
    const ticks = lines.filter(
      (l) => n(l, "y1") === n(l, "y2") && n(l, "x2") === n(axis, "x1"),
    );
    const labels = svgTexts(el).filter(
      (t) =>
        /^\d+$/.test(t.textContent ?? "") &&
        t.getAttribute("text-anchor") === "end",
    );
    expect(ticks.length).toBe(labels.length);
    for (const t of ticks) {
      expect(n(t, "x2") - n(t, "x1")).toBe(4);
      expect(t.getAttribute("stroke")).toBe("#123456");
    }
  });
});
