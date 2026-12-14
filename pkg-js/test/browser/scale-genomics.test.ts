import { afterEach, describe, expect, it } from "vitest";
import { igvDemoOptions } from "../../dev/demo-data.js";
import { type IgvOptions, createIgv } from "../../src/components/igv.js";
import { createLollipop } from "../../src/components/lollipop.js";
import type { PlotomicsInstance } from "../../src/core/index.js";

// The lollipop and IGV components at the size of a real cohort: the
// lollipop with 2,000 variants on a protein of 3,000 residues, and IGV
// with 12 tracks. The checks read what is drawn, not how long it takes.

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

    // First draw: labels above the plot, counts in the larger heads.
    const first = rotated(el);
    expect(first.length).toBeGreaterThan(10);
    expect(first.length).toBeLessThan(300);
    expect(headCounts(el).length).toBeGreaterThan(10);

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

    // Both exports carry the labels and counts.
    const svg = plot.exportSVG?.() ?? "";
    expect(svg).toContain("<svg");
    expect(svg).toContain('transform="rotate(-60');
    expect(svg).toContain('font-weight="600"');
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
