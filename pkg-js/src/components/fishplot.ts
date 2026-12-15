/**
 * Fishplot: the clones of a tumour over time points, as nested shapes.
 *
 * Each clone is a shape whose height at a time point is its cell fraction:
 * the share of the cells that carry its mutations, the cells of its
 * descendants included. A clone sits inside its parent, so the shapes nest
 * as the clones descend from each other, and the children of a clone
 * spread over its height with an equal share of its own cells between
 * them. Between time points the heights change along a smooth curve
 * ("spline") or a straight line ("polygon"). The clones of the first time
 * point come in from a point before it, the founding clone first and each
 * level of descendants a little later; a clone that comes in later grows
 * from a point at the time point before.
 *
 * Beside the shapes, a clone tree shows which clone descends from which,
 * the founding clone at the top, and a legend names the clones. A clone
 * can carry a short text, such as the genes of its driver mutations, shown
 * after its id in the tree where it has room and in the tooltip. Hovering a
 * clone in the shapes or the tree picks out the clone and its descendants
 * in both and in the legend, and the tooltip gives the clone's fraction at
 * each time point. Hovering a legend entry does the same. A click keeps the
 * clone picked out until a second click on it or a click on empty space.
 *
 * The shapes are drawn on a canvas; the time marks, the tree and the
 * legend are an SVG overlay.
 *
 * ## Data
 * - `columns.clone`     `string[]`  clone ids, one per clone (required)
 * - `columns.parent`    `string[]`  the id of each clone's parent; null or
 *   "" for the founding clone, of which there is one
 * - `columns.fraction`  `number[]`  the cell fraction of each clone at each
 *   time point, in percent from 0 to 100: clone by clone, one value per
 *   time point (required). A child holds no more than its parent, and the
 *   children of a clone add up to no more than it; where they add up to
 *   more, the drawing scales them down to fit, with a warning
 * - `columns.color`     `string[]`  optional colour per clone; the theme's
 *   categorical palette by default
 * - `columns.annotation` `string[]` optional text per clone, such as the
 *   genes of its driver mutations; null or "" for none. The tree shows it
 *   after the id of the clone, cut short with an ellipsis where the room
 *   ends, and the tooltip shows all of it
 * - `meta.times`        `string[]`  the label of each time point (required)
 * - `meta.timeValues`   `number[]`  optional numeric times, increasing,
 *   that place the time points; evenly spaced without them
 */
import {
  FADED_OPACITY,
  type LegendBox,
  type LegendHandle,
  type LegendPosition,
  type PlotomicsData,
  type PlotomicsFactory,
  type PlotomicsInstance,
  type PlotomicsTheme,
  type TextSizes,
  type Tooltip,
  axisStyle,
  categoricalColors,
  compositePNG,
  createEmphasis,
  createPlotBox,
  createTooltip,
  dpr,
  drawLegend,
  fitText,
  formatValue,
  fromLegend,
  layoutLegend,
  measure,
  padSVG,
  releaseContainer,
  resolveTheme,
  serializeSVG,
  textSizes,
  textWidth as measureText,
} from "../core/index.js";
import { guardDestroy } from "../core/dom.js";
import { hideUnreadableColours, setCanvasColour } from "../core/paint.js";
import { type TitleOptions, withTitles } from "../core/titles.js";

/** How the heights change between time points. */
export type FishShape = "spline" | "polygon";

export interface FishplotOptions extends TitleOptions {
  /** Draw the clone tree beside the shapes. */
  showTree: boolean;
  /**
   * "spline" changes the heights along a smooth curve between time points,
   * flat at each time point; "polygon" along straight lines.
   */
  shape: FishShape;
  /**
   * The room before the first time point, where the clones of that time
   * point come in, as a share of the span from the first time point to the
   * last (of one step with a single time point). 0 starts them at full
   * height at the left edge.
   */
  padLeft: number;
  /**
   * Where the legend of the clones goes: "right", above the tree; "top" or
   * "bottom", in rows; or "none".
   */
  legendPosition: LegendPosition;
  /** The title of the legend; empty for none. */
  legendTitle: string;
  /** The title over the clone tree; empty for none. */
  treeTitle: string;
  /** A title under the time point labels; empty for none. */
  timeLabel: string;
  theme: Partial<PlotomicsTheme>;
}

export const defaultFishplotOptions: FishplotOptions = {
  showTree: true,
  shape: "spline",
  padLeft: 0.25,
  legendPosition: "right",
  legendTitle: "clone",
  treeTitle: "clone tree",
  timeLabel: "",
  theme: {},
};

const SVG_NS = "http://www.w3.org/2000/svg";
/** Room a line of text takes above and below its baseline, as a share of its size. */
const ASCENT = 1.08;
const DESCENT = 0.26;
/** Space between the shapes and the column of the legend and tree, in px. */
const COLUMN_GAP = 16;
/** Space between the legend and the tree in that column, in px. */
const STACK_GAP = 14;
/** Space between a legend in a row and the shapes, in px. */
const ROW_GAP = 10;
/** Space between the tree title and the tree, in px. */
const TITLE_GAP = 6;
/** The share of the width the legend may take on the right. */
const LEGEND_SHARE = 0.3;
/** The share of the width the tree takes, and its narrowest and widest, in px. */
const TREE_SHARE = 0.22;
/** The share of the width the tree takes when the clones carry annotations. */
const TREE_SHARE_NOTES = 0.28;
const TREE_MIN = 120;
const TREE_MAX = 280;
/** The share of the column height the legend may take above the tree. */
const LEGEND_OVER_TREE = 0.5;
/** The share of the height a legend in a row may take. */
const ROW_SHARE = 0.25;
/** The narrowest the shapes get before the tree is left out, in px. */
const MIN_FISH_WIDTH = 160;
/** Space between two columns of samples along the time axis, in px. */
const SAMPLE_STEP = 2;
/** Space between the id of a clone and its annotation in the tree, in px. */
const NOTE_GAP = 6;
/**
 * The most of the width of the tree that the room right of the nodes for
 * the annotations takes.
 */
