/**
 * Track: bars, a line or an area of values along an axis of positions,
 * such as a column sum over a heatmap, a sample covariate, or read
 * coverage over a Hi-C map.
 *
 * The positions are numbers (`columns.x`), or with no `x` the items in
 * order: item `i` takes the slot `[i, i + 1]`, as column `i` of a heatmap
 * does, so a track of one value per column lines up with the columns in a
 * stack (see `createStack`). A horizontal track (the default) runs the
 * positions left to right and the values up; a vertical track runs the
 * positions top to bottom, as the rows of a heatmap, and the values to the
 * right.
 *
 * The marks are drawn on a canvas. Where the items in view outnumber the
 * pixels along the axis, each pixel column draws the extremes of the items
 * under it: the lowest and highest value, and for a line the first and
 * last too, so a peak of one point in a million still shows. The tooltip
 * reads the exact item under the pointer, found by a binary search. The
 * axes, the legend and the hover mark are an SVG overlay.
 *
 * The wheel zooms the positions and a drag pans them; a double-click or the
 * reset button shows all of them again. A zoom reports the range in view
 * through `onView`, and `xDomain` (or `yDomain` for a vertical track) shows
 * a range given from outside.
 *
 * ## Data
 * - `columns.y`      `number[]`  the value of each item (required)
 * - `columns.x`      `number[]`  the position of each item; left out, the
 *   items take the slots 0, 1, 2 and on, in order
 * - `columns.label`  `string[]`  a name per item, for the tooltip and the
 *   slot labels
 * - `columns.group`  `string[]`  a group per item: the bars take the
 *   colour of their group, with a legend
 * - `meta.groups`    `string[]`  the group order; the order of first
 *   appearance when left out
 *
 * A missing value (null or NaN) draws nothing, and a line breaks there. A
 * missing or infinite position leaves its item out.
 */
import {
  type PlotomicsData,
  type PlotomicsFactory,
  type PlotomicsInstance,
  type PlotomicsTheme,
  type LegendBox,
  type LegendItem,
  type LegendPosition,
  type Tooltip,
  resolveTheme,
  textSizes,
  textWidth,
  createTooltip,
  createPlotBox,
  measure,
  releaseContainer,
  dpr,
  serializeSVG,
  padSVG,
  compositePNG,
  categoricalColors,
  layoutLegend,
  drawLegend,
  createEmphasis,
  fromLegend,
  FADED_OPACITY,
  axisStyle,
  fitDomainTicks,
  domainTicks,
  formatTicks,
  formatValue,
  fitText,
  createResetButton,
} from "../core/index.js";
import {
  type AxisView,
  type PlotArea,
  type StackLegend,
  covers,
  isRange,
  onlyDomain,
  sameRange,
} from "../core/stack.js";
import { type TitleOptions, titleGaps, withTitles } from "../core/titles.js";
import { placeAxisTitle } from "../core/axis.js";
import { guardDestroy } from "../core/dom.js";
import { hideUnreadableColours, setCanvasColour } from "../core/paint.js";

/** How a track draws its values. */
export type TrackType = "bar" | "line" | "area";
/** Which way a track runs its positions. */
export type TrackOrientation = "horizontal" | "vertical";

export interface TrackOptions extends TitleOptions {
  /** "bar" (the default), "line" or "area". */
  type: TrackType;
  /**
   * "horizontal" (the default) runs the positions left to right and the
   * values up the y axis; "vertical" runs the positions top to bottom and
   * the values right along the x axis, for a track beside the rows of a
   * heatmap.
   */
  orientation: TrackOrientation;
  /**
   * The colour of the marks when the data has no `group` column. `null`
   * takes the first colour of `theme.categorical`.
   */
  color: string | null;
  /**
   * The range of the x axis shown: the positions of a horizontal track,
   * the values of a vertical one. `null` shows all the positions, and the
   * values from 0 (for bars and areas) to the largest. A stack sets it on
   * the axis it shares. A zoom, a pan, a reset or new data moves the
   * positions again.
   */
  xDomain: [number, number] | null;
  /** The range of the y axis shown, as `xDomain`. */
  yDomain: [number, number] | null;
  /** The x axis title; empty for none. */
  xLabel: string;
  /** The y axis title; empty for none. */
  yLabel: string;
  /**
   * Draw the axis of the positions with its tick labels. `null` (the
   * default) draws it for numeric positions and leaves it out for items in
   * order, whose slots the plot next to the track labels, as a heatmap
   * labels its columns.
   */
  positionAxis: boolean | null;
  /** Zoom the positions with the wheel and pan them by drag. */
  zoom: boolean;
  /**
   * Where the legend of the groups goes: "right" (the default), "top",
   * "bottom" or "none". In a stack the stack draws it.
   */
  legendPosition: LegendPosition;
  /** The legend title; empty for none. */
  legendTitle: string;
  /**
   * Called with the range of the positions in view after the user zooms,
   * pans or resets the view: `{ x }` for a horizontal track, `{ y }` for a
   * vertical one. JavaScript only.
   */
  onView: ((view: AxisView) => void) | null;
  theme: Partial<PlotomicsTheme>;
}

/** The handle {@link createTrack} returns. */
export interface TrackInstance extends PlotomicsInstance<TrackOptions> {
  /** Show all the positions again, as a double-click does. */
  resetView(): void;
  /**
   * Where the track draws its marks in its element, and the range of the
   * positions in view, as `x` (horizontal) or `y` (vertical).
   */
  plotArea(): PlotArea;
  /**
   * Draw the items in `order` along the positions: `order[k]` is the item
   * that takes slot k. For a track of items in order only, such as one
   * value per column of a clustermap that follows its leaf order. `null`
   * draws them in data order. A track with an order set does not zoom,
   * since the plot whose order it follows draws every item.
   */
  setOrder(order: readonly number[] | null): void;
  /** The legend entries of the groups, for a stack; null without groups. */
  stackLegend(): StackLegend | null;
  /** Fade the groups other than `key`; null for none. */
  focusGroup(key: string | null): void;
}

export const defaultTrackOptions: TrackOptions = {
  type: "bar",
  orientation: "horizontal",
  color: null,
  xDomain: null,
  yDomain: null,
  xLabel: "",
  yLabel: "",
  positionAxis: null,
  zoom: true,
  legendPosition: "right",
  legendTitle: "",
  onView: null,
  theme: {},
};

const SVG_NS = "http://www.w3.org/2000/svg";
/** The share of the positions a full zoom-in still shows. */
const MIN_ZOOM_SHARE = 1e-4;
/** Opacity of an area's fill under its line. */
const AREA_FILL_OPACITY = 0.35;

