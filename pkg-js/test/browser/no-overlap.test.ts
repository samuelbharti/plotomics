import { afterEach, describe, expect, it } from "vitest";
import { createClustermap } from "../../src/components/clustermap.js";
import { createHeatmap } from "../../src/components/heatmap.js";
import { createTrack } from "../../src/components/track.js";
import {
  createStack,
  defaultTheme,
  type PlotArea,
  type PlotomicsInstance,
  type PlotomicsTheme,
  type StackInstance,
} from "../../src/core/index.js";
import pbmc from "./fixtures/pbmc-type-means.json";
import { checkTexts, type TextReport } from "./overlap.js";
import { PLOTS, settled } from "./plots.js";

// Every plot at its default options, at two sizes and three text sizes,
// in the default font and in Verdana, whose letters are about as wide as
// those of the Linux CI machine: no text over another, over an axis line
// or past the element. A text is cut short only where the plot has no room
// left for it; cutOk lists those cases.

type Theme = Partial<PlotomicsTheme>;
type Make = (el: HTMLElement, t: Theme) => PlotomicsInstance<unknown>;

const SIZES = [
  [800, 600],
  [400, 300],
] as const;
const FONT_SIZES = [12, 14, 20];
const FAMILIES = [undefined, "Verdana"];

const x = Array.from({ length: 400 }, (_, k) => 1_000_000 + k * 500);
const cov = x.map((_, k) => 20 + 15 * Math.sin(k / 9) + (k % 7));

/** Cell type means of PBMC 3k: a matrix of 49 genes by 8 cell types. */
function pbmcMatrix() {
  const values = Float32Array.from(
    pbmc.genes.flatMap((_, g) =>
      pbmc.types.map((_, k) => (pbmc.typeMean[k] as number[])[g] as number),
    ),
  );
  return {
    columns: { values },
    meta: {
      nrows: pbmc.genes.length,
      ncols: pbmc.types.length,
      rowLabels: pbmc.genes,
      colLabels: pbmc.types,
    },
  };
}

/** A bar track of the cells in each type over a clustermap of the types. */
function pbmcStack(el: HTMLElement, t: Theme): StackInstance {
  return createStack(el, {
    title: "Cell type means with cell counts",
    subtitle: "PBMC 3k, 2,638 cells, 49 marker genes, z-score of each gene",
    sizes: [1, 2],
    gap: 4,
    theme: t,
    plots: [
      (c) =>
        createTrack(c, {
          data: { columns: { y: pbmc.cells, label: pbmc.types } },
          options: { yLabel: "cells", theme: t },
        }),
      (c) =>
        createClustermap(c, {
          data: pbmcMatrix(),
          options: { zScore: true, theme: t },
        }),
    ],
  });
}

const ALL: { name: string; make: Make }[] = [
  ...PLOTS.map((p) => ({ name: p.name, make: p.make as Make })),
  {
    name: "track",
    make: (el, t) =>
      createTrack(el, {
        data: { columns: { x, y: cov } },
        options: {
          type: "area",
          yLabel: "coverage",
          xLabel: "chr1 position",
          theme: t,
        },
      }),
  },
  {
    name: "stack",
    make: (el, t) =>
      createStack(el, {
        sizes: [1, 3],
        plots: [
          (c) =>
            createTrack(c, {
              data: {
                columns: {
                  x: x.slice(0, 24).map((_, k) => k),
                  y: cov.slice(0, 24),
                },
              },
              options: { yLabel: "coverage", theme: t },
            }),
          (c) =>
            createHeatmap(c, {
              data: {
                columns: {
                  values: Float64Array.from({ length: 240 }, (_, k) =>
                    Math.sin(k),
                  ),
                },
                meta: { nrows: 10, ncols: 24 },
              },
              options: { theme: t },
            }),
        ],
      }) as unknown as PlotomicsInstance<unknown>,
  },
  {
    name: "stack-pbmc",
    make: (el, t) => pbmcStack(el, t) as unknown as PlotomicsInstance<unknown>,
  },
];

/**
 * Where a plot has no room to show a text whole, so cutting it is the last
 * resort: text 1.4 times the default size on a 400 x 300 card, the leaf
 * tiles of a treemap, long set names of an upset plot, the y title of a
 * track a quarter of a small stack high, and the column names of a
 * clustermap two thirds of a stack high, on a small card or in large
 * text.
 */