const NOTE_SHARE = 0.5;
/** Space between a tree node and its label, in px. */
const NODE_LABEL_GAP = 4;
/** Space kept between a tree label and what is next to it, in px. */
const TREE_GAP = 3;
/** Space between the time point labels and the time title, in px. */
const TIME_TITLE_GAP = 4;
/** Space kept between two time point labels, in px. */
const TIME_LABEL_GAP = 8;
/** Width of the outline around each shape, in px. */
const OUTLINE = 0.75;
/** Sums that differ by less than this count as equal, in percent. */
const TOLERANCE = 1e-6;

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------

/** The clones of a fish plot, read and checked by {@link readClones}. */
export interface Clones {
  ids: string[];
  /** The row of each clone's parent; -1 for the founding clone. */
  parent: Int32Array;
  /** The rows of each clone's children, in the order of the rows. */
  children: number[][];
  /** The rows from the founding clone down, each parent before its children. */
  order: number[];
  /** The number of steps from the founding clone; 0 for it. */
  depth: Int32Array;
  maxDepth: number;
  /** The number of time points. */
  times: number;
  /** The cell fractions in percent as given, clone by clone, `times` per clone. */
  fraction: Float64Array;
}

/** The parent named in the data; null for none. */
function parentKey(p: unknown): string | null {
  if (p === null || p === undefined) return null;
  const s = String(p);
  return s === "" ? null : s;
}

/**
 * Read the clones of `data` and check them: the ids are unique, one clone
 * has no parent, every other names a clone of the data as its parent, and
 * every clone descends from the founding clone. Returns the clones, or
 * null with the problems found. The fractions are read as they are; see
 * {@link fitFractions} for the ones the drawing takes.
 */
export function readClones(data: PlotomicsData | undefined): {
  clones: Clones | null;
  problems: string[];
} {
  const problems: string[] = [];
  const raw = (data?.columns?.clone as ArrayLike<unknown> | undefined) ?? [];
  const ids = Array.from(raw, (v) => String(v ?? ""));
  const n = ids.length;
  const timesMeta = data?.meta?.times;
  const times = Array.isArray(timesMeta) ? timesMeta.length : 0;
  if (n === 0) return { clones: null, problems: ["no clones"] };
  if (times === 0) return { clones: null, problems: ["no time points"] };
  const given =
    (data?.columns?.fraction as ArrayLike<number> | undefined) ?? [];
  if (given.length !== n * times) {
    problems.push(
      `${given.length} fractions for ${n} clones at ${times} time points; ` +
        `${n * times} expected`,
    );
    return { clones: null, problems };
  }
  const row = new Map<string, number>();
  ids.forEach((id, i) => {
    if (row.has(id)) problems.push(`clone "${id}" is listed twice`);
    else row.set(id, i);
  });
  const parentsCol =
    (data?.columns?.parent as ArrayLike<unknown> | undefined) ?? [];
  const parent = new Int32Array(n).fill(-1);
  const roots: number[] = [];
  for (let i = 0; i < n; i += 1) {
    const key = parentKey(parentsCol[i]);
    if (key === null) {
      roots.push(i);
      continue;
    }
    const p = row.get(key);
    if (p === undefined) {
      problems.push(`the parent "${key}" of clone "${ids[i]}" is not a clone`);
    } else if (p === i) {
      problems.push(`clone "${ids[i]}" is its own parent`);
    } else parent[i] = p;
  }
  if (roots.length !== 1) {
    problems.push(
      roots.length === 0
        ? "no clone is the founding clone, a clone with no parent"
        : `${roots.length} clones have no parent; one founding clone expected`,
    );
  }
  if (problems.length) return { clones: null, problems };
  const children: number[][] = ids.map(() => []);
  for (let i = 0; i < n; i += 1) {
    const p = parent[i] as number;
    if (p >= 0) (children[p] as number[]).push(i);
  }
  const root = roots[0] as number;
  const depth = new Int32Array(n).fill(-1);
  const order: number[] = [];
  const stack = [root];
  depth[root] = 0;
  while (stack.length) {
    const i = stack.pop() as number;
    order.push(i);
    const kids = children[i] as number[];
    for (let k = kids.length - 1; k >= 0; k -= 1) {
      const c = kids[k] as number;
      depth[c] = (depth[i] as number) + 1;
      stack.push(c);
    }
  }
  if (order.length !== n) {
    const lost = ids.filter((_, i) => (depth[i] as number) < 0);
    problems.push(
      `clones ${lost.map((s) => `"${s}"`).join(", ")} do not descend from ` +
        "the founding clone",
    );
    return { clones: null, problems };
  }
  const fraction = Float64Array.from(given, (v) =>
    v === null || v === undefined ? Number.NaN : Number(v),
  );
  let maxDepth = 0;
  for (const d of depth) maxDepth = Math.max(maxDepth, d);
  return {
    clones: { ids, parent, children, order, depth, maxDepth, times, fraction },
    problems,
  };
}

/**
 * The problems of the fractions of `clones` as given: values that are not
 * numbers from 0 to 100, and children that add up to more than their
 * parent at a time point. Empty when the fractions draw as given.
 */
export function fractionProblems(
  clones: Clones,
  timeLabels: readonly string[] = [],
): string[] {
  const out: string[] = [];
  const { ids, times, order, children, fraction } = clones;
  const label = (t: number) => timeLabels[t] ?? `time point ${t + 1}`;
  for (let i = 0; i < ids.length; i += 1) {
    for (let t = 0; t < times; t += 1) {
      const v = fraction[i * times + t] as number;
      if (!(Number.isFinite(v) && v >= 0 && v <= 100 + TOLERANCE)) {
        out.push(
          `clone "${ids[i]}" at ${label(t)} is ${formatValue(v)}; ` +
            "fractions run from 0 to 100",
        );
      }
    }
  }
  for (const i of order) {
    const kids = children[i] as number[];
    if (!kids.length) continue;
    for (let t = 0; t < times; t += 1) {
      let sum = 0;
      for (const c of kids) {
        const v = fraction[c * times + t] as number;
        if (Number.isFinite(v)) sum += v;
      }
      const room = fraction[i * times + t] as number;
      if (Number.isFinite(room) && sum > room + TOLERANCE) {
        out.push(
          `at ${label(t)} the children of clone "${ids[i]}" add up to ` +
            `${formatValue(sum)}, more than its ${formatValue(room)}`,
        );
      }
    }
  }
  return out;
}

/**
 * The fractions to draw: each value clamped to 0 to 100 (a value that is
 * not a number counts as 0), and the children of each clone scaled down
 * together, where they add up to more than it, to fit inside it.
 */
