import { afterEach, describe, expect, it } from "vitest";
import { igvDemoOptions } from "../../dev/demo-data.js";
import { type IgvOptions, createIgv } from "../../src/components/igv.js";
import { createKm } from "../../src/components/km.js";
import { createLollipop } from "../../src/components/lollipop.js";
import { createOncoplot } from "../../src/components/oncoplot.js";
import type { PlotomicsData, PlotomicsInstance } from "../../src/core/index.js";

// The genomics components at the size of a real cohort: the lollipop with
// 2,000 variants on a protein of 3,000 residues, IGV with 12 tracks, the
// oncoplot with 60 genes by 1,200 samples, and KM with 20 strata of 500
// patients. The checks read what is drawn, not how long it takes.

/** A seeded generator of numbers from 0 to 1, so every run draws the same. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const CLASSES = [
  "Missense",
  "Nonsense",
  "Frame_Shift_Del",
  "Frame_Shift_Ins",
  "Splice",
  "In_Frame_Del",
];

/**
 * 2,000 variants on 3,000 residues: a quarter of them on 50 hotspots,
 * ten of which sit on neighbouring residues, and the rest seen once to a
 * few times. 30 domains, 80 PTM sites, and the 300 most recurrent variants
 * to label.
 */
function bigProtein(seed: number) {
  const r = rng(seed);
  const AA = "ACDEFGHIKLMNPQRSTVWY";
  const L = 3000;
  const hot = Array.from({ length: 40 }, () => 1 + Math.floor(r() * L));
  for (let k = 0; k < 10; k += 1) hot.push((hot[0] as number) + k * 3);
  const position: number[] = [];
  const count: number[] = [];
  const cls: string[] = [];
  const label: string[] = [];
  for (let i = 0; i < 2000; i += 1) {
    const isHot = i < 500;
    const p = Math.min(
      L,
      isHot ? (hot[i % hot.length] as number) : 1 + Math.floor(r() * L),
    );
    position.push(p);
    count.push(
      isHot
        ? Math.max(1, Math.round(3 + 200 * r() ** 3))
        : 1 + Math.floor(r() * r() * 4),
    );
    cls.push(CLASSES[Math.floor(r() * CLASSES.length)] as string);
    label.push(`${AA[Math.floor(r() * 20)]}${p}${AA[Math.floor(r() * 20)]}`);
  }
  const order = count
    .map((_, i) => i)
    .sort((a, b) => (count[b] as number) - (count[a] as number));
  const domains = Array.from({ length: 30 }, (_, k) => {
    const start = 1 + Math.floor((k * L) / 30) + Math.floor(r() * 20);
    return {
      name: `Domain ${k + 1} family`,
      start,
      end: start + 30 + Math.floor(r() * 60),
    };
  });
  const ptms = Array.from({ length: 80 }, () => ({
    position: 1 + Math.floor(r() * L),
    type: ["Phospho", "Acetyl", "Ubiquitin"][Math.floor(r() * 3)] as string,
  }));
  return {
    columns: { position, count, class: cls, label },
    meta: {
      length: L,
      gene: "BIG1",
      classes: CLASSES,
      domains,
      ptms,
      labelIndex: order.slice(0, 300),
    },
  };
}

function container(width: number, height: number): HTMLElement {
  const el = document.createElement("div");
  el.style.cssText = `width:${width}px;height:${height}px;`;
  document.body.appendChild(el);
  return el;
}

function svgTexts(el: HTMLElement): SVGTextElement[] {
  return Array.from(el.querySelectorAll("svg text")) as SVGTextElement[];
}

