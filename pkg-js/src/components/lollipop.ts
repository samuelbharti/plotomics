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
 * No two heads overlap: a head that would lie over another moves sideways
 * off its stem, keeping the height of its count, and a thin line joins it
 * to the stem (see {@link dodgeHeads}). Where the heads crowd, they are all
 * drawn smaller, down to half size, and a head with no room even so is
 * left out, its stem drawn in its class colour. The count axis starts a
 * few px above the domain band, so every head clears the band. A domain
 * name too long for its domain goes whole in a row under the band, or in a
 * second row, and is cut only when neither has room.
 *
 * A head large enough to hold its count shows it, in a colour that reads on
 * the head. A head with a quarter of the top count or more is drawn at
 * least as large as its count needs, measured in the font of the page, and
 * keeps that size where the heads crowd, so the hotspots show their
 * counts at any font. The variant labels sit above the plot by default, rotated and
 * joined to their stems by thin leader lines that fan out sideways where
 * hotspots crowd (see {@link spreadLabels}); `labelLayout: "beside"` puts
 * each next to its head, which suits small widgets, and a widget with too
 * little room above the plot to show most labels whole falls back to it.
 * The count axis is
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
 * - `meta.classes` / `meta.classColors`  legend levels and colours; without
 *   `meta.classes` the classes of `columns.class` are taken, the most
 *   frequent first (see {@link classesByFrequency}), and without
 *   `meta.classColors` the classes take the colours the oncoplot gives them
 *   (see {@link defaultClassColors})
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
  colorDistance,
  defaultClassColors,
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
import { type TitleOptions, titleGaps, withTitles } from "../core/titles.js";
import { placeAxisTitle } from "../core/axis.js";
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
  /**
   * Radius of the most recurrent stem head, in pixels. A head with a
   * quarter of the top count or more is drawn at least large enough to
   * hold its count, up to twice this radius. Where the heads crowd, all
   * others are drawn smaller, down to half of these radii, so that none
   * overlaps another.
   */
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
   * fits above the plot, or more than half of them would be cut, as in a
   * small widget, the labels go beside their heads, where a label shows
   * whole or not at all.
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
/** Clear space between two heads, in px. */
const HEAD_GAP = 1.5;
/** Clear space between a head and the top of the domain band, in px. */
const BAND_GAP = 4;
/**
 * How far a head may move sideways off its stem to clear the others, in
 * maximum head radii.
 */
const HEAD_SHIFT = 2.5;
/**
 * The farthest a head moves off its stem at full size, in largest head
 * radii, before the heads are tried smaller.
 */
const HEAD_FAR = 2;
/**
 * The head sizes tried, as shares of the radii of the options, when the
 * heads do not all fit at full size, or some move far.
 */
const HEAD_SCALES = [1, 0.8, 0.65, 0.5] as const;
/**
 * Past this many heads, only the heads of labelled variants count in
 * choosing a size, and only by whether they find room.
 */
const HEAD_SCALE_MAX_HEADS = 300;
/** How much more the head of a variant labelled above the plot weighs. */
const LABELLED_WEIGHT = 1000;
/**
 * The share of the top count from which a head is drawn large enough to
 * hold its count.
 */
const COUNT_SHARE = 0.25;
/**
 * The largest a head grows to hold its count, in head radii of the
 * options. A count wider than that is not written.
 */
const COUNT_GROW = 2;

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
 * light and muted, so a domain never reads as a head: each lies at a CIE76
 * distance of 25 or more from the default colour of every common MAF class
 * (see {@link defaultClassColors}), and a plot leaves out any of them that
 * is close to one of its own class colours. Each
 * is light enough for the dark domain name, at a contrast of 4.5 to 1 or
 * more. Neighbours, the eighth and the first included, differ by a CIE76
 * distance of 20 or more in normal vision, and in deuteranopia and
 * protanopia as Machado et al. (2009) simulate them. The colours repeat
 * past the eighth domain. The R and Python docs of `domain_colors` list
 * them.
 */
export const DOMAIN_PALETTE: readonly string[] = [
  "#73BDBF", // teal
  "#ABA87C", // khaki
  "#A3E4D3", // mint
  "#BC9986", // clay
  "#BBDDE4", // ice
  "#F4C9AA", // peach
  "#8EA5A1", // sage grey
  "#C3D9AD", // pale green
];
/**
 * A domain fill closer than this to a class colour of the plot, in OKLab
 * (see {@link colorDistance}), is left out of its domain colours.
 */
const DOMAIN_NEAR = 0.1;

/** The least OKLab distance between neighbouring domain fills. */
const DOMAIN_STEP = 0.09;

/**
 * The domain fills of a plot whose classes take `classColors`: the colours
 * of `palette`, less any closer than an OKLab distance of 0.1 to a class
 * colour, so no domain reads as a variant class. The whole palette when
 * every colour is that close to one. A class colour that is not a
 * six-digit hex colour, such as a var(), is close to none. The colours
 * left keep their order, except that each next one is the first of the
 * rest at an OKLab distance of 0.09 or more from the one before it, or
 * else the farthest, so neighbouring domains stay distinct.
 */
export function domainFills(
  palette: readonly string[],
  classColors: readonly (string | null | undefined)[],
): string[] {
  const kept = palette.filter((c) =>
    classColors.every(
      (k) => typeof k !== "string" || colorDistance(c, k) >= DOMAIN_NEAR,
    ),
  );
  if (kept.length === palette.length || !kept.length) return [...palette];
  const out = [kept.shift() as string];
  while (kept.length) {
    const last = out[out.length - 1] as string;
    let k = kept.findIndex((c) => colorDistance(c, last) >= DOMAIN_STEP);
    if (k < 0) {
      k = 0;
      kept.forEach((c, j) => {
        if (colorDistance(c, last) > colorDistance(kept[k] as string, last)) {
          k = j;
        }
      });
    }
    out.push(...kept.splice(k, 1));
  }
  return out;
}
/** The most rows of domain names under the band. */
const NAME_ROWS = 2;
/**
 * The least height of the stems, in label lines, that a row of domain
 * names under the band leaves.
 */