export function fitFractions(clones: Clones): Float64Array {
  const { times, order, children } = clones;
  const f = Float64Array.from(clones.fraction, (v) =>
    Number.isFinite(v) ? Math.min(100, Math.max(0, v)) : 0,
  );
  for (let t = 0; t < times; t += 1) {
    // Each parent before its children, so a child scaled down here has its
    // own children fitted to it when the walk reaches it.
    for (const i of order) {
      const kids = children[i] as number[];
      if (!kids.length) continue;
      const room = f[i * times + t] as number;
      let sum = 0;
      for (const c of kids) sum += f[c * times + t] as number;
      if (sum <= room + TOLERANCE) continue;
      const k = sum > 0 ? room / sum : 0;
      for (const c of kids) f[c * times + t] = (f[c * times + t] as number) * k;
    }
  }
  return f;
}

/**
 * Where the time points go on the time axis: the numeric times when there
 * is one for each time point, finite and increasing, else 0, 1, 2 and on.
 */
export function timePositions(times: number, values?: unknown): number[] {
  if (values && typeof values === "object" && "length" in values) {
    const v = Array.from(values as ArrayLike<unknown>, (x) => Number(x));
    const ok =
      v.length === times &&
      v.every(
        (x, i) => Number.isFinite(x) && (i === 0 || x > (v[i - 1] as number)),
      );
    if (ok) return v;
  }
  return Array.from({ length: times }, (_, i) => i);
}

/** The time axis of a fish plot, in the units of the times. */
export interface FishDomain {
  /** Where each time point is. */
  at: number[];
  /** The left end, `padLeft` before the first time point. */
  start: number;
  /** The right end. */
  end: number;
  /** Where each clone present at the first time point comes in. */
  emerge: Float64Array;
}

/**
 * The time axis of `clones` with the time points at `at`, and where each
 * clone present at the first time point comes in: the founding clone at
 * the left end, and each level of descendants an equal step later, the
 * deepest a step before the first time point. The right end is the last
 * time point; with a single time point and no room before it, one step
 * past it.
 */
export function fishDomain(
  clones: Pick<Clones, "depth" | "maxDepth">,
  at: readonly number[],
  padLeft: number,
): FishDomain {
  const first = at[0] as number;
  const last = at[at.length - 1] as number;
  const span = last > first ? last - first : 1;
  const pad = Math.max(0, Number.isFinite(padLeft) ? padLeft : 0) * span;
  const start = first - pad;
  const end = last > first || pad > 0 ? last : first + span;
  const levels = clones.maxDepth + 1;
  const emerge = Float64Array.from(
    clones.depth,
    (d) => start + (pad * d) / levels,
  );
  return { at: [...at], start, end, emerge };
}

/** The weight of the later time point a share `u` of the way between two. */
function weight(u: number, shape: FishShape): number {
  const x = Math.min(1, Math.max(0, u));
  return shape === "polygon" ? x : x * x * (3 - 2 * x);
}

/**
 * The fraction of each clone at time `x`, into `out`. Between two time
 * points every clone moves from one value to the next with the same
 * weight, so a child stays inside its parent. Before the first time point
 * a clone grows from 0 where it comes in (see {@link fishDomain}); after
 * the last it keeps its last value.
 */
export function fractionsAt(
  fraction: ArrayLike<number>,
  times: number,
  domain: FishDomain,
  x: number,
  shape: FishShape,
  out: Float64Array,
): Float64Array {
  const n = out.length;
  const at = domain.at;
  const first = at[0] as number;
  if (x <= first || times === 1) {
    for (let i = 0; i < n; i += 1) {
      const v = fraction[i * times] as number;
      const from = domain.emerge[i] as number;
      const u = first > from ? (x - from) / (first - from) : x >= from ? 1 : 0;
      out[i] = v * weight(u, shape);
    }
    return out;
  }
  if (x >= (at[times - 1] as number)) {
    for (let i = 0; i < n; i += 1) {
      out[i] = fraction[i * times + times - 1] as number;
    }
    return out;
  }
  let lo = 0;
  let hi = times - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if ((at[mid] as number) <= x) lo = mid;
    else hi = mid;
  }
  const a = at[lo] as number;
  const b = at[hi] as number;
  const w = weight((x - a) / (b - a), shape);
  for (let i = 0; i < n; i += 1) {
    const p = fraction[i * times + lo] as number;
    const q = fraction[i * times + hi] as number;
    out[i] = p + (q - p) * w;
  }
  return out;
}

/**
 * The band of each clone for the fractions `values`, into `out` as the
 * low and the high end of each, clone by clone, in percent of the height:
 * the founding clone centred, and the children of each clone inside it,
 * in the order of the rows, with an equal share of the clone's own cells
 * above, between and below them.
 */
export function bandsAt(
  clones: Pick<Clones, "order" | "children">,
  values: ArrayLike<number>,
  out: Float64Array,
): Float64Array {
  const { order, children } = clones;
  const root = order[0] as number;
  const v0 = values[root] as number;
  out[2 * root] = 50 - v0 / 2;
  out[2 * root + 1] = 50 + v0 / 2;
  for (const i of order) {
    const kids = children[i] as number[];
    if (!kids.length) continue;
    const own = values[i] as number;
    let sum = 0;
    for (const c of kids) sum += values[c] as number;
    const gap = Math.max(0, own - sum) / (kids.length + 1);
    let y = (out[2 * i] as number) + gap;
    for (const c of kids) {
      out[2 * c] = y;
      y += values[c] as number;
      out[2 * c + 1] = y;
      y += gap;
    }
  }
  return out;
}

/**
 * The clone tree laid out top down in a unit square: the leaves evenly
 * across, in the order of the rows under each parent, each parent centred
 * over its first and its last child, and the levels evenly down.
 */
export function treeLayout(
  clones: Pick<Clones, "order" | "children" | "depth" | "maxDepth">,
): { x: number[]; y: number[]; leaves: number } {
  const { order, children, depth, maxDepth } = clones;
  const n = depth.length;
  const slot = new Float64Array(n);
  let leaves = 0;
  for (const i of order) {
    if (!(children[i] as number[]).length) {
      slot[i] = leaves;
      leaves += 1;
    }
  }
  for (let k = order.length - 1; k >= 0; k -= 1) {
    const i = order[k] as number;
    const kids = children[i] as number[];
    if (!kids.length) continue;
    slot[i] =
      ((slot[kids[0] as number] as number) +
        (slot[kids[kids.length - 1] as number] as number)) /
      2;
  }
  const levels = maxDepth + 1;
  return {
    x: Array.from(slot, (s) => (s + 0.5) / leaves),
    y: Array.from(depth, (d) => (d + 0.5) / levels),
    leaves,
  };
}

