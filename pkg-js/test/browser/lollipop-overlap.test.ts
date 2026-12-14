/**
 * No two marks of a lollipop lie over each other: no head over another
 * head, the domain band or an axis line, and no text over a head, another
 * text, the band or an axis line. A domain name may sit in its own
 * domain. On the DNMT3A variants of TCGA LAML, on five more genes of
 * that study, and on a protein of 1,200 residues with about 2,000
 * variants, at text sizes from 12 to 20 px.
 */
import { afterEach, describe, expect, it } from "vitest";
import {
  type LollipopInstance,
  type LollipopOptions,
  createLollipop,
} from "../../src/components/lollipop.js";
import { defaultTheme } from "../../src/core/index.js";
import { LAML_GENES, lamlLollipop, tp53Like } from "./lollipop-data.js";

interface Pt {
  x: number;
  y: number;
}
interface Circle {
  x: number;
  y: number;
  r: number;
}
interface Shape {
  name: string;
  quad: Pt[];
}

let instances: LollipopInstance[] = [];
afterEach(() => {
  for (const i of instances) i.destroy();
  instances = [];
  document.body.replaceChildren();
});

function container(width: number, height: number): HTMLElement {
  const el = document.createElement("div");
  el.style.cssText = `width:${width}px;height:${height}px;`;
  document.body.appendChild(el);
  return el;
}

/**
 * The box of a text in px of the element, turned as the text is, trimmed
 * to one em across its line as the text size tests measure it.
 */
function textQuad(t: SVGTextElement, origin: DOMRect): Pt[] {
  const b = t.getBBox();
  const trim = 0.18 * Number(t.getAttribute("font-size"));
  const m = t.getScreenCTM() as DOMMatrix;
  return [
    [b.x, b.y + trim],
    [b.x + b.width, b.y + trim],
    [b.x + b.width, b.y + b.height - trim],
    [b.x, b.y + b.height - trim],
  ].map(([x, y]) => {
    const p = new DOMPoint(x, y).matrixTransform(m);
    return { x: p.x - origin.left, y: p.y - origin.top };
  });
}

function boxQuad(x0: number, y0: number, x1: number, y1: number): Pt[] {
  return [
    { x: x0, y: y0 },
    { x: x1, y: y0 },
    { x: x1, y: y1 },
    { x: x0, y: y1 },
  ];
}

