/**
 * Spatial map: measurements plotted on tissue, over the histology image.
 *
 * This is the layout of a spatial transcriptomics experiment: capture spots at
 * their real coordinates on the slide, drawn over the H&E section they came
 * from. The embedding component can draw the points, but it has no image
 * underlay, and for a spatial assay the tissue *is* the axis. A cluster that
 * traces the edge of an invasive front says something a UMAP cannot.
 *
 * Image and spots share one transform. The container almost never has the
 * aspect ratio of the slide image, so one "contain" fit is computed and used
 * both for the `drawImage` call and for the centre of every spot. The histology
 * and the overlay therefore cannot drift out of line on resize, in full screen,
 * or on a high-DPI display. Two separate elements (an `img` plus a positioned
 * canvas) would need that fit computed again in two places.
 *
 * `color` is either categorical (strings, with a discrete legend) or continuous
 * (numbers, with a sequential ramp and a colourbar), so one page can switch
 * between colouring spots by cluster and by a gene's expression. The legend
 * sits in a gutter right of the image, or in a band above or below it, so
 * it never covers the tissue; `legendPosition: "data"` names each level on
 * the tissue instead, at the centre of its spots. Hovering a legend entry,
 * or a spot, fades the spots of the other levels, and a click on an entry
 * keeps that.
 *
 * A drag draws a lasso around spots and selects them, a click selects the
 * spot under the pointer, and a click on no spot or a double-click clears the
 * selection. Selected spots keep their colours and the others fade; the
 * `onSelect` option and the `selectedIndices` of the returned instance give
 * the selected rows. With a `linkGroup` the plot shares its selection and
 * hover with the other plots of that group, which match spots by `linkKey`
 * (see core/link.ts).
 *
 * ## Data
 * - `columns.x`, `columns.y`  `number[]`  spot centres (required); times
 *                                          `meta.scaleFactor` they are image
 *                                          pixel coordinates
 * - `columns.color`  `string[] | number[]`  strings categorical, numbers continuous
 * - `columns.label`  `string[]`  optional per-spot tooltip label
 * - `meta.image`         `string`  URL of the tissue image, a data URL
 *                                    included; without one the spots are
 *                                    drawn on a plain panel
 * - `meta.imgWidth` / `meta.imgHeight`  `number`  the size of the image in
 *                                    pixels; when absent, its natural size
 *                                    once it loads, and until then, or with
 *                                    no image, the extent of the spots
 * - `meta.scaleFactor`   `number`  image pixels per unit of x and y, as the
 *                                    scale factor of a low-resolution Visium
 *                                    image; 1 when absent
 * - `meta.spotDiameter`  `number`  spot diameter in the units of x and y;
 *                                    when absent, the median distance from a
 *                                    spot to its nearest neighbour, so
 *                                    neighbours touch
 * - `meta.levels` / `meta.colors`  `string[]`  fix categorical order and
 *                                    colours; values missing from the levels
 *                                    follow them, in natural order
 */
import {
  type PlotomicsData,
  type PlotomicsFactory,
  type PlotomicsInstance,
  type PlotomicsTheme,
  type RampName,
  resolveTheme,
  defaultTheme,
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
  ramp,
  categoricalColors,
  colorDomain,
  isDivergingRamp,
  domainTicks,
  fitDomainTicks,
  formatTicks,
  formatValue,
  isFlatRange,
  type LinkChannel,
  type LinkKeys,
  type LinkMessage,
  type LinkShape,
  DEFAULT_LINK_CHANNELS,
  LINK_FADE,
  createLinkLayer,
  createLinkPort,
  linkKeyColumn,
  linkKeys,
  MISSING_GREY,
  type LegendBox,
  type LegendHandle,
  type LegendSpec,
  layoutLegend,
  legendCutsNames,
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
} from "../core/index.js";
import { type TitleOptions, withTitles } from "../core/titles.js";
import {
  canvasColours,
  hideUnreadableColours,
  setCanvasColour,
} from "../core/paint.js";
import { guardDestroy, uniqueId } from "../core/dom.js";

export type SpatialColorMode = "auto" | "categorical" | "continuous";

export interface SpatialOptions extends TitleOptions {
  /** How to read the `color` column. `"auto"` goes by its type. */
  colorMode: SpatialColorMode;
  /** Sequential ramp used for continuous colouring. */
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
   * With continuous colour, draw the spots with higher values over those
   * with lower ones, so a few high spots stay in view where spots overlap.
   * `false` draws them in row order.
   */
  highOnTop: boolean;
  /** Multiplier on the spot diameter; 1 draws spots at their true size. */
  spotScale: number;
  /** Spot fill opacity in [0, 1]. Lower it to read the histology underneath. */
  spotOpacity: number;
  /** Draw the tissue image. */
  showImage: boolean;
  /** Tissue image opacity in [0, 1]. */
  imageOpacity: number;
  /** Draw the discrete legend or the continuous colourbar. */
  showLegend: boolean;
  /**
   * Where the legend of the levels goes: in a gutter `"right"` of the
   * image (the default), in a band at the `"top"` or `"bottom"`, nowhere
   * (`"none"`), or `"data"`: each level's name on the tissue, at the
   * centre of its spots (the median of their x and y), with a halo in the
   * background colour. A level with under 0.2 percent of the spots gets no
   * name, and a name that would overlap the name of a level with more
   * spots moves aside, or is left out when there is no room. The colour
   * bar of continuous values stays right of the image for every position
   * but `"none"`.
   *
   * Hovering a legend entry or a spot fades the spots of the other levels
   * to {@link FADED_OPACITY}, and a click on an entry keeps that until a
   * second click on it, a click on no spot, or new data.
   */
  legendPosition: DataLegendPosition;
  /**
   * Called with the spots selected, as 0-based data rows: a drag draws a
   * lasso around spots, a click selects the spot under the pointer, and a
   * click on no spot or a double-click clears the selection, with `[]`. It
   * is also called when the plot shows a selection from its link group. In
   * a Shiny app the selection goes to `input$<outputId>_selected`, and in
   * Python to the `selected` trait.
   */
  onSelect: ((indices: number[]) => void) | null;
  /**
   * The link group of the plot. Plots in one group share a selection and a
   * hover: a lasso in an embedding of the same cells fades the spots it
   * leaves out (see `linkPlots`). `null` (the default) links the plot to
   * none.
   */
  linkGroup: string | null;
  /**
   * The data column that holds the key of each spot, such as a barcode,
   * which the plots of a link group match spots by. `null` (the default)
   * takes the `label` column, or the row number when there is none.
   */
  linkKey: string | null;
  /**
   * What the plot shares with its link group: `"select"` and `"hover"`,
   * both by default.
   */
  linkChannels: LinkChannel[];
  /**
   * Called with each link message the plot sends to its group: the
   * selections and hovers its user makes. The Python binding passes them
   * on through the kernel. JavaScript only.
   */
  onLink: ((message: LinkMessage) => void) | null;
  theme: Partial<PlotomicsTheme>;
}

/** The handle {@link createSpatial} returns. */
export interface SpatialInstance extends PlotomicsInstance<SpatialOptions> {
  /**
   * Data rows (0-based) of the selected spots, selected here or in the
   * link group; empty when there are none.
   */
  readonly selectedIndices: number[];
}

export const defaultSpatialOptions: SpatialOptions = {
  colorMode: "auto",
  colormap: "viridis",
  vmin: null,
  vmax: null,
  vcenter: null,
  highOnTop: true,
  spotScale: 1,
  spotOpacity: 0.85,
  showImage: true,
  imageOpacity: 1,
  showLegend: true,
  legendPosition: "right",
  onSelect: null,
  linkGroup: null,
  linkKey: null,
  linkChannels: [...DEFAULT_LINK_CHANNELS],
  onLink: null,
  theme: {},
};

const SVG_NS = "http://www.w3.org/2000/svg";
/** Cap on discrete legend rows before collapsing into a "+N more" line. */
const LEGEND_MAX = 14;
/** The largest share of the widget's width that the legend gutter takes. */
const MAX_LEGEND_SHARE = 0.35;
/**
 * The largest share of the width the legend gutter takes when a level name
 * would be cut at MAX_LEGEND_SHARE.
 */
const WIDE_LEGEND_SHARE = 0.45;
/** Space left and right of the legend, in px. */
const LEGEND_PAD = 8;
/** The largest share of the widget's height a legend above or below takes. */
const LEGEND_BAND_SHARE = 0.2;
/** Width of the colour bar, in px. */
const BAR_W = 10;
/**
 * Top of the colour bar, and its height when the widget has room. The
 * height is for the default label size and scales with the labels, so the
 * bar holds as many of them at any font size.
 */
