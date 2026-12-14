/**
 * Violin: stacked violins, with one row per feature and one violin per group.
 *
 * A box plot hides bimodality, and in single-cell data bimodality is usually
 * the whole story. A gene expressed in half a cluster and silent in the other
 * half has the same median as one expressed weakly everywhere. The violin shows
 * the shape, and with rows stacked on a shared x, a marker panel reads down the
 * page the way a dot plot reads across it.
 *
 * The component draws densities and does not estimate them. Each violin arrives
 * as a vector of density values on a shared grid. The choice of kernel
 * bandwidth changes what the figure claims, so it belongs with the data and not
 * in the renderer. The payload then also grows with the grid, not with the
 * number of cells.
 *
 * Violins are drawn on a canvas. Labels and axes are an SVG overlay. Each
 * row's value axis on the right has a thin line, short ticks pointing out
 * of the plot and muted labels (see axisStyle).
 *
 * Hovering a group, on its violins or its label, fades the other groups,
 * and a click pins it; a second click on it, or a click on no group,
 * clears the pin, and so does new data. The fade is a second canvas over
 * the plot, drawn when the group emphasized changes, so a pointer move
 * never draws the violins again. The exports show the plot as the screen
 * does.
 *
 * ## Data
 * - `columns.feature`  `string[]`  row key per violin (required)
 * - `columns.group`    `string[]`  column key per violin (required)
 * - `meta.grid`      `number[]`  shared evaluation grid, ascending (required)
 * - `meta.grids`     `number[]`  optional per-feature grids, features x grid,
 *                                row-major, in the order of the rows (see
 *                                `meta.features`). Present means each row gets
 *                                its own y range, which is what a marker panel
 *                                usually wants: one highly expressed gene
 *                                otherwise compresses every other row into a
 *                                line.
 * - `meta.density`   `number[]`  violins x grid, row-major (required)
 * - `meta.features`  `string[]`  row order; defaults to order of appearance
 * - `meta.groups`    `string[]`  column order; defaults to order of appearance
 * - `meta.groupColors` `string[]`  one colour per group
 * - `meta.median`    `number[]`  per-violin median, drawn as a tick
 *
 * A violin whose density is 0 everywhere, as for a group whose values are
 * all equal (a gene silent in a whole cluster), is drawn as a short line at
 * its median. A missing feature or group name (null) reads "NA".
 */
import {
  type PlotomicsData,
  type PlotomicsFactory,
  type PlotomicsInstance,
  type PlotomicsTheme,
  type TextSizes,
  resolveTheme,
  defaultTheme,
  textSizes,
  textWidth,
  createTooltip,
  createPlotBox,
  type Tooltip,
  measure,
  releaseContainer,
  dpr,
  serializeSVG,
  padSVG,
  compositePNG,
  categoricalColors,
  domainTicks,
  fitDomainTicks,
  formatTick,
  formatTicks,
  formatValue,
  axisStyle,
  createEmphasis,
  FADED_OPACITY,
} from "../core/index.js";
import { type TitleOptions, withTitles } from "../core/titles.js";
import { guardDestroy } from "../core/dom.js";
import {
  canvasColours,
  colourBytes,
  hideUnreadableColours,
  plainColour,
  setCanvasColour,
} from "../core/paint.js";

export interface ViolinOptions extends TitleOptions {
  /** Fraction of a cell's width the widest violin fills, in (0, 1].
   * When rows are short next to the column width (many features, or a
   * short or wide widget), `violinAspect` can make it fill less. */
  violinWidth: number;
  /**
   * The largest width of the widest violin, as a multiple of its row height. A
   * violin much wider than its row is tall reads as a flat band. The cap never
   * makes a violin narrower than four times the label text size (44 px at the
   * default font size), so the violins stay visible with many features. It
   * never makes one wider than `violinWidth` of its cell either. `null` or
   * `Infinity` turns the cap off, and any value other than a positive number
   * gives the default, 0.8.
   */
  violinAspect: number | null;
  /**
   * Scale each violin to its own maximum, in place of the row's. Per-row is the
   * honest default: within a gene, the groups stay comparable.
   */
  scalePerViolin: boolean;
  /**
   * Draw the median tick, in white or a dark grey, whichever reads on the
   * violin.
   */
  showMedian: boolean;
  /** Draw the per-row feature labels. */
  showFeatureLabels: boolean;
  /**
   * Draw each row's value axis on the right: round values along the row's
   * grid, as many as keep a line and a half of text between their labels,
   * and the one nearest the middle on a row too short for two.
   */
  showValueAxis: boolean;
  theme: Partial<PlotomicsTheme>;
}

/**
 * The default `violinAspect`. scanpy sizes its stacked violin figure
 * from fixed cells. There the widest violin comes out about 0.7 to
 * 0.95 times as wide as its row is tall, depending on the numbers of
 * genes and groups, and 0.8 for 6 genes by 5 groups.
 */