const NAME_MIN_STEM = 4;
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
  /**
   * The y of count 0 on the count axis: the top of the backbone band, or
   * above it by the `lift` given to {@link layoutLollipop}. The stems rise
   * from the band.
   */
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
  /**
   * `lift`: px between the top of the domain band and the count 0 of the
   * stems, so the heads of the rarest variants clear the band.
   * `nameRow`: px of a row under the band for the domain names too long
   * for their domains.
   */
  extra: { lift?: number; nameRow?: number } = {},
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
  const room = (v: number | undefined) =>
    v !== undefined && Number.isFinite(v) && v > 0 ? v : 0;

  const axisY = height - legendH - t.axisText;
  const ptmTop = axisY - ptmH;
  const backboneBottom = ptmTop - 2 - room(extra.nameRow);
  const backboneTop = backboneBottom - t.backboneH;
  const baseline = backboneTop - room(extra.lift);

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
 * The smallest head radius that holds a count `width` px wide, in digits
 * of `size` px, as {@link countFits} asks, and a hundredth of a px more.
 */
export function countRadius(width: number, size: number): number {
  return Math.hypot(width / 2 + 1, 0.36 * size + 1) + 0.01;
}

/**
 * The classes of a class column, for a lollipop given no `meta.classes`:
 * each text value once, the most frequent first, as the R and Python
 * wrappers order them, and equal counts by name in code point order. A
 * missing class (null) is left out, and its variants take no class colour.
 */
