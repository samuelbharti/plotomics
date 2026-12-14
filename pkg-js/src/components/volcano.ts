/**
 * Volcano plot: a differential-expression scatter of effect size against
 * significance.
 *
 * Points render on the GPU through regl-scatterplot, which draws millions of
 * genes or features. Crisp vector axes, threshold guides and gene
 * labels sit on an SVG overlay that follows pan and zoom. This file is the
 * reference implementation for the whole component library, and a new component
 * follows its structure: pure helpers plus a factory that returns a
 * PlotomicsInstance.
 *
 * The gridlines sit in a second SVG under the points, so no line crosses a
 * point.
 *
 * Pan and zoom stay inside the data unless `boundedView` is false, and a
 * double-click or the reset button in the top right corner of the plot area
 * goes back to the view of all the data (see core/view.ts).
 *
 * A click on a point, or a lasso drawn with Shift held, selects genes: they
 * keep their colours and the others fade. With a `linkGroup` the plot shares
 * its selection and hover with the other plots of that group, which match
 * genes by `linkKey` (see core/link.ts).
 *
 * The legend of the up, down and not significant classes, where
 * `legendPosition` puts it, emphasizes a class: hovering an entry fades the
 * genes of the other classes to FADED_OPACITY of their opacity, and a click
 * pins it. The emphasis fade and the selection fade multiply: a gene of a
 * faded class outside the selection shows at both fades.
 *
 * Up to OUTLINE_MAX points, each point has a thin outline in the theme
 * background, so overlapping points stay distinct. The scatterplot draws every
 * point twice for it, an outline and then its fill, so above that count the
 * outline is left out to keep the first draw quick.
 */
import {
  type PlotomicsData,
  type PlotomicsFactory,
  type PlotomicsInstance,
  type PlotomicsTheme,
  type Column,
  type TextSizes,
  resolveTheme,
  textSizes,
  createTooltip,
  createPlotBox,
  type Tooltip,
  measure,
  releaseContainer,
  textWidth,
  dpr,
  serializeSVG,
  padSVG,
  compositePNG,
  toNdc,
  baseDomains,
  fitView,
  resizeView,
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
  fitText,
  formatValue,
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
  type LegendBox,
  type LegendHandle,
  type LegendPosition,
  FADED_OPACITY,
  layoutLegend,
  drawLegend,
  fromLegend,
  createEmphasis,
  axisStyle,
  addHalo,
  animate,
  type Transition,
} from "../core/index.js";
import { type TitleOptions, titleGaps, withTitles } from "../core/titles.js";
import { placeAxisTitle } from "../core/axis.js";
import { guardDestroy } from "../core/dom.js";
import { fitAxisTicks } from "../core/ticks.js";
import { pointIndex, whenIdle } from "../core/link.js";
import {
  hideUnreadableColours,
  scatterBackground,
  scatterColour,
} from "../core/paint.js";
import createScatterplot from "regl-scatterplot";
import { scaleLinear } from "d3-scale";
import { ticks as d3ticks } from "d3-array";

export interface VolcanoOptions extends TitleOptions {
  /** Cutoff on |log2 fold change| for calling a gene up or down. */
  fcThreshold: number;
  /** p-value cutoff (compared on the -log10 scale). */
  pThreshold: number;
  /** Point diameter in pixels. */
  pointSize: number;
  opacity: number;
  colors: { up: string; down: string; ns: string };
  xLabel: string;
  yLabel: string;
  /** Draw the dashed fold-change and p-value threshold lines. The axes
   * then always reach the lines, also when no gene passes. */
  showThresholdLines: boolean;
  /**
   * Label the N most significant up- and down-regulated genes. The up and
   * down genes take turns for room, most significant first, so neither side
   * loses all its labels. Each label goes next to its point, or a little
   * further out with a leader line, inside the plot and clear of the other
   * labels and the labelled points. When the labels do not all fit, the
   * most significant keep theirs: the labels are placed in turn, and one
   * with no free place within about seven text heights of its point is
   * left out.
   * The labels follow pan and zoom, and are placed again for each view.
   */
  labelTopN: number;
  /**
   * Genes to label whatever their p-value, fold change and `labelTopN`:
   * values of the `label` column. Their labels are placed first, and one
   * with no free place next to its point is drawn over the others. A gene
   * outside the current view keeps no label.
   */
  selectLabels: string[] | null;
  /**
   * Called with the data rows (0-based) of the points selected, by a click
   * on a point or a lasso drawn with Shift held, and with `[]` when the
   * selection is cleared, as a double-click does. It is also called when
   * the plot shows a selection from its link group. In a Shiny app the
   * selection goes to `input$<outputId>_selected`, and in Python to the
   * `selected` trait.
   */
  onSelect: ((indices: number[]) => void) | null;
  /**
   * The link group of the plot. Plots in one group share a selection and a
   * hover: genes selected here keep their colour in the other plots and
   * the rest fade, and the gene hovered here is outlined there (see
   * `linkPlots`). `null` (the default) links the plot to none.
   */
  linkGroup: string | null;
  /**
   * The data column that holds the key of each gene, which the plots of a
   * link group match genes by. `null` (the default) takes the `label`
   * column, or the row number when there is none.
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
  /**
   * Keep pan and zoom inside the data: zooming out stops at the view that
   * shows all of it, a pan stops at its edges, and zooming in stops at
   * 1/10,000 of its range on each axis. `false` lets the view move freely.
   * Either way a double-click, the reset button in the top right corner of
   * the plot area, or `resetView()` goes back to the view of all the data.
   */
  boundedView: boolean;
  /**
   * Where the legend of the up, down and not significant classes goes:
   * "right", "top", "bottom", or "none" (the default), which draws no
   * legend. A legend at the right takes at most 30% of the width, and one
   * above or below at most a fifth of the height. Hovering an entry fades
   * the genes of the other classes, and their labels; a click pins the
   * class, and a second click, or a click where there is no point, clears
   * it, as new data does. Within a selection, a gene of a faded class
   * shows at both fades multiplied.
   */
  legendPosition: LegendPosition;
  theme: Partial<PlotomicsTheme>;
}

/** The handle {@link createVolcano} returns. */
export interface VolcanoInstance extends PlotomicsInstance<VolcanoOptions> {
  /**
   * Data rows (0-based) of the selected points, selected here or in the
   * link group; empty when there are none.
   */
  readonly selectedIndices: number[];
  /**
   * Go back to the home view, the one that shows all the data, as a
   * double-click or the reset button does: the view moves there over
   * 200 ms, or at once when the page asks for reduced motion. Does nothing
   * at the home view, and nothing after `destroy()`.
   */
  resetView(): void;
}

export const defaultVolcanoOptions: VolcanoOptions = {
  fcThreshold: 1,
  pThreshold: 0.05,
  pointSize: 3,
  opacity: 0.8,
  colors: { up: "#D55E00", down: "#0072B2", ns: "#b0b0b0" },
  xLabel: "log2 fold change",
  yLabel: "-log10 p-value",
  showThresholdLines: true,
  labelTopN: 10,
  selectLabels: null,
  onSelect: null,
  linkGroup: null,
  linkKey: null,
  linkChannels: [...DEFAULT_LINK_CHANNELS],
  onLink: null,
  boundedView: true,
  legendPosition: "none",
  theme: {},
};

/**
 * The most points drawn with an outline. Each outlined point is drawn
 * twice, so past this count the points have no outline: at 200k points the
 * outline made the first draw about a tenth slower, and each frame of a
 * zoom about a quarter slower.
 */
export const OUTLINE_MAX = 100_000;
/** Width of a point's outline, in px, past the edge of the point. */
const OUTLINE_WIDTH = 0.75;
/** Space between the plot area and a legend beside it, in px. */
const LEGEND_GAP = 12;
/** The largest share of the width a legend at the right takes. */
const LEGEND_RIGHT_SHARE = 0.3;
/** The largest share of the height a legend above or below takes. */
const LEGEND_ROW_SHARE = 0.2;
/** The classes, in the order of their categories: down, other, up. */
const CLASS_KEYS = ["down", "ns", "up"] as const;

const SVG_NS = "http://www.w3.org/2000/svg";
/** The most points a hover from the link group outlines. */
const MAX_RINGS = 64;

/**
 * Margins around the plot area. They hold the tick labels and the axis
 * titles, so they grow with the text: 18, 20, 50 and 71 px at the default
 * sizes of 13 px ticks and 15 px titles. The left margin fits the y title
 * and tick labels of about five characters; the plot widens it, and the
 * right margin, for longer tick labels (see fitTickMargins).
 */
function axisMargins(sizes: TextSizes): Margins {
  return {
    top: Math.round(sizes.label + 5),
    right: Math.round(sizes.label + 7),
    bottom: Math.round(sizes.label + sizes.axisTitle + 22),
    left: Math.round(sizes.axisTitle + 4.3 * sizes.label),
  };
}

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
 * The largest shares of the plot box that the left and right margins take
 * for long tick labels.
 */
const MAX_LEFT_SHARE = 0.4;
const MAX_RIGHT_SHARE = 0.2;

// ---------------------------------------------------------------------------
// Pure helpers (unit-tested without a GPU; see test/volcano.test.ts)
// ---------------------------------------------------------------------------

/**
 * Min/max of the finite values of a numeric column, with symmetric padding
 * (fraction of range). NaN, null and Infinity are left out.
 */