const DEFAULT_ASPECT = 0.8;

export const defaultViolinOptions: ViolinOptions = {
  violinWidth: 0.85,
  violinAspect: DEFAULT_ASPECT,
  scalePerViolin: false,
  showMedian: true,
  showFeatureLabels: true,
  showValueAxis: true,
  theme: {},
};

/** Right gutter that holds the value axis and its labels, at the least. */
const VALUE_AXIS_W = 44;
/** Bounds of the left gutter; the upper one is for the default text size. */
const MIN_LEFT = 50;
const MAX_LEFT = 150;
/** The largest share of the widget's width or height that a gutter takes. */
const MAX_GUTTER_SHARE = 0.35;
/**
 * The `violinAspect` cap never makes the widest violin narrower than
 * this many times the label text size. scanpy keeps its ratio by
 * making the figure taller; a widget has a fixed height, so without a
 * floor many features would shrink the violins to specks. The floor
 * is in px, not a share of the column, so a wider widget does not
 * widen it past the cap.
 */
const MIN_WIDTH_IN_LABELS = 4;
const DEFAULT_SIZES = textSizes(defaultTheme);

const SVG_NS = "http://www.w3.org/2000/svg";

// ---------------------------------------------------------------------------
// Pure helpers (unit-tested without a GPU; see test/violin.test.ts)
// ---------------------------------------------------------------------------

export interface ViolinLayout {
  left: number;
  top: number;
  cellW: number;
  rowH: number;
  plotW: number;
  plotH: number;
  bottom: number;
}

/** Widths in px of the text that sets the gutters of {@link layoutViolin}. */
export interface ViolinText {
  /** Text sizes of the plot; the default theme's when absent. */
  sizes?: TextSizes;
  /** The longest feature label. */
  rowLabel?: number;
  /** The longest group label. */
  colLabel?: number;
  /** The widest value axis label. */
  valueLabel?: number;
}

/**
 * Frame the grid of violins. The left gutter takes the longest feature
 * name, the bottom gutter the longest group name turned 45 degrees and the
 * right gutter the value axis labels, all measured at the theme's text
 * size. A gutter takes at most a share of the widget; the plot cuts a
 * longer label to fit.
 */
export function layoutViolin(
  width: number,
  height: number,
  nFeatures: number,
  nGroups: number,
  opts: Pick<ViolinOptions, "showFeatureLabels"> &
    Partial<Pick<ViolinOptions, "showValueAxis">>,
  text: ViolinText = {},
): ViolinLayout {
  const size = (text.sizes ?? DEFAULT_SIZES).label;
  // Eight characters of a label, for a width that was not measured.
  const guess = 8 * 0.58 * size;
  const maxLeft = Math.min(
    (MAX_LEFT * size) / DEFAULT_SIZES.label,
    Math.floor(width * MAX_GUTTER_SHARE),
  );
  // Value labels start 11 px right of the grid, past the axis line and
  // its 4 px ticks, and keep 4 px from the edge.
  const right = opts.showValueAxis
    ? Math.max(VALUE_AXIS_W, Math.ceil((text.valueLabel ?? 0) + 15))
    : 14;
  // Room above the first row for the top of its label when rows are tight.
  const top = Math.max(10, Math.ceil(0.8 * size));
  const colLabel = text.colLabel ?? guess;
  const bottom = Math.min(
    Math.ceil((colLabel + 0.3 * size) * Math.SQRT1_2) + 12,
    Math.floor(height * MAX_GUTTER_SHARE),
  );
  let left = opts.showFeatureLabels
    ? Math.min(
        Math.max(MIN_LEFT, (text.rowLabel ?? guess) + 12),
        Math.max(MIN_LEFT, maxLeft),
      )
    : 16;
  // The first group label runs down and to the left of its column; widen
  // the gutter until that label stays inside the widget.
  if (nGroups > 0) {
    const reach =
      (Math.min(colLabel, colLabelRoom(bottom, size)) + 1.1 * size) *
        Math.SQRT1_2 +
      2;
    const half = 1 / (2 * nGroups);
    left = Math.max(left, (reach - (width - right) * half) / (1 - half));
  }
  const plotW = Math.max(1, width - left - right);
  const plotH = Math.max(1, height - top - bottom);
  return {
    left,
    top,
    cellW: nGroups > 0 ? plotW / nGroups : plotW,
    rowH: nFeatures > 0 ? plotH / nFeatures : plotH,
    plotW,
    plotH,
    bottom,
  };
}

/**
 * Length in px a group label may take, turned 45 degrees under the grid in
 * a gutter `bottom` px tall, at `size` px.
 */
