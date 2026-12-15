import { afterEach, describe, expect, it } from "vitest";
import cnFile from "../../../docs/data/laml-cn.json";
import variantsFile from "../../../docs/data/laml-variants.json";
import {
  type LamlCn,
  type LamlVariants,
  lamlCohortKaryotype,
  lamlKaryotype,
} from "../../dev/real-data.js";
import {
  type KaryotypeOptions,
  createKaryotype,
} from "../../src/components/karyotype.js";
import {
  type PlotomicsData,
  type PlotomicsInstance,
  defaultTheme,
} from "../../src/core/index.js";
import { canvasPNG, drawnPixels } from "./helpers.js";
import { checkTexts } from "./overlap.js";

// The karyotype: the ideograms of hg19 with the variants and the copy
// number segments of one TCGA LAML patient, and every variant of the
// cohort with their number per Mb. The tooltip of each kind of mark, both
// layouts, new data and options, both exports, and names and legends clear
// of each other at several sizes.

type Karyotype = PlotomicsInstance<KaryotypeOptions>;

let plots: Karyotype[] = [];
afterEach(() => {
  for (const p of plots) p.destroy();
  plots = [];
  document.body.replaceChildren();
});

function box(width = 900, height = 560): HTMLElement {
  const el = document.createElement("div");
  el.style.cssText = `width:${width}px;height:${height}px;`;
  document.body.appendChild(el);
  return el;
}

function make(
  el: HTMLElement,
  data: PlotomicsData,
  options: Partial<KaryotypeOptions> = {},
): Karyotype {
  const p = createKaryotype(el, { data, options });
  plots.push(p);
  return p;
}

const cn = cnFile as LamlCn;
const variants = variantsFile as LamlVariants;
const one = lamlKaryotype(variants, cn);
const cohort = lamlCohortKaryotype(variants);
const HG19 = [...Array.from({ length: 22 }, (_, i) => String(i + 1)), "X", "Y"];

function hover(el: HTMLElement, x: number, y: number): string {
  el.dispatchEvent(
    new MouseEvent("mousemove", { clientX: x, clientY: y, bubbles: true }),
  );
  const tip = Array.from(el.children).find((c) => c.tagName === "DIV") as
    | HTMLElement
    | undefined;
  return tip && tip.style.opacity === "1" ? tip.innerHTML : "";
}

const texts = (el: HTMLElement) =>
  Array.from(el.querySelectorAll("svg text")).map((t) => t.textContent ?? "");

/** The chromosome names drawn, in order. */
const names = (el: HTMLElement) =>
  Array.from(el.querySelectorAll("[data-karyotype-chrom]")).map((t) =>
    t.getAttribute("data-karyotype-chrom"),
  );

/**
 * The tooltips on chromosome `name`: over the stretch above its name when
 * the chromosomes stand upright, along the stretch right of it when they
 * lie flat.
 */
function tipsOn(el: HTMLElement, name: string, flat = false): string[] {
  const t = el.querySelector(`[data-karyotype-chrom="${name}"]`);
  if (!t) return [];
  const b = t.getBoundingClientRect();
  const r = el.getBoundingClientRect();
  const out = new Set<string>();
  const keep = (tip: string) => {
    if (tip.includes(`chr${name}:`)) out.add(tip);
  };
  if (!flat) {
    const cx = b.left + b.width / 2;
    for (let x = cx - 30; x <= cx + 30; x += 1) {
      for (let y = b.top - 1; y > r.top; y -= 2) keep(hover(el, x, y));
    }
  } else {
    const cy = b.top + b.height / 2;
    for (let y = cy - 16; y <= cy + 16; y += 1) {
      for (let x = b.right + 2; x < r.right; x += 2) keep(hover(el, x, y));
    }
  }
  return [...out];
}

