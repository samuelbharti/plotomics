/**
 * Protein domain lollipop: variants along a protein, over its architecture.
 *
 * A backbone spans the protein, with Pfam/InterPro domain rectangles drawn on
 * it. Mutation stems rise from it, with head area proportional to recurrence,
 * and a track of post-translational modifications runs below. The figure
 * answers "where in the protein do the variants land, and does that mean
 * anything". Hotspots inside a functional domain read very differently from
 * truncating variants scattered across it.
 *
 * The genome browser component cannot stand in for this. It works in genomic
 * coordinates, and a lollipop works in amino-acid coordinates over a domain
 * architecture that has no genomic extent.
 *
 * Stems, domains and the gridlines under the stems are drawn on a canvas, so a
 * protein with thousands of variants stays responsive. Labels, the axes and the
 * legend are an SVG overlay. The count axis has round, whole-number ticks (see
 * {@link countTicks}).
 *
 * Variants at one residue stack on one stem (see {@link stackVariants}), so
 * equal counts never hide each other and the top of a stem is the residue's
 * total.
 *
 * A head large enough to hold its count shows it, in a colour that reads on
 * the head. The variant labels sit above the plot by default, rotated and
 * joined to their stems by thin leader lines that fan out sideways where
 * hotspots crowd (see {@link spreadLabels}); `labelLayout: "beside"` puts
 * each next to its head, which suits small widgets, and a widget with no
 * room for labels above the plot falls back to it. The count axis is
 * linear, square-root or log10 (`yScale`, see {@link countAxis}). Heads and
 * stems of rare variants are drawn lighter, so a dense run of one-off
 * variants reads as a quiet band along the baseline.
 *
 * The legend of the variant classes goes where `legendPosition` puts it.
 * Hovering a class in it fades the heads, the stems and the labels of the
 * other classes; a click on a class, or on a head, keeps its class picked
 * out.
 *
 * When `meta.labelIndex` is given, it decides which stems get a text label.
 * Label choice is a judgement call, and a renderer that makes it on its own is
 * how two views of one dataset end up labelling different hotspots, so the R
 * and Python wrappers always send it. Without it, the `labelTopN` most
 * recurrent variants are labelled, chosen the way the wrappers choose them (see
 * {@link topLabelIndex}).
 *
 * ## Data
 * - `columns.position`  `number[]`  amino-acid position, 1-based (required)
 * - `columns.count`     `number[]`  recurrence per variant (required)
 * - `columns.class`     `string[]`  variant class, indexes `meta.classes`
 * - `columns.label`     `string[]`  per-variant label text, e.g. "R175H"
 * - `meta.length`       `number`    protein length in residues (required)
 * - `meta.gene` / `meta.uniprot`    identifiers for the axis title
 * - `meta.domains`      `{ name, start, end }[]` domain rectangles
 * - `meta.ptms`         `{ position, type }[]`   modification sites; the
 *   legend ends with a key that names their types, and the tooltip over a
 *   site names its type and residue
 * - `meta.classes` / `meta.classColors`  legend levels and colours
 * - `meta.domainColors` `string[]`  one colour per domain; without it the
 *   domains take {@link DOMAIN_PALETTE}, never `theme.categorical`
 * - `meta.labelIndex`   `number[]`  indices of variants to label; an empty
 *   array labels none
 */
import {
  type PlotomicsData,
  type PlotomicsFactory,
  type PlotomicsInstance,
  type PlotomicsTheme,
  resolveTheme,
  createTooltip,
  createPlotBox,
  type Tooltip,
  measure,
  releaseContainer,
  dpr,
  serializeSVG,
  padSVG,
  compositePNG,
  rangeTicks,
  spaceTicks,
  zeroTicks,
  fitZeroTicks,
  formatTick,
  formatTicks,
  defaultTheme,
  type TextSizes,
  textSizes,
  textWidth as measureText,
  fitText,
  categoricalColors,
  rgbToHex,
  type LegendBox,
  type LegendHandle,
  type LegendItem,
  type LegendPosition,
  type LegendSpec,
  layoutLegend,
  drawLegend,
  createEmphasis,
  fromLegend,
  FADED_OPACITY,
  axisStyle,
} from "../core/index.js";
import { type TitleOptions, withTitles } from "../core/titles.js";
import { guardDestroy, textDescent } from "../core/dom.js";
import {
  canvasColours,
  hideUnreadableColours,
  setCanvasColour,
} from "../core/paint.js";
import type { PlotArea } from "../core/stack.js";

export interface LollipopOptions extends TitleOptions {
  /** Radius of the smallest stem head, in pixels. */
  minHeadRadius: number;
  /** Radius of the most recurrent stem head, in pixels. */
  maxHeadRadius: number;
  /** Draw the post-translational modification track. */
  showPtms: boolean;
  /** Draw the domain rectangles on the backbone. */
  showDomains: boolean;
  /** Draw the variant-class legend. */
  showLegend: boolean;
  /**
   * Where the legend goes: "bottom" (the default), in rows under the
   * residue axis; "top", in rows above the plot; "right", in a column
   * right of the stems; or "none". It lists the variant classes in round
   * swatches, and ends with a key of the modification track when there
   * are sites. Above or below the plot it takes at most a fifth of the
   * height, and at the right at most a quarter of the width; entries past
   * the room are counted in a "+N more" entry. Hovering a class fades the
   * heads, stems and labels of the other classes. A click on a class, or
   * on a head, keeps its class picked out until a second click on it or a
   * click on empty space.
   */
  legendPosition: LegendPosition;
  /**
   * How many of the most recurrent variants get a label when
   * `meta.labelIndex` is not given. The default, 12, is the default of
   * `label_top_n` in R and Python.
   */
  labelTopN: number;
  /**
   * Where the variant labels go. "above", the default, sets them above the
   * plot, rotated, each joined to its stem by a thin leader line that fans
   * out sideways where hotspots crowd, so no two labels touch. Their room
   * comes from the top of the plot. A label too long for that room is cut
   * with an ellipsis, or left out when fewer than three of its characters
   * would show, and when the labels do not all fit across the plot, the
   * least recurrent are left out. "beside" puts each label next to its
   * head, or a few rows above it, which suits small widgets. When no label
   * fits above the plot, as in a small widget, the labels go beside their
   * heads.
   */
  labelLayout: "above" | "beside";
  /**
   * Scale of the count axis: "linear" (the default), "sqrt" or "log"
   * (log10). A square-root or log axis spreads out the low counts when a
   * few hotspots dwarf the rest. The log axis starts at 1, so a variant
   * seen once sits on the baseline; counts below 1, such as frequencies,
   * start it at the power of ten under the smallest count. Any other value
   * reads as "linear".
   */
  yScale: "linear" | "sqrt" | "log";
  /** Colour of the bare backbone between domains. */
  backboneColor: string;
  stemColor: string;
  yLabel: string;
  /**
   * Theme overrides. `categorical` colours the variant classes only; the
   * domains take `meta.domainColors` or {@link DOMAIN_PALETTE}.
   */
  theme: Partial<PlotomicsTheme>;
}

export const defaultLollipopOptions: LollipopOptions = {
  minHeadRadius: 3,
  maxHeadRadius: 11,
  showPtms: true,
  showDomains: true,
  showLegend: true,
  legendPosition: "bottom",
  labelTopN: 12,
  labelLayout: "above",
  yScale: "linear",
  backboneColor: "#E6DCC8",
  stemColor: "#93a1b8",
  yLabel: "samples",
  theme: {},
};

export interface LollipopDomain {
  /**
   * The domain's name. A missing name, null (NA in R, None in Python),
   * draws no text.
   */
  name: string | null;
  start: number;
  end: number;
}
export interface LollipopPtm {
  position: number;
  /**
   * The kind of modification, such as "Phosphorylation". A missing type,
   * null (NA in R, None in Python), reads "NA".
   */
  type: string | null;
}

const SVG_NS = "http://www.w3.org/2000/svg";
/** Smallest height of the backbone / domain band. */
const BACKBONE_H = 22;
/** Height of the PTM tick track under the backbone. */
const PTM_H = 14;
/**
 * Height of a variant label box, and the step between label rows, for
 * 11 px labels. The plot passes the height for its own label size.
 */
const LABEL_H = 12;
/** Label rows a label may climb above its own head to find free space. */
const LABEL_MAX_ROWS = 4;
/** Angle of the labels above the plot, in degrees up from the horizontal. */
const LABEL_ANGLE = 60;
/**
 * The largest share of the plot height the labels above it may take. It
 * holds about as many letters of 13 px labels as 0.3 held of 11 px ones.
 */
const LABEL_ROOM_SHARE = 0.35;
/**
 * Opacity of a head, and of a stem, for the rarest variants and for the
 * most recurrent ones; see {@link headWeight}. A head is drawn opaque, in
 * its colour at this opacity over the background, so a head over another
 * keeps its own colour.
 */
const HEAD_ALPHA = [0.5, 0.92] as const;
const STEM_ALPHA = [0.35, 1] as const;

/** The opacity step of a head: 0 for the rarest to 8 for a hotspot. */
function headStep(count: number, maxCount: number): number {
  return Math.round(headWeight(count, maxCount) * 8);
}

/** The opacity of a head, in eighths of the way from rare to a hotspot. */
function headAlpha(count: number, maxCount: number): number {
  return (
    HEAD_ALPHA[0] +
    ((HEAD_ALPHA[1] - HEAD_ALPHA[0]) * headStep(count, maxCount)) / 8
  );
}
/** Weight of the text of the counts in the heads. */
const COUNT_WEIGHT = "600";
/**
 * Intervals the count axis aims for at most. A round step can give a few
 * more, as {@link zeroTicks} covers the tallest stem with whole steps.
 */
const COUNT_TICKS = 5;
/** Domain name colours: light on a dark fill, dark on a light one. */
const DOMAIN_TEXT_LIGHT = "#FBF7EF";
const DOMAIN_TEXT_DARK = "#233038";
/**
 * The domain fills when `meta.domainColors` is not given. They take the place
 * of `theme.categorical`, which colours the variant classes. The tones are
 * solid but deeper than the default class colours, and none of them is a
 * default class colour, so a domain never reads as a variant class. Each is
 * dark enough for the light domain name, at a contrast of 4.5 to 1 or more.
 * Neighbours, the eighth and the first included, differ by a CIE76 distance
 * of 25 or more in normal vision, and in deuteranopia and protanopia as
 * Machado et al. (2009) simulate them. The colours repeat past the eighth
 * domain. The R and Python docs of `domain_colors` list them.
 */
export const DOMAIN_PALETTE: readonly string[] = [
  "#6A5FA8", // violet
  "#A8584F", // brick
  "#467684", // grey teal
  "#8E6C1F", // ochre
  "#3F74A3", // steel blue
  "#62722A", // olive
  "#8C4F86", // plum
  "#A85A22", // burnt orange
];
/** Fewest characters of a cut domain name, before its ellipsis. */
const DOMAIN_MIN_CHARS = 3;
/** The key of the legend entry of the modification track. */
const PTM_KEY = "ptm";
/** Space between a legend above the plot and the labels or stems under it. */
const LEGEND_TOP_GAP = 6;
/** Space under the descent of the last row of a legend below the plot. */
const LEGEND_BOTTOM_GAP = 2;
/** Space between the stems and a legend at the right, in px. */
const LEGEND_RIGHT_GAP = 12;
/** Widest a legend at the right gets, as a share of the width. */
const LEGEND_RIGHT_SHARE = 0.25;
/** Largest share of the height a legend above or below the plot takes. */
const LEGEND_ROW_SHARE = 0.2;
/**
 * Room a line of text takes above and below its baseline, as a share of its
 * size. This covers the font box of the common system fonts.
 */