function colLabelRoom(bottom: number, size: number): number {
  return Math.max(0, (bottom - 12) * Math.SQRT2 - 0.3 * size);
}

/**
 * The cap a `violinAspect` option sets: a positive finite number as it
 * is, `null` for no cap when the option is `null` or `Infinity`, and
 * the default 0.8 for any other value.
 */
export function resolveViolinAspect(value: unknown): number | null {
  if (value === null || value === Number.POSITIVE_INFINITY) return null;
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    return value;
  }
  return DEFAULT_ASPECT;
}

/**
 * Width in px of the widest violin in a row: `violinWidth` of its cell,
 * capped at `violinAspect` times the row height, but never under four
 * times `labelSize`, unless the cell is narrower than that. Every
 * violin in the plot is drawn against this one width, so the widths
 * in a row stay comparable.
 */
export function violinMaxWidth(
  layout: Pick<ViolinLayout, "cellW" | "rowH">,
  violinWidth: number,
  violinAspect: unknown,
  labelSize: number = DEFAULT_SIZES.label,
): number {
  const full = layout.cellW * violinWidth;
  const aspect = resolveViolinAspect(violinAspect);
  if (aspect === null) return full;
  const floor = MIN_WIDTH_IN_LABELS * labelSize;
  return Math.min(full, Math.max(layout.rowH * aspect, floor));
}

/**
 * Read one violin's density row out of the flattened matrix.
 * Returns zeros for a missing or out-of-range row, so a malformed feed draws
 * a flat line rather than throwing.
 */
export function densityRow(
  density: ArrayLike<number> | undefined,
  index: number,
  gridLen: number,
): number[] {
  const out = new Array<number>(gridLen).fill(0);
  if (!density || gridLen <= 0 || index < 0) return out;
  const base = index * gridLen;
  if (base + gridLen > density.length) return out;
  for (let i = 0; i < gridLen; i += 1) out[i] = density[base + i] as number;
  return out;
}

/**
 * The grid for one feature row. With `grids` supplied, each row gets its own
 * slice; otherwise every row shares `grid`. Falls back to the shared grid when
 * the slice would run past the end, so a short `grids` cannot blank a row.
 */
export function gridForRow(
  grid: ArrayLike<number>,
  grids: ArrayLike<number> | undefined,
  row: number,
): number[] {
  const n = grid.length;
  const shared = Array.from({ length: n }, (_, i) => grid[i] as number);
  if (!grids || n === 0 || row < 0) return shared;
  const base = row * n;
  if (base + n > grids.length) return shared;
  return Array.from({ length: n }, (_, i) => grids[base + i] as number);
}

/**
 * The value axis of a violin row whose grid runs from `lo` at the bottom of
 * the row to `hi` at its top over `lengthPx`, for labels `labelSize` px:
 * round values, as many as keep a line and a half of text between their
 * labels, all labelled in one format, with the place of each along the
 * row, 0 at the bottom and 1 at the top. A label at an end of the row is
 * drawn inside it (see the overlay), so two labels need a line and a half
 * and 2 px between them even then. A row too short for two labels takes
 * the round value nearest its middle, and a flat grid its one value, at
 * the middle.
 */
export function violinValueTicks(
  lo: number,
  hi: number,
  lengthPx: number,
  labelSize: number,
): { ticks: number[]; labels: string[]; at: number[] } {
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) {
    return { ticks: [], labels: [], at: [] };
  }
  if (!(hi > lo)) {
    return { ticks: [lo], labels: [formatTick(lo, 0)], at: [0.5] };
  }
  const span = hi - lo;
  const place = (ticks: number[]) => ticks.map((v) => (v - lo) / span);
  const gap = 1.6 * labelSize;
  if (lengthPx >= gap + 2) {
    const t = fitDomainTicks(lo, hi, lengthPx, {
      maxCount: 4,
      minGapPx: gap,
      endGapPx: gap + 2,
    });
    if (t.step > 0 && t.ticks.length > 1) {
      return {
        ticks: t.ticks,
        labels: formatTicks(t.ticks, t.step),
        at: place(t.ticks),
      };
    }
  }
  const t = domainTicks(lo, hi, 1);
  const mid = lo + span / 2;
  let best = t.ticks[0] ?? mid;
  for (const v of t.ticks) {
    if (Math.abs(v - mid) < Math.abs(best - mid)) best = v;
  }
  return {
    ticks: [best],
    labels: formatTicks([best], t.step),
    at: place([best]),
  };
}

/**
 * The colour of a median tick that reads on a violin filled with `fill`,
 * drawn at `alpha` over `background` (bytes from colourBytes; null for a
 * background that paints nothing, taken as white): white on a dark or
 * mid-tone violin, a dark grey on a light one, by Rec. 601 luma, as the
 * profile banner picks its text colour.
 */