describe("createKaryotype", () => {
  it("draws the ideograms of hg19 with the variants and segments of TCGA-AB-3009", async () => {
    const el = box();
    make(el, one.data, one.options);
    expect(await drawnPixels((await canvasPNG(el)) as Blob)).toBeGreaterThan(
      5000,
    );
    expect(names(el)).toEqual(HG19);
    const shown = texts(el);
    for (const c of ["missense", "frameshift insertion", "nonsense"]) {
      expect(shown).toContain(c);
    }
    expect(shown.some((t) => t.startsWith("log2 copy number ratio"))).toBe(
      true,
    );
    const r = checkTexts(el, defaultTheme.axis);
    expect([r.overlaps, r.outside, r.onAxis]).toEqual([[], [], []]);
  });

  it("draws gvar and stalk bands in greys, and no band in blue", () => {
    // A blue band would read as a copy number loss beside the segments.
    const el = box();
    make(el, { columns: {} }, { assembly: "hg19" });
    const canvas = el.querySelector("canvas") as HTMLCanvasElement;
    const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
    const d = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    const count = new Map<string, number>();
    let blue = 0;
    for (let i = 0; i < d.length; i += 4) {
      const [r, g, b, a] = [d[i], d[i + 1], d[i + 2], d[i + 3]] as number[];
      if (a < 255) continue;
      if (b > r + 24 && b > g + 12) blue += 1;
      const k = `${r},${g},${b}`;
      count.set(k, (count.get(k) ?? 0) + 1);
    }
    expect(blue).toBe(0);
    // gvar, as on 1q12 and 9q12, and stalk, as on 13p12 and 21p12.
    expect(count.get("224,224,224") ?? 0).toBeGreaterThan(20);
    expect(count.get("168,168,168") ?? 0).toBeGreaterThan(20);
    // The centromeres keep their red.
    expect(count.get("181,83,75") ?? 0).toBeGreaterThan(20);
  });

  it("names the band, the variant and the segment under the pointer", () => {
    const el = box();
    make(el, one.data, one.options);
    const on21 = tipsOn(el, "21");
    expect(on21.some((t) => /<b>RUNX1\b/.test(t))).toBe(true);
    expect(on21.some((t) => t.includes("frameshift insertion"))).toBe(true);
    expect(
      on21.some(
        (t) => /^<b>21[pq][\d.]+<\/b>/.test(t) && t.includes("Giemsa stain: "),
      ),
    ).toBe(true);
    // The loss of Y, from about 2.7 Mb to 59 Mb.
    const onY = tipsOn(el, "Y");
    expect(onY.some((t) => /log2 copy number ratio: -0\.4/.test(t))).toBe(true);
    // Far from any chromosome: no tooltip.
    const r = el.getBoundingClientRect();
    expect(hover(el, r.right - 2, r.bottom - 2)).toBe("");
  });

  it("lays the cohort flat, one chromosome under the other, with the variants per Mb", () => {
    const el = box(900, 700);
    make(el, cohort.data, cohort.options);
    expect(texts(el)).toContain("variants per Mb:");
    expect(names(el)[0]).toBe("1");
    const on2 = tipsOn(el, "2", true);
    expect(on2.some((t) => /^<b>[\d,]+ variants?<\/b>/.test(t))).toBe(true);
    expect(on2.some((t) => t.includes("Giemsa stain: "))).toBe(true);
    const r = checkTexts(el, defaultTheme.axis);
    expect([r.overlaps, r.outside, r.onAxis]).toEqual([[], [], []]);
  });

  it("takes new data and new options", async () => {
    const el = box();
    const p = make(el, one.data, one.options);
    p.setOptions({ chromosomes: ["21", "23"] });
    expect(names(el)).toEqual(["21", "X"]);
    p.setOptions({ chromosomes: null, layout: "stacked" });
    expect(names(el)[0]).toBe("1");
    p.setData(cohort.data);
    expect(texts(el)).toContain("in-frame deletion");
    p.setOptions({ density: true });
    expect(texts(el)).toContain("variants per Mb:");
    p.setOptions({ densityBin: 500_000 });
    expect(texts(el)).toContain("variants per 500 kb:");
    p.setOptions({ legendPosition: "none" });
    expect(texts(el)).not.toContain("missense");
    p.resize(520, 420);
    expect(await drawnPixels((await canvasPNG(el)) as Blob)).toBeGreaterThan(
      2000,
    );
    const r = checkTexts(el, defaultTheme.axis);
    expect([r.overlaps, r.outside, r.onAxis]).toEqual([[], [], []]);
  });

  it("exports an SVG with the ideograms and the names, and a PNG", async () => {
    const el = box();
    const p = make(el, one.data, one.options);
    const svg = p.exportSVG?.() ?? "";
    expect(svg).toContain("<svg");
    expect(svg).toContain("<image");
    expect(svg).toContain(">21</text>");
    expect(svg).toContain("Variants and copy number of TCGA-AB-3009");
    const png = await p.exportPNG?.();
    expect(png?.type).toBe("image/png");
    expect(png?.size ?? 0).toBeGreaterThan(10_000);
  });

  it("keeps the colour bar of the segments in a small plot, under the classes", () => {
    const el = box(400, 300);
    make(el, one.data, one.options);
    const shown = texts(el);
    expect(shown).toContain("variant:");
    expect(shown).toContain("log2 copy number ratio:");
    const top = (s: string) =>
      Array.from(el.querySelectorAll("svg text"))
        .find((t) => t.textContent === s)
        ?.getBoundingClientRect().top ?? Number.NaN;
    expect(top("log2 copy number ratio:")).toBeGreaterThan(top("variant:"));
    expect(names(el)).toEqual(HG19);
  });

  it("keeps its names and legends clear of each other at every size", () => {
    for (const layout of ["side", "stacked"] as const) {
      for (const legendPosition of ["top", "right"] as const) {
        for (const [w, h] of [
          [420, 360],
          [700, 480],
          [1300, 720],
        ] as const) {
          const el = box(w, h);
          make(el, one.data, {
            ...one.options,
            layout,
            legendPosition,
            density: true,
          });
          const r = checkTexts(el, defaultTheme.axis);
          const where = `${layout} ${legendPosition} ${w}x${h}`;
          expect([r.overlaps, r.outside, r.onAxis], where).toEqual([
            [],
            [],
            [],
          ]);
        }
      }
    }
  });
});
