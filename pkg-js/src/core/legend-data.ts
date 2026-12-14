/**
 * Group names drawn on the plot, each at the centre of its group's marks,
 * in place of a legend beside the plot: the "data" legend position of the
 * embedding and the spatial map, as scanpy's `legend_loc = "on data"`.
 */
import { addHalo } from "./halo.js";
import { FADED_OPACITY, type LegendPosition } from "./legend.js";
import type { PlotomicsTheme } from "./theme.js";

const SVG_NS = "http://www.w3.org/2000/svg";

/**
 * Where a categorical legend goes: beside the plot ("right", "top",
 * "bottom"), nowhere ("none"), or "data", each group's name on the plot at
 * the centre of its marks.
 */
export type DataLegendPosition = LegendPosition | "data";

/**
 * The share of all points a group needs for its name on the plot: a group
 * of fewer points gets none, so a few stray points carry no label.
 */
export const DATA_LABEL_MIN_SHARE = 0.002;

/** The centre of the points of one group, from {@link groupCentres}. */
export interface GroupCentre {
  /** The group's code. */
  group: number;
  /** How many of its points have a finite x and y. */
  count: number;
  /** The median of the x of those points. */
  x: number;
  /** The median of their y. */
  y: number;
}

/**
 * The k-th smallest value of `a` from `lo` to `hi`, both included, which
 * moves the values of that span: those before index k end up no greater
 * and those after it no smaller.
 */
function select(a: Float64Array, lo: number, hi: number, k: number): number {
  while (hi > lo) {
    const pivot = a[(lo + hi) >> 1] as number;
    let i = lo;
    let j = hi;
    while (i <= j) {
      while ((a[i] as number) < pivot) i += 1;
      while ((a[j] as number) > pivot) j -= 1;
      if (i <= j) {
        const t = a[i] as number;
        a[i] = a[j] as number;
        a[j] = t;
        i += 1;
        j -= 1;
      }
    }
    if (k <= j) hi = j;
    else if (k >= i) lo = i;
    else break;
  }
  return a[k] as number;
}

/** The median of `a` from `lo` to `hi`, both included; moves the values. */
function median(a: Float64Array, lo: number, hi: number): number {
  const n = hi - lo + 1;
  const mid = lo + (n >> 1);
  const upper = select(a, lo, hi, mid);
  if (n % 2 === 1) return upper;
  // The values before mid are no greater than it: the largest of them is
  // the lower middle value.
  let lower = a[lo] as number;
  for (let i = lo + 1; i < mid; i += 1) {
    if ((a[i] as number) > lower) lower = a[i] as number;
  }
  return (lower + upper) / 2;
}

/**
 * The centre of each group of points: the median of its x and the median
 * of its y, so a few points far off do not pull it. `codes[i]` is the group
 * of point i, from 0 to `groups - 1`; a point of any other code, or with a
 * coordinate that is not finite, counts for no group. Groups with no point
 * are left out.
 *
 * One pass sorts the points into their groups and a selection finds each
 * median, so the time grows in step with the number of points: about
 * 20 ms for 500,000 points in 40 groups in a desktop browser.
 */
export function groupCentres(
  x: ArrayLike<number>,
  y: ArrayLike<number>,
  codes: ArrayLike<number>,
  groups: number,
): GroupCentre[] {
  const n = Math.min(x.length, y.length, codes.length);
  const k = Math.max(0, Math.floor(groups));
  const count = new Int32Array(k + 1);
  const keep = (i: number) => {
    const c = codes[i] as number;
    return (
      c >= 0 &&
      c < k &&
      Number.isInteger(c) &&
      Number.isFinite(x[i] as number) &&
      Number.isFinite(y[i] as number)
    );
  };
  for (let i = 0; i < n; i += 1) {
    if (!keep(i)) continue;
    const c = (codes[i] as number) + 1;
    count[c] = (count[c] as number) + 1;
  }
  // Where each group's points start, once sorted into groups.
  const start = new Int32Array(k + 1);
  for (let c = 0; c < k; c += 1) {
    start[c + 1] = (start[c] as number) + (count[c + 1] as number);
  }
  const total = start[k] as number;
  const xs = new Float64Array(total);
  const ys = new Float64Array(total);
  const next = start.slice(0, k);
  for (let i = 0; i < n; i += 1) {
    if (!keep(i)) continue;
    const c = codes[i] as number;
    const at = next[c] as number;
    xs[at] = x[i] as number;
    ys[at] = y[i] as number;
    next[c] = at + 1;
  }
  const out: GroupCentre[] = [];
  for (let c = 0; c < k; c += 1) {
    const lo = start[c] as number;
    const m = count[c + 1] as number;
    if (m === 0) continue;
    out.push({
      group: c,
      count: m,
      x: median(xs, lo, lo + m - 1),
      y: median(ys, lo, lo + m - 1),
    });
  }
  return out;
}

/** A group name to place on the plot, from {@link placeDataLabels}. */
export interface DataLabel {
  /** The group the name stands for, as the legend keys it. */
  key: string;
  /** The text shown. */
  text: string;
  /** The centre of the group, in px. */
  x: number;
  y: number;
  /** How many points the group has: larger groups are placed first. */
  weight: number;
}