/** The rows of a clone and of all its descendants. */
export function subtree(
  clones: Pick<Clones, "children">,
  i: number,
): Set<number> {
  const out = new Set<number>([i]);
  const stack = [i];
  while (stack.length) {
    const j = stack.pop() as number;
    for (const c of clones.children[j] as number[]) {
      out.add(c);
      stack.push(c);
    }
  }
  return out;
}

/**
 * Which of the labels centred at `centres`, `widths` wide, to show along an
 * axis from `left` to `right`: every k-th from the first, with the
 * smallest k that keeps `gap` px between neighbours, each label moved
 * inside the axis when it would run past an end. The last label is added
 * when it has room, or takes the place of the one before it.
 */
export function thinLabels(
  centres: readonly number[],
  widths: readonly number[],
  left: number,
  right: number,
  gap: number,
): { index: number; x: number }[] {
  const n = centres.length;
  const place = (i: number) => {
    const w = widths[i] as number;
    return Math.min(
      right - w / 2,
      Math.max(left + w / 2, centres[i] as number),
    );
  };
  const clear = (a: number, b: number) =>
    place(b) - (widths[b] as number) / 2 >=
    place(a) + (widths[a] as number) / 2 + gap;
  for (let every = 1; every <= Math.max(1, n); every += 1) {
    const picked: number[] = [];
    for (let i = 0; i < n; i += every) picked.push(i);
    let ok = true;
    for (let k = 1; k < picked.length && ok; k += 1) {
      ok = clear(picked[k - 1] as number, picked[k] as number);
    }
    if (!ok) continue;
    const last = n - 1;
    const tail = picked[picked.length - 1] as number;
    if (last > 0 && tail !== last) {
      if (clear(tail, last)) picked.push(last);
      else if (
        picked.length < 2 ||
        clear(picked[picked.length - 2] as number, last)
      ) {
        picked[picked.length - 1] = last;
      }
    }
    return picked.map((i) => ({ index: i, x: place(i) }));
  }
  return [];
}

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

/** A rectangle in px. */
interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A node of the drawn tree, and its label and annotation when they have room. */
interface TreeNode {
  x: number;
  y: number;
  label: string | null;
  /** The annotation as drawn, cut short where the room ends; null for none. */
  note: string | null;
  /** Where the annotation starts. */
  noteX: number;
}