const ASCENT = 1.08;
const DESCENT = 0.26;
/** Text sizes of the default theme, for a layout computed without a theme. */
const DEFAULT_SIZES = textSizes(defaultTheme);

/** How far below a line a text's baseline goes to centre the text on it. */
function midline(size: number): number {
  return size * 0.35;
}

/**
 * Where the text around the plot goes for the given text sizes: offsets
 * below the residue axis of its labels and its title,
 * and the size of the parts that hold text. Each line starts under the font
 * box of the line above it.
 */
function lollipopText(s: TextSizes) {
  const tick = 6 + s.label;
  const title = tick + Math.ceil(DESCENT * s.label + ASCENT * s.axisTitle) + 1;
  const axisText = Math.ceil(title + DESCENT * s.axisTitle) + 1;
  return {
    /** x of the rotated y title, far enough right for its letters. */
    titleX: Math.ceil(1.1 * s.axisTitle),
    tick,
    title,
    /** Room under the residue axis for its labels and title. */
    axisText,
    /** Height of one legend row. */
    legendRowH: Math.round(s.label + 4),
    /** Height of a variant label box, and the step between label rows. */
    labelH: Math.round(s.label + 1),
    /** Height of the backbone band, which holds the domain names. */
    backboneH: Math.max(
      BACKBONE_H,
      Math.ceil((ASCENT + DESCENT) * s.small) + 6,
    ),
  };
}

// ---------------------------------------------------------------------------
// Pure helpers (unit-tested without a GPU; see test/lollipop.test.ts)
// ---------------------------------------------------------------------------

export interface LollipopLayout {
  left: number;
  right: number;
  /** Top of the stem area. */
  top: number;
  /** Baseline the stems rise from, and the top of the backbone band. */
  baseline: number;
  backboneTop: number;
  backboneBottom: number;
  ptmTop: number;
  axisY: number;
  innerW: number;
  stemH: number;
}

/** The size of the legend {@link layoutLollipop} keeps room for. */
export interface LollipopLegendSize {
  /** Where the legend goes; "none" takes no room. */
  position: LegendPosition;
  /** Its width and height in px; a legend of 0 x 0 takes no room. */
  width: number;
  height: number;
}

/**
 * Frame the plot from the bottom up: legend rows, then the residue axis with
 * its tick labels and title below `axisY`, then the PTM track, the backbone,
 * and the stem area above it.
 *
 * With `legend`, the legend takes the room of its size where it goes: under
 * the residue axis, above the plot, or right of the stems, and `legendRows`
 * is not read. Without it, `legendRows` rows of legend go under the axis.
 */
export function layoutLollipop(
  width: number,
  height: number,
  opts: Pick<LollipopOptions, "showPtms" | "showLegend">,
  /** Rows of legend entries; the legend wraps, so it can need several. */
  legendRows = 1,
  /** Text sizes; those of the default theme when omitted. */
  sizes: TextSizes = DEFAULT_SIZES,
  /** Width in px of the widest y tick label. */
  tickWidth = 0,
  /** Width in px of the label of the last residue tick. */
  endWidth = 0,
  /**
   * Room above the stem area in px, such as the room of the labels above
   * the plot and their leader lines. By default the room of a head and two
   * label rows.
   */
  topRoom?: number,
  /** The size of the legend and where it goes; see above. */
  legend?: LollipopLegendSize,
): LollipopLayout {
  const t = lollipopText(sizes);
  // The y tick labels sit between the rotated y title and the stems.
  const left = Math.max(
    52,
    Math.ceil(t.titleX + DESCENT * sizes.axisTitle + 3 + tickWidth + 8),
  );
  const shown =
    opts.showLegend && legend && legend.width > 0 && legend.height > 0
      ? legend
      : null;
  // The last residue label is centred on the right end of the axis; a
  // legend at the right comes after it.
  const right =
    Math.max(16, Math.ceil(endWidth / 2) + 2) +
    (shown?.position === "right" ? shown.width + LEGEND_RIGHT_GAP : 0);
  // Room above the tallest stem for its head and two label rows, so a label
  // on the most recurrent variant never rides the top edge, under a legend
  // above the plot.
  const top =
    (shown?.position === "top" ? shown.height + LEGEND_TOP_GAP : 0) +
    (topRoom !== undefined && Number.isFinite(topRoom) && topRoom >= 0
      ? topRoom
      : Math.max(40, 2 * t.labelH + 16));
  let legendH = 0;
  if (legend) {
    if (shown?.position === "bottom")
      legendH = shown.height + LEGEND_BOTTOM_GAP;
  } else if (opts.showLegend && legendRows > 0) {
    legendH = legendRows * t.legendRowH + 4;
  }
  const ptmH = opts.showPtms ? PTM_H : 0;

  const axisY = height - legendH - t.axisText;
  const ptmTop = axisY - ptmH;
  const backboneBottom = ptmTop - 2;
  const backboneTop = backboneBottom - t.backboneH;
  const baseline = backboneTop;

  return {
    left,
    right,
    top,
    baseline,
    backboneTop,
    backboneBottom,
    ptmTop,
    axisY,
    innerW: Math.max(1, width - left - right),
    stemH: Math.max(1, baseline - top),
  };
}

/**
 * Head radius for a recurrence count. Area scales with count (so a variant seen
 * twice as often looks twice as big, rather than four times), which is the
 * convention every published lollipop uses.
 */
export function headRadius(
  count: number,
  maxCount: number,
  min: number,
  max: number,
): number {
  if (maxCount <= 0) return min;
  const t = Math.sqrt(Math.max(0, count) / maxCount);
  return min + t * (max - min);
}

/**
 * How much a head stands out, from near 0 for the rarest variants to 1
 * for those with 16% of the largest count or more: the head radius scale
 * (the square root of the count share) over 0.4, capped at 1. The head
 * and its stem are drawn lighter as it falls, so a dense run of one-off
 * variants reads as a quiet band along the baseline.
 */
export function headWeight(count: number, maxCount: number): number {
  if (!(maxCount > 0) || !(count > 0)) return 0;
  return Math.min(1, Math.sqrt(count / maxCount) / 0.4);
}

/**
 * Whether a count `width` px wide, in digits of `size` px, fits inside a head
 * of radius `radius` with a pixel to spare: the box of the digits, as tall as
 * 0.72 of the size, lies in the circle.
 */
export function countFits(
  width: number,
  size: number,
  radius: number,
): boolean {
  const hx = width / 2 + 1;
  const hy = 0.36 * size + 1;
  return hx * hx + hy * hy <= radius * radius;
}

/**
 * The rows of the `n` most recurrent variants, in row order: the labels R
 * and Python pick with `label_top_n`. Equal counts keep their row order and a
 * missing count comes last, as R's `order(-count)` and numpy's stable
 * `argsort(-count)` have them.
 */
export function topLabelIndex(counts: ArrayLike<number>, n: number): number[] {
  // Infinity labels every variant, as R's label_top_n = Inf does.
  const k = Number.isNaN(n) ? 0 : Math.max(0, Math.floor(n));
  if (k === 0) return [];
  const rank = (i: number) => {
    const v = counts[i];
    return typeof v === "number" && Number.isFinite(v) ? v : -Infinity;
  };
  const rows = Array.from({ length: counts.length }, (_, i) => i);
  rows.sort((a, b) => rank(b) - rank(a) || a - b);
  return rows.slice(0, k).sort((a, b) => a - b);
}

/**
 * Stack the variants that share a residue on one stem. Each variant spans
 * `base` to `top` in count units: the most recurrent sits at the bottom and
 * the others follow by count (ties keep their row order), so the top of a
 * stem is the residue's total. `order` is the drawing order, bottom head
 * first, so a head drawn later is the one on top. A variant whose position
 * is missing (null or NaN) or infinite stands on no stem: it is left out of
 * `order`, and its `base` and `top` are 0.
 */
export function stackVariants(
  positions: ArrayLike<number>,
  counts: ArrayLike<number>,
): { base: number[]; top: number[]; order: number[] } {
  const n = Math.min(positions.length, counts.length);
  // A missing (null or NaN) or negative count weighs nothing, so it cannot
  // turn the rest of its stem into NaN.
  const w = (i: number) => countOf(counts[i]);
  // A missing position read as 0 by the sort put the variant left of
  // residue 1, and a NaN one started a stack of its own; either could set
  // the top of the count axis.
  const order: number[] = [];
  for (let i = 0; i < n; i += 1) {
    if (Number.isFinite(positions[i])) order.push(i);
  }
  order.sort(
    (a, b) =>
      (positions[a] as number) - (positions[b] as number) ||
      w(b) - w(a) ||
      a - b,
  );
  const base = new Array<number>(n).fill(0);
  const top = new Array<number>(n).fill(0);
  let prevPos = Number.NaN;
  let sum = 0;
  for (const i of order) {
    const p = positions[i] as number;
    if (p !== prevPos) {
      prevPos = p;
      sum = 0;
    }
    base[i] = sum;
    sum += w(i);
    top[i] = sum;
  }
  return { base, top, order };
}

/** A count as a number of samples: missing or negative counts are 0. */
function countOf(v: number | null | undefined): number {
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0;
}

/** A box in px, used for labels and the heads they must not cover. */
export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/**
 * One place a label may go: the text anchor point (x by `anchor`, y the
 * baseline) and, for a label away from its head, where its leader line ends.
 */
export interface LabelSpot {
  x: number;
  y: number;
  anchor: "middle" | "start" | "end";
  leader?: { x: number; y: number };
}

/** A label to place: its width and the spots to try, best first. */
export interface LabelCandidate {
  width: number;
  spots: LabelSpot[];
  /**
   * How far the drawn letters reach below the baseline, in px, which
   * `bounds.bottom` is checked against. A sixth of a row, the descent of
   * the label box, when not given.
   */
  descent?: number;
}

/** The box a label of `width` takes at `spot`, in a row `labelH` tall. */
function labelBox(spot: LabelSpot, width: number, labelH: number): Box {
  const x0 =
    spot.anchor === "middle"
      ? spot.x - width / 2
      : spot.anchor === "start"
        ? spot.x
        : spot.x - width;
  // The box runs from the cap height of the label to its descent, which
  // takes a sixth of the row.
  const descent = labelH / 6;
  return {
    x0,
    y0: spot.y - labelH + descent,
    x1: x0 + width,
    y1: spot.y + descent,
  };
}

/**
 * Place variant labels so none overlaps another label, a leader line or any
 * head. Labels are placed in the order given (most important first), each at
 * the first of its spots that is free and inside `bounds`; a centred label is
 * first moved sideways to fit the bounds. `bounds.bottom`, when given, is
 * the lowest the drawn letters of a label may reach, such as the top of the
 * domain band. A label with no free spot is dropped (null). Deterministic,
 * so a redraw and an export agree.
 */
