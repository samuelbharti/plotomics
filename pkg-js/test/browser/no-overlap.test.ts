import { afterEach, describe, expect, it } from "vitest";
import { createClustermap } from "../../src/components/clustermap.js";
import { createHeatmap } from "../../src/components/heatmap.js";
import { createProfile } from "../../src/components/profile.js";
import { createTrack } from "../../src/components/track.js";
import { createVolcano } from "../../src/components/volcano.js";
import {
  createStack,
  defaultTheme,
  type PlotArea,
  type PlotomicsInstance,
  type PlotomicsTheme,
  type StackInstance,
  textSizes,
  textWidth,
} from "../../src/core/index.js";
import pbmc from "./fixtures/pbmc-type-means.json";
import { checkTexts, inBox, type TextReport, textQuad } from "./overlap.js";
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

/** Deterministic values spread over [0, 1). */
function uniform(n: number, seed: number): number[] {
  let s = seed;
  return Array.from({ length: n }, () => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return s / 2147483648;
  });
}

/**
 * A volcano with the text of the landing page gallery: a title, a
 * subtitle, and axis titles as long as those of a DESeq2 result, over
 * 4,000 genes whose -log10 p reaches past 100, so the y tick labels take
 * three digits.
 */
function titledVolcano(el: HTMLElement, t: Theme): PlotomicsInstance<unknown> {
  const u = uniform(8000, 7);
  const x = Array.from(
    { length: 4000 },
    (_, i) => ((u[i] as number) - 0.4) * 15,
  );
  const y = x.map(
    (v, i) => Math.abs(v) ** 2 * 2.4 * (u[4000 + i] as number) ** 2,
  );
  return createVolcano(el, {
    data: { columns: { x, y, label: x.map((_, i) => `G${i + 1}`) } },
    options: {
      labelTopN: 8,
      xLabel: "log2 fold change, treated vs untreated",
      yLabel: "-log10 adjusted p-value",
      title: "Dexamethasone response in airway cells",
      subtitle: "airway smooth muscle cells, DESeq2, 4,000 genes",
      theme: t,
    },
  }) as PlotomicsInstance<unknown>;
}

const SUBS = ["C>A", "C>G", "C>T", "T>A", "T>C", "T>G"];
const BASES = ["A", "C", "G", "T"];
const SBS = SUBS.flatMap((s) =>
  BASES.flatMap((a) => BASES.map((b) => `${a}[${s}]${b}`)),
);

/**
 * The mutation spectra of two groups in a stack, as the landing page
 * gallery draws them on its card: the class banner on the top panel only,
 * a subtitle over each panel, and the bar labels under the bottom one only
 * with `barLabels`. C>T at CpG stands out, as in most cancers.
 */
