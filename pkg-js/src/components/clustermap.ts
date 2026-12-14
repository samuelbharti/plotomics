/**
 * Clustermap: an expression heatmap with hierarchical clustering and
 * dendrograms.
 *
 * Layout (as in seaborn.clustermap and Morpheus):
 *
 *   ┌──────────┬──────────────────────────┐
 *   │  (blank) │   column dendrogram (SVG) │
 *   │          │   column annotation strips│  ← names to the right
 *   ├──────────┼──────────────────────────┤
 *   │  row     │                           │  row annotation strips,
 *   │  dendro  │   HEATMAP  (canvas/GPU)   │  then row labels
 *   │  (SVG)   │                           │
 *   └──────────┴──────────────────────────┘   ← col labels and strip names below
 *                                              colour bar and legend on the right
 *
 * The repo's rule for speed holds here: the data layer (every cell) is drawn on
 * a canvas, never as one DOM node per cell. Each cell is one ImageData pixel in
 * a small offscreen canvas, and the GPU scales it up (nearest-neighbour) to the
 * display canvas, which stays smooth for very large matrices. When the cells
 * outnumber the pixels, they are first mean-pooled to one block per pixel (see
 * `poolMean` in the core). A lone outlier row then still shows, fainter the
 * more rows share its pixel, and a pixel is grey only when every cell under it
 * is missing. The annotation strips are cells too, drawn on a second canvas.
 * The overlay has few elements (dendrograms, labels, colorbar, legend, title)
 * and is drawn in crisp vector SVG, so figures export cleanly.
 *
 * A split cuts the rows or the columns into groups, with a gap of a few px
 * between two groups: a number cuts the dendrogram into that many groups,
 * and a label per row or column groups them by label, each group clustered
 * on its own.
 *
 * Clustering (agglomerative, with the nearest-neighbour chain method of
 * clustermap-hclust.ts) takes O(n^2) time and memory, so only axes with
 * <= MAX_CLUSTER_N leaves are clustered automatically. For a larger matrix,
 * pass a precomputed leaf order or dendrogram in `meta.rowLinkage` and
 * `meta.colLinkage`.
 *
 * When the rows (or columns) are too tight for every label, every second,
 * third or fourth label is drawn, and none past that.
 */
import {
  type PlotomicsData,
  type PlotomicsFactory,
  type PlotomicsInstance,
  type PlotomicsTheme,
  type RampName,
  type TextSizes,
  type PNGLayer,
  resolveTheme,
  defaultTheme,
  textSizes,
  textWidth,
  ramp,
  RAMPS,
  isDivergingRamp,
  matrixRamp,
  colorDomain,
  categoricalColors,
  evenBlocks,
  poolBlocks,
  formatValue,
  type LegendBox,
  type LegendPosition,
  layoutLegend,
  drawLegend,
  type RampLegendBox,
  layoutRampLegend,
  drawRampLegend,
  linearRampTicks,
  createTooltip,
  createPlotBox,
  type Tooltip,
  measure,
  releaseContainer,
  dpr,
  serializeSVG,
  padSVG,
  compositePNG,
  MISSING_GREY,
} from "../core/index.js";
import { type TitleOptions, withTitles } from "../core/titles.js";
import {
  type Dendrogram,
  type Linkage,
  type Metric,
  MAX_CLUSTER_N,
  axisVectors,
  cellAt,
  clusterPacked,
  identityOrder,
  normalizePrecomputed,
  zScoreByRow,
} from "./clustermap-cluster.js";
import {
  type AnnotationTrack,
  type AxisGroup,
  type ClustermapAnnotation,
  type DendrogramCut,
  type RGBTriple,
  type SplitPositions,
  clusteredGroups,
  cutDendrogram,
  labelGroups,
  positionAt,
  readAnnotations,
  splitLabels,
  splitPositions,
  stopRamp,
} from "./clustermap-groups.js";
import { guardDestroy, uniqueId } from "../core/dom.js";
import {
  canvasColours,
  colourBytes,
  hideUnreadableColours,
} from "../core/paint.js";
import type { LeafOrder, PlotArea } from "../core/stack.js";

export type { Linkage, Metric } from "./clustermap-cluster.js";
export type { ClustermapAnnotation } from "./clustermap-groups.js";

/**
 * How to split the rows or the columns of a clustermap into groups: a
 * number of groups to cut the dendrogram into, a group label per row or
 * column, or those labels with the group order as `{ values, levels }`.
 * `null` does not split.
 */
export type ClustermapSplit =
  | number
  | (string | number | null)[]
  | { values: (string | number | null)[]; levels?: string[] | null }
  | null;

export interface ClustermapOptions extends TitleOptions {
  /** Distance metric for clustering. */
  metric: Metric;
  /** Agglomeration (linkage) method. */
  linkage: Linkage;
  /**
   * Colour ramp: sequential 'viridis' or 'ltc', or diverging 'rdbu' or
   * 'ltcdiv', whose range is symmetric about 0. `null` (the default) uses
   * 'rdbu' when `zScore` is on and 'viridis' otherwise.
   */
  colormap: RampName | null;
  /** Standardize each row to mean 0 and sd 1 before mapping it to color. */
  zScore: boolean;
  /**
   * Low end of the colour range. `null` takes it from the data. For a
   * diverging ramp, and for z-scores, a `vmax` given alone is mirrored
   * about `center`.
   */
  vmin: number | null;
  /**
   * High end of the colour range. `null` takes it from the data. For a
   * diverging ramp, and for z-scores, a `vmin` given alone is mirrored
   * about `center`.
   */
  vmax: number | null;
  /**
   * The value that takes the middle colour of a diverging ramp, and of
   * z-scores. `null` is 0. A sequential ramp ignores it.
   */
  center: number | null;
  /**
   * Cluster and reorder the rows. Skipped when a precomputed row order is
   * given.
   */
  clusterRows: boolean;
  /** Cluster and reorder the columns. */
  clusterCols: boolean;
  /** Show the row (left) dendrogram. */
  showRowDendrogram: boolean;
  /** Show the column (top) dendrogram. */
  showColDendrogram: boolean;
  /**
   * Show tick labels along the axes. When the cells are smaller than the
   * text, every second, third or fourth label is drawn; past that, none.
   */
  showLabels: boolean;
  /** Title of the colorbar legend. */
  legendTitle: string;
  /**
   * Where the legend goes: the colour bar, the groups of a split whose
   * branches take the groups' colours, and an entry per annotation.
   * "right" (the default) puts it in a gutter right of the row labels, in
   * columns when it is taller than the plot; "bottom" under the column
   * labels and "top" above the dendrogram, side by side across the whole
   * width, so the heatmap keeps the width; "none" draws no legend. The
   * gutter takes at most 45% of the width, and a band above or below 30%
   * of the height; entries past that are left out, and long lists of
   * levels end with "+N more".
   */
  legendPosition: LegendPosition;
  theme: Partial<PlotomicsTheme>;
  /**
   * Split the rows into groups, `splitGap` px from each other. A number k cuts
   * the row dendrogram into k groups, as R's `cutree()` does: the
   * dendrogram stays whole, grey above the cut, and the branches of each
   * group take a colour of the theme's categorical palette. A cut needs a
   * row dendrogram, so it does nothing when the rows are not clustered or
   * their precomputed linkage is a bare leaf order. An array gives each row
   * a group label, in the order of the matrix rows: the rows are clustered
   * inside each group, each group gets a dendrogram of its own, in its
   * colour, and the groups take the order in which their labels first
   * appear, with a missing label (null) last. `{ values, levels }` gives the
   * group order too. The groups are clustered smallest first while their
   * sizes squared add up to at most 1.25 times 3000 squared: the time to
   * cluster grows with the square of the rows, so together the groups take
   * about as long as 3000 rows clustered at once, and four groups of 1500
   * rows cost as much as one of 3000. A group past that, or of more than
   * 3000 rows, keeps its order and has no dendrogram. With a precomputed
   * row linkage, the rows of each group keep its order and no dendrogram
   * is drawn. `null` (the default) does not split.
   */
  rowSplit: ClustermapSplit;
  /** Split the columns into groups, as `rowSplit` splits the rows. */
  colSplit: ClustermapSplit;
  /**
   * The gap between two groups of a split, in px. The gaps take at most a
   * quarter of the heatmap's height or width.
   */
  splitGap: number;
  /**
   * Annotation variables of the rows, each drawn as a strip of coloured
   * cells right of the heatmap, named under it, with its colours in the
   * legend.
   */
  rowAnnotations: ClustermapAnnotation[];
  /**
   * Annotation variables of the columns, each drawn as a strip of coloured
   * cells above the heatmap, named on its right, with its colours in the
   * legend.
   */
  colAnnotations: ClustermapAnnotation[];
}

export const defaultClustermapOptions: ClustermapOptions = {
  metric: "euclidean",
  linkage: "average",
  colormap: null,
  zScore: false,
  vmin: null,
  vmax: null,
  center: null,
  clusterRows: true,
  clusterCols: true,
  showRowDendrogram: true,
  showColDendrogram: true,
  showLabels: true,
  legendTitle: "value",
  legendPosition: "right",
  theme: {},
  rowSplit: null,
  colSplit: null,
  splitGap: 4,
  rowAnnotations: [],
  colAnnotations: [],
};

const SVG_NS = "http://www.w3.org/2000/svg";

// Gutters around the heatmap. Dendrogram bands collapse to 0 when hidden
// or when the axis is not clustered. The label caps are for the default
// text size and scale with it.
const DENDRO = 60; // px band for a dendrogram
const MAX_ROW_LABEL = 165; // widest the row-label gutter gets, in px
const MAX_COL_LABEL = 142; // tallest the column-label band gets, in px
const COLORBAR_W = 78; // px on the right for the colour bar, at the least
const MAX_LABEL_SHARE = 0.3; // a label gutter takes at most this share
const MAX_COLORBAR_SHARE = 0.45; // and the colour bar gutter this one
const MIN_HEAT = 60; // a label gutter stays only if the heatmap keeps this
const MIN_DENDRO = 24; // a dendrogram band gives up room for names down to this
/** Dendrogram sizes tried in turn while the labels of both axes want room. */
const DENDRO_STEPS = [DENDRO, 48, 36, MIN_DENDRO];
const PAD = 12;
/** Past every k-th label for this k, an axis draws no labels. */
const MAX_LABEL_EVERY = 4;
/**
 * Room left of the row dendrogram and above the column dendrogram. The
 * theme padding around the plot gives the rest: 12 px with the default.
 */