export function paddedExtent(col: Column, pad = 0.04): [number, number] {
  let min = Infinity;
  let max = -Infinity;
  const n = col.length;
  for (let i = 0; i < n; i += 1) {
    const v = (col as ArrayLike<number>)[i] as number;
    if (v == null || !Number.isFinite(v)) continue;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  if (!isFinite(min) || !isFinite(max)) return [0, 1];
  if (min === max) return [min - 1, max + 1];
  const d = (max - min) * pad;
  return [min - d, max + d];
}

/** Symmetric x-extent so the volcano is centered on log2FC = 0. */
export function symmetricExtent(col: Column, pad = 0.04): [number, number] {
  const [lo, hi] = paddedExtent(col, pad);
  const m = Math.max(Math.abs(lo), Math.abs(hi));
  return [-m, m];
}

/**
 * The x range a fit shows: the symmetric extent of the fold changes, wide
 * enough that the fold-change lines at +/- `fcThreshold`, when the plot
 * draws them, sit inside it with 4% of the axis past each, also when no
 * gene reaches them.
 */
export function xRange(
  x: ArrayLike<number>,
  fcThreshold?: number,
): [number, number] {
  const range = symmetricExtent(x as Column);
  if (shownThreshold(fcThreshold)) {
    const half = fcThreshold * 1.08;
    if (half > range[1]) return [-half, half];
  }
  return range;
}

export type Category = 0 | 1 | 2; // 0 down, 1 ns, 2 up

/**
 * Classify a point given its log2FC (x), -log10p (y) and cutoffs. A missing
 * (NaN) value is never a hit.
 */
export function classify(
  x: number,
  y: number,
  fcThreshold: number,
  yThreshold: number,
): Category {
  if (!(y >= yThreshold)) return 1;
  if (x >= fcThreshold) return 2;
  if (x <= -fcThreshold) return 0;
  return 1;
}

/** The points that can be drawn, in row order. */
export interface VolcanoPoints {
  /** Data row of each drawn point. */
  rows: Int32Array;
  /** log2 fold change of each drawn point. */
  x: Float64Array;
  /** -log10 p as given; +Infinity for p = 0. */
  y: Float64Array;
  /** The y each point is drawn at: Infinity becomes the top of the plot. */
  yDraw: Float64Array;
}

/** Whether a y threshold is one the plot shows: finite and above 0. */
function shownThreshold(y: number | undefined): y is number {
  return y !== undefined && Number.isFinite(y) && y > 0;
}

/**
 * Read the x and y columns into the points that can be drawn. A row with a
 * missing x or y (null, which is how R's JSON sends NA, or NaN) is left out.
 * A y of +Infinity (p = 0, common in differential-expression tables) is kept:
 * it is classified as significant and drawn just above the highest finite y
 * and the threshold line at `yThreshold`, so it sits with the significant
 * genes. `infiniteRows` lists rows whose y is +Infinity even though the
 * column holds null there; R uses it, because JSON has no Infinity.
 */
export function preparePoints(
  xCol: Column,
  yCol: Column,
  infiniteRows?: ArrayLike<number>,
  yThreshold?: number,
): VolcanoPoints {
  const n = Math.min(xCol.length, yCol.length);
  const inf = new Set<number>();
  if (infiniteRows) {
    for (let k = 0; k < infiniteRows.length; k += 1) {
      inf.add(infiniteRows[k] as number);
    }
  }
  const read = (col: Column, i: number) => {
    const v = (col as ArrayLike<number | null>)[i];
    return v == null ? Number.NaN : Number(v);
  };
  const rows: number[] = [];
  const xs: number[] = [];
  const ys: number[] = [];
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < n; i += 1) {
    const x = read(xCol, i);
    const y = inf.has(i) ? Infinity : read(yCol, i);
    if (!Number.isFinite(x)) continue;
    if (!Number.isFinite(y) && y !== Infinity) continue;
    rows.push(i);
    xs.push(x);
    ys.push(y);
    if (Number.isFinite(y)) {
      if (y < lo) lo = y;
      if (y > hi) hi = y;
    }
  }
  // 5% of the drawn y range above the highest finite y and the threshold
  // line. The axis starts at 0, so the range is measured from 0, which
  // keeps p = 0 clear of the top finite point when the finite values sit
  // in a narrow band.
  if (shownThreshold(yThreshold) && yThreshold > hi) hi = yThreshold;
  const span = hi - Math.min(0, lo);
  const top = Number.isFinite(hi) ? hi + 0.05 * (span || 1) : 1;
  return {
    rows: Int32Array.from(rows),
    x: Float64Array.from(xs),
    y: Float64Array.from(ys),
    yDraw: Float64Array.from(ys, (y) => (y === Infinity ? top : y)),
  };
}

/**
 * The y range a fit shows: the drawn y values with 4% of their range above
 * and below, down to 0 at least. The highest point, or the threshold line
 * at `yThreshold` when the plot draws one, keeps 4% of the axis above it,
 * so the line is always in view and p = 0 drawn above a high finite y is
 * not cut by the top of the plot.
 */
export function yRange(
  yDraw: ArrayLike<number>,
  yThreshold?: number,
): [number, number] {
  const range = paddedExtent(yDraw as Column);
  range[0] = Math.min(0, range[0]);
  let high = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < yDraw.length; i += 1) {
    const y = yDraw[i] as number;
    if (Number.isFinite(y) && y > high) high = y;
  }
  if (shownThreshold(yThreshold) && yThreshold > high) high = yThreshold;
  if (Number.isFinite(high)) {
    const top = high + 0.04 * (high - range[0]);
    if (range[1] < top) range[1] = top;
  }
  return range;
}

/**
 * Widen `range`, the range of an axis `length` px long that holds the
 * points from `lo` to `hi`, so that each end keeps at least `room` px past
 * the outermost point: a point `2 * room` px across then ends inside the
 * plot. The room the range gives already is kept. A point too large for
 * the axis takes at most 45% of it at each end.
 */
export function roomForPoints(
  range: [number, number],
  lo: number,
  hi: number,
  room: number,
  length: number,
): [number, number] {
  if (
    !(length > 0) ||
    !(room > 0) ||
    !Number.isFinite(lo) ||
    !Number.isFinite(hi) ||
    hi < lo
  ) {
    return range;
  }
  const f = Math.min(room / length, 0.45);
  const below = Math.max(0, lo - range[0]);
  const above = Math.max(0, range[1] - hi);
  const d = hi - lo;
  // The span s holds the points and, at each end, the larger of the room
  // given and the share f of s: s = d + max(below, f s) + max(above, f s).
  // Each way of taking the two maxima gives a span, and the one that
  // holds is the largest of them.
  const span = Math.max(
    d + below + above,
    (d + below) / (1 - f),
    (d + above) / (1 - f),
    d / (1 - 2 * f),
  );
  return [lo - Math.max(below, f * span), hi + Math.max(above, f * span)];
}

/**
 * The smallest and the largest finite value, read in one pass, so a
 * million points do not overflow the call stack as a spread would.
 * NaN for both when no value is finite.
 */
function finiteExtent(values: ArrayLike<number>): [number, number] {
  let lo = Number.POSITIVE_INFINITY;
  let hi = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < values.length; i += 1) {
    const v = values[i] as number;
    if (!Number.isFinite(v)) continue;
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  return lo <= hi ? [lo, hi] : [Number.NaN, Number.NaN];
}

/**
 * Tooltip HTML for one point; the label is escaped. The values read to six
 * significant digits, so a small -log10 p does not read 0.00.
 */
export function tooltipHtml(label: string, x: number, y: number): string {
  const yText = y === Infinity ? "Inf (p = 0)" : formatValue(y);
  return `<b>${escapeHTML(label)}</b><br/>log2FC: ${formatValue(x)}<br/>-log10p: ${yText}`;
}