const createUntitled: PlotomicsFactory<FishplotOptions> = (el, initial) => {
  let opts: FishplotOptions = mergeOptions(
    defaultFishplotOptions,
    initial.options,
  );
  let theme = resolveTheme(opts.theme);
  let sizes: TextSizes = textSizes(theme);
  let data: PlotomicsData = initial.data ?? { columns: {} };

  let width = 0;
  let height = 0;
  let outerW = 0;
  let outerH = 0;

  el.style.position = el.style.position || "relative";
  const canvas = document.createElement("canvas");
  canvas.style.cssText = "position:absolute;inset:0;display:block;";
  const svg = document.createElementNS(SVG_NS, "svg") as SVGSVGElement;
  svg.style.cssText =
    "position:absolute;inset:0;pointer-events:none;overflow:visible;";
  const plot = createPlotBox(el);
  plot.box.append(canvas, svg);
  const tooltip: Tooltip = createTooltip(el, theme);

  // What the data comes to, read again on new data.
  let clones: Clones | null = null;
  let fitted: Float64Array = new Float64Array(0);
  let warned = "";
  // The layout, made again on a resize or on new options or data.
  let colours: string[] = [];
  let notes: (string | null)[] = [];
  let fish: Rect = { x: 0, y: 0, width: 0, height: 0 };
  let tree: Rect | null = null;
  let nodes: TreeNode[] = [];
  let nodeRadius = 0;
  let legendBox: LegendBox | null = null;
  let legendX = 0;
  let legendY = 0;
  // The bands of the shapes at columns of samples across the width: `xs`
  // in px, and the low and the high end of each clone there in px, clone
  // by clone.
  let xs = new Float64Array(0);
  let bandLo = new Float64Array(0);
  let bandHi = new Float64Array(0);
  // What the overlay drew, which the emphasis fades.
  let legend: LegendHandle | null = null;
  let treeItems: SVGGElement[] = [];
  let treeEdges: (SVGPathElement | null)[] = [];

  /**
   * The clone picked out from the shapes, the tree or the legend. A change
   * repaints the canvas and fades the tree and the legend, and leaves the
   * overlay's elements in place, so the one under the pointer stays the
   * same element.
   */
  const emphasis = createEmphasis((active) => {
    drawShapes();
    legend?.setActive(active);
    fadeTree();
  });

  function fitBox(w = outerW, h = outerH) {
    outerW = w;
    outerH = h;
    ({ width, height } = plot.fit(w, h, theme));
  }

  function timeLabels(): string[] {
    const t = data.meta?.times;
    return Array.isArray(t) ? t.map((s) => String(s ?? "")) : [];
  }

  function readData() {
    const read = readClones(data);
    clones = read.clones;
    const problems = [...read.problems];
    if (clones) {
      problems.push(...fractionProblems(clones, timeLabels()));
      fitted = fitFractions(clones);
    } else fitted = new Float64Array(0);
    const text = problems.join("; ");
    if (text && text !== warned) {
      console.warn(`plotomics fishplot: ${text}`);
    }
    warned = text;
  }

  /** The colour of each clone: its own, else the palette's. */
  function cloneColours(): string[] {
    const n = clones?.ids.length ?? 0;
    const own = data.columns.color as ArrayLike<unknown> | undefined;
    const palette = categoricalColors(theme.categorical, n);
    return Array.from({ length: n }, (_, i) => {
      const c = own?.[i];
      return typeof c === "string" && c.trim() ? c : (palette[i] as string);
    });
  }

  /** The annotation of each clone, trimmed; null for none. */
  function cloneNotes(): (string | null)[] {
    const n = clones?.ids.length ?? 0;
    const given = data.columns.annotation as ArrayLike<unknown> | undefined;
    return Array.from({ length: n }, (_, i) => {
      const v = given?.[i];
      const s = v === null || v === undefined ? "" : String(v).trim();
      return s ? s : null;
    });
  }

  function textWidth(s: string, size = sizes.label): number {
    return measureText(s, size, theme.fontFamily);
  }

  // ---- layout ----
  /** Height of the ticks, the time point labels and the time title. */
  function axisBand(): number {
    const ax = axisStyle(theme);
    // The same steps drawTimeAxis() takes, each rounded up as there.
    const line = (size: number) =>
      Math.ceil(ASCENT * size) + Math.ceil(DESCENT * size);
    let h = ax.tickLength + ax.tickPadding + line(sizes.label);
    if (opts.timeLabel) h += TIME_TITLE_GAP + line(sizes.axisTitle);
    return h;
  }

  function layout() {
    const c = clones;
    legendBox = null;
    tree = null;
    nodes = [];
    colours = cloneColours();
    notes = cloneNotes();
    fish = { x: 0, y: 0, width: 0, height: 0 };
    if (!(width > 0 && height > 0)) return;
    const position = c ? opts.legendPosition : "none";
    const band = axisBand();
    const right = position === "right";
    const wantTree = opts.showTree && c !== null;
    // The legend first: on the right it shares the column with the tree.
    if (c && position !== "none") {
      const columnHeight = Math.max(0, height - band);
      const box = layoutLegend({
        items: c.ids.map((id, i) => ({
          key: id,
          label: id,
          color: colours[i] as string,
        })),
        position,
        title: opts.legendTitle,
        shape: "square",
        maxWidth: right ? Math.floor(width * LEGEND_SHARE) : width,
        maxHeight: right
          ? Math.floor(columnHeight * (wantTree ? LEGEND_OVER_TREE : 1))
          : Math.floor(height * ROW_SHARE),
        theme,
      });
      if (box.width > 0 && box.height > 0) legendBox = box;
    }
    const top = legendBox?.position === "top" ? legendBox.height + ROW_GAP : 0;
    let bottom = height - band;
    if (legendBox?.position === "bottom") bottom -= legendBox.height + ROW_GAP;
    const legendColumn = legendBox?.position === "right" ? legendBox.width : 0;
    let column = legendColumn;
    if (wantTree) {
      const share = notes.some((t) => t !== null)
        ? TREE_SHARE_NOTES
        : TREE_SHARE;
      const treeWidth = Math.min(
        TREE_MAX,
        Math.max(TREE_MIN, Math.floor(width * share)),
      );
      column = Math.max(column, treeWidth);
      // No room for the tree: the shapes keep the width.
      if (width - column - COLUMN_GAP < MIN_FISH_WIDTH) column = legendColumn;
    }
    const fishWidth = width - (column > 0 ? column + COLUMN_GAP : 0);
    fish = {
      x: 0,
      y: top,
      width: Math.max(0, fishWidth),
      height: Math.max(0, bottom - top),
    };
    const columnX = width - column;
    legendX = legendBox?.position === "right" ? columnX : 0;
    legendY = legendBox?.position === "bottom" ? height - legendBox.height : 0;
    if (wantTree && column > legendColumn) {
      const y0 =
        legendBox?.position === "right" ? legendBox.height + STACK_GAP : fish.y;
      const y1 = fish.y + fish.height;
      if (y1 - y0 > 3 * sizes.label) {
        tree = { x: columnX, y: y0, width: column, height: y1 - y0 };
      }
    }
    sampleBands();
    layoutTree();
  }

  /** The time axis of the shapes, from the data and `padLeft`. */
  function domain(): FishDomain | null {
    const c = clones;
    if (!c) return null;
    return fishDomain(
      c,
      timePositions(c.times, data.meta?.timeValues),
      opts.padLeft,
    );
  }

  /** The px across the shapes of a time, in the units of the domain. */
  function toPx(d: FishDomain, t: number): number {
    return fish.x + ((t - d.start) / (d.end - d.start)) * fish.width;
  }

  /** Sample the bands of the clones across the width of the shapes. */
  function sampleBands() {
    const c = clones;
    const d = domain();
    xs = new Float64Array(0);
    bandLo = new Float64Array(0);
    bandHi = new Float64Array(0);
    if (!c || !d || fish.width <= 0 || fish.height <= 0) return;
    const n = c.ids.length;
    // Columns every SAMPLE_STEP px, and one at each time point, so the
    // heights there are drawn as given.
    const steps = Math.max(1, Math.ceil(fish.width / SAMPLE_STEP));
    const list: number[] = [];
    for (let j = 0; j <= steps; j += 1) {
      list.push(fish.x + (fish.width * j) / steps);
    }
    for (const t of d.at) {
      const px = toPx(d, t);
      if (px >= fish.x && px <= fish.x + fish.width) list.push(px);
    }
    list.sort((a, b) => a - b);
    const cols: number[] = [];
    for (const px of list) {
      if (!cols.length || px - (cols[cols.length - 1] as number) > 0.25) {
        cols.push(px);
      }
    }
    const m = cols.length;
    xs = Float64Array.from(cols);
    bandLo = new Float64Array(n * m);
    bandHi = new Float64Array(n * m);
    const values = new Float64Array(n);
    const bands = new Float64Array(2 * n);
    const span = d.end - d.start;
    for (let j = 0; j < m; j += 1) {
      const t = d.start + (((xs[j] as number) - fish.x) / fish.width) * span;
      fractionsAt(fitted, c.times, d, t, opts.shape, values);
      bandsAt(c, values, bands);
      for (let i = 0; i < n; i += 1) {
        bandLo[i * m + j] =
          fish.y + ((bands[2 * i] as number) / 100) * fish.height;
        bandHi[i * m + j] =
          fish.y + ((bands[2 * i + 1] as number) / 100) * fish.height;
      }
    }
  }

  /** Place the nodes of the tree, and the labels that have room. */
  function layoutTree() {
    const c = clones;
    nodes = [];
    if (!c || !tree) return;
    let top = tree.y;
    if (opts.treeTitle) {
      top += Math.ceil((ASCENT + DESCENT) * sizes.label) + TITLE_GAP;
    }
    const area = {
      x: tree.x,
      y: top,
      width: tree.width,
      height: tree.y + tree.height - top,
    };
    const unit = treeLayout(c);
    const levels = c.maxDepth + 1;
    const rowGap = area.height / levels;
    const colGap = area.width / Math.max(1, unit.leaves);
    nodeRadius = Math.max(1.5, Math.min(7, rowGap / 4, colGap * 0.4));
    // A label goes right of its node. It has room when it ends before the
    // next node of its level and the edge of the panel, and when half the
    // gap between levels holds half a line, so it clears the edges that run
    // across between the levels.
    const lineHalf = ((ASCENT + DESCENT) * sizes.label) / 2;
    const labelled = rowGap / 2 >= lineHalf + TREE_GAP;
    const byLevel = new Map<number, number[]>();
    for (let i = 0; i < c.ids.length; i += 1) {
      const d = c.depth[i] as number;
      const list = byLevel.get(d) ?? [];
      list.push(i);
      byLevel.set(d, list);
    }
    for (const list of byLevel.values()) {
      list.sort((a, b) => (unit.x[a] as number) - (unit.x[b] as number));
    }
    const innerX = area.x + nodeRadius;
    const whole = Math.max(0, area.width - 2 * nodeRadius);
    // With annotations, the nodes draw closer together to leave room at the
    // right for the id and the annotation of the last node of each level,
    // up to NOTE_SHARE of the width of the tree, and never so close that
    // the id of a node loses the room it has before the next node of its
    // level.
    let reserve = 0;
    if (labelled && notes.some((t) => t !== null)) {
      let most = whole;
      for (const list of byLevel.values()) {
        for (let k = 0; k + 1 < list.length; k += 1) {
          const i = list[k] as number;
          const step =
            (unit.x[list[k + 1] as number] as number) - (unit.x[i] as number);
          const need =
            2 * nodeRadius +
            NODE_LABEL_GAP +
            TREE_GAP +
            textWidth(c.ids[i] as string);
          // Only a label that has room with the nodes spread out keeps it.
          if (step > 0 && step * whole >= need) {
            most = Math.min(most, whole - need / step);
          }
        }
      }
      for (const list of byLevel.values()) {
        const i = list[list.length - 1] as number;
        const note = notes[i];
        const ux = unit.x[i] as number;
        if (!note || !(ux > 0)) continue;
        const need =
          nodeRadius +
          NODE_LABEL_GAP +
          textWidth(c.ids[i] as string) +
          NOTE_GAP +
          textWidth(note);
        reserve = Math.max(
          reserve,
          whole - (area.width - nodeRadius - need) / ux,
        );
      }
      reserve = Math.max(0, Math.min(reserve, NOTE_SHARE * area.width, most));
    }
    const innerW = Math.max(0, whole - reserve);
    nodes = c.ids.map((_, i) => ({
      x: innerX + (unit.x[i] as number) * innerW,
      y: area.y + (unit.y[i] as number) * area.height,
      label: null,
      note: null,
      noteX: 0,
    }));
    if (!labelled) return;
    const panelRight = area.x + area.width;
    for (const list of byLevel.values()) {
      list.forEach((i, k) => {
        const node = nodes[i] as TreeNode;
        const text = c.ids[i] as string;
        const start = node.x + nodeRadius + NODE_LABEL_GAP;
        const next = list[k + 1];
        const limit =
          next === undefined
            ? panelRight
            : (nodes[next] as TreeNode).x - nodeRadius - TREE_GAP;
        const end = start + textWidth(text);
        if (end > limit) return;
        node.label = text;
        // The annotation follows the id, cut short where the room ends, and
        // left out when fewer than three of its characters would show.
        const note = notes[i];
        if (!note) return;
        const x = end + NOTE_GAP;
        const shown = fitText(note, limit - x, sizes.label, theme.fontFamily);
        if (shown === note || shown.length >= 4) {
          node.note = shown;
          node.noteX = x;
        }
      });
    }
  }

  function layoutCanvas() {
    const ratio = dpr();
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    svg.setAttribute("width", String(width));
    svg.setAttribute("height", String(height));
    const ctx = canvas.getContext("2d");
    if (ctx) ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  }

  // ---- drawing ----
  /** The rows kept bright: the clone picked out and its descendants. */
  function brightRows(): Set<number> | null {
    const c = clones;
    const key = emphasis.active;
    if (!c || key === null) return null;
    const i = c.ids.indexOf(key);
    return i < 0 ? null : subtree(c, i);
  }

  function drawShapes() {
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, width, height);
    if (setCanvasColour(ctx, "fillStyle", theme.background, el)) {
      ctx.fillRect(0, 0, width, height);
    }
    const c = clones;
    const m = xs.length;
    if (!c || m < 2) return;
    const bright = brightRows();
    const outline = setCanvasColour(ctx, "strokeStyle", theme.background, el);
    ctx.lineWidth = OUTLINE;
    ctx.lineJoin = "round";
    for (const i of c.order) {
      // The columns where the clone has cells, and one more on each side,
      // so a clone that comes in or dies out ends in a point.
      let first = -1;
      let last = -1;
      for (let j = 0; j < m; j += 1) {
        const lo = bandLo[i * m + j] as number;
        if ((bandHi[i * m + j] as number) - lo > 1e-6) {
          if (first < 0) first = j;
          last = j;
        }
      }
      if (first < 0) continue;
      first = Math.max(0, first - 1);
      last = Math.min(m - 1, last + 1);
      if (!setCanvasColour(ctx, "fillStyle", colours[i], el)) continue;
      ctx.globalAlpha = bright && !bright.has(i) ? FADED_OPACITY : 1;
      ctx.beginPath();
      ctx.moveTo(xs[first] as number, bandLo[i * m + first] as number);
      for (let j = first + 1; j <= last; j += 1) {
        ctx.lineTo(xs[j] as number, bandLo[i * m + j] as number);
      }
      for (let j = last; j >= first; j -= 1) {
        ctx.lineTo(xs[j] as number, bandHi[i * m + j] as number);
      }
      ctx.closePath();
      ctx.fill();
      if (outline) ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  function drawOverlay() {
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    legend = null;
    treeItems = [];
    treeEdges = [];
    drawTimeAxis();
    drawTree();
    if (legendBox) {
      legend = drawLegend(svg, legendBox, {
        x: legendX,
        y: legendY,
        active: emphasis.active,
        onHover: (key) => emphasis.hover(key),
        onClick: (key) => emphasis.click(key),
      });
    }
    fadeTree();
    hideUnreadableColours(el, theme, svg);
  }

  function drawTimeAxis() {
    const d = domain();
    if (!d || fish.width <= 0 || fish.height <= 0) return;
    const ax = axisStyle(theme);
    const labels = timeLabels();
    const top = fish.y;
    const bottom = fish.y + fish.height;
    const centres = d.at.map((t) => toPx(d, t));
    const g = document.createElementNS(SVG_NS, "g");
    g.setAttribute("data-fish-axis", "");
    const widths = labels.map((s) => textWidth(s));
    const shown = thinLabels(
      centres,
      widths,
      fish.x,
      fish.x + fish.width,
      TIME_LABEL_GAP,
    );
    // A tick under each time point, and a dashed mark over the shapes at
    // each one with a label, so many time points do not hide the shapes.
    for (const x of centres) {
      g.appendChild(
        line(x, bottom, x, bottom + ax.tickLength, ax.tickColor, ax.tickWidth),
      );
    }
    for (const { index } of shown) {
      const x = centres[index] as number;
      const mark = line(x, top, x, bottom, theme.foreground, 1);
      mark.setAttribute("stroke-dasharray", "3 3");
      mark.setAttribute("opacity", "0.45");
      mark.setAttribute("data-time-mark", String(index));
      g.appendChild(mark);
    }
    const baseline =
      bottom + ax.tickLength + ax.tickPadding + Math.ceil(ASCENT * sizes.label);
    for (const { index, x } of shown) {
      const t = text(x, baseline, labels[index] ?? "", ax.labelColor, "middle");
      t.setAttribute("data-time", String(index));
      g.appendChild(t);
    }
    if (opts.timeLabel) {
      const y =
        baseline +
        Math.ceil(DESCENT * sizes.label) +
        TIME_TITLE_GAP +
        Math.ceil(ASCENT * sizes.axisTitle);
      const title = text(
        fish.x + fish.width / 2,
        y,
        fitText(opts.timeLabel, fish.width, sizes.axisTitle, theme.fontFamily),
        theme.foreground,
        "middle",
        sizes.axisTitle,
      );
      title.setAttribute("data-time-title", "");
      g.appendChild(title);
    }
    svg.appendChild(g);
  }

  function drawTree() {
    const c = clones;
    if (!c || !tree || !nodes.length) return;
    const g = document.createElementNS(SVG_NS, "g");
    g.setAttribute("data-fish-tree", "");
    if (opts.treeTitle) {
      const title = text(
        tree.x,
        tree.y + Math.ceil(ASCENT * sizes.label),
        fitText(opts.treeTitle, tree.width, sizes.label, theme.fontFamily),
        theme.muted,
        "start",
      );
      title.setAttribute("font-weight", "600");
      title.setAttribute("data-tree-title", "");
      g.appendChild(title);
    }
    // The edges first, as elbows: down from the parent to halfway, across,
    // and down to the child.
    treeEdges = c.ids.map(() => null);
    for (const i of c.order) {
      const p = c.parent[i] as number;
      if (p < 0) continue;
      const a = nodes[p] as TreeNode;
      const b = nodes[i] as TreeNode;
      const mid = (a.y + b.y) / 2;
      const path = document.createElementNS(SVG_NS, "path");
      path.setAttribute(
        "d",
        `M${a.x} ${a.y + nodeRadius}V${mid}H${b.x}V${b.y - nodeRadius}`,
      );
      path.setAttribute("fill", "none");
      path.setAttribute("stroke", theme.muted);
      path.setAttribute("stroke-width", "1.25");
      g.appendChild(path);
      treeEdges[i] = path;
    }
    treeItems = c.ids.map((id, i) => {
      const n = nodes[i] as TreeNode;
      const item = document.createElementNS(SVG_NS, "g") as SVGGElement;
      item.setAttribute("data-clone", id);
      const dot = document.createElementNS(SVG_NS, "circle");
      dot.setAttribute("cx", String(n.x));
      dot.setAttribute("cy", String(n.y));
      dot.setAttribute("r", String(nodeRadius));
      dot.setAttribute("fill", colours[i] as string);
      dot.setAttribute("stroke", theme.muted);
      dot.setAttribute("stroke-width", "1");
      item.appendChild(dot);
      if (n.label) {
        item.appendChild(
          text(
            n.x + nodeRadius + NODE_LABEL_GAP,
            n.y + 0.35 * sizes.label,
            n.label,
            theme.foreground,
            "start",
          ),
        );
      }
      if (n.note) {
        const note = text(
          n.noteX,
          n.y + 0.35 * sizes.label,
          n.note,
          theme.muted,
          "start",
        );
        note.setAttribute("data-clone-note", "");
        item.appendChild(note);
      }
      // A target a little larger than the node takes the pointer.
      const hit = document.createElementNS(SVG_NS, "circle");
      hit.setAttribute("cx", String(n.x));
      hit.setAttribute("cy", String(n.y));
      hit.setAttribute("r", String(nodeRadius + 3));
      hit.setAttribute("fill", "transparent");
      hit.setAttribute("pointer-events", "all");
      hit.style.cursor = "pointer";
      item.appendChild(hit);
      g.appendChild(item);
      return item;
    });
    svg.appendChild(g);
  }

  /** Fade the tree nodes and edges of the clones not picked out. */
  function fadeTree() {
    const bright = brightRows();
    const fade = (node: Element | null, i: number) => {
      if (!node) return;
      if (bright && !bright.has(i)) {
        node.setAttribute("opacity", String(FADED_OPACITY));
      } else node.removeAttribute("opacity");
    };
    treeItems.forEach(fade);
    treeEdges.forEach(fade);
  }

  // ---- pointer ----
  /** The column of samples nearest `px`. */
  function nearestColumn(px: number): number {
    let lo = 0;
    let hi = xs.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if ((xs[mid] as number) <= px) lo = mid;
      else hi = mid;
    }
    return px - (xs[lo] as number) <= (xs[hi] as number) - px ? lo : hi;
  }

  /** The clone under a point of the plot box, the deepest; -1 for none. */
  function cloneAt(px: number, py: number): number {
    const c = clones;
    const m = xs.length;
    if (!c || m < 2) return -1;
    if (px < fish.x || px > fish.x + fish.width) return -1;
    if (py < fish.y || py > fish.y + fish.height) return -1;
    const j = nearestColumn(px);
    let hit = -1;
    for (const i of c.order) {
      const lo = bandLo[i * m + j] as number;
      const hi = bandHi[i * m + j] as number;
      if (hi - lo > 1e-6 && py >= lo && py <= hi) hit = i;
    }
    return hit;
  }

  /**
   * The tooltip of a clone: its parent, its annotation and its fraction at
   * each time point.
   */
  function cloneTip(i: number): string {
    const c = clones as Clones;
    const labels = timeLabels();
    const p = c.parent[i] as number;
    const rows = [
      `<span style="color:${esc(colours[i] ?? "")}">&#9632;</span> ` +
        `<b>${esc(c.ids[i] as string)}</b>`,
      p < 0 ? "founding clone" : `parent: ${esc(c.ids[p] as string)}`,
    ];
    const note = notes[i];
    if (note) rows.push(esc(note));
    for (let t = 0; t < c.times; t += 1) {
      const v = c.fraction[i * c.times + t] as number;
      const shown = Number.isFinite(v)
        ? `${formatValue(Math.round(v * 100) / 100)}%`
        : "NA";
      rows.push(`${esc(labels[t] ?? String(t + 1))}: ${shown}`);
    }
    return rows.join("<br/>");
  }

  /** The row of the tree node an event came from; -1 for none. */
  function treeRow(e: Event): number {
    const target = e.target as Element | null;
    const item = target?.closest?.("[data-clone]");
    const id = item?.getAttribute("data-clone");
    return id == null || !clones ? -1 : clones.ids.indexOf(id);
  }

  /** The clone under the pointer, in the tree or the shapes; -1 for none. */
  function rowAt(e: MouseEvent): number {
    const i = treeRow(e);
    if (i >= 0) return i;
    const { x, y } = plot.pointer(e.clientX, e.clientY);
    return cloneAt(x, y);
  }

  function onMove(e: MouseEvent) {
    // The legend reports the entry under the pointer itself.
    if (fromLegend(e)) {
      tooltip.hide();
      return;
    }
    const i = rowAt(e);
    canvas.style.cursor = i < 0 ? "" : "pointer";
    if (i < 0) {
      emphasis.hover(null);
      tooltip.hide();
      return;
    }
    emphasis.hover((clones as Clones).ids[i] as string);
    tooltip.show(cloneTip(i), e.clientX, e.clientY);
  }
  function onLeave() {
    emphasis.hover(null);
    tooltip.hide();
  }
  /** A click on a clone pins it; a click on empty space clears the pin. */
  function onClick(e: MouseEvent) {
    if (fromLegend(e)) return;
    const i = rowAt(e);
    emphasis.click(i < 0 ? null : ((clones as Clones).ids[i] as string));
  }
  el.addEventListener("mousemove", onMove);
  el.addEventListener("mouseleave", onLeave);
  el.addEventListener("click", onClick);

  // ---- SVG helpers ----
  function text(
    x: number,
    y: number,
    content: string,
    fill: string,
    anchor: string,
    size = sizes.label,
  ) {
    const t = document.createElementNS(SVG_NS, "text");
    t.setAttribute("x", String(x));
    t.setAttribute("y", String(y));
    t.setAttribute("fill", fill);
    t.setAttribute("text-anchor", anchor);
    t.setAttribute("font-family", theme.fontFamily);
    t.setAttribute("font-size", String(size));
    t.textContent = content;
    return t;
  }
  function line(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    stroke: string,
    strokeWidth: number,
  ) {
    const l = document.createElementNS(SVG_NS, "line");
    l.setAttribute("x1", String(x1));
    l.setAttribute("y1", String(y1));
    l.setAttribute("x2", String(x2));
    l.setAttribute("y2", String(y2));
    l.setAttribute("stroke", stroke);
    l.setAttribute("stroke-width", String(strokeWidth));
    return l;
  }

  function render() {
    layout();
    drawShapes();
    drawOverlay();
  }

  function doResize(w: number, h: number) {
    fitBox(w, h);
    layoutCanvas();
    render();
  }

  readData();
  {
    const m = measure(el);
    doResize(m.width, m.height);
  }

  const instance: PlotomicsInstance<FishplotOptions> = {
    setData(next) {
      data = next;
      readData();
      // A clone picked out that the new data does not hold is let go.
      const key = emphasis.active;
      if (key !== null && !clones?.ids.includes(key)) emphasis.clear();
      tooltip.hide();
      render();
    },
    setOptions(next) {
      opts = mergeOptions(opts, next);
      theme = resolveTheme(opts.theme);
      sizes = textSizes(theme);
      doResize(outerW, outerH);
    },
    resize(w, h) {
      doResize(w, h);
    },
    exportSVG() {
      const out = svg.cloneNode(true) as SVGSVGElement;
      const img = document.createElementNS(SVG_NS, "image");
      img.setAttribute("x", "0");
      img.setAttribute("y", "0");
      img.setAttribute("width", String(width));
      img.setAttribute("height", String(height));
      img.setAttribute("href", canvas.toDataURL("image/png"));
      out.insertBefore(img, out.firstChild);
      return serializeSVG(
        padSVG(out, width, height, plot.padding, theme.background, el),
      );
    },
    async exportPNG(scale = 2) {
      // The shapes with the time axis, the tree and the legend over them.
      return compositePNG({
        width,
        height,
        scale,
        padding: plot.padding,
        background: theme.background,
        element: el,
        layers: [{ canvas, x: 0, y: 0, width, height }],
        overlay: svg,
      });
    },
    destroy() {
      releaseContainer(el);
      el.removeEventListener("mousemove", onMove);
      el.removeEventListener("mouseleave", onLeave);
      el.removeEventListener("click", onClick);
      tooltip.destroy();
      plot.remove();
    },
  };

  return guardDestroy(instance);
};

/** The fish plot, with the title, the subtitle and the caption of TitleOptions. */
export const createFishplot = withTitles(createUntitled);

const ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (ch) => ESCAPES[ch] ?? ch);
}

function mergeOptions(
  base: FishplotOptions,
  next?: Partial<FishplotOptions>,
): FishplotOptions {
  if (!next) return { ...base };
  return { ...base, ...next, theme: { ...base.theme, ...(next.theme ?? {}) } };
}