export function classesByFrequency(
  values: ArrayLike<string | null | undefined>,
): string[] {
  const counts = new Map<string, number>();
  for (let i = 0; i < values.length; i += 1) {
    const v = values[i];
    if (typeof v === "string") counts.set(v, (counts.get(v) ?? 0) + 1);
  }
  return [...counts.keys()].sort((a, b) => {
    const d = (counts.get(b) as number) - (counts.get(a) as number);
    if (d !== 0) return d;
    return a < b ? -1 : a > b ? 1 : 0;
  });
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
      // A leader line never crosses a label already placed.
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
 * Centres for texts `widths` px wide set side by side in one row, such as
 * domain names under the domain band: as close as they can be to their
 * `ideal` centres, in the same order, with `gap` px between neighbours,
 * and all between `lo` and `hi`. `ideal` has to be in increasing order.
 * Null when they do not fit.
 */
export function spreadSpans(
  ideal: readonly number[],
  widths: readonly number[],
  gap: number,
  lo: number,
  hi: number,
): number[] | null {
  const n = ideal.length;
  if (n === 0) return [];
  // With p_i = q_i + s_i, the gaps hold when q never decreases.
  const s = [0];
  for (let i = 1; i < n; i += 1) {
    s.push(
      (s[i - 1] as number) +
        ((widths[i - 1] as number) + (widths[i] as number)) / 2 +
        gap,
    );
  }
  const q = spreadLabels(
    ideal.map((v, i) => v - (s[i] as number)),
    0,
    lo + (widths[0] as number) / 2,
    ideal.map((_, i) => hi - (widths[i] as number) / 2 - (s[i] as number)),
  );
  return q ? q.map((v, i) => v + (s[i] as number)) : null;
}

/** A head to place by {@link dodgeHeads}. */
export interface HeadPlace {
  /** The x of its stem, where it sits when nothing is in the way. */
  x: number;
  /** The y of its centre, which stays: it shows the count. */
  y: number;
  r: number;
  /** A heavier head moves less, and keeps its place first. */
  weight: number;
  /** The residue of its stem; a wall of the same residue lets it be. */
  stem?: number;
}

/**
 * A vertical line from the top of the plot down to `bottom` that heads
 * keep clear of, such as the leader line of a label above the plot. The
 * heads of its own residue may cross it, and so may heads whose top lies
 * below its bottom.
 */
export interface HeadWall {
  x: number;
  stem?: number;
  /** The y its line ends at; it reaches the bottom of the plot if unset. */
  bottom?: number;
}

/**
 * Sideways places for heads, so no two overlap. Each head keeps its y,
 * which shows its count, and moves sideways off its stem no more than
 * `maxShift` px, with its edge between `left` and `right`, and clear of
 * the `walls`. Two heads keep `gap` px between them. Heads that crowd push
 * each other aside in the order of their stems, the lighter one moving
 * more; at one stem the heaviest stays in the middle and the others go to
 * its right and left in turn. A head that still has no room is left out
 * (null), the lightest first, and the others are placed again without it.
 * Then each head left out that weighs `refill` or more, the heaviest
 * first, takes the free spot nearest its stem, if there is one: clear of
 * the walls when it can be, and else across one. The x of each head, or
 * null. Deterministic, so a redraw and an export agree.
 */
export function dodgeHeads(
  heads: readonly HeadPlace[],
  o: {
    gap: number;
    maxShift: number;
    left: number;
    right: number;
    walls?: readonly HeadWall[];
    /**
     * Heads at least this heavy that are left out look for a free spot;
     * none do when it is not given.
     */
    refill?: number;
  },
): (number | null)[] {
  const n = heads.length;
  const out: (number | null)[] = new Array(n).fill(null);
  const h = (i: number) => heads[i] as HeadPlace;
  const lo: number[] = new Array(n).fill(0);
  const hi: number[] = new Array(n).fill(0);
  const at = (a: number[], i: number) => a[i] as number;
  let alive: number[] = [];
  let rMax = 0;
  for (let i = 0; i < n; i += 1) {
    const { x, y, r } = h(i);
    if (!Number.isFinite(x) || !Number.isFinite(y) || !(r >= 0)) continue;
    lo[i] = Math.max(o.left + r, x - o.maxShift);
    hi[i] = Math.min(o.right - r, x + o.maxShift);
    if (at(lo, i) > at(hi, i) + 1e-9) continue;
    alive.push(i);
    rMax = Math.max(rMax, r);
  }
  const walls = o.walls ?? [];
  // Weights below a sample still weigh a little, so a share is defined.
  const w2 = (i: number) => Math.max(1e-6, h(i).weight) ** 2;
  /** The room two heads need across, for the distance between their ys. */
  const across = (a: number, b: number): number => {
    const reach = h(a).r + h(b).r + o.gap;
    const dy = h(a).y - h(b).y;
    return Math.abs(dy) >= reach ? 0 : Math.sqrt(reach * reach - dy * dy);
  };
  /** The room a head needs across from a wall. */
  const fromWall = (i: number) => h(i).r + 1.5;
  const blocks = (i: number, wall: HeadWall) =>
    (wall.stem === undefined || wall.stem !== h(i).stem) &&
    (wall.bottom === undefined || h(i).y - h(i).r < wall.bottom);
  const clamp = (v: number, i: number) =>
    Math.min(Math.max(v, at(lo, i)), at(hi, i));

  /** Push the heads aside in turn until none overlaps, or for a while. */
  function relax(ids: number[]): number[] {
    const pos: number[] = new Array(n).fill(0);
    for (const i of ids) pos[i] = clamp(h(i).x, i);
    // The order the heads keep: by stem, and at one stem the heaviest in
    // the middle, the next at its right, the next at its left, and so on.
    const side: number[] = new Array(n).fill(0);
    const byStem = new Map<number, number[]>();
    for (const i of ids) {
      const list = byStem.get(h(i).x);
      if (list) list.push(i);
      else byStem.set(h(i).x, [i]);
    }
    for (const list of byStem.values()) {
      list.sort((a, b) => h(b).weight - h(a).weight || a - b);
      list.forEach((i, k) => {
        side[i] = k === 0 ? 0 : k % 2 ? (k + 1) / 2 : -k / 2;
      });
    }
    const ord = [...ids].sort(
      (a, b) => h(a).x - h(b).x || at(side, a) - at(side, b) || a - b,
    );
    // The pairs that can meet: stems close enough, ys close enough.
    const pairs: [number, number, number][] = [];
    const span = 2 * o.maxShift + 2 * rMax + o.gap;
    for (let p = 0; p < ord.length; p += 1) {
      const a = ord[p] as number;
      for (let q = p + 1; q < ord.length; q += 1) {
        const b = ord[q] as number;
        if (h(b).x - h(a).x > span) break;
        const need = across(a, b);
        if (need > 0) pairs.push([a, b, need]);
      }
    }
    const near: [HeadWall, number][] = [];
    for (const wall of walls) {
      for (const i of ids) {
        if (
          blocks(i, wall) &&
          Math.abs(h(i).x - wall.x) < o.maxShift + fromWall(i) + 1
        ) {
          near.push([wall, i]);
        }
      }
    }
    for (let it = 0; it < 120; it += 1) {
      let worst = 0;
      for (const [a, b, need] of pairs) {
        const pa = at(pos, a);
        const pb = at(pos, b);
        const d = need - (pb - pa);
        if (d <= 1e-6) continue;
        worst = Math.max(worst, d);
        const share = w2(b) / (w2(a) + w2(b));
        const na = Math.max(at(lo, a), pa - d * share);
        const nb = Math.min(at(hi, b), pb + d - (pa - na));
        // What b cannot take, a takes, as far as its bounds let it.
        pos[a] = Math.max(at(lo, a), Math.min(na, nb - need));
        pos[b] = nb;
      }
      for (const [wall, i] of near) {
        const need = fromWall(i);
        const d = at(pos, i) - wall.x;
        if (Math.abs(d) >= need) continue;
        const s = h(i).x > wall.x || (h(i).x === wall.x && d >= 0) ? 1 : -1;
        const to = clamp(wall.x + s * need, i);
        worst = Math.max(worst, Math.abs(to - at(pos, i)));
        pos[i] = to;
      }
      if (worst < 0.01) break;
    }
    return pos;
  }

  /** Heads placed so far, by grid cell, to find the ones near a spot. */
  const cell = 2 * rMax + o.gap + 1;
  const grid = new Map<string, number[]>();
  const put = (i: number, x: number) => {
    out[i] = x;
    const key = `${Math.floor(x / cell)},${Math.floor(h(i).y / cell)}`;
    const list = grid.get(key);
    if (list) list.push(i);
    else grid.set(key, [i]);
  };
  /** Whether head `i` at `x` is clear of the heads placed so far. */
  const clearAt = (i: number, x: number): boolean => {
    const cx = Math.floor(x / cell);
    const cy = Math.floor(h(i).y / cell);
    for (let dx = -1; dx <= 1; dx += 1) {
      for (let dy = -1; dy <= 1; dy += 1) {
        for (const j of grid.get(`${cx + dx},${cy + dy}`) ?? []) {
          const reach = h(i).r + h(j).r + o.gap - 0.01;
          const dxj = x - (out[j] as number);
          const dyj = h(i).y - h(j).y;
          if (dxj * dxj + dyj * dyj < reach * reach) return false;
        }
      }
    }
    return true;
  };
  const wallFree = (i: number, x: number) =>
    !walls.some(
      (wall) => blocks(i, wall) && Math.abs(x - wall.x) < fromWall(i) - 0.01,
    );
  const heaviest = (ids: number[]) =>
    [...ids].sort((a, b) => h(b).weight - h(a).weight || a - b);

  /**
   * The heads clear of the walls and of each other where `relax` put
   * them, kept heaviest first; the others are left out.
   */
  function keep(ids: number[], pos: number[]): number[] {
    const kept: number[] = [];
    for (const i of heaviest(ids)) {
      const x = at(pos, i);
      if (x < at(lo, i) - 0.01 || x > at(hi, i) + 0.01) continue;
      if (!wallFree(i, x) || !clearAt(i, x)) continue;
      kept.push(i);
      put(i, x);
    }
    return kept;
  }
  const unplace = () => {
    out.fill(null);
    grid.clear();
  };

  const all = alive;
  for (let round = 0; round < 3 && alive.length; round += 1) {
    unplace();
    const kept = keep(alive, relax(alive));
    if (kept.length === alive.length) break;
    alive = kept;
  }
  // A head left out may still find a free spot near its stem: the nearest,
  // heaviest first, clear of the walls when it can be, and else across one.
  const refill = o.refill ?? Number.POSITIVE_INFINITY;
  const rest = heaviest(
    all.filter((i) => out[i] === null && h(i).weight >= refill),
  );
  for (const strict of [true, false]) {
    for (const i of rest) {
      if (out[i] !== null) continue;
      const steps = Math.floor(o.maxShift / 0.5);
      for (let k = 0; k <= 2 * steps; k += 1) {
        const d = (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.5;
        const x = h(i).x + d;
        if (x < at(lo, i) - 1e-9 || x > at(hi, i) + 1e-9) continue;
        if (strict && !wallFree(i, x)) continue;
        if (clearAt(i, x)) {
          put(i, x);
          break;
        }
      }
    }
  }
  return out;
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

/** The domain names of a draw. */
interface NamePlan {
  /** The names written in their domains, by domain: centre x and text. */
  inside: Map<number, { x: number; text: string }>;
  /**
   * The names in the rows under the band: domain, centre x, text, and the
   * row, 0 for the first.
   */
  below: { i: number; x: number; text: string; line: number }[];
  /** The height of those rows in px, 0 when they hold no name. */
  row: number;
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
/** A box in px of the element: left, top, right and bottom. */
export interface LollipopBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Where the marks of a lollipop are drawn, in px of the element. */
export interface LollipopMarks {
  /** Each head drawn: the row of its variant, its centre and radius. */
  heads: { index: number; x: number; y: number; r: number }[];
  /**
   * The rows of the variants drawn with no head, as no head of theirs had
   * room clear of the others: their stems are drawn in their class colour.
   */
  bare: number[];
  /** The band of the backbone and the domains, across the plot. */
  band: LollipopBox | null;
  /** Each domain drawn, by its place in `meta.domains`. */
  domains: (LollipopBox & { index: number })[];
}

export interface LollipopInstance extends PlotomicsInstance<LollipopOptions> {
  /**
   * Where the stems are drawn in the element, and the residues from 1 to
   * the protein length across it as `x`. A stack lines a track of residues
   * up with them; the plot does not zoom, so the stack keeps that range.
   */
  plotArea(): PlotArea;
  /**
   * Where the heads and domains are drawn, in px of the element, as in
   * {@link plotArea}: for marks laid over the plot, and for checks that
   * nothing overlaps.
   */
  marks(): LollipopMarks;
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
  // The classes counted in the class column, for the data they were
  // counted in, when meta.classes gives none.
  let counted: { data: PlotomicsData; classes: string[] } | null = null;
  /** The classes: meta.classes, or with none those of the class column. */
  const classes = (): (string | null)[] => {
    const given = data.meta?.classes as (string | null)[] | undefined;
    if (given?.length) return given;
    if (counted?.data !== data) {
      counted = { data, classes: classesByFrequency(vclasses()) };
    }
    return counted.classes;
  };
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
    // As the oncoplot colours them, so a class has one colour in both: a
    // palette set in the theme goes to the classes in order; without one,
    // the common classes of a MAF take their fixed colours.
    return defaultClassColors(
      classes(),
      opts.theme.categorical?.length ? theme.categorical : undefined,
    );
  }
  /**
   * Domain fills, used in turn: the given ones, or the domain palette less
   * the colours close to a class colour of the plot (see domainFills).
   */
  function domainColors(): readonly string[] {
    const given = data.meta?.domainColors as string[] | undefined;
    if (given && given.length) return given;
    // Each class colour as the canvas reads it, so a var() counts too.
    const read = canvasColours(el);
    return domainFills(
      DOMAIN_PALETTE,
      classColors().map((c) => read(c) ?? c),
    );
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
  // The px between the top of the domain band and count 0, so the heads
  // clear the band; see placeMarks.
  let lift = 0;
  // The domain names of the current draw; see planNames.
  let names: NamePlan = { inside: new Map(), below: [], row: 0 };
  /**
   * Each drawn head in drawing order, measured once a render: its variant,
   * its centre, its radius and the x of its stem. A head moved off its
   * stem to clear the others joins it by a line.
   */
  let headGeo: { i: number; x: number; y: number; r: number; sx: number }[] =
    [];
  /**
   * The variants drawn with no head, as there was no room for one clear of
   * the others: their stems are drawn in their class colour.
   */
  let headless: number[] = [];
  /**
   * By residue, the top of its stem: its highest head that stays on it,
   * or the top of its highest variant with no head.
   */
  let stemEnd = new Map<number, number>();
  /**
   * By variant, the least radius of its head: for a variant with
   * COUNT_SHARE of the top count or more, the radius its count needs, as
   * the count font measures it, unless that passes COUNT_GROW head radii;
   * else 0. Measured once a render.
   */
  let countFloor = new Float64Array(0);
  /** The largest head radius of the current draw, at full size. */
  let headMax = 0;
  /** The labels beside their heads, placed for the current draw. */
  let besidePlan: { i: number; spot: LabelSpot }[] = [];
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
  /** The radius of the head of variant `i` at full size. */
  function radius(i: number, mc: number): number {
    return Math.max(
      headRadius(
        countOf(counts()[i]),
        mc,
        opts.minHeadRadius,
        opts.maxHeadRadius,
      ),
      countFloor[i] ?? 0,
    );
  }
  /** Measure the count floors of the heads; see countFloor. */
  function measureFloors() {
    const cnt = counts();
    const mc = maxCount();
    const base = Math.max(opts.maxHeadRadius, opts.minHeadRadius, 0);
    countFloor = new Float64Array(cnt.length);
    headMax = base;
    if (!(mc > 0)) return;
    const size = sizes.small;
    const measure = countMeter(size);
    const need = new Map<string, number>();
    for (let i = 0; i < cnt.length; i += 1) {
      if (missing(i)) continue;
      const v = countOf(cnt[i]);
      if (!(v >= COUNT_SHARE * mc)) continue;
      const label = fmtCount(v);
      let r = need.get(label);
      if (r === undefined) {
        r = countRadius(measure(label), size);
        need.set(label, r);
      }
      if (r > COUNT_GROW * base) continue;
      countFloor[i] = r;
      if (r > headMax) headMax = r;
    }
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
      { lift, nameRow: names.row },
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
    const below = 1 + 2 + 3 + fanMax + 2 + headMax + 1;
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
    // With more than half of the labels cut, the labels go beside their
    // heads, where each shows whole or not at all.
    const cut = items.filter((it) => it.text !== (labs[it.i] ?? "")).length;
    if (2 * cut > items.length) return null;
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
      room: fanBottom + 2 + headMax + 1,
    };
  }

  const px = (residue: number) =>
    layout.left + ((residue - 1) / Math.max(1, plen() - 1)) * layout.innerW;
  const py = (count: number) =>
    layout.baseline - yAxis.at(count) * layout.stemH;
  /** Where a stem from count `v` starts: the band, for the first variant. */
  const foot = (v: number) => (v > 0 ? py(v) : layout.backboneTop);

  /**
   * Place the domain names in the frame `f`, whose left margin and width
   * do not depend on the height. A name goes in the widest part of its
   * domain that the domains drawn over it leave in view, when it fits
   * there whole. The names that do not fit go whole in up to NAME_ROWS
   * rows under the band, under their domains, spread so none touches the
   * next, when each still lies under its own domain; a row is used only
   * while the stems keep NAME_MIN_STEM label lines of height. The names
   * left are cut to fit their domains, or left out when fewer than three
   * characters would show.
   */
  function planNames(f: LollipopLayout): NamePlan {
    const plan: NamePlan = { inside: new Map(), below: [], row: 0 };
    if (!opts.showDomains || !width || plen() <= 1) return plan;
    const x = (r: number) =>
      f.left + ((r - 1) / Math.max(1, plen() - 1)) * f.innerW;
    const size = sizes.small;
    const ds = domains();
    const order = domainOrder(ds);
    const spans = new Map<number, [number, number]>();
    let out: { i: number; x: number; w: number; text: string }[] = [];
    order.forEach((i, k) => {
      const d = ds[i] as LollipopDomain;
      const over = order
        .slice(k + 1)
        .map((j): [number, number] => [
          x((ds[j] as LollipopDomain).start),
          x((ds[j] as LollipopDomain).end),
        ]);
      const span = visibleSpans(x(d.start), x(d.end), over)[0];
      if (!span) return;
      spans.set(i, span);
      const whole = shortDomain(d.name);
      if (!whole) return;
      const w = textWidth(whole, size);
      if (w <= span[1] - span[0] - 6) {
        plan.inside.set(i, { x: (span[0] + span[1]) / 2, text: whole });
      } else {
        out.push({ i, x: (span[0] + span[1]) / 2, w, text: whole });
      }
    });
    out.sort((a, b) => a.x - b.x || a.i - b.i);
    const rowH = Math.ceil((ASCENT + DESCENT) * size) + 2;
    const minStem = NAME_MIN_STEM * lollipopText(sizes).labelH;
    for (let line = 0; line < NAME_ROWS && out.length; line += 1) {
      if (f.stemH - (line + 1) * rowH < minStem) break;
      // As many as the row holds, each under its own domain: the longest
      // name off its domain waits for the next row.
      let row = out;
      const next: typeof out = [];
      while (row.length) {
        const at = spreadSpans(
          row.map((o) => o.x),
          row.map((o) => o.w),
          8,
          f.left,
          width - 2,
        );
        const off =
          at === null
            ? row
            : row.filter((o, k) => {
                const d = ds[o.i] as LollipopDomain;
                const c = at[k] as number;
                return c + o.w / 2 <= x(d.start) || c - o.w / 2 >= x(d.end);
              });
        if (at && !off.length) {
          row.forEach((o, k) => {
            plan.below.push({ i: o.i, x: at[k] as number, text: o.text, line });
          });
          plan.row = (line + 1) * rowH;
          break;
        }
        let longest = off[0] as (typeof out)[number];
        for (const o of off) if (o.w > longest.w) longest = o;
        row = row.filter((o) => o !== longest);
        next.push(longest);
      }
      out = next.sort((a, b) => a.x - b.x || a.i - b.i);
    }
    // The rest go back into their domains, cut.
    for (const o of out) {
      const span = spans.get(o.i) as [number, number];
      const cut = domainLabel(o.text, span[1] - span[0] - 6);
      if (cut) plan.inside.set(o.i, { x: (span[0] + span[1]) / 2, text: cut });
    }
    return plan;
  }

  /**
   * Lay the plot out for the legend `size` and place the heads: the lift
   * of the count axis over the band, so every head clears the band by
   * BAND_GAP px (a few rounds, as the lift shortens the stems), and then
   * the heads, each beside its stem when it has to clear the others (see
   * dodgeHeads). In the labels-above layout the leader lines are walls the
   * heads of other residues keep clear of, down to the highest head of
   * their stem, and the heads of the labelled variants weigh more, so they
   * stay on their stems. When the heads do not all find room at full size,
   * or one moves far, they are tried smaller, all by one share, down to
   * half size. The first size at which every head finds room and none
   * moves more than HEAD_FAR largest head radii is kept, or else the size
   * that leaves out fewest, then moves them least. In a dense plot only
   * the heads of the labelled variants count in that choice, and only by
   * whether they find room. A head with a quarter of the top count or more
   * keeps the size its count needs at every size tried, or, with no room
   * at that size, the size of the others. A head left out at the size kept
   * looks for a free spot near its stem when it is labelled or holds a
   * quarter of the largest count or more; else its stem is drawn in its
   * class colour.
   */
  function placeMarks(size: LollipopLegendSize) {
    const pos = positions();
    const mc = maxCount();
    lift = 0;
    for (let k = 0; k < 6; k += 1) {
      layout = frame(size);
      yAxis = countAxis(yScale(), maxStack(), layout.stemH, sizes.label + 5, {
        integer: wholeCounts,
        endGapPx: sizes.label + 2,
        minPositive: minCount,
      });
      let need = 0;
      if (plen() > 1) {
        for (const i of stack.order) {
          if (missing(i)) continue;
          const v = stack.top[i] as number;
          need = Math.max(
            need,
            radius(i, mc) + BAND_GAP - yAxis.at(v) * layout.stemH,
          );
        }
      }
      if (need <= lift + 0.25) break;
      lift = Math.ceil(need);
    }
    headGeo = [];
    headless = [];
    stemEnd = new Map();
    if (plen() <= 1) return;
    const cnt = counts();
    // The stems labelled above the plot, and their labelled variants.
    const labelled = new Set<number>();
    const named = new Set<number>();
    for (const it of above?.items ?? []) {
      labelled.add(pos[it.i] as number);
      named.add(it.i);
    }
    const drawn = stack.order.filter((i) => !missing(i));
    const spots: HeadPlace[] = drawn.map((i) => {
      const p = pos[i] as number;
      return {
        x: px(p),
        y: py(stack.top[i] as number),
        r: radius(i, mc),
        weight: countOf(cnt[i]) * (named.has(i) ? LABELLED_WEIGHT : 1),
        stem: p,
      };
    });
    const floors = drawn.map((i) => countFloor[i] ?? 0);
    // The radius of each head with no count floor, at full size.
    const plain = drawn.map((i) =>
      headRadius(countOf(cnt[i]), mc, opts.minHeadRadius, opts.maxHeadRadius),
    );
    /**
     * The heads at a share of full size, each down to its count floor, and
     * where they go. A head kept to its floor that finds no room is tried
     * again at the size of the others, with no count, for a few rounds.
     */
    const at = (scale: number) => {
      const loose = new Set<number>();
      let rs: number[] = [];
      let xs: (number | null)[] = [];
      for (let round = 0; round < 3; round += 1) {
        rs = plain.map((r, k) =>
          loose.has(k) ? r * scale : Math.max(r * scale, floors[k] as number),
        );
        const heads = spots.map((s, k) => ({ ...s, r: rs[k] as number }));
        // A leader line ends 2 px over the highest head of its stem.
        const tops = new Map<number, number>();
        for (const h of heads) {
          const p = h.stem as number;
          if (!labelled.has(p)) continue;
          tops.set(p, Math.min(tops.get(p) ?? Infinity, h.y - h.r - 2));
        }
        const walls: HeadWall[] = [...tops].map(([p, bottom]) => ({
          x: px(p),
          stem: p,
          bottom,
        }));
        xs = dodgeHeads(heads, {
          gap: HEAD_GAP,
          maxShift: HEAD_SHIFT * opts.maxHeadRadius,
          left: layout.left + 1,
          right: width - layout.right + 12,
          walls,
          // The heads of labelled variants and of hotspots.
          refill: Math.min(LABELLED_WEIGHT, Math.max(1, mc / 4)),
        });
        let more = false;
        xs.forEach((x, k) => {
          const raised = (floors[k] as number) > (plain[k] as number) * scale;
          if (x === null && raised && !loose.has(k)) {
            loose.add(k);
            more = true;
          }
        });
        if (!more) break;
      }
      return { xs, rs };
    };
    // The heads that count in choosing a size: all of them, or, past
    // HEAD_SCALE_MAX_HEADS heads, those of the labelled variants, as most
    // heads of a dense plot find no room at any size.
    const counted = (k: number) =>
      spots.length <= HEAD_SCALE_MAX_HEADS || named.has(drawn[k] as number);
    // How a size does: the heads it leaves out, and the farthest a head
    // moves off its stem, in px. It does well with every head in and, in a
    // plot that is not dense, none farther than HEAD_FAR largest head radii.
    const dense = spots.length > HEAD_SCALE_MAX_HEADS;
    const rate = ({ xs }: { xs: (number | null)[] }) => {
      let out = 0;
      let far = 0;
      xs.forEach((x, k) => {
        if (!counted(k)) return;
        if (x === null || x === undefined) out += 1;
        else far = Math.max(far, Math.abs(x - (spots[k] as HeadPlace).x));
      });
      const near = dense || far <= HEAD_FAR * opts.maxHeadRadius;
      return { out, far, well: !out && near };
    };
    let kept = at(1);
    let best = rate(kept);
    if (!best.well) {
      for (const s of HEAD_SCALES.slice(1)) {
        const tried = at(s);
        const r = rate(tried);
        if (r.out < best.out || (r.out === best.out && r.far < best.far)) {
          kept = tried;
          best = r;
        }
        if (r.well) break;
      }
    }
    const { xs, rs } = kept;
    drawn.forEach((i, k) => {
      const s = spots[k] as HeadPlace;
      const x = xs[k];
      const p = s.stem as number;
      // The stem runs up to its highest head that stays on it, or to the
      // top of its highest variant with no head.
      const end = (y: number) =>
        stemEnd.set(p, Math.min(stemEnd.get(p) ?? Infinity, y));
      if (x === null || x === undefined) {
        headless.push(i);
        end(s.y);
        return;
      }
      // A head that moved less than half a pixel stays on its stem.
      const onStem = Math.abs(x - s.x) < 0.5;
      headGeo.push({
        i,
        x: onStem ? s.x : x,
        y: s.y,
        r: rs[k] as number,
        sx: s.x,
      });
      if (onStem) end(s.y);
    });
  }

  /**
   * Place the labels beside their heads, in the "beside" layout and when
   * no label fits above the plot: the labels of the stems the caller
   * selected, most recurrent first. The head on top of its stem, or one
   * moved off its stem, is labelled just above itself, then beside itself,
   * then up to three rows higher with a leader line. A head lower in a
   * stack is labelled only beside itself, since a label above it would sit
   * over another variant's head. A label with no free spot is left out.
   */
  function planBeside(): { i: number; spot: LabelSpot }[] {
    if (above || plen() <= 1) return [];
    const pos = positions();
    const cnt = counts();
    const labs = labels();
    const idx = labelIndex().filter(
      (i) => i >= 0 && i < pos.length && (labs[i] ?? "") !== "" && !missing(i),
    );
    if (!idx.length) return [];
    const tx = lollipopText(sizes);
    const mid = midline(sizes.label);
    idx.sort(
      (a, b) =>
        countOf(cnt[b]) - countOf(cnt[a]) ||
        (pos[a] as number) - (pos[b] as number),
    );
    const heads: Box[] = headGeo.map((h) => ({
      x0: h.x - h.r,
      y0: h.y - h.r,
      x1: h.x + h.r,
      y1: h.y + h.r,
    }));
    const geoOf = new Map(headGeo.map((h) => [h.i, h]));
    const stemTop = new Map<number, number>();
    for (const h of headGeo) {
      const p = pos[h.i] as number;
      stemTop.set(p, Math.max(stemTop.get(p) ?? 0, stack.top[h.i] as number));
    }
    const shown = idx.filter((i) => geoOf.has(i));
    const candidates: LabelCandidate[] = shown.map((i) => {
      const g = geoOf.get(i) as (typeof headGeo)[number];
      const headTop = g.y - g.r;
      const beside: LabelSpot[] = [
        { x: g.x + g.r + 3, y: g.y + mid, anchor: "start" },
        { x: g.x - g.r - 3, y: g.y + mid, anchor: "end" },
      ];
      const onTop =
        g.x !== g.sx ||
        (stack.top[i] as number) >= (stemTop.get(pos[i] as number) ?? 0);
      const rows: LabelSpot[] = [];
      for (let row = 0; row < LABEL_MAX_ROWS; row += 1) {
        rows.push({
          x: g.x,
          y: headTop - 4 - row * tx.labelH,
          anchor: "middle",
          leader: row > 0 ? { x: g.x, y: headTop - 1 } : undefined,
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
          ? [rows[0] as LabelSpot, ...beside, ...rows.slice(1)]
          : beside,
      };
    });
    // A label box starts five sixths of a row above its baseline, and the
    // font box of the text reaches a little higher. No drawn letter
    // reaches down into the band of the backbone and the domains.
    const spots = placeLabels(
      candidates,
      heads,
      {
        left: layout.left,
        right: width - layout.right,
        top: Math.max(2, Math.ceil(ASCENT * sizes.label - (tx.labelH * 5) / 6)),
        bottom: layout.backboneTop,
      },
      tx.labelH,
    );
    const plan: { i: number; spot: LabelSpot }[] = [];
    shown.forEach((i, k) => {
      const spot = spots[k];
      if (spot) plan.push({ i, spot });
    });
    return plan;
  }

  /**
   * How far the highest mark of the plot, a head, a stem, a label beside
   * its head or the top count label, sits below `floor`, less 2 px to
   * spare: the room over the stems that holds nothing.
   */
  function topSlack(floor: number): number {
    const tx = lollipopText(sizes);
    let high = Infinity;
    for (const h of headGeo) high = Math.min(high, h.y - h.r);
    for (const i of headless) high = Math.min(high, py(stack.top[i] as number));
    for (const { spot } of besidePlan) {
      high = Math.min(
        high,
        spot.y - tx.labelH + tx.labelH / 6,
        spot.y - ASCENT * sizes.label,
      );
    }
    if (yAxis.ticks.length) {
      const top = Math.max(...yAxis.ticks);
      high = Math.min(
        high,
        py(top) + midline(sizes.label) - ASCENT * sizes.label,
      );
    }
    return Number.isFinite(high) ? high - floor - 2 : 0;
  }

  // ---- pointer ----
  const lastPointer = { x: 0, y: 0 };
  /**
   * The variant whose head is under a point: of the heads there, the last
   * in drawing order, which is drawn on top. Near a head but on none, the
   * nearest within 2 px. -1 for none.
   */
  function headAt(mx: number, my: number): number {
    const pos = positions();
    let best = -1;
    let near = -1;
    let nearD = Infinity;
    for (const h of headGeo) {
      const d = Math.hypot(mx - h.x, my - h.y);
      if (d <= h.r) best = h.i;
      else if (d <= h.r + 2 && d < nearD) {
        nearD = d;
        near = h.i;
      }
    }
    if (best >= 0) return best;
    if (near >= 0) return near;
    // A variant drawn with no head: its stem, within 2 px.
    for (const i of headless) {
      const d = Math.abs(mx - px(pos[i] as number));
      const top = py(stack.top[i] as number);
      const bottom = foot(stack.base[i] as number);
      if (d <= 2 && d < nearD && my >= top - 2 && my <= bottom + 2) {
        nearD = d;
        near = i;
      }
    }
    return near;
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
    measureFloors();
    const tx = lollipopText(sizes);
    const position = legendPosition();
    const none: LollipopLegendSize = { position: "none", width: 0, height: 0 };
    const sized = (b: LegendBox | null): LollipopLegendSize =>
      b && b.width > 0 && b.height > 0
        ? { position, width: b.width, height: b.height }
        : none;
    topRoom = undefined;
    lift = 0;
    names = { inside: new Map(), below: [], row: 0 };
    headless = [];
    besidePlan = [];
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
    // The domain names, which may take rows under the band while the stems
    // keep room enough.
    names = planNames(frame(size));
    // The heads, the count axis and the labels beside the heads. With no
    // labels above the plot, the room over the stems is what the highest
    // mark needs, so a second round takes off what the first left empty.
    placeMarks(size);
    besidePlan = planBeside();
    if (!above) {
      const floor =
        size.position === "top" && size.width > 0 && size.height > 0
          ? size.height + LEGEND_TOP_GAP
          : 0;
      const slack = Math.floor(topSlack(floor));
      // The stems also take what they lack of the room the count labels 0
      // and the top need, the label size and 2 px, as with the legend
      // rows, down to the room of the largest head over them. The labels
      // beside the heads then find spots in the room left.
      const short = Math.min(
        Math.ceil(sizes.label + 2 - layout.stemH),
        Math.floor(layout.top - floor - headMax - 2),
      );
      const cut = Math.max(slack, short);
      if (cut >= 1) {
        topRoom = Math.max(0, layout.top - floor - cut);
        placeMarks(size);
        besidePlan = planBeside();
      }
    }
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
    // x of its stem, and down to the highest mark on the stem. When the
    // highest labelled head of the stem sits beside it, the line goes to
    // that head. Those of the faded classes go first.
    const leader = above ? read(theme.muted) : null;
    if (above && leader) {
      const pos = positions();
      const tops = stemTops();
      const named = new Set(above.items.map((it) => it.i));
      const highest = new Map<number, (typeof headGeo)[number]>();
      for (const g of headGeo) {
        if (!named.has(g.i)) continue;
        const p = pos[g.i] as number;
        const h = highest.get(p);
        if (!h || g.y - g.r < h.y - h.r) highest.set(p, g);
      }
      ctx.save();
      ctx.strokeStyle = leader;
      ctx.lineWidth = 0.8;
      ctx.lineJoin = "round";
      for (const dim of [true, false]) {
        ctx.globalAlpha = dim ? 0.7 * FADED_OPACITY : 0.7;
        ctx.beginPath();
        for (const it of above.items) {
          if (faded(it.i) !== dim) continue;
          const p = pos[it.i] as number;
          const h = highest.get(p);
          const beside = h !== undefined && h.x !== h.sx;
          const x = beside ? h.x : it.x;
          const stop =
            (beside ? h.y - h.r : (tops.get(p) ?? layout.backboneTop)) - 2;
          ctx.moveTo(it.p, above.anchorY + 2);
          ctx.lineTo(it.p, above.fanTop);
          ctx.lineTo(x, above.fanBottom);
          ctx.lineTo(x, Math.max(above.fanBottom, stop));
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
    // faded classes first. A stem runs from the band up to the highest head
    // on it; a head moved off its stem joins it by a straight line, from
    // where the variant under it ends, or from the top of the stem.
    const stem = read(opts.stemColor);
    const geoOf = new Map(headGeo.map((h) => [h.i, h]));
    if (stem) {
      ctx.strokeStyle = stem;
      ctx.lineWidth = 1;
      const last = 3;
      const steps: number[][][] = [0, 1].map(() => [[], [], [], []]);
      for (const i of stack.order) {
        if (missing(i) || !geoOf.has(i)) continue;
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
            const g = geoOf.get(i) as (typeof headGeo)[number];
            const end = stemEnd.get(pos[i] as number);
            const from = foot(stack.base[i] as number);
            if (end !== undefined && g.y >= end - 0.01) {
              ctx.moveTo(g.sx, from);
              ctx.lineTo(g.sx, g.y);
            }
            if (g.x !== g.sx) {
              ctx.moveTo(
                g.sx,
                end === undefined ? layout.backboneTop : Math.max(from, end),
              );
              ctx.lineTo(g.x, g.y);
            }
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
    const cell = 2 * Math.max(headMax, 1) + 1;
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
    // The stems of the variants with no head, in the colour their head
    // would take, a little wider than a stem.
    if (headless.length) {
      ctx.lineWidth = 1.5;
      for (const dim of [true, false]) {
        const byTint = new Map<string, number[]>();
        for (const i of headless) {
          if (faded(i) !== dim) continue;
          const tint = tintOf(i, dim);
          if (!tint) continue;
          const list = byTint.get(tint);
          if (list) list.push(i);
          else byTint.set(tint, [i]);
        }
        for (const [tint, rows] of byTint) {
          ctx.strokeStyle = tint;
          ctx.beginPath();
          for (const i of rows) {
            const x = px(pos[i] as number);
            ctx.moveTo(x, foot(stack.base[i] as number));
            ctx.lineTo(x, py(stack.top[i] as number));
          }
          ctx.stroke();
        }
      }
    }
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
   * The highest mark on each stem, by residue: the top of a head over the
   * x of the stem, or of a stem with no head. The leader line of a label
   * above the plot ends on it. A residue whose heads all moved off its
   * stem has none.
   */
  function stemTops(): Map<number, number> {
    const pos = positions();
    const out = new Map<number, number>();
    const up = (p: number, y: number) =>
      out.set(p, Math.min(out.get(p) ?? Infinity, y));
    for (const h of headGeo) {
      const dx = Math.abs(h.x - h.sx);
      if (dx < h.r)
        up(pos[h.i] as number, h.y - Math.sqrt(h.r * h.r - dx * dx));
    }
    for (const i of headless) {
      up(pos[i] as number, py(stack.top[i] as number));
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
    const reach = headMax + 1;
    const cell = headCell;
    const inks = new Map<string, string>();
    const widths = new Map<string, number>();
    const measure = countMeter(size);
    const group = document.createElementNS(SVG_NS, "g");
    heads.forEach((h, k) => {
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
    // The residue axis: about one tick per 80 px, and a tick whose label
    // would touch its neighbour's is left out, so narrow plots stay
    // readable. Its ticks and its title are worked out before the y title,
    // which keeps clear of them.
    const count = Math.max(2, Math.min(8, Math.floor(layout.innerW / 80)));
    const residues = spaceTicks(residueTicks(L, count), px, (t) =>
      textWidth(String(t), sizes.label),
    );
    const gene = (data.meta?.gene as string) ?? "";
    const acc = (data.meta?.uniprot as string) ?? "";
    // Either identifier alone still names the protein.
    const id = gene && acc ? `${gene} (${acc})` : gene || acc;
    const titleCx = layout.left + layout.innerW / 2;
    const xTitle = fit(
      id ? `${id} - amino-acid position` : "amino-acid position",
      2 * Math.min(titleCx, width - titleCx) - 4,
      sizes.axisTitle,
    );

    // The y title is centred on the stems. A longer title runs on along
    // the free column left of the axis labels: up to the leader lines of
    // the labels above, else to the top of the plot box or into the gap
    // under a subtitle, and down to the axis when a residue label or the
    // x title reaches into the column, else to the bottom of the box.
    const column = tx.titleX + DESCENT * sizes.axisTitle + 2;
    const gaps = titleGaps(el);
    const firstResidue = residues[0];
    const crowded =
      (firstResidue !== undefined &&
        px(firstResidue) - textWidth(String(firstResidue), sizes.label) / 2 <
          column) ||
      titleCx - textWidth(xTitle, sizes.axisTitle) / 2 < column;
    const yTitle = placeAxisTitle(
      opts.yLabel,
      layout.top + layout.stemH / 2,
      above ? above.fanBottom : -gaps.above,
      crowded ? layout.axisY : height + gaps.below,
      sizes.axisTitle,
      theme.fontFamily,
    );
    svg.appendChild(
      rotatedText(
        tx.titleX,
        yTitle.at,
        yTitle.text,
        theme.muted,
        sizes.axisTitle,
      ),
    );

    // Domain names, as planNames placed them: in their domains, each in a
    // colour that reads on its fill, and in the row under the band, in the
    // colour of the axis text. The tooltip on a domain gives its name whole.
    if (opts.showDomains) {
      const bandH = layout.backboneBottom - layout.backboneTop;
      const midY = layout.backboneTop + bandH / 2 + midline(sizes.small);
      const dcols = domainColors();
      // The text colour of each fill, read once per draw.
      const inks = new Map<string, string>();
      for (const [i, name] of names.inside) {
        const fill = dcols[i % dcols.length] ?? "";
        let ink = inks.get(fill);
        if (ink === undefined) {
          ink = domainTextColor(shownFill(fill));
          inks.set(fill, ink);
        }
        svg.appendChild(
          text(name.x, midY, name.text, ink, "middle", sizes.small),
        );
      }
      const rowY = layout.backboneBottom + 1 + Math.ceil(ASCENT * sizes.small);
      const rowH =
        names.row / Math.max(1, ...names.below.map((n) => n.line + 1));
      for (const name of names.below) {
        svg.appendChild(
          text(
            name.x,
            rowY + name.line * rowH,
            name.text,
            ax.labelColor,
            "middle",
            sizes.small,
          ),
        );
      }
    }

    drawCounts();
    if (above) drawAbove(above);

    // The labels beside their heads; see planBeside.
    const labs = labels();
    for (const { i, spot } of besidePlan) {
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
    }

    // Residue axis, with the ticks and the title worked out above.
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
    svg.appendChild(
      text(
        titleCx,
        layout.axisY + tx.title,
        xTitle,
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
    marks() {
      const ox = plot.padding.left;
      const oy = plot.padding.top;
      const out: LollipopMarks = {
        heads: headGeo.map((h) => ({
          index: h.i,
          x: ox + h.x,
          y: oy + h.y,
          r: h.r,
        })),
        bare: [...headless].sort((a, b) => a - b),
        band: null,
        domains: [],
      };
      if (!width || !height || plen() <= 1) return out;
      const y0 = oy + layout.backboneTop;
      const y1 = oy + layout.backboneBottom;
      out.band = { x0: ox + layout.left, y0, x1: ox + px(plen()), y1 };
      if (!opts.showDomains) return out;
      domains().forEach((d, index) => {
        const x0 = px(d.start);
        const x1 = px(d.end);
        if (!Number.isFinite(x0) || !Number.isFinite(x1)) return;
        out.domains.push({
          index,
          x0: ox + x0,
          y0,
          x1: ox + x0 + Math.max(1, x1 - x0),
          y1,
        });
      });
      return out;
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
