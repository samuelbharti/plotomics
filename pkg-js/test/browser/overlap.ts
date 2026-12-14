// Shared checks of the texts a plot draws: whether any two overlap, any
// leaves the element or crosses an axis line, and which are cut with an
// ellipsis. Boxes are in px of the element, turned as the text is.

export interface Pt {
  x: number;
  y: number;
}

export interface Circle {
  x: number;
  y: number;
  r: number;
}

export interface Shape {
  name: string;
  quad: Pt[];
}

/**
 * The box of a text in px of the element `origin` is the box of, turned
 * as the text is, trimmed to one em across its line as the text size
 * tests measure it.
 */
export function textQuad(t: SVGTextElement, origin: DOMRect): Pt[] {
  const b = t.getBBox();
  const trim = 0.18 * Number(t.getAttribute("font-size") ?? 0);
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

export function boxQuad(x0: number, y0: number, x1: number, y1: number): Pt[] {
  return [
    { x: x0, y: y0 },
    { x: x1, y: y0 },
    { x: x1, y: y1 },
    { x: x0, y: y1 },
  ];
}

/** Whether two convex quads overlap, by the separating axis test. */
export function quadsOverlap(a: Pt[], b: Pt[]): boolean {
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
export function circleOverQuad(c: Circle, q: Pt[]): boolean {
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

export function inBox(q: Pt[], x0: number, y0: number, x1: number, y1: number) {
  return q.every(
    (p) =>
      p.x >= x0 - 0.5 && p.x <= x1 + 0.5 && p.y >= y0 - 0.5 && p.y <= y1 + 0.5,
  );
}

/** Whether `n` or a parent up to `root` is hidden or drawn clear. */
function hidden(n: Element, root: Element): boolean {
  for (let e: Element | null = n; e && e !== root; e = e.parentElement) {
    const s = getComputedStyle(e);
    if (s.display === "none" || s.visibility === "hidden") return true;
    if (Number(s.opacity) === 0) return true;
  }
  return false;
}

/** The SVG texts of `el` a reader sees: with letters, drawn, in a colour. */
export function shownTexts(el: HTMLElement): SVGTextElement[] {
  return (Array.from(el.querySelectorAll("svg text")) as SVGTextElement[])
    .filter((t) => (t.textContent ?? "").trim() !== "")
    .filter((t) => !t.closest("defs, clipPath, mask, pattern"))
    .filter((t) => {
      const fill = t.getAttribute("fill") ?? getComputedStyle(t).fill;
      return fill !== "none" && fill !== "transparent";
    })
    .filter((t) => !hidden(t, el))
    .filter((t) => {
      const b = t.getBBox();
      return b.width > 0 && b.height > 0;
    });
}

/** The axis lines of `el`: lines in the axis colour, as thin boxes. */
export function axisLines(el: HTMLElement, axis: string): Shape[] {
  const origin = el.getBoundingClientRect();
  const out: Shape[] = [];
  for (const l of Array.from(el.querySelectorAll("svg line"))) {
    if ((l.getAttribute("stroke") ?? "").toLowerCase() !== axis.toLowerCase()) {
      continue;
    }
    if (hidden(l, el)) continue;
    const r = l.getBoundingClientRect();
    const half = Number(l.getAttribute("stroke-width") ?? 1) / 2;
    const x0 = r.left - origin.left;
    const y0 = r.top - origin.top;
    out.push({
      name: "an axis line",
      quad: boxQuad(
        x0 - (r.width < 1 ? half : 0),
        y0 - (r.height < 1 ? half : 0),
        x0 + Math.max(r.width, half),
        y0 + Math.max(r.height, half),
      ),
    });
  }
  return out;
}

export interface TextReport {
  /** Pairs of texts that overlap. */
  overlaps: string[];
  /** Texts that reach past the element. */
  outside: string[];
  /** Texts that cross an axis line. */
  onAxis: string[];
  /** Texts cut with an ellipsis. */
  cut: string[];
}

/**
 * The texts of `el` that overlap, leave the element, cross an axis line
 * drawn in `axis`, or are cut. `skip` leaves out texts a plot draws over
 * a mark on purpose, such as a count in a head.
 */
export function checkTexts(
  el: HTMLElement,
  axis: string,
  skip: (t: SVGTextElement) => boolean = () => false,
): TextReport {
  const origin = el.getBoundingClientRect();
  const w = el.clientWidth;
  const h = el.clientHeight;
  const texts: Shape[] = shownTexts(el)
    .filter((t) => !skip(t))
    .map((t) => ({ name: `"${t.textContent}"`, quad: textQuad(t, origin) }));
  const axes = axisLines(el, axis);
  const report: TextReport = { overlaps: [], outside: [], onAxis: [], cut: [] };
  for (let i = 0; i < texts.length; i += 1) {
    const t = texts[i] as Shape;
    if (t.name.includes("…")) report.cut.push(t.name);
    if (!inBox(t.quad, 0, 0, w, h)) report.outside.push(t.name);
    for (let j = i + 1; j < texts.length; j += 1) {
      const u = texts[j] as Shape;
      if (quadsOverlap(t.quad, u.quad)) {
        report.overlaps.push(`${t.name} over ${u.name}`);
      }
    }
    for (const a of axes) {
      if (quadsOverlap(t.quad, a.quad)) {
        report.onAxis.push(t.name);
        break;
      }
    }
  }
  return report;
}