/** Whether two convex quads overlap, by the separating axis test. */
function quadsOverlap(a: Pt[], b: Pt[]): boolean {
  for (const q of [a, b]) {
    for (let i = 0; i < q.length; i += 1) {
      const p0 = q[i] as Pt;
      const p1 = q[(i + 1) % q.length] as Pt;
      const nx = p1.y - p0.y;
      const ny = p0.x - p1.x;
      const span = (r: Pt[]) => {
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

/** Whether a circle and a convex quad overlap. */
function circleOverQuad(c: Circle, q: Pt[]): boolean {
  const sides: number[] = [];
  for (let i = 0; i < q.length; i += 1) {
    const a = q[i] as Pt;
    const b = q[(i + 1) % q.length] as Pt;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy || 1;
    const t = Math.max(
      0,
      Math.min(1, ((c.x - a.x) * dx + (c.y - a.y) * dy) / len2),
    );
    // An edge nearer the centre than the radius.
    if (Math.hypot(a.x + t * dx - c.x, a.y + t * dy - c.y) < c.r - 0.01) {
      return true;
    }
    sides.push(dx * (c.y - a.y) - dy * (c.x - a.x));
  }
  // Or the centre inside the quad: on one side of every edge.
  return sides.every((v) => v > 0) || sides.every((v) => v < 0);
}

function inBox(q: Pt[], x0: number, y0: number, x1: number, y1: number) {
  return q.every(
    (p) =>
      p.x >= x0 - 0.5 && p.x <= x1 + 0.5 && p.y >= y0 - 0.5 && p.y <= y1 + 0.5,
  );
}

/**
 * Every pair of marks of `plot` that overlap, as text for the failure
 * message; empty when none do.
 */
function overlaps(el: HTMLElement, plot: LollipopInstance): string[] {
  const found: string[] = [];
  const origin = el.getBoundingClientRect();
  const { heads, band, domains } = plot.marks();
  const w = el.clientWidth;
  const h = el.clientHeight;

  // Two heads.
  const byX = [...heads].sort((a, b) => a.x - b.x);
  const rMax = Math.max(0, ...heads.map((c) => c.r));
  for (let i = 0; i < byX.length; i += 1) {
    const a = byX[i] as (typeof heads)[number];
    for (let j = i + 1; j < byX.length; j += 1) {
      const b = byX[j] as (typeof heads)[number];
      if (b.x - a.x > a.r + rMax) break;
      if (Math.hypot(a.x - b.x, a.y - b.y) < a.r + b.r - 0.01) {
        found.push(`head ${a.index} over head ${b.index}`);
      }
    }
  }
  // A head and the band, with room between them.
  if (band) {
    for (const c of heads) {
      if (c.y + c.r > band.y0 - 2) found.push(`head ${c.index} on the band`);
    }
  }

  // The texts, less the counts written in the heads.
  const texts: Shape[] = [];
  for (const t of Array.from(el.querySelectorAll("svg text"))) {
    const s = t.textContent ?? "";
    if (!s) continue;
    const quad = textQuad(t as SVGTextElement, origin);
    const cx = quad.reduce((v, p) => v + p.x, 0) / 4;
    const cy = quad.reduce((v, p) => v + p.y, 0) / 4;
    if (
      t.hasAttribute("font-weight") &&
      heads.some((c) => Math.hypot(c.x - cx, c.y - cy) < c.r)
    ) {
      continue;
    }
    texts.push({ name: `"${s}"`, quad });
  }
  // The axis lines and ticks, as boxes as wide as their strokes.
  const axes: Shape[] = [];
  for (const l of Array.from(el.querySelectorAll("svg line"))) {
    if ((l.getAttribute("stroke") ?? "").toLowerCase() !== defaultTheme.axis) {
      continue;
    }
    const r = l.getBoundingClientRect();
    const half = Number(l.getAttribute("stroke-width") ?? 1) / 2;
    const x0 = r.left - origin.left;
    const y0 = r.top - origin.top;
    axes.push({
      name: "an axis line",
      quad: boxQuad(
        x0 - (r.width < 1 ? half : 0),
        y0 - (r.height < 1 ? half : 0),
        x0 + Math.max(r.width, half),
        y0 + Math.max(r.height, half),
      ),
    });
  }
  for (const c of heads) {
    for (const a of axes) {
      if (circleOverQuad(c, a.quad))
        found.push(`head ${c.index} over ${a.name}`);
    }
  }

  for (let i = 0; i < texts.length; i += 1) {
    const t = texts[i] as Shape;
    if (!inBox(t.quad, 0, 0, w, h)) found.push(`${t.name} out of view`);
    for (const c of heads) {
      if (circleOverQuad(c, t.quad)) {
        found.push(`${t.name} over head ${c.index}`);
      }
    }
    for (let j = i + 1; j < texts.length; j += 1) {
      const u = texts[j] as Shape;
      if (quadsOverlap(t.quad, u.quad)) found.push(`${t.name} over ${u.name}`);
    }
    for (const a of axes) {
      if (quadsOverlap(t.quad, a.quad)) found.push(`${t.name} over ${a.name}`);
    }
    if (!band) continue;
    // A name in its domain is where it belongs; any other text keeps off
    // the band.
    const own = domains.some((d) => inBox(t.quad, d.x0, d.y0, d.x1, d.y1));
    if (
      !own &&
      quadsOverlap(t.quad, boxQuad(band.x0, band.y0, band.x1, band.y1))
    ) {
      found.push(`${t.name} over the domain band`);
    }
  }
  return found;
}

const TITLES = {
  title: "DNMT3A mutations along the protein",
  subtitle: "TCGA LAML, 51 variants on NM_022552 (912 aa)",
};

function draw(
  width: number,
  height: number,
  data: unknown,
  options: Partial<LollipopOptions>,
): { el: HTMLElement; plot: LollipopInstance } {
  const el = container(width, height);
  const plot = createLollipop(el, { data: data as never, options });
  instances.push(plot);
  return { el, plot };
}

/**
 * The text of each draw: 12, 14 and 20 px and any `more` sizes in the
 * default font, and 14 px in Verdana, whose digits are about as wide as
 * those of the default font on Linux.
 */
function texts(...more: number[]): { fontSize: number; fontFamily?: string }[] {
  return [
    ...[12, 14, ...more, 20].map((fontSize) => ({ fontSize })),
    { fontSize: 14, fontFamily: "Verdana" },
  ];
}
const named = (t: { fontSize: number; fontFamily?: string }) =>
  `font ${t.fontSize}${t.fontFamily ? ` ${t.fontFamily}` : ""}`;

/** The counts written in the heads: centred, in a weight of their own. */
function headCounts(el: HTMLElement): SVGTextElement[] {
  return (
    Array.from(el.querySelectorAll("svg text")) as SVGTextElement[]
  ).filter(
    (t) =>
      t.getAttribute("text-anchor") === "middle" &&
      t.hasAttribute("font-weight"),
  );
}

describe("lollipop marks clear of each other", () => {
  it("draws the DNMT3A variants of TCGA LAML with no overlap, at each size and text size", () => {
    for (const labelLayout of ["above", "beside"] as const) {
      for (const [w, h] of [
        [900, 440],
        [600, 320],
        [400, 300],
      ] as const) {
        for (const theme of texts(16)) {
          const where = `${w} x ${h}, ${named(theme)}, ${labelLayout}`;
          const { el, plot } = draw(w, h, lamlLollipop("DNMT3A"), {
            ...TITLES,
            labelLayout,
            theme,
          });
          expect(plot.marks().heads.length, where).toBeGreaterThan(0);
          expect(overlaps(el, plot), where).toEqual([]);
          plot.destroy();
          el.remove();
        }
      }
    }
  });

  it("gives every DNMT3A variant a head and every domain its whole name at 900 x 440", () => {
    // Before the fix the heads of R882H and R882C lay over each other, and
    // "ADDz Dnmt3a" and "AdoMet MTases" were cut.
    const names = ["Dnmt3b related", "ADDz Dnmt3a", "Dcm", "AdoMet MTases"];
    const rows = lamlLollipop("DNMT3A").columns.position.length;
    for (const theme of texts(16)) {
      const where = named(theme);
      const { el, plot } = draw(900, 440, lamlLollipop("DNMT3A"), {
        ...TITLES,
        theme,
      });
      const marks = plot.marks();
      expect(marks.heads.length, where).toBe(rows);
      expect(marks.bare, where).toEqual([]);
      const shown = Array.from(el.querySelectorAll("svg text")).map(
        (t) => t.textContent,
      );
      for (const n of names) expect(shown, where).toContain(n);
      // R882H, with 19 samples, and R882C, with 7, show their counts.
      const counts = headCounts(el).map((t) => t.textContent);
      expect(counts, where).toContain("19");
      expect(counts, where).toContain("7");
      plot.destroy();
      el.remove();
    }
  });

  it("draws six genes of TCGA LAML with no overlap", () => {
    expect(LAML_GENES).toHaveLength(6);
    for (const gene of LAML_GENES) {
      for (const labelLayout of ["above", "beside"] as const) {
        for (const [w, h] of [
          [900, 440],
          [600, 320],
        ] as const) {
          for (const theme of texts()) {
            const where = `${gene}, ${w} x ${h}, ${named(theme)}, ${labelLayout}`;
            const { el, plot } = draw(w, h, lamlLollipop(gene), {
              labelLayout,
              theme,
            });
            expect(overlaps(el, plot), where).toEqual([]);
            plot.destroy();
            el.remove();
          }
        }
      }
    }
  });

  it("draws about 2,000 variants of one protein with no overlap, and a head for each hotspot", () => {
    const data = tp53Like();
    const { position, count } = data.columns;
    expect(position.length).toBeGreaterThan(1900);
    // The variant with the largest count at each of the eight hotspots.
    const hotspots = [525, 744, 819, 735, 747, 660, 846, 714].map((p) => {
      let best = -1;
      position.forEach((q, i) => {
        if (
          q === p &&
          (best < 0 || (count[i] as number) > (count[best] as number))
        ) {
          best = i;
        }
      });
      return best;
    });
    for (const [w, h] of [
      [1100, 480],
      [700, 440],
    ] as const) {
      for (const theme of texts()) {
        const where = `${w} x ${h}, ${named(theme)}`;
        const { el, plot } = draw(w, h, data, { theme });
        expect(overlaps(el, plot), where).toEqual([]);
        const marks = plot.marks();
        const headed = new Set(marks.heads.map((c) => c.index));
        for (const i of hotspots) {
          expect(headed.has(i), `${where}: ${data.columns.label[i]}`).toBe(
            true,
          );
        }
        // The head of each hotspot holds its count; in the smaller plot,
        // where the heads crowd, the head of the top one.
        const box = el.getBoundingClientRect();
        const centres = headCounts(el).map((t) => {
          const r = t.getBoundingClientRect();
          return {
            x: (r.left + r.right) / 2 - box.left,
            y: (r.top + r.bottom) / 2 - box.top,
          };
        });
        for (const i of w === 1100 ? hotspots : hotspots.slice(0, 1)) {
          const head = marks.heads.find((c) => c.index === i);
          if (!head) continue;
          expect(
            centres.some((c) => Math.hypot(c.x - head.x, c.y - head.y) < 2),
            `${where}: count of ${data.columns.label[i]}`,
          ).toBe(true);
        }
        // Every variant is drawn, with a head or as a stem in its colour.
        expect(marks.heads.length + marks.bare.length, where).toBe(
          position.length,
        );
        plot.destroy();
        el.remove();
      }
    }
  });
});