const BAR_TOP = 18;
const BAR_MAX = 106;
const DEFAULT_LABEL = textSizes(defaultTheme).label;
/** The most intervals between the colour bar's ticks. */
const BAR_TICKS = 4;
/**
 * From the bottom of the colour bar down to the baseline of the NA key, at
 * label size `fs`: room for the half of a label centred on the bottom of
 * the bar, and the key's own line.
 */
function naRowHeight(fs: number): number {
  return Math.round(fs * 1.35 + 5);
}
/**
 * Spot diameter in image px when none is given and the spots give no
 * spacing to derive one from: a single spot, or all at one place.
 */
const FALLBACK_SPOT_DIAMETER = 4;
/** The most spots a hover from the link group outlines. */
const MAX_RINGS = 64;
/** A drag shorter than this, in px, is a click, not a lasso. */
const LASSO_MIN = 4;

// ---------------------------------------------------------------------------
// Pure helpers (unit-tested without a GPU; see test/spatial.test.ts)
// ---------------------------------------------------------------------------

export interface FitTransform {
  scale: number;
  offsetX: number;
  offsetY: number;
}

/**
 * "Contain" fit of an image into a container: the largest uniform scale that
 * keeps the whole image visible, centred. One transform for the image and the
 * overlay is the whole point, so this is the only place the mapping is defined.
 */
export function fitTransform(
  width: number,
  height: number,
  imgWidth: number,
  imgHeight: number,
): FitTransform {
  if (imgWidth <= 0 || imgHeight <= 0 || width <= 0 || height <= 0) {
    return { scale: 1, offsetX: 0, offsetY: 0 };
  }
  const scale = Math.min(width / imgWidth, height / imgHeight);
  return {
    scale,
    offsetX: (width - imgWidth * scale) / 2,
    offsetY: (height - imgHeight * scale) / 2,
  };
}

/** Spot radius in screen pixels, never below 1 so spots stay visible zoomed out. */
export function spotRadius(
  diameter: number,
  scale: number,
  spotScale: number,
): number {
  return Math.max(1, (diameter * scale * spotScale) / 2);
}

/**
 * The median distance from a spot to its nearest neighbour, in the units of
 * the coordinates. Spots with a missing coordinate are left out, and a spot
 * at the same place as another is not its neighbour. Null when fewer than
 * two spots are at different places.
 *
 * The spots go into a grid of cells that hold about two spots each, and the
 * search for a spot's neighbour moves out ring by ring from its own cell,
 * clipped to the grid, until no closer spot can be left. The grid spans the
 * 1st to 99th percentile of each coordinate, so a few spots far off do not
 * crowd the slide into a few cells. Spots at one place are searched for
 * once, and each cell lists one spot per place, so a slide with many spots
 * at a few places stays fast. At most `maxQueries` spots, spread over the
 * input, are measured, which keeps a large slide fast.
 *
 * Also null for coordinates so large that a squared distance overflows, or
 * so small that it underflows to 0: the caller then takes its fallback.
 */
export function medianNeighbourDistance(
  xs: ArrayLike<number | null>,
  ys: ArrayLike<number | null>,
  maxQueries = 2000,
): number | null {
  const px: number[] = [];
  const py: number[] = [];
  const len = Math.min(xs.length, ys.length);
  for (let i = 0; i < len; i += 1) {
    const x = xs[i];
    const y = ys[i];
    if (x == null || y == null || !Number.isFinite(x) || !Number.isFinite(y)) {
      continue;
    }
    px.push(x);
    py.push(y);
  }
  const n = px.length;
  if (n < 2) return null;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < n; i += 1) {
    const x = px[i] as number;
    const y = py[i] as number;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  if (maxX === minX && maxY === minY) return null;
  // The grid spans the 1st to 99th percentile of each coordinate, and the
  // spots outside go into its edge cells. A spot moved into an edge cell is
  // at least as far off as that cell, so the search stays exact. When most
  // spots share one place, the grid spans them all.
  let [loX, hiX] = coreRange(px);
  let [loY, hiY] = coreRange(py);
  if (loX === hiX && loY === hiY)
    [loX, hiX, loY, hiY] = [minX, maxX, minY, maxY];
  const w = hiX - loX;
  const h = hiY - loY;
  const ext = Math.max(w, h);
  // No ring of the search reaches past twice the extent, so its squared
  // distances stay finite.
  if (!Number.isFinite(4 * ext * ext)) return null;
  let m = 0;
  for (let i = 0; i < n; i += 1) {
    const x = px[i] as number;
    const y = py[i] as number;
    if (x >= loX && x <= hiX && y >= loY && y <= hiY) m += 1;
  }
  m = Math.max(m, 2);
  // About two spots of the span per cell, and no more cells along the long
  // side than spots, so a thin strip of spots does not make a huge grid.
  // Each extent has its own square root, so two tiny ones do not underflow.
  const cell = Math.max(
    Math.sqrt(2 / m) * Math.sqrt(w) * Math.sqrt(h),
    (2 * ext) / m,
  );
  if (!(cell * cell > 0)) return null;
  const gx = Math.floor(w / cell) + 1;
  const gy = Math.floor(h / cell) + 1;
  const cells = gx * gy;
  // The sizing gives at most about 1.5 cells a spot.
  if (!(cells <= 4 * n + 16)) return null;
  const cellOf = new Uint32Array(n);
  // Spots sorted by cell: those of cell k are members[start[k]..start[k+1]).
  const start = new Uint32Array(cells + 1);
  for (let i = 0; i < n; i += 1) {
    const cx = Math.max(
      0,
      Math.min(gx - 1, Math.floor(((px[i] as number) - loX) / cell)),
    );
    const cy = Math.max(
      0,
      Math.min(gy - 1, Math.floor(((py[i] as number) - loY) / cell)),
    );
    const k = cy * gx + cx;
    cellOf[i] = k;
    start[k + 1] = (start[k + 1] as number) + 1;
  }
  for (let k = 0; k < cells; k += 1) {
    start[k + 1] = (start[k + 1] as number) + (start[k] as number);
  }
  const fill = start.slice(0, cells);
  const members = new Uint32Array(n);
  for (let i = 0; i < n; i += 1) {
    const k = cellOf[i] as number;
    members[fill[k] as number] = i;
    fill[k] = (fill[k] as number) + 1;
  }

  // One spot per place: cell k lists places[first[k]..first[k+1]), and
  // placeOf[i] is the spot that stands for the place of spot i.
  const places = new Uint32Array(n);
  const first = new Uint32Array(cells + 1);
  const placeOf = new Uint32Array(n);
  const byPlace = (a: number, b: number) =>
    (px[a] as number) - (px[b] as number) ||
    (py[a] as number) - (py[b] as number);
  let u = 0;
  for (let k = 0; k < cells; k += 1) {
    first[k] = u;
    const s = start[k] as number;
    const e = start[k + 1] as number;
    // A crowded cell is sorted, so a repeat follows the first spot at its
    // place; in a cell of a few spots each place is checked.
    const sorted = e - s > 8;
    if (sorted) members.subarray(s, e).sort(byPlace);
    for (let m = s; m < e; m += 1) {
      const i = members[m] as number;
      let same = -1;
      const from = sorted ? Math.max(first[k] as number, u - 1) : first[k];
      for (let v = from as number; v < u; v += 1) {
        const p = places[v] as number;
        if (px[p] === px[i] && py[p] === py[i]) {
          same = p;
          break;
        }
      }
      if (same >= 0) {
        placeOf[i] = same;
      } else {
        places[u] = i;
        placeOf[i] = i;
        u += 1;
      }
    }
  }
  first[cells] = u;

  /** Distance from the place of spot q to the nearest other place. */
  const nearestTo = (q: number): number => {
    const qx = px[q] as number;
    const qy = py[q] as number;
    const k = cellOf[q] as number;
    const cx = k % gx;
    const cy = (k - cx) / gx;
    // Squared distance to the nearest place found so far.
    let best = Infinity;
    const scan = (x: number, y: number) => {
      const c = y * gx + x;
      for (let v = first[c] as number; v < (first[c + 1] as number); v += 1) {
        const j = places[v] as number;
        const dx = (px[j] as number) - qx;
        const dy = (py[j] as number) - qy;
        const d = dx * dx + dy * dy;
        if (d > 0 && d < best) best = d;
      }
    };
    for (let r = 0; ; r += 1) {
      // Ring r, clipped to the grid: on a long thin grid the rows above and
      // below are not in it, and only the two end cells are walked.
      const x0 = Math.max(0, cx - r);
      const x1 = Math.min(gx - 1, cx + r);
      if (cy - r >= 0) for (let x = x0; x <= x1; x += 1) scan(x, cy - r);
      if (r > 0 && cy + r < gy) {
        for (let x = x0; x <= x1; x += 1) scan(x, cy + r);
      }
      const y0 = Math.max(0, cy - r + 1);
      const y1 = Math.min(gy - 1, cy + r - 1);
      if (r > 0 && cx - r >= 0)
        for (let y = y0; y <= y1; y += 1) scan(cx - r, y);
      if (r > 0 && cx + r < gx)
        for (let y = y0; y <= y1; y += 1) scan(cx + r, y);
      // A spot outside the rings searched is at least r cells away.
      if (best <= (r * cell) ** 2) break;
      if (cx - r <= 0 && cy - r <= 0 && cx + r >= gx - 1 && cy + r >= gy - 1) {
        break;
      }
    }
    return Math.sqrt(best);
  };

  const dists: number[] = [];
  // Distances found so far, by the spot that stands for a place; -1 when not
  // yet searched.
  const known = new Float64Array(n).fill(-1);
  const step = Math.max(1, Math.ceil(n / maxQueries));
  for (let q = 0; q < n; q += step) {
    const p = placeOf[q] as number;
    let d = known[p] as number;
    if (d < 0) {
      d = nearestTo(p);
      known[p] = d;
    }
    if (d < Infinity) dists.push(d);
  }
  if (dists.length === 0) return null;
  dists.sort((a, b) => a - b);
  const mid = dists.length >> 1;
  return dists.length % 2
    ? (dists[mid] as number)
    : ((dists[mid - 1] as number) + (dists[mid] as number)) / 2;
}