/** A group name where {@link placeDataLabels} put it. */
export interface PlacedLabel {
  key: string;
  text: string;
  /** The middle of the text, in px. */
  x: number;
  /** The baseline of the text, in px. */
  y: number;
  /** The width of the text, in px. */
  width: number;
}

/** A rectangle in px, by its edges. */
export interface LabelArea {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Room kept around a label's text, in px: about the width of its halo. */
const LABEL_GAP = 2;

/**
 * Places, as shares of a label's width and height, tried in turn: its
 * centre first, then up and down by a line or two, then a little left and
 * right.
 */
const MOVES: readonly (readonly [number, number])[] = [
  [0, 0],
  [0, -1],
  [0, 1],
  [0, -2],
  [0, 2],
  [-0.55, 0],
  [0.55, 0],
  [-0.55, -1],
  [0.55, -1],
  [-0.55, 1],
  [0.55, 1],
];

/**
 * Place group names on the plot so that no two overlap. The groups go in
 * order of their weight, the largest first, each centred on its centre
 * when that place is free. A name that would overlap one placed before it
 * moves up or down by a line or two, or a little to one side, to the
 * first free place; a name with no free place is left out. So where two
 * names would meet, the smaller group's name moves or goes. A name keeps
 * inside `area`, and a group whose centre is outside it gets none.
 *
 * `size` is the text size in px and `measure` gives the width of a text.
 */
export function placeDataLabels(
  labels: readonly DataLabel[],
  area: LabelArea,
  size: number,
  measure: (text: string) => number,
): PlacedLabel[] {
  const order = labels
    .map((l, i) => ({ l, i }))
    .filter(
      ({ l }) =>
        l.text !== "" &&
        l.x >= area.left &&
        l.x <= area.right &&
        l.y >= area.top &&
        l.y <= area.bottom,
    )
    .sort((a, b) => b.l.weight - a.l.weight || a.i - b.i);
  const h = Math.ceil(size * 1.2) + 2 * LABEL_GAP;
  const taken: LabelArea[] = [];
  const out: PlacedLabel[] = [];
  const clear = (b: LabelArea) =>
    taken.every(
      (t) =>
        b.right <= t.left ||
        b.left >= t.right ||
        b.bottom <= t.top ||
        b.top >= t.bottom,
    );
  for (const { l } of order) {
    const width = measure(l.text);
    const w = width + 2 * LABEL_GAP;
    if (w > area.right - area.left || h > area.bottom - area.top) continue;
    for (const [mx, my] of MOVES) {
      let left = l.x + mx * w - w / 2;
      let top = l.y + my * h - h / 2;
      left = Math.min(Math.max(left, area.left), area.right - w);
      top = Math.min(Math.max(top, area.top), area.bottom - h);
      const box = { left, top, right: left + w, bottom: top + h };
      if (!clear(box)) continue;
      taken.push(box);
      out.push({
        key: l.key,
        text: l.text,
        x: left + w / 2,
        y: top + h / 2 + 0.35 * size,
        width,
      });
      break;
    }
  }
  return out;
}

/** The marker of a group name on the plot in the DOM. */
const KEY_ATTR = "data-label-key";

/** Group names drawn by {@link drawDataLabels}. */
export interface DataLabelHandle {
  /** The group that holds the names. */
  readonly element: SVGGElement;
  /** Fade every name but that of `key` to {@link FADED_OPACITY}; null for none. */
  setActive(key: string | null): void;
}

/**
 * Draw group names placed by {@link placeDataLabels} into `parent`, an SVG
 * element over the plot: semibold, in the theme's foreground colour, with
 * a halo in its background colour (see {@link addHalo}) so each reads over
 * the points. They take no pointer events, so a pan or a zoom that starts
 * over a name still reaches the plot.
 */
export function drawDataLabels(
  parent: Element,
  placed: readonly PlacedLabel[],
  size: number,
  theme: Pick<PlotomicsTheme, "fontFamily" | "foreground" | "background">,
  active: string | null = null,
): DataLabelHandle {
  const doc = parent.ownerDocument;
  const g = doc.createElementNS(SVG_NS, "g") as SVGGElement;
  g.setAttribute("pointer-events", "none");
  const texts: SVGTextElement[] = [];
  for (const p of placed) {
    const t = doc.createElementNS(SVG_NS, "text") as SVGTextElement;
    t.setAttribute("x", String(p.x));
    t.setAttribute("y", String(p.y));
    t.setAttribute("text-anchor", "middle");
    t.setAttribute("font-family", theme.fontFamily);
    t.setAttribute("font-size", String(size));
    t.setAttribute("font-weight", "600");
    t.setAttribute("fill", theme.foreground);
    t.setAttribute(KEY_ATTR, p.key);
    addHalo(t, theme.background);
    t.textContent = p.text;
    texts.push(t);
    g.appendChild(t);
  }
  const setActive = (key: string | null) => {
    for (const t of texts) {
      if (key === null || t.getAttribute(KEY_ATTR) === key) {
        t.removeAttribute("opacity");
      } else {
        t.setAttribute("opacity", String(FADED_OPACITY));
      }
    }
  };
  setActive(active);
  parent.appendChild(g);
  return { element: g, setActive };
}