function cutOk(plot: string, width: number, fontSize: number): boolean {
  if (width === 400 && fontSize === 20) return true;
  if (plot === "treemap") return width === 400 || fontSize === 20;
  if (plot === "upset") return fontSize === 20 || width === 400;
  if (plot === "stack") return width === 400;
  if (plot === "stack-pbmc") return width === 400 || fontSize === 20;
  return false;
}

let instances: PlotomicsInstance<unknown>[] = [];
afterEach(() => {
  for (const i of instances) i.destroy();
  instances = [];
  document.body.replaceChildren();
});

function frame(width: number, height: number): HTMLElement {
  const el = document.createElement("div");
  el.style.cssText = `width:${width}px;height:${height}px;`;
  document.body.appendChild(el);
  return el;
}

function theme(fontSize: number, family: string | undefined): Theme {
  return family ? { fontSize, fontFamily: family } : { fontSize };
}

/** The checks of one plot over every size, text size and font. */
async function survey(p: { name: string; make: Make }) {
  const out: {
    at: string;
    width: number;
    fontSize: number;
    report: TextReport;
  }[] = [];
  for (const [w, h] of SIZES) {
    for (const fontSize of FONT_SIZES) {
      for (const family of FAMILIES) {
        const el = frame(w, h);
        const inst = p.make(el, theme(fontSize, family));
        instances.push(inst);
        await settled(p.name);
        out.push({
          at: `${w}x${h}, font ${fontSize}${family ? ` ${family}` : ""}`,
          width: w,
          fontSize,
          report: checkTexts(el, defaultTheme.axis),
        });
        inst.destroy();
        instances = [];
        el.remove();
      }
    }
  }
  return out;
}

describe("no text over another", () => {
  for (const p of ALL) {
    it(`${p.name}: no overlap, nothing past the element or on an axis, and text cut only where there is no room`, async () => {
      for (const r of await survey(p)) {
        expect(r.report.overlaps, `${p.name} ${r.at}`).toEqual([]);
        expect(r.report.outside, `${p.name} ${r.at}`).toEqual([]);
        expect(r.report.onAxis, `${p.name} ${r.at}`).toEqual([]);
        if (!cutOk(p.name, r.width, r.fontSize)) {
          expect(r.report.cut, `${p.name} ${r.at}`).toEqual([]);
        }
        if (p.name === "treemap" && r.fontSize < 20) {
          // Only the names of small leaf tiles; the group headers stay whole.
          for (const c of r.report.cut) {
            expect(c, `${p.name} ${r.at}`).toMatch(/^"G/);
          }
        }
      }
    }, 120_000);
  }
});

describe("a bar track over a clustermap of PBMC cell types", () => {
  it("gives the track room for its bars and its title before the names are cut", async () => {
    for (const [w, h] of SIZES) {
      for (const fontSize of FONT_SIZES) {
        for (const family of FAMILIES) {
          const at = `${w}x${h}, font ${fontSize}${family ? ` ${family}` : ""}`;
          const el = frame(w, h);
          const s = pbmcStack(el, theme(fontSize, family));
          instances.push(s as unknown as PlotomicsInstance<unknown>);
          await settled("stack");
          const track = (
            s.plots[0] as unknown as { plotArea(): PlotArea }
          ).plotArea();
          // Bars a reader can compare, not a flat strip; less with large text
          // on the small card, where the titles take a third of the height.
          const least = w === 800 ? 120 : fontSize < 20 ? 40 : 24;
          expect(track.height, at).toBeGreaterThanOrEqual(least);
          const texts = Array.from(el.querySelectorAll("svg text")).map(
            (t) => t.textContent ?? "",
          );
          expect(texts, at).toContain("cells");
          // Every column has its name, whole on the larger card. At 1.4
          // times the default text size the longest names are cut there.
          const named = pbmc.types.filter((n) =>
            texts.some((t) => {
              const head = t.replace("\u2026", "");
              return head !== "" && n.startsWith(head);
            }),
          );
          if (w === 800) expect(named, at).toEqual(pbmc.types);
          if (w === 800 && fontSize < 20) {
            for (const name of pbmc.types) expect(texts, at).toContain(name);
          }
          s.destroy();
          instances = [];
          el.remove();
        }
      }
    }
  }, 120_000);
});
