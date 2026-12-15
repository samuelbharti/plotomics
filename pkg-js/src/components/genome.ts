/**
 * Genome: values along the whole genome, with the chromosomes laid end to
 * end on one axis, such as the copy number segments of a tumour or the
 * GISTIC scores of a cohort.
 *
 * Each row is a stretch of a chromosome, `chrom` from `start` to `end`, or
 * one position when `end` is left out, with a value. `kind` says how the
 * rows are drawn:
 *
 * - `"segments"`: a horizontal line over each stretch at its value, as the
 *   segments of a copy number caller, coloured on a diverging scale around
 *   0, from `lossColor` through `neutralColor` to `gainColor`.
 * - `"bars"`: a bar over each stretch from 0 to its value, above the axis
 *   for a positive value and below it for a negative one, in `gainColor`
 *   and `lossColor`.
 * - `"points"`: a dot at each position at its value, as the variants of a
 *   GWAS on a Manhattan plot or the mutations of a rainfall plot. The dots
 *   take the two `chromColors` by turns from one chromosome to the next,
 *   or a colour per group. With `yScale: "log"` the value axis is a log
 *   scale, for values such as the distance between two mutations.
 * - `"matrix"`: one row per group, such as the samples of a cohort, with
 *   each stretch filled in its row on the diverging scale of segments: a
 *   heatmap of copy number with the genome across. The chromosomes are
 *   named above the rows, in a strip of two shades, and the group names
 *   are left of the rows when each row is tall enough for one. Where the
 *   rows are thinner than a pixel, or the stretches narrower, a pixel takes
 *   the value farthest from 0 of those on it.
 *
 * The chromosomes are those of the assembly (`assembly`, hg19 or hg38) or
 * of `chromSizes`, in bands of two shades, with their names under the
 * axis. Names that do not fit are left out, left to right. The wheel zooms
 * the genome and a drag pans it; zoomed in, the axis gives positions in Mb,
 * the first of each chromosome after its name. A double-click on a
 * chromosome zooms to it, and a second double-click, or the reset button,
 * shows the whole genome again. Zooming in stops at 10 kb: base-level
 * views are for a genome browser such as the IGV component.
 *
 * The marks are drawn on a canvas. Past one mark per pixel, the bars of
 * each pixel column draw as one, from 0 to the largest value on each side,
 * and segments that land on the same pixels in the same colour draw once,
 * so the cost follows the pixels, not the rows. Points are drawn with
 * WebGL, so millions of them pan and zoom at once; without WebGL they are
 * drawn on the canvas. A matrix is drawn as an image of one pixel per
 * group and pixel column. The axes, the names, the
 * labels and the legend are an SVG overlay. The tooltip names the row
 * under the pointer: its label, its locus and its value.
 *
 * ## Data
 * - `columns.chrom`     `string[]`  the chromosome of each row, "7" or
 *   "chr7" (required)
 * - `columns.start`     `number[]`  its start, in base pairs (required)
 * - `columns.end`       `number[]`  its end, in base pairs; left out, each
 *   row is one position
 * - `columns.value`     `number[]`  its value (required)
 * - `columns.label`     `string[]`  a name for the tooltip, such as the
 *   sample
 * - `columns.tipValue`  `number[]`  the value the tooltip gives, where it
 *   differs from the value drawn, such as the G-score of a GISTIC
 *   deletion: positive in the data, drawn below the axis
 * - `columns.detail`    `string[]`  one more line for the tooltip, such as
 *   the q-value of a GISTIC region
 * - `columns.group`     `string[]`  a group per row, such as the sample:
 *   hovering a row fades the other groups, and `colorBy: "group"` colours
 *   by it
 * - `columns.highlight` `number[]`  1 to draw a row in full colour, 0 to
 *   draw it faded, such as the regions of a GISTIC run under and over its
 *   q-value cutoff
 * - `meta.groups`       `string[]`  the group order
 * - `meta.groupColors`  `string[]`  one colour per group, in that order;
 *   left out, the groups take `theme.categorical`
 * - `meta.labelChrom`, `meta.labelPos`, `meta.labelText`,
 *   `meta.labelValue`: labels to point at places of the genome, such as
 *   the genes of GISTIC peaks: the chromosome and position of each, its
 *   text, and the value its line points at. A label goes above the marks
 *   for a value of 0 or more and below them for a negative one, and a
 *   label with no room clear of the others and of the marks is left out.
 * - `meta.regionChrom`, `meta.regionStart`, `meta.regionEnd`,
 *   `meta.regionText`: stretches of the genome to mark, such as the
 *   kataegis foci of a rainfall plot: the chromosome, start and end of
 *   each, and its text. Each has a bracket in a lane over the plot, at
 *   least 7 px wide, with its text over it. A text with no room clear of
 *   the others is left out, the first ones given first. A matrix, with
 *   its genome axis over the rows, draws no brackets.
 *
 * A row on a chromosome the genome does not have, or with a missing
 * position or value, is left out.
 */
import {
  type LegendBox,
  type LegendItem,
  type LegendPosition,
  type PlotomicsData,
  type PlotomicsFactory,
  type PlotomicsInstance,
  type PlotomicsTheme,
  type RampLegendBox,
  type Tooltip,
  FADED_OPACITY,
  MISSING_GREY,
  axisStyle,
  categoricalColors,
  compositePNG,
  createEmphasis,
  createPlotBox,
  createResetButton,
  createTooltip,
  domainTicks,
  dpr,
  drawLegend,
  drawRampLegend,
  fitDomainTicks,
  fitText,
  formatTicks,
  formatValue,
  fromLegend,
  layoutLegend,
  layoutRampLegend,
  linearRampTicks,
  measure,
  padSVG,
  releaseContainer,
  resolveTheme,
  serializeSVG,
  textSizes,
  textWidth,
} from "../core/index.js";
import { placeAxisTitle } from "../core/axis.js";
import { guardDestroy, uniqueId } from "../core/dom.js";
import { releaseRegl } from "../core/gl.js";
import createREGL from "regl";
import type { Buffer as GLBuffer, DrawCommand, Regl, Texture2D } from "regl";
import type { PlotArea } from "../core/stack.js";

export type { ChromSizes } from "../core/genome.js";
export {
  divergingSteps,
  fittedLimit,
  niceCeil,
  numbers,
} from "../core/genome.js";

import {
  type ChromSizes,
  type GenomeLayout,
  chromAt,
  divergingSteps,
  fittedLimit,
  niceCeil,
  numbers,
  chromIndex,
  chromKey,
  formatLocus,
  genomeLayout,
  genomePosition,
  genomeSizes,
  pickChromosomes,
  positionStep,
  positionTicks,
  chromNamesThatFit,
  shortChromLabel,
} from "../core/genome.js";
import {
  colourBytes,
  hideUnreadableColours,
  setCanvasColour,
} from "../core/paint.js";
import { type TitleOptions, titleGaps, withTitles } from "../core/titles.js";

/** How a genome plot draws its rows. */
export type GenomeKind = "segments" | "bars" | "points" | "matrix";
/** What colours the marks of a genome plot. */
export type GenomeColorBy = "value" | "sign" | "group" | "chromosome";

/** A horizontal line across a genome plot at a value, with a label. */
export interface GenomeRefLine {
  /** The value the line marks. */
  y: number;
  /** A short text at the right end of the line; empty for none. */
  label?: string;
}

export interface GenomeOptions extends TitleOptions {
  /**
   * "segments" (the default), "bars", "points" or "matrix"; see the module
   * documentation.
   */
  kind: GenomeKind;
  /**
   * The genome: "hg38" (the default) or "hg19". Positions past the end of
   * a chromosome of the assembly are held at its end, so data on another
   * assembly draws in the wrong places: pass the assembly of the data.
   */
  assembly: "hg19" | "hg38";
  /**
   * The chromosomes of another genome, such as the mouse, as their names
   * and their lengths in base pairs. It takes the place of `assembly`;
   * null for none.
   */
  chromSizes: ChromSizes | null;
  /**
   * The chromosomes drawn, in this order, such as the autosomes only.
   * null (the default) draws every chromosome of the genome, except Y and
   * the mitochondrial chromosome when no row is on them, and for points X
   * too: a GWAS often leaves X out.
   */
  chromosomes: string[] | null;
  /**
   * A part of the genome to show first: a chromosome, "7" or "chr7", or a
   * locus, "chr7:50000000-60000000". null (the default) shows the whole
   * genome.
   */
  region: string | null;
  /**
   * What colours the marks: "value" (the default for segments and the
   * only one for a matrix), a diverging scale around 0 with a colour bar; "sign" (the default for
   * bars), `gainColor` above 0 and `lossColor` below it; "group", a colour
   * per group from `meta.groupColors` or `theme.categorical`, with a
   * legend (the default for points with groups); "chromosome", the two
   * `chromColors` by turns from one chromosome to the next (the default
   * for points without groups).
   */
  colorBy: GenomeColorBy | null;
  /** The colour of gains: values above 0. */
  gainColor: string;
  /** The colour of losses: values below 0. */
  lossColor: string;
  /**
   * The colour of 0 on the diverging scale. null takes a grey that shows
   * on the theme background, and a near white in a matrix.
   */
  neutralColor: string | null;
  /**
   * The value that takes the full gain colour, and its negative the full
   * loss colour. null fits it to the data: the 98th percentile of the
   * absolute values, rounded up.
   */
  colorLimit: number | null;
  /** The legend text of gains, for `colorBy: "sign"`. */
  gainLabel: string;
  /** The legend text of losses, for `colorBy: "sign"`. */
  lossLabel: string;
  /**
   * The legend text of the rows drawn faded (`columns.highlight` of 0);
   * empty for no legend entry.
   */
  fadedLabel: string;
  /** The range of values shown, `[low, high]`; null fits it to the data. */
  yDomain: [number, number] | null;
  /** The x axis title; empty for none. */
  xLabel: string;
  /** The y axis title; empty for none. */
  yLabel: string;
  /** Horizontal lines across the plot at values, with their labels. */
  refLines: GenomeRefLine[];
  /** The thickness of a segment, in px. */
  segmentWidth: number;
  /** The diameter of a point, in px. */
  pointSize: number;
  /** The two colours of `colorBy: "chromosome"`, taken by turns. */
  chromColors: [string, string];
  /**
   * "linear" (the default) or "log", a log scale of the values, for
   * values above 0 such as the distance between two mutations. On a log
   * scale, rows at 0 or below are left out, and `yDomain` and the `y` of
   * `refLines` are values, not their logs.
   */
  yScale: "linear" | "log";
  /** Zoom with the wheel and pan by drag. */
  zoom: boolean;
  /** Where the legend goes: "top" (the default), "right", "bottom" or "none". */
  legendPosition: LegendPosition;
  /**
   * The legend title; empty takes `yLabel` for a colour bar, except in a
   * matrix, whose `yLabel` names the rows.
   */
  legendTitle: string;
  theme: Partial<PlotomicsTheme>;
}

/** The handle {@link createGenome} returns. */
export interface GenomeInstance extends PlotomicsInstance<GenomeOptions> {
  /** Show the whole genome again, as a double-click or the reset button does. */
  resetView(): void;
  /** The range of genome coordinates in view, in base pairs from the start of the first chromosome. */
  view(): [number, number];
  /** The data rect in px of the element, for a stack to line plots up. */
  plotArea(): PlotArea;
}

export const defaultGenomeOptions: GenomeOptions = {
  kind: "segments",
  assembly: "hg38",
  chromSizes: null,
  chromosomes: null,
  region: null,
  colorBy: null,
  gainColor: "#B2182B",
  lossColor: "#2166AC",
  neutralColor: null,
  colorLimit: null,
  gainLabel: "gain",
  lossLabel: "loss",
  fadedLabel: "",
  yDomain: null,
  xLabel: "",
  yLabel: "",
  refLines: [],
  segmentWidth: 3,
  pointSize: 4,
  chromColors: ["#2B5B8C", "#88AEDC"],
  yScale: "linear",
  zoom: true,
  legendPosition: "top",
  legendTitle: "",
  theme: {},
};

const SVG_NS = "http://www.w3.org/2000/svg";
/** The narrowest view, in base pairs: zooming in stops at 10 kb. */
export const MIN_SPAN = 10_000;
/** Steps of the diverging scale a segment's colour is drawn from. */
const BINS = 41;
/** The colour of 0 in a matrix when `neutralColor` is null. */
const MATRIX_NEUTRAL = "#F7F7F7";
/** Opacity of the band behind every other chromosome. */
const BAND_OPACITY = 0.55;
/** Space in px between a peak label and the marks or other labels. */
const LABEL_GAP = 4;
/** The fewest marks for which hovering a group fades the others: none past this. */
const EMPHASIS_MAX = 200_000;
/** The stretches the genome is cut in to find the points under labels. */
const REACH_BINS = 65_536;
/** The px the ends of a region's bracket reach down toward the plot. */
const REGION_TICK = 3;
/** The least width of a region's bracket, in px. */
const REGION_MIN = 7;

