/**
 * Embedding scatter: a 2-D viewer for the output of dimensionality reduction
 * (UMAP, t-SNE, PCA) at large scale.
 *
 * It is a specialization of the Volcano reference component. Points render on
 * the GPU through regl-scatterplot (hundreds of thousands to millions of
 * cells). A crisp SVG overlay carries the legend, in a gutter right of the
 * points or in a band above or below them, and an optional axis frame, whose
 * gridlines sit in an SVG under the points. The `color` column is either
 * categorical (string cluster or cell-type labels, with a discrete legend, or
 * with each cluster's name on the plot at its centre) or continuous (numbers,
 * with a sequential colormap and a colorbar). Hovering a legend entry or a
 * point fades the other clusters, and a click on an entry keeps the fade.
 * Lasso selection is on, and the `onSelect` option and the `selectedIndices`
 * of the returned instance give the selected indices. A selection keeps the
 * colours of its points and fades the others.
 *
 * With a `linkGroup` the plot shares its selection and hover with the other
 * plots of that group, and with `"view"` in `linkChannels` its pan and zoom
 * (see core/link.ts). Points match across plots by their key: `linkKey`.
 *
 * Pan and zoom stay inside the data unless `boundedView` is false, and a
 * double-click or the reset button in the top right corner of the plot area
 * goes back to the view of all the data, in a short transition (see
 * core/view.ts and core/transition.ts). The file has the
 * structure of the volcano: exported pure helpers plus a factory that returns a
 * PlotomicsInstance.
 *
 * ## Data
 * - `columns.x`, `columns.y`  `number[]`             embedding coordinates (required)
 * - `columns.color`           `string[] | number[]`  optional; strings ⇒ categorical,
 *                                                     numbers ⇒ continuous
 * - `columns.label`           `string[]`             optional per-point tooltip label
 */
import {
  type PlotomicsData,
  type PlotomicsFactory,
  type PlotomicsInstance,
  type PlotomicsTheme,
  type Column,
  type RampName,
  type TextSizes,
  resolveTheme,
  textSizes,
  createTooltip,
  createPlotBox,
  type Tooltip,
  measure,
  releaseContainer,
  textWidth,
  fitText,
  dpr,
  serializeSVG,
  padSVG,
  compositePNG,
  fitDomainTicks,
  formatTicks,
  OKABE_ITO,
  MISSING_GREY,
  ramp,
  sampleRamp,
  toNdc,
  baseDomains,
  fitView,
  isStartView,
  START_VIEW,
  type ViewMatrix,
  frameView,
  atView,
  boundCamera,
  holdCamera,
  createResetButton,
  createRenderLoop,
  afterQuiet,
  categoricalColors,
  colorDomain,
  formatValue,
  isDivergingRamp,
  type LinkChannel,
  type LinkKeys,
  type LinkMessage,
  type LinkShape,
  type LinkView,
  DEFAULT_LINK_CHANNELS,
  LINK_FADE,
  boundView,
  createLinkLayer,
  createLinkPort,
  linkKeyColumn,
  linkKeys,
  sameView,
  type LegendBox,
  type LegendHandle,
  type LegendSpec,
  layoutLegend,
  drawLegend,
  createEmphasis,
  fromLegend,
  FADED_OPACITY,
  type DataLegendPosition,
  type DataLabelHandle,
  type GroupCentre,
  DATA_LABEL_MIN_SHARE,
  groupCentres,
  placeDataLabels,
  drawDataLabels,
  type Transition,
  animate,
  onlyPaddingChanged,
} from "../core/index.js";
import { type TitleOptions, titleGaps, withTitles } from "../core/titles.js";
import { placeAxisTitle } from "../core/axis.js";
import { fitAxisTicks } from "../core/ticks.js";
import { pointIndex, whenIdle } from "../core/link.js";
import {
  hideUnreadableColours,
  scatterBackground,
  scatterColour,
} from "../core/paint.js";
import { guardDestroy, uniqueId } from "../core/dom.js";
import createScatterplot from "regl-scatterplot";
import { scaleLinear } from "d3-scale";
import { ticks as d3ticks } from "d3-array";

/** How the `color` column is read: from its type, or forced to categories
 * or to a continuous ramp. */
export type EmbeddingColorMode = "auto" | "categorical" | "continuous";

export interface EmbeddingOptions extends TitleOptions {
  /**
   * Point diameter in pixels. Under the default `pointScaleMode` the
   * renderer scales it with the camera, and on a view zoomed far out it
   * stops at a single pixel, whatever the value set here. `null` (the
   * default) sizes the points by how many there are: 6 px up to 5,000 points, down to 3 px at
   * 500,000 and more.
   */
  pointSize: number | null;
  /**
   * How `pointSize` responds to zoom. `"asinh"` (the default) and `"linear"`
   * shrink the points as you zoom out, which keeps a dense embedding readable.
   * Both stop at one pixel once the camera scale drops below `1 / pointSize`.
   * On a plot whose data range is far from unit size, such as PCA scores,
   * `pointSize` then has no visible effect. `"constant"` sizes the points in
   * screen pixels at every zoom, as a small cohort scatter needs.
   */
  pointScaleMode: "asinh" | "linear" | "constant";
  /** Point opacity in `[0, 1]`. */
  opacity: number;
  /**
   * How to read the `color` column. `"auto"` goes by its type: strings are
   * categorical and numbers continuous.
   */
  colorMode: EmbeddingColorMode;
  /** Ramp used for continuous coloring: `"viridis"`, `"rdbu"`, `"ltc"` or
   * `"ltcdiv"`. */
  colormap: RampName;
  /**
   * Low end of the continuous colour range. `null` (the default) takes the
   * smallest value, and with a diverging colormap the range is symmetric
   * about `vcenter`. A value below it takes the colour of the low end.
   */
  vmin: number | null;
  /** High end of the continuous colour range, read as `vmin` is. */
  vmax: number | null;
  /**
   * The value a diverging colormap ("rdbu", "ltcdiv") puts at its neutral
   * middle: the automatic range is symmetric about it, and a `vmin` or
   * `vmax` given alone is mirrored about it. `null` (the default) is 0. It
   * changes nothing with a sequential colormap, or when both `vmin` and
   * `vmax` are given.
   */
  vcenter: number | null;
  /**
   * With continuous colour, draw the points with higher values over those
   * with lower ones, so a few high cells stay in view in a dense cloud.
   * `false` draws them in row order.
   */
  highOnTop: boolean;
  /**
   * Explicit category order for categorical coloring. Each category takes the
   * palette entry at its position in this list, and each gets a legend row even
   * when no point carries it, so the colors stay put as the data changes.
   * `null` (the default) sorts text categories in natural order and numbers by
   * value. Categories found in the data but missing from this list come after
   * it, sorted the same way.
   */
  categories: string[] | null;
  xLabel: string;
  yLabel: string;
  /** Draw the axis frame and ticks. Embeddings usually hide the axes. */
  showAxes: boolean;
  /** Draw the legend (discrete swatches, or a colorbar when continuous). */
  showLegend: boolean;
  /**
   * Where the legend of the clusters goes: `"right"` (the default), a column
   * in a gutter right of the points; `"top"` or `"bottom"`, rows above or
   * under the plot; `"data"`, each cluster's name on the plot at its
   * centre, the median of its points, with no legend beside it; or
   * `"none"`. A legend lists 20 clusters at most, the rest counted in a
   * "+N more" entry. On the plot, names never overlap: where two would
   * meet, the smaller cluster's name moves or is left out, and a cluster
   * with fewer than 0.2% of the points gets none, nor do the points with no
   * value. The names follow pan and zoom. Hovering an entry or a point
   * fades the other clusters, and their names; a click on an entry keeps
   * the fade until a second click on it or a click on empty space. A
   * colour bar stays right of the points for every position but `"none"`.
   */
  legendPosition: DataLegendPosition;
  /**
   * Fraction of the data range added as padding around the fitted view. A
   * larger value zooms out further. Defaults to 0.04.
   */
  padding: number;
  /**
   * How the fitted view maps data units onto pixels. `"fill"` (the default)
   * stretches each axis on its own so the cloud fills the canvas, as a UMAP
   * needs: its axes carry no units and its shape is arbitrary. `"equal"` gives
   * both axes the same units per pixel, so a distance means the same in x as in
   * y. Use it whenever the axes share units and their relative spread is part
   * of the claim, as for PCA or PCoA scores. There a stretched view draws a
   * component that explains 4% as large as one that explains 34%.
   */
  aspect: "fill" | "equal";
  /**
   * What a plain drag does. `"panZoom"` (the default) pans and zooms, and
   * `"lasso"` draws a selection. In either mode a drag with Shift held, or
   * a click on the handle that a click on empty space shows, also draws a
   * selection, and a click on a point selects it. The wheel zooms in both
   * modes.
   */
  mouseMode: "panZoom" | "lasso";
  /**
   * Called with the point indices after a lasso selection or deselection,
   * and when the plot shows a selection from its link group. JavaScript
   * only: callbacks do not cross the bridge to R or Python.
   */
  onSelect: ((indices: number[]) => void) | null;
  /**
   * The link group of the plot. Plots in one group share a selection and a
   * hover, and with `"view"` in `linkChannels` the range in view: a lasso
   * here fades the points of the other plots that it leaves out (see
   * `linkPlots`). `null` (the default) links the plot to none.
   */
  linkGroup: string | null;
  /**
   * The data column that holds the key of each point, such as a cell
   * barcode. The plots of a link group match points by it. `null` (the
   * default) takes the `label` column, or the row number when there is
   * none.
   */
  linkKey: string | null;
  /**
   * What the plot shares with its link group: `"select"`, `"hover"` and
   * `"view"`. The default is `["select", "hover"]`. Add `"view"` to link two
   * embeddings of the same coordinates: a pan or zoom in one then moves
   * the other.
   */
  linkChannels: LinkChannel[];
  /**
   * Called with each link message the plot sends to its group: the
   * selections, hovers and views its user makes. The Python binding passes
   * them on through the kernel. JavaScript only.
   */
  onLink: ((message: LinkMessage) => void) | null;
  /**
   * Keep pan and zoom inside the data: zooming out stops at the view that
   * shows all of it, a pan stops at its edges, and zooming in stops at
   * 1/10,000 of its range on each axis. `false` lets the view move freely.
   * Either way a double-click, the reset button in the top right corner of
   * the plot area, or `resetView()` goes back to the view of all the data.
   * A double-click also clears the lasso selection. An unbounded view turns
   * with Alt and a drag while the axes are hidden.
   */
  boundedView: boolean;
  theme: Partial<PlotomicsTheme>;
}

export const defaultEmbeddingOptions: EmbeddingOptions = {
  pointSize: null,
  pointScaleMode: "asinh",
  opacity: 0.8,
  colorMode: "auto",
  colormap: "viridis",
  vmin: null,
  vmax: null,
  vcenter: null,
  highOnTop: true,
  categories: null,
  xLabel: "UMAP 1",
  yLabel: "UMAP 2",
  showAxes: false,
  showLegend: true,
  legendPosition: "right",
  padding: 0.04,
  aspect: "fill",
  mouseMode: "panZoom",
  onSelect: null,
  linkGroup: null,
  linkKey: null,
  linkChannels: [...DEFAULT_LINK_CHANNELS],
  onLink: null,
  boundedView: true,
  theme: {},
};