export function medianTickColour(
  fill: readonly number[],
  alpha: number,
  background: readonly number[] | null,
): string {
  const a = alpha * ((fill[3] ?? 255) / 255);
  const bg = background ?? [255, 255, 255];
  const mix = (k: number) => a * (fill[k] ?? 0) + (1 - a) * (bg[k] ?? 255);
  const luma = (299 * mix(0) + 587 * mix(1) + 114 * mix(2)) / 1000;
  return luma > 150 ? "#233038" : "#ffffff";
}

/** Whether a density row has no value above 0: a violin with no width. */
export function isFlat(row: readonly number[]): boolean {
  for (const v of row) if (v > 0) return false;
  return true;
}

/**
 * Largest density in a set of rows, used to put every violin in a row on one
 * scale. Returns 1 for empty or degenerate input so nothing divides by zero.
 */
export function maxDensity(rows: readonly number[][]): number {
  let max = 0;
  for (const row of rows) {
    for (const v of row) if (isFinite(v) && v > max) max = v;
  }
  return max > 0 ? max : 1;
}

/**
 * Build one violin outline as a closed polygon in unit space: x in
 * `[-1, 1]` (density, mirrored) and y the grid value. The caller scales it.
 */
export function violinPolygon(
  grid: ArrayLike<number>,
  density: readonly number[],
  max: number,
): { x: number; y: number }[] {
  const n = Math.min(grid.length, density.length);
  if (n === 0 || max <= 0) return [];
  const pts: { x: number; y: number }[] = [];
  for (let i = 0; i < n; i += 1) {
    pts.push({ x: (density[i] as number) / max, y: grid[i] as number });
  }
  // Mirror back down the other side to close the shape.
  for (let i = n - 1; i >= 0; i -= 1) {
    pts.push({ x: -((density[i] as number) / max), y: grid[i] as number });
  }
  return pts;
}

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

