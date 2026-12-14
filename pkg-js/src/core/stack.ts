/**
 * Stacked plots: plots lined up on a shared axis, with one legend and one
 * export.
 *
 * {@link createStack} puts plots one under the other (`direction:
 * "vertical"`, the plots share the x axis) or side by side
 * (`"horizontal"`, they share the y axis), each in a cell of the stack's
 * element. It lines up every plot that gives its plot area (see
 * {@link StackablePlot.plotArea}): it sets the plot's theme padding so the
 * plot area starts and ends where the plot areas of the others do along
 * the shared axis. A bar track then sits over the columns of a heatmap, and
 * a coverage track over the bins of a Hi-C map.
 *
 * A plot whose plot area also gives the range its shared axis shows takes
 * an outside range as its `xDomain` (or `yDomain`) option, and reports a
 * zoom, a pan or a reset of its own through its `onView` option. A zoom in
 * one of them then moves the others. The stack starts every such plot at
 * the union of their ranges, and a reset in any of them goes back to it.
 *
 * A plot that gives a leaf order, as the clustermap does after clustering,
 * passes the order of the shared axis to the plots that take one, so a
 * track over its columns follows the leaves. A plot with a categorical
 * legend hands its entries to the stack, which draws one legend for all of
 * them, and the PNG and SVG exports of the stack hold every plot, the
 * legend and the stack's own title.
 *
 * A stack is itself a plot that gives its plot area, so a stack goes in a
 * stack: a track over the columns of a heatmap and another beside its rows
 * is a vertical stack of the top track and a horizontal stack of the
 * heatmap and the side track.
 *
 * @module
 */

import { dpr, guardDestroy, measure, releaseContainer } from "./dom.js";
import { resolvePageColours, serializeSVG, svgImage } from "./export.js";
import {
  type LegendBox,
  type LegendItem,
  type LegendPosition,
  createEmphasis,
  drawLegend,
  layoutLegend,
} from "./legend.js";
import { plainColour, setCanvasColour } from "./paint.js";
import {
  type PlotPadding,
  type PlotomicsTheme,
  resolveTheme,
  themePadding,
} from "./theme.js";
import { type TitleOptions, withTitles } from "./titles.js";
import type { PlotomicsFactory, PlotomicsInstance } from "./types.js";

const SVG_NS = "http://www.w3.org/2000/svg";
/** Space between the legend and the plots, in px. */
const LEGEND_GAP = 12;
/** The largest gap between two plot area edges, in px, that still counts as lined up. */
const ALIGN_SLACK = 0.5;
/** Most rounds of padding the stack sends to line its plots up. */
const ALIGN_ROUNDS = 6;

/** How a stack lays its plots out: one under the other, or side by side. */
export type StackDirection = "vertical" | "horizontal";

/**
 * Where a plot draws its data, in px from the top left corner of its
 * element, and the range each axis it can share shows there.
 */
export interface PlotArea {
  left: number;
  top: number;
  width: number;
  height: number;
  /**
   * The range of the x axis in view, from the left edge of the area to
   * its right edge, for a plot that takes the `xDomain` option. Left out
   * by a plot whose x axis a stack cannot move.
   */
  x?: [number, number];
  /**
   * The range of the y axis in view, from the top edge of the area to its
   * bottom edge, for a plot that takes the `yDomain` option.
   */
  y?: [number, number];
  /**
   * True for a plot that shows any range it is given, past the ends of its
   * data too, as a track does. A stack starts at the union of the ranges of
   * the plots without it, where there are any, so a track of positions
   * follows the extent of the map under it.
   */
  anyRange?: boolean;
}

/** The range of each axis a plot shows; see {@link PlotArea}. */
export interface AxisView {
  x?: [number, number];
  y?: [number, number];
}

/** The order a plot draws its rows and columns in, as data indices. */
export interface LeafOrder {
  /** `rows[k]` is the row drawn k-th from the top. */
  rows: number[];
  /** `columns[k]` is the column drawn k-th from the left. */
  columns: number[];
}

/** The categorical legend a plot hands to its stack. */
export interface StackLegend {
  /** The legend title; empty for none. */
  title: string;
  items: LegendItem[];
}

/**
 * A plot a stack can hold: every plot, with the methods a stack uses where
 * the plot has them. A plot without `plotArea` is placed in its cell but
 * not lined up.
 */
export interface StackablePlot extends PlotomicsInstance<unknown> {
  /** Where the plot draws its data; see {@link PlotArea}. */
  plotArea?(): PlotArea;
  /** The order of its rows and columns, as a clustermap gives it. */
  leafOrder?(): LeafOrder | null;
  /** Draw the items along the shared axis in `order`; null for data order. */
  setOrder?(order: readonly number[] | null): void;
  /** The entries of its categorical legend, for the stack's legend. */
  stackLegend?(): StackLegend | null;
  /** Fade the groups other than `key`, as a hover on its legend does. */
  focusGroup?(key: string | null): void;
  /** Go back to the view of all the data. */
  resetView?(): void;
}

