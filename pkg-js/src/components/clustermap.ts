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
 * Clustering (agglomerative, with ml-hclust) takes at least O(n^2), so only
 * axes with <= MAX_CLUSTER_N leaves are clustered automatically. For a larger
 * matrix, pass a precomputed leaf order or dendrogram in `meta.rowLinkage` and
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
  fitDomainTicks,
  formatTicks,
  formatValue,
  createTooltip,
  createPlotBox,
  type Tooltip,
  measure,
  releaseContainer,
  dpr,
  serializeSVG,
  padSVG,
  compositePNG,
} from "../core/index.js";
import { type TitleOptions, withTitles } from "../core/titles.js";
import {
  type Dendrogram,
  type Linkage,
  type Metric,
  MAX_CLUSTER_N,
  cellAt,
  clusterVectors,
  identityOrder,
  normalizePrecomputed,
  toColVectors,
  toRowVectors,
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
   * sizes cubed add up to at most 1.25 times 1000 cubed: the time to
   * cluster grows with the cube of the rows, so together the groups take
   * about as long as 1000 rows clustered at once, and eight groups of 500
   * rows cost as much as one of 1000. A group past that, or of more than
   * 1000 rows, keeps its order and has no dendrogram. With a precomputed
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
const MAX_ROW_LABEL = 140; // widest the row-label gutter gets, in px
const MAX_COL_LABEL = 120; // tallest the column-label band gets, in px
const COLORBAR_W = 78; // px on the right for the colour bar, at the least
const MAX_LABEL_SHARE = 0.3; // a label gutter takes at most this share
const MAX_COLORBAR_SHARE = 0.45; // and the colour bar gutter this one
const MIN_HEAT = 60; // a label gutter stays only if the heatmap keeps this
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
const MISSING_RGB: [number, number, number] = [0xcc, 0xcc, 0xcc];
const MISSING_COLOR = "#CCCCCC";
/** Space between two annotation strips, in px. */
const STRIP_GAP = 2;
/** Space between the heatmap and its annotation strips, in px. */
const STRIP_PAD = 4;
/** Space between two legend entries of annotations, in px. */
const BLOCK_GAP = 10;
/** Space between two columns of the legend, in px. */
const COLUMN_GAP = 14;
/** The ramp of a numeric annotation without colours: light to dark purple. */
const ANNOTATION_RAMP = ["#EFEDF5", "#9E9AC8", "#54278F"];
/**
 * The lines a list of levels in the legend is cut to, one step after the
 * other, while an entry has no room (see fitLegend).
 */
const LEGEND_STEPS = [12, 8, 5, 3];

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
 * Frame the heatmap. The row and column label gutters take the width of the
 * longest label (0 when no label is drawn), the dendrogram bands are 60 px,
 * and the colour bar sits in its own gutter on the right, so the heatmap
 * keeps the height. The caps on the label gutters scale with the label size
 * in `sizes`. Row annotation strips sit between the heatmap and the row
 * labels, and column annotation strips between the column dendrogram and
 * the heatmap.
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
): Layout {
  const k = sizes.label / DEFAULT_SIZES.label;
  const rowDendroW = opts.showRowDendrogram && opts.hasRowDendro ? DENDRO : 0;
  const colDendroH = opts.showColDendrogram && opts.hasColDendro ? DENDRO : 0;
  const labelW =
    opts.showLabels && rowLabelW > 0
      ? Math.max(
          PAD,
          Math.min(
            Math.round(MAX_ROW_LABEL * k),
            Math.floor(width * MAX_LABEL_SHARE),
            Math.ceil(rowLabelW) + 10,
          ),
        )
      : PAD;
  const labelH =
    opts.showLabels && colLabelH > 0
      ? Math.max(
          PAD,
          Math.min(
            Math.round(MAX_COL_LABEL * k),
            Math.floor(height * MAX_LABEL_SHARE),
            Math.ceil(colLabelH) + 10,
          ),
        )
      : PAD;
  const rowStripsW = Math.max(0, strips.rowW);
  const colStripsH = Math.max(0, strips.colH);
  const x = EDGE + rowDendroW;
  const y = EDGE + colDendroH + colStripsH;
  const w = Math.max(1, width - x - rowStripsW - labelW - colorbarW);
  const h = Math.max(1, height - y - labelH);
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
  let legend: LegendPlan = { width: COLORBAR_W, blocks: [], dropped: 0 };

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
      () => toRowVectors(display, nrows, ncols),
      opts.clusterRows,
      meta.rowLinkage,
      splitLabels(opts.rowSplit, nrows),
      rowCache,
    );
    colCache = orderAxis(
      ncols,
      () => toColVectors(display, nrows, ncols),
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
   * split is ordered on its own.
   */
  function orderAxis(
    n: number,
    vectors: () => number[][],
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
      const res = pre
        ? pre
        : cluster && n <= MAX_CLUSTER_N && n >= 2
          ? clusterVectors(vectors(), opts.metric, opts.linkage)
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
    let all: number[][] | null = null;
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
        if (!all) all = vectors();
        const vs = all;
        const res = clusterVectors(
          m.map((i) => vs[i] as number[]),
          opts.metric,
          opts.linkage,
        );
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
  /**
   * Room under the colour bar: the lower half of the label centred on its
   * bottom end, and, when the matrix has missing cells, the NA swatch,
   * which starts 0.6 of a label and 8 px under the bar and whose label
   * ends 5 px and 0.61 of a label under its top (see renderColorbar).
   */
  function colorbarUnder(): number {
    const size = sizes.label;
    if (!anyMissing) return Math.ceil(0.6 * size) + 2;
    return (
      Math.round(0.6 * size) + 8 + Math.ceil(Math.max(10, 5 + 0.61 * size)) + 2
    );
  }
  /**
   * Top and height of the colour bar beside the heatmap of `l`. The bar
   * starts low enough for half of the label centred on its top. It is at
   * most 160 px tall and ends inside the heatmap's height, with what goes
   * under it; it is at least three labels tall when the widget has the
   * room, and never runs past the bottom of the widget.
   */
  function colorbarBox(l: Layout = layout): { y0: number; barH: number } {
    const size = sizes.label;
    const y0 = Math.max(l.heat.y + 4, Math.ceil(0.5 * size) + 1);
    const under = colorbarUnder();
    const fits = Math.min(160, l.heat.y + l.heat.h - y0 - under);
    return {
      y0,
      barH: Math.max(
        1,
        Math.min(height - y0 - under, Math.max(40, 3 * size, fits)),
      ),
    };
  }
  /**
   * Room for the colour bar's tick labels in its gutter at the largest
   * share of the widget (see colorbarWidth): all of the gutter but its
   * 27 px of bar and gaps and the title column.
   */
  function colorbarLabelRoom(): number {
    const cap = Math.max(COLORBAR_W, Math.floor(width * MAX_COLORBAR_SHARE));
    return cap - 27 - 1.4 * sizes.axisTitle;
  }
  /**
   * The colour bar's ticks for a bar `barH` tall: round values inside the
   * colour range, as many as the bar holds a line and a half of text from
   * each other, labelled in one unit. When those labels are wider than the
   * gutter can hold, a coarser step takes their place, with fewer and
   * shorter labels, such as "123457" for "123457.5". The labels are cut
   * only when even those of the coarsest step do not fit.
   */
  function colorbarTicks(barH: number): {
    ticks: number[];
    labels: string[];
    flat: boolean;
  } {
    const room = colorbarLabelRoom();
    let best = { ticks: [] as number[], labels: [] as string[], step: 0 };
    for (let maxCount = 4; maxCount >= 1; maxCount -= 1) {
      const { ticks, step } = fitDomainTicks(colorLo, colorHi, barH, {
        maxCount,
        minGapPx: 1.6 * sizes.label,
        endGapPx: sizes.label + 2,
      });
      const labels = formatTicks(ticks, step);
      best = { ticks, labels, step };
      if (labels.every((s) => labelWidth(s) <= room)) break;
    }
    return {
      ticks: best.ticks,
      labels: best.labels,
      // A flat range has one tick and no step.
      flat: !(best.step > 0),
    };
  }
  /**
   * Width of the widest tick label of a colour bar `barH` tall, or of its
   * NA key.
   */
  function colorbarTickWidth(barH: number): number {
    let w = anyMissing ? labelWidth("NA") : 0;
    for (const t of colorbarTicks(barH).labels) w = Math.max(w, labelWidth(t));
    return w;
  }
  /**
   * Width of the gutter for a colour bar `barH` tall: 4 px, the 12 px bar,
   * 5 px, the tick labels, 4 px, then the title turned upright, whose
   * letters stand 1.1 times its size left of its baseline and 0.3 times
   * right of it. It takes at most a share of the widget, so the heatmap
   * keeps the rest; longer tick labels are cut to fit.
   */
  function colorbarWidth(barH: number): number {
    const need =
      4 + 12 + 5 + colorbarTickWidth(barH) + 4 + 1.4 * sizes.axisTitle;
    return Math.min(
      Math.max(COLORBAR_W, Math.floor(width * MAX_COLORBAR_SHARE)),
      Math.max(COLORBAR_W, Math.ceil(need + 2)),
    );
  }
  /**
   * The colour bar's title as drawn: the text, cut to the widget height,
   * its length, and the middle of its run up beside the bar, kept inside
   * the widget.
   */
  function colorbarTitle(box: { y0: number; barH: number }): {
    label: string;
    length: number;
    middle: number;
  } {
    const axisTitle = sizes.axisTitle;
    const label = fitLabel(
      opts.legendTitle + (opts.zScore ? " (row z-score)" : ""),
      height - 8,
      axisTitle,
    );
    const length = labelWidth(label, axisTitle);
    const middle = Math.min(
      Math.max(box.y0 + box.barH / 2, 4 + length / 2),
      height - 4 - length / 2,
    );
    return { label, length, middle };
  }

  // ---- legend of the annotations ----
  /** Height of one line of the annotation legend. */
  function legendLine(): number {
    return Math.ceil(1.45 * sizes.label);
  }
  /** Height of the ramp of a numeric annotation in the legend. */
  function legendRampH(): number {
    return Math.max(40, 3 * legendLine());
  }
  /**
   * Place the legend entries of the annotations in the right-hand gutter of
   * `l`: below the colour bar while they fit, then in columns to its right.
   * Each entry is the variable's name over its levels and colours, or over
   * a small colour bar for numbers. A list of levels longer than `most`
   * lines, or too tall for a column, keeps the levels that fit and ends
   * with "+N more"; entries past the largest share of the widget are left
   * out, and counted. The width covers the colour bar's gutter and every
   * column.
   */
  function legendPlan(l: Layout, most = Number.POSITIVE_INFINITY): LegendPlan {
    const box = colorbarBox(l);
    const cbW = colorbarWidth(box.barH);
    const tracks = allTracks();
    if (!tracks.length || nrows === 0 || ncols === 0) {
      return { width: cbW, blocks: [], dropped: 0 };
    }
    const colours = trackColours();
    const all = [...colours.col, ...colours.row];
    const size = sizes.label;
    const lh = legendLine();
    const swatch = Math.round(0.9 * size);
    const cap = Math.max(COLORBAR_W, Math.floor(width * MAX_COLORBAR_SHARE));
    const title = colorbarTitle(box);
    const top = Math.max(2, box.y0 - Math.ceil(0.5 * size));
    const bottom = height - 2;
    const blocks: LegendBlock[] = [];
    // Offsets from the colour bar's left edge, which is 4 px into the
    // gutter. The colour bar's column ends at its title.
    let x = 0;
    let colW = Math.min(
      cbW - 4,
      Math.ceil(
        12 + 5 + colorbarTickWidth(box.barH) + 4 + 1.4 * sizes.axisTitle,
      ),
    );
    let right = cbW;
    let y =
      Math.max(
        box.y0 + box.barH + colorbarUnder(),
        title.middle + title.length / 2,
      ) + BLOCK_GAP;
    let used = false;
    let dropped = 0;
    tracks.forEach((t, k) => {
      const colourList = all[k] ?? [];
      let items: LegendItem[] = [];
      // Every level of a strip of categories, and NA.
      let full: LegendItem[] = [];
      let ramp: LegendBlock["ramp"] = null;
      let bodyH: number;
      let w = labelWidth(t.name, size, "600");
      if (t.numeric) {
        const scale = numericScale(t, colourList);
        const fit = fitDomainTicks(scale.lo, scale.hi, legendRampH(), {
          maxCount: 3,
          minGapPx: 1.4 * size,
          endGapPx: size + 2,
        });
        const labels = formatTicks(fit.ticks, fit.step);
        ramp = { lo: scale.lo, hi: scale.hi, ticks: fit.ticks, labels };
        let tw = 0;
        for (const s of labels) tw = Math.max(tw, labelWidth(s));
        w = Math.max(w, 10 + 5 + tw);
        bodyH = legendRampH() + Math.ceil(0.6 * size);
        if (t.missing) {
          items = [{ label: "NA", color: MISSING_COLOR }];
          bodyH += lh;
        }
      } else {
        full = t.levels.map((lv, i) => ({
          label: lv,
          color: colourList[i] ?? MISSING_COLOR,
        }));
        if (t.missing) full.push({ label: "NA", color: MISSING_COLOR });
        items = shortList(full, most);
        bodyH = items.length * lh;
      }
      for (const it of items) {
        w = Math.max(w, swatch + 5 + labelWidth(it.label));
      }
      let h = lh + bodyH;
      // A new column when this one has entries, or is the colour bar's,
      // and the entry does not fit under them.
      if (y + h > bottom && (used || x === 0)) {
        x += colW + COLUMN_GAP;
        colW = 0;
        y = top;
        used = false;
      }
      if (4 + x >= cap) {
        dropped += 1;
        return;
      }
      // Too tall for a whole column: keep the levels that fit.
      if (y + h > bottom && !t.numeric) {
        const fit = Math.max(1, Math.floor((bottom - y - lh) / lh));
        if (fit < items.length) {
          items = shortList(full, fit);
          h = lh + items.length * lh;
        }
      }
      const room = Math.max(0, cap - 4 - x);
      w = Math.min(w, room);
      blocks.push({ name: t.name, x, y, w, items, ramp, colours: colourList });
      colW = Math.max(colW, w);
      right = Math.max(right, Math.ceil(4 + x + w + 2));
      y += h + BLOCK_GAP;
      used = true;
    });
    return { width: Math.min(cap, right), blocks, dropped };
  }

  /**
   * The legend for `l`. While an entry has no room, the lists of levels are
   * cut to 12, 8, 5 and then 3 lines, each ending with "+N more", so a
   * long list does not push the legend of another strip out of the widget.
   */
  function fitLegend(l: Layout): LegendPlan {
    let plan = legendPlan(l);
    for (const most of LEGEND_STEPS) {
      if (!plan.dropped) break;
      plan = legendPlan(l, most);
    }
    return plan;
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
    // Take the first layout in which every gutter it keeps has cells big
    // enough for every k-th label and leaves the heatmap MIN_HEAT px or
    // more: both gutters, then the row gutter alone, the column gutter
    // alone, none.
    const tries: [boolean, boolean][] = [
      [rowW > 0, colH > 0],
      [rowW > 0, false],
      [false, colH > 0],
      [false, false],
    ];
    for (const [rows, cols] of tries) {
      const frame = (cbW: number) =>
        computeLayout(
          width,
          height,
          flags,
          Math.max(rows ? rowW : 0, colNamesW),
          Math.max(cols ? colH : 0, rowNamesH),
          cbW,
          sizes,
          strips,
        );
      // The heatmap's height, and so the colour bar's ticks and the
      // legend, does not depend on the width of the right-hand gutter.
      const plan = fitLegend(frame(COLORBAR_W));
      const l = frame(plan.width);
      const rowCell = splitPositions(l.heat.h, rowCounts, opts.splitGap).cell;
      const colCell = splitPositions(l.heat.w, colCounts, opts.splitGap).cell;
      const rowsOk =
        !rows || (labelStep(rowCell, minCell) > 0 && l.heat.w >= MIN_HEAT);
      const colsOk =
        !cols || (labelStep(colCell, minCell) > 0 && l.heat.h >= MIN_HEAT);
      if ((rowsOk && colsOk) || (!rows && !cols)) {
        layout = l;
        legend = plan;
        rowLabelsOn = rows;
        colLabelsOn = cols;
        break;
      }
    }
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
    renderColorbar();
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
    const bandLen = Math.max(1, bandEnd - EDGE);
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

  /** A vertical gradient through `colours`, low at the bottom, in `defs`. */
  function gradient(id: string, colours: (t: number) => string): SVGElement {
    const grad = document.createElementNS(SVG_NS, "linearGradient");
    grad.setAttribute("id", id);
    // Bottom is low, top is high.
    grad.setAttribute("x1", "0");
    grad.setAttribute("y1", "1");
    grad.setAttribute("x2", "0");
    grad.setAttribute("y2", "0");
    const STOPS = 24;
    for (let i = 0; i <= STOPS; i += 1) {
      const t = i / STOPS;
      const s = document.createElementNS(SVG_NS, "stop");
      s.setAttribute("offset", `${(t * 100).toFixed(1)}%`);
      s.setAttribute("stop-color", colours(t));
      grad.appendChild(s);
    }
    return grad;
  }

  function renderColorbar() {
    // A vertical bar in the right-hand gutter, high values at the top, with
    // the legend title running up beside it.
    const { label: size, axisTitle } = sizes;
    const barW = 12;
    const x0 = layout.colorbarX;
    const box = colorbarBox();
    const { y0, barH } = box;

    // Build a gradient from evenly-sampled stops (viridis/rdbu ramp).
    const defs = document.createElementNS(SVG_NS, "defs");
    defs.appendChild(gradient(gradId, ramp(rampName())));
    svg.appendChild(defs);

    svg.appendChild(
      rect(x0, y0, barW, barH, `url(#${gradId})`, theme.axis, 0.75),
    );
    // Round values inside the colour range, each centred on its place
    // along the bar, by a short tick. The top of the bar is the high end.
    // A gutter at its largest share cuts the labels to the room left of
    // the title.
    const lx = x0 + barW + 5;
    const room = width - 2 - 1.4 * axisTitle - 4 - lx;
    const bar = colorbarTicks(barH);
    const shown = bar.labels.map((s) => fitLabel(s, room));
    // Labels cut to one text, such as "1000.0\u2026" twice, would state
    // no value; they are left out, with their ticks, and the bar and its
    // title stay. The tooltip gives the values of the cells.
    const distinct = new Set(shown).size === shown.length;
    bar.ticks.forEach((v, i) => {
      if (!distinct) return;
      const y =
        y0 + (bar.flat ? 0.5 : (colorHi - v) / (colorHi - colorLo)) * barH;
      svg.appendChild(rect(x0 + barW, y - 0.5, 3, 1, theme.axis, "none", 0));
      svg.appendChild(
        text(lx, y + 0.35 * size, shown[i] ?? "", theme.muted, "start", size),
      );
    });
    // The title runs up beside the bar, 4 px right of the widest tick label
    // (once turned, its letters stand 1.1 times its size left of its
    // baseline), cut to the widget height and kept inside the widget.
    const tickW = Math.min(colorbarTickWidth(barH), room);
    const head = colorbarTitle(box);
    const tx = Math.min(
      width - 0.3 * axisTitle - 1,
      lx + tickW + 4 + 1.1 * axisTitle,
    );
    const ty = head.middle;
    const title = text(
      tx,
      ty,
      head.label,
      theme.foreground,
      "middle",
      axisTitle,
    );
    title.setAttribute("transform", `rotate(-90 ${tx} ${ty})`);
    svg.appendChild(title);
    // A grey swatch for missing cells, when the matrix has any, below the
    // label centred on the bottom of the bar.
    if (anyMissing) {
      const sy = y0 + barH + Math.round(0.6 * size) + 8;
      svg.appendChild(rect(x0, sy, barW, 10, MISSING_COLOR, theme.axis, 0.75));
      svg.appendChild(
        text(lx, sy + 5 + 0.36 * size, "NA", theme.foreground, "start", size),
      );
    }
  }

  /**
   * The legend of the annotations, as legendPlan placed it: each name over
   * a swatch and a label per level, or over a small colour bar for numbers.
   */
  function renderLegend() {
    const size = sizes.label;
    const lh = legendLine();
    const swatch = Math.round(0.9 * size);
    const defs = legend.blocks.some((b) => b.ramp)
      ? document.createElementNS(SVG_NS, "defs")
      : null;
    if (defs) svg.appendChild(defs);
    legend.blocks.forEach((b, k) => {
      const x = layout.colorbarX + b.x;
      const name = text(
        x,
        b.y + 0.5 * lh + 0.35 * size,
        fitLabel(b.name, b.w, size),
        theme.foreground,
        "start",
        size,
      );
      name.setAttribute("font-weight", "600");
      svg.appendChild(name);
      let y = b.y + lh;
      if (b.ramp && defs) {
        const r = b.ramp;
        const rampH = legendRampH();
        const stops = b.colours.length >= 2 ? b.colours : ANNOTATION_RAMP;
        const rgb: RGBTriple[] = [];
        for (const c of stops) {
          const bytes = colourBytes(c, el);
          if (bytes) rgb.push([bytes[0], bytes[1], bytes[2]]);
        }
        const fn = stopRamp(rgb.length >= 2 ? rgb : rampStops(ANNOTATION_RAMP));
        const id = `${gradId}-a${k}`;
        defs.appendChild(
          gradient(id, (t) => {
            const [cr, cg, cb] = fn(t);
            return `rgb(${cr}, ${cg}, ${cb})`;
          }),
        );
        const top = y + Math.ceil(0.25 * size);
        svg.appendChild(
          rect(x, top, 10, rampH, `url(#${id})`, theme.axis, 0.75),
        );
        const span = r.hi - r.lo;
        r.ticks.forEach((v, i) => {
          const ty = top + (span > 0 ? (r.hi - v) / span : 0.5) * rampH;
          svg.appendChild(rect(x + 10, ty - 0.5, 3, 1, theme.axis, "none", 0));
          svg.appendChild(
            text(
              x + 15,
              ty + 0.35 * size,
              fitLabel(r.labels[i] ?? "", b.w - 15, size),
              theme.muted,
              "start",
              size,
            ),
          );
        });
        y = top + rampH + Math.ceil(0.35 * size);
      }
      for (const it of b.items) {
        if (it.color) {
          svg.appendChild(
            rect(x, y + (lh - swatch) / 2, swatch, swatch, it.color, "none", 0),
          );
        }
        const lx = it.color ? x + swatch + 5 : x;
        svg.appendChild(
          text(
            lx,
            y + 0.5 * lh + 0.35 * size,
            fitLabel(it.label, b.w - (lx - x), size),
            it.color ? theme.foreground : theme.muted,
            "start",
            size,
          ),
        );
        y += lh;
      }
    });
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
        readTracks();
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
/** One line of an annotation's legend: a swatch and its label. */
interface LegendItem {
  label: string;
  /** The swatch colour; null for a line with no swatch. */
  color: string | null;
}
/** An annotation's legend entry, placed in the right-hand gutter. */
interface LegendBlock {
  name: string;
  /** Left edge from the colour bar's, and top, in px. */
  x: number;
  y: number;
  /** Widest the text may be. */
  w: number;
  items: LegendItem[];
  /** The small colour bar of a numeric annotation. */
  ramp: { lo: number; hi: number; ticks: number[]; labels: string[] } | null;
  colours: string[];
}
interface LegendPlan {
  /** Width of the right-hand gutter: the colour bar and the legend. */
  width: number;
  blocks: LegendBlock[];
  /** Entries left out: no column within the widget had room for them. */
  dropped: number;
}

/**
 * `list` in at most `lines` lines: all of it, or its first entries and a
 * last line "+N more" for the rest.
 */
function shortList(list: LegendItem[], lines: number): LegendItem[] {
  if (list.length <= lines) return list;
  const kept = list.slice(0, Math.max(0, lines - 1));
  kept.push({ label: `+${list.length - kept.length} more`, color: null });
  return kept;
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