/**
 * Instance handle. It adds the current lasso selection to the methods that
 * every component's handle has.
 */
export interface EmbeddingInstance extends PlotomicsInstance<EmbeddingOptions> {
  /**
   * Indices of the points selected, by the lasso, a click or the link
   * group; empty when there are none.
   */
  readonly selectedIndices: number[];
  /**
   * Go back to the home view, the one that shows all the data, as a
   * double-click or the reset button does. Does nothing at the home view,
   * and nothing after `destroy()`. The selection stays.
   */
  resetView(): void;
}

const SVG_NS = "http://www.w3.org/2000/svg";
/** Space around the plot area, in px. */
interface Margins {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/** Whether two sets of margins are the same on every side. */
function sameSides(a: Margins, b: Margins): boolean {
  return (
    a.top === b.top &&
    a.right === b.right &&
    a.bottom === b.bottom &&
    a.left === b.left
  );
}

/**
 * The largest shares of the plot box that the left and right axis margins
 * take for long tick labels.
 */
const MAX_LEFT_SHARE = 0.4;
const MAX_RIGHT_SHARE = 0.2;
/** With no axes, the theme padding is the room around the plot area. */
const BARE_MARGIN = { top: 0, right: 0, bottom: 0, left: 0 };
/** Room between the plot area and the legend in the gutter right of it. */
const LEGEND_GAP = 8;
/**
 * How far the hover target of a legend entry reaches past its swatch and
 * its text, in px. The legend keeps it inside the widget.
 */
const LEGEND_HIT = 2;
/** The largest share of the widget's width the categorical legend takes. */
const MAX_LEGEND_SHARE = 0.4;
/** The largest share of the widget's height a legend above or below takes. */
const LEGEND_BAND_SHARE = 0.2;
/** How far the pointer may move between a press and a click, in px. */
const CLICK_SLOP = 4;
/** Gradient swatches sampled from the ramp for continuous coloring. */
const CONTINUOUS_STEPS = 256;
/** The most points a hover from the link group outlines. */
const MAX_RINGS = 64;
/**
 * How long after a wheel step or the end of a drag a view change counts as
 * the user's, in ms. Only those go to the link group.
 */
const USER_VIEW_MS = 400;
/** Cap on discrete legend rows before collapsing into a "+N more" line. */
const LEGEND_MAX = 20;
/** Colour for a point whose colour value is missing, and its legend entry. */
const MISSING_COLOR = MISSING_GREY;
const MISSING_LABEL = "NA";

// ---------------------------------------------------------------------------
// Pure helpers (unit-tested without a GPU; see test/embedding.test.ts)
// ---------------------------------------------------------------------------

/** The point size for up to this many points, in px. */
const AUTO_POINT_MAX = 6;
/** The point size from this many points on, in px. */
const AUTO_POINT_MIN = 3;
/** The number of points up to which the points take the largest size. */
const AUTO_POINT_FEW = 5_000;
/** The number of points from which the points take the smallest size. */
const AUTO_POINT_MANY = 500_000;

/**
 * The point diameter in px for `n` points, when no `pointSize` is given:
 * 6 px for up to 5,000 points, 3 px for 500,000 and more, and in between
 * a straight line in log10(n):
 *
 *     size = 6 - 1.5 * log10(n / 5,000)
 *
 * which gives about 6 px at 1,000 points, 5.5 at 10,000, 4.0 at 100,000
 * and 3 at 500,000. A small embedding gets points large enough to show
 * the shape of its clusters, and a large one stays as fine as before.
 */
export function autoPointSize(n: number): number {
  if (!(n > AUTO_POINT_FEW)) return AUTO_POINT_MAX;
  if (n >= AUTO_POINT_MANY) return AUTO_POINT_MIN;
  const t =
    Math.log10(n / AUTO_POINT_FEW) /
    Math.log10(AUTO_POINT_MANY / AUTO_POINT_FEW);
  return AUTO_POINT_MAX - (AUTO_POINT_MAX - AUTO_POINT_MIN) * t;
}

/**
 * The point diameter in px: `pointSize` when it is a finite number above
 * 0, and otherwise the size {@link autoPointSize} gives for `n` points.
 */
export function resolvePointSize(
  pointSize: number | null | undefined,
  n: number,
): number {
  return typeof pointSize === "number" &&
    Number.isFinite(pointSize) &&
    pointSize > 0
    ? pointSize
    : autoPointSize(n);
}

/** Min/max of a numeric column with symmetric padding (fraction of range).
 * Degenerate/empty input widens to a unit range so scales stay well-defined. */
export function paddedExtent(
  col: ArrayLike<number>,
  pad = 0.04,
): [number, number] {
  let min = Infinity;
  let max = -Infinity;
  const n = col.length;
  for (let i = 0; i < n; i += 1) {
    const v = col[i] as number;
    // R sends NA as null, which compares as 0; skip anything not finite.
    if (!Number.isFinite(v)) continue;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [0, 1];
  if (min === max) return [min - 1, max + 1];
  const d = (max - min) * pad;
  return [min - d, max + d];
}

/** Widen the two domains so both axes carry the same data units per pixel.
 *
 * The axis that is already coarser wins and the other is expanded around its
 * midpoint, so this only ever zooms out: every point that fitted before still
 * fits. Returns the inputs unchanged when the plot area is degenerate, which
 * happens while a container is still being laid out. */
export function equalAspectDomains(
  xDomain: [number, number],
  yDomain: [number, number],
  width: number,
  height: number,
): [[number, number], [number, number]] {
  const xr = xDomain[1] - xDomain[0];
  const yr = yDomain[1] - yDomain[0];
  if (!(width > 0) || !(height > 0) || !(xr > 0) || !(yr > 0)) {
    return [xDomain, yDomain];
  }
  const unitsPerPx = Math.max(xr / width, yr / height);
  const halfX = (unitsPerPx * width) / 2;
  const halfY = (unitsPerPx * height) / 2;
  const cx = (xDomain[0] + xDomain[1]) / 2;
  const cy = (yDomain[0] + yDomain[1]) / 2;
  return [
    [cx - halfX, cx + halfX],
    [cy - halfY, cy + halfY],
  ];
}

/**
 * True when a column holds strings (categorical), not numbers. The first
 * value that is not missing decides, since R sends a leading NA as null.
 */
export function isStringColumn(col: Column): col is string[] {
  const values = col as ArrayLike<unknown>;
  for (let i = 0; i < values.length; i += 1) {
    const v = values[i];
    if (v == null || (typeof v === "number" && Number.isNaN(v))) continue;
    return typeof v === "string";
  }
  return false;
}

// One collator for every comparison: building the options per call made a
// sort of 50,000 labels take seconds.
const COLLATOR = new Intl.Collator(undefined, { numeric: true });

/** Compare category names in natural order, so "cluster 2" < "cluster 10". */
export function naturalCompare(a: string, b: string): number {
  return COLLATOR.compare(a, b) || (a < b ? -1 : a > b ? 1 : 0);
}

/**
 * Sort distinct category values: numbers by value (a numeric column forced to
 * categories), text in natural order.
 */
export function sortCategories(values: Iterable<unknown>): string[] {
  const all = [...values];
  if (all.length && all.every((v) => typeof v === "number")) {
    return (all as number[]).sort((a, b) => a - b).map(String);
  }
  return all.map(String).sort(naturalCompare);
}

/**
 * Decide whether the `color` column should be drawn categorical or continuous.
 * `"auto"` detects from the column type (string column ⇒ categorical, else
 * continuous). A `force` of `"categorical"` wins, and so does
 * `"continuous"` on numbers; text has no place on a ramp, so a text column
 * stays categorical.
 */
export function resolveColorMode(
  col: Column | undefined,
  force: EmbeddingColorMode = "auto",
): "categorical" | "continuous" | null {
  // A column with no value at all colours nothing, in either mode.
  if (!col || !hasValue(col)) return null;
  if (force === "categorical") return force;
  return isStringColumn(col) ? "categorical" : "continuous";
}

/**
 * The order to draw points in for continuous colour: those with no value
 * first, then by value from low to high, so the highest end on top. Equal
 * values keep their order. `values` holds one value per drawn point.
 */
export function valueOrder(values: ArrayLike<number>): number[] {
  const n = values.length;
  const key = new Float64Array(n);
  for (let i = 0; i < n; i += 1) {
    const v = values[i] as number;
    key[i] = Number.isFinite(v) ? v : Number.NEGATIVE_INFINITY;
  }
  return Array.from({ length: n }, (_, i) => i).sort(
    (a, b) => (key[a] as number) - (key[b] as number) || a - b,
  );
}

/** Whether a column holds at least one value that is not missing. */
function hasValue(col: Column): boolean {
  const values = col as ArrayLike<unknown>;
  for (let i = 0; i < values.length; i += 1) {
    const v = values[i];
    if (v != null && !(typeof v === "number" && Number.isNaN(v))) return true;
  }
  return false;
}

/**
 * Map categorical labels to dense integer indices plus the ordered category
 * list, which is also the palette-assignment order. Text categories are in
 * natural order ("cluster 2" before "cluster 10"), as ggplot2 and scanpy
 * sort them.
 *
 * Pass `order` to fix that order yourself (R sends a factor's levels, Python
 * a Categorical's categories). Its entries come first and keep their index
 * whether or not any point carries them, which is what lets a caller pin a
 * specific color to a specific category; labels outside it follow, in
 * natural order.
 *
 * A missing label (null from R, NaN or null from Python) gets the category
 * "NA", placed last; `missing` is its index, or -1 when there is none.
 */
export function categoryToIndex(
  labels: ArrayLike<unknown>,
  order?: readonly string[] | null,
): {
  indices: Int32Array;
  categories: string[];
  missing: number;
} {
  const isMissing = (v: unknown) =>
    v == null || (typeof v === "number" && Number.isNaN(v));
  const given: string[] = [];
  const seen = new Set<string>();
  if (order) {
    for (const name of order) {
      const key = String(name);
      if (seen.has(key)) continue;
      seen.add(key);
      given.push(key);
    }
  }
  const extra = new Map<string, unknown>();
  let anyMissing = false;
  for (let i = 0; i < labels.length; i += 1) {
    const v = labels[i];
    if (isMissing(v)) {
      anyMissing = true;
      continue;
    }
    // Stringify: a numeric column forced to categorical arrives here as numbers,
    // and a number has no `.length`, which would make the legend box width NaN.
    const key = String(v);
    if (!seen.has(key) && !extra.has(key)) extra.set(key, v);
  }
  const categories = [...given, ...sortCategories(extra.values())];
  const lookup = new Map<string, number>();
  categories.forEach((c, i) => {
    lookup.set(c, i);
  });
  const missing = anyMissing ? categories.length : -1;
  // A real category may be named "NA" too; the missing one then says so.
  if (anyMissing) {
    categories.push(
      lookup.has(MISSING_LABEL) ? `${MISSING_LABEL} (missing)` : MISSING_LABEL,
    );
  }
  const indices = new Int32Array(labels.length);
  for (let i = 0; i < labels.length; i += 1) {
    const v = labels[i];
    indices[i] = isMissing(v) ? missing : (lookup.get(String(v)) as number);
  }
  return { indices, categories, missing };
}

/**
 * The rows that have a finite x and y. A missing coordinate (null from R,
 * NaN from Python) has no place on the plot, so its row is not drawn.
 */
export function drawableRows(
  x: ArrayLike<number | null>,
  y: ArrayLike<number | null>,
): Int32Array {
  const n = Math.min(x.length, y.length);
  const rows: number[] = [];
  for (let i = 0; i < n; i += 1) {
    const a = x[i];
    const b = y[i];
    if (a == null || b == null) continue;
    if (Number.isFinite(a) && Number.isFinite(b)) rows.push(i);
  }
  return Int32Array.from(rows);
}

/** The values of `col` at `rows`, as numbers (null becomes NaN). */
function pickNumbers(col: ArrayLike<unknown>, rows: Int32Array): Float32Array {
  const out = new Float32Array(rows.length);
  for (let k = 0; k < rows.length; k += 1) {
    const v = col[rows[k] as number];
    out[k] = v == null ? Number.NaN : Number(v);
  }
  return out;
}

/** The values of `col` at `rows`. */
function pickValues(col: ArrayLike<unknown>, rows: Int32Array): unknown[] {
  return Array.from(rows, (i) => col[i]);
}

/**
 * Normalize a numeric column into `[0, 1]`. Uses an explicit `[min, max]` range
 * when given, else the column's own extent. A degenerate range maps everything
 * to `0.5`; out-of-range values clamp; non-finite values map to `0`.
 */
export function normalizeToUnit(
  col: ArrayLike<number>,
  range?: [number, number],
): Float32Array {
  const n = col.length;
  const out = new Float32Array(n);
  let lo: number;
  let hi: number;
  if (range) {
    [lo, hi] = range;
  } else {
    lo = Infinity;
    hi = -Infinity;
    for (let i = 0; i < n; i += 1) {
      const v = col[i] as number;
      if (!Number.isFinite(v)) continue;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) {
      lo = 0;
      hi = 1;
    }
  }
  const span = hi - lo;
  if (span === 0) {
    out.fill(0.5);
    return out;
  }
  for (let i = 0; i < n; i += 1) {
    const v = col[i] as number;
    let t = (v - lo) / span;
    if (!Number.isFinite(t)) t = 0;
    else if (t < 0) t = 0;
    else if (t > 1) t = 1;
    out[i] = t;
  }
  return out;
}

/** Nice axis tick values for a domain. */
export function niceTicks(domain: [number, number], count = 6): number[] {
  return d3ticks(domain[0], domain[1], count);
}

/**
 * Margins around the plot area when the axes are drawn. They hold the tick
 * labels and the axis titles, so they grow with the text: 18, 20, 50 and 71
 * px at the default sizes of 13 px ticks and 15 px titles. The left margin
 * fits the y title and tick labels of about five characters; the plot
 * widens it, and the right margin, for longer tick labels (see
 * fitTickMargins).
 */
function axisMargins(sizes: TextSizes): Margins {
  return {
    top: Math.round(sizes.label + 5),
    right: Math.round(sizes.label + 7),
    bottom: Math.round(sizes.label + sizes.axisTitle + 22),
    left: Math.round(sizes.axisTitle + 4.3 * sizes.label),
  };
}

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

type LegendState =
  | {
      mode: "categorical";
      categories: string[];
      palette: string[];
      missing: number;
    }
  | { mode: "continuous"; domain: [number, number] }
  | null;

const createUntitled: PlotomicsFactory<EmbeddingOptions, EmbeddingInstance> = (
  el,
  initial,
) => {
  let opts: EmbeddingOptions = mergeOptions(
    defaultEmbeddingOptions,
    initial.options,
  );
  let theme = resolveTheme(opts.theme);
  // Text sizes and the axis margins that hold the text, from the theme:
  // those the text sizes give, and those in use, whose left and right sides
  // widen for long tick labels.
  let sizes = textSizes(theme);
  let baseAxisMargin = axisMargins(sizes);
  let axisMargin = baseAxisMargin;
  // True while the plot area takes axis margins just widened. The view it
  // then reports may only widen them again, so a change never undoes
  // itself.
  let settling = false;
  let data: PlotomicsData = initial.data ?? { columns: {} };

  // Layout / view state.
  let width = 0;
  let height = 0;
  // The visible range, which follows pan/zoom and drives the axes.
  let xDomain: [number, number] = [0, 1];
  let yDomain: [number, number] = [0, 1];
  // The range that [-1, 1] stands for, fixed at the last fit. Points are
  // always converted with this one, so a redraw at the current zoom lines up.
  let baseX: [number, number] = [0, 1];
  let baseY: [number, number] = [0, 1];
  // The plot area at the last fit, in px.
  let fitSize: [number, number] = [0, 0];
  // The home view: the camera view that shows all the data in the plot
  // area of now. A fit makes it the start view. When the plot area changes
  // while the view is away from home, the base ranges and the camera stay,
  // so the view keeps its place and its scale, and the home view frames
  // the new fit over the old ranges.
  let homeView: Float32Array = Float32Array.from(START_VIEW);
  // Whether the camera is at the home view, as of the last change to either.
  let atHome = true;
  // True while a fit runs: the plot area it changes is fitted after it.
  let fitting = false;
  // The height of the plot area the camera was last placed for, in px.
  let cameraHeight = 0;
  // The coordinates of the drawn points, which a fit frames.
  let fitData: { x: Float32Array; y: Float32Array } | null = null;
  let legend: LegendState = null;
  let selected: number[] = [];
  // Linked plots (see core/link.ts). The keys of the selection the link
  // group shares, as last sent or received; null when it has none.
  let groupKeys: string[] | null = null;
  // The key the group hovers, which the plot outlines, and the key this
  // plot sent last as hovered.
  let hoverKey: string | null = null;
  let sentHover: string | null = null;
  // The view last received, which the plot does not send back.
  let receivedView: LinkView | null = null;
  // When the user last zoomed, or ended a drag, in ms; whether a drag is
  // under way; and whether a reset the user asked for is under way. Only
  // the views these make go to the group.
  let userViewAt = Number.NEGATIVE_INFINITY;
  let userDragging = false;
  let userReset = false;
  // The data rows of the points of the last finished draw: what the
  // scatterplot shows, which a selection from the group is mapped onto.
  let shown: Int32Array = new Int32Array(0);
  // The number of points of the last draw, which the draw order is for.
  let drawnCount = 0;
  // New data waits for its render to decide on a fit: data that spans the
  // ranges of the data of the last fit keeps the view, as a Shiny app that
  // draws the plot again sends the same data.
  let dataPending = false;
  // The ranges of the last fit, leaving out the size of the plot area.
  let fittedKey = "";
  // The data whose text colours were last said to be drawn as categories.
  let warnedText: PlotomicsData | null = null;
  // The data rows that are drawn, in drawing order: the scatterplot's point k
  // is data row drawn[k]. Rows with a missing coordinate are left out.
  let drawn: Int32Array = new Int32Array(0);
  // Whether some drawn point has no colour value (drawn grey, keyed "NA").
  let missingColor = false;
  // The category of each drawn point, by the scatterplot's point number, in
  // categorical mode; null otherwise.
  let pointCode: Int32Array | null = null;
  // The centre of each cluster, worked out once for the data, the category
  // order and the colour mode, when the names go on the plot.
  let centreCache: {
    data: PlotomicsData;
    key: string;
    centres: GroupCentre[];
  } | null = null;
  // The legend laid out for the room it has, and where it goes; the legend
  // and the names on the plot as last drawn.
  let legendBox: LegendBox | null = null;
  let legendShown: LegendHandle | null = null;
  let labelsShown: DataLabelHandle | null = null;
  // The widths of the names on the plot, by text, size and font.
  const labelWidths = new Map<string, number>();
  // The point under the pointer, by the scatterplot's number; -1 for none.
  let hoveredPoint = -1;
  // The transition of a reset of the view under way, or null.
  let resetMove: Transition | null = null;
  /**
   * The cluster emphasized from the legend or the points, which keeps its
   * opacity while the others fade. A change sets the opacity of each
   * cluster in the scatterplot, a list of one number per cluster, and the
   * opacities of the legend and the names, and uploads no point.
   */
  const emphasis = createEmphasis((active) => {
    legendShown?.setActive(active);
    labelsShown?.setActive(active);
    if (!destroyed) void scatterplot.set(readyOpacity());
  });
  /**
   * The point colours of the last draw as given, with whether they came
   * from the ramp, which gives hex. A resize() reads the others again.
   */
  let pointColours: { colours: string[]; ramp: boolean } = {
    colours: [],
    ramp: false,
  };

  /** The point colours regl-scatterplot reads, from pointColours. */
  function glColours(): (string | [number, number, number, number])[] {
    const { colours, ramp } = pointColours;
    return ramp ? colours : colours.map((c) => scatterColour(c, el));
  }
  // One id per instance for the SVG elements, distinct across widgets that
  // load the module again each (as anywidget does). A shared id would make
  // every colorbar's `url(#…)` resolve to the first instance's gradient.
  const uid = uniqueId("plotomics-embedding");

  /**
   * The point diameter in px: `pointSize`, or with none the size for the
   * number of points of the last draw, or before the first draw, for the
   * rows of the data.
   */
  function pointSize(): number {
    const n = drawnCount || (data.columns.x?.length ?? 0);
    return resolvePointSize(opts.pointSize, n);
  }

  const xScale = scaleLinear().domain(xDomain);
  const yScale = scaleLinear().domain(yDomain);

  // DOM: a canvas (GPU points) inset by margins, between two full-size SVGs.
  // The one under it holds the gridlines, which show through the canvas
  // because regl-scatterplot leaves it transparent where there is no point.
  // The one over it holds the axes, the labels and the legend.
  el.style.position = el.style.position || "relative";
  const canvas = document.createElement("canvas");
  canvas.style.cssText = "position:absolute;display:block;";
  const under = document.createElementNS(SVG_NS, "svg") as SVGSVGElement;
  const svg = document.createElementNS(SVG_NS, "svg") as SVGSVGElement;
  for (const layer of [under, svg]) {
    layer.style.cssText =
      "position:absolute;inset:0;pointer-events:none;overflow:visible;";
  }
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
  plot.box.append(under, canvas, svg);
  const tooltip: Tooltip = createTooltip(el, theme);
  // Over the layers, in the top right corner of the plot area. A wheel
  // over it zooms the points.
  const resetButton = createResetButton(
    plot.box,
    el,
    () => resetView(),
    () => canvas,
  );

  // GPU scatter. It draws points in [-1, 1], and keeps the d3 scales in sync
  // with pan/zoom once fitView() has handed them over. See core/scatter.ts.
  // Lasso selection is enabled (the volcano reference disables it).
  const scatterplot = createScatterplot({
    canvas,
    xScale,
    yScale,
    pointSize: pointSize(),
    pointScaleMode: opts.pointScaleMode,
    opacity: opts.opacity,
    backgroundColor: scatterBackground(theme, el),
    mouseMode: opts.mouseMode,
    // Extra lasso affordances even in panZoom mode: click the handle that
    // appears, or press-and-hold then drag (touch-friendly).
    lassoInitiator: true,
    lassoOnLongPress: true,
    // A selection, made here or in a linked plot, keeps the colours of its
    // points (see pointColorActive) and fades the others.
    opacityInactiveScale: LINK_FADE,
    pointOutlineWidth: 0,
    pointSizeSelected: 0,
  });
  // The camera stays inside the view of all the data, the one the last
  // fit made, unless boundedView is false.
  // The axes do not turn with the points, so the view turns only while
  // they are hidden.
  const cameraBounds = boundCamera(scatterplot, {
    bounded: () => opts.boundedView !== false,
    aspect: () => innerW() / innerH(),
    home: () => homeView,
    rotatable: () => !opts.showAxes,
  });
  // A pan or zoom made while a fit runs waits, and applies on top of the
  // fitted view once the fit is done.
  holdCamera(scatterplot, () => fitting);
  const loop = createRenderLoop((fit) => render(fit));
  let destroyed = false;
  // Until the person pans or zooms, the plot keeps showing all the data, so
  // it fits again once a resize has settled. This also covers the first
  // draw, which happens at measure()'s 640x480 fallback when the container
  // has not been laid out yet. After a pan or zoom it keeps their view.
  // The camera is read again here: the view event of a pan or zoom comes
  // on a timer after the frame that applied it, and can come after this.
  const refitAfterResize = afterQuiet(() => {
    if (!data.columns.x) return;
    syncHome();
    if (atHome) applyData(true);
  }, 120);

  scatterplot.subscribe("pointOver", (k: number) => {
    hoveredPoint = k;
    // A drag pans the view or draws a lasso: no tooltip until it ends.
    if (pressed) forgetHover();
    else {
      showTip(drawn[k] ?? k);
      shareHover(drawn[k] ?? k);
      emphasis.hover(clusterOf(k));
    }
  });
  scatterplot.subscribe("pointOut", () => {
    hoveredPoint = -1;
    tooltip.hide();
    shareHover(null);
    emphasis.hover(null);
  });
  scatterplot.subscribe("select", ({ points }: { points: number[] }) => {
    // Report data rows, not the scatterplot's point numbers.
    selected = points.map((k) => drawn[k] ?? k);
    opts.onSelect?.(selected.slice());
    shareSelection();
  });
  scatterplot.subscribe("deselect", () => {
    selected = [];
    opts.onSelect?.([]);
    shareSelection();
  });
  scatterplot.subscribe("view", () => {
    // A view published after destroy() has no camera to read.
    if (destroyed) return;
    const was = [...xDomain, ...yDomain];
    // Domains were mutated in place by the scatterplot; redraw the overlay.
    xDomain = xScale.domain() as [number, number];
    yDomain = yScale.domain() as [number, number];
    // The reset button shows while the view is away from home.
    syncHome();
    renderOverlay();
    // The point the tooltip names has moved with the view. The scatterplot
    // also reports views that did not move, and its reports come late, so
    // one can arrive after the pointer found a point: such a view keeps the
    // hover.
    const now = [...xDomain, ...yDomain];
    if (now.some((v, i) => v !== was[i])) forgetHover();
    shareView();
  });
  // A lasso stops the hover, and the tooltip would stay through it.
  scatterplot.subscribe("lassoStart", () => forgetHover());

  /**
   * Hide the tooltip, and forget the hovered point, so the next move of
   * the pointer names the point under it, also when that is the same one.
   */
  function forgetHover() {
    tooltip.hide();
    // Without preventEvent: a "pointOut" follows, which ends a hover the
    // scatterplot has reported but not yet delivered.
    scatterplot.hover(-1);
    hoveredPoint = -1;
    shareHover(null);
    emphasis.hover(null);
  }

  /** The cluster of the scatterplot's point `k`, as the legend keys it. */
  function clusterOf(k: number): string | null {
    if (legend?.mode !== "categorical" || !pointCode) return null;
    return legend.categories[pointCode[k] ?? -1] ?? null;
  }

  /**
   * The opacity of the points, and the colours and opacity of the selected
   * ones, for the emphasis of now. With categories each has its own
   * opacity, from a list the scatterplot reads by the category of a point:
   * the emphasized cluster keeps the plot's opacity and the others take
   * FADED_OPACITY of it. A selection fades the points outside it by
   * LINK_FADE on top, so a point outside both the selection and the
   * emphasized cluster takes both fades. A colour that paints nothing
   * takes an opacity of 0.
   */
  function opacityEncoding(): Record<string, unknown> {
    const gl = glColours();
    if (legend?.mode !== "categorical") {
      return { opacityBy: null, opacity: opts.opacity, pointColorActive: gl };
    }
    const active = emphasis.active;
    const opacity: number[] = [];
    const selected: [number, number, number, number][] = [];
    legend.categories.forEach((name, i) => {
      const c = gl[i];
      const rgba = (Array.isArray(c) ? c : scatterColour(c, el)) as [
        number,
        number,
        number,
        number,
      ];
      const fade = active === null || active === name ? 1 : FADED_OPACITY;
      opacity.push(opts.opacity * fade * rgba[3]);
      selected.push([rgba[0], rgba[1], rgba[2], fade * rgba[3]]);
    });
    return { opacityBy: "category", opacity, pointColorActive: selected };
  }

  /**
   * The opacity encoding of now (see opacityEncoding), with the
   * scatterplot made ready for it. regl-scatterplot compares a new list of
   * opacities with its own as a set of values, and keeps its own when the
   * two hold the same values, so a list that only moves its values between
   * clusters, as a move of the emphasis from one cluster to another does,
   * would not reach the points. A list one longer goes in first.
   */
  function readyOpacity(): Record<string, unknown> {
    const enc = opacityEncoding();
    if (!destroyed && Array.isArray(enc.opacity)) {
      void scatterplot.set({ opacity: [...enc.opacity, 0] });
    }
    return enc;
  }

  /**
   * Move the camera to `view` and draw a frame. The frame applies the move:
   * it sets the domains of the scales from the camera and reports the view,
   * which draws the axes, the names and the outlines again. A move with no
   * frame asked for would leave the scales on the old view.
   */
  function moveCamera(view: ArrayLike<number>) {
    void scatterplot.set({ cameraView: Float32Array.from(view) });
    scatterplot.redraw();
  }

  /** Give the scatterplot a new size and keep the camera, as moveCamera does. */
  function resizeCamera(w: number, h: number): Promise<void> {
    return scatterplot.set({ width: w, height: h }).then(() => {
      if (destroyed) return;
      moveCamera(scatterplot.get("cameraView") as ArrayLike<number>);
    });
  }

  // ---- linked plots ----
  const link = createLinkPort({
    receive(message) {
      if (message.channel === "select") {
        groupKeys = message.keys.length ? message.keys : null;
        showGroupSelection();
      } else if (message.channel === "hover") {
        hoverKey = message.key;
        drawHover();
      } else {
        showView(message.view);
      }
    },
    sent: (message) => opts.onLink?.(message),
  });
  // The outline of the point the group hovers, over the other layers.
  const linkLayer = createLinkLayer(plot.box);

  // The keys of the rows, kept for the data and the key column.
  let keyCache: {
    data: PlotomicsData;
    linkKey: string | null;
    keys: LinkKeys;
  } | null = null;
  function keys(): LinkKeys {
    if (
      !keyCache ||
      keyCache.data !== data ||
      keyCache.linkKey !== opts.linkKey
    ) {
      const n = data.columns.x?.length ?? 0;
      keyCache = {
        data,
        linkKey: opts.linkKey,
        keys: linkKeys(linkKeyColumn(data, opts.linkKey, "embedding"), n),
      };
    }
    return keyCache.keys;
  }

  // The drawn point of each row, kept for the points shown.
  let pointCache: { shown: Int32Array; points: Int32Array } | null = null;
  function pointsOfRows(): Int32Array {
    if (!pointCache || pointCache.shown !== shown) {
      const n = data.columns.x?.length ?? 0;
      pointCache = { shown, points: pointIndex(shown, n) };
    }
    return pointCache.points;
  }

  // In a link group, the rows of each key are found while the page is idle,
  // so the first hover or selection from the group does not wait for them.
  let cancelWarm: (() => void) | null = null;
  function warmKeys() {
    if (cancelWarm || link.group === null) return;
    cancelWarm = whenIdle(() => {
      cancelWarm = null;
      if (!destroyed && link.group !== null) keys().rowsOf([]);
    });
  }

  /** Send the selection made here to the link group, as keys. */
  function shareSelection() {
    if (!link.has("select")) return;
    const k = keys();
    const sent: string[] = [];
    for (const row of selected) {
      const key = k.keyOf(row);
      if (key !== null) sent.push(key);
    }
    // A plot with nothing selected and no group selection has nothing to
    // clear.
    if (!sent.length && groupKeys === null) return;
    groupKeys = sent.length ? sent : null;
    link.send({ channel: "select", keys: sent });
  }

  /** Send the point hovered here to the link group, by its key. */
  function shareHover(row: number | null) {
    if (!link.has("hover")) return;
    const key = row === null ? null : keys().keyOf(row);
    if (key === sentHover) return;
    sentHover = key;
    link.send({ channel: "hover", key });
  }

  /**
   * Send the range in view to the link group, when the user panned, zoomed
   * or reset it here. A view from the group, and one that follows a
   * resize, is not sent.
   */
  function shareView() {
    const user =
      userDragging ||
      userReset ||
      performance.now() - userViewAt < USER_VIEW_MS;
    userReset = false;
    if (!link.has("view") || !user) return;
    const view: LinkView = {
      x: [xDomain[0], xDomain[1]],
      y: [yDomain[0], yDomain[1]],
    };
    if (sameView(view, receivedView)) return;
    link.send({ channel: "view", view });
  }

  /**
   * Show the group's selection as the plot's own: the points with its keys
   * keep their colours, the others fade, and `onSelect` hears the rows.
   * Waits for the points to be drawn.
   */
  function showGroupSelection() {
    if (destroyed || shown.length === 0) return;
    const rows = groupKeys ? keys().rowsOf(groupKeys) : [];
    const point = pointsOfRows();
    const points: number[] = [];
    const next: number[] = [];
    for (const row of rows) {
      const k = point[row] ?? -1;
      if (k < 0) continue;
      points.push(k);
      next.push(row);
    }
    if (points.length) scatterplot.select(points, { preventEvent: true });
    else scatterplot.deselect({ preventEvent: true });
    const same =
      next.length === selected.length &&
      next.every((r, i) => r === selected[i]);
    if (!same) {
      selected = next;
      opts.onSelect?.(selected.slice());
    }
  }

  /** Move the camera to show the range `view` a linked plot shows. */
  function showView(view: LinkView) {
    if (destroyed || !fitData) return;
    receivedView = view;
    const w = innerW();
    const h = innerH();
    let x: [number, number] = [view.x[0], view.x[1]];
    let y: [number, number] = [view.y[0], view.y[1]];
    if (opts.aspect === "equal") [x, y] = equalAspectDomains(x, y, w, h);
    const camera = frameView(x, y, baseX, baseY, w / h);
    if (opts.boundedView !== false) boundView(camera, w / h, homeView);
    moveCamera(camera);
  }

  /** Outline the points of the key the group hovers. */
  function drawHover() {
    const shapes: LinkShape[] = [];
    const cols = data.columns;
    if (hoverKey !== null && fitData && cols.x && cols.y) {
      const m = margin();
      const r = Math.max(4, pointSize() / 2 + 3);
      for (const row of keys().rowsOf([hoverKey])) {
        if (shapes.length >= MAX_RINGS) break;
        const px = pxX(num(cols.x, row));
        const py = pxY(num(cols.y, row));
        if (
          !(px >= m.left && px <= m.left + innerW()) ||
          !(py >= m.top && py <= m.top + innerH())
        ) {
          continue;
        }
        shapes.push({ x: px, y: py, r });
      }
    }
    linkLayer.draw(shapes, theme.foreground, theme.background);
  }

  // A pan or zoom by the user goes to the link group; one from it does not.
  const onUserWheel = () => {
    resetMove?.cancel();
    userViewAt = performance.now();
  };
  const onUserDown = () => {
    resetMove?.cancel();
    userDragging = true;
  };
  const onUserUp = () => {
    if (!userDragging) return;
    userDragging = false;
    userViewAt = performance.now();
  };
  canvas.addEventListener("wheel", onUserWheel, { passive: true });
  canvas.addEventListener("mousedown", onUserDown);
  canvas.addEventListener("touchstart", onUserDown, { passive: true });
  window.addEventListener("mouseup", onUserUp);
  window.addEventListener("touchend", onUserUp);
  const onLeave = () => {
    shareHover(null);
    emphasis.hover(null);
  };
  el.addEventListener("mouseleave", onLeave);
  // A click on empty space, not on a point and not at the end of a drag,
  // clears the emphasis a click on a legend entry kept.
  let pressAt: [number, number] | null = null;
  const onPress = (e: MouseEvent) => {
    pressAt = [e.clientX, e.clientY];
  };
  const onCanvasClick = (e: MouseEvent) => {
    const at = pressAt;
    pressAt = null;
    if (fromLegend(e) || hoveredPoint >= 0) return;
    if (at && Math.hypot(e.clientX - at[0], e.clientY - at[1]) > CLICK_SLOP) {
      return;
    }
    if (emphasis.pinned !== null) emphasis.click(null);
  };
  canvas.addEventListener("mousedown", onPress);
  canvas.addEventListener("click", onCanvasClick);

  const lastPointer = { x: 0, y: 0 };
  /** Whether a mouse button was down at the last move over the plot. */
  let pressed = false;
  const onMove = (e: MouseEvent) => {
    lastPointer.x = e.clientX;
    lastPointer.y = e.clientY;
    pressed = e.buttons !== 0;
  };
  el.addEventListener("mousemove", onMove);
  // A double-click goes back to the view of all the data. regl-scatterplot
  // also clears the lasso selection on it.
  const onDblClick = () => resetView();
  canvas.addEventListener("dblclick", onDblClick);

  /**
   * Go back to the home view, the view of all the data in the plot area of
   * now, in a transition of TRANSITION_MS: the range in view moves to that
   * of the home view, and jumps there when the page asks for reduced
   * motion. A pan or zoom, or new data, stops it where it is. A view turned
   * with Alt and a drag jumps home. At the home view there is nothing to
   * do. The points are not drawn again.
   */
  function resetView() {
    if (destroyed || !data.columns.x || !fitData || atHome) return;
    resetMove?.cancel();
    const ranges = fitRanges(innerW(), innerH());
    const view = scatterplot.get("cameraView") as ViewMatrix | undefined;
    const home = Float32Array.from(homeView);
    // Each view of the move goes to the link group, as the user's.
    if (!ranges || !view || view[1] !== 0 || view[4] !== 0) {
      userReset = true;
      moveCamera(home);
      return;
    }
    const from = [xDomain[0], xDomain[1], yDomain[0], yDomain[1]];
    const to = [ranges[0][0], ranges[0][1], ranges[1][0], ranges[1][1]];
    resetMove = animate(
      from,
      to,
      (d, t) => {
        if (destroyed) return;
        userReset = true;
        moveCamera(
          t >= 1
            ? home
            : frameView(
                [d[0] as number, d[1] as number],
                [d[2] as number, d[3] as number],
                baseX,
                baseY,
                innerW() / innerH(),
              ),
        );
      },
      {
        onEnd: () => {
          resetMove = null;
        },
      },
    );
  }

  // The padded extents of the points, kept for the points and the padding
  // they were read with, so a resize reads no point.
  let extents: {
    data: { x: Float32Array; y: Float32Array };
    padding: number;
    x: [number, number];
    y: [number, number];
  } | null = null;

  /**
   * The data ranges a fit to a plot area `w` x `h` px shows, for the
   * points and the options of now; null with no point to show.
   */
  function fitRanges(
    w: number,
    h: number,
  ): [[number, number], [number, number]] | null {
    if (!fitData) return null;
    if (
      !extents ||
      extents.data !== fitData ||
      extents.padding !== opts.padding
    ) {
      extents = {
        data: fitData,
        padding: opts.padding,
        x: paddedExtent(fitData.x, opts.padding),
        y: paddedExtent(fitData.y, opts.padding),
      };
    }
    const x: [number, number] = [...extents.x];
    const y: [number, number] = [...extents.y];
    return opts.aspect === "equal" ? equalAspectDomains(x, y, w, h) : [x, y];
  }

  /**
   * Frame the home view again, for the plot area and the options of now,
   * over the base ranges of the last fit, and bound the camera to it. With
   * `follow`, a camera at home moves to the new home view with it.
   */
  function updateHome(follow: boolean) {
    const ranges = fitRanges(innerW(), innerH());
    if (!ranges) return;
    homeView = frameView(
      ranges[0],
      ranges[1],
      baseX,
      baseY,
      innerW() / innerH(),
    );
    // The bounds may have moved the camera into the new home view: a frame
    // applies that, as moveCamera does.
    cameraBounds.update();
    if (follow) moveCamera(homeView);
    else scatterplot.redraw();
    syncHome();
  }

  /** Read whether the camera is at home, and show the reset button if not. */
  function syncHome() {
    const view = scatterplot.get("cameraView") as ViewMatrix | undefined;
    atHome = !view || atView(view, homeView);
    resetButton.show(!atHome);
  }

  /**
   * The plot area changed: a resize, a new legend gutter, new margins for
   * the axes, text sizes or padding. The home view follows it, and so does
   * a camera at home. A fit that runs fits the new area itself.
   */
  function areaMoved() {
    if (fitting) return;
    // One camera unit is half the plot area's height on both axes, so a
    // view away from home keeps its data units per pixel, its scale, when
    // the height changes by scaling with it about its centre. A new width
    // keeps them as it is: a wider area shows more around the same centre.
    const h = innerH();
    if (!atHome && cameraHeight > 0 && h !== cameraHeight) {
      const view = Float32Array.from(
        scatterplot.get("cameraView") as ArrayLike<number>,
      );
      const k = cameraHeight / h;
      for (const i of [0, 5, 12, 13]) view[i] = (view[i] as number) * k;
      moveCamera(view);
    }
    cameraHeight = h;
    updateHome(atHome);
  }

  function showTip(i: number) {
    const cols = data.columns;
    const x = num(cols.x, i);
    const y = num(cols.y, i);
    // Rows count from 1, as a data frame's do.
    const label = str(cols.label, i) ?? `#${i + 1}`;
    const parts = [
      `<b>${escapeHTML(label)}</b>`,
      `${formatValue(x)}, ${formatValue(y)}`,
    ];
    if (cols.color) {
      if (legend?.mode === "continuous")
        parts.push(`value: ${formatValue(num(cols.color, i))}`);
      else parts.push(escapeHTML(str(cols.color, i) ?? MISSING_LABEL));
    }
    tooltip.show(parts.join("<br/>"), lastPointer.x, lastPointer.y);
  }

  // ---- pixel mapping (overlay) ----
  // Width of the gutter right of the plot area that holds the legend, with
  // the gap before it, and the height of the band above or below the plot
  // that holds it; 0 with no legend there.
  let gutter = 0;
  let band = { top: 0, bottom: 0 };
  /** The margins around the plot area without the legend's room. */
  const baseMargin = () => (opts.showAxes ? axisMargin : BARE_MARGIN);
  const margin = () => {
    const m = baseMargin();
    if (!gutter && !band.top && !band.bottom) return m;
    return {
      top: m.top + band.top,
      right: m.right + gutter,
      bottom: m.bottom + band.bottom,
      left: m.left,
    };
  };
  const innerW = () => Math.max(1, width - margin().left - margin().right);
  const innerH = () => Math.max(1, height - margin().top - margin().bottom);
  const pxX = (v: number) =>
    margin().left + ((v - xDomain[0]) / (xDomain[1] - xDomain[0])) * innerW();
  const pxY = (v: number) =>
    margin().top +
    (1 - (v - yDomain[0]) / (yDomain[1] - yDomain[0])) * innerH();

  const labelWidth = (s: string) => textWidth(s, sizes.label, theme.fontFamily);
  const widest = (labels: string[]) =>
    labels.reduce((w, s) => Math.max(w, labelWidth(s)), 0);
  /** The baseline of the y title, turned upright. */
  const yTitleX = () => Math.round(3 + sizes.axisTitle);
  /**
   * The left margin that y tick labels `labels` need: the y title, whose
   * letters reach 0.3 of its size right of its baseline, 4 px, the
   * labels, and the 8 px from their end to the axis.
   */
  const leftFor = (labels: string[]) =>
    Math.ceil(yTitleX() + 0.3 * sizes.axisTitle + 4 + widest(labels) + 8);

  /**
   * Round ticks with exact labels in one unit per axis, for the current
   * view and plot area: as many as keep the labels clear of each other,
   * so fewer on a short axis or with large text.
   */
  function axisTicks() {
    return {
      x: fitAxisTicks(xDomain[0], xDomain[1], innerW(), labelWidth, {
        maxCount: 6,
        gapPx: 8,
      }),
      y: fitAxisTicks(yDomain[0], yDomain[1], innerH(), () => sizes.label, {
        maxCount: 6,
        gapPx: 5,
      }),
    };
  }

  /**
   * With the axes drawn, fit the left margin to the widest y tick label in
   * view, and the right margin to half the widest x tick label, which is
   * centred on a tick that can sit at the right end of the plot area; the
   * legend gutter, when there is one, gives that label room too and keeps
   * its width. Deep in a zoom, exact labels run to seven characters and
   * more, longer than the margins the text sizes give, and would run under
   * the y title or past the edge. A margin stays between the one the text
   * sizes give and a share of the plot box; with `growOnly` it only
   * widens. Returns whether a margin changed: the plot area then takes its
   * new size and keeps its view, which it reports on the next frame.
   */
  function fitTickMargins(growOnly: boolean): boolean {
    if (!opts.showAxes) return false;
    const { x, y } = axisTicks();
    const base = baseAxisMargin;
    let left = Math.min(
      Math.max(base.left, leftFor(y.labels)),
      Math.max(base.left, Math.floor(MAX_LEFT_SHARE * width)),
    );
    let right = Math.min(
      Math.max(base.right, Math.ceil(widest(x.labels) / 2 + 1 - gutter)),
      Math.max(base.right, Math.floor(MAX_RIGHT_SHARE * width)),
    );
    if (growOnly) {
      left = Math.max(left, axisMargin.left);
      right = Math.max(right, axisMargin.right);
    }
    if (left === axisMargin.left && right === axisMargin.right) return false;
    axisMargin = { ...axisMargin, left, right };
    layoutCanvas();
    void resizeCamera(innerW(), innerH());
    return true;
  }

  function layoutCanvas() {
    const m = margin();
    const ratio = dpr();
    canvas.style.left = `${m.left}px`;
    canvas.style.top = `${m.top}px`;
    canvas.style.width = `${innerW()}px`;
    canvas.style.height = `${innerH()}px`;
    canvas.width = Math.round(innerW() * ratio);
    canvas.height = Math.round(innerH() * ratio);
    for (const layer of [under, svg]) {
      layer.setAttribute("width", String(width));
      layer.setAttribute("height", String(height));
    }
    linkLayer.size(width, height);
    // The reset button goes in the top right corner of the plot area, left
    // of the legend gutter.
    resetButton.place(
      { left: m.left, top: m.top, width: innerW(), height: innerH() },
      theme,
    );
    areaMoved();
  }

  /** One colour per category index, from the theme palette. */
  function categoricalPalette(n: number): string[] {
    return categoricalColors(theme.categorical, Math.max(1, n));
  }

  // `fit` recomputes the view to frame the data (used on new data); pass false
  // to recolor/redraw at the current pan/zoom (used on option changes) so a
  // re-render, such as one that toggles the drag mode, never snaps the
  // camera back.
  // Every request goes to the render loop. Renders run one at a time, read
  // the current state when they start, and fit if any merged request asked.
  function applyData(fit = true) {
    loop.request(fit);
  }

  async function render(fit: boolean) {
    fitting = fit;
    let fitted = false;
    try {
      fitted = await renderPoints(fit);
    } finally {
      fitting = false;
    }
    // A resize that arrived while this fit ran used the old size for the
    // base ranges. Fit again at the new one, unless the view has moved; a
    // view that moved keeps its place, with a home view for the new size.
    if (
      fitted &&
      !destroyed &&
      (innerW() !== fitSize[0] || innerH() !== fitSize[1])
    ) {
      if (isStartView(scatterplot)) applyData(true);
      else areaMoved();
    }
  }

  /** Draw the points; whether it fitted the view to them. */
  async function renderPoints(fit: boolean): Promise<boolean> {
    const fresh = dataPending;
    dataPending = false;
    const cols = data.columns;
    const xAll = cols.x as ArrayLike<number> | undefined;
    const yAll = cols.y as ArrayLike<number> | undefined;
    drawn = xAll && yAll ? drawableRows(xAll, yAll) : new Int32Array(0);
    if (!xAll || !yAll || drawn.length === 0) {
      // With nothing to draw, the view goes home and the reset button,
      // which would have nothing to do, hides.
      fitData = null;
      void scatterplot.clear?.();
      homeView = Float32Array.from(START_VIEW);
      cameraBounds.update();
      if (!isStartView(scatterplot)) void scatterplot.reset();
      atHome = true;
      resetButton.show(false);
      shown = drawn;
      legend = null;
      missingColor = false;
      fittedKey = "";
      await updateGutter();
      if (destroyed) return false;
      renderOverlay();
      return false;
    }
    const x = pickNumbers(xAll, drawn);
    const y = pickNumbers(yAll, drawn);
    fitData = { x, y };

    const color = cols.color;
    const mode =
      color && color.length ? resolveColorMode(color, opts.colorMode) : null;
    if (
      mode === "categorical" &&
      opts.colorMode === "continuous" &&
      warnedText !== data
    ) {
      warnedText = data;
      console.warn(
        'plotomics embedding: colorMode is "continuous", but the color column holds text, which has no place on a colour ramp; it is drawn as categories.',
      );
    }
    // The order the points are drawn in, last on top; null for row order.
    let order: number[] | null = null;
    let z: ArrayLike<number>;
    const zDataType = "categorical" as const;
    const colorBy = "category" as const;
    let pointColor: string[];
    missingColor = false;
    pointCode = null;

    if (mode === "categorical") {
      const { indices, categories, missing } = categoryToIndex(
        pickValues(color as ArrayLike<unknown>, drawn),
        opts.categories,
      );
      // The NA entry is painted grey, so it takes no palette colour.
      pointColor = categoricalPalette(
        categories.length - (missing >= 0 ? 1 : 0),
      );
      if (missing >= 0) {
        pointColor[missing] = MISSING_COLOR;
        missingColor = true;
      }
      legend = { mode, categories, palette: pointColor, missing };
      // Integer category indices in the z channel; pointColor[z] selects the hue.
      z = indices;
      pointCode = indices;
    } else if (mode === "continuous") {
      const values = pickNumbers(color as ArrayLike<unknown>, drawn);
      // A diverging colormap centres on vcenter, 0 by default.
      const domain = colorDomain(values, {
        vmin: finiteOrNull(opts.vmin),
        vmax: finiteOrNull(opts.vmax),
        diverging: isDivergingRamp(opts.colormap),
        center: finiteOrNull(opts.vcenter),
      });
      if (opts.highOnTop) order = valueOrder(values);
      // Level 0 is the grey of a missing value; levels 1 to 256 run along the
      // ramp. Drawing the levels as categories keeps a missing value from
      // taking the low end of the ramp.
      pointColor = [
        MISSING_COLOR,
        ...sampleRamp(opts.colormap, CONTINUOUS_STEPS),
      ];
      const t = normalizeToUnit(values, domain);
      const levels = new Int32Array(values.length);
      for (let k = 0; k < values.length; k += 1) {
        if (!Number.isFinite(values[k] as number)) {
          missingColor = true;
          continue;
        }
        levels[k] = 1 + Math.round((t[k] as number) * (CONTINUOUS_STEPS - 1));
      }
      legend = { mode, domain };
      z = levels;
    } else {
      // No color column: one flat hue, no legend.
      legend = null;
      pointColor = [theme.categorical[0] ?? OKABE_ITO[0] ?? "#0072B2"];
      z = new Float32Array(x.length);
    }
    // The legend's width sets the gutter beside the plot area. A new width
    // resizes the plot area, as a resize of the widget does: at home the
    // data fits it again, and away from home the view keeps its place and
    // the home view follows the new area.
    const gutterMoved = await updateGutter();
    if (destroyed) return false;
    const fitW = innerW();
    const fitH = innerH();
    const ranges = fitRanges(fitW, fitH);
    // New data over other ranges is fitted; over the same ranges the view
    // stays where it is.
    const key = extents ? `${extents.x},${extents.y}` : "";
    const refit =
      (gutterMoved && atHome) || fit || (fresh && key !== fittedKey);
    if (refit) {
      fitting = true;
      resetMove?.cancel();
    }
    if (refit && ranges) {
      fittedKey = key;
      // One unit is the same number of pixels on both axes of the
      // scatterplot, so domains that "equal" has matched to the plot area's
      // shape keep equal data units per pixel through every pan and zoom.
      [xDomain, yDomain] = ranges;
      [baseX, baseY] = baseDomains(ranges[0], ranges[1], fitW, fitH);
      fitSize = [fitW, fitH];
      cameraHeight = fitH;
      homeView = Float32Array.from(START_VIEW);
      cameraBounds.update();
      atHome = true;
    } else {
      updateHome(false);
    }
    const [xBase, yBase] = [baseX, baseY];
    const px = toNdc(x, xBase);
    const py = toNdc(y, yBase);
    renderOverlay();
    // The fit and the draw happen in the same render, so the scales and the
    // points come from the same data.
    if (refit) {
      await fitView(scatterplot, xScale, yScale, xBase, yBase);
      if (destroyed) return false;
    }
    // Colours go in just before the points they belong to. regl-scatterplot
    // reads hex and RGBA arrays only, so a palette colour is read first,
    // var() and currentColor included. The ramp gives hex, read as it is.
    pointColours = { colours: pointColor, ramp: mode === "continuous" };
    // The draw order goes in with the colours. A draw of a new number of
    // points drops it, so it goes in again after one.
    const gl = glColours();
    scatterplot.set({
      colorBy,
      pointColor: gl,
      // One colour per category, as for pointColor, in pointColorActive:
      // regl-scatterplot reads a list there too, though its types name one
      // colour. With categories, one opacity per category too.
      ...readyOpacity(),
      pointSize: resolvePointSize(opts.pointSize, px.length),
      pointScaleMode: opts.pointScaleMode,
      pointOrder: order,
    });
    await scatterplot.draw({ x: px, y: py, z }, { zDataType });
    if (destroyed) return false;
    if (order && px.length !== drawnCount) {
      void scatterplot.set({ pointOrder: order });
    }
    drawnCount = px.length;
    shown = drawn;
    // A selection from the link group names keys, so it holds for new
    // data too.
    if (groupKeys) showGroupSelection();
    drawHover();
    warmKeys();
    return refit;
  }

  // ---- overlay rendering (optional axes + legend) ----
  /**
   * Draw the overlay, then give every colour in it that the page cannot
   * read the value "none", as the canvas leaves such marks out (see
   * hideUnreadableColours), so the screen and the exports agree.
   */
  function renderOverlay(...args: Parameters<typeof drawOverlay>) {
    drawOverlay(...args);
    hideUnreadableColours(el, theme, under, svg);
    // The outline of a hover from the link group follows the view.
    drawHover();
  }

  function drawOverlay() {
    for (const layer of [under, svg]) {
      while (layer.firstChild) layer.removeChild(layer.firstChild);
    }
    legendShown = null;
    labelsShown = null;
    if (!width || !height) return;
    // Axis margins widened for long tick labels apply to the plot area at
    // once. Its view follows on the next frame, and draws the overlay
    // again.
    settling = fitTickMargins(settling);
    if (opts.showAxes) renderAxes();
    if (opts.showLegend && legend) renderLegend();
  }

  function renderAxes() {
    const m = margin();
    const axisColor = theme.axis;
    const gridColor = theme.grid;
    // Baseline offset that centres a tick label on its tick.
    const mid = Math.round(sizes.label * 0.35);
    const { x: xAxis, y: yAxis } = axisTicks();
    // The left end of the x tick labels, which the y title keeps clear of.
    let xLabelsLeft = Number.POSITIVE_INFINITY;
    // Gridlines go in the SVG under the canvas, so no line crosses a point.
    // A label that would still leave the plot box, past a margin at its
    // largest share, is left out; its gridline stays.
    xAxis.ticks.forEach((t, i) => {
      const x = pxX(t);
      // A view zoomed past the precision of its numbers has no width, and
      // its one tick no place on the axis.
      if (!Number.isFinite(x) || x < m.left - 1 || x > width - m.right + 1) {
        return;
      }
      under.appendChild(line(x, m.top, x, height - m.bottom, gridColor, 1));
      const label = xAxis.labels[i] ?? "";
      const half = labelWidth(label) / 2;
      if (x - half < 0 || x + half > width) return;
      xLabelsLeft = Math.min(xLabelsLeft, x - half);
      svg.appendChild(
        text(
          x,
          height - m.bottom + 5 + sizes.label,
          label,
          axisColor,
          "middle",
        ),
      );
    });
    yAxis.ticks.forEach((t, i) => {
      const y = pxY(t);
      if (!Number.isFinite(y) || y < m.top - 1 || y > height - m.bottom + 1) {
        return;
      }
      under.appendChild(line(m.left, y, width - m.right, y, gridColor, 1));
      const label = yAxis.labels[i] ?? "";
      if (m.left - 8 - labelWidth(label) < 0) return;
      svg.appendChild(text(m.left - 8, y + mid, label, axisColor, "end"));
    });
    svg.appendChild(
      line(
        m.left,
        height - m.bottom,
        width - m.right,
        height - m.bottom,
        axisColor,
        1.5,
      ),
    );
    svg.appendChild(
      line(m.left, m.top, m.left, height - m.bottom, axisColor, 1.5),
    );
    // A title longer than its axis is cut to it.
    svg.appendChild(
      text(
        m.left + innerW() / 2,
        height - band.bottom - Math.round(sizes.axisTitle * 0.6),
        fitText(opts.xLabel, innerW(), sizes.axisTitle, theme.fontFamily),
        theme.foreground,
        "middle",
        sizes.axisTitle,
      ),
    );
    // The y title's baseline, one title size in from the left edge. When
    // the left margin at its largest share is still too narrow for it and
    // the tick labels, the title is left out, so no label runs under it.
    // It is centred on the plot area. A longer title runs on along the
    // column left of the tick labels, which holds nothing else: up to the
    // top of the plot box, or into the gap under a subtitle, and down to
    // the bottom, or to the axis when an x tick label reaches into it.
    const titleX = yTitleX();
    if (leftFor(yAxis.labels) <= m.left) {
      const gaps = titleGaps(el);
      const column = titleX + 0.3 * sizes.axisTitle + 2;
      const place = placeAxisTitle(
        opts.yLabel,
        m.top + innerH() / 2,
        -gaps.above,
        xLabelsLeft < column ? height - m.bottom : height + gaps.below,
        sizes.axisTitle,
        theme.fontFamily,
      );
      const yTitle = text(
        titleX,
        place.at,
        place.text,
        theme.foreground,
        "middle",
        sizes.axisTitle,
      );
      yTitle.setAttribute("transform", `rotate(-90 ${titleX} ${place.at})`);
      svg.appendChild(yTitle);
    }
  }

  function renderLegend() {
    const position = legendPosition();
    if (position === "none") return;
    if (legend?.mode === "continuous") {
      renderColorbar(legend.domain);
    } else if (legend?.mode === "categorical") {
      if (position === "data") drawNames();
      else if (legendBox) drawCategoricalLegend(legendBox, position);
    }
  }

  /**
   * Where the legend goes: "none" with showLegend off, and "right" for a
   * position the plot does not know.
   */
  function legendPosition(): DataLegendPosition {
    if (!opts.showLegend) return "none";
    const p = opts.legendPosition;
    return p === "top" || p === "bottom" || p === "none" || p === "data"
      ? p
      : "right";
  }

  /** The legend of the clusters, laid out for `position`. */
  function legendSpec(
    position: "right" | "top" | "bottom",
    categories: string[],
    palette: string[],
    missing: number,
  ): LegendSpec {
    const m = baseMargin();
    const items = categories
      .map((name, i) => ({
        key: name,
        label: name,
        color: palette[i] ?? theme.muted,
      }))
      .filter((_, i) => i !== missing);
    const na = categories[missing];
    return {
      items,
      missing:
        missing >= 0 && na !== undefined
          ? { key: na, label: na, color: MISSING_COLOR }
          : null,
      position,
      shape: "circle",
      max: LEGEND_MAX,
      maxWidth:
        position === "right"
          ? Math.floor(width * MAX_LEGEND_SHARE) - LEGEND_GAP
          : width - m.left - m.right,
      maxHeight:
        position === "right"
          ? height - m.top - m.bottom
          : Math.floor(height * LEGEND_BAND_SHARE),
      theme,
    };
  }

  /**
   * The room the legend takes for the legend and the widget size of now:
   * a gutter right of the plot area, or a band above or below it, with the
   * gap that keeps it from the plot, and the laid-out legend. A colour bar
   * takes a gutter, and names on the plot take no room.
   */
  function legendRoom(): {
    gutter: number;
    top: number;
    bottom: number;
    box: LegendBox | null;
  } {
    const none = { gutter: 0, top: 0, bottom: 0, box: null };
    const position = legendPosition();
    if (position === "none" || !legend || !width || !height) return none;
    if (legend.mode === "continuous") {
      return {
        ...none,
        gutter: LEGEND_GAP + colorbarLayout(legend.domain).boxW,
      };
    }
    if (position === "data") return none;
    const box = layoutLegend(
      legendSpec(position, legend.categories, legend.palette, legend.missing),
    );
    if (!(box.width > 0) || !(box.height > 0)) return none;
    if (position === "right") {
      return { ...none, gutter: LEGEND_GAP + box.width + LEGEND_HIT, box };
    }
    const room = box.height + LEGEND_GAP;
    return position === "top"
      ? { ...none, top: room, box }
      : { ...none, bottom: room, box };
  }

  /**
   * Lay the legend out for the widget of now and take its room. Returns
   * whether the room changed, which resizes the plot area.
   */
  function takeLegendRoom(): boolean {
    const room = legendRoom();
    legendBox = room.box;
    const moved =
      room.gutter !== gutter ||
      room.top !== band.top ||
      room.bottom !== band.bottom;
    gutter = room.gutter;
    band = { top: room.top, bottom: room.bottom };
    return moved;
  }

  /**
   * Size the room of the current legend. A new size resizes the plot area,
   * as a resize of the widget does. Resolves to whether it changed.
   */
  async function updateGutter(): Promise<boolean> {
    if (!takeLegendRoom()) return false;
    layoutCanvas();
    await resizeCamera(innerW(), innerH());
    return true;
  }

  /**
   * Draw the legend of the clusters: in the gutter right of the plot area,
   * level with its top, or in the band above or below it, level with its
   * left edge. Hovering an entry emphasizes its cluster and a click keeps
   * it.
   */
  function drawCategoricalLegend(box: LegendBox, position: DataLegendPosition) {
    const m = margin();
    const x =
      position === "right"
        ? width - m.right + LEGEND_GAP
        : Math.max(m.left, LEGEND_HIT);
    const y =
      position === "top"
        ? 0
        : position === "bottom"
          ? height - box.height
          : m.top;
    legendShown = drawLegend(svg, box, {
      x,
      y,
      active: emphasis.active,
      onHover: (key) => emphasis.hover(key),
      onClick: (key) => emphasis.click(key),
    });
  }

  /** The centre of each cluster, worked out once for the data. */
  function centres(): GroupCentre[] {
    if (legend?.mode !== "categorical" || !pointCode || !fitData) return [];
    const key = JSON.stringify([opts.categories, opts.colorMode]);
    if (!centreCache || centreCache.data !== data || centreCache.key !== key) {
      const groups = legend.categories.length - (legend.missing >= 0 ? 1 : 0);
      centreCache = {
        data,
        key,
        centres: groupCentres(fitData.x, fitData.y, pointCode, groups),
      };
    }
    return centreCache.centres;
  }

  /** The width of a name on the plot, kept by text, size and font. */
  function nameWidth(s: string): number {
    const key = `${sizes.label}|${theme.fontFamily}|${s}`;
    let w = labelWidths.get(key);
    if (w === undefined) {
      w = textWidth(s, sizes.label, theme.fontFamily, "600");
      labelWidths.set(key, w);
    }
    return w;
  }

  /**
   * Each cluster's name at its centre in the view of now, where it does
   * not overlap a larger cluster's name (see placeDataLabels).
   */
  function drawNames() {
    if (legend?.mode !== "categorical") return;
    const names = legend.categories;
    const all = centres();
    const least = DATA_LABEL_MIN_SHARE * (fitData?.x.length ?? 0);
    const m = margin();
    const placed = placeDataLabels(
      all
        .filter((c) => c.count >= least)
        .map((c) => {
          const name = names[c.group] ?? "";
          return {
            key: name,
            text: name,
            x: pxX(c.x),
            y: pxY(c.y),
            weight: c.count,
          };
        }),
      {
        left: m.left,
        top: m.top,
        right: m.left + innerW(),
        bottom: m.top + innerH(),
      },
      sizes.label,
      nameWidth,
    );
    labelsShown = drawDataLabels(
      svg,
      placed,
      sizes.label,
      theme,
      emphasis.active,
    );
  }

  /**
   * The colour bar's size and its labels: round values inside the domain,
   * as many as its height holds a line and a half of text from each other.
   */
  function colorbarLayout(domain: [number, number]) {
    const m = margin();
    const fs = sizes.label;
    const cbW = 12;
    // Padding above and below the bar, and the baseline offset that centres
    // a label on a point of the bar.
    const pad = Math.round((fs * 8) / 11);
    const mid = Math.round(fs * 0.35);
    const y0 = m.top + 4 + pad;
    // Height of the NA row under the bar, when there is one.
    const naRow = missingColor ? 2 + Math.round(fs + 7) : 0;
    // The bar is 80 to 160 px tall, and shorter when the plot is too short
    // to hold it, its padding and the NA row above the bottom of the plot.
    const room = height - m.bottom - 4 - y0 - pad - naRow;
    const cbH = Math.max(
      Math.round(fs * 2),
      Math.min(Math.min(160, Math.max(80, innerH() - 40)), room),
    );
    const { ticks, step } = fitDomainTicks(domain[0], domain[1], cbH, {
      maxCount: 4,
      minGapPx: 1.6 * fs,
      endGapPx: fs + 2,
    });
    const labels = formatTicks(ticks, step);
    // A flat domain has one tick and no step.
    const flat = !(step > 0);
    // The box is as wide as the bar and its longest label.
    const labelW = [...labels, missingColor ? MISSING_LABEL : ""].reduce(
      (mx, s) => Math.max(mx, textWidth(s, fs, theme.fontFamily)),
      0,
    );
    return {
      fs,
      cbW,
      pad,
      mid,
      y0,
      cbH,
      ticks,
      labels,
      flat,
      boxW: 6 + cbW + 5 + Math.ceil(labelW) + 6,
    };
  }

  function renderColorbar(domain: [number, number]) {
    const L = colorbarLayout(domain);
    const { fs, cbW, pad, mid, y0, cbH } = L;
    // The box starts in the gutter, right of the plot area, and the bar
    // 6 px inside the box.
    const x0 = width - margin().right + LEGEND_GAP + 6;
    const fn = ramp(opts.colormap);
    const gradId = `${uid}-cb`;
    const defs = document.createElementNS(SVG_NS, "defs");
    const grad = document.createElementNS(SVG_NS, "linearGradient");
    grad.setAttribute("id", gradId);
    grad.setAttribute("x1", "0");
    grad.setAttribute("y1", "1");
    grad.setAttribute("x2", "0");
    grad.setAttribute("y2", "0"); // bottom = low, top = high
    const STOPS = 16;
    for (let i = 0; i <= STOPS; i += 1) {
      const t = i / STOPS;
      const stop = document.createElementNS(SVG_NS, "stop");
      stop.setAttribute("offset", `${t * 100}%`);
      stop.setAttribute("stop-color", fn(t));
      grad.appendChild(stop);
    }
    defs.appendChild(grad);
    svg.appendChild(defs);

    svg.appendChild(legendBg(x0 - 6, y0 - pad, L.boxW, cbH + pad * 2));
    svg.appendChild(rect(x0, y0, cbW, cbH, `url(#${gradId})`, theme.axis, 1));
    // Each label is centred on its value along the bar, by a short tick.
    const [lo, hi] = domain;
    L.ticks.forEach((v, i) => {
      const y = y0 + (L.flat ? 0.5 : (hi - v) / (hi - lo)) * cbH;
      svg.appendChild(line(x0 + cbW, y, x0 + cbW + 3, y, theme.axis, 1));
      svg.appendChild(
        text(
          x0 + cbW + 5,
          y + mid,
          L.labels[i] ?? "",
          theme.foreground,
          "start",
          fs,
        ),
      );
    });
    // A grey swatch for points with no value, when there are any.
    if (missingColor) {
      const sy = y0 + cbH + pad + 6;
      svg.appendChild(legendBg(x0 - 6, sy - 4, L.boxW, Math.round(fs + 7)));
      svg.appendChild(rect(x0, sy, cbW, 10, MISSING_COLOR, theme.axis, 1));
      svg.appendChild(
        text(
          x0 + cbW + 5,
          sy + 5 + mid,
          MISSING_LABEL,
          theme.foreground,
          "start",
          fs,
        ),
      );
    }
  }

  // ---- SVG element helpers ----
  function line(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    stroke: string,
    w: number,
  ) {
    const l = document.createElementNS(SVG_NS, "line");
    l.setAttribute("x1", String(x1));
    l.setAttribute("y1", String(y1));
    l.setAttribute("x2", String(x2));
    l.setAttribute("y2", String(y2));
    l.setAttribute("stroke", stroke);
    l.setAttribute("stroke-width", String(w));
    return l;
  }
  function rect(
    x: number,
    y: number,
    w: number,
    h: number,
    fill: string,
    stroke: string,
    sw: number,
  ) {
    const r = document.createElementNS(SVG_NS, "rect");
    r.setAttribute("x", String(x));
    r.setAttribute("y", String(y));
    r.setAttribute("width", String(w));
    r.setAttribute("height", String(h));
    r.setAttribute("fill", fill);
    r.setAttribute("stroke", stroke);
    r.setAttribute("stroke-width", String(sw));
    return r;
  }
  function legendBg(x: number, y: number, w: number, h: number) {
    // Half a px in on each side, so the 1 px border stays inside the box,
    // which can end at the edge of the plot box.
    const r = rect(
      x + 0.5,
      y + 0.5,
      w - 1,
      h - 1,
      theme.background,
      theme.grid,
      1,
    );
    r.setAttribute("fill-opacity", "0.82");
    r.setAttribute("rx", "4");
    return r;
  }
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

  function doResize(w: number, h: number) {
    fitBox(w, h);
    // The legend's rows, and so its width, follow the height.
    takeLegendRoom();
    layoutCanvas();
    void resizeCamera(innerW(), innerH());
    renderOverlay();
  }

  // Initial sizing from the container (or sensible defaults when detached).
  {
    cameraBounds.update();
    const m = measure(el);
    doResize(m.width, m.height);
    link.join(opts.linkGroup, opts.linkChannels);
    if (data.columns.x) applyData();
  }

  const instance: EmbeddingInstance = {
    setData(next) {
      const prevData = data;
      data = next;
      // A selection names rows of the old data; drop it and say so, so
      // Shiny's input and Python's trait do not keep stale rows. A Shiny
      // re-render sends the same points again (a slider moved, say), and
      // then the selection still holds.
      if (selected.length && !samePoints(prevData, next)) {
        scatterplot.deselect({ preventEvent: true });
        selected = [];
        opts.onSelect?.([]);
      }
      // The clusters of the old data are not those of the new.
      emphasis.clear();
      dataPending = true;
      applyData(false);
    },
    setOptions(next) {
      const prev = opts;
      const prevMargin = margin();
      const [prevW, prevH] = [width, height];
      opts = mergeOptions(opts, next);
      theme = resolveTheme(opts.theme);
      sizes = textSizes(theme);
      // A new padding alone, as the titles send, changes the plot box and
      // nothing else: it is handled as a resize, which keeps the points
      // the scatterplot holds and moves a camera at home to the new home
      // view.
      if (onlyPaddingChanged(prev, opts)) {
        doResize(outerW, outerH);
        return;
      }
      fitBox();
      // Another link group shares another selection and view.
      if (opts.linkGroup !== prev.linkGroup) {
        groupKeys = null;
        receivedView = null;
      }
      link.join(opts.linkGroup, opts.linkChannels);
      if (drawnCount) warmKeys();
      const prevBase = baseAxisMargin;
      baseAxisMargin = axisMargins(sizes);
      // New text sizes start the axis margins again from their own; the
      // overlay widens them as its tick labels need.
      if (!sameSides(baseAxisMargin, prevBase)) axisMargin = baseAxisMargin;
      // The legend's room follows showLegend, its position and the text
      // size.
      takeLegendRoom();
      // aspect and padding decide the fitted range, so a change to either
      // refits. showAxes, the text size and the theme padding change the
      // plot area's size, which refits while the view is untouched, as a
      // resize does. The wrappers may resend every option, so compare
      // values.
      const areaChanged =
        !sameSides(margin(), prevMargin) || width !== prevW || height !== prevH;
      // Away from home the view keeps its place through a new plot area,
      // and the home view follows the area (see areaMoved).
      const refit =
        opts.aspect !== prev.aspect ||
        opts.padding !== prev.padding ||
        (areaChanged && atHome);
      // Turning the view is off while the axes show.
      if (
        (opts.boundedView !== false) !== (prev.boundedView !== false) ||
        opts.showAxes !== prev.showAxes
      ) {
        cameraBounds.update();
      }
      scatterplot.set({
        backgroundColor: scatterBackground(theme, el),
        mouseMode: opts.mouseMode,
        // pointSize and opacity were previously only honoured at construction,
        // so setOptions({pointSize}) silently did nothing and a size control
        // could never work.
        pointSize: pointSize(),
        pointScaleMode: opts.pointScaleMode,
        ...readyOpacity(),
      });
      // Re-layout in case showAxes toggled (it changes the canvas inset), then
      // recolor/redraw with the merged options. The current view stays
      // unless the fitted range changed.
      doResize(outerW, outerH);
      applyData(refit);
    },
    resize(w, h) {
      // regl-scatterplot cannot read var(), so its colours were read inside
      // the element. A custom property the page changed since takes its new
      // value here, as the canvas plots take it when they draw again.
      if (pointColours.colours.length) {
        void scatterplot.set({
          backgroundColor: scatterBackground(theme, el),
          pointColor: glColours(),
          ...readyOpacity(),
        });
      }
      if (w === outerW && h === outerH) return;
      doResize(w, h);
      refitAfterResize();
    },
    get selectedIndices() {
      return selected.slice();
    },
    resetView() {
      resetView();
    },
    exportSVG() {
      // Hybrid figure: rasterized GPU layer + vector legend/axes.
      const m = margin();
      const out = svg.cloneNode(true) as SVGSVGElement;
      const img = document.createElementNS(SVG_NS, "image");
      img.setAttribute("x", String(m.left));
      img.setAttribute("y", String(m.top));
      img.setAttribute("width", String(innerW()));
      img.setAttribute("height", String(innerH()));
      img.setAttribute("href", canvas.toDataURL("image/png"));
      out.insertBefore(img, out.firstChild);
      // The gridlines go under the points, as on screen.
      for (const node of Array.from(under.childNodes).reverse()) {
        out.insertBefore(node.cloneNode(true), out.firstChild);
      }
      return serializeSVG(
        padSVG(out, width, height, plot.padding, theme.background, el),
      );
    },
    async exportPNG(scale = 2) {
      // The points at their place, over the gridlines and under the axes
      // and legend.
      const m = margin();
      return compositePNG({
        width,
        height,
        scale,
        padding: plot.padding,
        background: theme.background,
        element: el,
        layers: [
          { canvas, x: m.left, y: m.top, width: innerW(), height: innerH() },
        ],
        underlay: under,
        overlay: svg,
      });
    },
    destroy() {
      releaseContainer(el);
      destroyed = true;
      resetMove?.cancel();
      loop.stop();
      refitAfterResize.cancel();
      link.leave();
      cancelWarm?.();
      el.removeEventListener("mousemove", onMove);
      el.removeEventListener("mouseleave", onLeave);
      canvas.removeEventListener("dblclick", onDblClick);
      canvas.removeEventListener("mousedown", onPress);
      canvas.removeEventListener("click", onCanvasClick);
      canvas.removeEventListener("wheel", onUserWheel);
      canvas.removeEventListener("mousedown", onUserDown);
      canvas.removeEventListener("touchstart", onUserDown);
      window.removeEventListener("mouseup", onUserUp);
      window.removeEventListener("touchend", onUserUp);
      tooltip.destroy();
      scatterplot.destroy();
      linkLayer.remove();
      plot.remove();
    },
  };

  return guardDestroy(instance);
};

// The plot, with the title, the subtitle and the caption of
// TitleOptions drawn around it.
export const createEmbedding = withTitles(createUntitled);

// ---- small utilities ----
function num(col: Column | undefined, i: number): number {
  return col ? ((col as ArrayLike<number>)[i] as number) : 0;
}
function str(col: Column | undefined, i: number): string | undefined {
  if (!col) return undefined;
  const v = (col as unknown[])[i];
  return v == null ? undefined : String(v);
}
/** A finite number as it is; anything else, null and NaN included, null. */
function finiteOrNull(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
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
function mergeOptions(
  base: EmbeddingOptions,
  next?: Partial<EmbeddingOptions>,
): EmbeddingOptions {
  if (!next) return { ...base };
  return {
    ...base,
    ...next,
    theme: { ...base.theme, ...(next.theme ?? {}) },
  };
}

/** Whether two payloads hold the same x and y values, row for row. */
function samePoints(a: PlotomicsData, b: PlotomicsData): boolean {
  const same = (p?: Column, q?: Column) => {
    if (!p || !q || p.length !== q.length) return false;
    for (let i = 0; i < p.length; i += 1) {
      const x = (p as ArrayLike<unknown>)[i];
      const y = (q as ArrayLike<unknown>)[i];
      if (x !== y && !(Number.isNaN(x) && Number.isNaN(y))) return false;
    }
    return true;
  };
  return same(a.columns.x, b.columns.x) && same(a.columns.y, b.columns.y);
}