// Points on the GPU. A genome coordinate reaches 3.1e9, past what a float32
// holds to the base, so each point comes in two parts: `hi`, its coordinate
// in units of 65,536 bp, and `lo`, the rest. Both are exact in float32, and
// so is their distance to the view's start in the same two parts.
const POINT_VERT = `
precision highp float;
attribute float hi;
attribute float lo;
attribute float y;
attribute float key;
attribute float fade;
uniform float vHi;
uniform float vLo;
uniform float per;
uniform float left;
uniform float top;
uniform float rectH;
uniform vec2 box;
uniform vec2 dom;
uniform float size;
uniform float ratio;
varying float vKey;
varying float vFade;
void main() {
  float x = left + ((hi - vHi) * 65536.0 + (lo - vLo)) * per;
  float t = (clamp(y, dom.x, dom.y) - dom.x) / (dom.y - dom.x);
  float py = top + rectH - t * rectH;
  gl_Position = vec4(x / box.x * 2.0 - 1.0, 1.0 - py / box.y * 2.0, 0.0, 1.0);
  gl_PointSize = size * ratio;
  vKey = key;
  vFade = fade;
}
`;
const POINT_FRAG = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform sampler2D pal;
uniform float palN;
uniform float edge;
uniform float faded;
varying float vKey;
varying float vFade;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  float a = 1.0 - smoothstep(1.0 - 2.0 * edge, 1.0, r);
  if (a <= 0.0) discard;
  vec4 c = texture2D(pal, vec2((vKey + 0.5) / palN, 0.5));
  gl_FragColor = vec4(c.rgb, a * mix(1.0, faded, vFade));
}
`;

// ---------------------------------------------------------------------------
// Pure helpers (unit-tested without a DOM; see test/genome.test.ts)
// ---------------------------------------------------------------------------

/** The lowest and the highest finite value, with 0 between them. */
function valueExtent(values: ArrayLike<number>): [number, number] {
  let lo = 0;
  let hi = 0;
  for (let i = 0; i < values.length; i += 1) {
    const v = values[i] as number;
    if (!Number.isFinite(v)) continue;
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  return [lo, hi];
}

/**
 * The range of values shown when none is given: from the lowest to the
 * highest finite value with 0 in it, out to the round ticks just past
 * them. [-1, 1] with no value.
 */
export function valueRange(values: ArrayLike<number>): [number, number] {
  let lo = 0;
  let hi = 0;
  let any = false;
  for (let i = 0; i < values.length; i += 1) {
    const v = values[i] as number;
    if (!Number.isFinite(v)) continue;
    any = true;
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  if (!any || hi === lo) return [-1, 1];
  const { step } = domainTicks(lo, hi, 4);
  if (step > 0) {
    lo = Math.floor(lo / step + 1e-9) * step + 0;
    hi = Math.ceil(hi / step - 1e-9) * step + 0;
  }
  return [lo, hi];
}

/**
 * `[lo, hi]` widened so `top` px over `hi` and `bottom` px under `lo` fit
 * on an axis `length` px long, for labels over the highest mark and under
 * the lowest.
 */
export function withRoom(
  [lo, hi]: readonly [number, number],
  length: number,
  top: number,
  bottom: number,
): [number, number] {
  const span = hi - lo;
  const free = length - top - bottom;
  if (!(span > 0) || !(free > 0.25 * length)) return [lo, hi];
  const perPx = span / free;
  return [lo - bottom * perPx, hi + top * perPx];
}

/**
 * The range of a log scale over `values`, as powers of ten: from the
 * power at or under the lowest to the power at or over the highest. Only
 * finite values count; [0, 1] with none.
 */
export function logRange(values: ArrayLike<number>): [number, number] {
  let lo = Number.POSITIVE_INFINITY;
  let hi = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < values.length; i += 1) {
    const v = values[i] as number;
    if (!Number.isFinite(v)) continue;
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  if (!(hi >= lo)) return [0, 1];
  // + 0 turns -0 into 0.
  const a = Math.floor(lo + 1e-9) + 0;
  const b = Math.ceil(hi - 1e-9) + 0;
  return b > a ? [a, b] : [a, a + 1];
}

/**
 * The label of 10 to the power `k`: "1", "10" and "100", then "1k" to
 * "100k", "1M" to "100M" and "1G" up, and "0.1", "0.01" and so on under 1.
 */
export function logTickLabel(k: number): string {
  const e = Math.round(k);
  if (e < 0) return String(Number((10 ** e).toPrecision(1)));
  if (e < 3) return String(10 ** e);
  if (e < 6) return `${10 ** (e - 3)}k`;
  if (e < 9) return `${10 ** (e - 6)}M`;
  return `${10 ** (e - 9)}G`;
}

/**
 * The ticks of a log axis `length` px long from `lo` to `hi`, as powers
 * of ten: every power, or every second, third or fifth, so that the gap
 * between two ticks is at least `gap` px.
 */
export function logTicks(
  lo: number,
  hi: number,
  length: number,
  gap: number,
): number[] {
  const a = Math.ceil(lo - 1e-9) + 0;
  const b = Math.floor(hi + 1e-9) + 0;
  if (b < a) return [];
  const per = length / Math.max(1e-9, hi - lo);
  const every = [1, 2, 3, 5, 10, 20].find((m) => m * per >= gap) ?? 20;
  const out: number[] = [];
  for (let e = a; e <= b; e += 1) if (e % every === 0) out.push(e);
  return out.length ? out : [a];
}

/**
 * The part of the genome a region names: a chromosome, "7" or "chr7", or
 * a locus, "chr7:50,000,000-60,000,000". Commas, underscores, or dots
 * between groups of three digits ("55.000.000") split the thousands. null
 * when it names none of `layout`'s chromosomes, a position does not read
 * as whole base pairs, or its range is empty.
 */
export function regionRange(
  layout: GenomeLayout,
  region: string | null | undefined,
): [number, number] | null {
  if (!region) return null;
  const m = /^\s*([^:\s]+)\s*(?::\s*([\d,._]+)\s*-\s*([\d,._]+))?\s*$/.exec(
    region,
  );
  if (!m) return null;
  const c = chromIndex(layout, m[1]);
  if (c < 0) return null;
  const start = layout.offsets[c] as number;
  if (m[2] === undefined || m[3] === undefined) {
    return [start, layout.offsets[c + 1] as number];
  }
  const num = (s: string) =>
    /^\d{1,3}(\.\d{3})+$/.test(s)
      ? Number(s.replace(/\./g, ""))
      : s.includes(".")
        ? Number.NaN
        : Number(s.replace(/[,_]/g, ""));
  const p0 = num(m[2]);
  const p1 = num(m[3]);
  if (!Number.isFinite(p0) || !Number.isFinite(p1)) return null;
  const a = genomePosition(layout, c, p0);
  const b = genomePosition(layout, c, p1);
  if (!(b > a)) return null;
  return [a, b];
}

/** A label to place: where it points and what it says. */
export interface PeakLabel {
  /** The px along the axis it points at. */
  x: number;
  /** The px across the axis of the end of the mark it points at. */
  tip: number;
  /** 1 to sit over the marks, -1 to sit under them. */
  side: 1 | -1;
  text: string;
  /** Its width in px. */
  width: number;
  /**
   * The px across the axis where its leader starts, such as the top of
   * its own point. Left out, the leader starts at the end of the outermost
   * mark at `x`, as for bars.
   */
  anchor?: number;
}

/**
 * A label placed by {@link placePeakLabels}: its item, its box in px, and
 * its leader line from the mark (`ax`, `ay`) to the label (`bx`, `by`).
 */
export interface PlacedPeakLabel {
  index: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  ax: number;
  ay: number;
  bx: number;
  by: number;
}

/** A box in px, from its top left to its bottom right corner. */
export interface PxBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

function boxesMeet(a: PxBox, b: PxBox, gap: number): boolean {
  return (
    a.x0 < b.x1 + gap &&
    b.x0 < a.x1 + gap &&
    a.y0 < b.y1 + gap &&
    b.y0 < a.y1 + gap
  );
}

/** Whether the line from (ax, ay) to (bx, by) passes within `gap` of `box`. */
function lineMeetsBox(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  box: PxBox,
  gap: number,
): boolean {
  const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay)));
  for (let k = 0; k <= n; k += 1) {
    const x = ax + ((bx - ax) * k) / n;
    const y = ay + ((by - ay) * k) / n;
    if (
      x > box.x0 - gap &&
      x < box.x1 + gap &&
      y > box.y0 - gap &&
      y < box.y1 + gap
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Place labels over (or under) the marks they point at, clear of each
 * other, of `avoid` and of the marks. `reach(x0, x1, side)` gives the px
 * across the axis of the outermost mark between `x0` and `x1` on a side:
 * the top of the highest mark over the axis for side 1, the bottom of the
 * lowest under it for side -1. The spots of a label are over the marks
 * under it, at its point and a little to each side, in `rows` rows, inside
 * `area`; none is more than `rows` rows out from where its leader starts,
 * so a label does not climb over a tall mark far from its own. Of the free
 * spots it takes the one with the shortest leader. A line leads from the
 * end of the mark, or from `anchor`, to the label, and no line crosses
 * another label. The labels go in the order given, so the first ones have
 * first choice; one with no free spot is left out.
 */
export function placePeakLabels(
  items: readonly PeakLabel[],
  height: number,
  area: PxBox,
  reach: (x0: number, x1: number, side: 1 | -1) => number,
  avoid: readonly PxBox[] = [],
  rows = 3,
): PlacedPeakLabel[] {
  const placed: PlacedPeakLabel[] = [];
  const taken: PxBox[] = [...avoid];
  items.forEach((it, index) => {
    const w = it.width;
    if (!(w > 0) || w > area.x1 - area.x0) return;
    // The leader starts at its anchor, else at the end of the outermost
    // mark at the point.
    const end = reach(it.x, it.x, it.side);
    const ay =
      it.anchor ??
      (it.side === 1 ? Math.min(it.tip, end) : Math.max(it.tip, end));
    const farthest = rows * (height + LABEL_GAP);
    const shifts = [0, 0.6, -0.6, 1.2, -1.2, 1.8, -1.8].map((k) => k * w);
    const spots: { box: PxBox; bx: number; by: number; length: number }[] = [];
    for (let row = 0; row < rows; row += 1) {
      for (const dx of shifts) {
        let x0 = it.x + dx - w / 2;
        x0 = Math.min(Math.max(x0, area.x0), area.x1 - w);
        const x1 = x0 + w;
        const edge = reach(x0 - LABEL_GAP, x1 + LABEL_GAP, it.side);
        const base =
          it.side === 1
            ? Math.min(edge, it.tip, ay) - LABEL_GAP
            : Math.max(edge, it.tip, ay) + LABEL_GAP;
        const off = row * (height + LABEL_GAP);
        const y0 = it.side === 1 ? base - height - off : base + off;
        const box = { x0, y0, x1, y1: y0 + height };
        if (box.y0 < area.y0 || box.y1 > area.y1) continue;
        const bx = Math.min(Math.max(it.x, x0 + 2), x1 - 2);
        const by = it.side === 1 ? box.y1 : box.y0;
        if (Math.abs(by - ay) > farthest) continue;
        spots.push({ box, bx, by, length: Math.hypot(bx - it.x, by - ay) });
      }
    }
    spots.sort((a, b) => a.length - b.length);
    for (const { box, bx, by } of spots) {
      if (taken.some((t) => boxesMeet(t, box, LABEL_GAP))) continue;
      if (
        placed.some(
          (p) =>
            lineMeetsBox(p.ax, p.ay, p.bx, p.by, box, 2) ||
            lineMeetsBox(it.x, ay, bx, by, p, 2),
        )
      ) {
        continue;
      }
      placed.push({ index, ...box, ax: it.x, ay, bx, by });
      taken.push(box);
      return;
    }
  });
  return placed;
}

// ---------------------------------------------------------------------------
// Model: the rows on the genome axis
// ---------------------------------------------------------------------------

interface GenomeModel {
  /** The marks: one per row the genome has. */
  n: number;
  /** The row of each mark. */
  row: Uint32Array;
  /** The genome coordinates of the start and the end of each mark. */
  g0: Float64Array;
  g1: Float64Array;
  /** The chromosome of each mark, an index of the layout. */
  chrom: Uint16Array;
  /** The value of each mark on the value axis: its log on a log scale. */
  val: Float64Array;
  /** The value of each mark as given, on a log scale; null otherwise. */
  raw: Float64Array | null;
  /** The group of each mark, -1 for none; null without groups. */
  group: Int32Array | null;
  groups: string[];
  /** 1 to draw the mark in full, 0 faded; null for all in full. */
  strong: Uint8Array | null;
  /** The labels to place. */
  labels: { g: number; value: number; text: string }[];
  /** The stretches of the genome to mark over the plot. */
  regions: { g0: number; g1: number; text: string }[];
}

function groupsOf(col: ArrayLike<unknown> | undefined, given: unknown) {
  if (Array.isArray(given) && given.length) {
    return given.filter((g) => g != null).map((g) => String(g));
  }
  if (!col) return [];
  const seen = new Set<string>();
  for (let i = 0; i < col.length; i += 1) {
    const g = col[i];
    if (g == null || g === "") continue;
    seen.add(String(g));
  }
  return [...seen];
}

/**
 * The genome drawn for `data`: `chromosomes` when given, else every
 * chromosome of the genome, without Y and the mitochondrial chromosome
 * when no row is on them, and for points without X too.
 */
function layoutFor(data: PlotomicsData, opts: GenomeOptions): GenomeLayout {
  const sizes = pickChromosomes(
    genomeSizes(opts.assembly, opts.chromSizes),
    opts.chromosomes,
  );
  const full = genomeLayout(sizes);
  if (opts.chromosomes?.length) return full;
  const optional = (
    opts.kind === "points" ? ["X", "Y", "M"] : ["Y", "M"]
  ).filter((k) => full.index.has(k));
  if (!optional.length) return full;
  const col = data.columns.chrom as ArrayLike<unknown> | undefined;
  const used = new Set<string>();
  if (col) {
    const seen = new Set<unknown>();
    for (let i = 0; i < col.length; i += 1) {
      const c = col[i];
      if (seen.has(c)) continue;
      seen.add(c);
      const k = chromIndex(full, c);
      if (k >= 0) used.add(chromKey(full.names[k]));
    }
  }
  const drop = new Set(optional.filter((k) => !used.has(k)));
  if (!drop.size) return full;
  const keep = full.names.filter((n) => !drop.has(chromKey(n)));
  return genomeLayout(pickChromosomes(sizes, keep));
}

function buildModel(
  data: PlotomicsData,
  layout: GenomeLayout,
  log = false,
): GenomeModel {
  const chromCol = (data.columns.chrom ?? []) as ArrayLike<unknown>;
  const total = chromCol.length;
  const start = numbers(data.columns.start as ArrayLike<unknown>);
  const endCol = data.columns.end as ArrayLike<unknown> | undefined;
  const end = endCol && endCol.length === total ? numbers(endCol) : start;
  const value = numbers(data.columns.value as ArrayLike<unknown>);
  const hiCol = data.columns.highlight as ArrayLike<unknown> | undefined;
  const hi = hiCol && hiCol.length === total ? numbers(hiCol) : null;
  const groupCol = data.columns.group as ArrayLike<unknown> | undefined;
  const groups = groupsOf(groupCol, data.meta?.groups);
  const groupIndex = new Map(groups.map((g, k) => [g, k]));
  const hasGroups = !!groupCol && groupCol.length === total && groups.length;

  // A name seen once is looked up once: a column holds few distinct names.
  const cache = new Map<unknown, number>();
  const keep = new Uint32Array(total);
  let n = 0;
  for (let i = 0; i < total; i += 1) {
    const s = start[i] as number;
    const v = value[i] as number;
    if (!Number.isFinite(s) || !Number.isFinite(v)) continue;
    if (log && !(v > 0)) continue;
    const name = chromCol[i];
    let c = cache.get(name);
    if (c === undefined) {
      c = chromIndex(layout, name);
      cache.set(name, c);
    }
    if (c < 0) continue;
    keep[n] = i;
    n += 1;
  }
  const row = keep.slice(0, n);
  const g0 = new Float64Array(n);
  const g1 = new Float64Array(n);
  const chrom = new Uint16Array(n);
  const val = new Float64Array(n);
  const raw = log ? new Float64Array(n) : null;
  const group = hasGroups ? new Int32Array(n) : null;
  const strong = hi ? new Uint8Array(n) : null;
  for (let s = 0; s < n; s += 1) {
    const i = row[s] as number;
    const c = cache.get(chromCol[i]) as number;
    const a = start[i] as number;
    const bRaw = end[i] as number;
    const b = Number.isFinite(bRaw) ? Math.max(a, bRaw) : a;
    chrom[s] = c;
    g0[s] = genomePosition(layout, c, a);
    g1[s] = genomePosition(layout, c, b);
    val[s] = log ? Math.log10(value[i] as number) : (value[i] as number);
    if (raw) raw[s] = value[i] as number;
    if (group && groupCol) {
      const g = groupCol[i];
      group[s] = g == null ? -1 : (groupIndex.get(String(g)) ?? -1);
    }
    if (strong && hi) strong[s] = (hi[i] as number) > 0 ? 1 : 0;
  }

  const meta = data.meta ?? {};
  const lc = meta.labelChrom as ArrayLike<unknown> | undefined;
  const lp = meta.labelPos as ArrayLike<unknown> | undefined;
  const lt = meta.labelText as ArrayLike<unknown> | undefined;
  const lv = meta.labelValue as ArrayLike<unknown> | undefined;
  const labels: GenomeModel["labels"] = [];
  if (lc && lp && lt) {
    const m = Math.min(lc.length, lp.length, lt.length);
    for (let k = 0; k < m; k += 1) {
      const c = chromIndex(layout, lc[k]);
      const p = Number(lp[k]);
      const text = lt[k] == null ? "" : String(lt[k]);
      let v = lv ? Number(lv[k]) : 0;
      if (c < 0 || !Number.isFinite(p) || !text) continue;
      // A log axis has no place for a value of 0 or below.
      if (log && !(v > 0)) continue;
      if (log) v = Math.log10(v);
      labels.push({
        g: genomePosition(layout, c, p),
        value: Number.isFinite(v) ? v : 0,
        text,
      });
    }
  }
  const regions: GenomeModel["regions"] = [];
  const rc = meta.regionChrom as ArrayLike<unknown> | undefined;
  const rs = meta.regionStart as ArrayLike<unknown> | undefined;
  const re = meta.regionEnd as ArrayLike<unknown> | undefined;
  const rt = meta.regionText as ArrayLike<unknown> | undefined;
  if (rc && rs && re) {
    const m = Math.min(rc.length, rs.length, re.length);
    for (let k = 0; k < m; k += 1) {
      const c = chromIndex(layout, rc[k]);
      const a = Number(rs[k]);
      const b = Number(re[k]);
      if (c < 0 || !Number.isFinite(a) || !Number.isFinite(b)) continue;
      const text = rt?.[k] == null ? "" : String(rt[k]);
      regions.push({
        g0: genomePosition(layout, c, Math.min(a, b)),
        g1: genomePosition(layout, c, Math.max(a, b)),
        text,
      });
    }
  }
  return {
    n,
    row,
    g0,
    g1,
    chrom,
    val,
    raw,
    group,
    groups,
    strong,
    labels,
    regions,
  };
}

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

function mergeOptions(
  base: GenomeOptions,
  next?: Partial<GenomeOptions>,
): GenomeOptions {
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

const isRange = (d: unknown): d is [number, number] =>
  Array.isArray(d) &&
  d.length === 2 &&
  Number.isFinite(d[0]) &&
  Number.isFinite(d[1]) &&
  (d[1] as number) > (d[0] as number);

const createUntitled: PlotomicsFactory<GenomeOptions, GenomeInstance> = (
  el,
  initial,
) => {
  let opts = mergeOptions(defaultGenomeOptions, initial.options);
  let theme = resolveTheme(opts.theme);
  let sizes = textSizes(theme);
  let data: PlotomicsData = initial.data ?? { columns: {} };
  let layout = layoutFor(data, opts);
  let model = buildModel(data, layout, opts.yScale === "log");
  let home: [number, number] = [0, Math.max(1, layout.total)];
  // The regions already named in a console warning, so each is named once.
  const warnedRegions = new Set<string>();
  /** The view `opts.region` names, held to the genome; the genome if none. */
  function regionView(): [number, number] {
    const r = regionRange(layout, opts.region);
    const given = opts.region;
    if (!r && given && layout.total > 0 && !warnedRegions.has(given)) {
      warnedRegions.add(given);
      console.warn(
        `plotomics genome: region "${given}" names no part of the genome drawn; it shows the whole genome. Write a chromosome, as "chr7", or a locus, as "chr7:50,000,000-60,000,000".`,
      );
    }
    return clampView(r ?? [...home]);
  }
  let view: [number, number] = regionView();
  let limit = 1;
  let values: [number, number] = [-1, 1];

  let width = 0;
  let height = 0;
  const margin = { top: 6, right: 8, bottom: 6, left: 8 };
  let legendBox: LegendBox | null = null;
  let rampBox: RampLegendBox | null = null;
  let hoverMark = -1;
  const gradId = uniqueId("plotomics-genome-cb");

  el.style.position = el.style.position || "relative";
  const canvas = document.createElement("canvas");
  canvas.style.cssText = "position:absolute;left:0;top:0;display:block;";
  const svg = document.createElementNS(SVG_NS, "svg") as SVGSVGElement;
  svg.style.cssText =
    "position:absolute;inset:0;pointer-events:none;overflow:visible;";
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
  // A change of emphasis moves no mark, so it keeps the map of hover hits.
  const emphasis = createEmphasis(() => draw(true));

  const isMatrix = () => opts.kind === "matrix";
  function colorBy(): GenomeColorBy {
    if (isMatrix()) return "value";
    if (opts.colorBy) return opts.colorBy;
    if (opts.kind === "bars") return "sign";
    if (opts.kind === "points") return model.group ? "group" : "chromosome";
    return "value";
  }
  const zoomed = () => view[0] > home[0] + 1 || view[1] < home[1] - 1;
  const canZoom = () => opts.zoom && model.n > 0 && layout.total > 0;

  /**
   * The lowest and the highest value, 0 among them, and on a linear scale
   * before they are rounded out to a tick: where the axis ends on a side
   * with labels.
   */
  let extent: [number, number] = [0, 0];
  function fitValues() {
    limit =
      opts.colorLimit != null && opts.colorLimit > 0
        ? opts.colorLimit
        : fittedLimit(model.val);
    values =
      opts.yScale === "log" ? logRange(model.val) : valueRange(model.val);
    extent = opts.yScale === "log" ? values : valueExtent(model.val);
    // Points keep their reference lines in view, such as the line at
    // p = 5e-8 over a GWAS with no variant that reaches it.
    if (opts.kind === "points") {
      for (const r of refLines()) {
        values = [Math.min(values[0], r.y), Math.max(values[1], r.y)];
        extent = [Math.min(extent[0], r.y), Math.max(extent[1], r.y)];
      }
    }
    // A label whose value is past the data keeps its mark in view.
    for (const l of model.labels) {
      extent = [Math.min(extent[0], l.value), Math.max(extent[1], l.value)];
    }
  }
  fitValues();

  // ---- geometry: the data rect in the plot box ----
  const rectW = () => Math.max(1, width - margin.left - margin.right);
  const rectH = () => Math.max(1, height - margin.top - margin.bottom);
  const xOf = (g: number) =>
    margin.left + ((g - view[0]) / (view[1] - view[0])) * rectW();
  const labelH = () => Math.ceil(1.25 * sizes.label);
  /** The lane over the plot for the brackets of `meta.region*`; 0 without. */
  const laneH = () =>
    model.regions.length && !isMatrix()
      ? Math.ceil(1.25 * sizes.small) + REGION_TICK + 5
      : 0;
  /** The values shown: those given, else the data's with room for labels. */
  /** `yDomain` on the value axis: its logs on a log scale. */
  function givenDomain(): [number, number] | null {
    if (!isRange(opts.yDomain)) return null;
    if (opts.yScale !== "log") return opts.yDomain;
    const [a, b] = opts.yDomain;
    return a > 0 && b > 0 ? [Math.log10(a), Math.log10(b)] : null;
  }
  function valueDomain(): [number, number] {
    const given = givenDomain();
    if (given) return given;
    // Room for a whole point at either end.
    const edge =
      opts.kind === "points" ? Math.max(0.5, opts.pointSize / 2) + 1 : 0;
    if (!model.labels.length) {
      return edge ? withRoom(values, rectH(), edge, edge) : values;
    }
    // On a side with labels, the axis ends at the outermost value and
    // takes a row of labels past it, with the point under the label.
    const up = model.labels.some((l) => l.value >= 0);
    const down = model.labels.some((l) => l.value < 0);
    const room = labelH() + 2 * LABEL_GAP + edge;
    const ends: [number, number] =
      extent[1] > extent[0]
        ? [down ? extent[0] : values[0], up ? extent[1] : values[1]]
        : values;
    return withRoom(ends, rectH(), up ? room : edge, down ? room : edge);
  }
  const yOf = (v: number) => {
    const [d0, d1] = valueDomain();
    const c = v < d0 ? d0 : v > d1 ? d1 : v;
    return margin.top + rectH() - ((c - d0) / (d1 - d0)) * rectH();
  };

  // ---- colours ----
  function groupColors(): string[] {
    const given = data.meta?.groupColors;
    if (Array.isArray(given) && given.length >= model.groups.length) {
      return given.slice(0, model.groups.length).map((c) => String(c));
    }
    return categoricalColors(theme.categorical, model.groups.length);
  }
  /** The colours of the diverging scale, low to high. */
  let steps: string[] = [];
  function fitColours() {
    const rgb = (c: string | null, fallback: number[]) => {
      const b = c ? colourBytes(c, el) : null;
      return b ? [b[0], b[1], b[2]] : fallback;
    };
    // A matrix fills its cells, so 0 is near white there, as in a heatmap.
    const neutral =
      opts.neutralColor ??
      (opts.kind === "matrix" ? MATRIX_NEUTRAL : MISSING_GREY);
    const mid = rgb(neutral, [187, 187, 187]);
    steps = divergingSteps(
      rgb(opts.lossColor, [33, 102, 172]),
      mid,
      rgb(opts.gainColor, [178, 24, 43]),
      BINS,
    );
  }
  const rampColour = (t: number) =>
    steps[Math.max(0, Math.min(BINS - 1, Math.round(t * (BINS - 1))))] ??
    MISSING_GREY;
  /** The colour key of mark `s`: an index into `palette()`. */
  function colourKey(s: number): number {
    const v = model.val[s] as number;
    switch (colorBy()) {
      case "group": {
        const g = model.group ? (model.group[s] as number) : -1;
        return g >= 0 ? g : model.groups.length;
      }
      case "sign":
        return v >= 0 ? 0 : 1;
      case "chromosome":
        return (model.chrom[s] as number) % 2;
      default: {
        const t = 0.5 + v / (2 * limit);
        return Math.max(0, Math.min(BINS - 1, Math.round(t * (BINS - 1))));
      }
    }
  }
  function palette(): string[] {
    switch (colorBy()) {
      case "group":
        return [...groupColors(), theme.muted];
      case "sign":
        return [opts.gainColor, opts.lossColor];
      case "chromosome":
        return [
          opts.chromColors?.[0] ?? "#2B5B8C",
          opts.chromColors?.[1] ?? "#88AEDC",
        ];
      default:
        return steps;
    }
  }
  const active = () =>
    model.group && model.n <= EMPHASIS_MAX ? emphasis.active : null;
  function fadedOf(s: number): boolean {
    if (model.strong && model.strong[s] === 0) return true;
    const on = active();
    if (on === null || !model.group) return false;
    const g = model.group[s] as number;
    return (g >= 0 ? model.groups[g] : null) !== on;
  }

  // ---- legend ----
  function legendItems(): LegendItem[] {
    const out: LegendItem[] = [];
    if (colorBy() === "group") {
      const colors = groupColors();
      model.groups.forEach((g, k) => {
        out.push({ key: g, label: g, color: colors[k] ?? theme.muted });
      });
    } else if (colorBy() === "sign") {
      let up = false;
      let down = false;
      for (let s = 0; s < model.n; s += 1) {
        if ((model.val[s] as number) >= 0) up = true;
        else down = true;
        if (up && down) break;
      }
      if (up && opts.gainLabel) {
        out.push({ key: "gain", label: opts.gainLabel, color: opts.gainColor });
      }
      if (down && opts.lossLabel) {
        out.push({ key: "loss", label: opts.lossLabel, color: opts.lossColor });
      }
    }
    if (opts.fadedLabel && model.strong?.includes(0)) {
      out.push({ key: "faded", label: opts.fadedLabel, color: theme.muted });
    }
    return out;
  }

  // ---- ticks and margins ----
  const tw = (s: string, size = sizes.label) =>
    textWidth(s, size, theme.fontFamily);
  function valueTicks() {
    const [d0, d1] = valueDomain();
    // Ticks inside the data's range, not in the room kept for labels.
    const given = givenDomain() !== null;
    const lo = given ? d0 : Math.max(d0, values[0]);
    const hi = given ? d1 : Math.min(d1, values[1]);
    const len = (rectH() * (hi - lo)) / (d1 - d0);
    if (opts.yScale === "log") {
      const ticks = logTicks(lo, hi, len, 1.8 * sizes.label);
      return { ticks, labels: ticks.map(logTickLabel) };
    }
    const t = fitDomainTicks(lo, hi, len, {
      maxCount: 5,
      minGapPx: 1.8 * sizes.label,
      endGapPx: sizes.label + 2,
    });
    return { ticks: t.ticks, labels: formatTicks(t.ticks, t.step) };
  }
  /** Whether the axis names the chromosomes, else gives positions. */
  function namesMode(): boolean {
    const c0 = chromAt(layout, view[0] + 1);
    const c1 = chromAt(layout, view[1] - 1);
    return c1 - c0 + 1 > 3;
  }
  /** The reference lines, with `y` on the value axis. */
  function refLines(): GenomeRefLine[] {
    const log = opts.yScale === "log";
    const out: GenomeRefLine[] = [];
    for (const r of opts.refLines ?? []) {
      const y = r ? Number(r.y) : Number.NaN;
      if (!Number.isFinite(y) || (log && !(y > 0))) continue;
      out.push({ ...r, y: log ? Math.log10(y) : y });
    }
    return out;
  }

  /** The baseline of the y title, turned a quarter turn. */
  const yTitleX = () => Math.round(3 + sizes.axisTitle);

  /** Size the margins for the axes, the titles and the legend. */
  function fitMargins() {
    const ax = axisStyle(theme);
    const tick = ax.tickLength + ax.tickPadding;
    const titleRoom = (s: string) => (s ? 1.4 * sizes.axisTitle + 2 : 0);
    const where = opts.legendPosition;
    legendBox = null;
    rampBox = null;
    if (where !== "none" && model.n > 0) {
      const maxWidth = where === "right" ? 0.35 * width : width - 16;
      const maxHeight = where === "right" ? height - 8 : 0.35 * height;
      if (colorBy() === "value") {
        const box = layoutRampLegend({
          position: where,
          color: rampColour,
          ticks: linearRampTicks(-limit, limit),
          title: opts.legendTitle || (isMatrix() ? "" : opts.yLabel),
          maxWidth,
          maxHeight,
          theme,
        });
        rampBox = box.width > 0 && box.height > 0 ? box : null;
      } else {
        const items = legendItems();
        if (items.length) {
          const box = layoutLegend({
            items,
            title: opts.legendTitle,
            position: where,
            shape: "square",
            maxWidth,
            maxHeight,
            theme,
          });
          legendBox = box.width > 0 && box.height > 0 ? box : null;
        }
      }
    }
    const lb = legendBox ?? rampBox;
    const lw = lb && where === "right" ? lb.width + 12 : 0;
    const lt = lb && where === "top" ? lb.height + 8 : 0;
    const lbot = lb && where === "bottom" ? lb.height + 8 : 0;
    const half = Math.ceil(0.6 * sizes.label);
    if (isMatrix()) {
      fitMatrixMargins(tick, titleRoom, lw, lt, lbot, half);
      return;
    }
    margin.top = 4 + half + lt + laneH();
    margin.bottom =
      tick + Math.ceil(1.3 * sizes.label) + titleRoom(opts.xLabel) + lbot;
    let widest = 0;
    for (const s of valueTicks().labels) widest = Math.max(widest, tw(s));
    // The y title's letters reach 0.3 of its size right of its baseline.
    const yTitle = opts.yLabel ? yTitleX() + 0.3 * sizes.axisTitle + 4 : 0;
    margin.left = Math.ceil(tick + widest + yTitle + 2);
    let refRoom = 0;
    for (const r of refLines()) {
      if (r.label) refRoom = Math.max(refRoom, tw(r.label, sizes.small) + 6);
    }
    // The last name or tick label may be centred on the right end.
    margin.right = Math.max(8, half, Math.ceil(refRoom)) + lw;
    margin.left = Math.min(margin.left, Math.floor(0.45 * width));
    margin.bottom = Math.min(margin.bottom, Math.floor(0.6 * height));
  }

  // ---- matrix: one row per group ----
  /** The px of the strip of chromosome shades over a matrix. */
  const STRIP = 6;
  const matrixRows = () => Math.max(1, model.groups.length);
  const rowH = () => rectH() / matrixRows();
  /** The row of mark `s` in a matrix, -1 for none. */
  const rowOf = (s: number) => (model.group ? (model.group[s] as number) : 0);
  /** Whether each row of a matrix is tall enough for its name. */
  const rowNamesFit = () =>
    model.groups.length > 0 && rowH() >= 1.15 * sizes.label;
  function fitMatrixMargins(
    tick: number,
    titleRoom: (s: string) => number,
    lw: number,
    lt: number,
    lbot: number,
    half: number,
  ) {
    // The genome axis above the rows: names, ticks and the strip.
    margin.top =
      4 +
      lt +
      titleRoom(opts.xLabel) +
      Math.ceil(1.3 * sizes.label) +
      tick +
      STRIP +
      2;
    margin.bottom = 6 + lbot;
    const yTitle = opts.yLabel ? yTitleX() + 0.3 * sizes.axisTitle + 4 : 0;
    let names = 0;
    if (rowNamesFit()) {
      let widest = 0;
      for (const g of model.groups) widest = Math.max(widest, tw(g));
      names = Math.min(Math.ceil(widest + 6), Math.floor(0.3 * width));
    }
    margin.left = Math.max(8, Math.ceil(names + yTitle + 2));
    margin.right = Math.max(8, half) + lw;
    margin.left = Math.min(margin.left, Math.floor(0.45 * width));
    margin.top = Math.min(margin.top, Math.floor(0.6 * height));
  }
  /** The offscreen image of a matrix: one pixel per row of pixels and column. */
  let matrixCanvas: HTMLCanvasElement | null = null;
  function drawMatrix(ctx: CanvasRenderingContext2D) {
    const k = dpr();
    const W = Math.max(1, Math.round(rectW() * k));
    const rows = matrixRows();
    // Rows thinner than a pixel share one: as many image rows as pixels.
    const H = Math.max(1, Math.min(rows, Math.round(rectH() * k)));
    const best = new Float32Array(W * H).fill(Number.NaN);
    const [v0, v1] = view;
    const per = W / (v1 - v0);
    for (let s = 0; s < model.n; s += 1) {
      const r = rowOf(s);
      if (r < 0) continue;
      const a = model.g0[s] as number;
      const b = model.g1[s] as number;
      if (b < v0 || a > v1) continue;
      const c0 = Math.max(0, Math.floor((a - v0) * per));
      const c1 = Math.min(W - 1, Math.max(c0, Math.ceil((b - v0) * per) - 1));
      const v = model.val[s] as number;
      const av = Math.abs(v);
      const off = Math.min(H - 1, Math.floor((r * H) / rows)) * W;
      for (let c = c0; c <= c1; c += 1) {
        const cur = best[off + c] as number;
        if (!(Math.abs(cur) >= av)) best[off + c] = v;
      }
    }
    const lut = new Uint8ClampedArray(4 * BINS);
    steps.forEach((col, i) => {
      const b = colourBytes(col, el) ?? [187, 187, 187, 255];
      lut.set([b[0], b[1], b[2], 255], 4 * i);
    });
    const img = new ImageData(W, H);
    const px = img.data;
    for (let i = 0; i < W * H; i += 1) {
      const v = best[i] as number;
      if (Number.isNaN(v)) continue;
      const t = 0.5 + v / (2 * limit);
      const key = Math.max(0, Math.min(BINS - 1, Math.round(t * (BINS - 1))));
      px[4 * i] = lut[4 * key] as number;
      px[4 * i + 1] = lut[4 * key + 1] as number;
      px[4 * i + 2] = lut[4 * key + 2] as number;
      px[4 * i + 3] = 255;
    }
    matrixCanvas ??= document.createElement("canvas");
    matrixCanvas.width = W;
    matrixCanvas.height = H;
    matrixCanvas.getContext("2d")?.putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(matrixCanvas, margin.left, margin.top, rectW(), rectH());
    ctx.imageSmoothingEnabled = true;
    // A line of the background between two chromosomes.
    if (setCanvasColour(ctx, "strokeStyle", theme.background, el)) {
      ctx.lineWidth = 1;
      ctx.beginPath();
      const c0 = Math.max(0, chromAt(layout, view[0]));
      const c1 = chromAt(layout, view[1]);
      for (let c = c0 + 1; c <= c1; c += 1) {
        const g = layout.offsets[c] as number;
        if (g <= view[0] || g >= view[1]) continue;
        const x = Math.round(xOf(g)) + 0.5;
        ctx.moveTo(x, margin.top);
        ctx.lineTo(x, margin.top + rectH());
      }
      ctx.stroke();
    }
  }
  /** The strip of two shades over a matrix, one per chromosome. */
  function drawStrip(ctx: CanvasRenderingContext2D) {
    const y = margin.top - STRIP - 1;
    const c0 = Math.max(0, chromAt(layout, view[0]));
    const c1 = chromAt(layout, view[1]);
    for (let c = c0; c <= c1; c += 1) {
      const colour = c % 2 === 0 ? theme.muted : theme.grid;
      if (!setCanvasColour(ctx, "fillStyle", colour, el)) continue;
      const x0 = Math.max(margin.left, xOf(layout.offsets[c] as number));
      const x1 = Math.min(
        margin.left + rectW(),
        xOf(layout.offsets[c + 1] as number),
      );
      if (x1 > x0) ctx.fillRect(x0, y, x1 - x0, STRIP);
    }
  }
  /** The marks of each row of a matrix, by start; built on hover. */
  let rowMarks: { start: Int32Array; idx: Int32Array } | null = null;
  function buildRowMarks() {
    const rows = matrixRows();
    const start = new Int32Array(rows + 1);
    for (let s = 0; s < model.n; s += 1) {
      const r = rowOf(s);
      if (r >= 0) start[r + 1] = (start[r + 1] as number) + 1;
    }
    for (let r = 0; r < rows; r += 1) {
      start[r + 1] = (start[r + 1] as number) + (start[r] as number);
    }
    const fill = start.slice(0, rows);
    const idx = new Int32Array(start[rows] as number);
    for (let s = 0; s < model.n; s += 1) {
      const r = rowOf(s);
      if (r < 0) continue;
      idx[fill[r] as number] = s;
      fill[r] = (fill[r] as number) + 1;
    }
    for (let r = 0; r < rows; r += 1) {
      const part = idx.subarray(start[r] as number, start[r + 1] as number);
      part.sort((p, q) => (model.g0[p] as number) - (model.g0[q] as number));
    }
    return { start, idx };
  }
  /** The mark of a matrix under px (x, y): the one farthest from 0 on it. */
  function matrixMarkAt(x: number, y: number): number {
    const rows = matrixRows();
    const r = Math.min(rows - 1, Math.floor((y - margin.top) / rowH()));
    if (r < 0) return -1;
    rowMarks ??= buildRowMarks();
    const span = (view[1] - view[0]) / rectW();
    const g = view[0] + (x - margin.left) * span;
    const lo = g - span / 2;
    const hi = g + span / 2;
    const from = rowMarks.start[r] as number;
    const to = rowMarks.start[r + 1] as number;
    // The last mark that starts at or before `hi`.
    let a = from;
    let b = to - 1;
    let k = from - 1;
    while (a <= b) {
      const m = (a + b) >>> 1;
      if ((model.g0[rowMarks.idx[m] as number] as number) <= hi) {
        k = m;
        a = m + 1;
      } else b = m - 1;
    }
    let best = -1;
    for (let j = k; j >= from && j > k - 256; j -= 1) {
      const s = rowMarks.idx[j] as number;
      if ((model.g1[s] as number) < lo) continue;
      if (
        best < 0 ||
        Math.abs(model.val[s] as number) > Math.abs(model.val[best] as number)
      ) {
        best = s;
      }
    }
    return best;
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
    sizeGL();
  }

  // ---- drawing ----
  /**
   * The px of the outermost mark in each pixel column of the data rect,
   * over the axis (`up`, the top of the highest) and under it (`down`, the
   * bottom of the lowest), as last drawn; for placing labels.
   */
  let up = new Float64Array(0);
  let down = new Float64Array(0);
  /** The mark drawn at each pixel of the plot box, -1 for none; built on hover. */
  let hits: Int32Array | null = null;

  /**
   * Draw the plot. `sameMarks` keeps the map of hover hits, for a redraw
   * that changes only the emphasis: the view, size and data are as before.
   */
  function draw(sameMarks = false) {
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const k = canvas.width / Math.max(1, width);
    ctx.setTransform(k, 0, 0, k, 0, 0);
    ctx.clearRect(0, 0, width, height);
    if (!sameMarks) {
      hits = null;
      pointCols = null;
      rowMarks = null;
    }
    resetButton.place(
      { left: margin.left, top: margin.top, width: rectW(), height: rectH() },
      theme,
    );
    resetButton.show(canZoom() && zoomed());
    const W = Math.ceil(rectW());
    up = new Float64Array(W).fill(Number.POSITIVE_INFINITY);
    down = new Float64Array(W).fill(Number.NEGATIVE_INFINITY);
    ctx.save();
    ctx.beginPath();
    ctx.rect(margin.left, margin.top, rectW(), rectH());
    ctx.clip();
    if (!isMatrix()) {
      drawBands(ctx);
      drawGrid(ctx);
    }
    const points = opts.kind === "points";
    if (model.n > 0) {
      if (isMatrix()) drawMatrix(ctx);
      else if (opts.kind === "bars") drawBars(ctx);
      else if (points) drawPoints(ctx);
      else drawSegments(ctx);
    }
    if (!points || model.n === 0) clearGL();
    ctx.restore();
    if (isMatrix()) drawStrip(ctx);
    drawOverlay();
    drawHover();
  }

  /** Every other chromosome in a light band, the whole height of the plot. */
  function drawBands(ctx: CanvasRenderingContext2D) {
    if (!setCanvasColour(ctx, "fillStyle", theme.grid, el)) return;
    ctx.globalAlpha = BAND_OPACITY;
    const c0 = Math.max(0, chromAt(layout, view[0]));
    const c1 = chromAt(layout, view[1]);
    for (let c = c0; c <= c1; c += 1) {
      if (c % 2 === 0) continue;
      const x0 = xOf(layout.offsets[c] as number);
      const x1 = xOf(layout.offsets[c + 1] as number);
      ctx.fillRect(x0, margin.top, x1 - x0, rectH());
    }
    ctx.globalAlpha = 1;
  }

  function drawGrid(ctx: CanvasRenderingContext2D) {
    const ax = axisStyle(theme);
    if (!setCanvasColour(ctx, "strokeStyle", ax.gridColor, el)) return;
    ctx.globalAlpha = ax.gridOpacity;
    ctx.lineWidth = ax.gridWidth;
    ctx.beginPath();
    for (const t of valueTicks().ticks) {
      if (t === 0) continue;
      const y = Math.round(yOf(t)) + 0.5;
      ctx.moveTo(margin.left, y);
      ctx.lineTo(margin.left + rectW(), y);
    }
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  /**
   * Fill the paths of each key in its colour: key `k` takes `colours[k]`,
   * and key `k + colours.length` the same colour faded. Faded marks go
   * first, so the marks in full colour show over them.
   */
  function fillPaths(
    ctx: CanvasRenderingContext2D,
    paths: (Path2D | null)[],
    colours: string[],
  ) {
    const m = colours.length;
    for (const faded of [true, false]) {
      for (let key = 0; key < m; key += 1) {
        const path = paths[key + (faded ? m : 0)];
        if (!path) continue;
        if (!setCanvasColour(ctx, "fillStyle", colours[key], el)) continue;
        ctx.globalAlpha = faded ? FADED_OPACITY : 1;
        ctx.fill(path);
      }
    }
    ctx.globalAlpha = 1;
  }

  function drawSegments(ctx: CanvasRenderingContext2D) {
    const colours = palette();
    const m = colours.length;
    const paths: (Path2D | null)[] = new Array(2 * m).fill(null);
    const W = Math.ceil(rectW());
    const H = Math.ceil(rectH()) + 1;
    // The key last drawn at each pixel of a narrow segment, plus one.
    const stamp = new Uint16Array(W * H);
    const half = Math.max(0.5, opts.segmentWidth / 2);
    const L = margin.left;
    const R = margin.left + rectW();
    const T = margin.top;
    const [v0, v1] = view;
    const per = rectW() / (v1 - v0);
    for (let s = 0; s < model.n; s += 1) {
      const a = model.g0[s] as number;
      const b = model.g1[s] as number;
      if (b < v0 || a > v1) continue;
      let x0 = L + (a - v0) * per;
      let x1 = L + (b - v0) * per;
      if (x0 < L) x0 = L;
      if (x1 > R) x1 = R;
      const y = yOf(model.val[s] as number);
      const key = colourKey(s) + (fadedOf(s) ? m : 0);
      const col = Math.min(W - 1, Math.max(0, Math.floor(x0 - L)));
      const top = y - half;
      if (top < (up[col] as number)) up[col] = top;
      if (y + half > (down[col] as number)) down[col] = y + half;
      if (x1 - x0 < 1.5) {
        const px = col * H + Math.max(0, Math.min(H - 1, Math.round(y - T)));
        if (stamp[px] === key + 1) continue;
        stamp[px] = key + 1;
        x1 = x0 + 1;
      } else {
        const c1 = Math.min(W - 1, Math.floor(x1 - L));
        for (let c = col + 1; c <= c1; c += 1) {
          if (top < (up[c] as number)) up[c] = top;
          if (y + half > (down[c] as number)) down[c] = y + half;
        }
      }
      let path = paths[key];
      if (!path) {
        path = new Path2D();
        paths[key] = path;
      }
      path.rect(x0, top, x1 - x0, 2 * half);
    }
    fillPaths(ctx, paths, colours);
  }

  function drawBars(ctx: CanvasRenderingContext2D) {
    const colours = palette();
    const m = colours.length;
    const W = Math.ceil(rectW());
    const L = margin.left;
    const R = margin.left + rectW();
    const [v0, v1] = view;
    const per = rectW() / (v1 - v0);
    const base = yOf(0);
    // Narrow bars: the farthest of each pixel column, per key and side.
    const colKey = new Int32Array(2 * W).fill(-1);
    const colEdge = new Float64Array(2 * W);
    const paths: (Path2D | null)[] = new Array(2 * m).fill(null);
    const add = (
      key: number,
      x0: number,
      x1: number,
      y0: number,
      y1: number,
    ) => {
      let path = paths[key];
      if (!path) {
        path = new Path2D();
        paths[key] = path;
      }
      path.rect(x0, Math.min(y0, y1), x1 - x0, Math.abs(y1 - y0));
    };
    for (let s = 0; s < model.n; s += 1) {
      const a = model.g0[s] as number;
      const b = model.g1[s] as number;
      if (b < v0 || a > v1) continue;
      let x0 = L + (a - v0) * per;
      let x1 = L + (b - v0) * per;
      if (x0 < L) x0 = L;
      if (x1 > R) x1 = R;
      const v = model.val[s] as number;
      const y = yOf(v);
      const key = colourKey(s) + (fadedOf(s) ? m : 0);
      const c0 = Math.min(W - 1, Math.max(0, Math.floor(x0 - L)));
      const c1 = Math.min(W - 1, Math.max(c0, Math.floor(x1 - L)));
      for (let c = c0; c <= c1; c += 1) {
        if (v >= 0 && y < (up[c] as number)) up[c] = y;
        if (v < 0 && y > (down[c] as number)) down[c] = y;
      }
      if (x1 - x0 < 1.5) {
        const slot = 2 * c0 + (v >= 0 ? 0 : 1);
        const far =
          v >= 0
            ? y < (colEdge[slot] as number)
            : y > (colEdge[slot] as number);
        // A full-colour bar wins a column over a faded one as tall.
        const old = colKey[slot] as number;
        if (old < 0 || far || (old >= m && key < m && y === colEdge[slot])) {
          colKey[slot] = key;
          colEdge[slot] = y;
        }
        continue;
      }
      add(key, x0, x1, base, y);
    }
    for (let slot = 0; slot < 2 * W; slot += 1) {
      const key = colKey[slot] as number;
      if (key < 0) continue;
      const x0 = L + (slot >> 1);
      add(key, x0, x0 + 1, base, colEdge[slot] as number);
    }
    fillPaths(ctx, paths, colours);
  }

  // ---- points: on the GPU, or on the canvas without WebGL ----
  let glCanvas: HTMLCanvasElement | null = null;
  let regl: Regl | null = null;
  let glBroken = false;
  let drawGL: DrawCommand | null = null;
  let bufHi: GLBuffer | null = null;
  let bufLo: GLBuffer | null = null;
  let bufY: GLBuffer | null = null;
  let bufKey: GLBuffer | null = null;
  let bufFade: GLBuffer | null = null;
  let palTex: Texture2D | null = null;
  /** The model whose positions and values the buffers hold. */
  let glModel: GenomeModel | null = null;
  /** What the colour keys in the buffer were made from. */
  let glKeys = "";
  /** What the next draw call hands the shaders. */
  const gl = {
    vHi: 0,
    vLo: 0,
    per: 1,
    left: 0,
    top: 0,
    rectH: 1,
    box: [1, 1] as [number, number],
    dom: [0, 1] as [number, number],
    size: 4,
    ratio: 1,
    palN: 1,
    scissor: { x: 0, y: 0, width: 1, height: 1 },
  };

  function sizeGL() {
    if (!glCanvas) return;
    glCanvas.style.width = canvas.style.width;
    glCanvas.style.height = canvas.style.height;
    glCanvas.width = canvas.width;
    glCanvas.height = canvas.height;
  }

  /** The WebGL context of the points, made on first use; false without WebGL. */
  function ensureGL(): boolean {
    if (regl) return true;
    if (glBroken) return false;
    const c = document.createElement("canvas");
    c.style.cssText =
      "position:absolute;left:0;top:0;display:block;pointer-events:none;";
    try {
      regl = createREGL({
        canvas: c,
        attributes: { antialias: true, preserveDrawingBuffer: true },
      });
    } catch {
      regl = null;
    }
    if (!regl) {
      glBroken = true;
      return false;
    }
    glCanvas = c;
    canvas.after(c);
    sizeGL();
    palTex = regl.texture({
      width: 1,
      height: 1,
      format: "rgba",
      min: "nearest",
      mag: "nearest",
    });
    drawGL = regl({
      vert: POINT_VERT,
      frag: POINT_FRAG,
      attributes: {
        hi: () => bufHi as GLBuffer,
        lo: () => bufLo as GLBuffer,
        y: () => bufY as GLBuffer,
        key: () => bufKey as GLBuffer,
        fade: () => bufFade as GLBuffer,
      },
      uniforms: {
        vHi: () => gl.vHi,
        vLo: () => gl.vLo,
        per: () => gl.per,
        left: () => gl.left,
        top: () => gl.top,
        rectH: () => gl.rectH,
        box: () => gl.box,
        dom: () => gl.dom,
        size: () => gl.size,
        ratio: () => gl.ratio,
        edge: () => 1 / Math.max(1, gl.size * gl.ratio),
        faded: FADED_OPACITY,
        pal: () => palTex as Texture2D,
        palN: () => gl.palN,
      },
      count: () => (glModel ? glModel.n : 0),
      primitive: "points",
      depth: { enable: false },
      blend: {
        enable: true,
        func: {
          srcRGB: "src alpha",
          srcAlpha: "one",
          dstRGB: "one minus src alpha",
          dstAlpha: "one minus src alpha",
        },
      },
      scissor: { enable: true, box: () => gl.scissor },
    });
    return true;
  }

  function fill(r: Regl, b: GLBuffer | null, d: Float32Array): GLBuffer {
    if (b) {
      b({ data: d });
      return b;
    }
    return r.buffer({ data: d });
  }

  /** Hand the positions and values of the points to the GPU. */
  function uploadPoints(r: Regl) {
    const n = model.n;
    const hi = new Float32Array(n);
    const lo = new Float32Array(n);
    const y = new Float32Array(n);
    for (let s = 0; s < n; s += 1) {
      const g = model.g0[s] as number;
      const h = Math.floor(g / 65536);
      hi[s] = h;
      lo[s] = g - h * 65536;
      y[s] = model.val[s] as number;
    }
    bufHi = fill(r, bufHi, hi);
    bufLo = fill(r, bufLo, lo);
    bufY = fill(r, bufY, y);
    glModel = model;
    glKeys = "";
  }

  /** The colour key of each point, and 1 for each point drawn faded. */
  function uploadKeys(r: Regl) {
    const stamp = `${colorBy()}|${active() ?? ""}|${limit}`;
    if (stamp === glKeys && bufKey && bufFade) return;
    const k = new Float32Array(model.n);
    const f = new Float32Array(model.n);
    for (let s = 0; s < model.n; s += 1) {
      k[s] = colourKey(s);
      if (fadedOf(s)) f[s] = 1;
    }
    bufKey = fill(r, bufKey, k);
    bufFade = fill(r, bufFade, f);
    glKeys = stamp;
  }

  /** The palette as a texture one colour wide per key. */
  function uploadPalette(colours: string[]) {
    if (!palTex) return;
    const n = Math.max(1, colours.length);
    const bytes = new Uint8Array(n * 4);
    colours.forEach((c, k) => {
      const b = colourBytes(c, el) ?? [128, 128, 128, 255];
      bytes.set([b[0], b[1], b[2], 255], 4 * k);
    });
    palTex({
      width: n,
      height: 1,
      format: "rgba",
      data: bytes,
      min: "nearest",
      mag: "nearest",
      wrapS: "clamp",
      wrapT: "clamp",
    });
    gl.palN = n;
  }

  function clearGL() {
    if (!regl) return;
    regl.poll();
    regl.clear({ color: [0, 0, 0, 0], depth: 1 });
  }

  /**
   * The points on the GPU; false when there is no WebGL, or more colours
   * than a texture of this GPU holds.
   */
  function drawPointsGL(): boolean {
    if (!ensureGL()) return false;
    const r = regl as Regl;
    const colours = palette();
    if (colours.length > r.limits.maxTextureSize) {
      clearGL();
      return false;
    }
    if (glModel !== model) uploadPoints(r);
    uploadKeys(r);
    uploadPalette(colours);
    const k = canvas.width / Math.max(1, width);
    const h = Math.floor(view[0] / 65536);
    gl.vHi = h;
    gl.vLo = view[0] - h * 65536;
    gl.per = rectW() / (view[1] - view[0]);
    gl.left = margin.left;
    gl.top = margin.top;
    gl.rectH = rectH();
    gl.box = [Math.max(1, width), Math.max(1, height)];
    gl.dom = valueDomain();
    gl.size = Math.max(1, opts.pointSize);
    gl.ratio = k;
    gl.scissor = {
      x: Math.floor(margin.left * k),
      y: Math.floor((height - margin.top - rectH()) * k),
      width: Math.ceil(rectW() * k),
      height: Math.ceil(rectH() * k),
    };
    clearGL();
    if (model.n > 0) drawGL?.();
    return true;
  }

  /** The points on the canvas, one per pixel and colour. */
  function drawPointsCanvas(ctx: CanvasRenderingContext2D) {
    const colours = palette();
    const m = colours.length;
    const paths: (Path2D | null)[] = new Array(2 * m).fill(null);
    const W = Math.ceil(rectW()) + 1;
    const H = Math.ceil(rectH()) + 1;
    const stamp = new Uint16Array(W * H);
    const rad = Math.max(0.5, opts.pointSize / 2);
    const L = margin.left;
    const T = margin.top;
    const [v0, v1] = view;
    const per = rectW() / (v1 - v0);
    for (let s = 0; s < model.n; s += 1) {
      const g = model.g0[s] as number;
      if (g < v0 || g > v1) continue;
      const x = L + (g - v0) * per;
      const y = yOf(model.val[s] as number);
      const key = colourKey(s) + (fadedOf(s) ? m : 0);
      const px =
        Math.max(0, Math.min(W - 1, Math.round(x - L))) * H +
        Math.max(0, Math.min(H - 1, Math.round(y - T)));
      if (stamp[px] === key + 1) continue;
      stamp[px] = key + 1;
      let path = paths[key];
      if (!path) {
        path = new Path2D();
        paths[key] = path;
      }
      path.moveTo(x + rad, y);
      path.arc(x, y, rad, 0, 2 * Math.PI);
    }
    fillPaths(ctx, paths, colours);
  }

  /**
   * The points by stretch of the genome, for the reach of the labels: the
   * genome is cut in `REACH_BINS` stretches, the points of stretch b are
   * `idx[start[b]]` to `idx[start[b + 1] - 1]`, and each stretch keeps the
   * lowest and highest position and value of its points. Built once per
   * data, on the first draw with labels.
   */
  let reachIndex: {
    model: GenomeModel;
    total: number;
    start: Int32Array;
    idx: Int32Array;
    gLo: Float64Array;
    gHi: Float64Array;
    vLo: Float64Array;
    vHi: Float64Array;
  } | null = null;
  function buildReachIndex() {
    const B = REACH_BINS;
    const total = Math.max(1, layout.total);
    const binOf = (g: number) =>
      Math.min(B - 1, Math.max(0, Math.floor((g / total) * B)));
    const start = new Int32Array(B + 1);
    for (let s = 0; s < model.n; s += 1) {
      const b = binOf(model.g0[s] as number) + 1;
      start[b] = (start[b] as number) + 1;
    }
    for (let b = 0; b < B; b += 1) {
      start[b + 1] = (start[b + 1] as number) + (start[b] as number);
    }
    const idx = new Int32Array(model.n);
    const at = start.slice(0, B);
    const gLo = new Float64Array(B).fill(Number.POSITIVE_INFINITY);
    const gHi = new Float64Array(B).fill(Number.NEGATIVE_INFINITY);
    const vLo = new Float64Array(B).fill(Number.POSITIVE_INFINITY);
    const vHi = new Float64Array(B).fill(Number.NEGATIVE_INFINITY);
    for (let s = 0; s < model.n; s += 1) {
      const g = model.g0[s] as number;
      const v = model.val[s] as number;
      const b = binOf(g);
      idx[at[b] as number] = s;
      at[b] = (at[b] as number) + 1;
      if (g < (gLo[b] as number)) gLo[b] = g;
      if (g > (gHi[b] as number)) gHi[b] = g;
      if (v < (vLo[b] as number)) vLo[b] = v;
      if (v > (vHi[b] as number)) vHi[b] = v;
    }
    return { model, total, start, idx, gLo, gHi, vLo, vHi };
  }

  /**
   * The top and the bottom of the points in each pixel column, for labels.
   * A stretch of the genome whose points all fall in one column counts as
   * its highest and lowest point; only the points of stretches that cross
   * a column edge or the edge of the view are read one by one.
   */
  function pointReach() {
    const total = Math.max(1, layout.total);
    if (reachIndex?.model !== model || reachIndex.total !== total) {
      reachIndex = buildReachIndex();
    }
    const { start, idx, gLo, gHi, vLo, vHi } = reachIndex;
    const W = up.length;
    const rad = Math.max(0.5, opts.pointSize / 2);
    const T = margin.top;
    const H = rectH();
    const [v0, v1] = view;
    const per = rectW() / (v1 - v0);
    const [d0, d1] = valueDomain();
    const ky = H / (d1 - d0);
    const colOf = (g: number) =>
      Math.min(W - 1, Math.max(0, Math.floor((g - v0) * per)));
    const yAt = (v: number) =>
      T + H - ((v < d0 ? d0 : v > d1 ? d1 : v) - d0) * ky;
    const mark = (c: number, top: number, bottom: number) => {
      const c0 = Math.max(0, Math.floor(c - rad));
      const c1 = Math.min(W - 1, Math.ceil(c + rad));
      for (let col = c0; col <= c1; col += 1) {
        if (top - rad < (up[col] as number)) up[col] = top - rad;
        if (bottom + rad > (down[col] as number)) down[col] = bottom + rad;
      }
    };
    const B = REACH_BINS;
    const b0 = Math.max(0, Math.floor((v0 / total) * B));
    const b1 = Math.min(B - 1, Math.floor((v1 / total) * B));
    for (let b = b0; b <= b1; b += 1) {
      const a = start[b] as number;
      const e = start[b + 1] as number;
      if (a === e) continue;
      const lo = gLo[b] as number;
      const hi = gHi[b] as number;
      if (lo >= v0 && hi <= v1) {
        const c = colOf(lo);
        if (c === colOf(hi)) {
          mark(c, yAt(vHi[b] as number), yAt(vLo[b] as number));
          continue;
        }
      }
      for (let j = a; j < e; j += 1) {
        const s = idx[j] as number;
        const g = model.g0[s] as number;
        if (g < v0 || g > v1) continue;
        const y = yAt(model.val[s] as number);
        mark(colOf(g), y, y);
      }
    }
  }

  function drawPoints(ctx: CanvasRenderingContext2D) {
    if (model.labels.length) pointReach();
    if (!drawPointsGL()) drawPointsCanvas(ctx);
  }

  /**
   * The points in view by pixel column, for hover: those of column `c` are
   * `idx[start[c]]` to `idx[start[c + 1] - 1]`. Built on hover.
   */
  let pointCols: { start: Int32Array; idx: Int32Array } | null = null;
  function buildPointCols() {
    const W = Math.max(1, Math.ceil(rectW()));
    const [v0, v1] = view;
    const per = rectW() / (v1 - v0);
    const start = new Int32Array(W + 1);
    const colOf = (g: number) =>
      Math.min(W - 1, Math.max(0, Math.floor((g - v0) * per)));
    for (let s = 0; s < model.n; s += 1) {
      const g = model.g0[s] as number;
      if (g < v0 || g > v1) continue;
      const c = colOf(g) + 1;
      start[c] = (start[c] as number) + 1;
    }
    for (let c = 0; c < W; c += 1) {
      start[c + 1] = (start[c + 1] as number) + (start[c] as number);
    }
    const idx = new Int32Array(start[W] as number);
    const at = start.slice(0, W);
    for (let s = 0; s < model.n; s += 1) {
      const g = model.g0[s] as number;
      if (g < v0 || g > v1) continue;
      const c = colOf(g);
      idx[at[c] as number] = s;
      at[c] = (at[c] as number) + 1;
    }
    return { start, idx };
  }

  /** The point nearest the pointer, within a few px; -1 for none. */
  function pointAt(x: number, y: number): number {
    if (!pointCols) pointCols = buildPointCols();
    const { start, idx } = pointCols;
    const W = start.length - 1;
    const reach = Math.max(4, opts.pointSize / 2 + 2);
    const L = margin.left;
    const T = margin.top;
    const H = rectH();
    const [v0, v1] = view;
    const per = rectW() / (v1 - v0);
    const [d0, d1] = valueDomain();
    const ky = H / (d1 - d0);
    const c0 = Math.max(0, Math.floor(x - L - reach));
    const c1 = Math.min(W - 1, Math.floor(x - L + reach));
    let best = -1;
    let bestD = reach * reach;
    for (let c = c0; c <= c1; c += 1) {
      for (let j = start[c] as number; j < (start[c + 1] as number); j += 1) {
        const s = idx[j] as number;
        const px = L + ((model.g0[s] as number) - v0) * per;
        let v = model.val[s] as number;
        if (v < d0) v = d0;
        else if (v > d1) v = d1;
        const py = T + H - (v - d0) * ky;
        const d = (px - x) * (px - x) + (py - y) * (py - y);
        // Of points as near, the one drawn last, on top, wins.
        if (d <= bestD) {
          bestD = d;
          best = s;
        }
      }
    }
    return best;
  }

  // ---- overlay: axes, names, labels, titles, legend ----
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

  /** The px across the axis of the outermost mark between two px. */
  function reach(x0: number, x1: number, side: 1 | -1): number {
    const W = up.length;
    const c0 = Math.max(0, Math.floor(x0 - margin.left));
    const c1 = Math.min(W - 1, Math.ceil(x1 - margin.left));
    let out = side === 1 ? Number.POSITIVE_INFINITY : Number.NEGATIVE_INFINITY;
    for (let c = c0; c <= c1; c += 1) {
      if (side === 1) out = Math.min(out, up[c] as number);
      else out = Math.max(out, down[c] as number);
    }
    const zero = yOf(0);
    return side === 1 ? Math.min(out, zero) : Math.max(out, zero);
  }

  /**
   * The brackets of the regions in the lane over the data rect, which
   * starts at `x0`, `y0` and is `w` wide. Brackets that meet draw as one;
   * a text goes over the middle of its bracket, held inside the plot, and
   * one that meets a text placed before it is left out.
   */
  function drawRegions(x0: number, y0: number, w: number) {
    const size = sizes.small;
    const yb = Math.round(y0 - REGION_TICK - 2) + 0.5;
    const spans: [number, number][] = [];
    const boxes: [number, number][] = [];
    for (const r of model.regions) {
      if (r.g1 < view[0] || r.g0 > view[1]) continue;
      let a = Math.max(x0, xOf(r.g0));
      let b = Math.min(x0 + w, xOf(r.g1));
      if (b - a < REGION_MIN) {
        const half = REGION_MIN / 2;
        a = Math.max(x0, Math.min((a + b) / 2 - half, x0 + w - REGION_MIN));
        b = a + REGION_MIN;
      }
      spans.push([a, b]);
      if (!r.text) continue;
      const tw0 = tw(r.text, size);
      if (tw0 > w) continue;
      const ta = Math.max(x0, Math.min((a + b) / 2 - tw0 / 2, x0 + w - tw0));
      if (boxes.some(([p, q]) => ta < q + 8 && p < ta + tw0 + 8)) continue;
      boxes.push([ta, ta + tw0]);
      const t = text(
        ta + tw0 / 2,
        yb - 3 - 0.25 * size,
        r.text,
        theme.foreground,
        "middle",
        size,
      );
      t.setAttribute("data-genome-region", "");
      svg.appendChild(t);
    }
    spans.sort((p, q) => p[0] - q[0]);
    const merged: [number, number][] = [];
    for (const [a, b] of spans) {
      const last = merged[merged.length - 1];
      if (last && a <= last[1] + 1) last[1] = Math.max(last[1], b);
      else merged.push([a, b]);
    }
    for (const [a, b] of merged) {
      const path = document.createElementNS(SVG_NS, "path");
      path.setAttribute(
        "d",
        `M${a} ${yb + REGION_TICK}V${yb}H${b}V${yb + REGION_TICK}`,
      );
      path.setAttribute("fill", "none");
      path.setAttribute("stroke", theme.foreground);
      path.setAttribute("stroke-width", "1");
      path.setAttribute("data-genome-bracket", "");
      svg.appendChild(path);
    }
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
    const matrix = isMatrix();
    // Value axis: a domain line, outward ticks and muted labels; the names
    // of the rows in a matrix.
    const vt = matrix ? { ticks: [], labels: [] } : valueTicks();
    if (!matrix) {
      svg.appendChild(line(x0 - 0.5, y0, x0 - 0.5, y0 + h, ax.domainColor));
    } else if (rowNamesFit()) {
      const rh = rowH();
      const room = Math.max(
        0,
        x0 - 6 - (opts.yLabel ? yTitleX() + 0.3 * sizes.axisTitle + 4 : 0),
      );
      model.groups.forEach((g, r) => {
        const t = text(
          x0 - 4,
          y0 + (r + 0.5) * rh + mid,
          fitText(g, room, sizes.label, theme.fontFamily),
          ax.labelColor,
          "end",
          sizes.label,
        );
        t.setAttribute("data-genome-row", "");
        svg.appendChild(t);
      });
    }
    vt.ticks.forEach((t, k) => {
      const y = yOf(t);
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
    // The zero line, when 0 is in view and not the bottom edge.
    const [d0, d1] = valueDomain();
    if (!matrix && d0 < 0 && d1 > 0) {
      const z = Math.round(yOf(0)) + 0.5;
      svg.appendChild(line(x0, z, x0 + w, z, ax.domainColor));
    }
    // The genome axis under the plot, or over the strip of a matrix.
    const yAxis = matrix ? y0 - STRIP - 1.5 : y0 + h + 0.5;
    const tickTo = matrix ? yAxis - ax.tickLength : yAxis + ax.tickLength;
    svg.appendChild(line(x0, yAxis, x0 + w, yAxis, ax.domainColor));
    const labelY = matrix
      ? yAxis - ax.tickLength - ax.tickPadding - 0.25 * sizes.label
      : y0 + h + ax.tickLength + ax.tickPadding + sizes.label;
    if (layout.total > 0) {
      if (namesMode()) {
        // A tick at each chromosome boundary, a name under each that fits.
        const c0 = Math.max(0, chromAt(layout, view[0]));
        const c1 = chromAt(layout, view[1]);
        for (let c = c0; c <= c1 + 1; c += 1) {
          const g = layout.offsets[c] as number;
          if (g < view[0] || g > view[1]) continue;
          const x = Math.round(xOf(g)) + 0.5;
          svg.appendChild(line(x, yAxis, x, tickTo, ax.tickColor));
        }
        const names = chromNamesThatFit(
          layout,
          view,
          (g) => xOf(g) - x0,
          w,
          (s) => tw(s),
        );
        for (const { chrom, at } of names) {
          svg.appendChild(
            text(
              x0 + at,
              labelY,
              shortChromLabel(layout.names[chrom] as string),
              ax.labelColor,
              "middle",
              sizes.label,
            ),
          );
        }
      } else {
        const step = positionStep(view[1] - view[0], w, 90);
        const ticks = positionTicks(layout, view, step);
        const boxes: [number, number][] = [];
        const shown = new Set<number>();
        // The first tick of each chromosome, with its name, goes first.
        for (const pass of [true, false]) {
          ticks.forEach((t, k) => {
            if (t.first !== pass) return;
            const x = xOf(t.at);
            const half = tw(t.label) / 2;
            const a = Math.max(x0, Math.min(x - half, x0 + w - 2 * half));
            const b = a + 2 * half;
            if (boxes.some(([p, q]) => a < q + 8 && p < b + 8)) return;
            boxes.push([a, b]);
            shown.add(k);
          });
        }
        ticks.forEach((t, k) => {
          const x = xOf(t.at);
          svg.appendChild(line(x, yAxis, x, tickTo, ax.tickColor));
          if (!shown.has(k)) return;
          const half = tw(t.label) / 2;
          const a = Math.max(x0, Math.min(x - half, x0 + w - 2 * half));
          svg.appendChild(
            text(
              a + half,
              labelY,
              t.label,
              ax.labelColor,
              "middle",
              sizes.label,
            ),
          );
        });
      }
    }
    // Reference lines, their labels right of the plot.
    const taken: [number, number][] = [];
    const avoid: { x0: number; y0: number; x1: number; y1: number }[] = [];
    for (const r of matrix ? [] : refLines()) {
      const y = Number(r.y);
      if (y < d0 || y > d1) continue;
      const py = Math.round(yOf(y)) + 0.5;
      avoid.push({ x0, y0: py - 0.5, x1: x0 + w, y1: py + 0.5 });
      const l = line(x0, py, x0 + w, py, theme.muted);
      l.setAttribute("stroke-dasharray", "4 3");
      svg.appendChild(l);
      if (!r.label) continue;
      const half = 0.6 * sizes.small;
      if (taken.some(([a, b]) => py - half < b && a < py + half)) continue;
      taken.push([py - half, py + half]);
      svg.appendChild(
        text(
          x0 + w + 4,
          py + 0.35 * sizes.small,
          fitText(r.label, margin.right - 6, sizes.small, theme.fontFamily),
          theme.muted,
          "start",
          sizes.small,
        ),
      );
    }
    // Stretches of the genome marked over the plot, such as kataegis
    // foci: a bracket across each, its text over it.
    if (model.regions.length && !matrix) drawRegions(x0, y0, w);
    // Labels on places of the genome, such as peak genes.
    if (model.labels.length && !matrix) {
      const items = model.labels
        .map((l, k) => ({ l, k }))
        .filter(({ l }) => l.g >= view[0] && l.g <= view[1])
        .sort((p, q) => Math.abs(q.l.value) - Math.abs(p.l.value));
      const size = sizes.label;
      const rad = Math.max(0.5, opts.pointSize / 2);
      const peaks: PeakLabel[] = items.map(({ l }) => {
        const side: 1 | -1 = l.value >= 0 ? 1 : -1;
        const x = xOf(l.g);
        const tip = yOf(l.value);
        return {
          x,
          tip,
          side,
          text: l.text,
          width: tw(l.text, size),
          // A point can share its pixel column with a higher one; its
          // leader still ends on it.
          ...(opts.kind === "points" ? { anchor: tip - side * rad } : {}),
        };
      });
      const rb = resetButton.box;
      if (rb) {
        avoid.push({
          x0: rb.left,
          y0: rb.top,
          x1: rb.left + rb.width,
          y1: rb.top + rb.height,
        });
      }
      const placed = placePeakLabels(
        peaks,
        labelH(),
        { x0: x0 + LABEL_GAP, y0, x1: x0 + w - LABEL_GAP, y1: y0 + h },
        reach,
        avoid,
      );
      for (const p of placed) {
        const it = peaks[p.index] as PeakLabel;
        const leader = line(p.ax, p.ay, p.bx, p.by, theme.muted);
        leader.setAttribute("stroke-width", "0.8");
        svg.appendChild(leader);
        const t = text(
          (p.x0 + p.x1) / 2,
          p.y0 + 0.5 * labelH() + 0.35 * size,
          it.text,
          theme.foreground,
          "middle",
          size,
        );
        t.setAttribute("data-genome-label", "");
        svg.appendChild(t);
      }
    }
    // Axis titles: x under the axis (over it in a matrix), y upright left
    // of it.
    if (opts.xLabel) {
      svg.appendChild(
        text(
          x0 + w / 2,
          matrix
            ? labelY - sizes.label - 0.3 * sizes.axisTitle - 2
            : labelY + 0.3 * sizes.label + 1.1 * sizes.axisTitle + 2,
          fitText(opts.xLabel, w, sizes.axisTitle, theme.fontFamily),
          theme.foreground,
          "middle",
          sizes.axisTitle,
        ),
      );
    }
    // The legend or the colour bar: its place first, so the y title
    // keeps clear of it.
    const where = opts.legendPosition;
    const box = legendBox ?? rampBox;
    const lx = !box
      ? 0
      : where === "right"
        ? width - box.width
        : Math.max(0, Math.min(x0, width - box.width));
    const ly = !box
      ? 0
      : where === "bottom"
        ? height - box.height
        : where === "top"
          ? 0
          : y0;
    if (opts.yLabel) {
      const tx = yTitleX();
      const gaps = titleGaps(el);
      // A legend over the plot that reaches into the title's column
      // pushes the title down under it.
      const column = tx + 0.3 * sizes.axisTitle + 2;
      const top =
        box && where === "top" && lx < column ? box.height : -gaps.above;
      const { text: label, at: ty } = placeAxisTitle(
        opts.yLabel,
        y0 + h / 2,
        top,
        y0 + h,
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
    if (box) {
      const x = lx;
      const y = ly;
      if (legendBox) {
        drawLegend(svg, legendBox, {
          x,
          y,
          active: colorBy() === "group" ? active() : null,
          onHover: (key) => {
            if (colorBy() === "group") emphasis.hover(key);
          },
          onClick: (key) => {
            if (colorBy() === "group") emphasis.click(key);
          },
        });
      } else if (rampBox) {
        drawRampLegend(svg, rampBox, { x, y, id: gradId });
      }
    }
    hideUnreadableColours(el, theme, svg);
  }

  // ---- hover ----
  /** The marks under each pixel of the plot box, built from the marks in view. */
  function buildHits(): Int32Array {
    const W = Math.max(1, Math.ceil(width));
    const H = Math.max(1, Math.ceil(height));
    const out = new Int32Array(W * H).fill(-1);
    const L = margin.left;
    const R = margin.left + rectW();
    const [v0, v1] = view;
    const per = rectW() / (v1 - v0);
    const base = yOf(0);
    const half = Math.max(2, opts.segmentWidth / 2 + 1);
    for (let s = 0; s < model.n; s += 1) {
      const a = model.g0[s] as number;
      const b = model.g1[s] as number;
      if (b < v0 || a > v1) continue;
      const x0 = Math.max(L, L + (a - v0) * per);
      const x1 = Math.min(R, L + (b - v0) * per);
      const y = yOf(model.val[s] as number);
      const c0 = Math.max(0, Math.floor(x0));
      const c1 = Math.min(W - 1, Math.max(c0, Math.ceil(x1) - 1));
      let r0: number;
      let r1: number;
      if (opts.kind === "bars") {
        r0 = Math.floor(Math.min(y, base));
        r1 = Math.ceil(Math.max(y, base));
      } else {
        r0 = Math.floor(y - half);
        r1 = Math.ceil(y + half);
      }
      r0 = Math.max(0, r0);
      r1 = Math.min(H - 1, r1);
      const v = Math.abs(model.val[s] as number);
      for (let r = r0; r <= r1; r += 1) {
        const off = r * W;
        for (let c = c0; c <= c1; c += 1) {
          const at = off + c;
          const old = out[at] as number;
          // Of two bars over one pixel, the taller one shows.
          if (
            opts.kind === "bars" &&
            old >= 0 &&
            Math.abs(model.val[old] as number) > v
          ) {
            continue;
          }
          out[at] = s;
        }
      }
    }
    return out;
  }

  function markAt(x: number, y: number): number {
    if (
      x < margin.left ||
      x > margin.left + rectW() ||
      y < margin.top ||
      y > margin.top + rectH()
    ) {
      return -1;
    }
    if (opts.kind === "points") return pointAt(x, y);
    if (isMatrix()) return matrixMarkAt(x, y);
    if (!hits) hits = buildHits();
    const W = Math.max(1, Math.ceil(width));
    const H = Math.max(1, Math.ceil(height));
    const cx = Math.floor(x);
    const cy = Math.floor(y);
    // The pixel under the pointer, else the nearest marked one within 3 px.
    let best = -1;
    let bestD = Number.POSITIVE_INFINITY;
    for (let dy = -3; dy <= 3; dy += 1) {
      for (let dx = -3; dx <= 3; dx += 1) {
        const px = cx + dx;
        const py = cy + dy;
        if (px < 0 || py < 0 || px >= W || py >= H) continue;
        const s = hits[py * W + px] as number;
        if (s < 0) continue;
        const d = dx * dx + dy * dy;
        if (d < bestD) {
          bestD = d;
          best = s;
        }
      }
    }
    return best;
  }

  function drawHover() {
    hoverLayer.replaceChildren();
    const s = hoverMark;
    if (s < 0 || s >= model.n) return;
    const x0 = Math.max(margin.left, xOf(model.g0[s] as number));
    const x1 = Math.min(margin.left + rectW(), xOf(model.g1[s] as number));
    const y = yOf(model.val[s] as number);
    if (opts.kind === "points") {
      const c = document.createElementNS(SVG_NS, "circle");
      c.setAttribute("cx", String(xOf(model.g0[s] as number)));
      c.setAttribute("cy", String(y));
      c.setAttribute("r", String(Math.max(1, opts.pointSize / 2) + 2));
      c.setAttribute("fill", "none");
      c.setAttribute("stroke", theme.foreground);
      c.setAttribute("stroke-width", "1.5");
      hoverLayer.appendChild(c);
      hideUnreadableColours(el, theme, hoverLayer);
      return;
    }
    const r = document.createElementNS(SVG_NS, "rect");
    if (isMatrix()) {
      const rh = rowH();
      const top = margin.top + rowOf(s) * rh;
      r.setAttribute("x", String(x0 - 1));
      r.setAttribute("y", String(top - 1));
      r.setAttribute("width", String(Math.max(2, x1 - x0 + 2)));
      r.setAttribute("height", String(Math.max(2, rh + 2)));
    } else if (opts.kind === "bars") {
      const base = yOf(0);
      r.setAttribute("x", String(x0 - 1));
      r.setAttribute("y", String(Math.min(y, base)));
      r.setAttribute("width", String(Math.max(2, x1 - x0 + 2)));
      r.setAttribute("height", String(Math.max(1, Math.abs(base - y))));
    } else {
      const half = Math.max(1, opts.segmentWidth / 2) + 1.5;
      r.setAttribute("x", String(x0 - 1.5));
      r.setAttribute("y", String(y - half));
      r.setAttribute("width", String(Math.max(3, x1 - x0 + 3)));
      r.setAttribute("height", String(2 * half));
    }
    r.setAttribute("fill", "none");
    r.setAttribute("stroke", theme.foreground);
    r.setAttribute("stroke-width", "1.5");
    hoverLayer.appendChild(r);
    hideUnreadableColours(el, theme, hoverLayer);
  }

  function tipFor(s: number): string {
    const i = model.row[s] as number;
    const names = data.columns.label as ArrayLike<unknown> | undefined;
    const name = names?.[i];
    const c = model.chrom[s] as number;
    const chrom = layout.names[c] as string;
    const off = layout.offsets[c] as number;
    const a = (model.g0[s] as number) - off;
    const b = (model.g1[s] as number) - off;
    const locus = formatLocus(chrom, a, b);
    const lines: string[] = [];
    if (name != null && name !== "") {
      lines.push(`<b>${escapeHTML(String(name))}</b>`);
    }
    lines.push(escapeHTML(locus));
    const vLabel = (isMatrix() ? opts.legendTitle : opts.yLabel) || "value";
    const given = (data.columns.tipValue as ArrayLike<unknown> | undefined)?.[
      i
    ];
    const v =
      typeof given === "number" && Number.isFinite(given)
        ? given
        : ((model.raw ? model.raw[s] : model.val[s]) as number);
    lines.push(`${escapeHTML(vLabel)}: ${formatValue(v)}`);
    if (model.group) {
      const g = model.group[s] as number;
      const gname = g >= 0 ? (model.groups[g] ?? "") : "NA";
      if (gname !== String(name ?? "")) {
        lines.push(`group: ${escapeHTML(gname)}`);
      }
    }
    const detail = (data.columns.detail as ArrayLike<unknown> | undefined)?.[i];
    if (detail != null && detail !== "") {
      lines.push(escapeHTML(String(detail)));
    }
    if (lines[0] && !lines[0].startsWith("<b>")) {
      lines[0] = `<b>${lines[0]}</b>`;
    }
    return lines.join("<br/>");
  }

  // ---- interaction: hover, wheel zoom, drag pan, double-click, reset ----
  let dragging = false;
  let dragMoved = false;
  let dragStart = { at: 0, view: [0, 1] as [number, number] };
  function clampView(next: [number, number]): [number, number] {
    const full = home[1] - home[0];
    const least = Math.min(full, MIN_SPAN);
    let span = Math.min(full, Math.max(least, next[1] - next[0]));
    if (!(span > 0)) span = full;
    let lo = Math.max(home[0], Math.min(home[1] - span, next[0]));
    if (!Number.isFinite(lo)) lo = home[0];
    return [lo, lo + span];
  }
  function genomeAt(x: number, y: number): number | null {
    if (
      x < margin.left ||
      x > margin.left + rectW() ||
      y < margin.top ||
      y > margin.top + rectH()
    ) {
      return null;
    }
    return view[0] + ((x - margin.left) / rectW()) * (view[1] - view[0]);
  }

  const onWheel = (e: WheelEvent) => {
    if (!canZoom()) return;
    const at = plot.pointer(e.clientX, e.clientY);
    const g = genomeAt(at.x, at.y);
    if (g === null) return;
    e.preventDefault();
    const factor = Math.exp(e.deltaY * 0.001);
    const share = (g - view[0]) / (view[1] - view[0]);
    const span = (view[1] - view[0]) * factor;
    view = clampView([g - share * span, g - share * span + span]);
    hoverMark = -1;
    tooltip.hide();
    draw();
  };
  const onDown = (e: MouseEvent) => {
    if (!canZoom()) return;
    const at = plot.pointer(e.clientX, e.clientY);
    if (genomeAt(at.x, at.y) === null) return;
    dragging = true;
    dragMoved = false;
    dragStart = { at: e.clientX, view: [view[0], view[1]] };
  };
  const onUp = () => {
    dragging = false;
  };
  const onMove = (e: MouseEvent) => {
    if (dragging) {
      const dx = e.clientX - dragStart.at;
      if (Math.abs(dx) > 1) dragMoved = true;
      const span = dragStart.view[1] - dragStart.view[0];
      const shift = (dx / rectW()) * span;
      view = clampView([dragStart.view[0] - shift, dragStart.view[1] - shift]);
      tooltip.hide();
      hoverMark = -1;
      draw();
      return;
    }
    if (resetButton.element.contains(e.target as Node | null)) {
      tooltip.hide();
      return;
    }
    const at = plot.pointer(e.clientX, e.clientY);
    const s = markAt(at.x, at.y);
    if (s !== hoverMark) {
      hoverMark = s;
      drawHover();
      if (model.group && model.n <= EMPHASIS_MAX && !isMatrix()) {
        const g = s >= 0 ? (model.group[s] as number) : -1;
        emphasis.hover(g >= 0 ? (model.groups[g] ?? null) : null);
      }
    }
    if (s < 0) tooltip.hide();
    else tooltip.show(tipFor(s), e.clientX, e.clientY);
  };
  const onLeave = () => {
    tooltip.hide();
    hoverMark = -1;
    drawHover();
    if (model.group) emphasis.hover(null);
  };
  const onClick = (e: MouseEvent) => {
    if (fromLegend(e) || !model.group || dragMoved) return;
    if (colorBy() !== "group") return;
    const g = hoverMark >= 0 ? (model.group[hoverMark] as number) : -1;
    emphasis.click(g >= 0 ? (model.groups[g] ?? null) : null);
  };
  const onDblClick = (e: MouseEvent) => {
    if (!canZoom()) return;
    if (zoomed()) {
      resetView();
      return;
    }
    const at = plot.pointer(e.clientX, e.clientY);
    const g = genomeAt(at.x, at.y);
    if (g === null) return;
    const c = chromAt(layout, g);
    if (c < 0) return;
    view = clampView([
      layout.offsets[c] as number,
      layout.offsets[c + 1] as number,
    ]);
    hoverMark = -1;
    tooltip.hide();
    draw();
  };

  function resetView() {
    if (!zoomed()) return;
    view = [home[0], home[1]];
    hoverMark = -1;
    draw();
  }

  canvas.style.pointerEvents = "auto";
  canvas.addEventListener("wheel", onWheel, { passive: false });
  canvas.addEventListener("mousedown", onDown);
  canvas.addEventListener("dblclick", onDblClick);
  window.addEventListener("mouseup", onUp);
  el.addEventListener("mousemove", onMove);
  el.addEventListener("mouseleave", onLeave);
  el.addEventListener("click", onClick);

  function relayout() {
    fitBox();
    fitColours();
    fitMargins();
    layoutCanvas();
    draw();
  }

  function applyData() {
    layout = layoutFor(data, opts);
    model = buildModel(data, layout, opts.yScale === "log");
    home = [0, Math.max(1, layout.total)];
    view = regionView();
    fitValues();
    hoverMark = -1;
    emphasis.clear();
  }

  {
    const m = measure(el);
    outerW = m.width;
    outerH = m.height;
    relayout();
  }

  const instance: GenomeInstance = {
    setData(next) {
      data = next;
      applyData();
      relayout();
    },
    setOptions(next) {
      const prev = opts;
      opts = mergeOptions(opts, next);
      theme = resolveTheme(opts.theme);
      sizes = textSizes(theme);
      tooltip.hide();
      if (
        opts.assembly !== prev.assembly ||
        opts.chromSizes !== prev.chromSizes ||
        opts.chromosomes !== prev.chromosomes ||
        opts.region !== prev.region ||
        opts.yScale !== prev.yScale ||
        // Points leave out X when no row is on it, the other kinds keep it.
        (opts.kind !== prev.kind &&
          layoutFor(data, opts).names.join() !== layout.names.join())
      ) {
        applyData();
      } else if (
        opts.colorLimit !== prev.colorLimit ||
        opts.refLines !== prev.refLines ||
        opts.kind !== prev.kind
      ) {
        fitValues();
      }
      relayout();
    },
    resize(w, h) {
      outerW = w;
      outerH = h;
      relayout();
    },
    resetView() {
      resetView();
    },
    view() {
      return [view[0], view[1]];
    },
    plotArea() {
      return {
        left: plot.padding.left + margin.left,
        top: plot.padding.top + margin.top,
        width: rectW(),
        height: rectH(),
      };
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
      if (glCanvas && opts.kind === "points") {
        const dots = img.cloneNode() as SVGImageElement;
        dots.setAttribute("href", glCanvas.toDataURL("image/png"));
        img.after(dots);
      }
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
        layers: [
          { canvas, x: 0, y: 0, width, height },
          ...(glCanvas && opts.kind === "points"
            ? [{ canvas: glCanvas, x: 0, y: 0, width, height }]
            : []),
        ],
        overlay: svg,
      });
    },
    destroy() {
      releaseRegl(regl);
      regl = null;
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
 * Values along the whole genome: copy number segments, GISTIC scores and
 * other values over stretches of chromosomes. See the module documentation
 * for the data it reads.
 *
 * ```ts
 * const plot = createGenome(el, {
 *   data: { columns: { chrom, start, end, value } },
 *   options: { assembly: "hg19", yLabel: "log2 copy number ratio" },
 * });
 * ```
 */
export const createGenome = withTitles(createUntitled);