/** A label box in pixels, for overlap checks. */
export interface LabelBox {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** A gene label to place, from {@link placeLabels}: its point and its text. */
export interface LabelItem {
  /** The point, in px. */
  x: number;
  y: number;
  /** The width of the text, in px. */
  width: number;
  /** The radius of the point, in px; 0 when left out. */
  r?: number;
  /** Whether the label is drawn even with no free place: a gene asked for by name. */
  force?: boolean;
}

/** Where {@link placeLabels} puts a label. */
export interface LabelSpot {
  /** The x of the text anchor and the baseline, in px. */
  x: number;
  y: number;
  anchor: "start" | "middle" | "end";
  /** The box the letters take. */
  box: LabelBox;
  /**
   * The leader line from the edge of the point to the nearest point of the
   * label, for a label set away from its point; null for one next to it.
   */
  leader: { x1: number; y1: number; x2: number; y2: number } | null;
}

/** Rings of places a label tries around its point; the first is next to it. */
export const LABEL_RINGS = 8;

/** Options of {@link placeLabels}. */
export interface LabelLayoutOptions {
  /** How many rings of places a label tries; {@link LABEL_RINGS} by default. */
  rings?: number;
  /** The height of the text above its baseline, in px; 0.92 of the font size by default. */
  ascent?: number;
  /** The depth of the text below its baseline, in px; 0.24 of the font size by default. */
  descent?: number;
}

/**
 * Place gene labels so that no two overlap, and no label covers a labelled
 * point, its own included. The layout is deterministic: each label, in the
 * order given, tries eight places around its point (right above, left
 * above, right below, left below, right, left, above, below), first next
 * to the point and then on rings further out, each one text line wider, and
 * takes the first place that stays inside `bounds` and clears the labels
 * and leader lines placed before it, every labelled point and every box in
 * `taken`, such as the reset button. A label set away from its point gets a
 * leader line, which crosses no label and no other leader line. A label
 * with no free place on any ring is left out, unless it is
 * `force`d: it then takes the first place next to its point inside
 * `bounds`, over the labels there. Labels are placed in the order given,
 * so pass the most important first: when the labels do not all fit, the
 * last ones are left out.
 */
export function placeLabels(
  items: readonly LabelItem[],
  bounds: LabelBox,
  fontSize: number,
  taken: readonly LabelBox[] = [],
  options: LabelLayoutOptions = {},
): (LabelSpot | null)[] {
  const placed: LabelBox[] = [...taken];
  const leaders: { x1: number; y1: number; x2: number; y2: number }[] = [];
  const rings = options.rings ?? LABEL_RINGS;
  // Room the halo of a label takes past its letters, which a label keeps
  // clear of the letters of another.
  const pad = 1;
  // The box of a line of text above and below its baseline, as the font
  // gives it.
  const ascent = options.ascent ?? fontSize * 0.92;
  const descent = options.descent ?? fontSize * 0.24;
  const step = ascent + descent;
  const points = items.map((it) => ({
    x: it.x,
    y: it.y,
    r: Math.max(0, it.r ?? 0),
  }));
  const overlaps = (a: LabelBox, b: LabelBox, room: number) =>
    a.left < b.right + room &&
    a.right > b.left - room &&
    a.top < b.bottom + room &&
    a.bottom > b.top - room;
  const inside = (b: LabelBox) =>
    b.left >= bounds.left &&
    b.right <= bounds.right &&
    b.top >= bounds.top &&
    b.bottom <= bounds.bottom;

  /** The box of a label `width` px wide with its anchor at x and baseline at y. */
  const boxAt = (
    x: number,
    y: number,
    width: number,
    anchor: LabelSpot["anchor"],
  ): LabelBox => {
    const left =
      anchor === "start" ? x : anchor === "end" ? x - width : x - width / 2;
    return { left, right: left + width, top: y - ascent, bottom: y + descent };
  };

  /** The places a label tries, nearest first. */
  const places = (it: LabelItem) => {
    const out: { x: number; y: number; anchor: LabelSpot["anchor"] }[] = [];
    const r = Math.max(0, it.r ?? 0);
    for (let ring = 0; ring < rings; ring += 1) {
      // The room between the point's centre and the label.
      const g = r + 2 + ring * step;
      const d = g * Math.SQRT1_2;
      const mid = it.y + ascent / 2 - descent / 2;
      out.push(
        { x: it.x + d, y: it.y - d - descent, anchor: "start" },
        { x: it.x - d, y: it.y - d - descent, anchor: "end" },
        { x: it.x + d, y: it.y + d + ascent, anchor: "start" },
        { x: it.x - d, y: it.y + d + ascent, anchor: "end" },
        { x: it.x + g, y: mid, anchor: "start" },
        { x: it.x - g, y: mid, anchor: "end" },
        { x: it.x, y: it.y - g - descent, anchor: "middle" },
        { x: it.x, y: it.y + g + ascent, anchor: "middle" },
      );
    }
    return out;
  };

  return items.map((it) => {
    const tries = places(it);
    let fallback: LabelSpot | null = null;
    for (let t = 0; t < tries.length; t += 1) {
      const p = tries[t] as (typeof tries)[number];
      const box = boxAt(p.x, p.y, it.width, p.anchor);
      if (!inside(box)) continue;
      // A forced label with no free place takes the first place next to
      // its point inside the bounds.
      if (t < 8) fallback ??= { ...p, box, leader: null };
      if (placed.some((q) => overlaps(box, q, pad))) continue;
      if (points.some((q) => circleHitsBox(q, box))) continue;
      if (leaders.some((l) => segmentHitsBox(l, box, pad))) continue;
      let leader: LabelSpot["leader"] = null;
      if (t >= 8) {
        leader = leaderLine(it.x, it.y, Math.max(0, it.r ?? 0), box);
        // The line crosses no label, and no other leader line.
        if (placed.some((q) => segmentHitsBox(leader!, q, 0))) continue;
        if (leaders.some((l) => segmentsCross(l, leader!))) continue;
        leaders.push(leader);
      }
      placed.push(box);
      return { ...p, box, leader };
    }
    if (!it.force || !fallback) return null;
    placed.push(fallback.box);
    return fallback;
  });
}

/**
 * The leader line from the edge of a point at x, y of radius r to the
 * nearest point of `box`.
 */
function leaderLine(
  x: number,
  y: number,
  r: number,
  box: LabelBox,
): { x1: number; y1: number; x2: number; y2: number } {
  const x2 = Math.min(Math.max(x, box.left), box.right);
  const y2 = Math.min(Math.max(y, box.top), box.bottom);
  const len = Math.hypot(x2 - x, y2 - y) || 1;
  const k = (r + 1) / len;
  return { x1: x + (x2 - x) * k, y1: y + (y2 - y) * k, x2, y2 };
}

/** Whether a segment passes through `box` grown by `room`. */
function segmentHitsBox(
  s: { x1: number; y1: number; x2: number; y2: number },
  box: LabelBox,
  room: number,
): boolean {
  const left = box.left - room;
  const right = box.right + room;
  const top = box.top - room;
  const bottom = box.bottom + room;
  // Clip the segment to the box (Liang-Barsky).
  let t0 = 0;
  let t1 = 1;
  const dx = s.x2 - s.x1;
  const dy = s.y2 - s.y1;
  const edges: [number, number][] = [
    [-dx, s.x1 - left],
    [dx, right - s.x1],
    [-dy, s.y1 - top],
    [dy, bottom - s.y1],
  ];
  for (const [p, q] of edges) {
    if (p === 0) {
      if (q < 0) return false;
      continue;
    }
    const t = q / p;
    if (p < 0) {
      if (t > t1) return false;
      if (t > t0) t0 = t;
    } else {
      if (t < t0) return false;
      if (t < t1) t1 = t;
    }
  }
  // A line that only touches the box at its end, where it meets its own
  // label, does not count.
  return t1 - t0 > 1e-6;
}

/** Whether a point, a circle at x, y of radius r, covers part of `box`. */
function circleHitsBox(
  c: { x: number; y: number; r: number },
  box: LabelBox,
): boolean {
  const dx = c.x - Math.min(Math.max(c.x, box.left), box.right);
  const dy = c.y - Math.min(Math.max(c.y, box.top), box.bottom);
  return dx * dx + dy * dy < c.r * c.r;
}

/** Whether two segments cross. */
function segmentsCross(
  a: { x1: number; y1: number; x2: number; y2: number },
  b: { x1: number; y1: number; x2: number; y2: number },
): boolean {
  const side = (
    px: number,
    py: number,
    qx: number,
    qy: number,
    rx: number,
    ry: number,
  ) => Math.sign((qx - px) * (ry - py) - (qy - py) * (rx - px));
  const d1 = side(a.x1, a.y1, a.x2, a.y2, b.x1, b.y1);
  const d2 = side(a.x1, a.y1, a.x2, a.y2, b.x2, b.y2);
  const d3 = side(b.x1, b.y1, b.x2, b.y2, a.x1, a.y1);
  const d4 = side(b.x1, b.y1, b.x2, b.y2, a.x2, a.y2);
  return d1 * d2 < 0 && d3 * d4 < 0;
}

/**
 * The points to label, as indices into the drawn points, most important
 * first: the `chosen` ones, then the top `topN` up and the top `topN` down
 * by -log10 p, taking turns (the most significant up, then down, and so
 * on), so each side gets room. A point is listed once. `classes` is each
 * point's class (0 down, 1 other, 2 up), `y` its -log10 p, and `chosen`
 * whether a point is one the caller asked to label.
 */
export function labelOrder(
  classes: ArrayLike<number>,
  y: ArrayLike<number>,
  topN: number,
  chosen: (i: number) => boolean = () => false,
  labelled: (i: number) => boolean = () => true,
): { order: number[]; forced: number } {
  const picked: number[] = [];
  const up: number[] = [];
  const down: number[] = [];
  for (let i = 0; i < classes.length; i += 1) {
    if (!labelled(i)) continue;
    if (chosen(i)) picked.push(i);
    if (classes[i] === 2) up.push(i);
    else if (classes[i] === 0) down.push(i);
  }
  // Most significant first; p = 0 (Infinity) sorts to the front.
  const byY = (a: number, b: number) => {
    const ya = y[a] as number;
    const yb = y[b] as number;
    return ya === yb ? 0 : ya < yb ? 1 : -1;
  };
  // Infinity labels every up and down gene; NaN and null label none.
  const n = topN > 0 ? Math.floor(topN) : 0;
  const ups = up.sort(byY).slice(0, n);
  const downs = down.sort(byY).slice(0, n);
  const order = [...picked];
  const seen = new Set(picked);
  for (let k = 0; k < Math.max(ups.length, downs.length); k += 1) {
    for (const i of [ups[k], downs[k]]) {
      if (i === undefined || seen.has(i)) continue;
      seen.add(i);
      order.push(i);
    }
  }
  return { order, forced: picked.length };
}

/** Nice axis tick values for a domain. */
export function niceTicks(domain: [number, number], count = 6): number[] {
  return d3ticks(domain[0], domain[1], count);
}

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

const createUntitled: PlotomicsFactory<VolcanoOptions, VolcanoInstance> = (
  el,
  initial,
) => {
  let opts: VolcanoOptions = mergeOptions(
    defaultVolcanoOptions,
    initial.options,
  );
  let theme = resolveTheme(opts.theme);
  // Text sizes and the margins that hold the axis text, from the theme.
  let sizes = textSizes(theme);
  // The legend of the classes, laid out for the plot box of now; null for
  // none (see layoutClassLegend).
  let legendBox: LegendBox | null = null;
  // The margins the text sizes and the legend give, and those in use, whose
  // left and right sides widen for long tick labels.
  let baseMargin = axisMargins(sizes);
  let margin = baseMargin;
  // True while the plot area takes margins just widened. The view it then
  // reports may only widen them again, so a change never undoes itself.
  let settling = false;
  let data: PlotomicsData = initial.data ?? { columns: {} };

  // Layout state: the size of the element, and of the plot box inside its
  // padding, which every layer and coordinate below is in.
  let outerW = 0;
  let outerH = 0;
  let width = 0;
  let height = 0;
  // The visible range, which follows pan/zoom and drives the axes.
  let xDomain: [number, number] = [-1, 1];
  let yDomain: [number, number] = [0, 1];
  // The range that [-1, 1] stands for, fixed at the last fit. A redraw at
  // the current zoom converts the points with this one.
  let baseX: [number, number] = [-1, 1];
  let baseY: [number, number] = [0, 1];
  // The plot area at the last fit, in px.
  let fitSize: [number, number] = [0, 0];
  // The home view: the camera view that shows all the data in the plot
  // area and with the options of now. A fit makes it the start view. When
  // the plot area or a fit option changes while the view is away from home,
  // the base ranges and the camera stay, so the view keeps its place and
  // its scale, and the home view frames the new fit over the old ranges.
  let homeView: Float32Array = Float32Array.from(START_VIEW);
  // Whether the camera is at the home view, as of the last change to either.
  let atHome = true;
  // True while a fit runs: the plot area it changes is fitted after it.
  let fitting = false;
  // The height of the plot area the camera was last placed for, in px.
  let cameraHeight = 0;
  // New data waits for its render to decide on a fit: data that spans the
  // ranges of the data of the last fit keeps the view, as a Shiny app that
  // draws the plot again sends the same data.
  let dataPending = false;
  // The ranges of the last fit, leaving out the size of the plot area.
  let fittedKey = "";
  // Data rows of the selected points.
  let selected: number[] = [];
  // Linked plots (see core/link.ts). The keys of the selection the link
  // group shares, as last sent or received; null when it has none.
  let groupKeys: string[] | null = null;
  // The key the group hovers, which the plot outlines, and the key this
  // plot sent last as hovered.
  let hoverKey: string | null = null;
  let sentHover: string | null = null;

  const xScale = scaleLinear().domain(xDomain);
  const yScale = scaleLinear().domain(yDomain);

  // DOM: a canvas (GPU points) inset by margins, between two full-size SVGs.
  // The one under it holds the gridlines, which show through the canvas
  // because regl-scatterplot leaves it transparent where there is no point.
  // The one over it holds the axes, the threshold lines and the labels.
  el.style.position = el.style.position || "relative";
  // regl-scatterplot leaves the canvas transparent. The plot's frame paints
  // the theme background under it, over the whole element, the axis margins
  // included, so the element's own background is left as it is.
  const canvas = document.createElement("canvas");
  canvas.style.cssText = "position:absolute;display:block;";
  const under = document.createElementNS(SVG_NS, "svg") as SVGSVGElement;
  const svg = document.createElementNS(SVG_NS, "svg") as SVGSVGElement;
  for (const layer of [under, svg]) {
    layer.style.cssText =
      "position:absolute;inset:0;pointer-events:none;overflow:visible;";
  }
  const plot = createPlotBox(el);
  plot.box.append(under, canvas, svg);
  // The overlay holds the axes, the lines and the labels, drawn again for
  // each view, and after them the legend, which stays while it is the
  // same, so the entry under the pointer stays the same element.
  const marks = document.createElementNS(SVG_NS, "g") as SVGGElement;
  svg.appendChild(marks);
  /** The legend drawn last, and what it was drawn from; null with none. */
  let legendShown: LegendHandle | null = null;
  let legendKey = "";
  /**
   * The class emphasized from the legend, whose genes keep their opacity
   * while the others fade. A change repaints the points and the labels and
   * leaves the legend's elements in place.
   */
  const emphasis = createEmphasis((active) => {
    legendShown?.setActive(active);
    if (destroyed) return;
    if (shownPts.rows.length) applyColors();
    renderOverlay();
  });
  /** Whether the pointer is over a point, so a click there is not on empty space. */
  let overPoint = false;
  /** The transition of a reset of the view, while it runs. */
  let homing: Transition | null = null;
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
  const scatterplot = createScatterplot({
    canvas,
    xScale,
    yScale,
    pointSize: opts.pointSize,
    opacity: opts.opacity,
    backgroundColor: scatterBackground(theme, el),
    lassoInitiator: false,
    // A selection, made here or in a linked plot, keeps the colours of its
    // points (see pointColorActive) and fades the others.
    opacityInactiveScale: LINK_FADE,
    pointOutlineWidth: 0,
    pointSizeSelected: 0,
  });
  // The camera stays inside the view of all the data, the one the last
  // fit made, unless boundedView is false.
  // The axes, lines and labels do not turn with the points, so the view
  // never turns.
  const cameraBounds = boundCamera(scatterplot, {
    bounded: () => opts.boundedView !== false,
    aspect: () => innerW() / innerH(),
    home: () => homeView,
    rotatable: () => false,
  });
  // A pan or zoom made while a fit runs waits, and applies on top of the
  // fitted view once the fit is done.
  holdCamera(scatterplot, () => fitting);
  const loop = createRenderLoop((fit) => render(fit));
  let destroyed = false;
  // Until the person pans or zooms, the plot keeps showing all the data, so
  // it fits again once a resize has settled. After that it keeps their view,
  // and the home view follows the new size at once (see areaMoved). The
  // camera is read again here: the view event of a pan or zoom comes on a
  // timer after the frame that applied it, and can come after this.
  const refitAfterResize = afterQuiet(() => {
    if (!data.columns.x) return;
    syncHome();
    if (atHome) applyData(true);
  }, 120);

  scatterplot.subscribe("pointOver", (i: number) => {
    overPoint = true;
    // A drag pans the view or draws a lasso: no tooltip until it ends.
    if (pressed) forgetHover();
    else {
      const k = Math.floor(i / glStep(pts));
      showTip(k);
      shareHover(pts.rows[k] ?? null);
    }
  });
  scatterplot.subscribe("pointOut", () => {
    overPoint = false;
    tooltip.hide();
    shareHover(null);
  });
  scatterplot.subscribe("select", ({ points }: { points: number[] }) => {
    // Report data rows, not the scatterplot's point numbers. An outlined
    // point is drawn twice, and both its entries are selected, in the
    // order that draws its outline under its fill.
    const step = glStep(pts);
    const ks =
      step === 1
        ? points
        : [...new Set(points.map((k) => Math.floor(k / step)))].sort(
            (a, b) => a - b,
          );
    if (step === 2) {
      const entries = glIndices(ks, step);
      if (entries.some((v, i) => v !== points[i])) {
        scatterplot.select(entries, { preventEvent: true });
      }
    }
    selected = ks.map((k) => pts.rows[k] ?? k);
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
    // Domains were mutated in place by the scatterplot; redraw the overlay.
    xDomain = xScale.domain() as [number, number];
    yDomain = yScale.domain() as [number, number];
    // The reset button shows while the view is away from home, and the
    // labels the overlay places keep clear of it.
    syncHome();
    renderOverlay();
    // The point the tooltip names has moved with the view.
    forgetHover();
  });
  // A lasso stops the hover, and the tooltip would stay through it.
  scatterplot.subscribe("lassoStart", () => forgetHover());

  /**
   * Hide the tooltip, and forget the hovered point, so the next move of
   * the pointer names the point under it, also when that is the same one.
   */
  function forgetHover() {
    tooltip.hide();
    scatterplot.hover(-1, { preventEvent: true });
    shareHover(null);
  }

  // The points drawn last, in drawn order. regl-scatterplot reports drawn
  // indices, and rows with a missing value are not drawn, so map back here.
  let pts: VolcanoPoints = preparePoints([], []);
  // The points of the last finished draw: what the scatterplot shows, which
  // a selection or hover from the link group is mapped onto.
  let shownPts: VolcanoPoints = pts;

  /**
   * How many entries of the scatterplot each point takes: 2 for points
   * drawn with an outline, an outline and then the fill, else 1.
   */
  function glStep(p: VolcanoPoints): 1 | 2 {
    return p.rows.length <= OUTLINE_MAX ? 2 : 1;
  }
  /**
   * The scatterplot entries of the points `ks`, as a selection takes them.
   * regl-scatterplot draws a selection from its last entry to its first,
   * so for outlined points the list runs backwards: each point's outline
   * is drawn before its fill, and the points in the order of `ks`.
   */
  function glIndices(ks: readonly number[], step: 1 | 2): number[] {
    if (step === 1) return ks.slice();
    const out: number[] = [];
    for (let i = ks.length - 1; i >= 0; i -= 1) {
      const k = ks[i] as number;
      out.push(2 * k + 1, 2 * k);
    }
    return out;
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
  // The outline of the gene the group hovers, over the other layers.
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
        keys: linkKeys(linkKeyColumn(data, opts.linkKey, "volcano"), n),
      };
    }
    return keyCache.keys;
  }
  // The drawn point of each data row, for the points shown.
  let pointOf: { pts: VolcanoPoints; points: Int32Array } | null = null;
  function pointOfRow(row: number): number | undefined {
    if (!pointOf || pointOf.pts !== shownPts) {
      const n = data.columns.x?.length ?? 0;
      pointOf = { pts: shownPts, points: pointIndex(shownPts.rows, n) };
    }
    const k = pointOf.points[row] ?? -1;
    return k < 0 ? undefined : k;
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

  /** Send the gene hovered here to the link group, by its key. */
  function shareHover(row: number | null) {
    if (!link.has("hover")) return;
    const key = row === null ? null : keys().keyOf(row);
    if (key === sentHover) return;
    sentHover = key;
    link.send({ channel: "hover", key });
  }

  /**
   * Show the group's selection as the plot's own: the genes with its keys
   * keep their colours, the others fade, and `onSelect` hears the rows.
   * Waits for the points to be drawn.
   */
  function showGroupSelection() {
    if (destroyed || shownPts.rows.length === 0) return;
    const rows = groupKeys ? keys().rowsOf(groupKeys) : [];
    const ks: number[] = [];
    const next: number[] = [];
    for (const row of rows) {
      const k = pointOfRow(row);
      if (k === undefined) continue;
      ks.push(k);
      next.push(row);
    }
    const points = glIndices(ks, glStep(shownPts));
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

  /** Outline the genes of the key the group hovers. */
  function drawHover() {
    const shapes: LinkShape[] = [];
    if (hoverKey !== null && shownPts.rows.length) {
      const r = Math.max(4, opts.pointSize / 2 + 3);
      for (const row of keys().rowsOf([hoverKey])) {
        if (shapes.length >= MAX_RINGS) break;
        const k = pointOfRow(row);
        if (k === undefined) continue;
        const px = pxX(shownPts.x[k] as number);
        const py = pxY(shownPts.yDraw[k] as number);
        if (
          !(px >= margin.left && px <= margin.left + innerW()) ||
          !(py >= margin.top && py <= margin.top + innerH())
        ) {
          continue;
        }
        shapes.push({ x: px, y: py, r });
      }
    }
    linkLayer.draw(shapes, theme.foreground, theme.background);
  }
  const onLeave = () => shareHover(null);
  el.addEventListener("mouseleave", onLeave);

  function showTip(i: number) {
    const row = pts.rows[i];
    if (row === undefined) return;
    // Rows count from 1, as a data frame's do.
    const label = str(data.columns.label, row) ?? `#${row + 1}`;
    tooltip.show(
      tooltipHtml(label, pts.x[i] as number, pts.y[i] as number),
      lastPointer.x,
      lastPointer.y,
    );
  }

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
  // also clears the selection on it.
  const onDblClick = () => resetView();
  canvas.addEventListener("dblclick", onDblClick);
  // A click where there is no point clears a class pinned from the legend.
  const onClick = (e: MouseEvent) => {
    if (fromLegend(e) || overPoint) return;
    emphasis.click(null);
  };
  canvas.addEventListener("click", onClick);
  // A pan or a zoom stops a reset of the view where it is.
  const stopHoming = () => {
    homing?.cancel();
    homing = null;
  };
  canvas.addEventListener("mousedown", stopHoming);
  canvas.addEventListener("wheel", stopHoming, { passive: true });

  /**
   * Go back to the home view: the camera moves there over TRANSITION_MS,
   * or at once under reduced motion, and the axes and labels follow it. At
   * the home view there is nothing to do.
   */
  function resetView() {
    if (destroyed || !data.columns.x || atHome || !shownPts.rows.length) {
      return;
    }
    stopHoming();
    const now = scatterplot.get("cameraView") as ArrayLike<number> | undefined;
    if (!now) return;
    const parts = [0, 5, 12, 13];
    const from = parts.map((i) => now[i] as number);
    const to = parts.map((i) => homeView[i] as number);
    homing = animate(
      from,
      to,
      (v) => {
        if (destroyed) return;
        const view = Float32Array.from(START_VIEW);
        parts.forEach((i, k) => {
          view[i] = v[k] as number;
        });
        setCamera(view);
      },
      { onEnd: () => (homing = null) },
    );
  }

  /**
   * Set the camera view, and have the scatterplot move its scales to it,
   * and report it, on its next frame. It does neither for a view set on
   * its own, which left the axes and labels at the view before.
   */
  function setCamera(view: ArrayLike<number>) {
    void scatterplot.set({ cameraView: Float32Array.from(view) });
    viewMoved();
  }

  /**
   * Have the scatterplot read its camera again on its next frame: it then
   * moves its scales to it and reports the view, which draws the overlay.
   * A move by nothing marks the camera as moved.
   */
  function viewMoved() {
    if (destroyed) return;
    const camera = scatterplot.get("camera") as
      | { translate?(by: [number, number]): void }
      | undefined;
    camera?.translate?.([0, 0]);
    scatterplot.redraw();
  }

  /**
   * The parts of a fit that do not depend on the size of the plot area,
   * kept for the points and threshold line they were read from, so a
   * resize reads no point.
   */
  let fitParts: {
    pts: VolcanoPoints;
    line: number | undefined;
    fcLine: number | undefined;
    x: [number, number];
    y: [number, number];
    xLo: number;
    xHi: number;
    yLo: number;
    yHi: number;
  } | null = null;

  /**
   * The data ranges a fit to a plot area `w` x `h` px shows, for the
   * points and the options of now; null with no point to show.
   */
  function fitRanges(
    w: number,
    h: number,
  ): [[number, number], [number, number]] | null {
    if (pts.rows.length === 0) return null;
    const line = opts.showThresholdLines
      ? -Math.log10(opts.pThreshold)
      : undefined;
    const fcLine = opts.showThresholdLines ? opts.fcThreshold : undefined;
    if (
      !fitParts ||
      fitParts.pts !== pts ||
      fitParts.line !== line ||
      fitParts.fcLine !== fcLine
    ) {
      const [xLo, xHi] = finiteExtent(pts.x);
      const [yLo, yHi] = finiteExtent(pts.yDraw);
      fitParts = {
        pts,
        line,
        fcLine,
        x: xRange(pts.x, fcLine),
        y: yRange(pts.yDraw, line),
        xLo,
        xHi,
        yLo,
        yHi,
      };
    }
    const f = fitParts;
    // Each side keeps the radius of a point, its outline and two pixels
    // past the outermost points, so a large point is not cut by the plot's
    // edge. One pixel is for the soft edge of a point, which reaches the
    // last column of an area an odd number of px wide.
    const room =
      opts.pointSize / 2 + 2 + (glStep(pts) === 2 ? OUTLINE_WIDTH : 0);
    const [x0, x1] = roomForPoints([...f.x], f.xLo, f.xHi, room, w);
    // The x range stays centred on 0.
    const half = Math.max(Math.abs(x0), Math.abs(x1));
    return [[-half, half], roomForPoints([...f.y], f.yLo, f.yHi, room, h)];
  }

  /** The ranges of a fit now, leaving out the size of the plot area. */
  function fitKey(): string {
    const f = fitParts;
    return f ? [f.x, f.y, f.xLo, f.xHi, f.yLo, f.yHi].join(",") : "";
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
    // Bounding the camera to the new home view can move it.
    cameraBounds.update();
    if (follow) setCamera(homeView);
    else viewMoved();
    syncHome();
  }

  /** Read whether the camera is at home, and show the reset button if not. */
  function syncHome() {
    const view = scatterplot.get("cameraView") as ViewMatrix | undefined;
    atHome = !view || atView(view, homeView);
    resetButton.show(!atHome);
  }

  /**
   * The plot area changed: a resize, a new margin for longer tick labels,
   * new text sizes or padding. The home view follows it, and so does a
   * camera at home. A fit that runs fits the new area itself.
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
      setCamera(view);
    }
    cameraHeight = h;
    updateHome(atHome);
  }

  // ---- pixel mapping (overlay) ----
  const innerW = () => Math.max(1, width - margin.left - margin.right);
  const innerH = () => Math.max(1, height - margin.top - margin.bottom);
  const pxX = (v: number) =>
    margin.left + ((v - xDomain[0]) / (xDomain[1] - xDomain[0])) * innerW();
  const pxY = (v: number) =>
    margin.top + (1 - (v - yDomain[0]) / (yDomain[1] - yDomain[0])) * innerH();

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
   * view and plot area: as many as keep the labels clear of each other.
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
   * Fit the left margin to the widest y tick label in view, and the right
   * margin to half the widest x tick label, which is centred on a tick
   * that can sit at the right end of the plot area. Deep in a zoom, exact
   * labels such as "0.85630" are longer than the margins the text sizes
   * give, and would run under the y title or past the edge. A margin stays
   * between the one the text sizes give and a share of the plot box; with
   * `growOnly` it only widens. Returns whether a margin changed: the plot
   * area then takes its new size and keeps its view, which it reports on
   * the next frame.
   */
  function fitTickMargins(growOnly: boolean): boolean {
    const { x, y } = axisTicks();
    let left = Math.min(
      Math.max(baseMargin.left, leftFor(y.labels)),
      Math.max(baseMargin.left, Math.floor(MAX_LEFT_SHARE * width)),
    );
    let right = Math.min(
      Math.max(baseMargin.right, Math.ceil(widest(x.labels) / 2 + 1)),
      Math.max(baseMargin.right, Math.floor(MAX_RIGHT_SHARE * width)),
    );
    if (growOnly) {
      left = Math.max(left, margin.left);
      right = Math.max(right, margin.right);
    }
    if (left === margin.left && right === margin.right) return false;
    margin = { ...margin, left, right };
    layoutCanvas();
    void resizeView(scatterplot, innerW(), innerH()).then(viewMoved);
    return true;
  }

  function layoutCanvas() {
    const ratio = dpr();
    canvas.style.left = `${margin.left}px`;
    canvas.style.top = `${margin.top}px`;
    canvas.style.width = `${innerW()}px`;
    canvas.style.height = `${innerH()}px`;
    canvas.width = Math.round(innerW() * ratio);
    canvas.height = Math.round(innerH() * ratio);
    for (const layer of [under, svg]) {
      layer.setAttribute("width", String(width));
      layer.setAttribute("height", String(height));
    }
    linkLayer.size(width, height);
    placeReset();
    areaMoved();
  }

  /** Put the reset button in the top right corner of the plot area. */
  function placeReset() {
    resetButton.place(
      { left: margin.left, top: margin.top, width: innerW(), height: innerH() },
      theme,
    );
  }

  // Every change asks the loop for a render. Renders run one at a time and
  // read the current state when they start. `fit` frames all the data again:
  // new data and a settled resize ask for it. Options only recolor and
  // relabel, so they redraw at the current pan/zoom.
  function applyData(fit = true) {
    // A fit places the camera itself; a reset still moving would undo it.
    if (fit) stopHoming();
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
      pts.rows.length > 0 &&
      (innerW() !== fitSize[0] || innerH() !== fitSize[1])
    ) {
      if (isStartView(scatterplot)) applyData(true);
      else areaMoved();
    }
  }

  /** Draw the points; whether it fitted the view to them. */
  async function renderPoints(fitAsked: boolean): Promise<boolean> {
    let fit = fitAsked;
    const fresh = dataPending;
    dataPending = false;
    const cols = data.columns;
    pts =
      cols.x && cols.y
        ? preparePoints(
            cols.x,
            cols.y,
            data.meta?.yInfinite as number[] | undefined,
            -Math.log10(opts.pThreshold),
          )
        : preparePoints([], []);
    if (pts.rows.length === 0) {
      // With nothing to draw, the view goes home and the reset button,
      // which would have nothing to do, hides.
      void scatterplot.clear?.();
      homeView = Float32Array.from(START_VIEW);
      cameraBounds.update();
      if (!isStartView(scatterplot)) void scatterplot.reset();
      atHome = true;
      resetButton.show(false);
      fittedKey = "";
      shownPts = pts;
      renderOverlay();
      return false;
    }
    const fitW = innerW();
    const fitH = innerH();
    const ranges = fitRanges(fitW, fitH);
    // New data over other ranges is fitted; over the same ranges the view
    // stays where it is.
    if (!fit && fresh && fitKey() !== fittedKey) {
      fit = true;
      fitting = true;
    }
    if (fit && ranges) {
      [xDomain, yDomain] = ranges;
      [baseX, baseY] = baseDomains(ranges[0], ranges[1], fitW, fitH);
      fitSize = [fitW, fitH];
      cameraHeight = fitH;
      homeView = Float32Array.from(START_VIEW);
      cameraBounds.update();
      atHome = true;
      fittedKey = fitKey();
    } else {
      // New options can move the fit, as a new p threshold does: the home
      // view follows them, and the view keeps its place.
      updateHome(false);
    }
    const [xBase, yBase] = [baseX, baseY];

    const n = pts.rows.length;
    const classes = pointClasses();
    const nx = toNdc(pts.x, xBase);
    const ny = toNdc(pts.yDraw, yBase);
    let points: { x: Float32Array; y: Float32Array; z: Float32Array };
    if (glStep(pts) === 2) {
      // Each point twice: its outline, in categories 3 to 5, and then its
      // fill, so a later point's outline covers the points under it.
      const x = new Float32Array(2 * n);
      const y = new Float32Array(2 * n);
      const z = new Float32Array(2 * n);
      for (let i = 0; i < n; i += 1) {
        const c = classes[i] as number;
        x[2 * i] = x[2 * i + 1] = nx[i] as number;
        y[2 * i] = y[2 * i + 1] = ny[i] as number;
        z[2 * i] = c + 3;
        z[2 * i + 1] = c;
      }
      points = { x, y, z };
    } else {
      points = { x: nx, y: ny, z: Float32Array.from(classes) };
    }
    renderOverlay();
    if (fit) {
      await fitView(scatterplot, xScale, yScale, xBase, yBase);
      if (destroyed) return false;
    }
    // Colours go in just before the points they belong to.
    applyColors();
    await scatterplot.draw(points);
    if (destroyed) return false;
    shownPts = pts;
    // A selection from the link group names keys, so it holds for new
    // data too.
    if (groupKeys) showGroupSelection();
    drawHover();
    warmKeys();
    return fit;
  }

  /**
   * The class of each point of `pts`, 0 down, 1 other and 2 up, kept for
   * the points and the cutoffs they were read with.
   */
  let classCache: {
    pts: VolcanoPoints;
    fc: number;
    p: number;
    classes: Uint8Array;
  } | null = null;
  function pointClasses(): Uint8Array {
    const c = classCache;
    if (
      c &&
      c.pts === pts &&
      c.fc === opts.fcThreshold &&
      c.p === opts.pThreshold
    ) {
      return c.classes;
    }
    const yThresh = -Math.log10(opts.pThreshold);
    const n = pts.rows.length;
    const classes = new Uint8Array(n);
    for (let i = 0; i < n; i += 1) {
      classes[i] = classify(
        pts.x[i] as number,
        pts.y[i] as number,
        opts.fcThreshold,
        yThresh,
      );
    }
    classCache = { pts, fc: opts.fcThreshold, p: opts.pThreshold, classes };
    return classes;
  }

  /**
   * The down, other and up colours, in the order of the categories.
   * regl-scatterplot reads hex and RGBA arrays only, so each colour is read
   * first, var() and currentColor included.
   */
  function pointColours() {
    return [opts.colors.down, opts.colors.ns, opts.colors.up].map((c) =>
      scatterColour(c, el),
    );
  }

  /**
   * The share of its opacity each class keeps, from the emphasis: 1 for
   * every class with none, else 1 for the class emphasized and
   * FADED_OPACITY for the others.
   */
  function classFades(): number[] {
    const active = emphasis.active;
    return CLASS_KEYS.map((k) =>
      active === null || active === k ? 1 : FADED_OPACITY,
    );
  }

  /**
   * The colours, sizes and opacities of the categories of the points of
   * now: the classes, and for outlined points their outlines after them.
   * A point's opacity is its class's colour alpha times `opacity` times the
   * fade of the emphasis. A selection fades the points outside it to
   * LINK_FADE of that, and keeps the points in it at their colour alpha
   * times the emphasis fade, so the two fades multiply.
   */
  function pointStyle() {
    const colours = pointColours();
    const fades = classFades();
    const alpha = (c: number[], k: number) =>
      (c[3] as number) * (fades[k] as number);
    const fill = colours.map((c) => c.slice(0, 3));
    const outlined = glStep(pts) === 2;
    const bg = scatterColour(theme.background, el);
    const pointColor: number[][] = colours.map((c) => [...c.slice(0, 3), 1]);
    const active = colours.map((c, k) => [
      ...(fill[k] as number[]),
      alpha(c, k),
    ]);
    const hover = colours.map((c) => [...c.slice(0, 3), c[3] as number]);
    const opacity = colours.map((c, k) => opts.opacity * alpha(c, k));
    const size = colours.map(() => opts.pointSize);
    if (outlined) {
      colours.forEach((c, k) => {
        pointColor.push([...bg.slice(0, 3), 1]);
        active.push([
          ...bg.slice(0, 3),
          (bg[3] as number) * (fades[k] as number),
        ]);
        // A hovered outline is drawn in its point's colour.
        hover.push([...c.slice(0, 3), c[3] as number]);
        opacity.push(opts.opacity * (bg[3] as number) * (fades[k] as number));
        size.push(opts.pointSize + 2 * OUTLINE_WIDTH);
      });
    }
    return { pointColor, active, hover, opacity, size };
  }

  function applyColors() {
    const style = pointStyle();
    scatterplot.set({
      colorBy: "category",
      sizeBy: "category",
      opacityBy: "category",
      pointColor: style.pointColor as never,
      // One colour per category, as for pointColor: regl-scatterplot
      // reads a list here too, though its types name one colour.
      pointColorActive: style.active as never,
      pointColorHover: style.hover as never,
      pointSize: style.size,
      opacity: style.opacity,
      backgroundColor: scatterBackground(theme, el),
    });
  }

  // ---- overlay rendering (axes, thresholds, labels) ----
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
    while (under.firstChild) under.removeChild(under.firstChild);
    while (marks.firstChild) marks.removeChild(marks.firstChild);
    if (!width || !height) {
      drawClassLegend();
      return;
    }
    // Margins widened for long tick labels apply to the plot area at once.
    // Its view follows on the next frame, and draws the overlay again.
    settling = fitTickMargins(settling);

    const ax = axisStyle(theme);
    // The axis lines on the half pixel just outside the plot area, so a
    // 1 px line fills one row of pixels and covers no point.
    const axisX = Math.round(margin.left) - 0.5;
    const axisY = Math.round(height - margin.bottom) + 0.5;

    // Baseline offset that centres a tick label on its tick.
    const mid = Math.round(sizes.label * 0.35);
    const { x: xAxis, y: yAxis } = axisTicks();
    // The left end of the x tick labels, which the y title keeps clear of.
    let xLabelsLeft = Number.POSITIVE_INFINITY;
    // Gridlines go in the SVG under the canvas, so no line crosses a point.
    // A label that would still leave the plot box, past a margin at its
    // largest share, is left out; its gridline and tick stay.
    // x ticks
    xAxis.ticks.forEach((t, i) => {
      const x = pxX(t);
      // A view zoomed past the precision of its numbers has no width, and
      // its one tick no place on the axis.
      if (
        !Number.isFinite(x) ||
        x < margin.left - 1 ||
        x > width - margin.right + 1
      ) {
        return;
      }
      under.appendChild(
        grid(
          line(
            x,
            margin.top,
            x,
            height - margin.bottom,
            ax.gridColor,
            ax.gridWidth,
          ),
          ax.gridOpacity,
        ),
      );
      marks.appendChild(
        line(x, axisY, x, axisY + ax.tickLength, ax.tickColor, ax.tickWidth),
      );
      const label = xAxis.labels[i] ?? "";
      const half = labelWidth(label) / 2;
      if (x - half < 0 || x + half > width) return;
      xLabelsLeft = Math.min(xLabelsLeft, x - half);
      marks.appendChild(
        text(
          x,
          height - margin.bottom + 5 + sizes.label,
          label,
          ax.labelColor,
          "middle",
        ),
      );
    });
    // y ticks
    yAxis.ticks.forEach((t, i) => {
      const y = pxY(t);
      if (
        !Number.isFinite(y) ||
        y < margin.top - 1 ||
        y > height - margin.bottom + 1
      ) {
        return;
      }
      under.appendChild(
        grid(
          line(
            margin.left,
            y,
            width - margin.right,
            y,
            ax.gridColor,
            ax.gridWidth,
          ),
          ax.gridOpacity,
        ),
      );
      marks.appendChild(
        line(axisX - ax.tickLength, y, axisX, y, ax.tickColor, ax.tickWidth),
      );
      const label = yAxis.labels[i] ?? "";
      if (margin.left - 8 - labelWidth(label) < 0) return;
      marks.appendChild(
        text(margin.left - 8, y + mid, label, ax.labelColor, "end"),
      );
    });

    // The axis lines along the bottom and the left of the plot area.
    marks.appendChild(
      line(
        axisX,
        axisY,
        width - margin.right,
        axisY,
        ax.domainColor,
        ax.domainWidth,
      ),
    );
    marks.appendChild(
      line(axisX, margin.top, axisX, axisY, ax.domainColor, ax.domainWidth),
    );

    // axis titles, each cut to the length of its axis
    marks.appendChild(
      text(
        margin.left + innerW() / 2,
        height - legendBelow() - Math.round(sizes.axisTitle * 0.6),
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
    if (leftFor(yAxis.labels) <= margin.left) {
      const gaps = titleGaps(el);
      const column = titleX + 0.3 * sizes.axisTitle + 2;
      const place = placeAxisTitle(
        opts.yLabel,
        margin.top + innerH() / 2,
        -gaps.above,
        xLabelsLeft < column ? axisY : height + gaps.below,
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
      marks.appendChild(yTitle);
    }

    if (opts.showThresholdLines) renderThresholds();
    renderLabels();
    drawClassLegend();
  }

  function renderThresholds() {
    const yThresh = -Math.log10(opts.pThreshold);
    const yp = pxY(yThresh);
    if (yp > margin.top && yp < height - margin.bottom) {
      marks.appendChild(
        dashed(margin.left, yp, width - margin.right, yp, theme.muted),
      );
    }
    for (const fx of [-opts.fcThreshold, opts.fcThreshold]) {
      const xp = pxX(fx);
      if (xp > margin.left && xp < width - margin.right) {
        marks.appendChild(
          dashed(xp, margin.top, xp, height - margin.bottom, theme.muted),
        );
      }
    }
  }

  /**
   * The genes to label, most important first, with their texts and widths,
   * kept for the points, the label column and the options they come from,
   * so a pan or a zoom reads no point: only the labels are placed again.
   */
  let labelPlan: {
    key: string;
    pts: VolcanoPoints;
    label: Column | undefined;
    order: number[];
    forced: number;
    texts: string[];
    widths: number[];
  } | null = null;
  function labelsToPlace() {
    const cols = data.columns;
    const key = [
      opts.fcThreshold,
      opts.pThreshold,
      opts.labelTopN,
      sizes.label,
      theme.fontFamily,
      ...(opts.selectLabels ?? []).map(String),
    ]
      .map(String)
      .join("\u0000");
    const plan = labelPlan;
    if (
      plan &&
      plan.key === key &&
      plan.pts === pts &&
      plan.label === cols.label
    ) {
      return plan;
    }
    const wanted = new Set((opts.selectLabels ?? []).map(String));
    const labelOf = (i: number) => str(cols.label, pts.rows[i] as number);
    const empty = {
      key,
      pts,
      label: cols.label,
      order: [],
      forced: 0,
      texts: [],
      widths: [],
    };
    if (
      !cols.label ||
      pts.rows.length === 0 ||
      (!opts.labelTopN && wanted.size === 0)
    ) {
      labelPlan = empty;
      return empty;
    }
    // A gene with no label (NA from R) takes no label slot or space.
    const { order, forced } = labelOrder(
      pointClasses(),
      pts.y,
      opts.labelTopN,
      (i) => wanted.has(labelOf(i) ?? ""),
      (i) => !!labelOf(i),
    );
    const texts = order.map((i) => labelOf(i) ?? "");
    const widths = texts.map((t) =>
      textWidth(t, sizes.label, theme.fontFamily),
    );
    labelPlan = { key, pts, label: cols.label, order, forced, texts, widths };
    return labelPlan;
  }

  function renderLabels() {
    const plan = labelsToPlace();
    if (!plan.order.length) return;
    const bounds = {
      left: margin.left,
      right: width - margin.right,
      top: margin.top,
      bottom: height - margin.bottom,
    };
    // The radius of a point on screen, its outline included.
    const r = opts.pointSize / 2 + (glStep(pts) === 2 ? OUTLINE_WIDTH : 0);
    const items: (LabelItem & { k: number })[] = [];
    plan.order.forEach((i, k) => {
      const x = pxX(pts.x[i] as number);
      const y = pxY(pts.yDraw[i] as number);
      // Points outside the current view keep no label.
      if (!Number.isFinite(x) || x < bounds.left || x > bounds.right) return;
      if (!Number.isFinite(y) || y < bounds.top || y > bounds.bottom) return;
      items.push({
        k,
        x,
        y,
        r,
        width: plan.widths[k] as number,
        // The genes asked for by name are always labelled.
        force: k < plan.forced,
      });
    });
    // No label goes under the reset button.
    const button = resetButton.box;
    const taken = button
      ? [
          {
            left: button.left,
            right: button.left + button.width,
            top: button.top,
            bottom: button.top + button.height,
          },
        ]
      : [];
    const spots = placeLabels(
      items,
      bounds,
      sizes.label,
      taken,
      fontBox(sizes.label, theme.fontFamily),
    );
    const classes = pointClasses();
    const fades = classFades();
    // Leader lines first, so every label's halo goes over them.
    const leaders = document.createElementNS(SVG_NS, "g");
    const labels = document.createElementNS(SVG_NS, "g");
    items.forEach((it, k) => {
      const spot = spots[k];
      if (!spot) return;
      const i = plan.order[it.k] as number;
      const fade = fades[classes[i] as number] ?? 1;
      if (spot.leader) {
        const l = line(
          spot.leader.x1,
          spot.leader.y1,
          spot.leader.x2,
          spot.leader.y2,
          theme.muted,
          1,
        );
        if (fade < 1) l.setAttribute("opacity", String(fade));
        leaders.appendChild(l);
      }
      const t = text(
        spot.x,
        spot.y,
        plan.texts[it.k] ?? "",
        theme.foreground,
        spot.anchor,
        sizes.label,
      );
      // Widths are measured at normal weight, so a bold page cannot widen
      // the drawn text past its measured box.
      t.setAttribute("font-weight", "normal");
      t.setAttribute("letter-spacing", "normal");
      addHalo(t, theme.background);
      if (fade < 1) t.setAttribute("opacity", String(fade));
      labels.appendChild(t);
    });
    marks.appendChild(leaders);
    marks.appendChild(labels);
  }

  /** Where the legend goes now: "none" for a position it does not know. */
  function legendPosition(): LegendPosition {
    const p = opts.legendPosition;
    return p === "right" || p === "top" || p === "bottom" ? p : "none";
  }

  /** The legend of the classes, laid out in the plot box; null for none. */
  function layoutClassLegend(): LegendBox | null {
    const position = legendPosition();
    if (position === "none" || !(width > 0) || !(height > 0)) return null;
    const axis = axisMargins(sizes);
    const right = position === "right";
    const box = layoutLegend({
      items: [
        { key: "up", label: "up", color: opts.colors.up },
        { key: "down", label: "down", color: opts.colors.down },
        { key: "ns", label: "not significant", color: opts.colors.ns },
      ],
      position,
      shape: "circle",
      maxWidth: right
        ? Math.floor(LEGEND_RIGHT_SHARE * width)
        : Math.max(0, width - axis.left - axis.right),
      maxHeight: right
        ? Math.max(0, height - axis.top - axis.bottom)
        : Math.floor(LEGEND_ROW_SHARE * height),
      theme,
    });
    return box.width > 0 && box.height > 0 ? box : null;
  }

  /** The room under the x title that a legend below the plot takes, in px. */
  function legendBelow(): number {
    return legendBox?.position === "bottom" ? legendBox.height + 8 : 0;
  }

  /** The margins the text sizes give, with room for the legend. */
  function marginsWithLegend(): Margins {
    const m = axisMargins(sizes);
    const b = legendBox;
    if (!b) return m;
    if (b.position === "right") {
      return { ...m, right: m.right + b.width + LEGEND_GAP };
    }
    if (b.position === "top") return { ...m, top: m.top + b.height + 8 };
    return { ...m, bottom: m.bottom + b.height + 8 };
  }

  /**
   * Draw the legend where its position puts it, unless the one drawn last
   * is the same: the entry under the pointer then stays the same element.
   */
  function drawClassLegend() {
    const box = legendBox;
    if (!box) {
      legendShown?.element.remove();
      legendShown = null;
      legendKey = "";
      return;
    }
    const x = box.position === "right" ? width - box.width : margin.left;
    const y =
      box.position === "top"
        ? 0
        : box.position === "bottom"
          ? height - box.height
          : margin.top;
    const key = JSON.stringify([
      x,
      y,
      box.entries,
      theme.foreground,
      theme.muted,
    ]);
    if (
      legendShown &&
      key === legendKey &&
      legendShown.element.parentNode === svg
    ) {
      return;
    }
    legendShown?.element.remove();
    legendKey = key;
    legendShown = drawLegend(svg, box, {
      x,
      y,
      active: emphasis.active,
      onHover: (k) => emphasis.hover(k),
      onClick: (k) => emphasis.click(k),
    });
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
  function dashed(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    stroke: string,
  ) {
    const l = line(x1, y1, x2, y2, stroke, 1);
    l.setAttribute("stroke-dasharray", "4 3");
    return l;
  }
  /** A gridline: a line at the grid opacity of the axis style. */
  function grid(l: SVGLineElement, opacity: number) {
    l.setAttribute("opacity", String(opacity));
    return l;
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
    outerW = w;
    outerH = h;
    ({ width, height } = plot.fit(w, h, theme));
    relayoutLegend();
    layoutCanvas();
    void resizeView(scatterplot, innerW(), innerH()).then(viewMoved);
    renderOverlay();
  }

  /**
   * Lay the legend out for the plot box of now, and take the margins it
   * leaves; new margins start again from these, as new text sizes do.
   */
  function relayoutLegend() {
    legendBox = layoutClassLegend();
    const next = marginsWithLegend();
    if (!sameSides(next, baseMargin)) {
      baseMargin = next;
      margin = next;
    }
  }

  // Initial sizing from the container (or sensible defaults when detached).
  {
    cameraBounds.update();
    const m = measure(el);
    doResize(m.width, m.height);
    link.join(opts.linkGroup, opts.linkChannels);
    if (data.columns.x) applyData();
  }

  const instance: VolcanoInstance = {
    setData(next) {
      const prevData = data;
      data = next;
      // New data starts with no class picked out.
      emphasis.clear();
      // A selection names rows of the old data; drop it and say so, so
      // Shiny's input and Python's trait do not keep stale rows. A Shiny
      // re-render sends the same points again, and then it still holds.
      if (selected.length && !samePoints(prevData, next)) {
        scatterplot.deselect({ preventEvent: true });
        selected = [];
        opts.onSelect?.([]);
      }
      dataPending = true;
      applyData(false);
    },
    setOptions(next) {
      const prevOpts = opts;
      opts = mergeOptions(opts, next);
      theme = resolveTheme(opts.theme);
      // Another link group shares another selection.
      if (opts.linkGroup !== prevOpts.linkGroup) groupKeys = null;
      link.join(opts.linkGroup, opts.linkChannels);
      if (shownPts.rows.length) warmKeys();
      const prev = margin;
      const prevBase = baseMargin;
      const [prevW, prevH] = [width, height];
      sizes = textSizes(theme);
      ({ width, height } = plot.fit(outerW, outerH, theme));
      legendBox = layoutClassLegend();
      // With no legend, no class stays picked out.
      if (!legendBox) emphasis.clear();
      baseMargin = marginsWithLegend();
      // New text sizes or a new legend start the margins again from their
      // own; the overlay widens them as its tick labels need.
      if (!sameSides(baseMargin, prevBase)) margin = baseMargin;
      // The reset button takes the colours and size of the new theme.
      placeReset();
      if ((opts.boundedView !== false) !== (prevOpts.boundedView !== false)) {
        // Bounding the view can move it, and the axes follow.
        cameraBounds.update();
        viewMoved();
      }
      // A new padding alone, as the titles set it, moves the plot area as
      // a resize does: the camera follows the home view, and the points
      // are not read or sent to the GPU again.
      if (paddingOnly(prevOpts, opts)) {
        if (!sameSides(margin, prev) || width !== prevW || height !== prevH) {
          doResize(outerW, outerH);
        }
        return;
      }
      if (!sameSides(margin, prev) || width !== prevW || height !== prevH) {
        // A new text size or padding changes the plot area, which refits
        // at home as a resize does. Away from home the view keeps its place
        // and the home view follows the new area.
        doResize(outerW, outerH);
        applyData(atHome);
        return;
      }
      // A new p threshold moves its line and the p = 0 genes above it, and
      // the line, shown or hidden, joins or leaves the y range, so the plot
      // fits again. No other option changes the data range, so the current
      // pan/zoom stays.
      // A new point size changes the room kept for the points at the
      // edges, and a new fold-change cutoff moves its lines, which the x
      // range holds, so they fit again too. Away from home the view keeps
      // its place, and the home view follows the new fit, so a zoom out
      // reaches it.
      const refit =
        opts.pThreshold !== prevOpts.pThreshold ||
        opts.fcThreshold !== prevOpts.fcThreshold ||
        opts.showThresholdLines !== prevOpts.showThresholdLines ||
        opts.pointSize !== prevOpts.pointSize;
      applyData(refit && atHome);
    },
    resize(w, h) {
      // regl-scatterplot cannot read var(), so the point colours were read
      // inside the element. A custom property the page changed since takes
      // its new value here, also at the same size and away from the start
      // view. The view, the hover and the selection stay. The overlay and
      // the reset button keep var() as given, so they follow the page.
      if (pts.rows.length > 0) applyColors();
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
      // Hybrid figure: rasterized GPU layer + vector axes/labels.
      const out = svg.cloneNode(true) as SVGSVGElement;
      const img = document.createElementNS(SVG_NS, "image");
      img.setAttribute("x", String(margin.left));
      img.setAttribute("y", String(margin.top));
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
      // and labels.
      return compositePNG({
        width,
        height,
        scale,
        padding: plot.padding,
        background: theme.background,
        element: el,
        layers: [
          {
            canvas,
            x: margin.left,
            y: margin.top,
            width: innerW(),
            height: innerH(),
          },
        ],
        underlay: under,
        overlay: svg,
      });
    },
    destroy() {
      releaseContainer(el);
      destroyed = true;
      loop.stop();
      refitAfterResize.cancel();
      link.leave();
      cancelWarm?.();
      el.removeEventListener("mousemove", onMove);
      el.removeEventListener("mouseleave", onLeave);
      canvas.removeEventListener("dblclick", onDblClick);
      canvas.removeEventListener("click", onClick);
      canvas.removeEventListener("mousedown", stopHoming);
      canvas.removeEventListener("wheel", stopHoming);
      stopHoming();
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
export const createVolcano = withTitles(createUntitled);

// ---- small utilities ----
let fontCanvas: CanvasRenderingContext2D | null | undefined;
const fontBoxes = new Map<string, { ascent: number; descent: number }>();
/**
 * The box of a line of text in `family` at `size` px above and below its
 * baseline, as the browser lays SVG text out, so labels placed clear of
 * each other by it do not overlap on screen. A browser that cannot measure
 * it gets 0.92 and 0.24 of the size.
 */
function fontBox(size: number, family: string) {
  const key = `${size}px ${family}`;
  let box = fontBoxes.get(key);
  if (box) return box;
  box = { ascent: size * 0.92, descent: size * 0.24 };
  if (fontCanvas === undefined) {
    fontCanvas =
      typeof document === "undefined"
        ? null
        : document.createElement("canvas").getContext("2d");
  }
  if (fontCanvas) {
    // A family the canvas cannot parse keeps the font before; a generic
    // family first sets the size, as textWidth does.
    fontCanvas.font = `${size}px sans-serif`;
    fontCanvas.font = `${size}px ${family}`;
    const m = fontCanvas.measureText("Mg");
    if (m.fontBoundingBoxAscent > 0 && m.fontBoundingBoxDescent >= 0) {
      box = {
        ascent: m.fontBoundingBoxAscent,
        descent: m.fontBoundingBoxDescent,
      };
    }
  }
  fontBoxes.set(key, box);
  return box;
}
function escapeHTML(s: string): string {
  return s.replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ] as string,
  );
}
function str(col: Column | undefined, i: number): string | undefined {
  if (!col) return undefined;
  const v = (col as unknown[])[i];
  return v == null ? undefined : String(v);
}
/**
 * Whether `b` differs from `a` in the theme padding alone, as the title
 * wrapper changes it, or not at all.
 */
function paddingOnly(a: VolcanoOptions, b: VolcanoOptions): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) {
    if (k === "theme" || k === "colors") continue;
    const key = k as keyof VolcanoOptions;
    if (a[key] !== b[key]) return false;
  }
  const same = (
    p: Record<string, unknown>,
    q: Record<string, unknown>,
    skip = "",
  ) => {
    const all = new Set([...Object.keys(p), ...Object.keys(q)]);
    for (const k of all) if (k !== skip && p[k] !== q[k]) return false;
    return true;
  };
  return (
    same(a.colors, b.colors) &&
    same(
      a.theme as Record<string, unknown>,
      b.theme as Record<string, unknown>,
      "padding",
    )
  );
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
function mergeOptions(
  base: VolcanoOptions,
  next?: Partial<VolcanoOptions>,
): VolcanoOptions {
  if (!next) return { ...base };
  return {
    ...base,
    ...next,
    colors: { ...base.colors, ...(next.colors ?? {}) },
    theme: { ...base.theme, ...(next.theme ?? {}) },
  };
}