// ---------------------------------------------------------------------------
// Pure helpers (unit-tested without a DOM; see test/track.test.ts)
// ---------------------------------------------------------------------------

/** A numeric column as numbers: null and undefined become NaN. */
export function numbers(
  col: ArrayLike<unknown> | undefined,
): ArrayLike<number> {
  if (!col) return new Float64Array(0);
  if (ArrayBuffer.isView(col)) return col as unknown as ArrayLike<number>;
  const out = new Float64Array(col.length);
  for (let i = 0; i < col.length; i += 1) {
    const v = col[i];
    out[i] = typeof v === "number" ? v : Number.NaN;
  }
  return out;
}

/** Whether the finite values of `a` rise or stay, with no missing one. */
export function isAscending(a: ArrayLike<number>): boolean {
  let prev = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < a.length; i += 1) {
    const v = a[i] as number;
    if (!Number.isFinite(v) || v < prev) return false;
    prev = v;
  }
  return true;
}

/** The first index in sorted `a` whose value is `v` or more. */
export function lowerBound(a: ArrayLike<number>, v: number, n = a.length) {
  let lo = 0;
  let hi = n;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if ((a[mid] as number) < v) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** The index in sorted `a` of the value nearest `v`; -1 for an empty `a`. */
export function nearestIndex(a: ArrayLike<number>, v: number, n = a.length) {
  if (n <= 0) return -1;
  const i = lowerBound(a, v, n);
  if (i <= 0) return 0;
  if (i >= n) return n - 1;
  return v - (a[i - 1] as number) <= (a[i] as number) - v ? i - 1 : i;
}

/** The smallest step between two neighbours of sorted `a` above 0; 1 with none. */
export function smallestStep(a: ArrayLike<number>, n = a.length): number {
  let step = Number.POSITIVE_INFINITY;
  for (let i = 1; i < n; i += 1) {
    const d = (a[i] as number) - (a[i - 1] as number);
    if (d > 0 && d < step) step = d;
  }
  return Number.isFinite(step) ? step : 1;
}

/**
 * The range of values an axis shows when none is given: from the lowest to
 * the highest finite value, out to the round ticks just past them, with 0
 * in it for bars and areas, which rise from 0. A flat line gets a unit on
 * each side. [0, 1] with no value.
 */
export function valueRange(
  values: ArrayLike<number>,
  fromZero: boolean,
): [number, number] {
  let lo = Number.POSITIVE_INFINITY;
  let hi = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < values.length; i += 1) {
    const v = values[i] as number;
    if (!Number.isFinite(v)) continue;
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  if (!(hi >= lo)) return [0, 1];
  if (fromZero) {
    lo = Math.min(0, lo);
    hi = Math.max(0, hi);
  }
  if (hi === lo) return fromZero ? [0, 1] : [lo - 1, hi + 1];
  const { step } = domainTicks(lo, hi, 4);
  if (step > 0) {
    // A bound already on a tick stays there; adding 0 turns -0 into 0.
    lo = Math.floor(lo / step + 1e-9) * step + 0;
    hi = Math.ceil(hi / step - 1e-9) * step + 0;
  }
  return [lo, hi];
}

/** Per pixel column extremes of the items in view; see {@link reduceColumns}. */
export interface ColumnExtremes {
  /** Items under each column. */
  count: Int32Array;
  min: Float64Array;
  max: Float64Array;
  /** The value of the first and the last item of each column. */
  first: Float64Array;
  last: Float64Array;
  /** The slot of the item with the largest absolute value of each column. */
  peak: Int32Array;
}

/**
 * The extremes of the items of slots `from` to `to` (excluded) under each
 * of `columns` pixel columns, where `columnOf(slot)` gives the column of a
 * slot (or one off the range, to skip it) and `valueAt(slot)` its value. A
 * missing value is skipped. One pass over the items.
 */
export function reduceColumns(
  from: number,
  to: number,
  columns: number,
  columnOf: (slot: number) => number,
  valueAt: (slot: number) => number,
  into?: ColumnExtremes,
): ColumnExtremes {
  const n = Math.max(0, Math.floor(columns));
  const out =
    into && into.count.length === n
      ? into
      : {
          count: new Int32Array(n),
          min: new Float64Array(n),
          max: new Float64Array(n),
          first: new Float64Array(n),
          last: new Float64Array(n),
          peak: new Int32Array(n),
        };
  out.count.fill(0);
  for (let s = from; s < to; s += 1) {
    const c = columnOf(s);
    if (!(c >= 0 && c < n)) continue;
    const v = valueAt(s);
    if (!Number.isFinite(v)) continue;
    if (out.count[c] === 0) {
      out.min[c] = v;
      out.max[c] = v;
      out.first[c] = v;
      out.peak[c] = s;
    } else {
      if (v < (out.min[c] as number)) out.min[c] = v;
      if (v > (out.max[c] as number)) out.max[c] = v;
      const p = out.peak[c] as number;
      if (Math.abs(v) > Math.abs(valueAt(p))) out.peak[c] = s;
    }
    out.last[c] = v;
    out.count[c] = (out.count[c] as number) + 1;
  }
  return out;
}

/** The groups of the items in the order given, else in order of first appearance. */
export function trackGroups(
  group: ArrayLike<unknown> | undefined,
  given: unknown,
): string[] {
  if (Array.isArray(given) && given.length) {
    return given.filter((g) => g != null).map((g) => String(g));
  }
  if (!group) return [];
  const seen = new Set<string>();
  for (let i = 0; i < group.length; i += 1) {
    const g = group[i];
    if (g == null || g === "") continue;
    seen.add(String(g));
  }
  return [...seen];
}

// ---------------------------------------------------------------------------
// Model: the items in position order
// ---------------------------------------------------------------------------

interface TrackModel {
  /** Items drawn: the slots along the axis. */
  n: number;
  /** Whether the positions are the slots themselves (no `x`). */
  indexed: boolean;
  /** The position of each slot; null when indexed (slot s is at s + 0.5). */
  pos: ArrayLike<number> | null;
  /** The value of each slot. */
  val: ArrayLike<number>;
  /** The item of each slot; null when slot s holds item s. */
  item: Uint32Array | null;
  /** The group index of each slot, -1 for none; null without groups. */
  group: Int32Array | null;
  groups: string[];
  /** The width of a bar, in units of position. */
  step: number;
}

function buildModel(
  data: PlotomicsData,
  order: readonly number[] | null,
): TrackModel {
  const y = numbers(data.columns.y as ArrayLike<unknown> | undefined);
  const total = y.length;
  const xCol = data.columns.x as ArrayLike<unknown> | undefined;
  const x = xCol && xCol.length === total ? numbers(xCol) : null;
  let item: Uint32Array | null = null;
  let pos: ArrayLike<number> | null = null;
  let n = total;
  if (!x) {
    // Items in order, or in the order given when it names each item once.
    if (order && order.length === total) {
      const seen = new Uint8Array(total);
      let ok = true;
      for (const k of order) {
        if (!(Number.isInteger(k) && k >= 0 && k < total) || seen[k]) {
          ok = false;
          break;
        }
        seen[k] = 1;
      }
      if (ok) item = Uint32Array.from(order);
    }
  } else if (isAscending(x)) {
    pos = x;
  } else {
    // Sort once by position; an item with no position is left out.
    const keep: number[] = [];
    for (let i = 0; i < total; i += 1) {
      if (Number.isFinite(x[i] as number)) keep.push(i);
    }
    keep.sort((a, b) => (x[a] as number) - (x[b] as number) || a - b);
    item = Uint32Array.from(keep);
    n = keep.length;
    const p = new Float64Array(n);
    for (let s = 0; s < n; s += 1) p[s] = x[item[s] as number] as number;
    pos = p;
  }
  let val: ArrayLike<number> = y;
  if (item) {
    const v = new Float64Array(n);
    for (let s = 0; s < n; s += 1) v[s] = y[item[s] as number] as number;
    val = v;
  }
  const groupCol = data.columns.group as ArrayLike<unknown> | undefined;
  const groups = trackGroups(groupCol, data.meta?.groups);
  let group: Int32Array | null = null;
  if (groupCol && groupCol.length === total && groups.length) {
    const index = new Map(groups.map((g, k) => [g, k]));
    group = new Int32Array(n);
    for (let s = 0; s < n; s += 1) {
      const g = groupCol[item ? (item[s] as number) : s];
      group[s] = g == null ? -1 : (index.get(String(g)) ?? -1);
    }
  }
  return {
    n,
    indexed: !x,
    pos,
    val,
    item,
    group,
    groups,
    step: pos ? smallestStep(pos, n) : 1,
  };
}

/** The range of positions that shows every item, for `type`. */
function homeOf(m: TrackModel, type: TrackType): [number, number] {
  if (m.indexed || !m.pos) return [0, Math.max(1, m.n)];
  if (m.n === 0) return [0, 1];
  const lo = m.pos[0] as number;
  const hi = m.pos[m.n - 1] as number;
  const half = type === "bar" ? m.step / 2 : 0;
  if (hi - lo + 2 * half <= 0) return [lo - 0.5, hi + 0.5];
  return [lo - half, hi + half];
}

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

function mergeOptions(
  base: TrackOptions,
  next?: Partial<TrackOptions>,
): TrackOptions {
  if (!next) return { ...base };
  return { ...base, ...next, theme: { ...base.theme, ...(next.theme ?? {}) } };
}

function escapeHTML(s: string): string {
  return s.replace(/[&<>"']/g, (c) =>
    c === "&"
      ? "&amp;"
      : c === "<"
        ? "&lt;"
        : c === ">"
          ? "&gt;"
          : c === '"'
            ? "&quot;"
            : "&#39;",
  );
}

const createUntitled: PlotomicsFactory<TrackOptions, TrackInstance> = (
  el,
  initial,
) => {
  let opts = mergeOptions(defaultTrackOptions, initial.options);
  let theme = resolveTheme(opts.theme);
  let sizes = textSizes(theme);
  let data: PlotomicsData = initial.data ?? { columns: {} };
  let order: readonly number[] | null = null;
  let model = buildModel(data, order);
  let home = homeOf(model, opts.type);
  /** The positions in view. */
  let view: [number, number] = [home[0], home[1]];
  /** The widest range zooming out reaches: home, or a wider one given. */
  let outer: [number, number] = [home[0], home[1]];
  /** The widest range given from outside since the data came; null for none. */
  let given: [number, number] | null = null;
  let values = valueRange(model.val, opts.type !== "line");

  let width = 0;
  let height = 0;
  const margin = { top: 6, right: 8, bottom: 6, left: 8 };
  /** The widest position tick label since the data or size changed. */
  let tickRoom = 0;
  let legendBox: LegendBox | null = null;
  let hoverSlot = -1;
  let focused: string | null = null;

  el.style.position = el.style.position || "relative";
  const canvas = document.createElement("canvas");
  canvas.style.cssText = "position:absolute;left:0;top:0;display:block;";
  const svg = document.createElementNS(SVG_NS, "svg") as SVGSVGElement;
  svg.style.cssText =
    "position:absolute;inset:0;pointer-events:none;overflow:visible;";
  // The hover mark, over the marks and out of the exports.
  const hoverLayer = document.createElementNS(SVG_NS, "svg") as SVGSVGElement;
  hoverLayer.style.cssText =
    "position:absolute;inset:0;pointer-events:none;overflow:visible;";
  const plot = createPlotBox(el);
  let outerW = 0;
  let outerH = 0;
  function fitBox(w = outerW, h = outerH) {
    outerW = w;
    outerH = h;
    ({ width, height } = plot.fit(w, h, theme));
  }
  plot.box.append(canvas, svg, hoverLayer);
  const tooltip: Tooltip = createTooltip(el, theme);
  const resetButton = createResetButton(
    plot.box,
    el,
    () => resetView(),
    () => canvas,
  );
  const emphasis = createEmphasis(() => draw());

  const horizontal = () => opts.orientation !== "vertical";
  const posKey = () => (horizontal() ? "xDomain" : "yDomain");
  const valKey = () => (horizontal() ? "yDomain" : "xDomain");
  const showPositions = () =>
    opts.positionAxis ?? (!model.indexed && model.n > 0);
  const canZoom = () => opts.zoom && order === null && model.n > 0;
  /** The value range drawn: the one given, else the data's. */
  const valueDomain = (): [number, number] => {
    const given = opts[valKey()];
    return isRange(given) ? given : values;
  };
  /**
   * Whether the view shows less than all the positions: less than the
   * widest range given from outside, as a stack gives the extent of the map
   * under the track, else less than the track's own.
   */
  const zoomed = () => !covers(view, given ?? home);
  const posAt = (s: number) => (model.pos ? (model.pos[s] as number) : s + 0.5);

  // ---- geometry: the data rect in the plot box ----
  const rectW = () => Math.max(1, width - margin.left - margin.right);
  const rectH = () => Math.max(1, height - margin.top - margin.bottom);
  /** Length in px of the positions' axis, and of the values' axis. */
  const lenP = () => (horizontal() ? rectW() : rectH());
  const lenV = () => (horizontal() ? rectH() : rectW());
  /** Px along the positions' axis, from the start of the rect. */
  const alongOf = (p: number) => ((p - view[0]) / (view[1] - view[0])) * lenP();
  /** Px along the values' axis, from the value axis' low end. */
  const acrossOf = (v: number) => {
    const [d0, d1] = valueDomain();
    return ((v - d0) / (d1 - d0)) * lenV();
  };
  /** A point (along, across) in px of the plot box. */
  function toBox(u: number, w: number): [number, number] {
    return horizontal()
      ? [margin.left + u, margin.top + rectH() - w]
      : [margin.left + w, margin.top + u];
  }
  /** The position under a point of the plot box, or null off the rect. */
  function positionAt(x: number, y: number): number | null {
    const u = horizontal() ? x - margin.left : y - margin.top;
    const w = horizontal() ? y - margin.top : x - margin.left;
    if (u < 0 || u > lenP() || w < 0 || w > lenV()) return null;
    return view[0] + (u / lenP()) * (view[1] - view[0]);
  }

  // ---- colours and legend ----
  const groupColors = () =>
    categoricalColors(theme.categorical, model.groups.length);
  const markColor = () =>
    opts.color ?? theme.categorical[0] ?? theme.foreground;
  const legendShape = () => (opts.type === "line" ? "line" : "square");
  function legendItems(): LegendItem[] {
    const colors = groupColors();
    return model.groups.map((g, k) => ({
      key: g,
      label: g,
      color: colors[k] ?? theme.muted,
      shape: legendShape(),
    }));
  }
  const active = () => emphasis.active ?? focused;

  // ---- ticks and margins ----
  const tw = (s: string, size = sizes.label) =>
    textWidth(s, size, theme.fontFamily);
  function valueTicks() {
    const [d0, d1] = valueDomain();
    const t = fitDomainTicks(d0, d1, lenV(), {
      maxCount: 5,
      minGapPx: horizontal() ? 1.8 * sizes.label : 2.5 * sizes.label + 8,
      endGapPx: sizes.label + 2,
    });
    return { ticks: t.ticks, labels: formatTicks(t.ticks, t.step) };
  }
  function positionTicks() {
    if (!showPositions() || model.n === 0) return { ticks: [], labels: [] };
    if (model.indexed) {
      // A label per slot in view, every k-th where they crowd.
      const s0 = Math.max(0, Math.floor(view[0]));
      const s1 = Math.min(model.n, Math.ceil(view[1]));
      const per = lenP() / Math.max(1, view[1] - view[0]);
      const step = Math.max(
        1,
        Math.ceil((horizontal() ? 3 * sizes.label : 1.4 * sizes.label) / per),
      );
      const ticks: number[] = [];
      const labels: string[] = [];
      const names = data.columns.label as ArrayLike<unknown> | undefined;
      for (let s = s0; s < s1; s += step) {
        const it = model.item ? (model.item[s] as number) : s;
        ticks.push(s + 0.5);
        const name = names?.[it];
        labels.push(name == null ? String(it + 1) : String(name));
      }
      return { ticks, labels };
    }
    const t = fitDomainTicks(view[0], view[1], lenP(), {
      maxCount: 6,
      minGapPx: horizontal() ? 70 : 2 * sizes.label,
    });
    return { ticks: t.ticks, labels: formatTicks(t.ticks, t.step) };
  }

  /** Size the margins for the axes, the titles and the legend. */
  function fitMargins() {
    const ax = axisStyle(theme);
    const tick = ax.tickLength + ax.tickPadding;
    const titleRoom = (s: string) => (s ? 1.4 * sizes.axisTitle + 2 : 0);
    const where = model.groups.length ? opts.legendPosition : "none";
    legendBox = null;
    if (where !== "none") {
      const box = layoutLegend({
        items: legendItems(),
        title: opts.legendTitle,
        position: where,
        shape: legendShape(),
        maxWidth: where === "right" ? 0.35 * width : width - 16,
        maxHeight: where === "right" ? height - 8 : 0.35 * height,
        theme,
      });
      legendBox = box.width > 0 && box.height > 0 ? box : null;
    }
    const lw = legendBox && where === "right" ? legendBox.width + 12 : 0;
    const lt = legendBox && where === "top" ? legendBox.height + 8 : 0;
    const lb = legendBox && where === "bottom" ? legendBox.height + 8 : 0;
    const half = Math.ceil(0.6 * sizes.label);
    const xLabel = opts.xLabel;
    const yLabel = opts.yLabel;
    if (horizontal()) {
      // Values on the left, positions at the bottom.
      // The value labels at the ends sit half over and half under the
      // ends of the axis.
      margin.top = 4 + half + lt;
      margin.bottom =
        (showPositions() ? tick + Math.ceil(1.3 * sizes.label) : half) +
        titleRoom(xLabel) +
        lb;
      const { labels } = valueTicks();
      let widest = 0;
      for (const s of labels) widest = Math.max(widest, tw(s));
      margin.left = Math.ceil(tick + widest + titleRoom(yLabel) + 2);
      margin.right = Math.max(8, half) + lw;
    } else {
      // Positions on the left, values at the bottom.
      margin.top = 4 + half + lt;
      margin.bottom =
        tick + Math.ceil(1.3 * sizes.label) + titleRoom(xLabel) + lb;
      // The last value label is centred on its tick at the right end.
      let last = 0;
      for (const s of valueTicks().labels) last = Math.max(last, tw(s) / 2);
      margin.right = Math.ceil(Math.max(8, last)) + lw;
      if (showPositions()) {
        const { labels } = positionTicks();
        let widest = 0;
        for (const s of labels) widest = Math.max(widest, tw(s));
        tickRoom = Math.max(tickRoom, Math.min(widest, 0.3 * width));
        margin.left = Math.ceil(tick + tickRoom + titleRoom(yLabel) + 2);
      } else {
        // The first value label is centred on its tick at the left end.
        const first = valueTicks().labels[0] ?? "";
        margin.left =
          Math.ceil(Math.max(2, tw(first) / 2)) +
          (yLabel ? titleRoom(yLabel) : 0);
      }
    }
    // A margin takes at most a share of the plot, so the marks keep room.
    margin.left = Math.min(margin.left, Math.floor(0.45 * width));
    margin.bottom = Math.min(margin.bottom, Math.floor(0.6 * height));
  }

  function layoutCanvas() {
    const k = dpr();
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    canvas.width = Math.max(1, Math.round(width * k));
    canvas.height = Math.max(1, Math.round(height * k));
    for (const layer of [svg, hoverLayer]) {
      layer.setAttribute("width", String(width));
      layer.setAttribute("height", String(height));
    }
  }

  // ---- drawing ----
  let columns: ReturnType<typeof reduceColumns> | undefined;

  /** The slots that may show in view: [from, to). */
  function slotsInView(): [number, number] {
    if (model.n === 0) return [0, 0];
    if (!model.pos) {
      return [
        Math.max(0, Math.floor(view[0]) - 1),
        Math.min(model.n, Math.ceil(view[1]) + 1),
      ];
    }
    const half = opts.type === "bar" ? model.step / 2 : 0;
    // One item past each end, so a line runs out to the edge.
    const from = Math.max(
      0,
      lowerBound(model.pos, view[0] - half, model.n) - 1,
    );
    const to = Math.min(
      model.n,
      lowerBound(model.pos, view[1] + half, model.n) + 1,
    );
    return [from, to];
  }

  function draw() {
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const k = canvas.width / Math.max(1, width);
    ctx.setTransform(k, 0, 0, k, 0, 0);
    ctx.clearRect(0, 0, width, height);
    resetButton.place(
      { left: margin.left, top: margin.top, width: rectW(), height: rectH() },
      theme,
    );
    resetButton.show(canZoom() && zoomed());
    if (model.n > 0) drawMarks(ctx);
    drawOverlay();
    drawHover();
  }

  function drawMarks(ctx: CanvasRenderingContext2D) {
    const L = lenP();
    const [from, to] = slotsInView();
    const [d0, d1] = valueDomain();
    const base = acrossOf(Math.min(Math.max(0, d0), d1));
    const val = model.val;
    const on = active();
    const colors = groupColors();
    const fallback = markColor();
    const colorOf = (s: number) => {
      if (!model.group) return fallback;
      const g = model.group[s] as number;
      return g >= 0 ? (colors[g] ?? theme.muted) : theme.muted;
    };
    const fadedOf = (s: number) => {
      if (on === null || !model.group) return false;
      const g = model.group[s] as number;
      return (g >= 0 ? model.groups[g] : null) !== on;
    };

    ctx.save();
    ctx.beginPath();
    if (horizontal()) ctx.rect(margin.left, margin.top, rectW(), rectH());
    else ctx.rect(margin.left, margin.top, rectW(), rectH());
    ctx.clip();

    // Gridlines of the value axis, under the marks.
    const ax = axisStyle(theme);
    if (setCanvasColour(ctx, "strokeStyle", ax.gridColor, el)) {
      ctx.globalAlpha = ax.gridOpacity;
      ctx.lineWidth = ax.gridWidth;
      ctx.beginPath();
      for (const t of valueTicks().ticks) {
        const w = Math.round(acrossOf(t)) + 0.5;
        const [x0, y0] = toBox(0, w);
        const [x1, y1] = toBox(L, w);
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
      }
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    const crowded = to - from > L;
    // Rectangles in (along, across) px: one path per colour and fade.
    const batches = new Map<string, Path2D>();
    const addRect = (
      s: number,
      u0: number,
      u1: number,
      w0: number,
      w1: number,
    ) => {
      const key = `${colorOf(s)}\u0000${fadedOf(s) ? 1 : 0}`;
      let path = batches.get(key);
      if (!path) {
        path = new Path2D();
        batches.set(key, path);
      }
      const [xa, ya] = toBox(u0, w0);
      const [xb, yb] = toBox(u1, w1);
      path.rect(
        Math.min(xa, xb),
        Math.min(ya, yb),
        Math.abs(xb - xa),
        Math.abs(yb - ya),
      );
    };
    const fillBatches = (alpha = 1) => {
      for (const [key, path] of batches) {
        const [colour, faded] = key.split("\u0000");
        if (!setCanvasColour(ctx, "fillStyle", colour, el)) continue;
        ctx.globalAlpha = alpha * (faded === "1" ? FADED_OPACITY : 1);
        ctx.fill(path);
      }
      ctx.globalAlpha = 1;
      batches.clear();
    };

    if (crowded) {
      // More items than pixels: the extremes of each pixel column.
      const span = view[1] - view[0];
      columns = reduceColumns(
        from,
        to,
        Math.ceil(L),
        (s) => Math.floor(((posAt(s) - view[0]) / span) * L),
        (s) => val[s] as number,
        columns,
      );
      const c = columns;
      if (opts.type === "line") {
        strokeColumns(ctx, c, fallback);
      } else {
        for (let col = 0; col < c.count.length; col += 1) {
          if (c.count[col] === 0) continue;
          const hi = acrossOf(c.max[col] as number);
          const lo = acrossOf(c.min[col] as number);
          const s = c.peak[col] as number;
          if (hi > base) addRect(s, col, col + 1, base, hi);
          if (lo < base) addRect(s, col, col + 1, lo, base);
        }
        fillBatches(opts.type === "area" ? AREA_FILL_OPACITY : 1);
        if (opts.type === "area") strokeColumns(ctx, c, fallback);
      }
    } else if (opts.type === "bar") {
      const per = L / (view[1] - view[0]);
      const bw = model.step * per;
      const gap = bw >= 4 ? Math.min(2, 0.15 * bw) : 0;
      for (let s = from; s < to; s += 1) {
        const v = val[s] as number;
        if (!Number.isFinite(v)) continue;
        const u = alongOf(posAt(s));
        const w = acrossOf(v);
        const u0 = u - bw / 2 + gap / 2;
        const u1 = Math.max(u0 + 1, u + bw / 2 - gap / 2);
        addRect(s, u0, u1, Math.min(base, w), Math.max(base, w));
      }
      fillBatches();
    } else {
      // A line, or an area under it, through each item in view.
      const runs: [number, number][][] = [];
      let run: [number, number][] = [];
      for (let s = from; s < to; s += 1) {
        const v = val[s] as number;
        if (!Number.isFinite(v)) {
          if (run.length) runs.push(run);
          run = [];
          continue;
        }
        run.push([alongOf(posAt(s)), acrossOf(v)]);
      }
      if (run.length) runs.push(run);
      if (
        opts.type === "area" &&
        setCanvasColour(ctx, "fillStyle", fallback, el)
      ) {
        ctx.globalAlpha = AREA_FILL_OPACITY;
        for (const r of runs) {
          const first = r[0] as [number, number];
          const last = r[r.length - 1] as [number, number];
          ctx.beginPath();
          ctx.moveTo(...toBox(first[0], base));
          for (const [u, w] of r) ctx.lineTo(...toBox(u, w));
          ctx.lineTo(...toBox(last[0], base));
          ctx.closePath();
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      }
      if (setCanvasColour(ctx, "strokeStyle", fallback, el)) {
        ctx.lineWidth = 1.5;
        ctx.lineJoin = "round";
        ctx.beginPath();
        for (const r of runs) {
          r.forEach(([u, w], j) => {
            if (j === 0) ctx.moveTo(...toBox(u, w));
            else ctx.lineTo(...toBox(u, w));
          });
        }
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  /** Stroke the line of reduced columns: first, low, high and last of each. */
  function strokeColumns(
    ctx: CanvasRenderingContext2D,
    c: ReturnType<typeof reduceColumns>,
    colour: string,
  ) {
    if (!setCanvasColour(ctx, "strokeStyle", colour, el)) return;
    ctx.lineWidth = 1;
    ctx.lineJoin = "round";
    ctx.beginPath();
    let started = false;
    for (let col = 0; col < c.count.length; col += 1) {
      if (c.count[col] === 0) continue;
      const u = col + 0.5;
      for (const v of [c.first[col], c.min[col], c.max[col], c.last[col]]) {
        const [x, y] = toBox(u, acrossOf(v as number));
        if (!started) {
          ctx.moveTo(x, y);
          started = true;
        } else ctx.lineTo(x, y);
      }
    }
    ctx.stroke();
  }

  // ---- overlay: axes, titles, legend ----
  function line(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    stroke: string,
  ) {
    const l = document.createElementNS(SVG_NS, "line");
    l.setAttribute("x1", String(x1));
    l.setAttribute("y1", String(y1));
    l.setAttribute("x2", String(x2));
    l.setAttribute("y2", String(y2));
    l.setAttribute("stroke", stroke);
    l.setAttribute("stroke-width", "1");
    return l;
  }
  function text(
    x: number,
    y: number,
    content: string,
    fill: string,
    anchor: string,
    size: number,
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

  function drawOverlay() {
    svg.replaceChildren();
    if (!width || !height) return;
    const ax = axisStyle(theme);
    const x0 = margin.left;
    const y0 = margin.top;
    const w = rectW();
    const h = rectH();
    const mid = 0.35 * sizes.label;
    // The left end of the labels under the plot, which the y title keeps
    // clear of.
    let underLeft = Number.POSITIVE_INFINITY;
    // Value axis: a domain line, outward ticks and muted labels.
    const vt = valueTicks();
    if (horizontal()) {
      svg.appendChild(line(x0 - 0.5, y0, x0 - 0.5, y0 + h, ax.domainColor));
      vt.ticks.forEach((t, k) => {
        const y = y0 + h - acrossOf(t);
        svg.appendChild(line(x0 - ax.tickLength, y, x0, y, ax.tickColor));
        svg.appendChild(
          text(
            x0 - ax.tickLength - ax.tickPadding,
            y + mid,
            vt.labels[k] ?? "",
            ax.labelColor,
            "end",
            sizes.label,
          ),
        );
      });
    } else {
      svg.appendChild(
        line(x0, y0 + h + 0.5, x0 + w, y0 + h + 0.5, ax.domainColor),
      );
      vt.ticks.forEach((t, k) => {
        const x = x0 + acrossOf(t);
        const label = vt.labels[k] ?? "";
        svg.appendChild(
          line(x, y0 + h, x, y0 + h + ax.tickLength, ax.tickColor),
        );
        svg.appendChild(
          text(
            x,
            y0 + h + ax.tickLength + ax.tickPadding + sizes.label,
            label,
            ax.labelColor,
            "middle",
            sizes.label,
          ),
        );
        underLeft = Math.min(underLeft, x - tw(label) / 2);
      });
    }
    // The baseline the bars and areas rise from.
    if (opts.type !== "line") {
      const [d0, d1] = valueDomain();
      if (d0 <= 0 && d1 >= 0) {
        const b = acrossOf(0);
        const [ax0, ay0] = toBox(0, b);
        const [ax1, ay1] = toBox(lenP(), b);
        svg.appendChild(line(ax0, ay0, ax1, ay1, ax.domainColor));
      }
    }
    // Position axis, where it is drawn.
    const pt = positionTicks();
    if (showPositions()) {
      if (horizontal()) {
        svg.appendChild(
          line(x0, y0 + h + 0.5, x0 + w, y0 + h + 0.5, ax.domainColor),
        );
        let lastEnd = Number.NEGATIVE_INFINITY;
        pt.ticks.forEach((t, k) => {
          const x = x0 + alongOf(t);
          if (x < x0 - 0.5 || x > x0 + w + 0.5) return;
          const label = fitText(
            pt.labels[k] ?? "",
            140,
            sizes.label,
            theme.fontFamily,
          );
          const half = tw(label) / 2;
          svg.appendChild(
            line(x, y0 + h, x, y0 + h + ax.tickLength, ax.tickColor),
          );
          if (x - half < lastEnd + 4) return;
          lastEnd = x + half;
          underLeft = Math.min(underLeft, x - half);
          svg.appendChild(
            text(
              x,
              y0 + h + ax.tickLength + ax.tickPadding + sizes.label,
              label,
              ax.labelColor,
              "middle",
              sizes.label,
            ),
          );
        });
      } else {
        svg.appendChild(line(x0 - 0.5, y0, x0 - 0.5, y0 + h, ax.domainColor));
        pt.ticks.forEach((t, k) => {
          const y = y0 + alongOf(t);
          if (y < y0 - 0.5 || y > y0 + h + 0.5) return;
          svg.appendChild(line(x0 - ax.tickLength, y, x0, y, ax.tickColor));
          svg.appendChild(
            text(
              x0 - ax.tickLength - ax.tickPadding,
              y + mid,
              fitText(
                pt.labels[k] ?? "",
                tickRoom,
                sizes.label,
                theme.fontFamily,
              ),
              ax.labelColor,
              "end",
              sizes.label,
            ),
          );
        });
      }
    }
    // Axis titles: x under the plot, y upright left of it.
    if (opts.xLabel) {
      const below =
        !horizontal() || showPositions()
          ? ax.tickLength + ax.tickPadding + 1.3 * sizes.label
          : 2;
      svg.appendChild(
        text(
          x0 + w / 2,
          y0 + h + below + 1.1 * sizes.axisTitle,
          fitText(opts.xLabel, w, sizes.axisTitle, theme.fontFamily),
          theme.foreground,
          "middle",
          sizes.axisTitle,
        ),
      );
    }
    if (opts.yLabel) {
      // Rotated a quarter turn, the text rises to the left of `tx`. It is
      // centred on the plot, and a title longer than the plot runs on into
      // the free column left of the axis labels, so a short track in a
      // stack keeps its title whole: up to the top of the plot box, or into
      // the gap under a subtitle, and down to the labels under the plot
      // when one reaches into the column, else to the bottom of the box.
      const tx = Math.ceil(sizes.axisTitle);
      const gaps = titleGaps(el);
      // The letters reach 0.3 of the size right of the baseline.
      const column = tx + 0.3 * sizes.axisTitle + 2;
      const { text: label, at: ty } = placeAxisTitle(
        opts.yLabel,
        y0 + h / 2,
        -gaps.above,
        underLeft < column ? y0 + h : height + gaps.below,
        sizes.axisTitle,
        theme.fontFamily,
      );
      const t = text(
        tx,
        ty,
        label,
        theme.foreground,
        "middle",
        sizes.axisTitle,
      );
      t.setAttribute("transform", `rotate(-90 ${tx} ${ty})`);
      svg.appendChild(t);
    }
    // The legend of the groups.
    if (legendBox) {
      const where = opts.legendPosition;
      const x = where === "right" ? width - legendBox.width : x0;
      const y =
        where === "bottom"
          ? height - legendBox.height
          : where === "top"
            ? 0
            : y0;
      drawLegend(svg, legendBox, {
        x,
        y,
        active: active(),
        onHover: (key) => emphasis.hover(key),
        onClick: (key) => emphasis.click(key),
      });
    }
    hideUnreadableColours(el, theme, svg);
  }

  // ---- hover ----
  function slotAt(p: number): number {
    if (model.n === 0) return -1;
    if (!model.pos) {
      const s = Math.floor(p);
      return s >= 0 && s < model.n ? s : -1;
    }
    const s = nearestIndex(model.pos, p, model.n);
    if (s < 0) return -1;
    if (opts.type === "bar") {
      // A bar is hit within its width, or within a px where bars are thin.
      const px = (view[1] - view[0]) / lenP();
      const reach = Math.max(model.step / 2, px);
      return Math.abs((model.pos[s] as number) - p) <= reach ? s : -1;
    }
    return s;
  }

  function drawHover() {
    hoverLayer.replaceChildren();
    const s = hoverSlot;
    if (s < 0 || s >= model.n) return;
    const v = model.val[s] as number;
    if (!Number.isFinite(v)) return;
    const u = alongOf(posAt(s));
    const w = acrossOf(v);
    if (u < -1 || u > lenP() + 1) return;
    if (opts.type === "bar") {
      const per = lenP() / (view[1] - view[0]);
      const bw = Math.max(2, model.step * per);
      const [d0, d1] = valueDomain();
      const base = acrossOf(Math.min(Math.max(0, d0), d1));
      const [xa, ya] = toBox(u - bw / 2, Math.min(base, w));
      const [xb, yb] = toBox(u + bw / 2, Math.max(base, w));
      const r = document.createElementNS(SVG_NS, "rect");
      r.setAttribute("x", String(Math.min(xa, xb)));
      r.setAttribute("y", String(Math.min(ya, yb)));
      r.setAttribute("width", String(Math.abs(xb - xa)));
      r.setAttribute("height", String(Math.max(1, Math.abs(yb - ya))));
      r.setAttribute("fill", "none");
      r.setAttribute("stroke", theme.foreground);
      r.setAttribute("stroke-width", "1.5");
      hoverLayer.appendChild(r);
    } else {
      const [x, y] = toBox(u, w);
      const c = document.createElementNS(SVG_NS, "circle");
      c.setAttribute("cx", String(x));
      c.setAttribute("cy", String(y));
      c.setAttribute("r", "3.5");
      c.setAttribute("fill", markColor());
      c.setAttribute("stroke", theme.background);
      c.setAttribute("stroke-width", "1.5");
      hoverLayer.appendChild(c);
    }
    hideUnreadableColours(el, theme, hoverLayer);
  }

  function tipFor(s: number): string {
    const it = model.item ? (model.item[s] as number) : s;
    const names = data.columns.label as ArrayLike<unknown> | undefined;
    const name = names?.[it];
    const pLabel = (horizontal() ? opts.xLabel : opts.yLabel) || "position";
    const vLabel = (horizontal() ? opts.yLabel : opts.xLabel) || "value";
    const head =
      name != null && name !== ""
        ? `<b>${escapeHTML(String(name))}</b>`
        : model.indexed
          ? `<b>${escapeHTML(`item ${it + 1}`)}</b>`
          : `<b>${escapeHTML(pLabel)}: ${formatValue(posAt(s))}</b>`;
    const lines = [head];
    if (name != null && name !== "" && !model.indexed) {
      lines.push(`${escapeHTML(pLabel)}: ${formatValue(posAt(s))}`);
    }
    lines.push(`${escapeHTML(vLabel)}: ${formatValue(model.val[s] as number)}`);
    if (model.group) {
      const g = model.group[s] as number;
      lines.push(
        `group: ${escapeHTML(g >= 0 ? (model.groups[g] ?? "") : "NA")}`,
      );
    }
    return lines.join("<br/>");
  }

  // ---- interaction: hover, wheel zoom, drag pan, reset ----
  let dragging = false;
  let dragStart = { at: 0, view: [0, 1] as [number, number] };
  const viewMoved = () => {
    const out: AxisView = horizontal()
      ? { x: [view[0], view[1]] }
      : { y: [view[0], view[1]] };
    opts.onView?.(out);
  };
  /** Keep `next` inside the widest range and above the smallest span. */
  function clampView(next: [number, number]): [number, number] {
    const full = outer[1] - outer[0];
    const least = Math.max(full * MIN_ZOOM_SHARE, model.indexed ? 1 : 0);
    let span = Math.min(full, Math.max(least, next[1] - next[0]));
    if (!(span > 0)) span = full;
    let lo = Math.max(outer[0], Math.min(outer[1] - span, next[0]));
    if (!Number.isFinite(lo)) lo = outer[0];
    return [lo, lo + span];
  }

  const onWheel = (e: WheelEvent) => {
    if (!canZoom()) return;
    const at = plot.pointer(e.clientX, e.clientY);
    const p = positionAt(at.x, at.y);
    if (p === null) return;
    e.preventDefault();
    const factor = Math.exp(e.deltaY * 0.001);
    const share = (p - view[0]) / (view[1] - view[0]);
    const span = (view[1] - view[0]) * factor;
    view = clampView([p - share * span, p - share * span + span]);
    draw();
    viewMoved();
  };
  const onDown = (e: MouseEvent) => {
    if (!canZoom()) return;
    const at = plot.pointer(e.clientX, e.clientY);
    if (positionAt(at.x, at.y) === null) return;
    dragging = true;
    const along = horizontal() ? e.clientX : e.clientY;
    dragStart = { at: along, view: [view[0], view[1]] };
  };
  const onUp = () => {
    dragging = false;
  };
  const onMove = (e: MouseEvent) => {
    if (dragging) {
      const along = horizontal() ? e.clientX : e.clientY;
      const span = dragStart.view[1] - dragStart.view[0];
      const shift = ((along - dragStart.at) / lenP()) * span;
      view = clampView([dragStart.view[0] - shift, dragStart.view[1] - shift]);
      tooltip.hide();
      hoverSlot = -1;
      draw();
      viewMoved();
      return;
    }
    if (resetButton.element.contains(e.target as Node | null)) {
      tooltip.hide();
      return;
    }
    const at = plot.pointer(e.clientX, e.clientY);
    const p = positionAt(at.x, at.y);
    const s = p === null ? -1 : slotAt(p);
    if (s !== hoverSlot) {
      hoverSlot = s;
      drawHover();
      // Hovering a bar of a group fades the others.
      if (model.group) {
        const g = s >= 0 ? (model.group[s] as number) : -1;
        emphasis.hover(g >= 0 ? (model.groups[g] ?? null) : null);
      }
    }
    if (s < 0) tooltip.hide();
    else tooltip.show(tipFor(s), e.clientX, e.clientY);
  };
  const onLeave = () => {
    tooltip.hide();
    hoverSlot = -1;
    drawHover();
    if (model.group) emphasis.hover(null);
  };
  const onClick = (e: MouseEvent) => {
    if (fromLegend(e) || !model.group) return;
    const g = hoverSlot >= 0 ? (model.group[hoverSlot] as number) : -1;
    emphasis.click(g >= 0 ? (model.groups[g] ?? null) : null);
  };
  const onDblClick = () => resetView();

  function resetView() {
    if (!zoomed() && sameRange(view, outer)) return;
    view = [outer[0], outer[1]];
    draw();
    viewMoved();
  }

  canvas.style.pointerEvents = "auto";
  canvas.addEventListener("wheel", onWheel, { passive: false });
  canvas.addEventListener("mousedown", onDown);
  canvas.addEventListener("dblclick", onDblClick);
  window.addEventListener("mouseup", onUp);
  el.addEventListener("mousemove", onMove);
  el.addEventListener("mouseleave", onLeave);
  el.addEventListener("click", onClick);

  /** Show the range of positions in `d`, given from outside. */
  function takeView(d: unknown) {
    if (!isRange(d)) return;
    view = [d[0], d[1]];
    outer = [Math.min(outer[0], d[0]), Math.max(outer[1], d[1])];
    if (!given || d[1] - d[0] > given[1] - given[0]) given = [d[0], d[1]];
  }

  function relayout() {
    fitBox();
    fitMargins();
    layoutCanvas();
    draw();
  }

  function applyData() {
    model = buildModel(data, order);
    home = homeOf(model, opts.type);
    view = [home[0], home[1]];
    outer = [home[0], home[1]];
    given = null;
    values = valueRange(model.val, opts.type !== "line");
    tickRoom = 0;
    hoverSlot = -1;
    emphasis.clear();
  }

  // Initial sizing from the container.
  {
    const m = measure(el);
    outerW = m.width;
    outerH = m.height;
    takeView(opts[posKey()]);
    relayout();
  }

  const instance: TrackInstance = {
    setData(next) {
      data = next;
      applyData();
      relayout();
    },
    setOptions(next) {
      if (onlyDomain(next)) {
        // A range from outside: the view moves, the layout stays.
        opts = mergeOptions(opts, next);
        takeView(next[posKey()]);
        if (next[valKey()] !== undefined) fitMargins();
        draw();
        return;
      }
      const prev = opts;
      opts = mergeOptions(opts, next);
      theme = resolveTheme(opts.theme);
      sizes = textSizes(theme);
      if (opts.type !== prev.type || opts.orientation !== prev.orientation) {
        applyData();
      }
      takeView(next[posKey()]);
      tickRoom = 0;
      relayout();
    },
    resize(w, h) {
      outerW = w;
      outerH = h;
      tickRoom = 0;
      relayout();
    },
    resetView() {
      resetView();
    },
    plotArea() {
      const area: PlotArea = {
        left: plot.padding.left + margin.left,
        top: plot.padding.top + margin.top,
        width: rectW(),
        height: rectH(),
      };
      if (model.n > 0) {
        area[horizontal() ? "x" : "y"] = [view[0], view[1]];
        area.anyRange = true;
      }
      return area;
    },
    setOrder(next) {
      const same =
        next === order ||
        (!!next &&
          !!order &&
          next.length === order.length &&
          next.every((v, i) => v === order?.[i]));
      if (same || !model.indexed) return;
      order = next ? next.slice() : null;
      const keep: [number, number] = [view[0], view[1]];
      applyData();
      view = keep;
      relayout();
    },
    stackLegend() {
      return model.groups.length
        ? { title: opts.legendTitle, items: legendItems() }
        : null;
    },
    focusGroup(key) {
      if (key === focused) return;
      focused = key;
      draw();
    },
    exportSVG() {
      draw();
      const out = svg.cloneNode(true) as SVGSVGElement;
      const img = document.createElementNS(SVG_NS, "image");
      img.setAttribute("x", "0");
      img.setAttribute("y", "0");
      img.setAttribute("width", String(width));
      img.setAttribute("height", String(height));
      img.setAttribute("preserveAspectRatio", "none");
      img.setAttribute("href", canvas.toDataURL("image/png"));
      out.insertBefore(img, out.firstChild);
      return serializeSVG(
        padSVG(out, width, height, plot.padding, theme.background, el),
      );
    },
    async exportPNG(scale = 2) {
      draw();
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
      canvas.removeEventListener("wheel", onWheel);
      canvas.removeEventListener("mousedown", onDown);
      canvas.removeEventListener("dblclick", onDblClick);
      window.removeEventListener("mouseup", onUp);
      el.removeEventListener("mousemove", onMove);
      el.removeEventListener("mouseleave", onLeave);
      el.removeEventListener("click", onClick);
      tooltip.destroy();
      plot.remove();
    },
  };
  return guardDestroy(instance);
};

/**
 * A track of bars, a line or an area along an axis of positions. See the
 * module documentation for the data it reads.
 *
 * ```ts
 * const track = createTrack(el, {
 *   data: { columns: { x: positions, y: coverage } },
 *   options: { type: "area", yLabel: "coverage" },
 * });
 * ```
 */
export const createTrack = withTitles(createUntitled);