const EDGE = 2;
const DEFAULT_SIZES = textSizes(defaultTheme);
/** Fill for a missing cell, and its colour bar swatch. */
const MISSING_COLOR = MISSING_GREY;
const MISSING_RGB: [number, number, number] = [1, 3, 5].map((i) =>
  Number.parseInt(MISSING_COLOR.slice(i, i + 2), 16),
) as [number, number, number];
/** Space between two annotation strips, in px. */
const STRIP_GAP = 2;
/** Space between the heatmap and its annotation strips, in px. */
const STRIP_PAD = 4;
/** Space between two legend entries, one under the other, in px. */
const BLOCK_GAP = 10;
/** Space between two columns of the legend, in px. */
const COLUMN_GAP = 14;
/** Space between the row labels and a legend at the right, in px. */
const LEGEND_GAP = 8;
/** Widest a column of the legend at the right gets, at the default text size. */
const MAX_LEGEND_COLUMN = 160;
/**
 * Narrowest second or later column of legend entries, in px at 12 px
 * labels. A narrower column would cut most of its names short.
 */
const MIN_LEGEND_COLUMN = 72;
/** The largest share of the height a legend above or below takes. */
const MAX_BAND_SHARE = 0.3;
/** Space between the plot and a legend above or below it, in px. */
const BAND_GAP = 8;
/** Space between two entries side by side, and two rows of them, in px. */
const ENTRY_GAP = 20;
const ROW_GAP = 6;
/** Length of the colour bar of a numeric annotation upright, in px. */
const ANNOTATION_RAMP_H = 60;
/** The ramp of a numeric annotation without colours: light to dark purple. */
const ANNOTATION_RAMP = ["#EFEDF5", "#9E9AC8", "#54278F"];
/**
 * The lines a list of levels in the legend is cut to, one step after the
 * other, while an entry has no room (see fitLegend).
 */
const LEGEND_STEPS = [12, 8, 5, 3];
/** Lengths of the colour bar of the cells at the right, tried in turn. */
const RAMP_STEPS = [160, 100, 60];

// ---------------------------------------------------------------------------
// Pure layout helper (kept here, exercised via the factory + tests)
// ---------------------------------------------------------------------------

/**
 * Which labels an axis draws, as k for every k-th one: every label when
 * the cells are at least `minPx` tall (or wide), every second, third or
 * fourth when they are tighter, and none (0) past that, where a label
 * would no longer say which cell it names.
 */
export function labelStep(cellPx: number, minPx: number): number {
  if (!(cellPx > 0)) return 0;
  const k = Math.ceil(minPx / cellPx - 1e-9);
  return k <= MAX_LABEL_EVERY ? Math.max(1, k) : 0;
}

/**
 * The room annotation strips take beside the heatmap, in px: `count`
 * strips of `size` px, 2 px between two and 4 px from the heatmap. 0 for
 * none.
 */
export function stripsExtent(count: number, size: number): number {
  return count > 0 ? STRIP_PAD + count * size + (count - 1) * STRIP_GAP : 0;
}

export interface Layout {
  rowDendroW: number;
  colDendroH: number;
  labelW: number; // right-side row labels reserve
  labelH: number; // bottom col labels reserve
  heat: { x: number; y: number; w: number; h: number };
  /** Left edge of the colour bar, in the right-hand gutter. */
  colorbarX: number;
  /** Width of the row annotation strips right of the heatmap. */
  rowStripsW: number;
  /** Height of the column annotation strips above the heatmap. */
  colStripsH: number;
}

/**
 * A label gutter of `base` px, grown toward the `full` px that holds the
 * longest name whole: into the heatmap down to two fifths of `room`, then
 * into the dendrogram band beside it, `dendro` px, down to MIN_DENDRO,
 * then into the heatmap down to MIN_HEAT. What the dendrogram gives up
 * goes first to a heatmap under MIN_HEAT, so a short plot keeps its
 * labels. The heatmap gives room only up to `cap` px; past the cap the
 * gutter grows from the dendrogram, and only when that makes the longest
 * name whole. `room` is what the heatmap, the gutter and the dendrogram
 * share.
 */
function growGutter(
  full: number,
  cap: number,
  base: number,
  dendro: number,
  room: number,
): { label: number; dendro: number } {
  let label = base;
  let d = dendro;
  const want = Math.min(cap, full);
  const heat = () => room - d - label;
  const take = (n: number, upTo: number) => {
    const t = Math.max(0, Math.min(upTo - label, Math.floor(n)));
    label += t;
    return t;
  };
  take(heat() - Math.max(MIN_HEAT, Math.round(0.4 * room)), want);
  const short = Math.max(0, MIN_HEAT - heat());
  const spare = Math.max(0, d - MIN_DENDRO);
  const upTo = full - label <= spare - short ? full : want;
  const give = Math.min(spare, short + Math.max(0, upTo - label));
  if (give > 0) {
    d -= give;
    take(give - Math.min(give, short), upTo);
  }
  take(heat() - MIN_HEAT, want);
  return { label, dendro: d };
}

/**
 * Frame the heatmap. The row and column label gutters take the width of the
 * longest label (0 when no label is drawn), the dendrogram bands are 60 px,
 * and the colour bar sits in its own gutter on the right, so the heatmap
 * keeps the height. The caps on the label gutters scale with the label size
 * in `sizes`. A label gutter takes at most 30% of the plot, and more, up
 * to its cap, when the longest name would be cut: from the heatmap and
 * from the dendrogram beside it. Past the cap only the dendrogram gives
 * room, when that keeps the longest name whole (see growGutter). Row annotation strips
 * sit between the heatmap and the row labels, and column annotation strips
 * between the column dendrogram and the heatmap. A legend above or below
 * takes `band` px of the height.
 */
export function computeLayout(
  width: number,
  height: number,
  opts: {
    showRowDendrogram: boolean;
    showColDendrogram: boolean;
    hasRowDendro: boolean;
    hasColDendro: boolean;
    showLabels: boolean;
    /** Size of a dendrogram band in px; DENDRO (60) when omitted. */
    dendro?: number;
  },
  /** Width of the longest row label in px; 0 when row labels are not drawn. */
  rowLabelW = 0,
  /** Length of the longest column label in px; 0 when they are not drawn. */
  colLabelH = 0,
  /** Width of the colour bar gutter: the bar, its tick labels and title. */
  colorbarW = COLORBAR_W,
  sizes: TextSizes = DEFAULT_SIZES,
  /** Room for annotation strips: right of the heatmap, and above it. */
  strips: { rowW: number; colH: number } = { rowW: 0, colH: 0 },
  /** Height of a legend band above the plot and below it. */
  band: { top: number; bottom: number } = { top: 0, bottom: 0 },
): Layout {
  const k = sizes.label / DEFAULT_SIZES.label;
  const dendro = Math.max(MIN_DENDRO, opts.dendro ?? DENDRO);
  let rowDendroW = opts.showRowDendrogram && opts.hasRowDendro ? dendro : 0;
  let colDendroH = opts.showColDendrogram && opts.hasColDendro ? dendro : 0;
  const rowStripsW = Math.max(0, strips.rowW);
  const colStripsH = Math.max(0, strips.colH);
  let labelW = PAD;
  if (opts.showLabels && rowLabelW > 0) {
    const full = Math.ceil(rowLabelW) + 10;
    const cap = Math.round(MAX_ROW_LABEL * k);
    const base = Math.max(
      PAD,
      Math.min(full, cap, Math.floor(width * MAX_LABEL_SHARE)),
    );
    const grown = growGutter(
      full,
      cap,
      base,
      rowDendroW,
      width - EDGE - rowStripsW - colorbarW,
    );
    labelW = grown.label;
    rowDendroW = grown.dendro;
  }
  let labelH = PAD;
  if (opts.showLabels && colLabelH > 0) {
    const full = Math.ceil(colLabelH) + 10;
    const cap = Math.round(MAX_COL_LABEL * k);
    const base = Math.max(
      PAD,
      Math.min(full, cap, Math.floor(height * MAX_LABEL_SHARE)),
    );
    const grown = growGutter(
      full,
      cap,
      base,
      colDendroH,
      height -
        EDGE -
        Math.max(0, band.top) -
        colStripsH -
        Math.max(0, band.bottom),
    );
    labelH = grown.label;
    colDendroH = grown.dendro;
  }
  const x = EDGE + rowDendroW;
  const y = EDGE + Math.max(0, band.top) + colDendroH + colStripsH;
  const w = Math.max(1, width - x - rowStripsW - labelW - colorbarW);
  const h = Math.max(1, height - y - labelH - Math.max(0, band.bottom));
  return {
    rowDendroW,
    colDendroH,
    labelW,
    labelH,
    heat: { x, y, w, h },
    colorbarX: x + w + rowStripsW + labelW + 4,
    rowStripsW,
    colStripsH,
  };
}

/** The handle {@link createClustermap} returns. */
export interface ClustermapInstance
  extends PlotomicsInstance<ClustermapOptions> {
  /**
   * The order the rows and columns are drawn in after clustering, as data
   * indices: `columns[k]` is the column drawn k-th from the left. Null with
   * no data. A stack passes it to a track over the columns.
   */
  leafOrder(): LeafOrder | null;
  /** Where the cells of the matrix are drawn in the element. */
  plotArea(): PlotArea;
}

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

const createUntitled: PlotomicsFactory<
  ClustermapOptions,
  ClustermapInstance