/** The labels above the plot: turned with a rotate() of their own. */
function rotated(el: HTMLElement): SVGTextElement[] {
  return svgTexts(el).filter((t) =>
    /^rotate\(-[4-6]\d /.test(t.getAttribute("transform") ?? ""),
  );
}

/** The counts written in the heads: centred and bold. */
function headCounts(el: HTMLElement): SVGTextElement[] {
  return svgTexts(el).filter(
    (t) =>
      t.getAttribute("text-anchor") === "middle" &&
      t.hasAttribute("font-weight"),
  );
}

/**
 * Move the pointer over a grid of points of the plot and give the text of
 * each tooltip shown on the way.
 */
function sweepHover(el: HTMLElement): string[] {
  const r = (el.querySelector("svg") as SVGSVGElement).getBoundingClientRect();
  const tip = () =>
    Array.from(el.children).find((c) => c.tagName === "DIV") as
      | HTMLElement
      | undefined;
  const out: string[] = [];
  for (let gy = 1; gy < 12; gy += 1) {
    for (let gx = 1; gx < 40; gx += 1) {
      el.dispatchEvent(
        new MouseEvent("mousemove", {
          clientX: r.left + (gx / 40) * r.width,
          clientY: r.top + (gy / 12) * r.height,
          bubbles: true,
        }),
      );
      const t = tip();
      if (t && t.style.opacity === "1") out.push(t.textContent ?? "");
    }
  }
  return out;
}

let instances: PlotomicsInstance<unknown>[] = [];
afterEach(() => {
  for (const i of instances) i.destroy();
  instances = [];
  document.body.replaceChildren();
});

describe("lollipop with 2,000 variants on 3,000 residues", () => {
  it("draws, updates, hovers and exports with crowded labels", async () => {
    const el = container(1200, 520);
    const plot = createLollipop(el, { data: bigProtein(7) });
    instances.push(plot as PlotomicsInstance<unknown>);

    // First draw: labels above the plot, and no head over another, so the
    // crowded stems draw their heads small, but for the hotspots, which
    // keep room for their counts. A count is written only inside a head.
    const first = rotated(el);
    expect(first.length).toBeGreaterThan(10);
    expect(first.length).toBeLessThan(300);
    const heads = [...plot.marks().heads].sort((a, b) => a.x - b.x);
    expect(heads.length).toBeGreaterThan(300);
    const rMax = Math.max(...heads.map((h) => h.r));
    heads.forEach((a, i) => {
      for (let j = i + 1; j < heads.length; j += 1) {
        const b = heads[j] as (typeof heads)[number];
        if (b.x - a.x > a.r + rMax) break;
        expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(
          a.r + b.r - 0.01,
        );
      }
    });
    const box = el.getBoundingClientRect();
    for (const t of headCounts(el)) {
      const r = t.getBoundingClientRect();
      const cx = (r.left + r.right) / 2 - box.left;
      const cy = (r.top + r.bottom) / 2 - box.top;
      expect(heads.some((h) => Math.hypot(h.x - cx, h.y - cy) < h.r)).toBe(
        true,
      );
    }
    // The hotspots keep heads large enough for their counts at the default
    // radii: the largest head, and dozens of others.
    const largest = heads.reduce((a, b) => (b.r > a.r ? b : a));
    expect(
      headCounts(el).some((t) => {
        const r = t.getBoundingClientRect();
        return (
          Math.hypot(
            (r.left + r.right) / 2 - box.left - largest.x,
            (r.top + r.bottom) / 2 - box.top - largest.y,
          ) < 2
        );
      }),
    ).toBe(true);
    expect(headCounts(el).length).toBeGreaterThan(40);

    // Hover finds variants in the crowd.
    const tips = sweepHover(el);
    expect(tips.length).toBeGreaterThan(0);
    expect(tips.some((t) => /[A-Z]\d+[A-Z]/.test(t))).toBe(true);

    // New data redraws the labels for the new hotspots.
    plot.setData(bigProtein(11) as never);
    const next = rotated(el).map((t) => t.textContent);
    expect(next.length).toBeGreaterThan(10);
    expect(next).not.toEqual(first.map((t) => t.textContent));

    // The linear count axis starts at 0, a log one at 1, with ticks at 1,
    // 2, 5, 10 and up.
    expect(svgTexts(el).map((t) => t.textContent)).toContain("0");
    plot.setOptions({ yScale: "log" });
    const ticks = svgTexts(el).map((t) => t.textContent);
    expect(ticks).not.toContain("0");
    expect(ticks).toContain("10");
    expect(rotated(el).length).toBeGreaterThan(10);
    plot.setOptions({ yScale: "sqrt" });
    expect(rotated(el).length).toBeGreaterThan(10);

    // Beside the heads, no label is turned and some labels still show.
    plot.setOptions({ labelLayout: "beside" });
    expect(rotated(el)).toEqual([]);
    expect(
      svgTexts(el).filter((t) => /^[A-Z]\d+[A-Z]$/.test(t.textContent ?? ""))
        .length,
    ).toBeGreaterThan(0);
    plot.setOptions({ labelLayout: "above", yScale: "linear" });

    // A smaller size keeps labels above the plot.
    plot.resize(700, 420);
    expect(
      (el.querySelector("svg") as SVGSVGElement).getBoundingClientRect().width,
    ).toBeGreaterThan(0);
    expect(rotated(el).length).toBeGreaterThan(0);
    plot.resize(1200, 520);

    // Both exports carry the labels.
    const svg = plot.exportSVG?.() ?? "";
    expect(svg).toContain("<svg");
    expect(svg).toContain('transform="rotate(-60');
    const png = await plot.exportPNG?.(2);
    expect(png?.type).toBe("image/png");
    expect(png?.size ?? 0).toBeGreaterThan(10_000);
  });
});

describe("IGV with 12 tracks", () => {
  let instance: PlotomicsInstance<IgvOptions> | undefined;
  afterEach(() => {
    instance?.destroy();
    instance = undefined;
  });

  it("dresses every track in the theme look", async () => {
    const base = igvDemoOptions.config as Record<string, unknown>;
    const [genes, signal] = base.tracks as Record<string, unknown>[];
    const tracks = Array.from({ length: 12 }, (_, k) =>
      k % 2
        ? { ...signal, name: `signal ${k + 1}`, height: 60 }
        : { ...genes, name: `genes ${k + 1}` },
    );
    const el = container(1000, 1400);
    instance = createIgv(el, {
      options: { config: { ...base, tracks } },
    });
    const live = instance;
    const svg = () => live.exportSVG?.() ?? "";
    const names = tracks.map((t) => t.name as string);
    await expect
      .poll(() => names.every((n) => svg().includes(`>${n}<`)), {
        timeout: 30_000,
        interval: 250,
      })
      .toBe(true);

    // Gene features take the theme colour, not the igv.js navy, and the
    // track names have no box.
    const out = svg();
    expect(out).not.toMatch(/rgb\(0,\s*0,\s*150\)/);
    expect(out).not.toContain('stroke="rgb(68, 68, 68)"');
    const host = el.firstElementChild as HTMLElement;
    const labels = Array.from(
      host.shadowRoot?.querySelectorAll(".igv-track-label") ?? [],
    ) as HTMLElement[];
    expect(labels.length).toBe(12);
    for (const l of labels) {
      expect(getComputedStyle(l).borderTopStyle).toBe("none");
    }
    const png = await live.exportPNG?.(1);
    expect(png?.type).toBe("image/png");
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

/** How many legend entries are faded. */
function fadedEntries(el: HTMLElement): number {
  return legendEntries(el).filter((g) => g.getAttribute("opacity") === "0.25")
    .length;
}

/** A hash of every pixel of the canvas: two drawings differ when it does. */
function canvasHash(el: HTMLElement): number {
  const canvas = el.querySelector("canvas") as HTMLCanvasElement;
  const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
  const px = new Uint32Array(
    ctx.getImageData(0, 0, canvas.width, canvas.height).data.buffer,
  );
  let h = 2166136261;
  for (let i = 0; i < px.length; i += 1) {
    h = Math.imul(h ^ (px[i] as number), 16777619) >>> 0;
  }
  return h;
}

/**
 * 60 genes by 1,200 samples with 8 classes, the first genes altered in about
 * half the samples and the last in a few, and two annotation strips.
 */
function cohort(seed: number): PlotomicsData {
  const r = rng(seed);
  const genes = 60;
  const samples = 1200;
  const codes = new Array<number>(genes * samples).fill(0);
  const tmb = new Array<number>(samples).fill(0);
  for (let g = 0; g < genes; g += 1) {
    const p = 0.5 * Math.exp(-g / 18) + 0.03;
    for (let s = 0; s < samples; s += 1) {
      if (r() < p) {
        codes[g * samples + s] = 1 + Math.floor(r() * 8);
        tmb[s] = (tmb[s] as number) + 1;
      }
    }
  }
  const strip = (name: string, levels: string[]) => ({
    name,
    levels,
    codes: Array.from({ length: samples }, () =>
      Math.floor(r() * levels.length),
    ),
  });
  return {
    columns: { codes, tmb },
    meta: {
      nrows: genes,
      ncols: samples,
      genes: Array.from({ length: genes }, (_, i) => `GENE${i + 1}`),
      samples: Array.from({ length: samples }, (_, i) => `TCGA-${i + 1}`),
      classes: [
        "Missense_Mutation",
        "Nonsense_Mutation",
        "Frame_Shift_Del",
        "Frame_Shift_Ins",
        "Splice_Site",
        "In_Frame_Del",
        "Amplification",
        "Deep_Deletion",
      ],
      annotations: [
        strip("Subtype", ["Basal", "Her2", "LumA", "LumB", "Normal"]),
        strip("Stage", ["I", "II", "III", "IV"]),
      ],
    },
  };
}

describe("oncoplot with 60 genes and 1,200 samples", () => {
  it("fades and pins a class, moves the legend and exports", async () => {
    const el = container(1400, 900);
    const plot = createOncoplot(el, {
      data: cohort(3),
      options: { theme: { categorical: PALETTE } },
    });
    instances.push(plot as PlotomicsInstance<unknown>);

    // The eight classes lead the legend, in square swatches of the palette.
    const keys = legendEntries(el).map((g) =>
      g.getAttribute("data-legend-key"),
    );
    expect(keys.slice(0, 8)).toEqual(["1", "2", "3", "4", "5", "6", "7", "8"]);
    expect(
      legendEntries(el)[0]?.querySelector("rect")?.getAttribute("fill"),
    ).toBe(PALETTE[0]);

    // Hovering a class fades the other seven; leaving draws the grid as it was.
    const shown = canvasHash(el);
    const [first, second] = legendEntries(el) as [SVGGElement, SVGGElement];
    first.dispatchEvent(new MouseEvent("mouseenter"));
    expect(fadedEntries(el)).toBe(7);
    const missense = canvasHash(el);
    expect(missense).not.toBe(shown);
    first.dispatchEvent(new MouseEvent("mouseleave"));
    second.dispatchEvent(new MouseEvent("mouseenter"));
    expect(canvasHash(el)).not.toBe(missense);
    second.dispatchEvent(new MouseEvent("mouseleave"));
    expect(fadedEntries(el)).toBe(0);
    expect(canvasHash(el)).toBe(shown);

    // A click pins the class through new padding; new data clears it.
    first.dispatchEvent(new MouseEvent("mouseenter"));
    first.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    first.dispatchEvent(new MouseEvent("mouseleave"));
    plot.setOptions({ theme: { categorical: PALETTE, padding: 24 } });
    expect(fadedEntries(el)).toBe(7);
    const svg = plot.exportSVG?.() ?? "";
    expect(svg).toContain('data-legend-key="1"');
    expect(svg).toContain('opacity="0.25"');
    plot.setData(cohort(5) as never);
    expect(fadedEntries(el)).toBe(0);

    // At the right the legend stays inside the element; "none" draws none.
    plot.setOptions({ legendPosition: "right" });
    const box = el.getBoundingClientRect();
    expect(legendEntries(el).length).toBeGreaterThanOrEqual(8);
    for (const g of legendEntries(el)) {
      const r = g.getBoundingClientRect();
      expect(r.right).toBeLessThanOrEqual(box.right + 0.5);
      expect(r.bottom).toBeLessThanOrEqual(box.bottom + 0.5);
    }
    plot.setOptions({ legendPosition: "top" });
    expect(legendEntries(el).length).toBeGreaterThanOrEqual(8);
    plot.setOptions({ legendPosition: "none" });
    expect(legendEntries(el)).toEqual([]);

    const png = await plot.exportPNG?.(1);
    expect(png?.type).toBe("image/png");
  });
});

describe("lollipop classes at 2,000 variants", () => {
  it("fades the other classes from the legend and moves it", () => {
    const el = container(1200, 520);
    const plot = createLollipop(el, {
      data: bigProtein(7),
      options: { theme: { categorical: PALETTE } },
    });
    instances.push(plot as PlotomicsInstance<unknown>);
    // Six classes, then the key of the modification sites.
    expect(
      legendEntries(el).map((g) => g.getAttribute("data-legend-key")),
    ).toEqual(["0", "1", "2", "3", "4", "5", "ptm"]);

    const shown = canvasHash(el);
    const [first] = legendEntries(el) as [SVGGElement];
    first.dispatchEvent(new MouseEvent("mouseenter"));
    expect(fadedEntries(el)).toBe(6);
    expect(canvasHash(el)).not.toBe(shown);
    // The labels of the other classes fade, those of Missense stay.
    const opacities = rotated(el).map((t) => t.getAttribute("opacity"));
    expect(opacities).toContain("0.25");
    expect(opacities).toContain(null);
    first.dispatchEvent(new MouseEvent("mouseleave"));
    expect(fadedEntries(el)).toBe(0);
    expect(canvasHash(el)).toBe(shown);

    // Above the plot the legend sits over every label.
    plot.setOptions({ legendPosition: "top" });
    const top = Math.max(
      ...legendEntries(el).map((g) => g.getBoundingClientRect().bottom),
    );
    for (const t of rotated(el)) {
      expect(t.getBoundingClientRect().top).toBeGreaterThanOrEqual(top);
    }
    plot.setOptions({ legendPosition: "right" });
    const box = el.getBoundingClientRect();
    for (const g of legendEntries(el)) {
      expect(g.getBoundingClientRect().right).toBeLessThanOrEqual(
        box.right + 0.5,
      );
    }
    expect(rotated(el).length).toBeGreaterThan(10);
    plot.setOptions({ legendPosition: "none" });
    expect(legendEntries(el)).toEqual([]);
  });
});

/** 20 strata of 500 patients each, with censoring and a band. */
function kmCohort(): PlotomicsData {
  const r = rng(29);
  const time: number[] = [];
  const surv: number[] = [];
  const lower: number[] = [];
  const upper: number[] = [];
  const group: string[] = [];
  const censorTime: number[] = [];
  const censorSurv: number[] = [];
  const censorGroup: string[] = [];
  const groups = Array.from(
    { length: 20 },
    (_, s) => `stratum ${String(s + 1).padStart(2, "0")}`,
  );
  groups.forEach((g, s) => {
    const rate = 0.006 + 0.002 * s;
    const pts = Array.from({ length: 500 }, () => {
      const event = -Math.log(Math.max(r(), 1e-9)) / rate;
      const cens = r() * 130;
      return {
        t: Math.round(Math.min(event, cens) * 10) / 10,
        d: event <= cens,
      };
    }).sort((a, b) => a.t - b.t);
    let atRisk = pts.length;
    let s0 = 1;
    time.push(0);
    surv.push(1);
    lower.push(1);
    upper.push(1);
    group.push(g);
    for (const p of pts) {
      if (p.d) {
        s0 *= 1 - 1 / atRisk;
        time.push(p.t);
        surv.push(s0);
        lower.push(Math.max(0, s0 - 0.05));
        upper.push(Math.min(1, s0 + 0.05));
        group.push(g);
      } else {
        censorTime.push(p.t);
        censorSurv.push(s0);
        censorGroup.push(g);
      }
      atRisk -= 1;
    }
  });
  return {
    columns: { time, surv, lower, upper, group },
    meta: { groups, censorTime, censorSurv, censorGroup },
  };
}

describe("KM with 20 strata of 500 patients", () => {
  it("keeps the curves through new padding, without reading the survival again", () => {
    let reads = 0;
    const data = kmCohort();
    const counted: PlotomicsData = {
      ...data,
      columns: new Proxy(data.columns, {
        get(target, key, receiver) {
          if (key === "surv") reads += 1;
          return Reflect.get(target, key, receiver);
        },
      }),
    };
    const el = container(800, 600);
    const plot = createKm(el, {
      data: counted,
      options: { theme: { categorical: PALETTE } },
    });
    instances.push(plot as PlotomicsInstance<unknown>);
    expect(reads).toBeGreaterThan(0);
    const shown = canvasHash(el);
    reads = 0;
    plot.setOptions({ theme: { categorical: PALETTE, padding: 24 } });
    expect(reads).toBe(0);
    // The curves moved with the plot box.
    expect(canvasHash(el)).not.toBe(shown);
    plot.setOptions({ theme: { categorical: PALETTE, padding: 10 } });
    expect(reads).toBe(0);
    expect(canvasHash(el)).toBe(shown);
  });
});