function spectra(el: HTMLElement, t: Theme, barLabels = false): StackInstance {
  const counts = (seed: number) =>
    uniform(96, seed).map((v, i) => {
      const cpg = SBS[i]?.slice(2, 5) === "C>T" && SBS[i]?.endsWith("G");
      return Math.round((1 + 6 * v) * (cpg ? 9 : 1));
    });
  const panel = (name: string, seed: number, last: boolean) => ({
    data: {
      columns: {
        value: counts(seed),
        group: SBS.map((l) => l.slice(2, 5)),
        label: SBS,
      },
    },
    options: {
      asFraction: true,
      yLabel: "% of SNVs",
      showHeader: !last,
      showBarLabels: barLabels && last,
      subtitle: `${name}: 519 SNVs in 44 patients`,
      theme: t,
    },
  });
  const top = panel("FAB M2", 3, false);
  const bottom = panel("FAB M1", 5, true);
  return createStack(el, {
    title: "Mutation spectra of acute myeloid leukaemia",
    subtitle: "TCGA LAML by FAB subtype, 96 contexts on hg19",
    sizes: [1.25, barLabels ? 1.5 : 1],
    gap: 4,
    theme: t,
    plots: [(c) => createProfile(c, top), (c) => createProfile(c, bottom)],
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
  { name: "volcano titled", make: titledVolcano },
  {
    name: "spectra",
    make: (el, t) => spectra(el, t) as unknown as PlotomicsInstance<unknown>,
  },
];

/**
 * Where a plot has no room to show a text whole, so cutting it is the last
 * resort: text 1.4 times the default size on a 400 x 300 card, the leaf
 * tiles of a treemap, long set names of an upset plot, the y title of a
 * track a quarter of a small stack high, and the column names of a
 * clustermap two thirds of a stack high, on a small card or in large
 * text. On a small card in wide letters, the title of the gallery volcano
 * and the y title of the lower spectrum panel, under its subtitle.
 */
function cutOk(plot: string, width: number, fontSize: number): boolean {
  if (width === 400 && fontSize === 20) return true;
  if (plot === "volcano titled" || plot === "spectra") return width === 400;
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

/** The texts of `el` turned a quarter turn that start with `head`. */
function turned(el: HTMLElement, head: string): SVGTextElement[] {
  return (
    Array.from(el.querySelectorAll("svg text")) as SVGTextElement[]
  ).filter(
    (t) =>
      (t.getAttribute("transform") ?? "").startsWith("rotate(-90") &&
      (t.textContent ?? "").startsWith(head),
  );
}

/** The top and the bottom of `node` in px from the top of `el`. */
function span(el: HTMLElement, node: Element) {
  const o = el.getBoundingClientRect();
  const r = node.getBoundingClientRect();
  return { top: r.top - o.top, bottom: r.bottom - o.top };
}

describe("a y title on a short side", () => {
  it("is whole on a 400 x 300 card: the gallery volcano, and the lower panel of a spectrum stack over its bar labels", async () => {
    for (const fontSize of [12, 14]) {
      for (const family of FAMILIES) {
        const at = `font ${fontSize}${family ? ` ${family}` : ""}`;
        const el = frame(400, 300);
        const v = titledVolcano(el, theme(fontSize, family));
        instances.push(v);
        await settled("volcano");
        expect(
          turned(el, "-log10").map((t) => t.textContent),
          at,
        ).toEqual(["-log10 adjusted p-value"]);
        const r = checkTexts(el, defaultTheme.axis);
        expect([r.overlaps, r.outside, r.onAxis], at).toEqual([[], [], []]);
        v.destroy();
        instances = [];
        el.remove();

        // The bars of the lower panel sit at its top, over the band of bar
        // labels. Centred on the bars, its title had room for "%" alone.
        const el2 = frame(400, 300);
        const s = spectra(el2, theme(fontSize, family), true);
        instances.push(s as unknown as PlotomicsInstance<unknown>);
        await settled("stack");
        const titles = turned(el2, "%");
        expect(titles.length, at).toBe(2);
        expect(titles[1]?.textContent, at).toBe("% of SNVs");
        const r2 = checkTexts(el2, defaultTheme.axis);
        expect([r2.overlaps, r2.outside, r2.onAxis], at).toEqual([[], [], []]);
        s.destroy();
        instances = [];
        el2.remove();
      }
    }
  }, 60_000);

  it("runs into the gap under a subtitle, and is cut only when longer than the room down to the bottom of its plot", async () => {
    // The lower panel of the spectrum card in the gallery: its plot box is
    // shorter than its y title, and the room above the box, under the
    // panel's subtitle, is free. The padding under the box is the stack's.
    for (const family of FAMILIES) {
      const el = frame(400, 300);
      const t = theme(14, family);
      const s = spectra(el, t);
      instances.push(s as unknown as PlotomicsInstance<unknown>);
      await settled("stack");
      const title = turned(el, "%")[1] as SVGTextElement;
      const shown = title.textContent ?? "";
      const box = span(el, title.ownerSVGElement as SVGSVGElement);
      const subtitle = Array.from(
        el.querySelectorAll('[data-plotomics-title="subtitle"]'),
      ).find((n) => n.textContent?.startsWith("FAB M1")) as Element;
      const size = textSizes({ fontSize: 14 }).axisTitle;
      const whole = textWidth(
        "% of SNVs",
        size,
        family ?? defaultTheme.fontFamily,
      );
      const at = family ?? "default font";
      expect(whole, at).toBeGreaterThan(box.bottom - box.top - 4);
      const t0 = span(el, title);
      expect(t0.top, at).toBeLessThan(box.top);
      expect(t0.top, at).toBeGreaterThanOrEqual(span(el, subtitle).bottom);
      expect(t0.bottom, at).toBeLessThanOrEqual(box.bottom + 0.5);
      if (shown !== "% of SNVs") {
        expect(shown.endsWith("\u2026"), at).toBe(true);
        // The room runs from 10 px over the box, under the subtitle, to
        // the bottom of the box, less 2 px at each end.
        expect(whole, at).toBeGreaterThan(box.bottom - box.top + 10 - 4);
      }
      const r = checkTexts(el, defaultTheme.axis);
      expect([r.overlaps, r.outside, r.onAxis], at).toEqual([[], [], []]);
      s.destroy();
      instances = [];
      el.remove();
    }
  });

  it("is cut when longer than the element, and stays inside it", async () => {
    const long =
      "a y title much longer than the element is high, which has to be cut short at its end";
    const names = [
      "volcano",
      "embedding",
      "km",
      "lollipop",
      "profile",
      "hic",
      "track",
    ];
    for (const p of ALL.filter((q) => names.includes(q.name))) {
      for (const family of FAMILIES) {
        const at = `${p.name}, ${family ?? "default font"}`;
        const el = frame(400, 300);
        const inst = p.make(el, theme(14, family));
        instances.push(inst);
        const options: Record<string, unknown> =
          p.name === "hic" ? { label: long } : { yLabel: long };
        // The embedding draws its axes only when asked.
        if (p.name === "embedding") options.showAxes = true;
        inst.setOptions(options);
        await settled(p.name);
        const titles = turned(el, "a y title");
        expect(titles.length, at).toBe(1);
        const t = titles[0] as SVGTextElement;
        expect(t.textContent?.endsWith("\u2026"), at).toBe(true);
        expect(
          inBox(textQuad(t, el.getBoundingClientRect()), 0, 0, 400, 300),
          at,
        ).toBe(true);
        const r = checkTexts(el, defaultTheme.axis);
        expect([r.overlaps, r.outside, r.onAxis], at).toEqual([[], [], []]);
        inst.destroy();
        instances = [];
        el.remove();
      }
    }
  }, 60_000);
});