export function placeLabels(
  candidates: LabelCandidate[],
  obstacles: Box[],
  bounds: { left: number; right: number; top: number; bottom?: number },
  /** Height of a label box; see {@link labelBox}. */
  labelH = LABEL_H,
): (LabelSpot | null)[] {
  const placed: Box[] = [];
  const hits = (b: Box, others: Box[]) =>
    others.some(
      (o) => b.x0 < o.x1 && b.x1 > o.x0 && b.y0 < o.y1 && b.y1 > o.y0,
    );
  return candidates.map((c) => {
    for (const s of c.spots) {
      const spot =
        s.anchor === "middle"
          ? {
              ...s,
              x: Math.min(
                Math.max(s.x, bounds.left + c.width / 2),
                bounds.right - c.width / 2,
              ),
            }
          : s;
      const box = labelBox(spot, c.width, labelH);
      const inkBottom = spot.y + (c.descent ?? labelH / 6);
      if (
        box.y0 < bounds.top ||
        (bounds.bottom !== undefined && inkBottom > bounds.bottom + 0.5) ||
        box.x0 < bounds.left - 0.5 ||
        box.x1 > bounds.right + 0.5
      ) {
        continue;
      }
      if (hits(box, placed) || hits(box, obstacles)) continue;
      // A leader line must not cross a label already placed.
      let lead: Box | null = null;
      if (spot.leader) {
        lead = {
          x0: Math.min(spot.leader.x, spot.x) - 1,
          y0: Math.min(spot.leader.y, spot.y + 2),
          x1: Math.max(spot.leader.x, spot.x) + 1,
          y1: Math.max(spot.leader.y, spot.y + 2),
        };
        if (hits(lead, placed)) continue;
      }
      placed.push(box);
      if (lead) placed.push(lead);
      return spot;
    }
    return null;
  });
}

/**
 * The text of the legend key of the modification track: "PTM: " and the
 * distinct types in order of first appearance, a missing one as "NA"; "PTM"
 * alone for no sites.
 */
export function ptmKeyText(ptms: readonly LollipopPtm[]): string {
  const types: string[] = [];
  for (const p of ptms) {
    const t = p.type ?? "NA";
    if (!types.includes(t)) types.push(t);
  }
  return types.length ? `PTM: ${types.join(", ")}` : "PTM";
}

/**
 * The modification sites at the residue nearest `x`, when it lies within
 * `reach` px of `x`; `toX` turns a residue into px. Sites with a missing
 * position are never hit. Several kinds of modification at one residue
 * come back together, in the order given.
 */
export function ptmsAt(
  ptms: readonly LollipopPtm[],
  x: number,
  toX: (residue: number) => number,
  reach = 4,
): LollipopPtm[] {
  let best: number | null = null;
  let bestD = Infinity;
  for (const p of ptms) {
    if (!Number.isFinite(p.position)) continue;
    const d = Math.abs(toX(p.position) - x);
    if (d <= reach && d < bestD) {
      bestD = d;
      best = p.position;
    }
  }
  return best === null ? [] : ptms.filter((p) => p.position === best);
}

/**
 * Residue ticks for the axis: round positions (multiples of 1, 2 or 5 x 10^k)
 * with 1 and the protein length at the ends. A round tick too close to an end
 * is left out, so the last two labels never overlap.
 */
export function residueTicks(length: number, count = 6): number[] {
  return rangeTicks(length, count);
}

/**
 * Ticks for the count axis of stems up to `max` on an axis `lengthPx` tall:
 * round values from 0, as many as keep `minGapPx` between neighbouring
 * labels, and 0 and the top alone when they keep `endGapPx` (see
 * {@link fitZeroTicks}). With `integer`, for counts that are all whole numbers, the steps
 * are whole numbers too, since a count of samples has no fractions; without
 * it, counts below 1, such as frequencies, get decimal steps. The stems are
 * scaled against `top`, the round value at the top of the axis.
 */
export function countTicks(
  max: number,
  lengthPx: number,
  minGapPx: number,
  integer = true,
  endGapPx = minGapPx,
): { ticks: number[]; top: number; step: number } {
  return fitZeroTicks(max, lengthPx, {
    integer,
    maxCount: COUNT_TICKS,
    minGapPx,
    endGapPx,
  });
}

/** A scale of the count axis. */
export type LollipopYScale = "linear" | "sqrt" | "log";

/** The count axis: where each count sits, and the ticks it labels. */
export interface CountAxis {
  /** The tick values, from the baseline up. */
  ticks: number[];
  /** The label of each tick. */
  labels: string[];
  /** The count at the baseline: 0, or the start of a log axis. */
  floor: number;
  /** The count at the top of the axis. */
  top: number;
  /**
   * Where a count sits, as a share of the stem height: 0 at the floor and
   * 1 at the top. A count under the floor of a log axis sits on it.
   */
  at(count: number): number;
}

/**
 * The count axis of stems up to `max` on an axis `lengthPx` tall. A linear
 * axis takes the round steps of {@link countTicks}. A square-root axis runs
 * from 0, and a log10 axis from its floor: 1, or for counts below 1 the
 * power of ten at or under `minPositive`, the smallest count above 0. Both
 * end at the round top a linear axis would take, at least twice the floor
 * of a log axis. Between the floor and the top they label 1, 2 and 5 times
 * the powers of ten, the powers first, then the fives and the twos, each
 * when it keeps `minGapPx` from every label taken. The floor and the top
 * keep `endGapPx` between them, or the top stands alone.
 */
export function countAxis(
  scale: LollipopYScale,
  max: number,
  lengthPx: number,
  minGapPx: number,
  opts: { integer?: boolean; endGapPx?: number; minPositive?: number } = {},
): CountAxis {
  const integer = opts.integer ?? true;
  const endGap = opts.endGapPx ?? minGapPx;
  if (scale !== "sqrt" && scale !== "log") {
    const t = countTicks(max, lengthPx, minGapPx, integer, endGap);
    return {
      ticks: t.ticks,
      labels: formatTicks(t.ticks, t.step),
      floor: 0,
      top: t.top,
      at: (v) => (t.top > 0 && Number.isFinite(v) ? v / t.top : 0),
    };
  }
  const round = zeroTicks(max, COUNT_TICKS, { integer });
  let top = round.top;
  let topStep = round.step;
  let floor = 0;
  if (scale === "log") {
    const low = opts.minPositive;
    floor =
      low !== undefined && Number.isFinite(low) && low > 0 && low < 1
        ? 10 ** Math.floor(Math.log10(low) + 1e-9)
        : 1;
    floor = Number(floor.toPrecision(12));
    if (!(top >= 2 * floor)) {
      top = 2 * floor;
      topStep = floor;
    }
  }
  const span = Math.log10(top / (floor || 1));
  const at =
    scale === "sqrt"
      ? (v: number) =>
          Number.isFinite(v) ? Math.sqrt(Math.max(0, v) / top) : 0
      : (v: number) =>
          Number.isFinite(v)
            ? Math.log10(Math.max(v, floor) / floor) / span
            : 0;
  // 1, 2 and 5 times the powers of ten between the floor and the top: the
  // powers first, then the fives, then the twos, each class from the top
  // down.
  const lowest =
    scale === "log"
      ? floor
      : integer
        ? 1
        : 10 ** (Math.floor(Math.log10(top)) - 2);
  const candidates: { v: number; rank: number }[] = [];
  for (
    let e = Math.floor(Math.log10(lowest) + 1e-9);
    10 ** e < top && e < 400;
    e += 1
  ) {
    for (const [m, rank] of [
      [1, 0],
      [5, 1],
      [2, 2],
    ] as const) {
      const v = Number((m * 10 ** e).toPrecision(12));
      if (v > floor && v >= lowest * (1 - 1e-9) && v < top * (1 - 1e-9)) {
        candidates.push({ v, rank });
      }
    }
  }
  candidates.sort((a, b) => a.rank - b.rank || b.v - a.v);
  const y = (v: number) => at(v) * lengthPx;
  const kept: number[] =
    lengthPx >= endGap ? [floor, top] : lengthPx > 0 ? [top] : [];
  if (kept.length) {
    for (const { v } of candidates) {
      if (kept.every((k) => Math.abs(y(k) - y(v)) >= minGapPx)) kept.push(v);
    }
  }
  kept.sort((a, b) => a - b);
  const labels = kept.map((v) =>
    v === 0
      ? "0"
      : v === top
        ? formatTick(v, topStep)
        : formatTick(v, 10 ** Math.floor(Math.log10(v) + 1e-9)),
  );
  return { ticks: kept, labels, floor, top, at };
}

/**
 * Anchor positions for labels set side by side, such as the rotated labels
 * above a lollipop: as close as they can be to their `ideal` positions, in
 * the same order, with `gap` or more between neighbours, none left of `lo`,
 * and each at or left of its bound in `hi` (one number for all). The
 * positions that move least in the squared sense, found by pooling
 * neighbours that would cross, as in isotonic regression. `ideal` has to be in
 * increasing order. Null when the labels cannot all fit.
 */
export function spreadLabels(
  ideal: readonly number[],
  gap: number,
  lo: number,
  hi: number | readonly number[],
): number[] | null {
  const n = ideal.length;
  if (n === 0) return [];
  const bound = (i: number) =>
    typeof hi === "number" ? hi : ((hi[i] as number | undefined) ?? Infinity);
  // With q_i = p_i - i * gap, the gaps hold when q never decreases.
  const blocks: { sum: number; n: number }[] = [];
  for (let i = 0; i < n; i += 1) {
    blocks.push({ sum: (ideal[i] as number) - i * gap, n: 1 });
    for (;;) {
      const b = blocks[blocks.length - 1] as { sum: number; n: number };
      const a = blocks[blocks.length - 2];
      if (!a || a.sum / a.n <= b.sum / b.n) break;
      a.sum += b.sum;
      a.n += b.n;
      blocks.pop();
    }
  }
  const q: number[] = [];
  for (const b of blocks) for (let k = 0; k < b.n; k += 1) q.push(b.sum / b.n);
  // A label's bound also holds every label left of it.
  const upper = new Array<number>(n);
  let m = Infinity;
  for (let i = n - 1; i >= 0; i -= 1) {
    m = Math.min(m, bound(i) - i * gap);
    upper[i] = m;
  }
  if (!((upper[0] as number) >= lo)) return null;
  return q.map(
    (v, i) => Math.min(Math.max(v, lo), upper[i] as number) + i * gap,
  );
}

/**
 * The reach of a label `width` px wide in text of `size` px, rotated up by
 * `angle` degrees about its anchor, which sits on the middle of its first
 * letter: how far its font box goes left, right, up and down of the anchor.
 */
export function rotatedLabelExtent(
  width: number,
  size: number,
  angle = LABEL_ANGLE,
): { left: number; right: number; up: number; down: number } {
  const a = (angle * Math.PI) / 180;
  const sin = Math.sin(a);
  const cos = Math.cos(a);
  // Across the text, the font box runs from 0.73 of the size above the
  // middle line of the letters to 0.61 below it.
  const above = (ASCENT - 0.35) * size;
  const below = (DESCENT + 0.35) * size;
  return {
    left: above * sin,
    right: width * cos + below * sin,
    up: width * sin + above * cos,
    down: below * cos,
  };
}

/**
 * Colour of a domain name on a domain filled with `fill`: dark text on a
 * light fill, such as yellow or sky blue, and light text on a dark one.
 * `fill` is a hex colour; the plot first reads a named, translucent or
 * var() colour as the canvas draws it. Any other value keeps the light
 * text.
 */
export function domainTextColor(fill: string): string {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(fill.trim())?.[1];
  if (!hex) return DOMAIN_TEXT_LIGHT;
  const full = hex.length === 3 ? hex.replace(/./g, (c) => c + c) : hex;
  const r = Number.parseInt(full.slice(0, 2), 16);
  const g = Number.parseInt(full.slice(2, 4), 16);
  const b = Number.parseInt(full.slice(4, 6), 16);
  // Rec. 601 luma, the rule the profile banner uses for its group names.
  return (r * 299 + g * 587 + b * 114) / 1000 > 150
    ? DOMAIN_TEXT_DARK
    : DOMAIN_TEXT_LIGHT;
}