/**
 * One plot of a stack: a function that makes the plot in the element it is
 * given, such as `(el) => createHeatmap(el, { data })`.
 */
export type StackEntry = (el: HTMLElement) => StackablePlot;

/** The options of a stack. */
export interface StackOptions extends TitleOptions {
  /**
   * "vertical" (the default) puts the plots one under the other, lined up
   * on the x axis; "horizontal" puts them side by side, lined up on the y
   * axis.
   */
  direction: StackDirection;
  /**
   * The share of the stack each plot takes along the direction, as
   * weights: `[1, 3]` gives the second plot three times the height of the
   * first in a vertical stack. The shares are of the room inside the
   * padding and the titles, so a title does not come out of the first
   * plot alone. A missing or invalid weight counts as 1. `null` (the
   * default) gives every plot the same share.
   */
  sizes: number[] | null;
  /** Space between two plots, in px. 8 by default. */
  gap: number;
  /**
   * Where the legend of the stack goes: "right" (the default), "top",
   * "bottom" or "none". It holds the entries of every plot with a
   * categorical legend, such as a track coloured by group, and those plots
   * leave out their own.
   */
  legendPosition: LegendPosition;
  /**
   * The range of the x axis the stack shows. In a vertical stack it moves
   * every plot that shares the axis; in a horizontal one it goes to the
   * first plot with an x range. `null`, the default, starts at the union of
   * the plots' ranges. A stack in a stack gets it from the outer stack.
   */
  xDomain: [number, number] | null;
  /** The range of the y axis the stack shows, as `xDomain`. */
  yDomain: [number, number] | null;
  /**
   * Called with the range in view after a zoom, a pan or a reset in one of
   * the plots, as the plots report it. JavaScript only.
   */
  onView: ((view: AxisView) => void) | null;
  /**
   * The background of the stack and its legend text. Its `padding` is the
   * space around the stack; the stack sets the padding of each plot.
   */
  theme: Partial<PlotomicsTheme>;
}

/** The options of a stack when none are given. */
export const defaultStackOptions: StackOptions = {
  direction: "vertical",
  sizes: null,
  gap: 8,
  legendPosition: "right",
  xDomain: null,
  yDomain: null,
  onView: null,
  theme: {},
};

/** What {@link createStack} takes: the plots and the options. */
export interface StackSpec extends Partial<StackOptions> {
  /** The plots, top first in a vertical stack and left first in a horizontal one. */
  plots: StackEntry[];
}

/** The handle {@link createStack} returns. */
export interface StackInstance extends PlotomicsInstance<StackOptions> {
  /**
   * The plots, in the order given. Each is the plot's own handle, and a
   * `setData` or `setOptions` on it lines the stack up again.
   */
  readonly plots: readonly StackablePlot[];
  /**
   * The plot area of the stack in its element: along the shared axis, the
   * area the plots line up on; across it, the area of the first plot with
   * a range on that axis. A stack in a stack is lined up by it.
   */
  plotArea(): PlotArea;
  /** The leaf order of the first plot that gives one, or null. */
  leafOrder(): LeafOrder | null;
  /** Show the union of the plots' ranges again, and reset each plot's view. */
  resetView(): void;
  /** The legend entries of its plots, for a stack it is in. */
  stackLegend(): StackLegend | null;
  /** Fade the groups other than `key` in each plot; null for none. */
  focusGroup(key: string | null): void;
}

// ---------------------------------------------------------------------------
// Pure helpers (unit-tested without a DOM; see test/stack.test.ts)
// ---------------------------------------------------------------------------

/** Whether `d` is a range of two finite numbers, low first. */
export function isRange(d: unknown): d is [number, number] {
  return (
    Array.isArray(d) &&
    d.length === 2 &&
    Number.isFinite(d[0]) &&
    Number.isFinite(d[1]) &&
    (d[1] as number) > (d[0] as number)
  );
}

/**
 * The lengths in whole px of `count` cells that share `total` px with
 * `gap` px between each two, by the weights `sizes`. A weight that is
 * missing, not finite or not above 0 counts as 1. The lengths add up to
 * `total` less the gaps, and none is below 0.
 */
export function stackLengths(
  total: number,
  count: number,
  sizes: readonly number[] | null,
  gap: number,
): number[] {
  if (count <= 0) return [];
  const room = Math.max(0, total - Math.max(0, gap) * (count - 1));
  const weights = Array.from({ length: count }, (_, i) => {
    const w = sizes?.[i];
    return typeof w === "number" && Number.isFinite(w) && w > 0 ? w : 1;
  });
  const sum = weights.reduce((a, b) => a + b, 0);
  const out: number[] = [];
  let edge = 0;
  let acc = 0;
  for (const w of weights) {
    acc += w;
    const next = Math.round((acc / sum) * room);
    out.push(Math.max(0, next - edge));
    edge = next;
  }
  return out;
}