> = (el, initial) => {
  let opts: ClustermapOptions = mergeOptions(
    defaultClustermapOptions,
    initial.options,
  );
  let theme = resolveTheme(opts.theme);
  let sizes = textSizes(theme);
  let data: PlotomicsData = initial.data ?? { columns: {} };
  /** The ramp drawn: the one given, else one picked by `zScore`. */
  const rampName = () => matrixRamp(opts.colormap, opts.zScore);

  let width = 0;
  let height = 0;

  // Derived model (recomputed on setData / relevant setOptions).
  let nrows = 0;
  let ncols = 0;
  let display: Float32Array = new Float32Array(0); // possibly z-scored values
  let rowOrder: number[] = [];
  let colOrder: number[] = [];
  let rowAxis: AxisModel = emptyAxis(0);
  let colAxis: AxisModel = emptyAxis(0);
  let rowTracks: AnnotationTrack[] = [];
  let colTracks: AnnotationTrack[] = [];
  let rowLabels: string[] = [];
  let colLabels: string[] = [];
  let colorLo = 0;
  let colorHi = 1;
  let diverging = false;
  let anyMissing = false;
  const gradId = uniqueId("plotomics-clustermap-cb");
  // Clustering is the slow part (seconds per axis on a large matrix), so
  // each axis keeps its last result with the inputs that produced it. R and
  // Shiny send the data again on every update; unchanged values, shape,
  // linkage and options reuse the result.
  let lastValues: Float32Array | null = null;
  let rowCache: AxisCache | null = null;
  let colCache: AxisCache | null = null;
  // The cells pooled for the image size last asked for, until they change.
  let pooledImage: { key: string; image: GroupedImage } | null = null;

  // DOM: display canvas for the heatmap + full-size SVG overlay. A small
  // offscreen canvas holds one pixel per cell and is upscaled onto the display.
  el.style.position = el.style.position || "relative";
  const canvas = document.createElement("canvas");
  canvas.style.cssText =
    "position:absolute;display:block;image-rendering:pixelated;";
  // The annotation strips, over the whole plot box; hidden without strips.
  const stripCanvas = document.createElement("canvas");
  stripCanvas.style.cssText =
    "position:absolute;left:0;top:0;display:none;image-rendering:pixelated;";
  const cellCanvas = document.createElement("canvas"); // offscreen (nrows×ncols)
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
  plot.box.append(canvas, stripCanvas, svg);
  const tooltip: Tooltip = createTooltip(el, theme);

  // Whether each axis has a label gutter in the current layout.
  let rowLabelsOn = false;
  let colLabelsOn = false;
  let layout: Layout = computeLayout(0, 0, {
    showRowDendrogram: false,
    showColDendrogram: false,
    hasRowDendro: false,
    hasColDendro: false,
    showLabels: false,
  });
  // Where the groups of each axis sit in the current layout.
  let rowPos: SplitPositions = splitPositions(0, [], 0);
  let colPos: SplitPositions = splitPositions(0, [], 0);
  let legend: LegendPlan = { width: PAD, height: 0, parts: [], dropped: 0 };

  // ---- input parsing ----
  function readMeta(): {
    nrows: number;
    ncols: number;
    rowLabels: string[];
    colLabels: string[];
    rowLinkage: unknown;
    colLinkage: unknown;
  } {
    const meta = (data.meta ?? {}) as Record<string, unknown>;
    const values = data.columns.values as ArrayLike<number> | undefined;
    let nr = Number(meta.nrows);
    let nc = Number(meta.ncols);
    // Infer a square-ish shape only as a last resort.
    if ((!nr || !nc) && values) {
      nc = nc || (nr ? Math.floor(values.length / nr) : 0);
      nr = nr || (nc ? Math.floor(values.length / nc) : 0);
    }
    const rl = Array.isArray(meta.rowLabels)
      ? (meta.rowLabels as unknown[])
      : [];
    const cl = Array.isArray(meta.colLabels)
      ? (meta.colLabels as unknown[])
      : [];
    return {
      nrows: nr || 0,
      ncols: nc || 0,
      // A missing label (null) is empty text, not the word "null".
      rowLabels: rl.map((v) => (v == null ? "" : String(v))),
      colLabels: cl.map((v) => (v == null ? "" : String(v))),
      rowLinkage: meta.rowLinkage,
      colLinkage: meta.colLinkage,
    };
  }

  function applyData() {
    const rawValues = data.columns.values as ArrayLike<number> | undefined;
    const meta = readMeta();
    nrows = meta.nrows;
    ncols = meta.ncols;

    if (
      !rawValues ||
      nrows <= 0 ||
      ncols <= 0 ||
      rawValues.length < nrows * ncols
    ) {
      nrows = 0;
      ncols = 0;
      display = new Float32Array(0);
      rowOrder = [];
      colOrder = [];
      rowAxis = emptyAxis(0);
      colAxis = emptyAxis(0);
      readTracks();
      relayout();
      return;
    }

    // R sends NA as null; toFloat32 keeps it missing (NaN), never 0.
    const values = toFloat32(rawValues, nrows * ncols);
    if (!lastValues || !sameValues(lastValues, values)) {
      lastValues = values.slice();
      rowCache = null;
      colCache = null;
    }
    display = opts.zScore ? zScoreByRow(values, nrows, ncols) : values;
    anyMissing = display.some((v) => !Number.isFinite(v));
    computeColorDomain();

    rowLabels = meta.rowLabels;
    colLabels = meta.colLabels;

    // Each axis: precomputed > cluster > identity, inside each group of a
    // split by labels, reused when nothing the axis depends on changed.
    rowCache = orderAxis(
      nrows,
      (members) => axisVectors(display, nrows, ncols, false, members),
      opts.clusterRows,
      meta.rowLinkage,
      splitLabels(opts.rowSplit, nrows),
      rowCache,
    );
    colCache = orderAxis(
      ncols,
      (members) => axisVectors(display, nrows, ncols, true, members),
      opts.clusterCols,
      meta.colLinkage,
      splitLabels(opts.colSplit, ncols),
      colCache,
    );
    rowAxis = axisModel(rowCache, nrows, opts.rowSplit);
    colAxis = axisModel(colCache, ncols, opts.colSplit);
    rowOrder = rowAxis.order;
    colOrder = colAxis.order;
    readTracks();

    paintCells();
    relayout();
  }

  /**
   * The leaf order and dendrograms of an axis of `n`, from `cache` when the
   * inputs are those it was made from. With `labels`, each group of the
   * split is ordered on its own. `vectors` packs the rows (or columns) of
   * `members`, or all of them, for clustering.
   */
  function orderAxis(
    n: number,
    vectors: (members: number[] | null) => ReturnType<typeof axisVectors>,
    cluster: boolean,
    linkage: unknown,
    labels: ReturnType<typeof splitLabels>,
    cache: AxisCache | null,
  ): AxisCache {
    const key = JSON.stringify([
      nrows,
      ncols,
      opts.metric,
      opts.linkage,
      opts.zScore,
      cluster,
      linkage ?? null,
      labels,
    ]);
    if (cache?.key === key) return cache;
    const pre = normalizePrecomputed(linkage, n);
    if (!labels) {
      const packed = !pre && cluster && n <= MAX_CLUSTER_N && n >= 2;
      const v = packed ? vectors(null) : null;
      const res = pre
        ? pre
        : v
          ? clusterPacked(v.x, v.n, v.d, opts.metric, opts.linkage)
          : { order: identityOrder(n), dendrogram: null };
      return {
        key,
        order: res.order,
        trees: res.dendrogram
          ? [{ d: res.dendrogram, offset: 0, group: -1 }]
          : [],
        groups: null,
      };
    }
    const { names, members } = labelGroups(labels);
    const order: number[] = [];
    const trees: AxisTree[] = [];
    const groups: AxisGroup[] = [];
    let slot: Int32Array | null = null;
    // Clustering every group could hold the page far longer than one axis
    // of MAX_CLUSTER_N leaves; the groups past that budget keep their order.
    const clustered =
      cluster && !pre
        ? clusteredGroups(
            members.map((m) => m.length),
            MAX_CLUSTER_N,
          )
        : members.map(() => false);
    if (pre) {
      slot = new Int32Array(n);
      pre.order.forEach((leaf, s) => {
        (slot as Int32Array)[leaf] = s;
      });
    }
    members.forEach((m, g) => {
      let local = m;
      if (slot) {
        const at = slot;
        local = [...m].sort((a, b) => (at[a] as number) - (at[b] as number));
      } else if (clustered[g]) {
        const v = vectors(m);
        const res = clusterPacked(v.x, v.n, v.d, opts.metric, opts.linkage);
        local = res.order.map((i) => m[i] as number);
        if (res.dendrogram) {
          trees.push({ d: res.dendrogram, offset: order.length, group: g });
        }
      }
      groups.push({
        start: order.length,
        count: m.length,
        name: names[g] ?? "",
      });
      for (const i of local) order.push(i);
    });
    return { key, order, trees, groups };
  }

  /** Re-read the annotation variables for the current shape. */
  function readTracks() {
    rowTracks = nrows > 0 ? readAnnotations(opts.rowAnnotations, nrows) : [];
    colTracks = ncols > 0 ? readAnnotations(opts.colAnnotations, ncols) : [];
  }

  /**
   * The colour range: `vmin` and `vmax` where given, else the data's. For a
   * diverging ramp, and for z-scores, the range is symmetric about
   * `center` (0 unless given), and an end given alone is mirrored.
   */
  function computeColorDomain() {
    diverging = isDivergingRamp(rampName()) || opts.zScore;
    [colorLo, colorHi] = colorDomain(display, {
      vmin: finiteOrNull(opts.vmin),
      vmax: finiteOrNull(opts.vmax),
      diverging,
      center: finiteOrNull(opts.center),
    });
  }

  // ---- heatmap painting (canvas data layer) ----
  function paintCells() {
    pooledImage = null;
    if (nrows === 0 || ncols === 0) return;
    cellCanvas.width = ncols;
    cellCanvas.height = nrows;
    const ctx = cellCanvas.getContext("2d");
    if (!ctx) return;
    const img = ctx.createImageData(ncols, nrows);
    const buf = img.data;
    const toColor = colorFn();
    const span = colorHi - colorLo || 1;
    for (let ry = 0; ry < nrows; ry += 1) {
      const srcRow = rowOrder[ry] as number;
      for (let cx = 0; cx < ncols; cx += 1) {
        const srcCol = colOrder[cx] as number;
        const v = cellAt(display, ncols, srcRow, srcCol);
        const [r, g, b] = Number.isFinite(v)
          ? toColor((v - colorLo) / span)
          : MISSING_RGB;
        const o = (ry * ncols + cx) * 4;
        buf[o] = r;
        buf[o + 1] = g;
        buf[o + 2] = b;
        buf[o + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  function colorFn(): (t: number) => [number, number, number] {
    const fn = RAMPS[rampName()];
    return (t: number) => fn(Math.min(1, Math.max(0, t)));
  }

  /**
   * The cells as an image to scale onto groups `rowPx` px tall and `colPx`
   * px wide: the one pixel per cell canvas while every row and column of
   * each group has a pixel, else the cells mean-pooled to one block per
   * pixel inside each group, in the drawn order. Each group's cells are a
   * run of rows (or columns) of the image, from `rowOff` (or `colOff`),
   * `rowN` (or `colN`) long.
   */
  function cellImage(rowPx: number[], colPx: number[]): GroupedImage {
    const rowN = rowAxis.groups.map((g, i) =>
      Math.min(g.count, Math.max(1, Math.floor(rowPx[i] ?? 1))),
    );
    const colN = colAxis.groups.map((g, i) =>
      Math.min(g.count, Math.max(1, Math.floor(colPx[i] ?? 1))),
    );
    const whole =
      rowN.every((v, i) => v === rowAxis.groups[i]?.count) &&
      colN.every((v, i) => v === colAxis.groups[i]?.count);
    if (whole) {
      return {
        canvas: cellCanvas,
        rowOff: rowAxis.groups.map((g) => g.start),
        rowN,
        colOff: colAxis.groups.map((g) => g.start),
        colN,
      };
    }
    const key = `${rowN.join(",")}|${colN.join(",")}`;
    if (pooledImage && pooledImage.key === key) return pooledImage.image;
    const rows = groupBlocks(rowAxis.groups, rowN, nrows);
    const cols = groupBlocks(colAxis.groups, colN, ncols);
    const pooled = poolBlocks(
      display,
      nrows,
      ncols,
      rows.blocks,
      cols.blocks,
      rowOrder,
      colOrder,
    );
    const outR = rows.blocks.count;
    const outC = cols.blocks.count;
    const out = document.createElement("canvas");
    out.width = outC;
    out.height = outR;
    const ctx = out.getContext("2d");
    if (ctx) {
      const img = ctx.createImageData(outC, outR);
      const buf = img.data;
      const toColor = colorFn();
      const span = colorHi - colorLo || 1;
      for (let k = 0; k < pooled.length; k += 1) {
        const v = pooled[k] as number;
        const [r, g, b] = Number.isFinite(v)
          ? toColor((v - colorLo) / span)
          : MISSING_RGB;
        buf[k * 4] = r;
        buf[k * 4 + 1] = g;
        buf[k * 4 + 2] = b;
        buf[k * 4 + 3] = 255;
      }
      ctx.putImageData(img, 0, 0);
    }
    const image: GroupedImage = {
      canvas: out,
      rowOff: rows.offsets,
      rowN,
      colOff: cols.offsets,
      colN,
    };
    pooledImage = { key, image };
    return image;
  }

  /**
   * Where each group of an axis `length` CSS px long sits at `k` image px
   * per CSS px: its first pixel and its pixel count.
   */
  function groupPixels(
    pos: SplitPositions,
    groups: AxisGroup[],
    length: number,
    k: number,
  ): { at: number[]; px: number[] } {
    const at: number[] = [];
    const px: number[] = [];
    groups.forEach((g, i) => {
      const start = pos.starts[i] as number;
      const end = i === groups.length - 1 ? length : start + g.count * pos.cell;
      const a = Math.round(start * k);
      at.push(a);
      px.push(Math.max(0, Math.round(end * k) - a));
    });
    return { at, px };
  }

  function drawCanvas() {
    const ratio = dpr();
    const { x, y, w, h } = layout.heat;
    canvas.style.left = `${x}px`;
    canvas.style.top = `${y}px`;
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    canvas.width = Math.max(1, Math.round(w * ratio));
    canvas.height = Math.max(1, Math.round(h * ratio));
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (nrows === 0 || ncols === 0) return;
    // Nearest-neighbour scaling from one pixel per cell, or per pooled block
    // when the cells outnumber the pixels, one block per pair of groups.
    const rowsAt = groupPixels(rowPos, rowAxis.groups, h, canvas.height / h);
    const colsAt = groupPixels(colPos, colAxis.groups, w, canvas.width / w);
    const src = cellImage(rowsAt.px, colsAt.px);
    ctx.imageSmoothingEnabled = false;
    rowAxis.groups.forEach((_, i) => {
      colAxis.groups.forEach((_, j) => {
        const dw = colsAt.px[j] as number;
        const dh = rowsAt.px[i] as number;
        if (dw <= 0 || dh <= 0) return;
        ctx.drawImage(
          src.canvas,
          src.colOff[j] as number,
          src.rowOff[i] as number,
          src.colN[j] as number,
          src.rowN[i] as number,
          colsAt.at[j] as number,
          rowsAt.at[i] as number,
          dw,
          dh,
        );
      });
    });
  }

  // ---- annotation strips ----
  /** Thickness of one annotation strip, in px. */
  function stripSize(): number {
    return Math.max(6, Math.round(sizes.label + 1));
  }
  /** Left edge of row strip `s`. */
  function rowStripX(s: number): number {
    return (
      layout.heat.x + layout.heat.w + STRIP_PAD + s * (stripSize() + STRIP_GAP)
    );
  }
  /** Top edge of column strip `s`. */
  function colStripY(s: number): number {
    return layout.heat.y - layout.colStripsH + s * (stripSize() + STRIP_GAP);
  }

  /** The column strips, then the row strips: the order of the legend. */
  function allTracks(): AnnotationTrack[] {
    return [...colTracks, ...rowTracks];
  }

  /**
   * The colours of each strip: for categories, one per level, the colours
   * given or the theme's categorical palette, which the strips without
   * colours take up after the colours of the groups of a split, each where
   * the strip before stopped; for numbers, the stops of its ramp.
   */
  function trackColours(): { row: string[][]; col: string[][] } {
    const tracks = allTracks();
    const groups = Math.max(rowAxis.groups.length, colAxis.groups.length);
    let next = groups > 1 ? groups : 0;
    let need = next;
    for (const t of tracks) {
      if (!t.numeric && !t.colors.length) need += t.levels.length;
    }
    const pal = categoricalColors(theme.categorical, need);
    const out = tracks.map((t) => {
      if (t.numeric) {
        return t.colors.length >= 2 ? t.colors : ANNOTATION_RAMP;
      }
      if (t.colors.length) {
        return t.levels.map((_, i) => t.colors[i % t.colors.length] as string);
      }
      const cols = t.levels.map((_, i) => pal[next + i] as string);
      next += t.levels.length;
      return cols;
    });
    return {
      col: out.slice(0, colTracks.length),
      row: out.slice(colTracks.length),
    };
  }

  /**
   * A numeric strip's colour range, and the colour of a value on its ramp
   * as a canvas style.
   */
  function numericScale(
    t: AnnotationTrack,
    stops: string[],
  ): { lo: number; hi: number; colour: (v: number) => string } {
    const [lo, hi] = colorDomain(t.values, {});
    const rgb: RGBTriple[] = [];
    for (const c of stops) {
      const b = colourBytes(c, el);
      if (b) rgb.push([b[0], b[1], b[2]]);
    }
    const fn = stopRamp(rgb.length >= 2 ? rgb : rampStops(ANNOTATION_RAMP));
    const span = hi - lo || 1;
    return {
      lo,
      hi,
      colour: (v: number) => {
        const [r, g, b] = fn((v - lo) / span);
        return `rgb(${r}, ${g}, ${b})`;
      },
    };
  }

  /**
   * The colour of each row (or column) of a strip, in the matrix order, as
   * a canvas style; null paints nothing.
   */
  function stripColours(
    t: AnnotationTrack,
    colours: string[],
    read: (c: string) => string | null,
  ): (string | null)[] {
    const n = t.numeric ? t.values.length : t.codes.length;
    const out: (string | null)[] = new Array(n);
    if (t.numeric) {
      const scale = numericScale(t, colours);
      for (let i = 0; i < n; i += 1) {
        const v = t.values[i] as number;
        out[i] = Number.isFinite(v) ? scale.colour(v) : MISSING_COLOR;
      }
      return out;
    }
    const levels = colours.map((c) => read(c));
    for (let i = 0; i < n; i += 1) {
      const code = t.codes[i] as number;
      out[i] = code >= 0 ? (levels[code] ?? null) : MISSING_COLOR;
    }
    return out;
  }

  /**
   * Draw the annotation strips on `target`, a canvas over the whole plot
   * box at `k` canvas px per CSS px. Neighbouring cells of one colour are
   * one rectangle, and each cell's edges sit on whole canvas px.
   */
  function drawStrips(target: HTMLCanvasElement, k: number) {
    const ctx = target.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, target.width, target.height);
    if (nrows === 0 || ncols === 0) return;
    const colours = trackColours();
    const read = canvasColours(el);
    const size = stripSize();
    const { heat } = layout;
    const fillRun = (
      x0: number,
      x1: number,
      y0: number,
      y1: number,
      colour: string | null,
    ) => {
      if (!colour) return;
      const a = Math.round(x0 * k);
      const b = Math.round(y0 * k);
      const w = Math.round(x1 * k) - a;
      const h = Math.round(y1 * k) - b;
      if (w <= 0 || h <= 0) return;
      ctx.fillStyle = colour;
      ctx.fillRect(a, b, w, h);
    };
    /** Each run of one colour along a group of an axis. */
    const runs = (
      groups: AxisGroup[],
      pos: SplitPositions,
      order: number[],
      length: number,
      cells: (string | null)[],
      draw: (from: number, to: number, colour: string | null) => void,
    ) => {
      groups.forEach((g, i) => {
        const start = pos.starts[i] as number;
        const at = (p: number) =>
          p >= g.count && i === groups.length - 1
            ? length
            : start + p * pos.cell;
        let from = 0;
        for (let p = 1; p <= g.count; p += 1) {
          const here = cells[order[g.start + from] as number] ?? null;
          const next =
            p < g.count ? (cells[order[g.start + p] as number] ?? null) : null;
          if (p === g.count || next !== here) {
            draw(at(from), at(p), here);
            from = p;
          }
        }
      });
    };
    rowTracks.forEach((t, s) => {
      const cells = stripColours(t, colours.row[s] ?? [], read);
      const x = rowStripX(s);
      runs(rowAxis.groups, rowPos, rowOrder, heat.h, cells, (a, b, c) =>
        fillRun(x, x + size, heat.y + a, heat.y + b, c),
      );
    });
    colTracks.forEach((t, s) => {
      const cells = stripColours(t, colours.col[s] ?? [], read);
      const y = colStripY(s);
      runs(colAxis.groups, colPos, colOrder, heat.w, cells, (a, b, c) =>
        fillRun(heat.x + a, heat.x + b, y, y + size, c),
      );
    });
  }

  /** Size the strip canvas to the plot box and draw the strips on it. */
  function paintStrips() {
    const any = nrows > 0 && ncols > 0 && rowTracks.length + colTracks.length;
    if (!any || !width || !height) {
      stripCanvas.style.display = "none";
      stripCanvas.width = 0;
      stripCanvas.height = 0;
      return;
    }
    const ratio = dpr();
    stripCanvas.style.display = "block";
    stripCanvas.style.width = `${width}px`;
    stripCanvas.style.height = `${height}px`;
    stripCanvas.width = Math.max(1, Math.round(width * ratio));
    stripCanvas.height = Math.max(1, Math.round(height * ratio));
    drawStrips(stripCanvas, ratio);
  }

  function labelWidth(s: string, size = sizes.label, style = ""): number {
    return textWidth(s, size, theme.fontFamily, style);
  }
  // The longest label of each label array, measured once per font.
  const longestCache = new WeakMap<string[], { font: string; w: number }>();
  function longest(labels: string[]): number {
    const font = `${sizes.label}px ${theme.fontFamily}`;
    const hit = longestCache.get(labels);
    if (hit && hit.font === font) return hit.w;
    let w = 0;
    for (const l of labels) w = Math.max(w, labelWidth(l));
    longestCache.set(labels, { font, w });
    return w;
  }
  // ---- legend: the colour bar, the groups and the annotations ----
  /** Where the legend goes: "right" for a position it does not know. */
  function legendPosition(): LegendPosition {
    const p = opts.legendPosition;
    return p === "top" || p === "bottom" || p === "none" ? p : "right";
  }

  /**
   * The colours of a numeric annotation's ramp, from its low end (0) to
   * its high end (1), as canvas and SVG styles.
   */
  function annotationRamp(stops: string[]): (t: number) => string {
    const rgb: RGBTriple[] = [];
    for (const c of stops) {
      const b = colourBytes(c, el);
      if (b) rgb.push([b[0], b[1], b[2]]);
    }
    const fn = stopRamp(rgb.length >= 2 ? rgb : rampStops(ANNOTATION_RAMP));
    return (t: number) => {
      const [r, g, b] = fn(t);
      return `rgb(${r}, ${g}, ${b})`;
    };
  }

  /**
   * The entries of the legend, in order: the colour bar of the cells, the
   * groups of each split whose branches take the groups' colours, then
   * an entry per annotation, those of the columns first. Each lays itself
   * out in a room, listing at most `most` levels. Without `groups`, the
   * groups are left out. At the right, the colour bar of the cells is at
   * most `rampLength` px long.
   */
  function legendEntries(groups = true, rampLength = 160): LegendEntryOf[] {
    if (nrows === 0 || ncols === 0) return [];
    const out: LegendEntryOf[] = [];
    const missing = { label: "NA", color: MISSING_COLOR };
    out.push((position, maxWidth, maxHeight) => ({
      id: gradId,
      list: null,
      ramp: layoutRampLegend({
        position,
        color: ramp(rampName()),
        ticks: linearRampTicks(colorLo, colorHi),
        title: opts.legendTitle + (opts.zScore ? " (row z-score)" : ""),
        missing: anyMissing ? missing : null,
        maxWidth,
        maxHeight,
        length: position === "right" ? rampLength : undefined,
        theme,
      }),
    }));
    const groupEntry = (axis: AxisModel, shown: boolean, title: string) => {
      if (axis.groups.length < 2 || !shown || !axis.trees.length) return;
      const colours = categoricalColors(theme.categorical, axis.groups.length);
      const items = axis.groups.map((g, i) => ({
        key: g.name,
        label: g.name,
        color: colours[i] as string,
      }));
      out.push((position, maxWidth, maxHeight, most) => ({
        id: "",
        ramp: null,
        list: layoutLegend({
          items,
          position,
          title,
          max: most,
          maxWidth,
          maxHeight,
          theme,
        }),
      }));
    };
    if (groups) {
      groupEntry(colAxis, opts.showColDendrogram, "column groups");
      groupEntry(rowAxis, opts.showRowDendrogram, "row groups");
    }
    const colours = trackColours();
    const all = [...colours.col, ...colours.row];
    allTracks().forEach((t, k) => {
      const stops = all[k] ?? [];
      if (t.numeric) {
        const scale = numericScale(t, stops);
        const colour = annotationRamp(
          stops.length >= 2 ? stops : ANNOTATION_RAMP,
        );
        out.push((position, maxWidth, maxHeight) => ({
          id: `${gradId}-a${k}`,
          list: null,
          ramp: layoutRampLegend({
            position,
            color: colour,
            ticks: linearRampTicks(scale.lo, scale.hi),
            title: t.name,
            missing: t.missing ? missing : null,
            maxWidth,
            maxHeight,
            length:
              position === "right" ? ANNOTATION_RAMP_H : 2 * ANNOTATION_RAMP_H,
            theme,
          }),
        }));
        return;
      }
      const items = t.levels.map((lv, i) => ({
        key: lv,
        label: lv,
        color: stops[i] ?? MISSING_COLOR,
      }));
      out.push((position, maxWidth, maxHeight, most) => ({
        id: "",
        ramp: null,
        list: layoutLegend({
          items,
          position,
          title: t.name,
          missing: t.missing ? { key: "NA", ...missing } : null,
          max: most,
          maxWidth,
          maxHeight,
          theme,
        }),
      }));
    });
    return out;
  }

  /** Width and height of a laid-out entry; 0 x 0 when it has no room. */
  function entrySize(p: Omit<LegendPart, "x" | "y">): [number, number] {
    const box = p.ramp ?? p.list;
    return box ? [box.width, box.height] : [0, 0];
  }

  /**
   * Place the entries in a gutter right of the heatmap, at most
   * `MAX_COLORBAR_SHARE` of the width: one under the other while they fit
   * the height, then in columns to the right. An entry that only fits a
   * column shortened goes to the next column whole.
   */
  function planRight(
    most: number,
    groups: boolean,
    rampLength: number,
  ): LegendPlan {
    const k = sizes.label / DEFAULT_SIZES.label;
    const cap =
      Math.max(COLORBAR_W, Math.floor(width * MAX_COLORBAR_SHARE)) - LEGEND_GAP;
    const colMax = Math.round(MAX_LEGEND_COLUMN * k);
    const colMin = Math.round(MIN_LEGEND_COLUMN * k);
    const maxH = Math.max(0, height - 2 * EDGE);
    const parts: LegendPart[] = [];
    let x = 0;
    let y = 0;
    let colW = 0;
    let right = 0;
    let dropped = 0;
    for (const entry of legendEntries(groups, rampLength)) {
      let room = Math.min(colMax, cap - x);
      if (room <= 0 || (x > 0 && room < colMin)) {
        dropped += 1;
        continue;
      }
      let part = entry("right", room, maxH - y, most);
      if (y > 0) {
        const whole = entry("right", room, maxH, most);
        if (entrySize(part)[1] < entrySize(whole)[1]) {
          // A new column, when there is room for one.
          x += colW + COLUMN_GAP;
          y = 0;
          colW = 0;
          room = Math.min(colMax, cap - x);
          if (room < colMin) {
            dropped += 1;
            continue;
          }
          part = entry("right", room, maxH, most);
        }
      }
      const [w, h] = entrySize(part);
      if (!w || !h) {
        dropped += 1;
        continue;
      }
      parts.push({ ...part, x, y });
      colW = Math.max(colW, w);
      right = Math.max(right, x + w);
      y += h + BLOCK_GAP;
    }
    return {
      width: parts.length ? Math.ceil(LEGEND_GAP + right + 2) : PAD,
      height: maxH,
      parts,
      dropped,
    };
  }

  /**
   * Place the entries in a band above or below the plot, as wide as the
   * plot box and at most `MAX_BAND_SHARE` of its height: side by side,
   * on as many rows as they need.
   */
  function planBand(
    position: "top" | "bottom",
    most: number,
    groups: boolean,
  ): LegendPlan {
    const maxW = Math.max(0, width - 2 * EDGE);
    const maxH = Math.floor(height * MAX_BAND_SHARE);
    const parts: LegendPart[] = [];
    let x = 0;
    let y = 0;
    let lineH = 0;
    let dropped = 0;
    for (const entry of legendEntries(groups)) {
      let part = entry(position, maxW, maxH - y, most);
      if (x > 0 && x + entrySize(part)[0] > maxW) {
        y += lineH + ROW_GAP;
        x = 0;
        lineH = 0;
        part = entry(position, maxW, maxH - y, most);
      }
      const [w, h] = entrySize(part);
      if (!w || !h || y + h > maxH) {
        dropped += 1;
        continue;
      }
      parts.push({ ...part, x, y });
      x += w + ENTRY_GAP;
      lineH = Math.max(lineH, h);
    }
    return {
      width: maxW,
      height: parts.length ? Math.ceil(y + lineH) : 0,
      parts,
      dropped,
    };
  }

  /**
   * The legend where `legendPosition` puts it. While an entry has no room,
   * the lists of levels are cut to 12, 8, 5 and then 3 lines, each ending
   * with "+N more", so a long list does not push another entry out of the
   * widget. When even that leaves an entry out, the lists of groups go
   * first: their colours show on the branches and their names in the
   * tooltip. Then, at the right, the colour bar of the cells gets shorter.
   */
  function planLegend(): LegendPlan {
    const position = legendPosition();
    const plan = (most: number, groups: boolean, rampLength = 160) =>
      position === "none"
        ? { width: PAD, height: 0, parts: [], dropped: 0 }
        : position === "right"
          ? planRight(most, groups, rampLength)
          : planBand(position, most, groups);
    const fit = (groups: boolean) => {
      let out = plan(Number.POSITIVE_INFINITY, groups);
      for (const most of LEGEND_STEPS) {
        if (!out.dropped) break;
        out = plan(most, groups);
      }
      return out;
    };
    let out = fit(true);
    if (out.dropped) out = fit(false);
    const fewest = LEGEND_STEPS[LEGEND_STEPS.length - 1] as number;
    for (const length of RAMP_STEPS.slice(1)) {
      if (!out.dropped || position !== "right") break;
      out = plan(fewest, false, length);
    }
    return out;
  }

  // ---- layout + overlay ----
  function relayout() {
    const flags = {
      showRowDendrogram: opts.showRowDendrogram,
      showColDendrogram: opts.showColDendrogram,
      hasRowDendro: rowAxis.trees.length > 0,
      hasColDendro: colAxis.trees.length > 0,
      showLabels: true,
    };
    // An axis gets a label gutter only when every k-th of its cells, for k
    // up to MAX_LABEL_EVERY, can be as tall or wide as the label size, so a
    // large matrix measures no label.
    const minCell = sizes.label;
    const rowW =
      opts.showLabels &&
      rowLabels.length === nrows &&
      nrows > 0 &&
      nrows * minCell <= height * MAX_LABEL_EVERY
        ? longest(rowLabels)
        : 0;
    const colH =
      opts.showLabels &&
      colLabels.length === ncols &&
      ncols > 0 &&
      ncols * minCell <= width * MAX_LABEL_EVERY
        ? longest(colLabels)
        : 0;
    // The names of the column strips go in the row-label gutter, and those
    // of the row strips, turned upright, in the column-label band.
    let colNamesW = 0;
    for (const t of colTracks)
      colNamesW = Math.max(colNamesW, labelWidth(t.name));
    let rowNamesH = 0;
    for (const t of rowTracks)
      rowNamesH = Math.max(rowNamesH, labelWidth(t.name));
    const strips = {
      rowW: stripsExtent(rowTracks.length, stripSize()),
      colH: stripsExtent(colTracks.length, stripSize()),
    };
    const rowCounts = rowAxis.groups.map((g) => g.count);
    const colCounts = colAxis.groups.map((g) => g.count);
    // The legend depends on the size of the plot box alone.
    legend = planLegend();
    const position = legendPosition();
    const gutter = position === "right" ? legend.width : PAD;
    const band = { top: 0, bottom: 0 };
    if ((position === "top" || position === "bottom") && legend.height) {
      band[position] = legend.height + BAND_GAP;
    }
    // A layout with the label gutters `rows` and `cols`, whether every
    // gutter it keeps has cells big enough for every k-th label and leaves
    // the heatmap MIN_HEAT px or more, and whether it names every cell of
    // an axis it labels.
    const frame = (rows: boolean, cols: boolean, dendro: number) => {
      const l = computeLayout(
        width,
        height,
        { ...flags, dendro },
        Math.max(rows ? rowW : 0, colNamesW),
        Math.max(cols ? colH : 0, rowNamesH),
        gutter,
        sizes,
        strips,
        band,
      );
      const rowCell = splitPositions(l.heat.h, rowCounts, opts.splitGap).cell;
      const colCell = splitPositions(l.heat.w, colCounts, opts.splitGap).cell;
      const rowStep = labelStep(rowCell, minCell);
      const colStep = labelStep(colCell, minCell);
      const rowsOk = !rows || (rowStep > 0 && l.heat.w >= MIN_HEAT);
      const colsOk = !cols || (colStep > 0 && l.heat.h >= MIN_HEAT);
      const all =
        (rows ? rowStep === 1 : true) && (cols ? colStep === 1 : true);
      return { l, rows, cols, ok: rowsOk && colsOk, all };
    };
    // Both gutters, with the dendrograms smaller step by step down to
    // MIN_DENDRO; else the row gutter alone, or the column gutter alone
    // when it names every column and the rows would show only every k-th
    // name; else none.
    let pick = DENDRO_STEPS.map((d) => frame(rowW > 0, colH > 0, d)).find(
      (f) => f.ok,
    );
    if (!pick) {
      const one = [
        frame(rowW > 0, false, DENDRO),
        frame(false, colH > 0, DENDRO),
      ]
        .filter((f) => f.ok && (f.rows || f.cols))
        .sort((a, b) => Number(b.all) - Number(a.all));
      pick = one[0] ?? frame(false, false, DENDRO);
    }
    layout = pick.l;
    rowLabelsOn = pick.rows;
    colLabelsOn = pick.cols;
    rowPos = splitPositions(layout.heat.h, rowCounts, opts.splitGap);
    colPos = splitPositions(layout.heat.w, colCounts, opts.splitGap);
    svg.setAttribute("width", String(width));
    svg.setAttribute("height", String(height));
    drawCanvas();
    paintStrips();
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

  /** Offset of the middle of row (or column) `p` from the heatmap's edge. */
  function cellMiddle(p: number, axis: AxisModel, pos: SplitPositions) {
    const g = axis.groupOf[p] ?? 0;
    const group = axis.groups[g] as AxisGroup;
    return (pos.starts[g] as number) + (p - group.start + 0.5) * pos.cell;
  }

  function drawOverlay() {
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    if (!width || !height) return;
    if (nrows === 0 || ncols === 0) {
      svg.appendChild(
        text(
          width / 2,
          height / 2,
          "No data",
          theme.muted,
          "middle",
          sizes.label,
        ),
      );
      return;
    }
    const { heat } = layout;

    // A frame around the heatmap. A split has none: its gaps part the
    // blocks.
    if (rowAxis.groups.length === 1 && colAxis.groups.length === 1) {
      svg.appendChild(
        rect(heat.x, heat.y, heat.w, heat.h, "none", theme.axis, 1),
      );
    }

    if (opts.showColDendrogram) renderDendrograms(colAxis, "top");
    if (opts.showRowDendrogram) renderDendrograms(rowAxis, "left");

    if (opts.showLabels) renderLabels();
    renderStripNames();
    renderLegend();
  }

  /**
   * Draw the dendrograms of an axis. `orientation` "top" spans the column
   * band above the heatmap (leaves along x, heights growing upward); "left"
   * spans the row band to the left (leaves along y, heights growing
   * leftward). The trees of a split by labels share one height scale. The
   * branches are grey, and those of a group take its colour: below the cut
   * of a split by a number, and the whole tree of a group otherwise.
   *
   * The branches of one colour are one path, so a tree of thousands of
   * leaves adds a few nodes to the overlay and to the SVG export, not one
   * per branch.
   */
  function renderDendrograms(axis: AxisModel, orientation: "top" | "left") {
    if (!axis.trees.length) return;
    const pos = orientation === "top" ? colPos : rowPos;
    const { heat } = layout;
    let maxH = 0;
    for (const tree of axis.trees) {
      for (const m of tree.d.merges) {
        const h = Number(m.height);
        if (Number.isFinite(h) && h > maxH) maxH = h;
      }
    }
    if (maxH === 0) maxH = 1;
    const groupColours = categoricalColors(
      theme.categorical,
      axis.groups.length,
    );
    const grey = theme.muted;
    const split = axis.groups.length > 1;
    const top = orientation === "top";
    // Leaves along the axis, heights across the band.
    const along = (offset: number) => (top ? heat.x : heat.y) + offset;
    const bandEnd = top ? heat.y - layout.colStripsH - 2 : heat.x - 2;
    const bandStart = top
      ? heat.y - layout.colStripsH - layout.colDendroH
      : heat.x - layout.rowDendroW;
    const bandLen = Math.max(1, bandEnd - bandStart);
    const across = (h: number) =>
      bandEnd - ((Number.isFinite(h) ? h : 0) / maxH) * bandLen;
    // The path data of each colour, in the order the colours first appear.
    const paths = new Map<string, string[]>();
    const draw = (colour: string, d: string) => {
      const list = paths.get(colour);
      if (list) list.push(d);
      else paths.set(colour, [d]);
    };
    // A point as path data, leaves along the axis and heights across it,
    // to a hundredth of a px.
    const pt = (a: number, c: number) =>
      top ? `${px(a)} ${px(c)}` : `${px(c)} ${px(a)}`;
    // A run across the band (a stem) or along it (a join), from the point
    // before. With the leaves along x, a stem runs up and down.
    const stem = (c: number) => (top ? `V${px(c)}` : `H${px(c)}`);
    const join = (a: number) => (top ? `H${px(a)}` : `V${px(a)}`);
    for (const tree of axis.trees) {
      const { d, offset } = tree;
      const total = d.n + d.merges.length;
      const at = new Array<number>(total).fill(0);
      const hgt = new Array<number>(total).fill(0);
      d.order.forEach((leaf, slot) => {
        at[leaf] = along(cellMiddle(offset + slot, axis, pos));
      });
      // The branches of a node: its group's colour, or grey above the cut.
      const colourOf = (id: number): string => {
        if (!split) return grey;
        if (tree.group >= 0) return groupColours[tree.group] ?? grey;
        const g = axis.cut ? (axis.cut.nodeGroup[id] ?? -1) : -1;
        return g >= 0 ? (groupColours[g] ?? grey) : grey;
      };
      for (let k = 0; k < d.merges.length; k += 1) {
        const m = d.merges[k] as Dendrogram["merges"][number];
        const id = d.n + k;
        at[id] = ((at[m.left] as number) + (at[m.right] as number)) / 2;
        hgt[id] = Number(m.height);
        const aL = at[m.left] as number;
        const aR = at[m.right] as number;
        const cTop = across(hgt[id] as number);
        const cL = across(hgt[m.left] as number);
        const cR = across(hgt[m.right] as number);
        const own = colourOf(id);
        const left = colourOf(m.left);
        const right = colourOf(m.right);
        // ⊓ bracket: a stem from each child to the merge, and the join.
        // A stem into a group's top node takes the group's colour. A
        // precomputed merge of a node that is not there has no place: it
        // draws nothing, so the rest of its colour's path still draws.
        if (!Number.isFinite(aL) || !Number.isFinite(aR)) continue;
        if (left === own && right === own) {
          draw(own, `M${pt(aL, cL)}${stem(cTop)}${join(aR)}${stem(cR)}`);
        } else {
          draw(left, `M${pt(aL, cL)}${stem(cTop)}`);
          draw(right, `M${pt(aR, cR)}${stem(cTop)}`);
          draw(own, `M${pt(aL, cTop)}${join(aR)}`);
        }
      }
    }
    for (const [colour, parts] of paths) {
      const path = document.createElementNS(SVG_NS, "path");
      path.setAttribute("d", parts.join(""));
      path.setAttribute("fill", "none");
      path.setAttribute("stroke", colour);
      path.setAttribute("stroke-width", "1");
      path.setAttribute("shape-rendering", "crispEdges");
      svg.appendChild(path);
    }
  }

  function renderLabels() {
    const { heat } = layout;
    const size = sizes.label;
    // Column labels below the heatmap (rotated), when the layout made room:
    // every k-th one, counted from the first column drawn, when the columns
    // are narrower than the text.
    const colEvery = labelStep(colPos.cell, size);
    if (colLabelsOn && colLabels.length === ncols && colEvery > 0) {
      for (let cx = 0; cx < ncols; cx += colEvery) {
        const label = fitLabel(
          colLabels[colOrder[cx] as number] ?? "",
          layout.labelH - 8,
        );
        // Turned upright, a label's letters stand left of its baseline; the
        // baseline moves right by a third of the text size, so the letters
        // sit centred on the column.
        const x = heat.x + cellMiddle(cx, colAxis, colPos) + 0.35 * size;
        const y = heat.y + heat.h + 6;
        const t = text(x, y, label, theme.foreground, "end", size);
        t.setAttribute("transform", `rotate(-90 ${x} ${y})`);
        svg.appendChild(t);
      }
    }
    // Row labels to the right of the heatmap and its strips, every k-th one
    // when the rows are shorter than the text.
    const rowEvery = labelStep(rowPos.cell, size);
    if (rowLabelsOn && rowLabels.length === nrows && rowEvery > 0) {
      for (let ry = 0; ry < nrows; ry += rowEvery) {
        const label = fitLabel(
          rowLabels[rowOrder[ry] as number] ?? "",
          layout.labelW - 8,
        );
        const x = heat.x + heat.w + layout.rowStripsW + 6;
        const y = heat.y + cellMiddle(ry, rowAxis, rowPos) + 0.35 * size;
        svg.appendChild(text(x, y, label, theme.foreground, "start", size));
      }
    }
  }

  /**
   * The name of each annotation strip: under a row strip, turned upright,
   * and right of a column strip, where the row labels go.
   */
  function renderStripNames() {
    const { heat } = layout;
    const size = sizes.label;
    const half = stripSize() / 2;
    rowTracks.forEach((t, s) => {
      const x = rowStripX(s) + half + 0.35 * size;
      const y = heat.y + heat.h + 6;
      const label = fitLabel(t.name, layout.labelH - 8);
      const node = text(x, y, label, theme.foreground, "end", size);
      node.setAttribute("transform", `rotate(-90 ${x} ${y})`);
      svg.appendChild(node);
    });
    colTracks.forEach((t, s) => {
      const x = heat.x + heat.w + layout.rowStripsW + 6;
      const y = colStripY(s) + half + 0.35 * size;
      const label = fitLabel(t.name, layout.labelW - 8);
      svg.appendChild(text(x, y, label, theme.foreground, "start", size));
    });
  }

  /** A label cut with an ellipsis to fit `maxW` px at `size` px. */
  function fitLabel(label: string, maxW: number, size = sizes.label): string {
    if (labelWidth(label, size) <= maxW) return label;
    let lo = 0;
    let hi = label.length;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (labelWidth(`${label.slice(0, mid)}\u2026`, size) <= maxW) lo = mid;
      else hi = mid - 1;
    }
    return lo > 0 ? `${label.slice(0, lo)}\u2026` : "";
  }

  /** The legend, where planLegend placed it. */
  function renderLegend() {
    const position = legendPosition();
    if (position === "none" || !legend.parts.length) return;
    const x0 = position === "right" ? layout.colorbarX - 4 + LEGEND_GAP : EDGE;
    const y0 = position === "bottom" ? height - legend.height : EDGE;
    for (const p of legend.parts) {
      const at = { x: x0 + p.x, y: y0 + p.y };
      if (p.ramp) drawRampLegend(svg, p.ramp, { ...at, id: p.id });
      else if (p.list) drawLegend(svg, p.list, at);
    }
  }

  // ---- pointer / tooltip ----
  /** A strip's value for row (or column) `i` of the matrix, as text. */
  function trackValue(t: AnnotationTrack, i: number): string {
    if (t.numeric) return formatValue(t.values[i] as number);
    const code = t.codes[i] as number;
    return code >= 0 ? (t.levels[code] ?? "NA") : "NA";
  }
  /** The tooltip lines of a row's (or column's) group and strips. */
  function aboutLines(
    which: "row" | "column",
    axis: AxisModel,
    tracks: AnnotationTrack[],
    p: number,
    src: number,
  ): string {
    let html = "";
    if (axis.groups.length > 1) {
      const g = axis.groups[axis.groupOf[p] ?? 0];
      html += `<br/>${which} group: ${escapeHtml(g?.name ?? "")}`;
    }
    for (const t of tracks) {
      html += `<br/>${escapeHtml(t.name)}: ${escapeHtml(trackValue(t, src))}`;
    }
    return html;
  }

  const lastPointer = { x: 0, y: 0 };
  const onMove = (e: MouseEvent) => {
    lastPointer.x = e.clientX;
    lastPointer.y = e.clientY;
    if (nrows === 0 || ncols === 0) return;
    const { x: px, y: py } = plot.pointer(e.clientX, e.clientY);
    const { heat } = layout;
    const inRows = py >= heat.y && py <= heat.y + heat.h;
    const inCols = px >= heat.x && px <= heat.x + heat.w;
    const ry = inRows ? positionAt(py - heat.y, rowPos, rowAxis.groups) : -1;
    const cx = inCols ? positionAt(px - heat.x, colPos, colAxis.groups) : -1;
    // A missing label names the cell by its row or column number in the
    // data, counted from 1.
    const rowName = (src: number) => rowLabels[src] || `row ${src + 1}`;
    const colName = (src: number) => colLabels[src] || `col ${src + 1}`;
    if (ry >= 0 && cx >= 0) {
      const srcRow = rowOrder[ry] as number;
      const srcCol = colOrder[cx] as number;
      const v = cellAt(display, ncols, srcRow, srcCol);
      tooltip.show(
        `<b>${escapeHtml(rowName(srcRow))}</b> × <b>${escapeHtml(colName(srcCol))}</b><br/>${
          opts.zScore ? "z" : "value"
        }: ${formatValue(v)}${aboutLines("row", rowAxis, rowTracks, ry, srcRow)}${aboutLines("column", colAxis, colTracks, cx, srcCol)}`,
        e.clientX,
        e.clientY,
      );
      return;
    }
    // A strip cell: the row or column it belongs to, and the value.
    const size = stripSize();
    const stripAt = (offset: number, count: number) => {
      if (offset < STRIP_PAD) return -1;
      const s = Math.floor((offset - STRIP_PAD) / (size + STRIP_GAP));
      const inside = offset - STRIP_PAD - s * (size + STRIP_GAP) <= size;
      return s >= 0 && s < count && inside ? s : -1;
    };
    const rs = ry >= 0 ? stripAt(px - heat.x - heat.w, rowTracks.length) : -1;
    if (rs >= 0) {
      const t = rowTracks[rs] as AnnotationTrack;
      const src = rowOrder[ry] as number;
      tooltip.show(
        `<b>${escapeHtml(rowName(src))}</b>${aboutLines("row", rowAxis, [t], ry, src)}`,
        e.clientX,
        e.clientY,
      );
      return;
    }
    // Column strips count up from the heatmap: the last is nearest it.
    const up = cx >= 0 ? stripAt(heat.y - py, colTracks.length) : -1;
    const cs = up >= 0 ? colTracks.length - 1 - up : -1;
    if (cs >= 0) {
      const t = colTracks[cs] as AnnotationTrack;
      const src = colOrder[cx] as number;
      tooltip.show(
        `<b>${escapeHtml(colName(src))}</b>${aboutLines("column", colAxis, [t], cx, src)}`,
        e.clientX,
        e.clientY,
      );
      return;
    }
    tooltip.hide();
  };
  const onLeave = () => tooltip.hide();
  el.addEventListener("mousemove", onMove);
  el.addEventListener("mouseleave", onLeave);

  // ---- SVG element helpers ----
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

  function doResize(w: number, h: number) {
    fitBox(w, h);
    relayout();
  }

  // Initial sizing.
  {
    const m = measure(el);
    fitBox(m.width, m.height);
    if (data.columns.values) applyData();
    else relayout();
  }

  const instance: ClustermapInstance = {
    setData(next) {
      data = next;
      applyData();
    },
    setOptions(next) {
      const prev = opts;
      opts = mergeOptions(opts, next);
      theme = resolveTheme(opts.theme);
      sizes = textSizes(theme);
      fitBox();
      // R and Python send every option on each update, so compare values:
      // clustering again costs seconds on a large matrix.
      const recluster =
        opts.metric !== prev.metric ||
        opts.linkage !== prev.linkage ||
        opts.zScore !== prev.zScore ||
        opts.clusterRows !== prev.clusterRows ||
        opts.clusterCols !== prev.clusterCols ||
        JSON.stringify(opts.rowSplit) !== JSON.stringify(prev.rowSplit) ||
        JSON.stringify(opts.colSplit) !== JSON.stringify(prev.colSplit);
      if (recluster) applyData();
      else {
        // The strips are read again only when they change, so a new padding
        // alone, as the titles set it, costs what a resize does.
        if (
          opts.rowAnnotations !== prev.rowAnnotations ||
          opts.colAnnotations !== prev.colAnnotations
        ) {
          readTracks();
        }
        if (
          opts.colormap !== prev.colormap ||
          opts.vmin !== prev.vmin ||
          opts.vmax !== prev.vmax ||
          opts.center !== prev.center
        ) {
          // A new ramp or colour range changes the colours and the domain,
          // not the order.
          computeColorDomain();
          paintCells();
        }
        relayout();
      }
    },
    resize(w, h) {
      doResize(w, h);
    },
    leafOrder() {
      if (!nrows || !ncols) return null;
      return { rows: rowOrder.slice(), columns: colOrder.slice() };
    },
    plotArea() {
      const { x, y, w, h } = layout.heat;
      return {
        left: plot.padding.left + x,
        top: plot.padding.top + y,
        width: w,
        height: h,
      };
    },
    exportSVG() {
      // Composite: rasterized heatmap and strips as <image>s, vector overlay
      // on top.
      const out = svg.cloneNode(true) as SVGSVGElement;
      const image = (
        source: HTMLCanvasElement,
        x: number,
        y: number,
        w: number,
        h: number,
      ) => {
        const img = document.createElementNS(SVG_NS, "image");
        img.setAttribute("x", String(x));
        img.setAttribute("y", String(y));
        img.setAttribute("width", String(w));
        img.setAttribute("height", String(h));
        img.setAttribute("preserveAspectRatio", "none");
        img.setAttribute("href", source.toDataURL("image/png"));
        img.setAttribute("image-rendering", "pixelated");
        return img;
      };
      if (nrows > 0 && ncols > 0) {
        if (stripCanvas.style.display !== "none") {
          out.insertBefore(
            image(stripCanvas, 0, 0, width, height),
            out.firstChild,
          );
        }
        const { x, y, w, h } = layout.heat;
        out.insertBefore(image(canvas, x, y, w, h), out.firstChild);
      }
      return serializeSVG(
        padSVG(out, width, height, plot.padding, theme.background, el),
      );
    },
    async exportPNG(scale = 2) {
      // The cells come from one pixel per cell, or per pooled block when
      // the image has fewer pixels than cells, so they stay sharp at any
      // scale; the strips are drawn again at that scale, and the
      // dendrograms, labels and colour bar go over.
      const { x, y, w, h } = layout.heat;
      const k = dpr() * scale;
      const layers: PNGLayer[] = [];
      if (nrows > 0 && ncols > 0) {
        const rowsAt = groupPixels(rowPos, rowAxis.groups, h, k);
        const colsAt = groupPixels(colPos, colAxis.groups, w, k);
        const src = cellImage(rowsAt.px, colsAt.px);
        rowAxis.groups.forEach((_, i) => {
          colAxis.groups.forEach((_, j) => {
            const dw = colsAt.px[j] as number;
            const dh = rowsAt.px[i] as number;
            if (dw <= 0 || dh <= 0) return;
            layers.push({
              canvas: src.canvas,
              source: {
                x: src.colOff[j] as number,
                y: src.rowOff[i] as number,
                width: src.colN[j] as number,
                height: src.rowN[i] as number,
              },
              x: x + (colsAt.at[j] as number) / k,
              y: y + (rowsAt.at[i] as number) / k,
              width: dw / k,
              height: dh / k,
            });
          });
        });
        if (rowTracks.length + colTracks.length) {
          const strips = document.createElement("canvas");
          strips.width = Math.max(1, Math.round(width * k));
          strips.height = Math.max(1, Math.round(height * k));
          drawStrips(strips, k);
          layers.push({ canvas: strips, x: 0, y: 0, width, height });
        }
      }
      return compositePNG({
        width,
        height,
        scale,
        padding: plot.padding,
        background: theme.background,
        element: el,
        layers,
        overlay: svg,
      });
    },
    destroy() {
      releaseContainer(el);
      el.removeEventListener("mousemove", onMove);
      el.removeEventListener("mouseleave", onLeave);
      tooltip.destroy();
      plot.remove();
    },
  };

  return guardDestroy(instance);
};

// The plot, with the title, the subtitle and the caption of
// TitleOptions drawn around it.
export const createClustermap = withTitles(createUntitled);

// ---- small utilities ----
/** A dendrogram drawn along an axis, from drawn position `offset`. */
interface AxisTree {
  d: Dendrogram;
  offset: number;
  /** The group whose tree it is, for a split by labels; else -1. */
  group: number;
}
/** One axis's leaf order and dendrograms, with the inputs that made them. */
interface AxisCache {
  key: string;
  order: number[];
  trees: AxisTree[];
  /** The groups of a split by labels, or null. */
  groups: AxisGroup[] | null;
}
/** An axis as drawn: its order, groups, trees and the cut of a split by k. */
interface AxisModel {
  order: number[];
  groups: AxisGroup[];
  /** The group of each drawn position. */
  groupOf: Int32Array;
  trees: AxisTree[];
  cut: DendrogramCut | null;
}
/** The cells as an image, with the run of each group in it. */
interface GroupedImage {
  canvas: HTMLCanvasElement;
  rowOff: number[];
  rowN: number[];
  colOff: number[];
  colN: number[];
}
/** A legend entry laid out in a room, before it is placed. */
type LegendEntryOf = (
  position: LegendPosition,
  maxWidth: number,
  maxHeight: number,
  most: number,
) => Omit<LegendPart, "x" | "y">;
/** An entry of the legend, placed, in px from the legend's top left corner. */
interface LegendPart {
  /** A colour bar, or null. */
  ramp: RampLegendBox | null;
  /** A list of categories, or null. */
  list: LegendBox | null;
  /** The id of a colour bar's gradient. */
  id: string;
  x: number;
  y: number;
}
/** The legend, placed. */
interface LegendPlan {
  /** Width of the gutter of a legend at the right, or of a band. */
  width: number;
  /** Height of a band above or below the plot. */
  height: number;
  parts: LegendPart[];
  /** Entries left out: the widget had no room for them. */
  dropped: number;
}

/** An axis of `n` with no group, tree or cut. */
function emptyAxis(n: number): AxisModel {
  return {
    order: identityOrder(n),
    groups: [{ start: 0, count: n, name: "" }],
    groupOf: new Int32Array(n),
    trees: [],
    cut: null,
  };
}

/**
 * The axis as drawn from its order and trees: the groups of a split by
 * labels, or of a cut into `split` groups when it is a number and the axis
 * has a dendrogram, or one group.
 */
function axisModel(cache: AxisCache, n: number, split: unknown): AxisModel {
  let groups = cache.groups;
  let cut: DendrogramCut | null = null;
  const tree = cache.trees[0];
  if (
    !groups &&
    typeof split === "number" &&
    cache.trees.length === 1 &&
    tree &&
    tree.group < 0
  ) {
    cut = cutDendrogram(tree.d, split);
    groups = cut?.groups ?? null;
  }
  if (!groups || !groups.length) groups = [{ start: 0, count: n, name: "" }];
  const groupOf = new Int32Array(n);
  groups.forEach((g, i) => {
    groupOf.fill(i, g.start, g.start + g.count);
  });
  return { order: cache.order, groups, groupOf, trees: cache.trees, cut };
}

/**
 * Blocks over every drawn row (or column) of an axis: each group's rows
 * spread evenly over its `out` blocks, the groups one after another. Also
 * the first block of each group.
 */
function groupBlocks(
  groups: AxisGroup[],
  out: number[],
  n: number,
): { blocks: { count: number; index: Int32Array }; offsets: number[] } {
  const index = new Int32Array(n);
  const offsets: number[] = [];
  let at = 0;
  groups.forEach((g, i) => {
    const count = out[i] as number;
    const local = evenBlocks(g.count, count);
    for (let r = 0; r < g.count; r += 1) {
      index[g.start + r] = at + (local.index[r] as number);
    }
    offsets.push(at);
    at += count;
  });
  return { blocks: { count: at, index }, offsets };
}

/** A coordinate in path data, to a hundredth of a px. */
function px(v: number): string {
  return String(Math.round(v * 100) / 100);
}

/** Hex colours as red, green and blue. */
function rampStops(hex: string[]): RGBTriple[] {
  return hex.map((h) => [
    Number.parseInt(h.slice(1, 3), 16),
    Number.parseInt(h.slice(3, 5), 16),
    Number.parseInt(h.slice(5, 7), 16),
  ]);
}

/** Whether two value arrays hold the same numbers (NaN equal to NaN). */
function sameValues(a: Float32Array, b: Float32Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    const x = a[i] as number;
    const y = b[i] as number;
    if (x !== y && !(Number.isNaN(x) && Number.isNaN(y))) return false;
  }
  return true;
}
/** Copy to a Float32Array, reading null (R's NA) as NaN, not 0. */
function toFloat32(src: ArrayLike<number | null>, n: number): Float32Array {
  if (src instanceof Float32Array && src.length === n) return src;
  const out = new Float32Array(n);
  for (let i = 0; i < n; i += 1) {
    const v = src[i];
    out[i] = v == null ? Number.NaN : v;
  }
  return out;
}
/** A number option, or null when it is missing or not finite. */
function finiteOrNull(v: number | null | undefined): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}
function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
function mergeOptions(
  base: ClustermapOptions,
  next?: Partial<ClustermapOptions>,
): ClustermapOptions {
  if (!next) return { ...base };
  return {
    ...base,
    ...next,
    theme: { ...base.theme, ...(next.theme ?? {}) },
  };
}