const createUntitled: PlotomicsFactory<ViolinOptions> = (el, initial) => {
  let opts: ViolinOptions = mergeOptions(defaultViolinOptions, initial.options);
  let theme = resolveTheme(opts.theme);
  let sizes = textSizes(theme);
  let data: PlotomicsData = initial.data ?? { columns: {} };

  let width = 0;
  let height = 0;
  let layout = layoutViolin(0, 0, 0, 0, opts, { sizes });

  el.style.position = el.style.position || "relative";
  const canvas = document.createElement("canvas");
  canvas.style.cssText = "position:absolute;inset:0;display:block;";
  // The emphasis layer: the plot with the groups not emphasized faded,
  // shown in place of the plot while a group is emphasized. It holds no
  // pixels until a group is emphasized at the size drawn.
  const fadeCanvas = document.createElement("canvas");
  fadeCanvas.style.cssText =
    "position:absolute;inset:0;display:block;pointer-events:none;";
  const svg = document.createElementNS(SVG_NS, "svg") as SVGSVGElement;
  svg.style.cssText =
    "position:absolute;inset:0;pointer-events:none;overflow:visible;";
  // The size of the element, and the plot box inside its padding: `width`
  // and `height` are the box, which every layer and coordinate is in.
  const plot = createPlotBox(el);
  let outerW = 0;
  let outerH = 0;
  /** Fit the plot box to an element `w` x `h` px and take its size. */
  function fitBox(w = outerW, h = outerH) {
    outerW = w;
    outerH = h;
    ({ width, height } = plot.fit(w, h, theme));
  }
  plot.box.append(canvas, fadeCanvas, svg);
  const tooltip: Tooltip = createTooltip(el, theme);
  // The group emphasized by a hover or a pin, as the index of its column.
  const emphasis = createEmphasis(() => drawFade());
  // The group labels, by column, set by each draw of the overlay.
  let groupTexts: (SVGTextElement | undefined)[] = [];

  // ---- accessors ----
  const featureCol = () => (data.columns.feature as string[]) ?? [];
  const groupCol = () => (data.columns.group as string[]) ?? [];
  const grid = () => (data.meta?.grid as ArrayLike<number>) ?? [];
  const grids = () => data.meta?.grids as ArrayLike<number> | undefined;
  const density = () => data.meta?.density as ArrayLike<number> | undefined;
  const medians = () => data.meta?.median as ArrayLike<number> | undefined;
  function features(): string[] {
    const given = data.meta?.features as string[] | undefined;
    return given && given.length ? given : uniq(featureCol());
  }
  function groups(): string[] {
    const given = data.meta?.groups as string[] | undefined;
    return given && given.length ? given : uniq(groupCol());
  }
  function groupColors(): string[] {
    const given = data.meta?.groupColors as string[] | undefined;
    if (given && given.length) return given;
    return categoricalColors(theme.categorical, groups().length);
  }
  // ---- text ----
  const tw = (s: string, size: number) => textWidth(s, size, theme.fontFamily);
  /** `s` cut with an ellipsis to fit `maxW` px at `size` px. */
  function fit(s: string, maxW: number, size: number): string {
    if (tw(s, size) <= maxW) return s;
    let lo = 0;
    let hi = s.length;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (tw(`${s.slice(0, mid)}\u2026`, size) <= maxW) lo = mid;
      else hi = mid - 1;
    }
    return lo > 0 ? `${s.slice(0, lo)}\u2026` : "";
  }
  /**
   * The value axis of row `r` in rows `rowH` px tall: its round values,
   * their labels and their places along the row's grid (see
   * violinValueTicks).
   */
  function valueAxis(r: number, rowH: number) {
    const rowGrid = gridForRow(grid(), grids(), r);
    const lo = rowGrid[0] as number;
    const hi = rowGrid[rowGrid.length - 1] as number;
    return violinValueTicks(lo, hi, rowH - 4, sizes.label);
  }
  /** Width of the widest value axis label, in rows `rowH` px tall. */
  function valueLabelWidth(nFeatures: number, rowH: number): number {
    if (!opts.showValueAxis || !grid().length) return 0;
    let w = 0;
    for (let r = 0; r < nFeatures; r += 1) {
      for (const s of valueAxis(r, rowH).labels) {
        w = Math.max(w, tw(s, sizes.label));
      }
    }
    return w;
  }

  // The violin of each (feature, group), for the data it was built from:
  // each draw looks up every cell, so a scan of the columns for each would
  // grow with the square of the number of violins.
  let indexOf: Map<string, Map<string, number>> | null = null;
  let indexData: PlotomicsData | null = null;
  /** Index of the violin for (feature, group), the first one given, or -1. */
  function violinIndex(feature: string, group: string): number {
    if (!indexOf || indexData !== data) {
      const fc = featureCol();
      const gc = groupCol();
      indexOf = new Map();
      for (let i = 0; i < fc.length; i += 1) {
        const f = fc[i] as string;
        let row = indexOf.get(f);
        if (!row) {
          row = new Map();
          indexOf.set(f, row);
        }
        const g = gc[i] as string;
        if (!row.has(g)) row.set(g, i);
      }
      indexData = data;
    }
    return indexOf.get(feature)?.get(group) ?? -1;
  }

  // ---- pointer ----
  const lastPointer = { x: 0, y: 0 };
  /**
   * The column of the group under a point of the plot box: over its
   * violins, or over its label under the grid. Null for none.
   */
  function groupAt(mx: number, my: number): number | null {
    const col = Math.floor((mx - layout.left) / layout.cellW);
    if (col < 0 || col >= groups().length || !features().length) return null;
    return my >= layout.top && my <= height ? col : null;
  }
  function onMove(e: MouseEvent) {
    lastPointer.x = e.clientX;
    lastPointer.y = e.clientY;
    const { x: mx, y: my } = plot.pointer(e.clientX, e.clientY);
    const f = features();
    const g = groups();
    const hit = groupAt(mx, my);
    emphasis.hover(hit === null ? null : String(hit));
    const col = Math.floor((mx - layout.left) / layout.cellW);
    const row = Math.floor((my - layout.top) / layout.rowH);
    if (col < 0 || col >= g.length || row < 0 || row >= f.length) {
      tooltip.hide();
      return;
    }
    const i = violinIndex(f[row] as string, g[col] as string);
    if (i < 0) {
      tooltip.hide();
      return;
    }
    const med = medians();
    // R sends a missing median (a violin with no finite values) as null.
    const m = med && i < med.length ? (med[i] as number) : undefined;
    const medTxt =
      m === undefined
        ? ""
        : Number.isFinite(m)
          ? `<br/>median ${formatValue(m)}`
          : "<br/>no data";
    // R sends a missing name as null, and Python now does too; it reads
    // "NA", as in the dot plot and the legend keys.
    tooltip.show(
      `<b>${esc(f[row] ?? "NA")}</b> in ${esc(g[col] ?? "NA")}${medTxt}`,
      lastPointer.x,
      lastPointer.y,
    );
  }
  function onLeave() {
    emphasis.hover(null);
    tooltip.hide();
  }
  function onClick(e: MouseEvent) {
    const { x: mx, y: my } = plot.pointer(e.clientX, e.clientY);
    const hit = groupAt(mx, my);
    emphasis.click(hit === null ? null : String(hit));
  }
  el.addEventListener("mousemove", onMove);
  el.addEventListener("mouseleave", onLeave);
  el.addEventListener("click", onClick);

  /**
   * Draw the emphasis layer: with a group emphasized, the plot with the
   * other groups faded to FADED_OPACITY over the background, its own
   * column as drawn, and the row separators at full strength; the plot is
   * hidden under it. With none, the layer is cleared and the plot shows.
   * The labels of the faded groups fade to match.
   */
  function drawFade() {
    canvas.style.visibility = "";
    const active = emphasis.active === null ? -1 : Number(emphasis.active);
    const g = groups();
    const on = active >= 0 && active < g.length && width > 0 && height > 0;
    groupTexts.forEach((t, c) => {
      if (!t) return;
      if (on && c !== active) t.setAttribute("opacity", String(FADED_OPACITY));
      else t.removeAttribute("opacity");
    });
    if (
      on &&
      (fadeCanvas.width !== canvas.width || fadeCanvas.height !== canvas.height)
    ) {
      fadeCanvas.width = canvas.width;
      fadeCanvas.height = canvas.height;
    }
    const ctx = fadeCanvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, fadeCanvas.width, fadeCanvas.height);
    if (!on) return;
    const W = fadeCanvas.width;
    const H = fadeCanvas.height;
    const k = W / width;
    // The background under the faded plot, so the fade goes toward it.
    const background = plainColour(theme.background, el);
    if (background) {
      ctx.fillStyle = background;
      ctx.fillRect(0, 0, W, H);
    }
    ctx.globalAlpha = FADED_OPACITY;
    ctx.drawImage(canvas, 0, 0);
    ctx.globalAlpha = 1;
    // The column of the group, as drawn.
    const x0 = Math.max(
      0,
      Math.floor((layout.left + active * layout.cellW) * k),
    );
    const x1 = Math.min(
      W,
      Math.ceil((layout.left + (active + 1) * layout.cellW) * k),
    );
    if (x1 > x0) {
      ctx.clearRect(x0, 0, x1 - x0, H);
      ctx.drawImage(canvas, x0, 0, x1 - x0, H, x0, 0, x1 - x0, H);
    }
    // The row separators keep their strength left and right of it.
    ctx.setTransform(k, 0, 0, k, 0, 0);
    if (setCanvasColour(ctx, "strokeStyle", theme.grid, el)) {
      ctx.lineWidth = 1;
      ctx.beginPath();
      const f = features().length;
      for (let r = 1; r < f; r += 1) {
        const y = Math.round(layout.top + r * layout.rowH) + 0.5;
        ctx.moveTo(layout.left, y);
        ctx.lineTo(x0 / k, y);
        ctx.moveTo(x1 / k, y);
        ctx.lineTo(layout.left + layout.plotW, y);
      }
      ctx.stroke();
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    canvas.style.visibility = "hidden";
  }

  /** The canvas the screen shows: the emphasis layer when a group is emphasized. */
  function shownCanvas(): HTMLCanvasElement {
    return canvas.style.visibility === "hidden" ? fadeCanvas : canvas;
  }

  // ---- rendering ----
  function layoutCanvas() {
    const ratio = dpr();
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    fadeCanvas.style.width = canvas.style.width;
    fadeCanvas.style.height = canvas.style.height;
    // A new size frees the emphasis layer; the next emphasis sizes it.
    fadeCanvas.width = 0;
    fadeCanvas.height = 0;
    svg.setAttribute("width", String(width));
    svg.setAttribute("height", String(height));
    const ctx = canvas.getContext("2d");
    if (ctx) ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  }

  /** Draw the plot, then the emphasis layer over it. */
  function render() {
    draw();
    drawFade();
  }

  function draw() {
    const ctx = canvas.getContext("2d");
    if (!ctx || !width || !height) return;
    const f = features();
    const g = groups();
    const gr = grid();
    const longest = (labels: (string | null)[]) =>
      labels.reduce((m, s) => Math.max(m, tw(s ?? "NA", sizes.label)), 0);
    const gutters = {
      sizes,
      rowLabel: opts.showFeatureLabels ? longest(f) : 0,
      colLabel: longest(g),
    };
    // The row height does not depend on the value labels, which widen only
    // the right gutter, so the rows come first and the labels fit them.
    const rows = layoutViolin(width, height, f.length, g.length, opts, {
      ...gutters,
      valueLabel: 0,
    });
    layout = layoutViolin(width, height, f.length, g.length, opts, {
      ...gutters,
      valueLabel: valueLabelWidth(f.length, rows.rowH),
    });

    ctx.clearRect(0, 0, width, height);
    // var() and currentColor read inside the element, as a canvas cannot.
    const background = plainColour(theme.background, el);
    if (background) {
      ctx.fillStyle = background;
      ctx.fillRect(0, 0, width, height);
    }
    if (!f.length || !g.length || !gr.length) {
      renderOverlay();
      return;
    }

    const dens = density();
    const cols = groupColors();
    // Each colour as the canvas reads it, var() and currentColor included;
    // null for one that paints nothing, whose violins are left out.
    const read = canvasColours(el);
    const backBytes = background ? colourBytes(background) : null;
    const med = medians();
    const grs = grids();
    const halfW =
      violinMaxWidth(layout, opts.violinWidth, opts.violinAspect, sizes.label) /
      2;

    // Row separators, so a tall stack does not read as one continuous field.
    // They go first, under the violins, so no line crosses a violin's tip. A
    // grid colour that paints nothing, such as "none", draws no line.
    if (setCanvasColour(ctx, "strokeStyle", theme.grid, el)) {
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let r = 1; r < f.length; r += 1) {
        // On a half pixel, so the 1 px line fills one row of pixels.
        const y = Math.round(layout.top + r * layout.rowH) + 0.5;
        ctx.moveTo(layout.left, y);
        ctx.lineTo(layout.left + layout.plotW, y);
      }
      ctx.stroke();
    }

    for (let r = 0; r < f.length; r += 1) {
      // Collect the row first so every violin in it shares one density scale.
      const rows: number[][] = [];
      const idx: number[] = [];
      for (let c = 0; c < g.length; c += 1) {
        const i = violinIndex(f[r] as string, g[c] as string);
        idx.push(i);
        rows.push(
          i < 0 ? new Array(gr.length).fill(0) : densityRow(dens, i, gr.length),
        );
      }
      const rowMax = maxDensity(rows);

      // Each row is framed on its own grid when one is supplied, so a highly
      // expressed feature cannot compress the rest into flat lines.
      const rowGrid = gridForRow(gr, grs, r);
      const gmin = rowGrid[0] as number;
      const gmax = rowGrid[rowGrid.length - 1] as number;
      const span = gmax - gmin || 1;
      const yTop = layout.top + r * layout.rowH + 2;
      const yBot = layout.top + (r + 1) * layout.rowH - 2;
      const toY = (v: number) => yBot - ((v - gmin) / span) * (yBot - yTop);

      for (let c = 0; c < g.length; c += 1) {
        const row = rows[c] as number[];
        const i = idx[c] as number;
        const cx = layout.left + (c + 0.5) * layout.cellW;
        const fill = read(cols[c] ?? theme.foreground);
        const m =
          med && i >= 0 && i < med.length ? (med[i] as number) : Number.NaN;
        // A violin with no width, as for values that are all equal, is a
        // short line at its median in the violin's colour, so the group
        // still shows where its values sit.
        if (i >= 0 && isFlat(row)) {
          if (fill && Number.isFinite(m)) {
            ctx.strokeStyle = fill;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(cx - halfW * 0.5, toY(m));
            ctx.lineTo(cx + halfW * 0.5, toY(m));
            ctx.stroke();
          }
          continue;
        }
        const scale = opts.scalePerViolin ? maxDensity([row]) : rowMax;
        const poly = violinPolygon(rowGrid, row, scale);
        if (!poly.length) continue;
        ctx.beginPath();
        for (let k = 0; k < poly.length; k += 1) {
          const p = poly[k] as { x: number; y: number };
          const px = cx + p.x * halfW;
          const py = toY(p.y);
          if (k === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        if (!fill) continue;
        ctx.fillStyle = fill;
        ctx.globalAlpha = 0.85;
        ctx.fill();
        ctx.globalAlpha = 1;

        // The median tick takes a colour that reads on the violin, so it
        // shows on any page background, a clear one included.
        if (opts.showMedian && Number.isFinite(m)) {
          const bytes = colourBytes(fill);
          const my = toY(m);
          ctx.strokeStyle = bytes
            ? medianTickColour(bytes, 0.85, backBytes)
            : "#ffffff";
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(cx - halfW * 0.35, my);
          ctx.lineTo(cx + halfW * 0.35, my);
          ctx.stroke();
        }
      }
    }

    renderOverlay();
  }

  /**
   * Draw the overlay, then give every colour in it that the page cannot
   * read the value "none", as the canvas leaves such marks out (see
   * hideUnreadableColours), so the screen and the exports agree.
   */
  function renderOverlay(...args: Parameters<typeof drawOverlay>) {
    drawOverlay(...args);
    hideUnreadableColours(el, theme, svg);
  }

  function drawOverlay() {
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    groupTexts = [];
    if (!width || !height) return;
    const f = features();
    const g = groups();

    const { label } = sizes;
    if (opts.showFeatureLabels) {
      const step = Math.max(1, Math.ceil(label / layout.rowH));
      for (let r = 0; r < f.length; r += step) {
        svg.appendChild(
          text(
            layout.left - 7,
            layout.top + (r + 0.5) * layout.rowH + 0.35 * label,
            fit(f[r] ?? "NA", layout.left - 9, label),
            theme.foreground,
            "end",
            label,
          ),
        );
      }
    }

    // A value axis per row on the right: each row can have its own range, so
    // each gets its own round values, labelled in one format and placed
    // where the violins put them, with the line, the ticks pointing out of
    // the plot and the muted labels of the axis style. On rows tighter than
    // the labels, only every k-th row is labelled, as with the feature
    // labels.
    if (opts.showValueAxis && grid().length) {
      const ax = axisStyle(theme);
      const x = layout.left + layout.plotW + 4;
      const step = Math.max(1, Math.ceil(label / layout.rowH));
      for (let r = 0; r < f.length; r += step) {
        const yTop = layout.top + r * layout.rowH + 2;
        const yBot = layout.top + (r + 1) * layout.rowH - 2;
        svg.appendChild(line(x, yTop, x, yBot, ax.domainColor, ax.domainWidth));
        const axis = valueAxis(r, layout.rowH);
        axis.ticks.forEach((_, k) => {
          const y = yBot - (axis.at[k] as number) * (yBot - yTop);
          svg.appendChild(
            line(x, y, x + ax.tickLength, y, ax.tickColor, ax.tickWidth),
          );
          // A label reaches about 0.4 of its size above and below its
          // middle. A label at an end of the row moves inside it, so it
          // never meets the label of the next row.
          const lowest = yTop + 0.4 * label;
          const highest = yBot - 0.4 * label;
          const middle =
            lowest <= highest
              ? Math.min(Math.max(y, lowest), highest)
              : (yTop + yBot) / 2;
          svg.appendChild(
            text(
              x + ax.tickLength + ax.tickPadding,
              middle + 0.35 * label,
              axis.labels[k] ?? "",
              ax.labelColor,
              "start",
              label,
            ),
          );
        });
      }
    }

    // Group labels, rotated: cluster names are long and would collide flat.
    // Turned 45 degrees, the lines of two neighbours are cellW / sqrt(2)
    // from each other; when that is less than the label size, only every
    // k-th label is drawn.
    const colRoom = colLabelRoom(layout.bottom, label);
    const colStep = Math.max(
      1,
      Math.ceil(label / (layout.cellW * Math.SQRT1_2) - 1e-9),
    );
    for (let c = 0; c < g.length; c += colStep) {
      const x = layout.left + (c + 0.5) * layout.cellW;
      const y = layout.top + layout.plotH + 8;
      const t = text(
        x,
        y,
        fit(g[c] ?? "NA", colRoom, label),
        theme.foreground,
        "end",
        label,
      );
      t.setAttribute("transform", `rotate(-45 ${x} ${y})`);
      groupTexts[c] = svg.appendChild(t);
    }
  }

  // ---- SVG helpers ----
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

  function doResize(w: number, h: number) {
    fitBox(w, h);
    layoutCanvas();
    render();
  }

  {
    const m = measure(el);
    doResize(m.width, m.height);
  }

  const instance: PlotomicsInstance<ViolinOptions> = {
    setData(next) {
      // New data starts with no group emphasized.
      emphasis.clear();
      data = next;
      render();
    },
    setOptions(next) {
      opts = mergeOptions(opts, next);
      theme = resolveTheme(opts.theme);
      sizes = textSizes(theme);
      // A new padding changes the plot box: it is drawn as a resize is,
      // from the data as it is.
      doResize(outerW, outerH);
    },
    resize(w, h) {
      doResize(w, h);
    },
    exportSVG() {
      // The plot as the screen shows it, with a group emphasized or not.
      const out = svg.cloneNode(true) as SVGSVGElement;
      const img = document.createElementNS(SVG_NS, "image");
      img.setAttribute("x", "0");
      img.setAttribute("y", "0");
      img.setAttribute("width", String(width));
      img.setAttribute("height", String(height));
      img.setAttribute("href", shownCanvas().toDataURL("image/png"));
      out.insertBefore(img, out.firstChild);
      return serializeSVG(
        padSVG(out, width, height, plot.padding, theme.background, el),
      );
    },
    async exportPNG(scale = 2) {
      // The canvas with the axes, labels and legend over it.
      return compositePNG({
        width,
        height,
        scale,
        padding: plot.padding,
        background: theme.background,
        element: el,
        layers: [{ canvas: shownCanvas(), x: 0, y: 0, width, height }],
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

// The plot, with the title, the subtitle and the caption of
// TitleOptions drawn around it.
export const createViolin = withTitles(createUntitled);

// ---- small utilities ----
function uniq(col: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const v of col) {
    if (seen.has(v)) continue;
    seen.add(v);
    out.push(v);
  }
  return out;
}
function esc(s: string): string {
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
function mergeOptions(
  base: ViolinOptions,
  next?: Partial<ViolinOptions>,
): ViolinOptions {
  if (!next) return { ...base };
  return { ...base, ...next, theme: { ...base.theme, ...(next.theme ?? {}) } };
}