/** A plot along the axis a stack lines up, in px of its cell. */
export interface AlignSide {
  /** Where the plot area starts. */
  start: number;
  /** How long the plot area is. */
  length: number;
  /** The padding the plot has before its area, at the start. */
  padStart: number;
  /** The padding the plot has after its area, at the end. */
  padEnd: number;
}

/**
 * The padding at the start and the end of each plot that lines up their
 * plot areas along one axis, in cells `cell` px long. Each plot keeps the
 * room its own axes and labels take between its padding and its area. The
 * areas start where the plot that needs the most room before its area,
 * with `base[0]` px of padding, starts its own, and end where the plot that
 * needs the most room after its area, with `base[1]` px of padding, ends
 * its own. A plot given as null is not lined up, and gets null.
 */
export function alignPadding(
  sides: readonly (AlignSide | null)[],
  cell: number,
  base: readonly [number, number],
): ([number, number] | null)[] {
  let start = Number.NEGATIVE_INFINITY;
  let end = Number.NEGATIVE_INFINITY;
  const room = sides.map((s) => {
    if (!s) return null;
    const before = s.start - s.padStart;
    const after = cell - s.start - s.length - s.padEnd;
    start = Math.max(start, base[0] + before);
    end = Math.max(end, base[1] + after);
    return [before, after] as const;
  });
  return room.map((r) =>
    r ? [Math.max(0, start - r[0]), Math.max(0, end - r[1])] : null,
  );
}

/** The smallest range that holds every range given, or null with none. */
export function unionRange(
  ranges: readonly (readonly [number, number] | null | undefined)[],
): [number, number] | null {
  let lo = Number.POSITIVE_INFINITY;
  let hi = Number.NEGATIVE_INFINITY;
  for (const r of ranges) {
    if (!r || !isRange(r)) continue;
    lo = Math.min(lo, r[0]);
    hi = Math.max(hi, r[1]);
  }
  return hi > lo ? [lo, hi] : null;
}

/**
 * Whether two ranges are the same, to a millionth of the wider span, as a
 * range computed in two ways comes out.
 */
export function sameRange(
  a: readonly [number, number] | null | undefined,
  b: readonly [number, number] | null | undefined,
): boolean {
  if (!a || !b) return false;
  const span = Math.max(Math.abs(a[1] - a[0]), Math.abs(b[1] - b[0])) || 1;
  const tol = 1e-6 * span;
  return Math.abs(a[0] - b[0]) <= tol && Math.abs(a[1] - b[1]) <= tol;
}

/** Whether range `a` holds all of range `b`, to a millionth of its span. */
export function covers(
  a: readonly [number, number],
  b: readonly [number, number],
): boolean {
  const tol = 1e-6 * Math.max(Math.abs(b[1] - b[0]), 1e-300);
  return a[0] <= b[0] + tol && a[1] >= b[1] - tol;
}

/**
 * The start and the width, as shares of `n` items, of the range `d` of an
 * index axis, where item `i` spans `[i, i + 1]`: `[0, n]` gives `[0, 1]`.
 */
export function rangeShare(
  d: readonly [number, number],
  n: number,
): [number, number] {
  return n > 0 ? [d[0] / n, (d[1] - d[0]) / n] : [0, 1];
}

/**
 * `d` as a plot that cannot show past the ends of its data shows it: moved
 * inside `[lo, hi]`, at least `least` long and at most as long as that.
 */
export function fitRange(
  d: readonly [number, number],
  lo: number,
  hi: number,
  least = 0,
): [number, number] {
  const span = Math.min(hi - lo, Math.max(least, d[1] - d[0]));
  const start = Math.min(hi - span, Math.max(lo, d[0]));
  return [start, start + span];
}

/**
 * The range of `n` items in view, as item indices where item `i` spans
 * `[i, i + 1]`, from the start and width of the view as shares of the
 * items: the inverse of {@link rangeShare}.
 */
export function shareRange(
  start: number,
  span: number,
  n: number,
): [number, number] {
  return [start * n, (start + span) * n];
}

/** Whether an options object sets nothing but `xDomain` and `yDomain`. */
export function onlyDomain(options: object | null | undefined): boolean {
  if (!options) return false;
  const keys = Object.keys(options);
  return (
    keys.length > 0 && keys.every((k) => k === "xDomain" || k === "yDomain")
  );
}