/**
 * The order to draw the domains in: the longest first, so a domain inside
 * another, such as a motif inside a larger domain, is drawn over it and
 * stays in view whatever the order of the table. Equal lengths keep their
 * order. The last domain drawn at a point is the innermost one there.
 */
export function domainOrder(
  domains: readonly { start: number; end: number }[],
): number[] {
  const len = (i: number) => {
    const d = domains[i] as { start: number; end: number };
    const v = d.end - d.start;
    return Number.isFinite(v) ? v : 0;
  };
  return Array.from(domains, (_, i) => i).sort(
    (a, b) => len(b) - len(a) || a - b,
  );
}

/**
 * The parts of the span `x0` to `x1` that none of the `covers` hides,
 * widest first (equal widths left to right). The name of a domain goes in
 * the widest part of it left in view by the domains drawn over it.
 */
export function visibleSpans(
  x0: number,
  x1: number,
  covers: readonly (readonly [number, number])[],
): [number, number][] {
  let parts: [number, number][] = x1 > x0 ? [[x0, x1]] : [];
  for (const [c0, c1] of covers) {
    const lo = Math.min(c0, c1);
    const hi = Math.max(c0, c1);
    const next: [number, number][] = [];
    for (const [a, b] of parts) {
      if (hi <= a || lo >= b) {
        next.push([a, b]);
        continue;
      }
      if (lo > a) next.push([a, lo]);
      if (hi < b) next.push([hi, b]);
    }
    parts = next;
  }
  return parts.sort((p, q) => q[1] - q[0] - (p[1] - p[0]) || p[0] - q[0]);
}

/** The labels above the plot, placed, and the rows of their leader lines. */
interface AbovePlan {
  /**
   * Each label: its variant, its text (cut to fit), the x of its stem and
   * the x of its anchor, in the order of the anchors.
   */
  items: { i: number; text: string; x: number; p: number }[];
  /** y of the anchors, on the middle line of the letters. */
  anchorY: number;
  /** Where the leader lines start to fan out, and where they reach their stems' x. */
  fanTop: number;
  fanBottom: number;
  /** Room the labels and their leader lines take above the stems. */
  room: number;
}

/**
 * Fill a rectangle with its corners rounded to `r` px, or square on a
 * canvas that cannot round them.
 */
function fillRounded(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  if (rr > 0 && typeof ctx.roundRect === "function") {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, rr);
    ctx.fill();
  } else {
    ctx.fillRect(x, y, w, h);
  }
}

/** The handle {@link createLollipop} returns. */
export interface LollipopInstance extends PlotomicsInstance<LollipopOptions> {
  /**
   * Where the stems are drawn in the element, and the residues from 1 to
   * the protein length across it as `x`. A stack lines a track of residues
   * up with them; the plot does not zoom, so the stack keeps that range.
   */
  plotArea(): PlotArea;
}

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