/**
 * The 1st and 99th percentile of `values`, from at most 10,000 of them
 * spread over the input.
 */
function coreRange(values: readonly number[]): [number, number] {
  const step = Math.max(1, Math.ceil(values.length / 10_000));
  const sample = new Float64Array(Math.ceil(values.length / step));
  for (let i = 0, k = 0; i < values.length; i += step, k += 1) {
    sample[k] = values[i] as number;
  }
  sample.sort();
  const last = sample.length - 1;
  return [
    sample[Math.floor(0.01 * last)] as number,
    sample[Math.ceil(0.99 * last)] as number,
  ];
}

/**
 * Min/max of a numeric column, ignoring non-finite entries, or null when it
 * has no finite entry.
 */
function finiteExtent(col: ArrayLike<number>): [number, number] | null {
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < col.length; i += 1) {
    const v = col[i] as number;
    if (!Number.isFinite(v)) continue;
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  return Number.isFinite(lo) && Number.isFinite(hi) ? [lo, hi] : null;
}

/** Min/max of a numeric column, ignoring non-finite entries. */
/**
 * Whether the point (x, y) lies inside `polygon`, a list of corners in
 * order, by the even-odd rule. A polygon of fewer than three corners holds
 * no point.
 */
export function insidePolygon(
  x: number,
  y: number,
  polygon: readonly (readonly [number, number])[],
): boolean {
  const n = polygon.length;
  if (n < 3) return false;
  let inside = false;
  for (let i = 0, j = n - 1; i < n; j = i, i += 1) {
    const [xi, yi] = polygon[i] as readonly [number, number];
    const [xj, yj] = polygon[j] as readonly [number, number];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

export function numericExtent(col: ArrayLike<number>): [number, number] {
  const e = finiteExtent(col);
  if (!e) return [0, 1];
  if (e[0] === e[1]) return [e[0], e[0] + 1];
  return e;
}

/** A missing value: null (R's NA), undefined, or NaN. */
export function isMissing(v: unknown): boolean {
  return v == null || (typeof v === "number" && Number.isNaN(v));
}

/**
 * Whether a color column should be read as categorical. The first value that
 * is not missing decides, since R sends a leading NA as null.
 */
export function isCategorical(
  col: unknown[] | undefined,
  mode: SpatialColorMode,
): boolean {
  if (mode === "categorical") return true;
  if (mode === "continuous") return false;
  if (!col) return false;
  for (const v of col) if (!isMissing(v)) return typeof v === "string";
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
 * The levels of a categorical colour column: the given ones in their
 * order, then the values of the column that they leave out, in natural
 * order, so a spot whose value is not listed still has a colour and a
 * legend row. Without given levels, the distinct values in natural order.
 * Missing values are not a level.
 */
export function spatialLevels(
  col: ArrayLike<unknown> | undefined,
  given?: readonly unknown[],
): string[] {
  const listed = (given ?? []).map(String);
  const known = new Set(listed);
  const seen = new Map<string, unknown>();
  if (col) {
    for (let i = 0; i < col.length; i += 1) {
      const v = col[i];
      if (isMissing(v)) continue;
      const key = String(v);
      if (!known.has(key) && !seen.has(key)) seen.set(key, v);
    }
  }
  return [...new Set(listed), ...sortCategories(seen.values())];
}

/**
 * The range of values a continuous colour ramp spans. With no `vmin` or
 * `vmax` and a sequential colormap it is the range of the values, and when
 * they all have one value, both ends are that value, which the colour bar
 * labels once. Otherwise it is the one {@link colorDomain} gives, centred
 * on `vcenter` for a diverging colormap.
 */
export function spatialDomain(
  values: ArrayLike<number>,
  opts: Pick<SpatialOptions, "vmin" | "vmax" | "vcenter" | "colormap">,
): [number, number] {
  const diverging = isDivergingRamp(opts.colormap);
  const vmin = finiteOrNull(opts.vmin);
  const vmax = finiteOrNull(opts.vmax);
  if (vmin === null && vmax === null && !diverging) {
    return finiteExtent(values) ?? [0, 1];
  }
  return colorDomain(values, {
    vmin,
    vmax,
    diverging,
    center: finiteOrNull(opts.vcenter),
  });
}

/** A finite number as it is; anything else, null and NaN included, null. */
function finiteOrNull(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

/**
 * The order to draw spots in: missing values first, then by value from
 * low to high, so the highest spots end on top. Equal values keep their
 * row order.
 */
export function valueOrder(
  values: ArrayLike<unknown>,
  n = values.length,
): Int32Array {
  const key = new Float64Array(n);
  for (let i = 0; i < n; i += 1) {
    const v = values[i];
    key[i] =
      typeof v === "number" && Number.isFinite(v)
        ? v
        : Number.NEGATIVE_INFINITY;
  }
  return Int32Array.from({ length: n }, (_, i) => i).sort(
    (a, b) => (key[a] as number) - (key[b] as number) || a - b,
  );
}

/** A box in image pixels: its left and top edges, width and height. */
export interface ImageFrame {
  x0: number;
  y0: number;
  width: number;
  height: number;
}

/**
 * The part of the image plane the plot fits into the widget. The size
 * `given` in the data wins, then the `natural` size of the loaded image,
 * each from the image's top left corner. Without either it is `spots`, the
 * box around the spots, which a plot with no image size fits. Null when
 * none of them has an area.
 */
export function imageFrame(
  given: [number, number] | null,
  natural: [number, number] | null,
  spots: ImageFrame | null,
): ImageFrame | null {
  const area = (s: [number, number] | null) =>
    s !== null && s[0] > 0 && s[1] > 0 && Number.isFinite(s[0] * s[1]);
  if (given && area(given)) {
    return { x0: 0, y0: 0, width: given[0], height: given[1] };
  }
  if (natural && area(natural)) {
    return { x0: 0, y0: 0, width: natural[0], height: natural[1] };
  }
  if (spots && area([spots.width, spots.height])) return spots;
  return null;
}

/**
 * The box around the spots in image pixels: each coordinate times `scale`,
 * the image pixels per unit, with `pad` image pixels added on each side so
 * the spots at the edge are drawn whole. A spot with a missing coordinate
 * is left out. Null with no spot; spots on one line, or at one place, get
 * a box `2 * pad` across on the flat side, or 1 when `pad` is 0.
 */
export function spotExtent(
  xs: ArrayLike<number | null>,
  ys: ArrayLike<number | null>,
  scale: number,
  pad: number,
): ImageFrame | null {
  let x0 = Infinity;
  let x1 = -Infinity;
  let y0 = Infinity;
  let y1 = -Infinity;
  const n = Math.min(xs.length, ys.length);
  for (let i = 0; i < n; i += 1) {
    const x = xs[i];
    const y = ys[i];
    if (x == null || y == null || !Number.isFinite(x) || !Number.isFinite(y)) {
      continue;
    }
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  if (!(x0 <= x1 && y0 <= y1)) return null;
  const p = Number.isFinite(pad) && pad > 0 ? pad : 0;
  const side = (lo: number, hi: number): [number, number] => {
    const a = lo * scale - p;
    const b = hi * scale + p;
    return b > a ? [a, b - a] : [a - 0.5, 1];
  };
  const [left, width] = side(x0, x1);
  const [top, height] = side(y0, y1);
  return { x0: left, y0: top, width, height };
}

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

const createUntitled: PlotomicsFactory<SpatialOptions, SpatialInstance> = (
  el,
  initial,
) => {
  let opts: SpatialOptions = mergeOptions(
    defaultSpatialOptions,
    initial.options,
  );
  let theme = resolveTheme(opts.theme);
  let sizes = textSizes(theme);
  let data: PlotomicsData = initial.data ?? { columns: {} };

  let width = 0;
  let height = 0;
  /** Width of the legend gutter right of the image, 0 without a legend. */
  let gutter = 0;
  let fit: FitTransform = { scale: 1, offsetX: 0, offsetY: 0 };
  /** The box of the image plane the plot shows, in screen px. */
  let panel = { left: 0, top: 0, width: 0, height: 0 };
  let image: HTMLImageElement | null = null;
  let imageUrl = "";
  /** The URL of the image that failed to load, which the plot then says. */
  let failedUrl = "";

  el.style.position = el.style.position || "relative";
  const canvas = document.createElement("canvas");
  canvas.style.cssText = "position:absolute;inset:0;display:block;";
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
  plot.box.append(canvas, svg);
  const tooltip: Tooltip = createTooltip(el, theme);
  // The lasso being drawn, over the spots.
  const lassoLayer = document.createElementNS(SVG_NS, "svg") as SVGSVGElement;
  lassoLayer.style.cssText =
    "position:absolute;inset:0;pointer-events:none;overflow:visible;";
  plot.box.appendChild(lassoLayer);
  // The outline of the spot the link group hovers.
  const linkLayer = createLinkLayer(plot.box);

  // ---- selection ----
  // Data rows of the selected spots, and the same as a set; null with none.
  let selected: number[] = [];
  let selectedSet: Set<number> | null = null;
  // Linked plots (see core/link.ts). The keys of the selection the link
  // group shares, as last sent or received; null when it has none.
  let groupKeys: string[] | null = null;
  // The key the group hovers, which the plot outlines, and the key this
  // plot sent last as hovered.
  let hoverKey: string | null = null;
  let sentHover: string | null = null;

  // ---- legend and emphasis ----
  // The room of a legend above and below the image; 0 with none there.
  let band = { top: 0, bottom: 0 };
  // The legend and the names on the tissue as drawn, to fade their entries.
  let legendShown: LegendHandle | null = null;
  let labelsShown: DataLabelHandle | null = null;
  /**
   * The level emphasized from the legend or a spot, whose spots keep their
   * opacity while the others fade. A change paints the spots again and
   * fades the legend entries and the names; the legend is not laid out
   * again.
   */
  const emphasis = createEmphasis((active) => {
    legendShown?.setActive(active);
    labelsShown?.setActive(active);
    render(canvas, true, false);
  });

  // ---- accessors ----
  const xs = () => (data.columns.x as ArrayLike<number>) ?? [];
  const ys = () => (data.columns.y as ArrayLike<number>) ?? [];
  const colorCol = () => data.columns.color as unknown[] | undefined;
  const labels = () => (data.columns.label as string[]) ?? [];
  /** Image pixels per unit of x and y. */
  const scaleFactor = (): number => {
    const s = data.meta?.scaleFactor;
    return typeof s === "number" && Number.isFinite(s) && s > 0 ? s : 1;
  };
  // The box around the spots, kept until the data or the spot scale changes.
  let spotBoxOf: {
    data: PlotomicsData;
    spotScale: number;
    box: ImageFrame | null;
  } | null = null;
  /** The box around the spots in image px, with room for a spot's radius. */
  function spotBox(): ImageFrame | null {
    if (
      !spotBoxOf ||
      spotBoxOf.data !== data ||
      spotBoxOf.spotScale !== opts.spotScale
    ) {
      const sf = scaleFactor();
      spotBoxOf = {
        data,
        spotScale: opts.spotScale,
        box: spotExtent(xs(), ys(), sf, (spotD() * sf * opts.spotScale) / 2),
      };
    }
    return spotBoxOf.box;
  }
  /**
   * The part of the image plane the plot shows (see imageFrame), and
   * whether it is the image's own box, where the image is drawn.
   */
  function frame(): { box: ImageFrame; ofImage: boolean } {
    const w = data.meta?.imgWidth;
    const h = data.meta?.imgHeight;
    const given: [number, number] | null =
      typeof w === "number" && typeof h === "number" ? [w, h] : null;
    const natural: [number, number] | null = image
      ? [image.naturalWidth, image.naturalHeight]
      : null;
    const own = imageFrame(given, natural, null);
    if (own) return { box: own, ofImage: true };
    return {
      box: imageFrame(null, null, spotBox()) ?? {
        x0: 0,
        y0: 0,
        width: 1,
        height: 1,
      },
      ofImage: false,
    };
  }
  // The diameter derived from the spacing, kept until new data arrives.
  let derived: { data: PlotomicsData; diameter: number } | null = null;
  /** Spot diameter in image px: the given one, else from the spacing. */
  const spotD = (): number => {
    const given = data.meta?.spotDiameter;
    if (typeof given === "number" && Number.isFinite(given) && given > 0) {
      return given;
    }
    if (!derived || derived.data !== data) {
      derived = {
        data,
        diameter: medianNeighbourDistance(xs(), ys()) ?? FALLBACK_SPOT_DIAMETER,
      };
    }
    return derived.diameter;
  };

  function levels(): string[] {
    return spatialLevels(
      colorCol(),
      data.meta?.levels as unknown[] | undefined,
    );
  }
  /**
   * One colour per level: the given colours first, then the palette for any
   * level past the end of a short list.
   */
  function levelColors(n: number): string[] {
    const given = (data.meta?.colors as string[] | undefined) ?? [];
    const pal = categoricalColors(theme.categorical, n);
    return Array.from({ length: n }, (_, i) => given[i] ?? (pal[i] as string));
  }
  // The level of each spot, kept for the data and the levels.
  let codeCache: {
    data: PlotomicsData;
    key: string;
    codes: Int32Array;
    missingKey: string;
  } | null = null;
  /**
   * The level of each spot as its index in `levs`: `levs.length` for a
   * missing value and -1 for a value outside the levels. Also the key of
   * the missing values in the legend: "NA", or "NA (missing)" when a level
   * has that name.
   */
  function levelCodes(levs: string[]): {
    codes: Int32Array;
    missingKey: string;
  } {
    const key = levs.join("\u0000");
    if (!codeCache || codeCache.data !== data || codeCache.key !== key) {
      const col = colorCol() ?? [];
      const idx = new Map<string, number>();
      levs.forEach((lv, i) => {
        idx.set(lv, i);
      });
      // Keyed by text, so numeric cluster ids match levels sent as text.
      const codes = new Int32Array(xs().length);
      for (let i = 0; i < codes.length; i += 1) {
        const v = col[i];
        codes[i] = isMissing(v) ? levs.length : (idx.get(String(v)) ?? -1);
      }
      codeCache = {
        data,
        key,
        codes,
        missingKey: idx.has("NA") ? "NA (missing)" : "NA",
      };
    }
    return codeCache;
  }
  /** The legend key of spot `i`; null without levels. */
  function levelKeyOf(i: number): string | null {
    const col = colorCol();
    if (!col || !isCategorical(col, opts.colorMode)) return null;
    const levs = levels();
    const { codes, missingKey } = levelCodes(levs);
    const c = codes[i] ?? -1;
    return c === levs.length ? missingKey : (levs[c] ?? null);
  }
  // The centre of each level's spots, kept for the data and the levels.
  let centreCache: {
    data: PlotomicsData;
    key: string;
    centres: GroupCentre[];
  } | null = null;
  /** The centre of the spots of each level, in the units of x and y. */
  function centres(levs: string[]): GroupCentre[] {
    const key = levs.join("\u0000");
    if (!centreCache || centreCache.data !== data || centreCache.key !== key) {
      centreCache = {
        data,
        key,
        centres: groupCentres(xs(), ys(), levelCodes(levs).codes, levs.length),
      };
    }
    return centreCache.centres;
  }
  /** Where the legend goes: "none" with showLegend off. */
  function legendPosition(): DataLegendPosition {
    if (!opts.showLegend) return "none";
    const p = opts.legendPosition;
    return p === "top" || p === "bottom" || p === "none" || p === "data"
      ? p
      : "right";
  }
  /** A spot's position on screen, or null when a coordinate is missing. */
  function spotAt(i: number): [number, number] | null {
    const x = xs()[i] as number | null;
    const y = ys()[i] as number | null;
    if (x == null || y == null || !Number.isFinite(x) || !Number.isFinite(y)) {
      return null;
    }
    const k = scaleFactor() * fit.scale;
    return [fit.offsetX + x * k, fit.offsetY + y * k];
  }

  // ---- image loading ----
  function ensureImage() {
    const given = data.meta?.image;
    const url = typeof given === "string" ? given : "";
    if (url === imageUrl) return;
    imageUrl = url;
    image = null;
    failedUrl = "";
    if (!url) {
      render();
      return;
    }
    load(url, true);
  }
  /**
   * Load the tissue image. A cross-origin image is first asked for with CORS,
   * so drawing it keeps the canvas exportable; a server that does not send
   * CORS headers refuses that, and the image is then loaded plainly, which
   * still draws, but the exports leave it out.
   */
  function load(url: string, cors: boolean) {
    const im = new Image();
    if (cors && !url.startsWith("data:")) im.crossOrigin = "anonymous";
    im.onload = () => {
      // A late load never paints onto a stale dataset.
      if (imageUrl === url) {
        image = im;
        render();
      }
    };
    im.onerror = () => {
      if (imageUrl !== url) return;
      if (im.crossOrigin) {
        load(url, false);
        return;
      }
      // The spots are still drawn, on the empty panel, which says so.
      failedUrl = url;
      console.warn(
        `plotomics spatial: the tissue image could not be loaded from ${shortUrl(url)}; the spots are drawn without it.`,
      );
      render();
    };
    im.src = url;
  }

  // ---- pointer ----
  const lastPointer = { x: 0, y: 0 };
  /** The spot under the point (mx, my) of the plot box, or -1. */
  function spotUnder(mx: number, my: number): number {
    const x = xs();
    const r = spotRadius(spotD() * scaleFactor(), fit.scale, opts.spotScale);
    const hitR = Math.max(r, 3);
    let best = -1;
    let bestD = Infinity;
    for (let i = 0; i < x.length; i += 1) {
      const at = spotAt(i);
      if (!at) continue;
      const d = Math.hypot(mx - at[0], my - at[1]);
      if (d <= hitR && d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  }
  function onMove(e: MouseEvent) {
    lastPointer.x = e.clientX;
    lastPointer.y = e.clientY;
    // A lasso under way has no tooltip, and a legend entry has its own
    // hover.
    if (lasso || fromLegend(e)) return;
    const { x: mx, y: my } = plot.pointer(e.clientX, e.clientY);
    const best = spotUnder(mx, my);
    shareHover(best < 0 ? null : best);
    emphasis.hover(best < 0 ? null : levelKeyOf(best));
    if (best < 0) {
      tooltip.hide();
      return;
    }
    const col = colorCol();
    const cv = col ? col[best] : undefined;
    const lab = labels()[best];
    const head = lab ? `<b>${esc(lab)}</b><br/>` : "";
    // A category reads as its legend row does; a number on the ramp in
    // full, to six significant digits.
    const body = !col
      ? ""
      : isMissing(cv)
        ? "NA"
        : typeof cv === "string" || isCategorical(col, opts.colorMode)
          ? esc(String(cv))
          : formatValue(cv as number);
    tooltip.show(head + body, lastPointer.x, lastPointer.y);
  }
  function onLeave() {
    tooltip.hide();
    shareHover(null);
    emphasis.hover(null);
  }
  el.addEventListener("mousemove", onMove);
  el.addEventListener("mouseleave", onLeave);

  // A drag draws a lasso, in plot box px; a press and release in place is
  // a click.
  let lasso: [number, number][] | null = null;
  function onDown(e: MouseEvent) {
    // A press on a legend entry is a click on it, not a lasso.
    if (e.button !== 0 || !xs().length || fromLegend(e)) return;
    const p = plot.pointer(e.clientX, e.clientY);
    lasso = [[p.x, p.y]];
    // No text selection while dragging.
    e.preventDefault();
    tooltip.hide();
  }
  function onDrag(e: MouseEvent) {
    if (!lasso) return;
    const p = plot.pointer(e.clientX, e.clientY);
    const last = lasso[lasso.length - 1] as [number, number];
    if (Math.hypot(p.x - last[0], p.y - last[1]) < 2) return;
    lasso.push([p.x, p.y]);
    drawLasso();
  }
  function onUp(e: MouseEvent) {
    if (!lasso) return;
    const polygon = lasso;
    lasso = null;
    drawLasso();
    const xsOf = polygon.map((p) => p[0]);
    const ysOf = polygon.map((p) => p[1]);
    const spread = Math.max(
      Math.max(...xsOf) - Math.min(...xsOf),
      Math.max(...ysOf) - Math.min(...ysOf),
    );
    if (polygon.length >= 3 && spread >= LASSO_MIN) {
      const rows: number[] = [];
      for (let i = 0; i < xs().length; i += 1) {
        const at = spotAt(i);
        if (at && insidePolygon(at[0], at[1], polygon)) rows.push(i);
      }
      select(rows, true);
      return;
    }
    const p = plot.pointer(e.clientX, e.clientY);
    const hit = spotUnder(p.x, p.y);
    // A click on no spot also clears the level a legend click kept.
    if (hit < 0 && emphasis.pinned !== null) emphasis.click(null);
    select(hit < 0 ? [] : [hit], true);
  }
  // A double-click clears the selection.
  const onDblClick = () => select([], true);
  el.addEventListener("mousedown", onDown);
  window.addEventListener("mousemove", onDrag);
  window.addEventListener("mouseup", onUp);
  el.addEventListener("dblclick", onDblClick);

  /** Draw the lasso under way, or clear it. */
  function drawLasso() {
    while (lassoLayer.firstChild) lassoLayer.removeChild(lassoLayer.firstChild);
    if (!lasso || lasso.length < 2) return;
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute(
      "d",
      `M${lasso.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join("L")}Z`,
    );
    path.setAttribute("fill", theme.foreground);
    path.setAttribute("fill-opacity", "0.08");
    path.setAttribute("stroke", theme.foreground);
    path.setAttribute("stroke-width", "1.5");
    path.setAttribute("stroke-dasharray", "4 3");
    lassoLayer.appendChild(path);
  }

  /**
   * Make `rows` the selection: draw it and tell `onSelect`. `share` sends
   * it to the link group, as a selection the user made here.
   */
  function select(rows: number[], share: boolean) {
    const same =
      rows.length === selected.length &&
      rows.every((r, i) => r === selected[i]);
    if (same) return;
    selected = rows;
    selectedSet = rows.length ? new Set(rows) : null;
    render();
    opts.onSelect?.(rows.slice());
    if (share) shareSelection();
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
      }
    },
    sent: (message) => opts.onLink?.(message),
  });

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
      keyCache = {
        data,
        linkKey: opts.linkKey,
        keys: linkKeys(
          linkKeyColumn(data, opts.linkKey, "spatial"),
          xs().length,
        ),
      };
    }
    return keyCache.keys;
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

  /** Send the spot hovered here to the link group, by its key. */
  function shareHover(row: number | null) {
    if (!link.has("hover")) return;
    const key = row === null ? null : keys().keyOf(row);
    if (key === sentHover) return;
    sentHover = key;
    link.send({ channel: "hover", key });
  }

  /** Show the group's selection as the plot's own. */
  function showGroupSelection() {
    select(groupKeys ? keys().rowsOf(groupKeys) : [], false);
  }

  /** Outline the spots of the key the group hovers. */
  function drawHover() {
    const shapes: LinkShape[] = [];
    if (hoverKey !== null && xs().length) {
      const r =
        spotRadius(spotD() * scaleFactor(), fit.scale, opts.spotScale) + 3;
      for (const row of keys().rowsOf([hoverKey])) {
        if (shapes.length >= MAX_RINGS) break;
        const at = spotAt(row);
        if (at) shapes.push({ x: at[0], y: at[1], r: Math.max(5, r) });
      }
    }
    linkLayer.draw(shapes, theme.foreground, theme.background);
  }

  // ---- rendering ----
  function layoutCanvas() {
    const ratio = dpr();
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    svg.setAttribute("width", String(width));
    svg.setAttribute("height", String(height));
    lassoLayer.setAttribute("width", String(width));
    lassoLayer.setAttribute("height", String(height));
    linkLayer.size(width, height);
    const ctx = canvas.getContext("2d");
    if (ctx) ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  }

  /**
   * Draw the image, the spots and the legend. `target` is the canvas drawn on,
   * and `withImage` false leaves the tissue image out, with the neutral panel
   * in its place, as while it loads. `overlay` false leaves the legend as it
   * is, for a new emphasis.
   */
  function render(target = canvas, withImage = true, overlay = true) {
    const ctx = target.getContext("2d");
    if (!ctx || !width || !height) return;
    const x = xs();
    const col = colorCol();
    const cat = isCategorical(col, opts.colorMode);
    const firstValue = col?.find((v) => !isMissing(v));

    // The legend comes first: its gutter decides where the image goes.
    let legendState: LegendState = null;
    if (x.length && cat && col) {
      const levs = levels();
      let missing = false;
      for (let i = 0; i < x.length; i += 1)
        if (isMissing(col[i])) missing = true;
      legendState = {
        kind: "categorical",
        levels: levs,
        colors: levelColors(levs.length),
        missing,
      };
    } else if (x.length && col && typeof firstValue === "number") {
      // The type guard matters because the option and the data arrive
      // separately: a caller switching to "continuous" gets the new option one
      // render before the numeric column replaces the categorical one, and
      // doing arithmetic on those strings yields NaN and took the panel down.
      const nums = col as unknown as ArrayLike<number>;
      // The colour bar states values the spots have: when they all have
      // one value, lo equals hi, and the bar labels that value once. A
      // diverging colormap centres on vcenter (see spatialDomain).
      const [lo, hi] = spatialDomain(nums, opts);
      let missing = false;
      for (let i = 0; i < x.length; i += 1) {
        const v = nums[i] as number;
        if (isMissing(v) || !Number.isFinite(v)) missing = true;
      }
      legendState = { kind: "continuous", lo, hi, missing };
    }
    const layout = legendLayout(legendState);
    gutter = layout?.gutter ?? 0;
    band =
      layout?.kind === "categorical"
        ? { top: layout.top, bottom: layout.bottom }
        : { top: 0, bottom: 0 };
    // One transform from image px to the plot box, for the image and the
    // spots, with the box the plot shows filling the room the legend
    // leaves.
    const { box, ofImage } = frame();
    fit = fitTransform(
      width - gutter,
      height - band.top - band.bottom,
      box.width,
      box.height,
    );
    fit.offsetX -= box.x0 * fit.scale;
    fit.offsetY -= box.y0 * fit.scale - band.top;
    panel = {
      left: fit.offsetX + box.x0 * fit.scale,
      top: fit.offsetY + box.y0 * fit.scale,
      width: box.width * fit.scale,
      height: box.height * fit.scale,
    };
    ctx.clearRect(0, 0, width, height);
    if (setCanvasColour(ctx, "fillStyle", theme.background, el)) {
      ctx.fillRect(0, 0, width, height);
    }

    // Tissue underlay. With no image, while it is still loading, or when
    // it failed to load, a neutral panel keeps the spots from floating on
    // the page background.
    if (opts.showImage) {
      if (imageUrl && image && withImage && ofImage) {
        ctx.globalAlpha = opts.imageOpacity;
        ctx.drawImage(image, panel.left, panel.top, panel.width, panel.height);
        ctx.globalAlpha = 1;
      } else if (setCanvasColour(ctx, "fillStyle", theme.grid, el)) {
        // A grid colour that paints nothing, such as "none", draws no
        // panel; var() and currentColor take the plot element's value.
        ctx.fillRect(panel.left, panel.top, panel.width, panel.height);
      }
    }

    if (!x.length) {
      if (overlay) renderOverlay(null);
      if (target === canvas) drawHover();
      return;
    }
    const r = spotRadius(spotD() * scaleFactor(), fit.scale, opts.spotScale);

    // With a selection the other spots fade, and the selected ones are
    // drawn after them, on top, at the full spot opacity. With a level
    // emphasized the spots of the others fade by FADED_OPACITY on top, so
    // a spot outside both the selection and the level takes both fades.
    const chosen = selectedSet;
    const later: [number, string | null, number][] = [];
    const faded = chosen ? opts.spotOpacity * LINK_FADE : opts.spotOpacity;
    // Each palette and theme colour as the canvas reads it, var() and
    // currentColor included; null for one that paints nothing, whose spots
    // are left out. The ramp gives hex, read as it is.
    const read = canvasColours(el);
    // A spot with a missing coordinate is not drawn; one with a missing colour
    // value is drawn grey and keyed "NA".
    const paint = (i: number, fill: string | null, alpha: number) => {
      const at = spotAt(i);
      if (!at || !fill) return;
      ctx.globalAlpha = alpha;
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.arc(at[0], at[1], r, 0, Math.PI * 2);
      ctx.fill();
    };
    const dot = (i: number, fill: string | null, fade = 1) => {
      if (chosen?.has(i)) later.push([i, fill, fade]);
      else paint(i, fill, faded * fade);
    };
    if (legendState?.kind === "categorical" && col) {
      const cols = legendState.colors;
      const levs = legendState.levels;
      const { codes, missingKey } = levelCodes(levs);
      // The fade of each level, the missing values last; a value outside
      // the levels takes the muted colour and no fade.
      const active = emphasis.active;
      const fades = [...levs, missingKey].map((k) =>
        active === null || k === active ? 1 : FADED_OPACITY,
      );
      const fills = levs.map((_, li) => read(cols[li] as string));
      const other = read(theme.muted);
      for (let i = 0; i < x.length; i += 1) {
        const c = codes[i] as number;
        if (c === levs.length) dot(i, MISSING_COLOR, fades[c]);
        else if (c < 0) dot(i, other);
        else dot(i, fills[c] as string | null, fades[c]);
      }
    } else if (legendState?.kind === "continuous" && col) {
      const nums = col as unknown as ArrayLike<number>;
      const { lo, hi } = legendState;
      const fn = ramp(opts.colormap);
      // Spots of a flat range take the middle of the ramp, where the
      // colour bar labels their value. A value past an end of the range
      // takes the colour of that end.
      const flat = isFlatRange(lo, hi);
      // The highest values go last, on top, and the missing ones first.
      const order = opts.highOnTop ? valueOrder(nums, x.length) : null;
      for (let k = 0; k < x.length; k += 1) {
        const i = order ? (order[k] as number) : k;
        const v = nums[i] as number;
        if (isMissing(v) || !Number.isFinite(v)) {
          dot(i, MISSING_COLOR);
          continue;
        }
        const t = flat ? 0.5 : (v - lo) / (hi - lo);
        dot(i, fn(Math.min(1, Math.max(0, t))));
      }
    } else {
      const fill = read(theme.foreground);
      for (let i = 0; i < x.length; i += 1) dot(i, fill);
    }
    for (const [i, fill, fade] of later)
      paint(i, fill, opts.spotOpacity * fade);
    ctx.globalAlpha = 1;

    if (overlay) renderOverlay(layout);
    // The outline of a hover from the link group follows the spots.
    if (target === canvas) drawHover();
  }

  type CategoricalLegend = {
    kind: "categorical";
    levels: string[];
    colors: string[];
    missing: boolean;
  };
  type LegendState =
    | CategoricalLegend
    | { kind: "continuous"; lo: number; hi: number; missing: boolean }
    | null;

  /**
   * What the overlay draws, as {@link legendLayout} fits it: the legend of
   * the levels with the room it takes right of, above or below the image,
   * the names of the levels on the tissue, or the colour bar.
   */
  type LegendLayout =
    | {
        kind: "categorical";
        box: LegendBox;
        position: "right" | "top" | "bottom";
        gutter: number;
        top: number;
        bottom: number;
      }
    | { kind: "names"; gutter: 0 }
    | {
        kind: "continuous";
        lo: number;
        hi: number;
        barH: number;
        /** Round values inside the range, and their labels. */
        ticks: number[];
        labels: string[];
        /** A flat range: one tick, at the middle of the bar. */
        flat: boolean;
        missing: boolean;
        gutter: number;
      }
    | null;

  /**
   * Fit the legend into the widget, with the room it takes: a gutter right
   * of the image, at most a share of the widget's width, and a larger
   * share when a level name would be cut, or a band above or below it, at
   * most a share of its height. Null, and no room, with no
   * legend or when it does not fit.
   *
   * The legend of the levels is laid out by layoutLegend: it lists the
   * entries the room holds, and cuts a long label, but not below a few
   * characters. The names on the tissue take no room. The colour bar is
   * 90 px tall, or shorter to fit the height with the NA key
   * under it, down to two label heights; then the NA key goes, then the bar.
   * It labels round values inside the range, in one unit, as many as its
   * height holds a line and a half of text from each other. Its numbers are
   * not cut.
   *
   * Whether the gutter is wide enough does not depend on the height: it is
   * checked for every label the legend can show at some height, so a taller
   * widget never loses the legend.
   */
  function legendLayout(legend: LegendState): LegendLayout {
    const position = legendPosition();
    if (!legend || position === "none") return null;
    const fs = sizes.label;
    const sw = swatchSize();
    const w = (s: string) => textWidth(s, fs, theme.fontFamily);
    const cap = Math.floor(width * MAX_LEGEND_SHARE);
    if (legend.kind === "categorical") {
      if (position === "data") return { kind: "names", gutter: 0 };
      let box = layoutLegend(legendSpec(legend, position, cap));
      if (
        position === "right" &&
        legendCutsNames(box, legendSpec(legend, position, cap))
      ) {
        const wide = layoutLegend(
          legendSpec(legend, position, Math.floor(width * WIDE_LEGEND_SHARE)),
        );
        if (wide.width > 0 && wide.height > 0) box = wide;
      }
      if (!(box.width > 0) || !(box.height > 0)) return null;
      if (position === "right") {
        const gutter = LEGEND_PAD + box.width + LEGEND_PAD;
        return {
          kind: "categorical",
          box,
          position,
          gutter,
          top: 0,
          bottom: 0,
        };
      }
      const room = box.height + LEGEND_PAD;
      return {
        kind: "categorical",
        box,
        position,
        gutter: 0,
        top: position === "top" ? room : 0,
        bottom: position === "bottom" ? room : 0,
      };
    }
    // The last baseline is 6 px or more above the bottom, as for the rows;
    // a label centred on the bottom of the bar has its baseline a third of
    // a label below it.
    const avail = height - 6 - BAR_TOP - Math.round(fs * 0.35);
    const naRow = naRowHeight(fs);
    const least = Math.round(fs * 2);
    const missing = legend.missing && avail - naRow >= least;
    const barMax = Math.round((BAR_MAX * fs) / DEFAULT_LABEL);
    const barH = Math.min(barMax, avail - (missing ? naRow : 0));
    const minGapPx = 1.6 * fs;
    // The gutter holds the NA key whether or not the height leaves it room.
    const gutterFor = (labelW: number) =>
      LEGEND_PAD +
      Math.ceil(
        Math.max(BAR_W + 5 + labelW, legend.missing ? sw + 5 + w("NA") : 0),
      ) +
      LEGEND_PAD;
    const widest = (labels: string[]) =>
      labels.reduce((mx, s) => Math.max(mx, w(s)), 0);
    // The gutter fits the labels of every tick count the bar can show at
    // some height up to its tallest, so a taller widget, with more ticks,
    // never loses the legend. A count whose labels the gutter cannot hold
    // is left to wider widgets: a coarser step prints shorter labels, such
    // as "0.5000" where a finer one prints "0.50005".
    const span = Math.abs(legend.hi - legend.lo);
    let labelW = 0;
    let maxCount = 1;
    for (let count = 1; count <= BAR_TICKS; count += 1) {
      const t = domainTicks(legend.lo, legend.hi, count);
      if (count > 1 && (t.step / span) * barMax < minGapPx) break;
      const tw = widest(formatTicks(t.ticks, t.step));
      if (count > 1 && gutterFor(Math.max(labelW, tw)) > cap) break;
      labelW = Math.max(labelW, tw);
      maxCount = count;
    }
    const { ticks, step } = fitDomainTicks(legend.lo, legend.hi, barH, {
      maxCount,
      minGapPx,
      endGapPx: fs + 2,
    });
    const labels = formatTicks(ticks, step);
    const gutter = gutterFor(Math.max(labelW, widest(labels)));
    if (gutter > cap || barH < least) return null;
    return {
      kind: "continuous",
      lo: legend.lo,
      hi: legend.hi,
      barH,
      ticks,
      labels,
      // A flat range has one tick and no step.
      flat: !(step > 0),
      missing,
      gutter,
    };
  }

  /**
   * The legend of the levels for `position`: one entry per level, and one
   * for the missing values, with "+N more" past 14 entries or past the
   * room. Right of the image it takes at most `cap` px with the space
   * around it, and above or below it a share of the height.
   */
  function legendSpec(
    legend: CategoricalLegend,
    position: "right" | "top" | "bottom",
    cap: number,
  ): LegendSpec {
    const { missingKey } = levelCodes(legend.levels);
    return {
      items: legend.levels.map((label, i) => ({
        key: label,
        label,
        color: legend.colors[i] ?? theme.foreground,
      })),
      missing: legend.missing
        ? { key: missingKey, label: "NA", color: MISSING_COLOR }
        : null,
      position,
      shape: "circle",
      max: LEGEND_MAX,
      maxWidth: position === "right" ? cap - 2 * LEGEND_PAD : width,
      // Right of the image the last row ends 6 px or more above the bottom.
      maxHeight:
        position === "right"
          ? height - 6
          : Math.floor(height * LEGEND_BAND_SHARE),
      theme,
    };
  }

  /**
   * The name of each level on the tissue, at the centre of its spots,
   * where it does not overlap the name of a level with more spots (see
   * placeDataLabels).
   */
  function drawNames() {
    const col = colorCol();
    if (!col || !isCategorical(col, opts.colorMode)) return;
    const levs = levels();
    const k = scaleFactor() * fit.scale;
    const least = DATA_LABEL_MIN_SHARE * xs().length;
    const placed = placeDataLabels(
      centres(levs)
        .filter((c) => c.count >= least)
        .map((c) => {
          const name = levs[c.group] ?? "";
          return {
            key: name,
            text: name,
            x: fit.offsetX + c.x * k,
            y: fit.offsetY + c.y * k,
            weight: c.count,
          };
        }),
      {
        left: Math.max(0, panel.left),
        top: Math.max(0, panel.top),
        right: Math.min(width - gutter, panel.left + panel.width),
        bottom: Math.min(height, panel.top + panel.height),
      },
      sizes.label,
      (s) => textWidth(s, sizes.label, theme.fontFamily, "600"),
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
   * Draw the overlay, then give every colour in it that the page cannot
   * read the value "none", as the canvas leaves such marks out (see
   * hideUnreadableColours), so the screen and the exports agree.
   */
  function renderOverlay(...args: Parameters<typeof drawOverlay>) {
    drawOverlay(...args);
    hideUnreadableColours(el, theme, svg);
  }

  function drawOverlay(layout: LegendLayout) {
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    legendShown = null;
    labelsShown = null;
    if (!width || !height) return;
    drawImageNote();
    if (!layout) return;
    const fs = sizes.label;
    // The left edge of the legend, in the gutter right of the image.
    const x0 = width - layout.gutter + LEGEND_PAD;

    if (layout.kind === "names") {
      drawNames();
    } else if (layout.kind === "categorical") {
      // Right of the image at its top, or above or below it, at the left
      // edge of the image.
      const { box, position } = layout;
      // The hover target of an entry reaches 2 px past its swatch, and
      // stays inside the widget.
      const x = position === "right" ? x0 : Math.max(2, Math.round(panel.left));
      const y =
        position === "top"
          ? 0
          : position === "bottom"
            ? height - box.height
            : 0;
      legendShown = drawLegend(svg, box, {
        x,
        y,
        active: emphasis.active,
        onHover: (key) => emphasis.hover(key),
        onClick: (key) => emphasis.click(key),
      });
    } else {
      // Colourbar: a gradient strip with round values labelled on its
      // right, each centred on its place by a short tick.
      const { barH, lo, hi } = layout;
      const y0 = BAR_TOP;
      const id = uniqueId("plotomics-spatial-grad");
      const defs = document.createElementNS(SVG_NS, "defs");
      const grad = document.createElementNS(SVG_NS, "linearGradient");
      grad.setAttribute("id", id);
      grad.setAttribute("x1", "0");
      grad.setAttribute("y1", "1");
      grad.setAttribute("x2", "0");
      grad.setAttribute("y2", "0");
      const fn = ramp(opts.colormap);
      for (let s = 0; s <= 10; s += 1) {
        const stop = document.createElementNS(SVG_NS, "stop");
        stop.setAttribute("offset", `${s * 10}%`);
        stop.setAttribute("stop-color", fn(s / 10));
        grad.appendChild(stop);
      }
      defs.appendChild(grad);
      svg.appendChild(defs);
      const rect = document.createElementNS(SVG_NS, "rect");
      rect.setAttribute("x", String(x0));
      rect.setAttribute("y", String(y0));
      rect.setAttribute("width", String(BAR_W));
      rect.setAttribute("height", String(barH));
      rect.setAttribute("fill", `url(#${id})`);
      svg.appendChild(rect);
      layout.ticks.forEach((v, i) => {
        // The top of the bar is hi; the one tick of a flat range sits in
        // the middle.
        const y = y0 + (layout.flat ? 0.5 : (hi - v) / (hi - lo)) * barH;
        const mark = document.createElementNS(SVG_NS, "rect");
        mark.setAttribute("x", String(x0 + BAR_W));
        mark.setAttribute("y", String(y - 0.5));
        mark.setAttribute("width", "3");
        mark.setAttribute("height", "1");
        mark.setAttribute("fill", theme.axis);
        svg.appendChild(mark);
        svg.appendChild(
          text(
            x0 + BAR_W + 5,
            y + Math.round(fs * 0.35),
            layout.labels[i] ?? "",
            theme.muted,
            "start",
            fs,
          ),
        );
      });
      if (layout.missing) missingKey(x0, y0 + barH + naRowHeight(fs));
    }
  }

  /** Side of a legend swatch: 11 px next to the default 13 px labels. */
  function swatchSize(): number {
    return Math.round((sizes.label * 9) / 11);
  }

  /**
   * A short note at the top of the panel when the tissue image failed to
   * load, over a box in the background colour so it reads over the spots.
   */
  function drawImageNote() {
    if (!failedUrl || failedUrl !== imageUrl || !opts.showImage) return;
    const fs = sizes.label;
    const note = fitText(IMAGE_FAILED, panel.width - 8, fs, theme.fontFamily);
    if (!note) return;
    const w = textWidth(note, fs, theme.fontFamily) + 8;
    const cx = panel.left + panel.width / 2;
    const top = Math.max(0, panel.top) + 4;
    const back = document.createElementNS(SVG_NS, "rect");
    back.setAttribute("x", String(cx - w / 2));
    back.setAttribute("y", String(top));
    back.setAttribute("width", String(w));
    back.setAttribute("height", String(Math.round(fs * 1.5)));
    back.setAttribute("rx", "3");
    back.setAttribute("fill", theme.background);
    back.setAttribute("fill-opacity", "0.85");
    svg.appendChild(back);
    svg.appendChild(
      text(cx, top + Math.round(fs * 1.1), note, theme.foreground, "middle"),
    );
  }

  /** A legend swatch beside the label whose baseline is at `y`. */
  function swatch(x: number, y: number, fill: string) {
    const sw = swatchSize();
    const r = document.createElementNS(SVG_NS, "rect");
    r.setAttribute("x", String(x));
    r.setAttribute("y", String(y - Math.round(sizes.label * 0.35 + sw / 2)));
    r.setAttribute("width", String(sw));
    r.setAttribute("height", String(sw));
    r.setAttribute("rx", "2");
    r.setAttribute("fill", fill);
    svg.appendChild(r);
  }

  /** A grey swatch and "NA", for spots whose colour value is missing. */
  function missingKey(x: number, y: number) {
    swatch(x, y, MISSING_COLOR);
    svg.appendChild(
      text(x + swatchSize() + 5, y, "NA", theme.foreground, "start"),
    );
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
    layoutCanvas();
    render();
  }

  {
    const m = measure(el);
    fitBox(m.width, m.height);
    layoutCanvas();
    link.join(opts.linkGroup, opts.linkChannels);
    ensureImage();
    render();
  }

  /**
   * The canvas to export. A tissue image from another origin without CORS
   * headers taints the canvas, and the browser then refuses to read it back,
   * so the spots are drawn again on a canvas of their own without the image.
   */
  function exportCanvas(): HTMLCanvasElement {
    try {
      canvas.getContext("2d")?.getImageData(0, 0, 1, 1);
      return canvas;
    } catch (err) {
      if ((err as { name?: string } | null)?.name !== "SecurityError") {
        return canvas;
      }
      console.warn(TAINTED);
      const copy = document.createElement("canvas");
      copy.width = canvas.width;
      copy.height = canvas.height;
      const ratio = canvas.width / Math.max(1, width);
      copy.getContext("2d")?.setTransform(ratio, 0, 0, ratio, 0, 0);
      render(copy, false);
      return copy;
    }
  }

  const instance: SpatialInstance = {
    setData(next) {
      const prevData = data;
      data = next;
      // A selection names rows of the old data; drop it and say so, so
      // Shiny's input and Python's trait do not keep stale rows. A Shiny
      // re-render sends the same spots again, and then it still holds. A
      // selection from the link group names keys, so it holds for new
      // data too.
      if (selected.length && !sameSpots(prevData, next)) {
        selected = [];
        selectedSet = null;
        opts.onSelect?.([]);
      }
      if (groupKeys) {
        const rows = keys().rowsOf(groupKeys);
        selected = rows;
        selectedSet = rows.length ? new Set(rows) : null;
        opts.onSelect?.(rows.slice());
      }
      emphasis.clear();
      ensureImage();
      render();
    },
    setOptions(next) {
      const prev = opts;
      opts = mergeOptions(opts, next);
      theme = resolveTheme(opts.theme);
      sizes = textSizes(theme);
      // Another link group shares another selection.
      if (opts.linkGroup !== prev.linkGroup) groupKeys = null;
      link.join(opts.linkGroup, opts.linkChannels);
      // A new padding changes the plot box.
      doResize(outerW, outerH);
    },
    resize(w, h) {
      doResize(w, h);
    },
    get selectedIndices() {
      return selected.slice();
    },
    exportSVG() {
      const source = exportCanvas();
      const out = svg.cloneNode(true) as SVGSVGElement;
      const img = document.createElementNS(SVG_NS, "image");
      img.setAttribute("x", "0");
      img.setAttribute("y", "0");
      img.setAttribute("width", String(width));
      img.setAttribute("height", String(height));
      img.setAttribute("href", source.toDataURL("image/png"));
      out.insertBefore(img, out.firstChild);
      return serializeSVG(
        padSVG(out, width, height, plot.padding, theme.background, el),
      );
    },
    async exportPNG(scale = 2) {
      // The canvas with the legend over it.
      return compositePNG({
        width,
        height,
        scale,
        padding: plot.padding,
        background: theme.background,
        element: el,
        layers: [{ canvas: exportCanvas(), x: 0, y: 0, width, height }],
        overlay: svg,
      });
    },
    destroy() {
      releaseContainer(el);
      link.leave();
      el.removeEventListener("mousemove", onMove);
      el.removeEventListener("mouseleave", onLeave);
      el.removeEventListener("mousedown", onDown);
      el.removeEventListener("dblclick", onDblClick);
      window.removeEventListener("mousemove", onDrag);
      window.removeEventListener("mouseup", onUp);
      tooltip.destroy();
      image = null;
      plot.remove();
    },
  };

  return guardDestroy(instance);
};

// The plot, with the title, the subtitle and the caption of
// TitleOptions drawn around it.
export const createSpatial = withTitles(createUntitled);

/** Colour of a spot whose colour value is missing. */
const MISSING_COLOR = MISSING_GREY;
/** The note on the panel when the tissue image failed to load. */
const IMAGE_FAILED = "Image failed to load";
const TAINTED =
  "plotomics spatial: the tissue image comes from another origin without " +
  "CORS headers, so the browser blocks exporting it; the export shows the " +
  "spots and legend without the image.";

// ---- small utilities ----
/** Whether two payloads hold the same x and y values, row for row. */
function sameSpots(a: PlotomicsData, b: PlotomicsData): boolean {
  const same = (p?: ArrayLike<unknown>, q?: ArrayLike<unknown>) => {
    if (!p || !q || p.length !== q.length) return false;
    for (let i = 0; i < p.length; i += 1) {
      const x = p[i];
      const y = q[i];
      if (x !== y && !(Number.isNaN(x) && Number.isNaN(y))) return false;
    }
    return true;
  };
  return same(a.columns.x, b.columns.x) && same(a.columns.y, b.columns.y);
}
/** A URL short enough for a message: a long one, such as a data URL, is cut. */
function shortUrl(url: string): string {
  return url.length > 80 ? `${url.slice(0, 60)}...` : url;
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
  base: SpatialOptions,
  next?: Partial<SpatialOptions>,
): SpatialOptions {
  if (!next) return { ...base };
  return { ...base, ...next, theme: { ...base.theme, ...(next.theme ?? {}) } };
}