/** The legend entries of several plots as one: each key once, in order. */
export function mergeLegends(
  legends: readonly (StackLegend | null | undefined)[],
): StackLegend | null {
  const items: LegendItem[] = [];
  const seen = new Set<string>();
  let title = "";
  for (const l of legends) {
    if (!l) continue;
    if (!title && l.title) title = l.title;
    for (const item of l.items) {
      if (seen.has(item.key)) continue;
      seen.add(item.key);
      items.push(item);
    }
  }
  return items.length ? { title, items } : null;
}

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

interface Cell {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Options as the untitled stack takes them: the options and the plots. */
type StackSetup = StackOptions & { plots: StackEntry[] };

function mergeOptions(
  base: StackOptions,
  next?: Partial<StackOptions> | null,
): StackOptions {
  if (!next) return { ...base };
  const out = { ...base, ...next, theme: { ...base.theme, ...next.theme } };
  delete (out as Partial<StackSetup>).plots;
  return out;
}

function samePadding(a: PlotPadding | null | undefined, b: PlotPadding) {
  if (!a) return false;
  const near = (p: number, q: number) => Math.abs(p - q) < ALIGN_SLACK;
  return (
    near(a.top, b.top) &&
    near(a.right, b.right) &&
    near(a.bottom, b.bottom) &&
    near(a.left, b.left)
  );
}

const createUntitledStack: PlotomicsFactory<StackSetup, StackInstance> = (
  el,
  initial,
) => {
  const setup = (initial.options ?? {}) as Partial<StackSetup>;
  const entries: StackEntry[] = Array.isArray(setup.plots)
    ? setup.plots.slice()
    : [];
  let opts = mergeOptions(defaultStackOptions, setup);
  let theme = resolveTheme(opts.theme);
  let destroyed = false;

  el.style.position = el.style.position || "relative";
  const frame = document.createElement("div");
  frame.style.cssText = "position:absolute;inset:0;";
  frame.setAttribute("data-plotomics-stack", "");
  el.appendChild(frame);
  const cells = entries.map(() => {
    const c = document.createElement("div");
    c.style.cssText = "position:absolute;left:0;top:0;";
    c.setAttribute("data-plotomics-stack-cell", "");
    frame.appendChild(c);
    return c;
  });
  const legendLayer = document.createElementNS(SVG_NS, "svg") as SVGSVGElement;
  legendLayer.style.cssText =
    "position:absolute;left:0;top:0;pointer-events:none;overflow:visible;";
  legendLayer.setAttribute("data-plotomics-stack-legend", "");
  frame.appendChild(legendLayer);

  let { width, height } = measure(el);
  const geo: Cell[] = entries.map(() => ({
    left: 0,
    top: 0,
    width: 0,
    height: 0,
  }));
  /** The padding each plot was last sent; null before the first. */
  const pads: (PlotPadding | null)[] = entries.map(() => null);
  /** The padding of each plot on the sides of the stack's own edges. */
  let bases: PlotPadding[] = [];
  let legendBox: LegendBox | null = null;
  let legendSpot = { x: 0, y: 0 };

  const vertical = () => opts.direction !== "horizontal";
  /** The axis the plots share. */
  const shared = (): "x" | "y" => (vertical() ? "x" : "y");
  const across = (): "x" | "y" => (vertical() ? "y" : "x");
  const keyOf = (axis: "x" | "y") => (axis === "x" ? "xDomain" : "yDomain");

  // The range of the shared axis each plot showed with its data, their
  // union, and the range all of them show now.
  let homes: ([number, number] | null)[] = [];
  let home: [number, number] | null = null;
  let current: [number, number] | null = null;
  // Set while the stack sends ranges, so a plot that reported one back
  // would not start another round.
  let sending = false;

  const emphasis = createEmphasis((key) => {
    for (const p of plots) p.focusGroup?.(key);
    drawLegendLayer();
  });

  /** Place the cells for the stack's size and legend; no plot is told. */
  function place() {
    const pad = themePadding(theme);
    const legend = legendBox;
    const where = legend ? opts.legendPosition : "none";
    let x0 = 0;
    let y0 = 0;
    let x1 = width;
    let y1 = height;
    // Whole px, so every cell and plot is too.
    if (legend && where === "right") {
      x1 = Math.max(
        0,
        Math.floor(width - pad.right - legend.width - LEGEND_GAP),
      );
      legendSpot = { x: width - pad.right - legend.width, y: pad.top };
    } else if (legend && where === "top") {
      y0 = Math.min(height, Math.ceil(pad.top + legend.height + LEGEND_GAP));
      legendSpot = { x: pad.left, y: pad.top };
    } else if (legend && where === "bottom") {
      y1 = Math.max(
        0,
        Math.floor(height - pad.bottom - legend.height - LEGEND_GAP),
      );
      legendSpot = { x: pad.left, y: height - pad.bottom - legend.height };
    }
    const n = entries.length;
    const along = vertical() ? y1 - y0 : x1 - x0;
    // The padding of the first and the last plot, which holds the titles,
    // is not shared out by the weights.
    const head = vertical() ? (where !== "top" ? pad.top : 0) : pad.left;
    const foot = vertical()
      ? where !== "bottom"
        ? pad.bottom
        : 0
      : where !== "right"
        ? pad.right
        : 0;
    const ends = n > 1 && along - head - foot > 0 ? [head, foot] : [0, 0];
    const lengths = stackLengths(
      along - (ends[0] as number) - (ends[1] as number),
      n,
      opts.sizes,
      opts.gap,
    );
    if (n > 1) {
      lengths[0] = (lengths[0] as number) + (ends[0] as number);
      lengths[n - 1] = (lengths[n - 1] as number) + (ends[1] as number);
    }
    let at = vertical() ? y0 : x0;
    bases = [];
    for (let i = 0; i < n; i += 1) {
      const len = lengths[i] as number;
      const first = i === 0;
      const last = i === n - 1;
      if (vertical()) {
        geo[i] = { left: x0, top: at, width: x1 - x0, height: len };
        bases.push({
          left: pad.left,
          right: where === "right" ? 0 : pad.right,
          top: first && where !== "top" ? pad.top : 0,
          bottom: last && where !== "bottom" ? pad.bottom : 0,
        });
      } else {
        geo[i] = { left: at, top: y0, width: len, height: y1 - y0 };
        bases.push({
          left: first ? pad.left : 0,
          right: last && where !== "right" ? pad.right : 0,
          top: where === "top" ? 0 : pad.top,
          bottom: where === "bottom" ? 0 : pad.bottom,
        });
      }
      at += len + Math.max(0, opts.gap);
      const c = cells[i] as HTMLDivElement;
      const g = geo[i] as Cell;
      c.style.left = `${g.left}px`;
      c.style.top = `${g.top}px`;
      c.style.width = `${g.width}px`;
      c.style.height = `${g.height}px`;
    }
  }

  // The plots, made in their cells at the size the stack gives them.
  place();
  const plots: StackablePlot[] = entries.map((make, i) =>
    make(cells[i] as HTMLDivElement),
  );
  // Each plot measured its cell when it was made.
  const sizes = geo.map((g) => ({ width: g.width, height: g.height }));

  /** The legend of the plots' entries, laid out for the stack, or null. */
  function measureLegend(): LegendBox | null {
    const where = opts.legendPosition;
    if (where === "none") return null;
    const merged = mergeLegends(plots.map((p) => p.stackLegend?.() ?? null));
    if (!merged) return null;
    const pad = themePadding(theme);
    const box = layoutLegend({
      items: merged.items,
      title: merged.title,
      position: where,
      maxWidth:
        where === "right"
          ? Math.max(0, Math.min(240, 0.3 * width))
          : Math.max(0, width - pad.left - pad.right),
      maxHeight:
        where === "right"
          ? Math.max(0, height - pad.top - pad.bottom)
          : Math.max(0, Math.min(120, 0.3 * height)),
      theme,
    });
    return box.width > 0 && box.height > 0 ? box : null;
  }

  function drawLegendLayer() {
    legendLayer.replaceChildren();
    legendLayer.setAttribute("width", String(width));
    legendLayer.setAttribute("height", String(height));
    if (!legendBox) return;
    let x = legendSpot.x;
    // Over or under vertical plots, the legend starts where they do.
    if (opts.legendPosition !== "right" && vertical()) {
      const area = stackArea();
      if (area) x = Math.max(x, area.left);
    }
    drawLegend(legendLayer, legendBox, {
      x,
      y: legendSpot.y,
      active: emphasis.active,
      onHover: (key) => emphasis.hover(key),
      onClick: (key) => emphasis.click(key),
    });
  }

  /** Give each plot its cell's size, where it changed. */
  function resizePlots() {
    plots.forEach((p, i) => {
      const g = geo[i] as Cell;
      const s = sizes[i] as { width: number; height: number };
      if (s.width === g.width && s.height === g.height) return;
      s.width = g.width;
      s.height = g.height;
      p.resize(g.width, g.height);
    });
  }

  /**
   * Line the plot areas up on the shared axis: send each plot the padding
   * that moves its area to where the others are, measure again, and stop
   * when they agree. A plot whose margins change with its size, such as a
   * square Hi-C map, takes a round or two.
   */
  function align() {
    for (let round = 0; round < ALIGN_ROUNDS; round += 1) {
      const v = vertical();
      const sides = plots.map((p, i): AlignSide | null => {
        const a = p.plotArea?.();
        const pad = pads[i];
        if (!a || !pad) return null;
        return v
          ? {
              start: a.left,
              length: a.width,
              padStart: pad.left,
              padEnd: pad.right,
            }
          : {
              start: a.top,
              length: a.height,
              padStart: pad.top,
              padEnd: pad.bottom,
            };
      });
      const base = bases[0];
      const cell = v ? (geo[0]?.width ?? 0) : (geo[0]?.height ?? 0);
      const want = base
        ? alignPadding(
            sides,
            cell,
            v ? [base.left, base.right] : [base.top, base.bottom],
          )
        : sides.map(() => null);
      let changed = false;
      plots.forEach((p, i) => {
        const b = bases[i];
        if (!b) return;
        const w = want[i];
        const next: PlotPadding = w
          ? v
            ? { ...b, left: w[0], right: w[1] }
            : { ...b, top: w[0], bottom: w[1] }
          : { ...b };
        if (samePadding(pads[i], next)) return;
        pads[i] = next;
        p.setOptions({ theme: { padding: next } });
        changed = true;
      });
      if (!changed) break;
    }
  }

  /** Whether the lined-up plot areas no longer line up, as after a zoom. */
  function misaligned(): boolean {
    let lo: number | null = null;
    let hi: number | null = null;
    for (const p of plots) {
      const a = p.plotArea?.();
      if (!a) continue;
      const s = vertical() ? a.left : a.top;
      const e = s + (vertical() ? a.width : a.height);
      if (lo === null || hi === null) {
        lo = s;
        hi = e;
      } else if (
        Math.abs(s - lo) >= ALIGN_SLACK ||
        Math.abs(e - hi) >= ALIGN_SLACK
      ) {
        return true;
      }
    }
    return false;
  }

  /** The range plot `i` shows on the shared axis, or null. */
  function rangeOf(i: number): [number, number] | null {
    const d = plots[i]?.plotArea?.()[shared()];
    return isRange(d) ? [d[0], d[1]] : null;
  }

  /** The union of the plots' ranges, of those that keep to their own first. */
  function unionHome(): [number, number] | null {
    const fixed = homes.filter((_, i) => !plots[i]?.plotArea?.().anyRange);
    return unionRange(fixed) ?? unionRange(homes);
  }

  /** Read the range each plot shows with its data, and their union. */
  function readHomes() {
    homes = plots.map((_, i) => rangeOf(i));
    home = unionHome();
  }

  /** Show `d` on the shared axis of every plot that takes a range, but `skip`. */
  function send(d: [number, number] | null, skip = -1) {
    if (!d) return;
    current = [d[0], d[1]];
    const key = keyOf(shared());
    const each = (range: [number, number], but: number) =>
      plots.forEach((p, i) => {
        if (i !== but && homes[i]) p.setOptions({ [key]: range });
      });
    sending = true;
    try {
      each(current, skip);
      // A plot that cannot show all of the range, as a map at its edge or
      // a plot that does not zoom, shows less: the others follow it.
      for (let i = 0; i < plots.length; i += 1) {
        const r = homes[i] ? rangeOf(i) : null;
        if (!r || sameRange(r, current) || plots[i]?.plotArea?.().anyRange) {
          continue;
        }
        current = r;
        each(r, i);
        break;
      }
    } finally {
      sending = false;
    }
  }

  /** The first plot with a range on `axis`, else the first lined up; or -1. */
  function leadOf(axis: "x" | "y"): number {
    let fallback = -1;
    for (let i = 0; i < plots.length; i += 1) {
      const a = plots[i]?.plotArea?.();
      if (!a) continue;
      if (isRange(a[axis])) return i;
      if (fallback < 0) fallback = i;
    }
    return fallback;
  }

  /** A plot reported a view of its own: show it in the others, and pass it up. */
  function plotView(i: number, view: AxisView) {
    if (sending || destroyed) return;
    const axis = shared();
    const d = view[axis];
    const up: AxisView = {};
    if (isRange(d) && homes[i]) {
      // A plot back at its own home, or out past the union, was reset:
      // every plot goes back to the union.
      if (home && (sameRange(d, homes[i]) || covers(d, home))) {
        // A reset in one plot resets the others, on both axes.
        sending = true;
        try {
          plots.forEach((p, j) => {
            if (j !== i) p.resetView?.();
          });
        } finally {
          sending = false;
        }
        send(home, sameRange(home, d) ? i : -1);
      } else {
        send(d, i);
      }
      if (current) up[axis] = [current[0], current[1]];
    }
    const other = across();
    const o = view[other];
    if (isRange(o) && i === leadOf(other)) up[other] = [o[0], o[1]];
    if (up.x || up.y) opts.onView?.(up);
    // A plot whose margins follow its view, as a Hi-C map's tick labels
    // do, may have moved its area.
    if (misaligned()) align();
  }

  /** Pass the leaf order of the first plot that gives one to the others. */
  function syncOrder() {
    let order: number[] | null = null;
    for (const p of plots) {
      const o = p.leafOrder?.();
      if (o) {
        order = vertical() ? o.columns : o.rows;
        break;
      }
    }
    for (const p of plots) p.setOrder?.(order);
  }

  /** Lay the stack out for its size: legend, cells, sizes and padding. */
  function layout() {
    legendBox = measureLegend();
    place();
    resizePlots();
    align();
    drawLegendLayer();
  }

  /** The area the plots line up on, in the stack's element. */
  function stackArea(): PlotArea | null {
    const s = shared();
    const o = across();
    const i = leadOf(s);
    const j = leadOf(o);
    const a = i >= 0 ? plots[i]?.plotArea?.() : undefined;
    const b = j >= 0 ? plots[j]?.plotArea?.() : undefined;
    if (!a || !b) return null;
    const ga = geo[i] as Cell;
    const gb = geo[j] as Cell;
    const out: PlotArea = vertical()
      ? {
          left: ga.left + a.left,
          width: a.width,
          top: gb.top + b.top,
          height: b.height,
        }
      : {
          top: ga.top + a.top,
          height: a.height,
          left: gb.left + b.left,
          width: b.width,
        };
    if (current) out[s] = [current[0], current[1]];
    const od = b[o];
    if (isRange(od)) out[o] = [od[0], od[1]];
    return out;
  }

  /** Line the stack up again after a plot's data or options changed. */
  function refresh(i: number, data: boolean, options?: unknown) {
    if (destroyed) return;
    const given = (options as { theme?: { padding?: unknown } } | undefined)
      ?.theme;
    // The plot's own padding replaced the stack's: send it again.
    if (given && "padding" in given) pads[i] = null;
    if (data) {
      // New data shows all of it: its range joins the others'.
      homes[i] = rangeOf(i);
      home = unionHome();
      send(home);
    }
    syncOrder();
    layout();
  }

  // Each plot reports its views to the stack, and leaves its legend to it.
  plots.forEach((p, i) => {
    const b = bases[i] as PlotPadding;
    pads[i] = { ...b };
    p.setOptions({
      onView: (view: AxisView) => plotView(i, view),
      ...(p.stackLegend ? { legendPosition: "none" } : {}),
      theme: { padding: pads[i] },
    });
  });
  syncOrder();
  layout();
  readHomes();
  send(opts[keyOf(shared())] ?? home);
  if (misaligned()) align();

  // The handles the stack gives out: each plot's own, with setData and
  // setOptions lining the stack up after them.
  const handles: StackablePlot[] = plots.map(
    (p, i) =>
      new Proxy(p, {
        get(target, key) {
          if (key === "setData") {
            return (data: Parameters<StackablePlot["setData"]>[0]) => {
              target.setData(data);
              refresh(i, true);
            };
          }
          if (key === "setOptions") {
            return (options: Parameters<StackablePlot["setOptions"]>[0]) => {
              target.setOptions(options);
              refresh(i, false, options);
            };
          }
          return Reflect.get(target, key, target);
        },
      }),
  );

  /** Send a range given to the stack to the plots it belongs to. */
  function takeDomain(next: Partial<StackOptions>) {
    for (const axis of ["x", "y"] as const) {
      const d = next[keyOf(axis)];
      if (!isRange(d)) continue;
      if (axis === shared()) {
        send([d[0], d[1]]);
      } else {
        const j = leadOf(axis);
        const a = j >= 0 ? plots[j]?.plotArea?.() : undefined;
        if (a && isRange(a[axis])) {
          plots[j]?.setOptions({ [keyOf(axis)]: [d[0], d[1]] });
        }
      }
    }
    if (misaligned()) align();
  }

  const instance: StackInstance = {
    get plots() {
      return handles;
    },
    setData() {
      // A stack has no data of its own: each plot has its data.
    },
    setOptions(next) {
      if (onlyDomain(next)) {
        takeDomain(next);
        return;
      }
      const prev = opts;
      opts = mergeOptions(opts, next);
      theme = resolveTheme(opts.theme);
      if (opts.direction !== prev.direction) {
        // The shared axis changed: every padding and range starts again.
        pads.fill(null);
        place();
        plots.forEach((p, i) => {
          pads[i] = { ...(bases[i] as PlotPadding) };
          p.setOptions({ theme: { padding: pads[i] } });
        });
        syncOrder();
        layout();
        readHomes();
        send(home);
      } else {
        layout();
      }
      if (next && ("xDomain" in next || "yDomain" in next)) takeDomain(next);
    },
    resize(w, h) {
      width = w;
      height = h;
      layout();
    },
    plotArea() {
      return stackArea() ?? { left: 0, top: 0, width: width, height: height };
    },
    leafOrder() {
      for (const p of plots) {
        const o = p.leafOrder?.();
        if (o) return o;
      }
      return null;
    },
    stackLegend() {
      return mergeLegends(plots.map((p) => p.stackLegend?.() ?? null));
    },
    focusGroup(key) {
      for (const p of plots) p.focusGroup?.(key);
    },
    resetView() {
      sending = true;
      try {
        for (const p of plots) p.resetView?.();
      } finally {
        sending = false;
      }
      send(home);
      if (misaligned()) align();
    },
    exportSVG() {
      const doc = document.implementation.createDocument(SVG_NS, "svg", null);
      const root = doc.documentElement as unknown as SVGSVGElement;
      root.setAttribute("width", String(width));
      root.setAttribute("height", String(height));
      root.setAttribute("viewBox", `0 0 ${width} ${height}`);
      const bg = doc.createElementNS(SVG_NS, "rect");
      bg.setAttribute("width", String(width));
      bg.setAttribute("height", String(height));
      bg.setAttribute("fill", plainColour(theme.background, el) ?? "none");
      root.appendChild(bg);
      const parser = new DOMParser();
      plots.forEach((p, i) => {
        const text = p.exportSVG?.();
        if (!text) return;
        const child = parser.parseFromString(text, "image/svg+xml");
        const svg = child.documentElement;
        if (svg.localName !== "svg" || child.querySelector("parsererror")) {
          return;
        }
        const g = geo[i] as Cell;
        svg.setAttribute("x", String(g.left));
        svg.setAttribute("y", String(g.top));
        root.appendChild(doc.importNode(svg, true));
      });
      if (legendLayer.firstChild) {
        const legend = doc.createElementNS(SVG_NS, "g");
        legend.setAttribute("data-plotomics-stack-legend", "");
        for (const node of Array.from(legendLayer.childNodes)) {
          legend.appendChild(doc.importNode(node, true));
        }
        resolvePageColours(legend, el);
        root.appendChild(legend);
      }
      return serializeSVG(root);
    },
    async exportPNG(scale = 2) {
      const k = dpr() * scale;
      const out = document.createElement("canvas");
      out.width = Math.max(1, Math.round(width * k));
      out.height = Math.max(1, Math.round(height * k));
      const ctx = out.getContext("2d");
      if (!ctx) return null;
      if (setCanvasColour(ctx, "fillStyle", theme.background, el)) {
        ctx.fillRect(0, 0, out.width, out.height);
      }
      // One plot at a time: each draws its own image, at its place.
      for (let i = 0; i < plots.length; i += 1) {
        const png = await plots[i]?.exportPNG?.(scale);
        if (!png) continue;
        const bitmap = await createImageBitmap(png);
        const g = geo[i] as Cell;
        ctx.drawImage(
          bitmap,
          Math.round(g.left * k),
          Math.round(g.top * k),
          Math.round(g.width * k),
          Math.round(g.height * k),
        );
        bitmap.close();
      }
      if (legendLayer.firstChild) {
        const image = await svgImage(
          legendLayer,
          { x: 0, y: 0, width, height },
          out.width,
          out.height,
          el,
        );
        if (image) ctx.drawImage(image, 0, 0, out.width, out.height);
      }
      return new Promise((resolve, reject) => {
        try {
          out.toBlob(resolve, "image/png");
        } catch (err) {
          reject(err);
        }
      });
    },
    destroy() {
      destroyed = true;
      for (const p of plots) p.destroy();
      frame.remove();
      releaseContainer(el);
    },
  };
  return guardDestroy(instance);
};

// Pure, so a bundle that takes only the helpers above leaves the stack out.
const titledStack = /* @__PURE__ */ withTitles(createUntitledStack);

/**
 * Stack plots on a shared axis, with one legend and one export.
 *
 * Each entry of `plots` makes a plot in the element it is given. In a
 * vertical stack (the default) the plots go one under the other and line
 * up on the x axis; in a horizontal stack they go side by side and line up
 * on the y axis. A zoom or a pan in a plot that shares the axis moves the
 * others, and a double-click in any of them shows all the data again. The
 * stack takes `title`, `subtitle` and `caption` as every plot does, and its
 * `exportSVG()` and `exportPNG()` give one image of every plot and the
 * legend.
 *
 * ```ts
 * const stack = createStack(el, {
 *   plots: [
 *     (cell) => createTrack(cell, { data: { columns: { y: columnSums } } }),
 *     (cell) => createHeatmap(cell, { data: matrix }),
 *   ],
 *   sizes: [1, 4],
 * });
 * const png = await stack.exportPNG();
 * ```
 *
 * The stack sets the padding of each plot, and the plots fill their cells:
 * resize the stack, not the plots.
 */
export function createStack(el: HTMLElement, spec: StackSpec): StackInstance {
  const { plots, ...options } = spec;
  return titledStack(el, {
    options: { ...options, plots: plots ?? [] } as Partial<StackSetup>,
  });
}