const createUntitled: PlotomicsFactory<LollipopOptions, LollipopInstance> = (
  el,
  initial,
) => {
  let opts: LollipopOptions = mergeOptions(
    defaultLollipopOptions,
    initial.options,
  );
  let theme = resolveTheme(opts.theme);
  let sizes = textSizes(theme);
  let data: PlotomicsData = initial.data ?? { columns: {} };

  let width = 0;
  let height = 0;
  let layout = layoutLollipop(0, 0, opts);
  /** The legend of the last render and its corner; null for none. */
  let legend: { box: LegendBox; x: number; y: number } | null = null;
  /** The legend drawn last; null with none. */
  let legendShown: LegendHandle | null = null;
  /**
   * The class picked out from the legend or by a click on a head, by its
   * index as text, whose heads, stems and labels keep their colour while
   * those of the other classes fade. A change draws the canvas again and
   * sets the opacities of the labels and the legend, leaving the legend's
   * elements in place, so the one under the pointer stays the same
   * element. While `quiet`, as when new data clears it, nothing is drawn.
   */
  let quiet = false;
  const emphasis = createEmphasis((active) => {
    if (quiet) return;
    paint();
    fadeMarks();
    legendShown?.setActive(active);
  });
  /**
   * The overlay's marks of single variants, the counts in the heads and
   * the labels with their leader lines, each with the key of its class,
   * to fade with the class.
   */
  let classMarks: { key: string | null; el: SVGElement }[] = [];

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

  // ---- accessors ----
  const plen = () => Math.max(1, (data.meta?.length as number) ?? 1);
  const positions = () => (data.columns.position as ArrayLike<number>) ?? [];
  const counts = () => (data.columns.count as ArrayLike<number>) ?? [];
  const vclasses = () => (data.columns.class as (string | null)[]) ?? [];
  const labels = () => (data.columns.label as string[]) ?? [];
  const classes = () => (data.meta?.classes as (string | null)[]) ?? [];
  const domains = () => (data.meta?.domains as LollipopDomain[]) ?? [];
  const ptms = () => (data.meta?.ptms as LollipopPtm[]) ?? [];
  const labelIndex = (): number[] => {
    const given = data.meta?.labelIndex;
    if (Array.isArray(given)) return given as number[];
    // A variant with no position ranks as one with no count: last.
    const pos = positions();
    const c = counts();
    const ranked = Array.from({ length: c.length }, (_, i) =>
      Number.isFinite(pos[i]) ? (c[i] as number) : Number.NaN,
    );
    return topLabelIndex(ranked, opts.labelTopN);
  };
  function classColors(): string[] {
    const given = data.meta?.classColors as string[] | undefined;
    if (given && given.length) return given;
    return categoricalColors(theme.categorical, classes().length);
  }
  /** Domain fills, used in turn: the given ones or the domain palette. */
  function domainColors(): readonly string[] {
    const given = data.meta?.domainColors as string[] | undefined;
    if (given && given.length) return given;
    return DOMAIN_PALETTE;
  }
  // Variants at one residue share a stem; see stackVariants. The largest
  // single count (the head size scale) and the tallest stem (the y scale)
  // are kept with the stack, so each draw reads them once.
  let stack = stackVariants([], []);
  /**
   * The index of each variant's class in `meta.classes`, -1 for a class
   * not listed there, kept with the stack.
   */
  let classIdx: number[] = [];
  let countMax = 1;
  let stackMax = 1;
  // Whether every count is a whole number, which gives the count axis
  // whole-number steps.
  let wholeCounts = true;
  // The count axis, fitted to the stem area on each render. The stems are
  // scaled against its round top.
  let yAxis: CountAxis = countAxis("linear", 1, 1, 1);
  // The smallest count above 0 of a drawn variant, where a log axis of
  // counts below 1 starts.
  let minCount: number | undefined;
  // The labels above the plot, placed for the current draw: null in the
  // "beside" layout, or when there is no label to draw.
  let above: AbovePlan | null = null;
  // The room above the stems those labels take; undefined for the default.
  let topRoom: number | undefined;
  /** Each drawn head in drawing order, measured once a render. */
  let headGeo: { i: number; x: number; y: number; r: number }[] = [];
  /** The widest count label, measured once a render. */
  let tickWidthCache: number | undefined;
  /** Text widths measured in this render, by size and text. */
  let widthCache = new Map<string, number>();
  /**
   * The drawn heads by cell of a grid `headCell` px wide, as indices into
   * `headGeo`, to find the heads near a point. The cells run down each
   * column in turn (see cellAt).
   */
  let headGrid: (number[] | undefined)[] = [];
  let headCell = 1;
  let gridCols = 1;
  let gridRows = 1;
  /**
   * The index in `headGrid` of the cell in column `gx` and row `gy`. A cell
   * off the grid counts as the nearest one on it, so a head drawn outside
   * the plot is still found, with the heads near the edge.
   */
  function cellAt(gx: number, gy: number): number {
    const cx = Math.min(gridCols - 1, Math.max(0, gx));
    const cy = Math.min(gridRows - 1, Math.max(0, gy));
    return cx * gridRows + cy;
  }
  /** The scale of the count axis; anything but "sqrt" or "log" is linear. */
  const yScale = (): LollipopYScale =>
    opts.yScale === "sqrt" || opts.yScale === "log" ? opts.yScale : "linear";
  function restack() {
    stack = stackVariants(positions(), counts());
    const c = counts();
    const pos = positions();
    const cls = vclasses();
    const first = new Map<string | null, number>();
    classes().forEach((name, k) => {
      if (!first.has(name)) first.set(name, k);
    });
    classIdx = Array.from({ length: c.length }, (_, i) => {
      const name = cls[i];
      return name === undefined ? -1 : (first.get(name) ?? -1);
    });
    countMax = 0;
    minCount = undefined;
    wholeCounts = true;
    for (let i = 0; i < c.length; i += 1) {
      // A variant with no position is not drawn, so it sets no scale.
      if (!Number.isFinite(pos[i])) continue;
      countMax = Math.max(countMax, countOf(c[i]));
      const v = c[i] as number;
      if (Number.isFinite(v) && !Number.isInteger(v)) wholeCounts = false;
      if (Number.isFinite(v) && v > 0) {
        minCount = minCount === undefined ? v : Math.min(minCount, v);
      }
    }
    stackMax = 0;
    for (const t of stack.top) stackMax = Math.max(stackMax, t);
    if (!(countMax > 0)) countMax = 1;
    if (!(stackMax > 0)) stackMax = 1;
  }
  /** The largest single-variant count, which sets the head size scale. */
  function maxCount(): number {
    return countMax;
  }
  /** The tallest stem, which the count axis covers. */
  function maxStack(): number {
    return stackMax;
  }
  /**
   * A variant that is not drawn: its count or its position is missing
   * (null from R, NaN from Python) or infinite.
   */
  function missing(i: number): boolean {
    return (
      !Number.isFinite(counts()[i] as number) ||
      !Number.isFinite(positions()[i] as number)
    );
  }
  /** Total count of the variants at one residue. */
  function residueTotal(residue: number): number {
    const pos = positions();
    let m = 0;
    for (let i = 0; i < stack.top.length; i += 1) {
      if (pos[i] === residue && (stack.top[i] as number) > m) {
        m = stack.top[i] as number;
      }
    }
    return m;
  }
  function radius(i: number, mc: number): number {
    return headRadius(
      countOf(counts()[i]),
      mc,
      opts.minHeadRadius,
      opts.maxHeadRadius,
    );
  }

  function textWidth(s: string, size: number): number {
    const key = `${size}\u0001${s}`;
    let w = widthCache.get(key);
    if (w === undefined) {
      w = measureText(s, size, theme.fontFamily);
      widthCache.set(key, w);
    }
    return w;
  }
  /** `s` cut with an ellipsis to fit `maxW` px at `size`. */
  function fit(s: string, maxW: number, size: number): string {
    if (textWidth(s, size) <= maxW) return s;
    return fitText(s, maxW, size, theme.fontFamily);
  }
  /**
   * A domain name that fits `maxW` px: the whole name, or its first
   * characters and an ellipsis. A trailing number, such as the 2 of
   * "Transactivation domain 2", is kept after the ellipsis, so numbered
   * domains can still be told from each other. Empty when fewer than three
   * characters of the name would show.
   */
  function domainLabel(name: string, maxW: number): string {
    const size = sizes.small;
    const whole = fit(name, maxW, size);
    if (whole === name) return name;
    const numbered = /^(.*\S)\s+(\d+)$/.exec(name);
    if (numbered) {
      const tail = ` ${numbered[2]}`;
      const head = fit(
        numbered[1] as string,
        maxW - textWidth(tail, size),
        size,
      );
      // A cut head is its first characters and one ellipsis.
      if (head.length - 1 >= DOMAIN_MIN_CHARS) return head + tail;
    }
    return whole.length - 1 >= DOMAIN_MIN_CHARS ? whole : "";
  }
  // One pixel to read the colour a domain name is written on.
  const probe = document
    .createElement("canvas")
    .getContext("2d", { willReadFrequently: true });
  if (probe) {
    probe.canvas.width = 1;
    probe.canvas.height = 1;
  }
  /**
   * The colour a domain name is written on, as a hex colour: the domain's
   * fill over the backbone over the background, as the canvas draws them.
   * So a named or var() fill counts as the colour it shows, a translucent
   * one as its blend with the backbone, and one that paints nothing as the
   * backbone.
   */
  function shownFill(fill: string): string {
    if (!probe) return fill;
    probe.clearRect(0, 0, 1, 1);
    for (const colour of [theme.background, opts.backboneColor, fill]) {
      if (setCanvasColour(probe, "fillStyle", colour, el)) {
        probe.fillRect(0, 0, 1, 1);
      }
    }
    return probeHex();
  }
  /**
   * The colour of a head, as a hex colour: its fill at `alpha` over the
   * background `bg`, both as the canvas reads them (see canvasColours), and
   * over a page that shows through where they do not cover it, as the probe
   * of a domain fill reads it. The canvas reads every colour as "#rrggbb" or
   * "rgba(r, g, b, a)", so the mix needs no pixel read; null for a
   * background that paints nothing.
   */
  function shownHead(bg: string | null, fill: string, alpha: number): string {
    const under = bg === null ? [0, 0, 0, 0] : canvasRGBA(bg);
    const over = canvasRGBA(fill);
    // The fill over the background, then the head at `alpha` between the
    // background and that.
    const a0 = under[3] as number;
    const a1 = over[3] as number;
    const a = a1 + a0 * (1 - a1);
    return rgbToHex(
      [0, 1, 2].map((k) => {
        const b = a0 > 0 ? (under[k] as number) : 0;
        const full =
          a > 0 ? ((over[k] as number) * a1 + b * a0 * (1 - a1)) / a : 0;
        return b + (full - b) * alpha;
      }) as [number, number, number],
    );
  }
  /**
   * A measure of counts at `size` px in the weight of the counts, for use
   * at once: it sets the font of the probe one time, as setting a font
   * takes longer than measuring a short text, and the next call sets
   * another. A generic family goes first, as in textWidth, so a family the
   * canvas cannot parse still measures at `size`.
   */
  function countMeter(size: number): (label: string) => number {
    if (!probe) {
      return (label) =>
        measureText(label, size, theme.fontFamily, COUNT_WEIGHT);
    }
    probe.font = `${COUNT_WEIGHT} ${size}px sans-serif`;
    probe.font = `${COUNT_WEIGHT} ${size}px ${theme.fontFamily}`;
    return (label) => probe.measureText(label).width;
  }
  /** The probe's pixel as a hex colour. */
  function probeHex(): string {
    const d = probe?.getImageData(0, 0, 1, 1).data ?? [255, 255, 255];
    return `#${[d[0], d[1], d[2]]
      .map((v) => (v ?? 0).toString(16).padStart(2, "0"))
      .join("")}`;
  }
  /**
   * The key of the class of variant `i`: the index of its class in
   * `meta.classes` as text, or null for a class not listed there.
   */
  function classKeyOf(i: number): string | null {
    const k = classIdx[i] ?? -1;
    return k >= 0 ? String(k) : null;
  }
  /** Whether the marks of variant `i` fade, as another class is picked out. */
  function faded(i: number): boolean {
    const active = emphasis.active;
    return active !== null && classKeyOf(i) !== active;
  }
  /**
   * The layout for the current size, data and text sizes, with the room of
   * `legend`, none when left out. Call {@link restack} first.
   */
  function frame(legend?: LollipopLegendSize): LollipopLayout {
    // The widest label of any count axis the stems could get, so the left
    // gutter, and with it the legend rows, do not depend on the stem height.
    let tickWidth = tickWidthCache ?? 0;
    const widest = (labels: readonly string[]) => {
      for (const label of labels) {
        tickWidth = Math.max(tickWidth, textWidth(label, sizes.label));
      }
    };
    if (tickWidthCache !== undefined) {
      // Measured already in this render.
    } else if (yScale() === "linear") {
      for (let n = 1; n <= COUNT_TICKS; n += 1) {
        const t = zeroTicks(maxStack(), n, { integer: wholeCounts });
        widest(formatTicks(t.ticks, t.step));
      }
    } else {
      // Every label the axis can take: on a long enough axis, all of them.
      widest(
        countAxis(yScale(), maxStack(), 1e9, 0, {
          integer: wholeCounts,
          minPositive: minCount,
        }).labels,
      );
    }
    tickWidthCache = tickWidth;
    return layoutLollipop(
      width,
      height,
      opts,
      0,
      sizes,
      tickWidth,
      textWidth(String(plen()), sizes.label),
      topRoom,
      legend ?? { position: "none", width: 0, height: 0 },
    );
  }
  /**
   * Where the legend goes: "none" with `showLegend` off, and "bottom" for
   * a position it does not know.
   */
  function legendPosition(): LegendPosition {
    if (!opts.showLegend) return "none";
    const p = opts.legendPosition;
    return p === "top" || p === "right" || p === "none" ? p : "bottom";
  }
  /**
   * The legend in a room `maxWidth` x `maxHeight` px: the classes in round
   * swatches, keyed by their index, and last the key of the modification
   * track, when there are sites.
   */
  function legendSpec(
    position: LegendPosition,
    maxWidth: number,
    maxHeight: number,
  ): LegendSpec {
    const cols = classColors();
    // A missing class (null) reads "NA".
    const items: LegendItem[] = classes().map((c, i) => ({
      key: String(i),
      label: c ?? "NA",
      color: cols[i] ?? theme.foreground,
    }));
    if (ptmKeyShown()) {
      items.push({
        key: PTM_KEY,
        label: ptmKeyText(ptms()),
        color: theme.muted,
      });
    }
    return {
      items,
      position,
      shape: "circle",
      maxWidth,
      maxHeight,
      theme,
    };
  }
  /** The height of a legend of `rows` rows, as the shared legend sets them. */
  function legendRowsHeight(rows: number): number {
    const s = sizes.label;
    return (
      Math.ceil(ASCENT * s) +
      (rows - 1) * Math.round(s + 4) +
      Math.ceil(DESCENT * s)
    );
  }
  /** Whether the legend ends with a key for the modification track. */
  function ptmKeyShown(): boolean {
    return opts.showPtms && ptms().length > 0;
  }

  /**
   * Place the labels above the plot in the frame `f`, whose left margin and
   * width do not depend on the room above the stems. Each label is cut to
   * the longest that keeps the labels within a share of the height, and
   * the anchors are spread so no two labels touch (see spreadLabels). When
   * they do not all fit across the plot, the least recurrent are left out.
   * A label cut to fewer than three characters is left out too. Null in the
   * "beside" layout, with no label to draw, or with no room for one.
   */
  function planAbove(f: LollipopLayout): AbovePlan | null {
    if (opts.labelLayout === "beside" || !width || !height) return null;
    const L = plen();
    if (L <= 1) return null;
    const pos = positions();
    const cnt = counts();
    const labs = labels();
    const idx = labelIndex().filter(
      (i) => i >= 0 && i < pos.length && (labs[i] ?? "") !== "" && !missing(i),
    );
    if (!idx.length) return null;
    // Most recurrent first: the order labels are kept in when not all fit.
    idx.sort(
      (a, b) =>
        countOf(cnt[b]) - countOf(cnt[a]) ||
        (pos[a] as number) - (pos[b] as number),
    );
    const size = sizes.label;
    const sin = Math.sin((LABEL_ANGLE * Math.PI) / 180);
    // Under the labels: 2 px to the leader line, 3 px of it straight down,
    // the fan, and room for the tallest head.
    const fanMax = Math.round(2 * size);
    const below = 1 + 2 + 3 + fanMax + 2 + opts.maxHeadRadius + 1;
    const empty = rotatedLabelExtent(0, size);
    const maxW =
      (Math.floor(LABEL_ROOM_SHARE * height) - below - empty.up) / sin;
    if (!(maxW > 0)) return null;
    const x = (r: number) => f.left + ((r - 1) / Math.max(1, L - 1)) * f.innerW;
    // Neighbouring rotated labels keep a letter height and 2 px between
    // them, across their slant.
    const gap = (size + 2) / sin;
    const lo = f.left + empty.left;
    // No more labels than the width holds, so the rest need no measuring.
    const most = Math.max(0, Math.floor((width - lo) / gap) + 1);
    let items: {
      i: number;
      text: string;
      x: number;
      base: number;
      w: number;
    }[] = [];
    for (const i of idx) {
      if (items.length >= most) break;
      const whole = labs[i] ?? "";
      const t = fit(whole, maxW, size);
      // A cut label keeps three characters and the ellipsis, or goes.
      if (t === "" || (t !== whole && Array.from(t).length <= 3)) continue;
      items.push({
        i,
        text: t,
        x: x(pos[i] as number),
        base: stack.base[i] as number,
        w: textWidth(t, size),
      });
    }
    let byX = items;
    let spots: number[] | null = null;
    while (items.length) {
      byX = [...items].sort(
        (a, b) => a.x - b.x || a.base - b.base || a.i - b.i,
      );
      spots = spreadLabels(
        byX.map((it) => it.x),
        gap,
        lo,
        byX.map((it) => width - rotatedLabelExtent(it.w, size).right),
      );
      if (spots) break;
      items = items.slice(0, -1);
    }
    if (!spots || !items.length) return null;
    const at = spots;
    let up = 0;
    let shift = 0;
    byX.forEach((it, k) => {
      up = Math.max(up, rotatedLabelExtent(it.w, size).up);
      shift = Math.max(shift, Math.abs((at[k] as number) - it.x));
    });
    const anchorY = 1 + Math.ceil(up);
    const fanTop = anchorY + 5;
    // A fan as tall as about a third of the widest shift, so a line that
    // moves far does not lie flat.
    const fan =
      shift < 0.5 ? 0 : Math.min(fanMax, Math.max(6, Math.round(shift / 3)));
    const fanBottom = fanTop + fan;
    return {
      items: byX.map((it, k) => ({
        i: it.i,
        text: it.text,
        x: it.x,
        p: at[k] as number,
      })),
      anchorY,
      fanTop,
      fanBottom,
      room: fanBottom + 2 + opts.maxHeadRadius + 1,
    };
  }

  const px = (residue: number) =>
    layout.left + ((residue - 1) / Math.max(1, plen() - 1)) * layout.innerW;
  const py = (count: number) =>
    layout.baseline - yAxis.at(count) * layout.stemH;

  // ---- pointer ----
  const lastPointer = { x: 0, y: 0 };
  /**
   * The variant whose head is under a point: of the heads there, the last
   * in drawing order, which is drawn on top. Near a head but on none, the
   * nearest within 2 px. -1 for none.
   */
  function headAt(mx: number, my: number): number {
    const pos = positions();
    const mc = maxCount();
    let best = -1;
    let near = -1;
    let nearD = Infinity;
    for (const i of stack.order) {
      if (missing(i)) continue;
      const x = px(pos[i] as number);
      const y = py(stack.top[i] as number);
      const d = Math.hypot(mx - x, my - y);
      const r = radius(i, mc);
      if (d <= r) best = i;
      else if (d <= r + 2 && d < nearD) {
        nearD = d;
        near = i;
      }
    }
    return best < 0 ? near : best;
  }
  function onMove(e: MouseEvent) {
    lastPointer.x = e.clientX;
    lastPointer.y = e.clientY;
    // The legend reports the entry under the pointer itself.
    if (fromLegend(e)) {
      tooltip.hide();
      return;
    }
    const { x: mx, y: my } = plot.pointer(e.clientX, e.clientY);
    const pos = positions();
    const cnt = counts();
    const best = headAt(mx, my);
    // A head of a class can be clicked to pick its class out.
    canvas.style.cursor =
      best >= 0 && classKeyOf(best) !== null ? "pointer" : "";
    if (best >= 0) {
      const p = pos[best] as number;
      const lab = labels()[best] ?? `p.${p}`;
      // A missing class (null) reads "NA", as in the legend.
      const given = vclasses()[best];
      const cls = given === null ? "NA" : (given ?? "");
      const n = cnt[best] as number;
      const total = residueTotal(p);
      // The unit is the y axis label, "samples" unless the caller set one,
      // such as "frequency".
      const unit = (opts.yLabel ?? "").trim() || "samples";
      const amount = (v: number) =>
        unit === "samples"
          ? `${esc(fmtCount(v))} sample${v === 1 ? "" : "s"}`
          : `${esc(unit)}: ${esc(fmtCount(v))}`;
      const more =
        total > n
          ? unit === "samples"
            ? `<br/>residue ${esc(String(p))}: ${amount(total)} in total`
            : `<br/>residue ${esc(String(p))} in total, ${amount(total)}`
          : "";
      tooltip.show(
        `<b>${esc(lab)}</b><br/>${esc(cls)}<br/>${amount(n)}${more}`,
        lastPointer.x,
        lastPointer.y,
      );
      return;
    }
    // Otherwise a domain, or a modification site, under the cursor.
    if (tipDomain(mx, my) || tipPtm(mx, my)) return;
    tooltip.hide();
  }
  /**
   * Show the tooltip of the domain under the cursor, when domains are
   * drawn: the one drawn on top there, which is the innermost. Returns
   * whether there is one.
   */
  function tipDomain(mx: number, my: number): boolean {
    if (
      !opts.showDomains ||
      my < layout.backboneTop ||
      my > layout.backboneBottom
    ) {
      return false;
    }
    const ds = domains();
    let hit: LollipopDomain | undefined;
    for (const i of domainOrder(ds)) {
      const d = ds[i] as LollipopDomain;
      if (mx >= px(d.start) && mx <= px(d.end)) hit = d;
    }
    if (!hit) return false;
    tooltip.show(
      `<b>${esc(hit.name ?? "NA")}</b><br/>${esc(String(hit.start))}-${esc(String(hit.end))}`,
      lastPointer.x,
      lastPointer.y,
    );
    return true;
  }
  /**
   * Show the tooltip of the modification site under the cursor, when the
   * track is drawn: each type at the nearest residue within 4 px, and the
   * residue. Returns whether there is one.
   */
  function tipPtm(mx: number, my: number): boolean {
    if (!opts.showPtms || my < layout.ptmTop || my > layout.ptmTop + PTM_H) {
      return false;
    }
    const hit = ptmsAt(ptms(), mx, px);
    const first = hit[0];
    if (!first) return false;
    const types = [...new Set(hit.map((p) => p.type ?? "NA"))];
    tooltip.show(
      `<b>${esc(types.join(", "))}</b><br/>residue ${esc(String(first.position))}`,
      lastPointer.x,
      lastPointer.y,
    );
    return true;
  }
  function onLeave() {
    tooltip.hide();
  }
  /**
   * A click on a head picks its class out, as a click on the class in the
   * legend does; a click on any other place clears it.
   */
  function onClick(e: MouseEvent) {
    if (fromLegend(e)) return;
    const { x, y } = plot.pointer(e.clientX, e.clientY);
    const i = headAt(x, y);
    emphasis.click(i >= 0 ? classKeyOf(i) : null);
  }
  el.addEventListener("mousemove", onMove);
  el.addEventListener("mouseleave", onLeave);
  el.addEventListener("click", onClick);

  // ---- rendering ----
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

  function render() {
    const ctx = canvas.getContext("2d");
    if (!ctx || !width || !height) return;
    headGeo = [];
    tickWidthCache = undefined;
    widthCache = new Map();
    headGrid = [];
    restack();
    const tx = lollipopText(sizes);
    const position = legendPosition();
    const none: LollipopLegendSize = { position: "none", width: 0, height: 0 };
    const sized = (b: LegendBox | null): LollipopLegendSize =>
      b && b.width > 0 && b.height > 0
        ? { position, width: b.width, height: b.height }
        : none;
    topRoom = undefined;
    // A legend at the right narrows the stems, and one above the plot
    // moves them down, so those come first.
    let box: LegendBox | null = null;
    if (position === "right") {
      box = layoutLegend(
        legendSpec(position, Math.floor(width * LEGEND_RIGHT_SHARE), height),
      );
    } else if (position === "top") {
      const f = frame();
      box = layoutLegend(
        legendSpec(
          position,
          Math.max(1, width - f.left - f.right),
          height * LEGEND_ROW_SHARE,
        ),
      );
    }
    let size = sized(box);
    // The labels above the plot: their room comes off the top, and the
    // margins they are placed between do not depend on it.
    above = planAbove(frame(size));
    topRoom = above?.room;
    if (position === "bottom") {
      // A fifth of the height, and no row that would leave the stems less
      // room than the count labels 0 and the top need: the label size and
      // 2 px, as the count axis asks of them.
      let rows = Math.max(
        1,
        Math.floor((height * LEGEND_ROW_SHARE) / tx.legendRowH),
      );
      const stemRoom = sizes.label + 2;
      const rowsOf = (n: number): LollipopLegendSize => ({
        position,
        width: 1,
        height: legendRowsHeight(n),
      });
      while (rows > 1 && frame(rowsOf(rows)).stemH < stemRoom) rows -= 1;
      const f = frame();
      box = layoutLegend(
        legendSpec(
          position,
          Math.max(1, width - f.left - f.right),
          legendRowsHeight(rows),
        ),
      );
      size = sized(box);
    }
    layout = frame(size);
    if (box && size.position === "right") {
      // As tall as the room beside the stems, in the width it was given.
      box = layoutLegend(legendSpec(position, size.width, height - layout.top));
    }
    legend =
      box && box.width > 0 && box.height > 0 && size.position !== "none"
        ? {
            box,
            x: position === "right" ? width - size.width : layout.left,
            y:
              position === "top"
                ? 0
                : position === "right"
                  ? layout.top
                  : layout.axisY + tx.axisText,
          }
        : null;
    // The labels above the plot go under a legend above it.
    if (above && size.position === "top") {
      const dy = size.height + LEGEND_TOP_GAP;
      above = {
        ...above,
        anchorY: above.anchorY + dy,
        fanTop: above.fanTop + dy,
        fanBottom: above.fanBottom + dy,
      };
    }
    // As many round counts as the stem area holds without crowding.
    yAxis = countAxis(yScale(), maxStack(), layout.stemH, sizes.label + 5, {
      integer: wholeCounts,
      endGapPx: sizes.label + 2,
      minPositive: minCount,
    });

    if (plen() > 1) {
      const pos = positions();
      const mc = maxCount();
      for (const i of stack.order) {
        if (missing(i)) continue;
        headGeo.push({
          i,
          x: px(pos[i] as number),
          y: py(stack.top[i] as number),
          r: radius(i, mc),
        });
      }
    }
    paint();
    renderOverlay();
  }

  /**
   * Draw the canvas in the layout of the last render: the gridlines, the
   * leader lines of the labels above the plot, the backbone, the domains,
   * the modification sites, the stems and the heads. With a class
   * picked out, the stems, heads and leader lines of the others fade, and
   * its heads are drawn again last, over them.
   */
  function paint() {
    const ctx = canvas.getContext("2d");
    if (!ctx || !width || !height) return;
    ctx.clearRect(0, 0, width, height);
    if (setCanvasColour(ctx, "fillStyle", theme.background, el)) {
      ctx.fillRect(0, 0, width, height);
    }
    if (plen() <= 1) return;

    // Gridlines first, so the stems and heads are drawn over them. The
    // baseline needs none: the backbone marks it. A grid colour that paints
    // nothing, such as "none", draws no line.
    const ax = axisStyle(theme);
    if (setCanvasColour(ctx, "strokeStyle", ax.gridColor, el)) {
      ctx.lineWidth = ax.gridWidth;
      ctx.globalAlpha = ax.gridOpacity;
      ctx.beginPath();
      for (const v of yAxis.ticks) {
        if (v <= yAxis.floor) continue;
        // On a half pixel, so the 1 px line fills one row of pixels.
        const y = Math.round(py(v)) + 0.5;
        ctx.moveTo(layout.left, y);
        ctx.lineTo(width - layout.right, y);
      }
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    // Each colour as the canvas reads it, var() and currentColor included;
    // null for one that paints nothing, whose marks are left out.
    const read = canvasColours(el);

    // The leader lines of the labels above the plot, under the stems and
    // heads: from under each label, down, sideways through the fan to the
    // x of its stem, and down to the head on top of the stem. Those of the
    // faded classes go first.
    const leader = above ? read(theme.muted) : null;
    if (above && leader) {
      const tops = stemTops();
      ctx.save();
      ctx.strokeStyle = leader;
      ctx.lineWidth = 0.8;
      ctx.lineJoin = "round";
      for (const dim of [true, false]) {
        ctx.globalAlpha = dim ? 0.7 * FADED_OPACITY : 0.7;
        ctx.beginPath();
        for (const it of above.items) {
          if (faded(it.i) !== dim) continue;
          const end = tops.get(positions()[it.i] as number);
          const headTop = end ? end.y - end.r - 2 : above.fanBottom;
          ctx.moveTo(it.p, above.anchorY + 2);
          ctx.lineTo(it.p, above.fanTop);
          ctx.lineTo(it.x, above.fanBottom);
          ctx.lineTo(it.x, Math.max(above.fanBottom, headTop));
        }
        ctx.stroke();
      }
      ctx.restore();
    }

    // Backbone.
    const bandH = layout.backboneBottom - layout.backboneTop;
    const midY = layout.backboneTop + bandH / 2;
    const backbone = read(opts.backboneColor);
    if (backbone) {
      ctx.fillStyle = backbone;
      fillRounded(ctx, layout.left, midY - 4, layout.innerW, 8, 4);
    }

    // Domain rectangles.
    // The longest first, so a domain inside another is drawn over it. Each
    // keeps the colour of its row.
    if (opts.showDomains) {
      const dcols = domainColors();
      const ds = domains();
      for (const i of domainOrder(ds)) {
        const d = ds[i] as LollipopDomain;
        // A fill that paints nothing leaves the backbone showing.
        if (!setCanvasColour(ctx, "fillStyle", dcols[i % dcols.length], el)) {
          continue;
        }
        const x0 = px(d.start);
        const x1 = px(d.end);
        fillRounded(
          ctx,
          x0,
          layout.backboneTop,
          Math.max(1, x1 - x0),
          bandH,
          3,
        );
      }
    }

    // PTM ticks.
    const ptm = read(theme.muted);
    if (opts.showPtms && ptm) {
      ctx.strokeStyle = ptm;
      ctx.lineWidth = 1;
      ctx.fillStyle = ptm;
      for (const p of ptms()) {
        const x = px(p.position);
        ctx.beginPath();
        ctx.moveTo(x, layout.ptmTop);
        ctx.lineTo(x, layout.ptmTop + PTM_H - 6);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(x, layout.ptmTop + PTM_H - 4, 2, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Stems, then heads, so heads always sit above neighbouring stems.
    const pos = positions();
    const ccols = classColors();
    const mc = maxCount();

    const cnt = counts();
    // A stem is lighter the rarer its variant (see headWeight). The stems
    // are drawn in a few steps of opacity, each step one path, those of the
    // faded classes first.
    const stem = read(opts.stemColor);
    if (stem) {
      ctx.strokeStyle = stem;
      ctx.lineWidth = 1;
      const last = 3;
      const steps: number[][][] = [0, 1].map(() => [[], [], [], []]);
      for (const i of stack.order) {
        if (missing(i)) continue;
        const k = Math.round(headWeight(countOf(cnt[i]), mc) * last);
        steps[faded(i) ? 0 : 1]?.[k]?.push(i);
      }
      steps.forEach((byStep, kept) => {
        byStep.forEach((rows, k) => {
          if (!rows.length) return;
          ctx.globalAlpha =
            (STEM_ALPHA[0] + ((STEM_ALPHA[1] - STEM_ALPHA[0]) * k) / last) *
            (kept ? 1 : FADED_OPACITY);
          ctx.beginPath();
          for (const i of rows) {
            const x = px(pos[i] as number);
            ctx.moveTo(x, py(stack.base[i] as number));
            ctx.lineTo(x, py(stack.top[i] as number));
          }
          ctx.stroke();
        });
      });
      ctx.globalAlpha = 1;
    }

    // Bottom head first, so a stacked head is drawn over the one below. A
    // rare variant's head is lighter, and a thin ring of the background
    // parts a head from those it lies over, so overlapping heads stay
    // distinct: a disc of the background a little wider than the head goes
    // down first. Heads drawn so far sit in a grid of cells as wide as the
    // largest head, so each looks for the heads under it in the cells
    // around its own.
    const ring = read(theme.background);
    // The colour of a class at each opacity step, mixed once, and faded.
    const tints = new Map<string, string[]>();
    const cell = 2 * Math.max(opts.maxHeadRadius, opts.minHeadRadius, 1) + 1;
    headCell = cell;
    gridCols = Math.floor(width / cell) + 1;
    gridRows = Math.floor(height / cell) + 1;
    const drawn: (number[] | undefined)[] = new Array(gridCols * gridRows);
    headGrid = drawn;
    /** Whether head `h` lies over a head in `drawn` other than head `k`. */
    const over = (h: { x: number; y: number; r: number }, k = -1): boolean => {
      const cx = Math.floor(h.x / cell);
      const cy = Math.floor(h.y / cell);
      for (let dx = -1; dx <= 1; dx += 1) {
        for (let dy = -1; dy <= 1; dy += 1) {
          for (const o of drawn[cellAt(cx + dx, cy + dy)] ?? []) {
            if (o === k) continue;
            const g = headGeo[o] as { x: number; y: number; r: number };
            const d = h.r + g.r;
            if ((g.x - h.x) ** 2 + (g.y - h.y) ** 2 < d * d) return true;
          }
        }
      }
      return false;
    };
    const TAU = Math.PI * 2;
    /** The colour a head of variant `i` is drawn in; null for none. */
    const tintOf = (i: number, dim: boolean): string | null => {
      // A missing class (null) takes the colour of a missing level.
      const ci = classIdx[i] ?? -1;
      const head = read(ci >= 0 ? (ccols[ci] as string) : theme.foreground);
      if (!head) return null;
      const step = headStep(countOf(cnt[i]), mc);
      const key = dim ? `${head}\u0001` : head;
      let row = tints.get(key);
      if (!row) {
        row = [];
        tints.set(key, row);
      }
      let tint = row[step];
      if (tint === undefined) {
        const alpha = headAlpha(countOf(cnt[i]), mc);
        tint = shownHead(ring, head, dim ? alpha * FADED_OPACITY : alpha);
        row[step] = tint;
      }
      return tint;
    };
    const disc = (
      h: { x: number; y: number; r: number },
      fill: string,
      grow = 0,
    ) => {
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.arc(h.x, h.y, h.r + grow, 0, TAU);
      ctx.fill();
    };
    let kept = 0;
    headGeo.forEach((h, k) => {
      const dim = faded(h.i);
      if (!dim) kept += 1;
      const tint = tintOf(h.i, dim);
      if (!tint) return;
      if (ring && over(h)) disc(h, ring, 0.75);
      disc(h, tint);
      const at = cellAt(Math.floor(h.x / cell), Math.floor(h.y / cell));
      const list = drawn[at];
      if (list) list.push(k);
      else drawn[at] = [k];
    });
    // With a class picked out, its heads go down again, over the faded
    // heads drawn after them.
    if (emphasis.active !== null && kept > 0 && kept < headGeo.length) {
      headGeo.forEach((h, k) => {
        if (faded(h.i)) return;
        const tint = tintOf(h.i, false);
        if (!tint) return;
        if (ring && over(h, k)) disc(h, ring, 0.75);
        disc(h, tint);
      });
    }
  }

  /**
   * The head on top of each stem, by residue: its centre's y and its
   * radius. The leader line of a label above the plot ends on it.
   */
  function stemTops(): Map<number, { y: number; r: number; top: number }> {
    const pos = positions();
    const out = new Map<number, { y: number; r: number; top: number }>();
    for (const h of headGeo) {
      const p = pos[h.i] as number;
      const top = stack.top[h.i] as number;
      const seen = out.get(p);
      // The order puts the head drawn on top last.
      if (!seen || top >= seen.top) out.set(p, { y: h.y, r: h.r, top });
    }
    return out;
  }

  /**
   * Write each head's count inside it when the count fits there and no head
   * drawn later covers it, in light or dark text, whichever reads on the
   * head as the canvas shows it.
   */
  function drawCounts() {
    const cnt = counts();
    const mc = maxCount();
    const size = sizes.small;
    const cls = vclasses();
    const clsList = classes();
    const ccols = classColors();
    const read = canvasColours(el);
    const bg = read(theme.background);
    type Head = { i: number; x: number; y: number; r: number };
    const heads: Head[] = headGeo;
    const reach = Math.max(opts.maxHeadRadius, opts.minHeadRadius) + 1;
    const cell = headCell;
    const inks = new Map<string, string>();
    const widths = new Map<string, number>();
    const measure = countMeter(size);
    // No digit is narrower than a quarter of the size on each side of its
    // middle, so a smaller head holds no count.
    const least = Math.hypot(0.25 * size + 1, 0.36 * size + 1);
    const group = document.createElementNS(SVG_NS, "g");
    heads.forEach((h, k) => {
      if (h.r < least) return;
      const value = countOf(cnt[h.i]);
      const label = fmtCount(value);
      let w = widths.get(label);
      if (w === undefined) {
        w = measure(label);
        widths.set(label, w);
      }
      if (!countFits(w, size, h.r)) return;
      const box = {
        x0: h.x - w / 2,
        x1: h.x + w / 2,
        y0: h.y - 0.36 * size,
        y1: h.y + 0.36 * size,
      };
      // A head drawn later over the digits would hide them. The heads that
      // could reach the digits sit in the grid cells around them.
      const gx0 = Math.floor((box.x0 - reach) / cell);
      const gx1 = Math.floor((box.x1 + reach) / cell);
      const gy0 = Math.floor((box.y0 - reach) / cell);
      const gy1 = Math.floor((box.y1 + reach) / cell);
      for (let gx = gx0; gx <= gx1; gx += 1) {
        for (let gy = gy0; gy <= gy1; gy += 1) {
          for (const o of headGrid[cellAt(gx, gy)] ?? []) {
            if (o <= k) continue;
            const other = heads[o] as Head;
            const cx = Math.min(Math.max(other.x, box.x0), box.x1);
            const cy = Math.min(Math.max(other.y, box.y0), box.y1);
            if ((other.x - cx) ** 2 + (other.y - cy) ** 2 < other.r ** 2) {
              return;
            }
          }
        }
      }
      // A missing class (null) takes the colour of a missing level.
      const c = cls[h.i];
      const ci = c === undefined ? -1 : clsList.indexOf(c);
      const fill = read(ci >= 0 ? (ccols[ci] as string) : theme.foreground);
      // No count on a head the canvas does not draw.
      if (!fill) return;
      const shown = shownHead(bg, fill, headAlpha(value, mc));
      let ink = inks.get(shown);
      if (ink === undefined) {
        ink = domainTextColor(shown);
        inks.set(shown, ink);
      }
      const t = text(h.x, h.y + midline(size), label, ink, "middle", size);
      t.setAttribute("font-weight", COUNT_WEIGHT);
      group.appendChild(t);
      classMarks.push({ key: classKeyOf(h.i), el: t });
    });
    if (group.firstChild) svg.appendChild(group);
  }

  /** Draw the labels above the plot, rotated about their anchors. */
  function drawAbove(plan: AbovePlan) {
    const size = sizes.label;
    for (const it of plan.items) {
      const t = text(
        it.p,
        plan.anchorY + midline(size),
        it.text,
        theme.foreground,
        "start",
        size,
      );
      t.setAttribute(
        "transform",
        `rotate(${-LABEL_ANGLE} ${it.p} ${plan.anchorY})`,
      );
      svg.appendChild(t);
      classMarks.push({ key: classKeyOf(it.i), el: t });
    }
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
    classMarks = [];
    if (!width || !height) return;
    const L = plen();
    const tx = lollipopText(sizes);
    const mid = midline(sizes.label);

    // y axis: a line along the left of the stems, from the baseline up to
    // the top count, with a short tick out of it and a label at each round
    // count, where its gridline runs, all in the unit the largest needs.
    const ax = axisStyle(theme);
    const yLabels = yAxis.labels;
    const axisX = Math.round(layout.left) - 0.5;
    if (yAxis.ticks.length) {
      const ys = yAxis.ticks.map((v) => Math.round(py(v)));
      svg.appendChild(
        line(
          axisX,
          Math.min(...ys),
          axisX,
          Math.max(...ys) + 1,
          ax.domainColor,
          ax.domainWidth,
        ),
      );
    }
    yAxis.ticks.forEach((v, i) => {
      const tickY = Math.round(py(v)) + 0.5;
      svg.appendChild(
        line(
          axisX - ax.tickLength,
          tickY,
          axisX,
          tickY,
          ax.tickColor,
          ax.tickWidth,
        ),
      );
      svg.appendChild(
        text(
          layout.left - 8,
          py(v) + mid,
          yLabels[i] ?? "",
          ax.labelColor,
          "end",
          sizes.label,
        ),
      );
    });
    // The y title is centred on the stems and may reach down to the axis,
    // and up to the top, or to the leader lines of the labels above.
    const yTitleCy = layout.top + layout.stemH / 2;
    const titleTop = above ? above.fanBottom : 2;
    svg.appendChild(
      rotatedText(
        tx.titleX,
        yTitleCy,
        fit(
          opts.yLabel,
          2 * Math.min(yTitleCy - titleTop, layout.axisY - yTitleCy),
          sizes.axisTitle,
        ),
        theme.muted,
        sizes.axisTitle,
      ),
    );

    // Domain names, centred and kept inside the widest part of their
    // rectangles that the domains drawn over them leave in view, so a name
    // never runs into its neighbours, nor into a domain nested inside its
    // own. A name too long for that part is cut with an ellipsis, and left
    // out when fewer than three of its characters would show; the tooltip
    // on the domain gives it in full. Each name is dark or light, whichever
    // reads on its domain's fill.
    if (opts.showDomains) {
      const bandH = layout.backboneBottom - layout.backboneTop;
      const midY = layout.backboneTop + bandH / 2 + midline(sizes.small);
      const dcols = domainColors();
      // The text colour of each fill, read once per draw.
      const inks = new Map<string, string>();
      const ds = domains();
      const order = domainOrder(ds);
      order.forEach((i, k) => {
        const d = ds[i] as LollipopDomain;
        const over = order
          .slice(k + 1)
          .map((j): [number, number] => [
            px((ds[j] as LollipopDomain).start),
            px((ds[j] as LollipopDomain).end),
          ]);
        const span = visibleSpans(px(d.start), px(d.end), over)[0];
        if (!span) return;
        const [x0, x1] = span;
        const label = domainLabel(shortDomain(d.name), x1 - x0 - 6);
        if (!label) return;
        const fill = dcols[i % dcols.length] ?? "";
        let ink = inks.get(fill);
        if (ink === undefined) {
          ink = domainTextColor(shownFill(fill));
          inks.set(fill, ink);
        }
        svg.appendChild(
          text((x0 + x1) / 2, midY, label, ink, "middle", sizes.small),
        );
      });
    }

    drawCounts();
    if (above) drawAbove(above);

    // In the "beside" layout, and when no label fits above the plot,
    // variant labels for the stems the caller selected, most recurrent
    // first. The head on top of a stem is labelled
    // just above itself, then
    // beside itself, then up to three rows higher with a leader line. A head
    // lower in a stack is labelled only beside itself, since a label above
    // it would sit over another variant's head. A label with no free spot is
    // dropped.
    const pos = positions();
    const cnt = counts();
    const labs = labels();
    const idx = labelIndex().filter(
      (i) => i >= 0 && i < pos.length && (labs[i] ?? "") !== "" && !missing(i),
    );
    if (idx.length && !above) {
      const mc = maxCount();
      idx.sort(
        (a, b) =>
          countOf(cnt[b]) - countOf(cnt[a]) ||
          (pos[a] as number) - (pos[b] as number),
      );
      const heads: Box[] = [];
      const stemTop = new Map<number, number>();
      for (let i = 0; i < pos.length; i += 1) {
        if (missing(i)) continue;
        const x = px(pos[i] as number);
        const y = py(stack.top[i] as number);
        const r = radius(i, mc);
        heads.push({ x0: x - r, y0: y - r, x1: x + r, y1: y + r });
        const p = pos[i] as number;
        stemTop.set(p, Math.max(stemTop.get(p) ?? 0, stack.top[i] as number));
      }
      const candidates: LabelCandidate[] = idx.map((i) => {
        const hx = px(pos[i] as number);
        const hy = py(stack.top[i] as number);
        const r = radius(i, mc);
        const headTop = hy - r;
        const beside: LabelSpot[] = [
          { x: hx + r + 3, y: hy + mid, anchor: "start" },
          { x: hx - r - 3, y: hy + mid, anchor: "end" },
        ];
        const onTop =
          (stack.top[i] as number) >= (stemTop.get(pos[i] as number) ?? 0);
        const above: LabelSpot[] = [];
        for (let row = 0; row < LABEL_MAX_ROWS; row += 1) {
          above.push({
            x: hx,
            y: headTop - 4 - row * tx.labelH,
            anchor: "middle",
            leader: row > 0 ? { x: hx, y: headTop - 1 } : undefined,
          });
        }
        return {
          width: textWidth(labs[i] ?? "", sizes.label) + 4,
          // The letters, not the font box, keep clear of the domain band:
          // "P152fs" has no descender and sits on the band's top.
          descent:
            textDescent(labs[i] ?? "", sizes.label, theme.fontFamily) ??
            undefined,
          spots: onTop
            ? [above[0] as LabelSpot, ...beside, ...above.slice(1)]
            : beside,
        };
      });
      // A label box starts five sixths of a row above its baseline, and
      // the font box of the text reaches a little higher. No drawn letter
      // reaches down into the band of the backbone and the domains: beside
      // a head near the baseline of a short plot, a label ran over a domain
      // block.
      const spots = placeLabels(
        candidates,
        heads,
        {
          left: layout.left,
          right: width - layout.right,
          top: Math.max(
            2,
            Math.ceil(ASCENT * sizes.label - (tx.labelH * 5) / 6),
          ),
          bottom: layout.backboneTop,
        },
        tx.labelH,
      );
      idx.forEach((i, k) => {
        const spot = spots[k];
        if (!spot) return;
        const key = classKeyOf(i);
        if (spot.leader) {
          const l = line(
            spot.leader.x,
            spot.leader.y,
            spot.x,
            spot.y + 2,
            theme.muted,
          );
          svg.appendChild(l);
          classMarks.push({ key, el: l });
        }
        const t = text(
          spot.x,
          spot.y,
          labs[i] ?? "",
          theme.foreground,
          spot.anchor,
          sizes.label,
        );
        svg.appendChild(t);
        classMarks.push({ key, el: t });
      });
    }

    // Residue axis: about one tick per 80 px, and a tick whose label would
    // touch its neighbour's is left out, so narrow plots stay readable.
    const count = Math.max(2, Math.min(8, Math.floor(layout.innerW / 80)));
    const residues = spaceTicks(residueTicks(L, count), px, (t) =>
      textWidth(String(t), sizes.label),
    );
    for (const t of residues) {
      const x = px(t);
      svg.appendChild(line(x, layout.axisY, x, layout.axisY + 4, theme.axis));
      svg.appendChild(
        text(
          x,
          layout.axisY + tx.tick,
          String(t),
          theme.muted,
          "middle",
          sizes.label,
        ),
      );
    }
    const gene = (data.meta?.gene as string) ?? "";
    const acc = (data.meta?.uniprot as string) ?? "";
    // Either identifier alone still names the protein.
    const id = gene && acc ? `${gene} (${acc})` : gene || acc;
    const title = id ? `${id} - amino-acid position` : "amino-acid position";
    const titleCx = layout.left + layout.innerW / 2;
    svg.appendChild(
      text(
        titleCx,
        layout.axisY + tx.title,
        fit(title, 2 * Math.min(titleCx, width - titleCx) - 4, sizes.axisTitle),
        theme.muted,
        "middle",
        sizes.axisTitle,
      ),
    );

    renderLegend();
    fadeMarks();
  }

  /** Set the opacity of the overlay's marks of single variants by class. */
  function fadeMarks() {
    const active = emphasis.active;
    for (const m of classMarks) {
      if (active === null || m.key === active) m.el.removeAttribute("opacity");
      else m.el.setAttribute("opacity", String(FADED_OPACITY));
    }
  }

  /**
   * Draw the legend where the last render placed it. Hovering a class, or
   * clicking it, picks it out. The key of the modification track shows
   * the mark of a site, a tick over a dot, in place of a swatch.
   */
  function renderLegend() {
    legendShown = null;
    if (!legend) return;
    legendShown = drawLegend(svg, legend.box, {
      x: legend.x,
      y: legend.y,
      active: emphasis.active,
      onHover: (key) => emphasis.hover(key),
      onClick: (key) => emphasis.click(key),
    });
    const key = legendShown.element.querySelector(
      `[data-legend-key="${PTM_KEY}"]`,
    );
    const swatch = key?.querySelector("circle");
    if (!key || !swatch) return;
    const x = Number(swatch.getAttribute("cx"));
    const cy = Number(swatch.getAttribute("cy"));
    const mark = document.createElementNS(SVG_NS, "g");
    mark.appendChild(line(x, cy - 5, x, cy + 1, theme.muted));
    const pin = document.createElementNS(SVG_NS, "circle");
    pin.setAttribute("cx", String(x));
    pin.setAttribute("cy", String(cy + 3));
    pin.setAttribute("r", "2");
    pin.setAttribute("fill", theme.muted);
    mark.appendChild(pin);
    key.replaceChild(mark, swatch);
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
  function rotatedText(
    x: number,
    y: number,
    content: string,
    fill: string,
    size: number,
  ) {
    const t = text(x, y, content, fill, "middle", size);
    t.setAttribute("transform", `rotate(-90 ${x} ${y})`);
    return t;
  }
  function line(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    stroke: string,
    strokeWidth = 1,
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

  const instance: LollipopInstance = {
    setData(next) {
      // New data starts with no class picked out.
      quiet = true;
      emphasis.clear();
      quiet = false;
      data = next;
      render();
    },
    setOptions(next) {
      opts = mergeOptions(opts, next);
      theme = resolveTheme(opts.theme);
      sizes = textSizes(theme);
      // A new padding changes the plot box.
      doResize(outerW, outerH);
    },
    resize(w, h) {
      doResize(w, h);
    },
    plotArea() {
      const area: PlotArea = {
        left: plot.padding.left + layout.left,
        top: plot.padding.top + layout.top,
        width: layout.innerW,
        height: Math.max(0, layout.axisY - layout.top),
      };
      if (plen() > 1) area.x = [1, plen()];
      return area;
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
      // The canvas with the axes, labels and legend over it.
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

// The plot, with the title, the subtitle and the caption of
// TitleOptions drawn around it.
export const createLollipop = withTitles(createUntitled);

// ---- small utilities ----
/**
 * Red, green, blue (0 to 255) and alpha (0 to 1) of a colour as a canvas
 * reads it back: "#rrggbb" when opaque, "rgba(r, g, b, a)" otherwise.
 */
function canvasRGBA(colour: string): number[] {
  if (colour.startsWith("#")) {
    return [1, 3, 5]
      .map((k) => Number.parseInt(colour.slice(k, k + 2), 16))
      .concat(1);
  }
  const v = (colour.match(/-?[\d.]+(?:e-?\d+)?/g) ?? []).map(Number);
  return [v[0] ?? 0, v[1] ?? 0, v[2] ?? 0, v[3] ?? 1];
}
/**
 * Pfam names run long ("P53 DNA-binding domain"); keep the informative head.
 * A missing name is empty. The trailing word is found without a regular
 * expression, so a long run of spaces costs one pass over the name.
 */
export function shortDomain(name: string | null | undefined): string {
  const s = (name ?? "").trimEnd();
  const lower = s.toLowerCase();
  for (const word of ["domain", "motif", "family"]) {
    if (lower.endsWith(word))
      return s.slice(0, s.length - word.length).trimEnd();
  }
  return s;
}
/**
 * A count as text: a whole number as it is, any other to seven significant
 * digits, which drops the noise of a float32 count from Python, so 0.3
 * reads "0.3", not "0.30000001192092896".
 */
function fmtCount(v: number): string {
  return Number.isInteger(v) ? String(v) : String(Number(v.toPrecision(7)));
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
  base: LollipopOptions,
  next?: Partial<LollipopOptions>,
): LollipopOptions {
  if (!next) return { ...base };
  return { ...base, ...next, theme: { ...base.theme, ...(next.theme ?? {}) } };
}
