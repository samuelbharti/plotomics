/**
 * Upset: set intersections as a bar chart over a membership matrix.
 *
 * Venn diagrams stop being readable at four sets and stop being drawable at
 * five. UpSet replaces the areas with an explicit matrix: one column per
 * intersection, a filled dot in every set that intersection belongs to, and a
 * bar above giving its size. That scales to dozens of sets and stays exact.
 *
 * Intersections here are *exclusive*: a column counts the elements in precisely
 * that combination of sets and in no other. So the columns sum to the union,
 * with no double-counting. It is also why an apparently small "A + B" bar next
 * to large "A" and "B" bars is evidence of mutual exclusivity, and not an
 * artefact.
 *
 * Bars, dots and the gridlines under them are drawn on a canvas. Labels and
 * axes are an SVG overlay. By default each set takes a colour of the
 * theme's categorical palette, in the order of the sets: its set-size bar,
 * its filled dots and the bar of the intersection of that set alone. The
 * bars of intersections of two or more sets and the lines between filled
 * dots take the bar colour, the theme's axis colour, a dark grey, so their
 * heights compare on one colour. `colorBy` can instead colour the bars by
 * the number of sets they join, with a legend, or leave every mark in the
 * bar colour. Every other set row lies on a light band. The bar axis has a
 * thin line, short ticks pointing out of the plot and light gridlines (see
 * axisStyle).
 *
 * `highlight` points out intersections by the names of their sets: the
 * bar, the filled dots and the line between them of each one take its own
 * colour, over any `colorBy` colour.
 *
 * With many sets the matrix takes more of the height, so every row holds
 * its set name at the label size, and the bars give up height for it down
 * to a quarter of the plot. Past that the names shrink with the rows.
 *
 * Hovering a column keeps its bar, its dots, and the names and set sizes
 * of its sets at full strength and fades the rest, and the tooltip gives
 * its sets and its size. Hovering a set name or its set-size bar keeps
 * that set's row and the columns that hold the set. The fade is a second
 * canvas over the plot, drawn when the hovered column or set changes, so a
 * pointer move never redraws the plot.
 *
 * The component draws the columns in the order given. Which intersections to
 * show, and in what order, is an analysis decision. Columns are at least
 * 3 px wide: when more are given than fit, the plot draws the first ones that
 * fit and says "first k of n intersections" in the corner.
 *
 * ## Data
 * - `columns.size`  `number[]`  size of each intersection (required); a size
 *   below 0 draws no bar
 * - `meta.sets`        `string[]`  set names, top to bottom (required)
 * - `meta.setSizes`    `number[]`  total size of each set, for the left bars
 * - `meta.membership`  `number[]`  intersections x sets, row-major; any value
 *   other than 0, or true, marks a member, and a missing value does not
 * - `meta.total`       `number`    universe size, shown in the corner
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
  zeroTicks,
  fitZeroTicks,
  axisStyle,
  formatTick,
  formatTicks,
  formatValue,
  defaultTheme,
  type TextSizes,
  textSizes,
  textWidth as measureText,
  fitText,
  categoricalColors,
  viridis,
  rgbToHex,
  PALETTE_100,
  type LegendBox,
  type LegendPosition,
  layoutLegend,
  drawLegend,
} from "../core/index.js";
import { type TitleOptions, withTitles } from "../core/titles.js";
import { guardDestroy } from "../core/dom.js";
import {
  bytesToColour,
  canvasColours,
  colourBytes,
  contrastRatio,
  hideUnreadableColours,
  luminance,
  setCanvasColour,
} from "../core/paint.js";

/**
 * What gives the bars and the filled dots their colour; see
 * {@link UpsetOptions.colorBy}.
 */
export type UpsetColorBy = "set" | "degree" | "none";

/**
 * An intersection to point out, named by its sets in any order: one name,
 * an array of names, or `{ sets, color }` with the colour to draw it in.
 */
export type UpsetHighlight =
  | string
  | readonly string[]
  | { sets: string | readonly string[]; color?: string | null };

export interface UpsetOptions extends TitleOptions {
  /**
   * Fraction of the height given to the intersection bars. Values below 0.2
   * or above 0.8 count as 0.2 or 0.8, so neither the bars nor the matrix
   * vanish. When the matrix rows would be too short for the set names at
   * the label size, as with many sets, the bars give the matrix some of
   * their height, down to a quarter of the plot.
   */
  barFraction: number;
  /**
   * Draw the per-set total bars on the left. Data without set sizes leaves
   * their panel out either way.
   */
  showSetSizes: boolean;
  /**
   * Print each intersection size above its bar. The counts are drawn only
   * when every one of them fits the width of its column.
   */
  showCounts: boolean;
  /** Radius of a matrix dot in pixels. */
  dotRadius: number;
  /**
   * Fill for the marks that `colorBy` leaves uncoloured. With "none" that
   * is every intersection bar, filled dot and line that joins them, and the
   * set-size bars, which draw it lighter. With "set" it is the bars of
   * intersections of two or more sets and the lines between filled dots.
   * With "degree" it is the filled dots, their lines and the set-size bars,
   * drawn lighter. Null takes the theme's axis colour, a dark grey in the
   * default theme.
   */
  barColor: string | null;
  /**
   * What gives the marks their colour.
   *
   * - "set", the default: each set takes a colour of the theme's
   *   categorical palette, in the order of the sets, as the other plots
   *   take it for that many groups (see `categoricalColors`). Its set-size
   *   bar, its filled dots and the bar of the intersection of that set
   *   alone take it. The bars of intersections of two or more sets and the
   *   lines between filled dots take `barColor`, so their heights compare
   *   on one colour. When a set or highlight colour of a filled dot has a
   *   contrast below 3:1 with its row, every filled dot in a set or
   *   highlight colour takes a thin ring in `barColor`, or in the theme
   *   foreground when `barColor` reads faintly too, if its radius is at
   *   least 3 px. When such a colour of a bar has a contrast below 3:1 with
   *   the background, every bar in a set or highlight colour takes a 1 px
   *   edge in the ring colour, if it is at least 4 px across and high. One
   *   faint colour edges them all, so no set looks picked out.
   * - "degree": each intersection bar takes a colour by the number of sets
   *   it joins, from a viridis ramp that runs light to dark on a light
   *   background and dark to light on a dark one, so the bars that join the
   *   most sets stand out most. The set rows keep `barColor`. A legend
   *   titled "Number of sets" goes where `legendPosition` puts it.
   * - "none": every bar and filled dot takes `barColor`, the look of
   *   earlier releases.
   *
   * Any other value counts as "set".
   */
  colorBy: UpsetColorBy;
  /**
   * Colours by set name for "set" mode, over those of the palette. A set
   * left out keeps its palette colour. A name that is no set is named in a
   * console warning.
   */
  setColors: Readonly<Record<string, string>> | null;
  /**
   * Intersections to point out, each named by its sets in any order. The
   * bar, the filled dots and the line between them of the intersection of
   * exactly those sets take the colour given, over any `colorBy` colour.
   * An entry with no colour takes the first colour of the theme's palette
   * that differs clearly from every colour the plot already draws with,
   * the bar colour included. A later entry for the same intersection wins
   * over an earlier one. A name that is no set is named in a console
   * warning.
   *
   * ```ts
   * highlight: [["TP53", "PIK3CA"], { sets: ["CDH1"], color: "#d62728" }]
   * ```
   */
  highlight: readonly UpsetHighlight[] | null;
  /**
   * Where the legend of `colorBy: "degree"` goes: "top", the default, over
   * the bars, on the line of the note in the top right corner when it fits
   * there and in a row of its own when it does not; "bottom", in a row
   * under the matrix; "right", in a column right of the bars; or "none".
   * A row or a column takes the room it needs off the plot, up to a fifth
   * of the height in a row and a quarter of the width at the right. The
   * other modes draw no legend.
   */
  legendPosition: LegendPosition;
  /**
   * Fill for dots not in the intersection. Null takes a light grey: the
   * theme's grid colour a fifth of the way to its muted colour, so the dots
   * show on the row bands.
   */
  emptyDotColor: string | null;
  yLabel: string;
  theme: Partial<PlotomicsTheme>;
}

export const defaultUpsetOptions: UpsetOptions = {
  barFraction: 0.55,
  showSetSizes: true,
  showCounts: true,
  dotRadius: 5,
  barColor: null,
  emptyDotColor: null,
  colorBy: "set",
  setColors: null,
  highlight: null,
  legendPosition: "top",
  yLabel: "intersection size",
  theme: {},
};

const SVG_NS = "http://www.w3.org/2000/svg";
/**
 * The set-name column grows to this many px, or this share of the width,
 * and past the share into the room the matrix columns do not need.
 */
const NAME_MAX_PX = 200;
const NAME_MAX_SHARE = 0.3;
/**
 * Room a line of text takes above its baseline, as a share of its size. This
 * covers the font box of the common system fonts.
 */
const ASCENT = 1.08;
/**
 * The narrowest an intersection column gets. Past it the plot draws the
 * first columns that fit, and says so in the corner.
 */
const MIN_COL_W = 3;
/** Text sizes of the default theme, for a layout computed without a theme. */
const DEFAULT_SIZES = textSizes(defaultTheme);
/**
 * How strongly a hover fades what it does not keep: the theme background
 * at this opacity goes over the plot, so faded marks show at 30%.
 */
const FADE = 0.7;
/** The opacity of faded text, to match the faded marks. */
const FADED_TEXT = "0.3";
/** The opacity of the grid colour in the band behind every other set row. */
const BAND_ALPHA = 0.6;
/** The opacity of the bar colour in the set-size bars. */
const SET_BAR_ALPHA = 0.55;
/** The share of the empty-dot grey taken from the muted colour. */
const EMPTY_DOT_MIX = 0.2;
/**
 * The least contrast (WCAG 2) a filled dot in a set colour or a highlight
 * colour has with each colour behind it before it takes a ring: the floor
 * WCAG 2.1 sets for the marks a reader has to see.
 */
export const DOT_CONTRAST = 3;
/**
 * The smallest share of the height the intersection bars keep when many
 * sets take the rest for the matrix, or `barFraction` when that is less.
 */
const BAR_FLOOR = 0.25;
/** The title of the legend of "degree" mode. */
const DEGREE_TITLE = "Number of sets";
/** Space in px between a legend above or below the plot and the plot. */
const LEGEND_GAP = 8;
/** Space in px between the bars and a legend at their right. */
const LEGEND_GAP_RIGHT = 12;
/** The widest a legend at the right gets, as a share of the width. */
const LEGEND_RIGHT_SHARE = 0.25;
/** The tallest a legend above or below the plot gets, as a share of the height. */
const LEGEND_ROW_SHARE = 0.2;

/**
 * The height of a matrix row that holds a set name at `size` px: the
 * names fill nine tenths of a row (see frameUpset), rounded up to a tenth
 * of a pixel.
 */
function rowFor(size: number): number {
  return Math.ceil((100 * size) / 9) / 10;
}

/** How far below a line a text's baseline goes to centre the text on it. */
function midline(size: number): number {
  return size * 0.35;
}

/** x of the rotated y title, far enough right for its letters. */
function titleX(s: TextSizes): number {
  return Math.ceil(1.1 * s.axisTitle);
}

// ---------------------------------------------------------------------------
// Pure helpers (unit-tested without a GPU; see test/upset.test.ts)
// ---------------------------------------------------------------------------

export interface UpsetLayout {
  /** Left edge of the matrix and the bar panel. */
  left: number;
  top: number;
  /** Baseline of the intersection bars, and the top of the matrix. */
  barBaseline: number;
  barH: number;
  /** Height of one matrix row. */
  rowH: number;
  /**
   * Font size of the set names and the set-size counts: the label size, or
   * less when the rows are too short for it.
   */
  rowText: number;
  /** Width of one intersection column. */
  colW: number;
  /**
   * How many intersections are drawn: all of them, or the first ones that
   * fit at 3 px a column.
   */
  shown: number;
  matrixH: number;
  /** Width of the left-hand set-size panel. */
  setPanelW: number;
  /** Width of the set-name column. */
  nameW: number;
  /** Baseline of the "N total" label at the top right. */
  totalY: number;
}

/**
 * Room right of the matrix and under it, past what the plot draws. The
 * theme padding around the plot gives the rest: 12 and 16 px with the
 * default.
 */
const RIGHT = 2;
const BOTTOM = 6;

/**
 * The room in px a legend takes off each side of the plot. `inline` is a
 * legend in the line over the bars, beside the note in the corner: its
 * `top` is only the few px it reaches down past the room the bars leave
 * it, and moves the bars down, not the note.
 */
interface Room {
  top: number;
  right: number;
  bottom: number;
  inline: boolean;
}
const NO_ROOM: Room = { top: 0, right: 0, bottom: 0, inline: false };
const sameRoom = (a: Room, b: Room) =>
  a.top === b.top &&
  a.right === b.right &&
  a.bottom === b.bottom &&
  a.inline === b.inline;

/** `l` moved down by `dy` px, under a legend above the plot. */
function shiftLayout(l: UpsetLayout, dy: number): UpsetLayout {
  return {
    ...l,
    top: l.top + dy,
    barBaseline: l.barBaseline + dy,
    totalY: l.totalY + dy,
  };
}

/**
 * Frame the three panels. The left gutter holds set names and, when shown,
 * their total bars; the matrix gets whatever height the bars do not take.
 * The bars take `barFraction` of the height, less when the matrix needs
 * more for its rows to hold the set names at the label size, but never
 * less than a quarter of it (or `barFraction`, when that is less).
 */
export function layoutUpset(
  width: number,
  height: number,
  nSets: number,
  nIntersections: number,
  opts: Pick<UpsetOptions, "barFraction" | "showSetSizes"> &
    Partial<Pick<UpsetOptions, "dotRadius">>,
  /** Width in px of the longest set name, at the label size. */
  nameWidth = 48,
  /** Width in px of the widest set-size count, at the label size. */
  countWidth = 24,
  /** Text sizes; those of the default theme when omitted. */
  sizes: TextSizes = DEFAULT_SIZES,
  /** Width in px of the "N total" label at the label size; 0 for none. */
  totalWidth = 0,
): UpsetLayout {
  // The baseline of a line of text at the top of the widget.
  const firstLine = Math.ceil(ASCENT * sizes.label) + 2;
  // Room above the bars for the total, drawn 2 px under the top.
  const base = frameUpset(
    width,
    height,
    nSets,
    nIntersections,
    opts,
    nameWidth,
    countWidth,
    sizes,
    Math.max(14, firstLine),
  );
  // The total ends at the right edge, level with the top tick label, which
  // ends 8 px left of the bars, past its tick. A total wider than the space
  // between them takes a line of its own, and the bars start low enough
  // that the line of the top tick label, centred 6 px under their top,
  // starts 1 px under the line of the total, whose letters reach 0.3 of
  // its size below its baseline.
  if (totalWidth > 0 && width - RIGHT - totalWidth < base.left - 8 + 4) {
    const label = sizes.label;
    const top = Math.ceil(
      firstLine + 0.3 * label + ASCENT * label - midline(label) - 6 + 1,
    );
    return {
      ...frameUpset(
        width,
        height,
        nSets,
        nIntersections,
        opts,
        nameWidth,
        countWidth,
        sizes,
        Math.max(base.top, top),
      ),
      totalY: firstLine,
    };
  }
  return base;
}

/** {@link layoutUpset} with the bars starting `top` px down. */
function frameUpset(
  width: number,
  height: number,
  nSets: number,
  nIntersections: number,
  opts: Pick<UpsetOptions, "barFraction" | "showSetSizes"> &
    Partial<Pick<UpsetOptions, "dotRadius">>,
  nameWidth: number,
  countWidth: number,
  sizes: TextSizes,
  top: number,
): UpsetLayout {
  const bottom = BOTTOM;
  const avail = Math.max(1, height - top - bottom);
  // Clamp the split so neither panel can vanish at extreme aspect ratios.
  const frac = Math.min(0.8, Math.max(0.2, opts.barFraction));
  // With many sets the matrix takes more of the height, so each row holds
  // its set name at the label size; the bars give it up down to a floor.
  const barH = Math.min(
    avail * frac,
    Math.max(
      avail * Math.min(frac, BAR_FLOOR),
      avail - nSets * rowFor(sizes.label),
    ),
  );
  const matrixH = avail - barH;
  const rowH = nSets > 0 ? matrixH / nSets : matrixH;
  // Every set keeps its name: in rows shorter than the label size, the
  // names and counts shrink to nine tenths of the row.
  const rowText = Math.min(sizes.label, Math.floor(9 * rowH) / 10);
  const shrink = rowText / sizes.label;
  // The set-size panel also holds its "set size" title, about 3.6 em wide.
  const setPanelW = opts.showSetSizes
    ? Math.max(74, Math.ceil(3.6 * sizes.axisTitle))
    : 0;
  // The counts sit just right of the set-size bars, then the names; the
  // name column grows with the longest name up to a share of the width, and
  // longer names are shortened when drawn.
  const countW = opts.showSetSizes ? Math.ceil(countWidth * shrink) + 8 : 0;
  const cap = Math.min(NAME_MAX_PX, Math.max(44, width * NAME_MAX_SHARE));
  const want = Math.max(44, Math.ceil(nameWidth * shrink) + 10);
  let nameW = Math.min(cap, want);
  if (want > nameW && nIntersections > 0) {
    // A longer name takes the room of the matrix that its columns do not
    // need: each keeps its dot at full size and 2 px each side.
    const colNeed = 2 * ((opts.dotRadius ?? 5) + 1) + 2;
    const spare =
      width -
      (setPanelW + countW + nameW + 12) -
      RIGHT -
      nIntersections * colNeed;
    nameW = Math.min(want, NAME_MAX_PX, nameW + Math.max(0, Math.floor(spare)));
  }
  const left = setPanelW + countW + nameW + 12;
  // Every column keeps 3 px; past that, the first ones that fit are drawn.
  const room = Math.max(0, width - left - RIGHT);
  const shown =
    nIntersections > 0
      ? Math.min(nIntersections, Math.max(1, Math.floor(room / MIN_COL_W)))
      : 0;
  return {
    left,
    top,
    barBaseline: top + barH,
    barH,
    rowH,
    rowText,
    colW: shown > 0 ? Math.max(1, room / shown) : 1,
    shown,
    matrixH,
    setPanelW,
    nameW,
    totalY: top + 2,
  };
}

/** The largest finite value, or 0. */
export function finiteMax(values: ArrayLike<number>): number {
  let max = 0;
  for (let i = 0; i < values.length; i += 1) {
    const v = values[i] as number;
    if (Number.isFinite(v) && v > max) max = v;
  }
  return max;
}

/**
 * Whether a membership value marks a member: true, or any number other than
 * 0 (1, 2 and 0.5 alike). A missing value (null, NaN) does not.
 */
export function isMember(value: unknown): boolean {
  if (value === true) return true;
  return typeof value === "number" && !Number.isNaN(value) && value !== 0;
}

/**
 * Read one intersection's membership row out of the flattened matrix, with
 * each value read by {@link isMember}. Returns all-false when the matrix is
 * missing or the row is out of range, so a malformed feed draws an empty
 * column and does not throw.
 */
export function membershipRow(
  membership: ArrayLike<unknown> | undefined,
  index: number,
  nSets: number,
): boolean[] {
  const out = new Array<boolean>(nSets).fill(false);
  if (!membership || nSets <= 0 || index < 0) return out;
  const base = index * nSets;
  if (base + nSets > membership.length) return out;
  for (let s = 0; s < nSets; s += 1) out[s] = isMember(membership[base + s]);
  return out;
}

/** What the pointer is over: an intersection column or a set row. */
export type UpsetHover =
  | { kind: "column"; index: number }
  | { kind: "set"; index: number };

/** What a hover keeps at full strength, by column and by set. */
export interface UpsetEmphasis {
  columns: boolean[];
  sets: boolean[];
}

/**
 * What a hover keeps at full strength. Over column `index`: that column
 * and the sets it belongs to. Over set `index`: that set and every drawn
 * column that holds it. Everything else fades. A column past the `shown`
 * ones, or a set past the last, keeps nothing.
 */
export function upsetEmphasis(
  hover: UpsetHover,
  membership: ArrayLike<unknown> | undefined,
  nSets: number,
  shown: number,
): UpsetEmphasis {
  const columns = new Array<boolean>(Math.max(0, shown)).fill(false);
  let sets = new Array<boolean>(Math.max(0, nSets)).fill(false);
  const i = hover.index;
  if (hover.kind === "column") {
    if (i >= 0 && i < shown) {
      columns[i] = true;
      sets = membershipRow(membership, i, nSets);
    }
  } else if (i >= 0 && i < nSets) {
    sets[i] = true;
    for (let c = 0; c < shown; c += 1) {
      columns[c] = membershipRow(membership, c, nSets)[i] === true;
    }
  }
  return { columns, sets };
}

/**
 * The colour of the empty dots by default: `grid` moved a fifth of the way
 * to `muted`, as RGB bytes.
 */
export function emptyDotBytes(
  grid: readonly number[],
  muted: readonly number[],
): [number, number, number] {
  const mix = (k: number) => {
    const g = grid[k] ?? 0;
    return Math.round(g + EMPTY_DOT_MIX * ((muted[k] ?? 0) - g));
  };
  return [mix(0), mix(1), mix(2)];
}

/**
 * The colours a matrix dot can lie on, as RGB bytes: the plain row, the
 * band behind every other row (the grid colour at {@link BAND_ALPHA} over
 * the row) and the band of a hovered row (the grid colour whole). With no
 * grid colour, the row alone.
 */
export function dotGrounds(
  row: readonly number[],
  grid: readonly number[] | null,
): number[][] {
  const plain = [row[0] ?? 0, row[1] ?? 0, row[2] ?? 0];
  if (!grid) return [plain];
  const whole = [grid[0] ?? 0, grid[1] ?? 0, grid[2] ?? 0];
  const band = plain.map((c, k) =>
    Math.round(c + BAND_ALPHA * ((whole[k] as number) - c)),
  );
  return [plain, band, whole];
}

/**
 * Whether a filled dot of colour `fill`, as RGB bytes, takes a ring: when
 * its contrast with any of `grounds` (see {@link dotGrounds}) is below
 * {@link DOT_CONTRAST}.
 */
export function dotNeedsRing(
  fill: readonly number[],
  grounds: readonly (readonly number[])[],
): boolean {
  return grounds.some((g) => contrastRatio(fill, g) < DOT_CONTRAST);
}

/**
 * The least width and height of a bar, in px, that takes an edge: 2 px of
 * its colour show inside the 1 px edge.
 */
export const EDGE_MIN = 4;

/**
 * The least radius of a dot, in px, that takes a ring: a disc 4 px across
 * of its colour shows inside the ring. A smaller dot, as in the 3 px
 * columns of every intersection, would show the ring colour alone.
 */
export const RING_MIN = 3;

/**
 * Whether the marks of one kind in a set or highlight colour take an edge
 * in a plot: when any of their `colours`, as RGB bytes, reads faintly on
 * any of `grounds` (see {@link dotNeedsRing}). One faint colour gives
 * every such mark the edge, so no set looks picked out. The dots lie on
 * the grounds of {@link dotGrounds}, the bars on the background alone.
 */
export function anyFaint(
  colours: readonly (readonly number[])[],
  grounds: readonly (readonly number[])[],
): boolean {
  return colours.some((c) => dotNeedsRing(c, grounds));
}

/**
 * The width of the ring of a dot of radius `r`: a third of the radius,
 * from 1 px to 1.5 px. The ring lies inside the dot, so a ringed dot
 * keeps its size.
 */
export function ringWidth(r: number): number {
  return Math.min(1.5, Math.max(1, r / 3));
}

/**
 * The note in the top right corner: how many intersections are drawn when
 * not all of them fit, and the universe size when the data gives one. Null
 * when there is neither. `short` leaves out the word "intersections", for a
 * narrow widget.
 */
export function cornerText(
  shown: number,
  n: number,
  total: number | null | undefined,
  short = false,
): string | null {
  const parts: string[] = [];
  if (shown < n) {
    parts.push(
      `first ${shown.toLocaleString()} of ${n.toLocaleString()}` +
        (short ? "" : " intersections"),
    );
  }
  if (total) parts.push(`${total.toLocaleString()} total`);
  return parts.length ? parts.join(" \u00b7 ") : null;
}

// ---------------------------------------------------------------------------
// Colours (unit-tested without a GPU; see test/upset.test.ts)
// ---------------------------------------------------------------------------

/**
 * Where the fewest and the most sets of "degree" mode fall on the viridis
 * ramp. On a light background the fewest take a light green and the most a
 * dark purple; on a dark one the fewest take a dark blue and the most a
 * bright yellow. Either way the bars that join the most sets stand out most
 * from the background, and the bar that stands out least still has a
 * contrast of 2:1 with it, on white and on the dark theme.
 */
const DEGREE_RAMP_LIGHT: readonly [number, number] = [0.75, 0];
const DEGREE_RAMP_DARK: readonly [number, number] = [0.2, 1];

/**
 * The smallest {@link colourDistance} a highlight with no colour of its own
 * keeps from every other colour of the plot.
 */
export const HIGHLIGHT_DISTANCE = 100;

/**
 * The colour of each set in "set" mode: the theme's categorical palette for
 * that many sets, in the order of the sets (see `categoricalColors`), with
 * `setColors` over it by name. A set with no name (null) keeps its palette
 * colour.
 */
export function upsetSetColours(
  names: readonly (string | null)[],
  palette: readonly string[] | undefined,
  setColors?: Readonly<Record<string, string>> | null,
): string[] {
  const out = categoricalColors(palette, names.length);
  if (!setColors || typeof setColors !== "object") return out;
  return out.map((colour, k) => {
    const name = names[k];
    if (
      name == null ||
      !Object.prototype.hasOwnProperty.call(setColors, name)
    ) {
      return colour;
    }
    const own = setColors[name];
    return typeof own === "string" && own.trim() ? own : colour;
  });
}

/**
 * The colour of each number of sets in "degree" mode, for the numbers in
 * `degrees`, fewest first: from the viridis ramp, spread over it by value
 * (see {@link DEGREE_RAMP_LIGHT}), so 1, 2 and 5 sets take its two ends and
 * a point a quarter of the way along. A single number takes the middle of
 * the ramp. `dark` turns the ramp round, for a dark background.
 */
export function degreeColours(
  degrees: readonly number[],
  dark = false,
): Map<number, string> {
  const levels = [...new Set(degrees.filter((d) => Number.isFinite(d)))].sort(
    (a, b) => a - b,
  );
  const out = new Map<number, string>();
  if (!levels.length) return out;
  const lo = levels[0] as number;
  const hi = levels[levels.length - 1] as number;
  const [a, b] = dark ? DEGREE_RAMP_DARK : DEGREE_RAMP_LIGHT;
  for (const d of levels) {
    const t = hi > lo ? (d - lo) / (hi - lo) : 0.5;
    out.set(d, rgbToHex(viridis(a + (b - a) * t)));
  }
  return out;
}

/**
 * How different two colours look, from their red, green and blue bytes:
 * the distance between them with each channel weighted by the mean red
 * ("redmean"). 0 for the same colour and 765 for black and white.
 */
export function colourDistance(
  a: readonly number[],
  b: readonly number[],
): number {
  const r = ((a[0] ?? 0) + (b[0] ?? 0)) / 2;
  const dr = (a[0] ?? 0) - (b[0] ?? 0);
  const dg = (a[1] ?? 0) - (b[1] ?? 0);
  const db = (a[2] ?? 0) - (b[2] ?? 0);
  return Math.sqrt(
    (2 + r / 256) * dr * dr + 4 * dg * dg + (2 + (255 - r) / 256) * db * db,
  );
}

/** The bytes of a hex colour of 3, 4, 6 or 8 digits; null for any other. */
export function hexBytes(colour: string): [number, number, number] | null {
  const m = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(colour.trim());
  if (!m) return null;
  const h = m[1] as string;
  const one = h.length <= 4;
  const at = (k: number) =>
    one
      ? Number.parseInt((h[k] as string).repeat(2), 16)
      : Number.parseInt(h.slice(2 * k, 2 * k + 2), 16);
  return [at(0), at(1), at(2)];
}

/**
 * `count` colours for highlights given none: in order, the colours of
 * `candidates` that differ by {@link HIGHLIGHT_DISTANCE} or more from every
 * colour in `used` and from those picked before them. A candidate whose
 * bytes `bytes` cannot read is passed over. When too few differ that
 * much, the rest are the candidates that differ most.
 */
export function pickColours(
  count: number,
  candidates: readonly string[],
  used: readonly (readonly number[])[],
  bytes: (colour: string) => readonly number[] | null = hexBytes,
): string[] {
  const out: string[] = [];
  if (count <= 0) return out;
  const taken: (readonly number[])[] = [...used];
  const pool: { colour: string; rgb: readonly number[] }[] = [];
  for (const colour of candidates) {
    const rgb = bytes(colour);
    if (rgb) pool.push({ colour, rgb });
  }
  const gap = (rgb: readonly number[]) =>
    taken.reduce(
      (m, u) => Math.min(m, colourDistance(rgb, u)),
      Number.POSITIVE_INFINITY,
    );
  for (const p of pool) {
    if (out.length >= count) break;
    if (gap(p.rgb) >= HIGHLIGHT_DISTANCE) {
      out.push(p.colour);
      taken.push(p.rgb);
    }
  }
  while (out.length < count && pool.length) {
    let best = pool[0] as (typeof pool)[number];
    let most = -1;
    for (const p of pool) {
      const g = gap(p.rgb);
      if (g > most) {
        best = p;
        most = g;
      }
    }
    out.push(best.colour);
    taken.push(best.rgb);
  }
  while (out.length < count) out.push(candidates[0] ?? "#000000");
  return out;
}

/** An entry of `highlight` as read: the names of its sets, and its colour. */
export interface UpsetHighlightSpec {
  sets: string[];
  /** The colour given; null for none. */
  color: string | null;
}

/**
 * The entries of `highlight` as the names of their sets and a colour. A
 * string names one set, and an array of strings its sets; an object gives
 * them as `sets`, and its colour as `color`. An entry that names no set
 * is left out, and so is anything but an array.
 */
export function readHighlights(given: unknown): UpsetHighlightSpec[] {
  if (!Array.isArray(given)) return [];
  const out: UpsetHighlightSpec[] = [];
  for (const entry of given) {
    let sets: unknown = entry;
    let color: unknown = null;
    if (entry !== null && typeof entry === "object" && !Array.isArray(entry)) {
      sets = (entry as { sets?: unknown }).sets;
      color = (entry as { color?: unknown }).color;
    }
    const list =
      typeof sets === "string" ? [sets] : Array.isArray(sets) ? sets : [];
    const names = list.filter((s): s is string => typeof s === "string");
    if (!names.length) continue;
    out.push({
      sets: names,
      color: typeof color === "string" && color.trim() ? color : null,
    });
  }
  return out;
}

/** The key of a list of set names, the same in any order. */
function namesKey(names: readonly string[]): string {
  return [...new Set(names)].sort().join("\u0000");
}

/**
 * For each of the first `shown` intersections, the index in `highlights`
 * of the last entry that names exactly its sets, or -1 for none. A set
 * with no name (null) is named "NA", as the plot prints it.
 */
export function highlightIndex(
  highlights: readonly UpsetHighlightSpec[],
  names: readonly (string | null)[],
  membership: ArrayLike<unknown> | undefined,
  shown: number,
): number[] {
  const out = new Array<number>(Math.max(0, shown)).fill(-1);
  if (!highlights.length) return out;
  const wanted = new Map<string, number>();
  highlights.forEach((h, j) => {
    wanted.set(namesKey(h.sets), j);
  });
  for (let i = 0; i < out.length; i += 1) {
    const members: string[] = [];
    membershipRow(membership, i, names.length).forEach((on, k) => {
      if (on) members.push(names[k] ?? "NA");
    });
    if (members.length) out[i] = wanted.get(namesKey(members)) ?? -1;
  }
  return out;
}

/** What {@link upsetColours} colours the marks from. */
export interface UpsetColourInput {
  colorBy: UpsetColorBy;
  /** The set names, top to bottom. */
  names: readonly (string | null)[];
  membership: ArrayLike<unknown> | undefined;
  /** How many intersections are drawn, from the first. */
  shown: number;
  /** The theme's categorical palette. */
  palette: readonly string[] | undefined;
  setColors?: Readonly<Record<string, string>> | null;
  highlights?: readonly UpsetHighlightSpec[];
  /** Whether the background is dark, which turns the degree ramp round. */
  dark?: boolean;
  /** The bar colour, which a highlight given no colour differs from. */
  bar?: string | null;
  /**
   * The red, green and blue bytes of a colour, or null for one that
   * cannot be read; {@link hexBytes} when left out.
   */
  bytes?: (colour: string) => readonly number[] | null;
}

/**
 * The colours of the marks, from {@link upsetColours}. Null takes the bar
 * colour, in `rows` and `bars`.
 */
export interface UpsetColours {
  /** The colour of each set's set-size bar and filled dots. */
  rows: (string | null)[];
  /** The colour of each drawn intersection's bar. */
  bars: (string | null)[];
  /**
   * The highlight colour of each drawn intersection, which its bar, its
   * filled dots and the line between them take; null for one with none.
   */
  marked: (string | null)[];
  /** Each number of sets the drawn bars join, with its colour, in "degree" mode. */
  degrees: [number, string][];
}

/**
 * The colour of every set row and every drawn intersection: the colours of
 * `colorBy` (see {@link UpsetOptions.colorBy}), with the highlights over
 * them. A highlight given no colour takes one of {@link pickColours}, from
 * the palette the sets would take with one more group for each such
 * highlight, then from {@link PALETTE_100}, that differs from the set
 * colours, the degree colours, the bar colour and the colours of the other
 * highlights. Each highlight with no colour takes the next of those in the
 * order of the entries, drawn or not, so a column keeps its colour when
 * another highlighted column no longer fits.
 */
export function upsetColours(input: UpsetColourInput): UpsetColours {
  const { names, membership } = input;
  const nSets = names.length;
  const n = Math.max(0, input.shown);
  const setCols =
    input.colorBy === "set"
      ? upsetSetColours(names, input.palette, input.setColors)
      : null;
  const rows = names.map((_, k) => setCols?.[k] ?? null);
  const bars = new Array<string | null>(n).fill(null);
  const marked = new Array<string | null>(n).fill(null);
  const degreeOf = new Array<number>(n).fill(0);
  const only = new Array<number>(n).fill(-1);
  for (let i = 0; i < n; i += 1) {
    const row = membershipRow(membership, i, nSets);
    for (let k = 0; k < nSets; k += 1) {
      if (!row[k]) continue;
      degreeOf[i] = (degreeOf[i] as number) + 1;
      only[i] = k;
    }
  }
  let degrees: [number, string][] = [];
  if (input.colorBy === "degree") {
    const ramp = degreeColours(
      degreeOf.filter((d) => d > 0),
      input.dark,
    );
    degrees = [...ramp];
    for (let i = 0; i < n; i += 1) {
      bars[i] = ramp.get(degreeOf[i] as number) ?? null;
    }
  } else if (setCols) {
    for (let i = 0; i < n; i += 1) {
      if (degreeOf[i] === 1) bars[i] = setCols[only[i] as number] ?? null;
    }
  }
  const highlights = input.highlights ?? [];
  if (!highlights.length) return { rows, bars, marked, degrees };

  const bytes = input.bytes ?? hexBytes;
  const need = highlights.filter((h) => h.color === null).length;
  let picks: string[] = [];
  if (need > 0) {
    const used: (readonly number[])[] = [];
    for (const c of [
      ...(setCols ?? []),
      ...degrees.map((d) => d[1]),
      input.bar ?? null,
      ...highlights.map((h) => h.color),
    ]) {
      const rgb = c ? bytes(c) : null;
      if (rgb) used.push(rgb);
    }
    const candidates = [
      ...categoricalColors(input.palette, (setCols ? nSets : 0) + need),
      ...PALETTE_100,
    ];
    picks = pickColours(need, candidates, used, bytes);
  }
  let next = 0;
  const colours = highlights.map((h) => {
    if (h.color !== null) return h.color;
    const c = picks[next] as string;
    next += 1;
    return c;
  });
  const index = highlightIndex(highlights, names, membership, n);
  for (let i = 0; i < n; i += 1) {
    const j = index[i] as number;
    if (j < 0) continue;
    marked[i] = colours[j] as string;
    bars[i] = colours[j] as string;
  }
  return { rows, bars, marked, degrees };
}

/** The colouring `colorBy` asks for: "set" for a value it does not know. */
export function colorMode(value: unknown): UpsetColorBy {
  return value === "degree" || value === "none" ? value : "set";
}

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

const createUntitled: PlotomicsFactory<UpsetOptions> = (el, initial) => {
  let opts: UpsetOptions = mergeOptions(defaultUpsetOptions, initial.options);
  let theme = resolveTheme(opts.theme);
  let fontSizes = textSizes(theme);
  let data: PlotomicsData = initial.data ?? { columns: {} };

  let width = 0;
  let height = 0;
  let layout = layoutUpset(0, 0, 0, 0, opts);

  el.style.position = el.style.position || "relative";
  const canvas = document.createElement("canvas");
  canvas.style.cssText = "position:absolute;inset:0;display:block;";
  // The hover layer: the fade over the plot, with the hovered marks drawn
  // again over it at full strength.
  const hoverCanvas = document.createElement("canvas");
  hoverCanvas.style.cssText =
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
  plot.box.append(canvas, hoverCanvas, svg);
  const tooltip: Tooltip = createTooltip(el, theme);

  // ---- accessors ----
  const sizes = () => (data.columns.size as ArrayLike<number>) ?? [];
  // A missing set name (null) reads "NA", on the plot and in the tooltip.
  const sets = () => (data.meta?.sets as (string | null)[]) ?? [];
  const setSizes = () => data.meta?.setSizes as ArrayLike<number> | undefined;
  const membership = () =>
    data.meta?.membership as ArrayLike<unknown> | undefined;
  // The data whose sizes below 0 were named in a console warning.
  let warnedData: PlotomicsData | null = null;
  // The length of the bar axis in px, set by each render: the bar panel
  // less the room the counts above the bars take.
  let barSpan = 1;
  // Whether the counts above the bars are drawn, set by each render.
  let countsShown = false;
  // The width of the frame the plot is drawn in, and how far down it
  // starts: the plot box less the room the legend takes, set by each
  // render.
  let plotW = 0;
  let frameTop = 0;
  // How far an inline legend moved the bars down, under the note that
  // stays on its line (see Room), set by each render.
  let frameDrop = 0;
  // The legend of "degree" mode and its top left corner, set by each
  // render; null for none.
  let legend: { box: LegendBox; x: number; y: number } | null = null;
  // The console warnings already given, so each is given once.
  const warned = new Set<string>();
  /** The colours and sizes the last draw drew the marks with. */
  interface Marks {
    /** The top of the intersection axis. */
    max: number;
    /** The width of an intersection bar. */
    bw: number;
    /** The radius of a dot. */
    r: number;
    bar: string | null;
    empty: string | null;
    band: string | null;
    /** The fill of each set's set-size bar and filled dots. */
    rows: (string | null)[];
    /** The opacity of the set-size bars. */
    setAlpha: number;
    /** The fill of each drawn intersection's bar. */
    cols: (string | null)[];
    /**
     * The highlight colour of each drawn intersection, for its filled dots
     * and the line between them: undefined for one not highlighted, null
     * for one highlighted in a colour that paints nothing.
     */
    marked: (string | null | undefined)[];
    /** The axis end of the set-size bars; 0 when they are not drawn. */
    setMax: number;
    /**
     * The colour of the rings of the dots and the edges of the bars in a
     * set or highlight colour (see {@link anyFaint}): the bar colour, or
     * the theme foreground when the bar colour reads faintly too. Null for
     * none.
     */
    ring: string | null;
    /** Whether the filled dots of each set take the ring. */
    ringRows: boolean[];
    /** Whether the filled dots of each drawn intersection's highlight do. */
    ringMarked: boolean[];
    /** Whether the bar of each drawn intersection takes the edge. */
    edgeCols: boolean[];
    /** Whether the set-size bar of each set takes the edge. */
    edgeSets: boolean[];
  }
  let marks: Marks | null = null;
  // The rings of the dots drawn and not yet stroked: x, y and radius of
  // each, in px (see strokeRings).
  let rings: number[] = [];
  // The edges of the bars drawn and not yet stroked: x, y, width and
  // height of each, in px (see strokeEdges).
  let edges: number[] = [];
  // The theme background as an opaque colour, for the fade of a hover; null
  // when it paints nothing or shows the page through, set by each render.
  let veil: string | null = null;
  // The text a hover fades, set by each render: the set names and set
  // sizes by set, and the counts above the bars by column.
  let nameTexts: SVGTextElement[] = [];
  let sizeTexts: SVGTextElement[] = [];
  let countTexts: (SVGTextElement | undefined)[] = [];
  const barFill = () => opts.barColor ?? theme.axis;
  const emptyFill = () => opts.emptyDotColor ?? defaultEmptyDot();

  /**
   * The empty dots by default: a light grey from the theme (see
   * emptyDotBytes). The grid colour as it is when it or the muted colour is
   * not an opaque colour the page reads, so a grid of "none" still leaves
   * the empty dots out.
   */
  function defaultEmptyDot(): string {
    const grid = colourBytes(theme.grid, el);
    const muted = colourBytes(theme.muted, el);
    if (!grid || !muted || grid[3] < 255 || muted[3] < 255) return theme.grid;
    return bytesToColour(emptyDotBytes(grid, muted));
  }

  function textWidth(s: string, size: number): number {
    return measureText(s, size, theme.fontFamily);
  }
  /** `s` cut with an ellipsis to fit `maxW` px at `size`. */
  function fit(s: string, maxW: number, size: number): string {
    return fitText(s, maxW, size, theme.fontFamily);
  }

  // ---- pointer ----
  const lastPointer = { x: 0, y: 0 };
  // The column or set the pointer is over, kept at full strength while the
  // rest of the plot fades.
  let hover: UpsetHover | null = null;
  function onMove(e: MouseEvent) {
    lastPointer.x = e.clientX;
    lastPointer.y = e.clientY;
    const { x: mx, y: my } = plot.pointer(e.clientX, e.clientY);
    const s = sizes();
    // Over the legend: no column and no set.
    if (
      legend &&
      mx >= legend.x &&
      mx <= legend.x + legend.box.width &&
      my >= legend.y &&
      my <= legend.y + legend.box.height
    ) {
      setHover(null);
      tooltip.hide();
      return;
    }
    // Left of the matrix, on a set's row: the full name and its size, since
    // a long name is shortened on the plot.
    const names = sets();
    const k = Math.floor((my - layout.barBaseline) / layout.rowH);
    if (mx < layout.left && k >= 0 && k < names.length) {
      setHover({ kind: "set", index: k });
      const ss = setSizes();
      const n = ss?.[k];
      const size =
        typeof n === "number" && Number.isFinite(n)
          ? ` (${n.toLocaleString()})`
          : "";
      // A missing set name (null) reads "NA", as in the other tooltips.
      tooltip.show(
        `<b>${esc(names[k] ?? "NA")}</b>${size}`,
        lastPointer.x,
        lastPointer.y,
      );
      return;
    }
    const i = Math.floor((mx - layout.left) / layout.colW);
    if (mx < layout.left || i < 0 || i >= Math.min(s.length, layout.shown)) {
      setHover(null);
      tooltip.hide();
      return;
    }
    setHover({ kind: "column", index: i });
    const inSet = membershipRow(membership(), i, names.length)
      .map((v, k) => (v ? (names[k] ?? "NA") : null))
      .filter((name): name is string => name !== null);
    const total = data.meta?.total as number | undefined;
    // R sends a missing size as null and Python as NaN; it reads "NA".
    const n = s[i] as number | null;
    const known = typeof n === "number" && Number.isFinite(n);
    const pct = total && known ? ` (${((100 * n) / total).toFixed(1)}%)` : "";
    tooltip.show(
      `<b>${known ? n.toLocaleString() : "NA"}</b>${pct}<br/>` +
        `${inSet.length ? esc(inSet.join(" + ")) : "none"}`,
      lastPointer.x,
      lastPointer.y,
    );
  }
  function onLeave() {
    setHover(null);
    tooltip.hide();
  }

  /**
   * Hover a new column or set, or none. A move over the one already
   * hovered changes nothing, so the hover layer is drawn only when the
   * target changes.
   */
  function setHover(next: UpsetHover | null) {
    if (next?.kind === hover?.kind && next?.index === hover?.index) return;
    hover = next;
    drawHover();
  }

  /**
   * Draw the hover layer: the theme background at the fade opacity over
   * the whole plot, then the marks the hover keeps drawn again over it. A
   * background that paints nothing, or shows the page through, has no
   * colour to fade with: the plot canvas itself is faded then. The text of
   * the sets and columns the hover does not keep fades to match.
   */
  function drawHover() {
    const ctx = hoverCanvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, hoverCanvas.width, hoverCanvas.height);
    canvas.style.opacity = "";
    const names = sets();
    const m = marks;
    const keep =
      hover && m && width && height
        ? upsetEmphasis(hover, membership(), names.length, layout.shown)
        : null;
    fadeText(keep);
    if (!keep || !hover || !m) return;
    if (veil) {
      ctx.fillStyle = veil;
      ctx.globalAlpha = FADE;
      ctx.fillRect(0, 0, hoverCanvas.width, hoverCanvas.height);
      ctx.globalAlpha = 1;
    } else {
      canvas.style.opacity = FADED_TEXT;
    }
    // The canvases share one size in device pixels.
    const k = canvas.width / Math.max(1, width);
    ctx.setTransform(k, 0, 0, k, 0, 0);
    const mem = membership();
    if (hover.kind === "set") {
      // The hovered set's row: its band at full strength, as a ruler, and
      // the empty dots of the columns that do not hold the set.
      const r = hover.index;
      drawBand(ctx, m, r, 1);
      if (m.empty !== null) {
        ctx.fillStyle = m.empty;
        keep.columns.forEach((on, i) => {
          if (!on) drawDot(ctx, m, i, r);
        });
      }
    }
    keep.columns.forEach((on, i) => {
      if (!on) return;
      drawBar(ctx, m, i);
      drawColumn(ctx, m, i, mem);
    });
    strokeRings(ctx, m);
    strokeEdges(ctx, m);
    // A set-size bar is translucent, so drawn again over the fade it would
    // come out darker. The fade is cut away over it, so the plot shows
    // through as drawn; with no fade colour it is drawn again.
    keep.sets.forEach((on, r) => {
      if (!on) return;
      if (!veil) {
        drawSetBar(ctx, m, r);
        return;
      }
      const rect = setBarRect(m, r);
      if (!rect) return;
      const [x, y, w, h] = rect;
      ctx.clearRect(
        Math.floor(x),
        Math.floor(y),
        Math.ceil(w) + 1,
        Math.ceil(h) + 1,
      );
    });
    strokeEdges(ctx, m);
  }

  /** Fade the text of the sets and columns that `keep` does not keep. */
  function fadeText(keep: UpsetEmphasis | null) {
    const set = (t: SVGTextElement | undefined, on: boolean) => {
      if (!t) return;
      if (on) t.removeAttribute("opacity");
      else t.setAttribute("opacity", FADED_TEXT);
    };
    for (let k = 0; k < nameTexts.length; k += 1) {
      set(nameTexts[k], !keep || keep.sets[k] === true);
      set(sizeTexts[k], !keep || keep.sets[k] === true);
    }
    for (let i = 0; i < countTexts.length; i += 1) {
      set(countTexts[i], !keep || keep.columns[i] === true);
    }
  }

  /** The overlay as an export shows it: with no text faded by a hover. */
  function plainOverlay(): SVGSVGElement {
    const out = svg.cloneNode(true) as SVGSVGElement;
    for (const t of Array.from(out.querySelectorAll("[opacity]"))) {
      t.removeAttribute("opacity");
    }
    return out;
  }
  el.addEventListener("mousemove", onMove);
  el.addEventListener("mouseleave", onLeave);

  // ---- rendering ----
  function layoutCanvas() {
    const ratio = dpr();
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    hoverCanvas.style.width = canvas.style.width;
    hoverCanvas.style.height = canvas.style.height;
    hoverCanvas.width = canvas.width;
    hoverCanvas.height = canvas.height;
    svg.setAttribute("width", String(width));
    svg.setAttribute("height", String(height));
    const ctx = canvas.getContext("2d");
    if (ctx) ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  }

  /**
   * Draw the plot, then the hover layer over it. A hover outlives the draw
   * when its column or set is still drawn.
   */
  function render() {
    draw();
    const drawn =
      hover?.kind === "column"
        ? Math.min(sizes().length, layout.shown)
        : sets().length;
    if (hover && hover.index >= drawn) hover = null;
    drawHover();
  }

  function draw() {
    const ctx = canvas.getContext("2d");
    if (!ctx || !width || !height) return;
    marks = null;
    const s = sizes();
    const names = sets();
    const ssAll = setSizes();
    // The set-size panel takes room only when there are set sizes to show.
    const panelOpts = {
      barFraction: opts.barFraction,
      showSetSizes: opts.showSetSizes && Boolean(ssAll),
      dotRadius: opts.dotRadius,
    };
    const nameWidth = names.reduce(
      (m, n) => Math.max(m, textWidth(n ?? "NA", fontSizes.label)),
      0,
    );
    // The frame the plot takes in the room a legend leaves it.
    const frame = (countWidth: number, shown: number, room: Room) => {
      plotW = width - room.right;
      frameTop = room.inline ? 0 : room.top;
      frameDrop = room.inline ? room.top : 0;
      const corner = cornerFor(shown, s.length);
      const l = layoutUpset(
        plotW,
        height - room.top - room.bottom,
        names.length,
        s.length,
        panelOpts,
        nameWidth,
        countWidth,
        fontSizes,
        corner ? textWidth(corner, fontSizes.label) : 0,
      );
      if (!room.top) return l;
      const moved = shiftLayout(l, room.top);
      return room.inline ? { ...moved, totalY: l.totalY } : moved;
    };

    ctx.clearRect(0, 0, width, height);
    if (setCanvasColour(ctx, "fillStyle", theme.background, el)) {
      ctx.fillRect(0, 0, width, height);
    }
    const bg = colourBytes(theme.background, el);
    veil = bg && bg[3] === 255 ? bytesToColour(bg) : null;
    const empty = !s.length || !names.length;
    warnNegative(s, ssAll);
    // A dark background turns the degree ramp round; one that paints
    // nothing counts as light.
    const dark = !!bg && bg[3] === 255 && luminance(bg) < 0.18;
    const position = empty ? "none" : legendPosition();
    // Whole-number ticks, as many as the bar axis holds without crowding,
    // up to the largest size drawn.
    const fitAxis = () =>
      empty
        ? zeroTicks(1, 4)
        : fitZeroTicks(finiteMax(firstOf(s, layout.shown)), barSpan, {
            integer: true,
            minGapPx: fontSizes.label + 5,
            endGapPx: fontSizes.label + 2,
          });
    // The width of the widest set size, measured once a draw.
    let sizesWidth: number | null = null;
    const countsWidth = () => {
      if (sizesWidth !== null) return sizesWidth;
      let w = 0;
      if (ssAll && panelOpts.showSetSizes) {
        for (const label of setSizeLabels(ssAll)) {
          w = Math.max(w, textWidth(label, fontSizes.label));
        }
      }
      sizesWidth = w;
      return w;
    };
    // Set sizes that widen the left gutter leave room for fewer columns,
    // and the corner note that says so can take a line of its own, which
    // shortens the bars: the axis is fitted again until the frame no
    // longer changes.
    // The legend of "degree" mode lists the numbers of sets of the columns
    // drawn, and takes room that can leave fewer of them, so it is fitted
    // in the same passes.
    let countWidth = 0;
    let shown = s.length;
    let axis = zeroTicks(1, 4);
    let room = NO_ROOM;
    const passes = position === "none" ? 4 : 6;
    for (let pass = 0; pass < passes; pass += 1) {
      layout = frame(countWidth, shown, room);
      countsShown = !empty && countsFit(s, layout);
      barSpan = Math.max(1, layout.barH - 6 - (countsShown ? countRoom() : 0));
      axis = fitAxis();
      const next = countsWidth();
      const nextRoom = legendRoom(position, dark);
      if (
        next === countWidth &&
        layout.shown === shown &&
        sameRoom(room, nextRoom)
      ) {
        break;
      }
      countWidth = next;
      shown = layout.shown;
      room = nextRoom;
    }
    legend = placeLegend(position, dark, room);

    // Gridlines first, so the bars are drawn over them, light as the axis
    // style draws them. A grid colour that paints nothing, such as "none",
    // draws no line.
    const ax = axisStyle(theme);
    if (setCanvasColour(ctx, "strokeStyle", ax.gridColor, el)) {
      ctx.lineWidth = ax.gridWidth;
      ctx.globalAlpha = ax.gridOpacity;
      ctx.beginPath();
      for (const v of axis.ticks) {
        // On a half pixel, so the 1 px line fills one row of pixels.
        const y = Math.round(tickY(v, axis.top)) + 0.5;
        ctx.moveTo(layout.left, y);
        ctx.lineTo(plotW - RIGHT, y);
      }
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    if (empty) {
      renderOverlay(axis);
      return;
    }

    // The colours as the canvas reads them, var() and currentColor
    // included. A bar colour that paints nothing leaves out the marks that
    // take it: with "none" the bars, the filled dots, their spines and the
    // set totals. A set colour or a highlight colour that paints nothing
    // leaves out the marks that take it in the same way. An empty-dot
    // colour that paints nothing leaves the empty dots out, so an empty dot
    // never takes the colour of a filled one. A grid colour that paints
    // nothing leaves the bands out.
    const ss = setSizes();
    const read = canvasColours(el);
    const bar = read(barFill());
    const mem = membership();
    const mode = colorMode(opts.colorBy);
    const highlights = readHighlights(opts.highlight);
    warnNames(names, highlights);
    const plan = upsetColours({
      colorBy: mode,
      names,
      membership: mem,
      shown: layout.shown,
      palette: theme.categorical,
      setColors: opts.setColors,
      highlights,
      dark,
      bar: barFill(),
      bytes: (c) => hexBytes(c) ?? colourBytes(c, el),
    });
    const rows = plan.rows.map((c) => (c === null ? bar : read(c)));
    const marked = plan.marked.map((c) => (c === null ? undefined : read(c)));
    const cols = plan.bars.map((c) => (c === null ? bar : read(c)));
    // The set and highlight colours of the dots and the bars drawn. When
    // one of them reads faintly, every mark of that kind in such a colour
    // takes an edge (see anyFaint): the dots, against the row, its band
    // and the band of a hovered row, a ring inside the dot; the bars,
    // against the background, a 1 px edge inside the bar. The edge takes
    // the bar colour when that reads, else the foreground. A mark in the
    // bar colour never takes one, so "none" keeps its look. A background
    // that paints nothing counts as white, as for `dark`.
    const coloured =
      plan.rows.some((c) => c !== null) || plan.marked.some((c) => c !== null);
    const dotFills = new Set<string>();
    const barFills = new Set<string>();
    if (coloured) {
      for (let i = 0; i < layout.shown; i += 1) {
        const hl = marked[i];
        if (plan.marked[i] !== null) {
          if (hl) {
            dotFills.add(hl);
            barFills.add(hl);
          }
          continue;
        }
        membershipRow(mem, i, names.length).forEach((on, k) => {
          const c = rows[k];
          if (on && plan.rows[k] !== null && c) dotFills.add(c);
        });
        const c = cols[i];
        if (mode === "set" && plan.bars[i] !== null && c) barFills.add(c);
      }
      if (panelOpts.showSetSizes && ss) {
        plan.rows.forEach((c, k) => {
          const r = rows[k];
          if (c !== null && r && (ss[k] as number) > 0) barFills.add(r);
        });
      }
    }
    const page = bg && bg[3] === 255 ? bg : [255, 255, 255];
    const grounds = coloured
      ? dotGrounds(page, colourBytes(theme.grid, el))
      : [];
    const bytesOf = (c: string) => hexBytes(c) ?? colourBytes(c, el);
    const bytesIn = (fills: Set<string>) =>
      [...fills].flatMap((c) => {
        const b = bytesOf(c);
        return b ? [b] : [];
      });
    const ringDots = coloured && anyFaint(bytesIn(dotFills), grounds);
    const edgeBars = coloured && anyFaint(bytesIn(barFills), [page]);
    const barBytes = (ringDots || edgeBars) && bar ? bytesOf(bar) : null;
    const ring = !(ringDots || edgeBars)
      ? null
      : barBytes && !dotNeedsRing(barBytes, grounds)
        ? bar
        : read(theme.foreground);
    const m: Marks = {
      max: axis.top,
      bw: Math.max(1, layout.colW * 0.68),
      r: Math.min(opts.dotRadius, layout.colW / 2 - 1, layout.rowH / 2 - 1),
      bar,
      empty: read(emptyFill()),
      band: read(theme.grid),
      rows,
      // A set colour is drawn whole, so the set-size bar, the dots and the
      // bar of the set alone show one colour; the bar colour is lighter
      // there.
      setAlpha: mode === "set" ? 1 : SET_BAR_ALPHA,
      cols,
      marked,
      setMax:
        panelOpts.showSetSizes && ss && rows.some((c) => c !== null)
          ? zeroTicks(finiteMax(ss), 4, { integer: true }).top
          : 0,
      ring,
      // Only the set and highlight colours: a mark in the bar colour keeps
      // the look of "none".
      ringRows: plan.rows.map((c) => ringDots && c !== null),
      ringMarked: plan.marked.map((c) => ringDots && c !== null),
      edgeCols: plan.bars.map(
        (c, i) =>
          edgeBars &&
          (plan.marked[i] !== null || (mode === "set" && c !== null)),
      ),
      edgeSets: plan.rows.map((c) => edgeBars && c !== null),
    };
    marks = m;
    for (let i = 0; i < layout.shown; i += 1) drawBar(ctx, m, i);
    strokeEdges(ctx, m);
    // Membership matrix: a light band behind every other row, in the grid
    // colour at 60%, then the dots and the spine connecting the filled ones.
    for (let k = 0; k < names.length; k += 2) drawBand(ctx, m, k, BAND_ALPHA);
    for (let i = 0; i < layout.shown; i += 1) drawColumn(ctx, m, i, mem);
    strokeRings(ctx, m);
    for (let k = 0; k < names.length; k += 1) drawSetBar(ctx, m, k);
    strokeEdges(ctx, m);

    renderOverlay(axis);
  }

  /** The bar of intersection `i`. A size below 0 draws no bar. */
  function drawBar(ctx: CanvasRenderingContext2D, m: Marks, i: number) {
    const v = sizes()[i] as number;
    const fill = m.cols[i];
    if (!fill || !(v > 0)) return;
    const h = (v / m.max) * barSpan;
    const x = layout.left + i * layout.colW + (layout.colW - m.bw) / 2;
    const y = layout.barBaseline - h;
    ctx.fillStyle = fill;
    ctx.fillRect(x, y, m.bw, h);
    if (m.edgeCols[i]) edgeOf(x, y, m.bw, h);
  }

  /**
   * Keep the edge of a bar for {@link strokeEdges}: a 1 px line inside it,
   * so the bar keeps its size. A bar under {@link EDGE_MIN} px across or
   * high has no room for one: the edge would hide its colour, as in the
   * 3 px columns of every intersection.
   */
  function edgeOf(x: number, y: number, w: number, h: number) {
    if (w >= EDGE_MIN && h >= EDGE_MIN) {
      edges.push(x + 0.5, y + 0.5, w - 1, h - 1);
    }
  }

  /**
   * The edges of the bars drawn since the last call, in one stroke of the
   * ring colour.
   */
  function strokeEdges(ctx: CanvasRenderingContext2D, m: Marks) {
    if (edges.length && m.ring) {
      ctx.strokeStyle = m.ring;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let j = 0; j < edges.length; j += 4) {
        ctx.rect(
          edges[j] as number,
          edges[j + 1] as number,
          edges[j + 2] as number,
          edges[j + 3] as number,
        );
      }
      ctx.stroke();
    }
    edges = [];
  }

  /** The band behind matrix row `k`, at opacity `alpha`. */
  function drawBand(
    ctx: CanvasRenderingContext2D,
    m: Marks,
    k: number,
    alpha: number,
  ) {
    if (!m.band) return;
    ctx.fillStyle = m.band;
    ctx.globalAlpha = alpha;
    ctx.fillRect(
      layout.left,
      layout.barBaseline + k * layout.rowH,
      plotW - layout.left - RIGHT,
      layout.rowH,
    );
    ctx.globalAlpha = 1;
  }

  /**
   * The dot of column `i` in matrix row `k`, in the current fill. With
   * `ring`, its ring, inside it, waits for {@link strokeRings}.
   */
  function drawDot(
    ctx: CanvasRenderingContext2D,
    m: Marks,
    i: number,
    k: number,
    ring = false,
  ) {
    const x = layout.left + (i + 0.5) * layout.colW;
    const y = layout.barBaseline + (k + 0.5) * layout.rowH;
    const r = Math.max(1, m.r);
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    if (ring && r >= RING_MIN) rings.push(x, y, r - ringWidth(r) / 2);
  }

  /**
   * The rings of the dots drawn since the last call, in one stroke of the
   * ring colour: one stroke for them all costs far less than one each.
   */
  function strokeRings(ctx: CanvasRenderingContext2D, m: Marks) {
    if (rings.length && m.ring) {
      ctx.strokeStyle = m.ring;
      ctx.lineWidth = ringWidth(Math.max(1, m.r));
      ctx.beginPath();
      for (let j = 0; j < rings.length; j += 3) {
        const x = rings[j] as number;
        const y = rings[j + 1] as number;
        const r = rings[j + 2] as number;
        ctx.moveTo(x + r, y);
        ctx.arc(x, y, r, 0, Math.PI * 2);
      }
      ctx.stroke();
    }
    rings = [];
  }

  /**
   * The dots of column `i`: the empty dots first, then the line that joins
   * the filled dots over them, then the filled dots, as UpSet draws them.
   * The line takes the bar colour and each filled dot the colour of its
   * set's row, or both the colour of the column's highlight.
   */
  function drawColumn(
    ctx: CanvasRenderingContext2D,
    m: Marks,
    i: number,
    mem: ArrayLike<unknown> | undefined,
  ) {
    const nSets = sets().length;
    const row = membershipRow(mem, i, nSets);
    if (m.empty !== null) {
      ctx.fillStyle = m.empty;
      for (let k = 0; k < nSets; k += 1) if (!row[k]) drawDot(ctx, m, i, k);
    }
    const marked = m.marked[i];
    const spine = marked === undefined ? m.bar : marked;
    let first = -1;
    let last = -1;
    for (let k = 0; k < nSets; k += 1) {
      if (!row[k]) continue;
      if (first < 0) first = k;
      last = k;
    }
    if (spine && first >= 0 && last > first) {
      const cx = layout.left + (i + 0.5) * layout.colW;
      ctx.strokeStyle = spine;
      ctx.lineWidth = Math.max(1.5, m.r * 0.4);
      ctx.beginPath();
      ctx.moveTo(cx, layout.barBaseline + (first + 0.5) * layout.rowH);
      ctx.lineTo(cx, layout.barBaseline + (last + 0.5) * layout.rowH);
      ctx.stroke();
    }
    let current: string | null = null;
    for (let k = 0; k < nSets; k += 1) {
      if (!row[k]) continue;
      const fill = marked === undefined ? m.rows[k] : marked;
      if (!fill) continue;
      if (fill !== current) {
        ctx.fillStyle = fill;
        current = fill;
      }
      const ring =
        !!m.ring &&
        (marked === undefined ? m.ringRows[k] : m.ringMarked[i]) === true;
      drawDot(ctx, m, i, k, ring);
    }
  }

  /**
   * The rectangle of the set-size bar of set `k`, drawn leftwards from the
   * matrix so it reads against it, or null when it draws no bar: with no
   * set sizes, and for a size below 0.
   */
  function setBarRect(
    m: Marks,
    k: number,
  ): [number, number, number, number] | null {
    const v = setSizes()?.[k] as number;
    if (!(m.setMax > 0) || !(v > 0) || !m.rows[k]) return null;
    const w = (v / m.setMax) * (layout.setPanelW - 10);
    const y = layout.barBaseline + k * layout.rowH + layout.rowH * 0.2;
    return [layout.setPanelW - w, y, w, layout.rowH * 0.6];
  }

  /**
   * The set-size bar of set `k`: in its set colour, or lighter than the
   * intersection bars in the bar colour.
   */
  function drawSetBar(ctx: CanvasRenderingContext2D, m: Marks, k: number) {
    const rect = setBarRect(m, k);
    const fill = m.rows[k];
    if (!fill || !rect) return;
    ctx.fillStyle = fill;
    ctx.globalAlpha = m.setAlpha;
    ctx.fillRect(...rect);
    ctx.globalAlpha = 1;
    if (m.edgeSets[k]) edgeOf(...rect);
  }

  /** Where the legend of "degree" mode goes; "none" in the other modes. */
  function legendPosition(): LegendPosition {
    if (colorMode(opts.colorBy) !== "degree") return "none";
    const p = opts.legendPosition;
    return p === "right" || p === "bottom" || p === "none" ? p : "top";
  }

  /** The number of sets of each of the first `shown` intersections. */
  function drawnDegrees(shown: number): number[] {
    const nSets = sets().length;
    const mem = membership();
    const out: number[] = [];
    for (let i = 0; i < shown; i += 1) {
      let d = 0;
      for (const on of membershipRow(mem, i, nSets)) if (on) d += 1;
      if (d > 0) out.push(d);
    }
    return out;
  }

  /**
   * The legend of "degree" mode for the columns the frame draws: a square
   * in the colour of each number of sets, fewest first, under the title
   * "Number of sets", in a room `maxWidth` x `maxHeight` px. Null when it
   * has no entry, or no room for one.
   */
  function degreeLegend(
    position: LegendPosition,
    dark: boolean,
    maxWidth: number,
    maxHeight: number,
  ): LegendBox | null {
    const levels = degreeColours(drawnDegrees(layout.shown), dark);
    if (!levels.size) return null;
    const box = layoutLegend({
      items: [...levels].map(([d, color]) => ({
        key: String(d),
        label: d.toLocaleString(),
        color,
      })),
      position,
      title: DEGREE_TITLE,
      shape: "square",
      maxWidth: Math.max(0, maxWidth),
      maxHeight: Math.max(0, maxHeight),
      theme,
    });
    return box.width > 0 && box.height > 0 ? box : null;
  }

  /**
   * The room the legend takes off the plot, as the frame drawn last lists
   * it: at the right at most a quarter of the width, and above or below
   * the plot at most a fifth of the height, with a gap to the plot. A
   * legend above the plot that fits on one line left of the note in the
   * corner goes on that line, over the bars, and takes only the px it
   * reaches down past the room the bars leave it (see inlineLegend).
   */
  function legendRoom(position: LegendPosition, dark: boolean): Room {
    if (position === "none") return NO_ROOM;
    if (position === "right") {
      const box = degreeLegend(
        position,
        dark,
        Math.floor(width * LEGEND_RIGHT_SHARE),
        height - layout.top,
      );
      return box
        ? { ...NO_ROOM, right: box.width + LEGEND_GAP_RIGHT }
        : NO_ROOM;
    }
    const inline = position === "top" ? inlineLegend(dark) : null;
    if (inline) return { ...NO_ROOM, top: inline.drop, inline: true };
    const box = degreeLegend(
      position,
      dark,
      width - layout.left - RIGHT,
      height * LEGEND_ROW_SHARE,
    );
    if (!box) return NO_ROOM;
    const h = box.height + LEGEND_GAP;
    return position === "top"
      ? { ...NO_ROOM, top: h }
      : { ...NO_ROOM, bottom: h };
  }

  /**
   * The legend laid out in the room the frame left it: right of the bars,
   * level with their top, or above the bars or under the matrix, from
   * the left of the matrix. Null with no room.
   */
  function placeLegend(
    position: LegendPosition,
    dark: boolean,
    room: Room,
  ): { box: LegendBox; x: number; y: number } | null {
    if (position === "top" && room.inline) {
      const box = inlineLegend(dark)?.box;
      if (!box) return null;
      const baseline = box.entries[0]?.y ?? 0;
      return { box, x: layout.left, y: layout.totalY - baseline };
    }
    if (position === "right") {
      if (!room.right) return null;
      const box = degreeLegend(
        position,
        dark,
        room.right - LEGEND_GAP_RIGHT,
        height - layout.top,
      );
      return box ? { box, x: plotW + LEGEND_GAP_RIGHT, y: layout.top } : null;
    }
    const h = position === "top" ? room.top : room.bottom;
    if (position === "none" || !h) return null;
    const box = degreeLegend(
      position,
      dark,
      width - layout.left - RIGHT,
      h - LEGEND_GAP,
    );
    if (!box) return null;
    return {
      box,
      x: layout.left,
      y: position === "top" ? 0 : height - box.height,
    };
  }

  /**
   * The legend on the line of the note in the corner, over the bars: from
   * the left of the bars to 12 px left of the note, on one line, with its
   * baseline on that of the note. Null when it does not fit there. `drop`
   * is how far it reaches down past 5 px under the top of the bar panel,
   * where the counts over the tallest bar, or the tallest bar itself, can
   * start: the frame moves the bars down that far, a px or two at the
   * default sizes, so the legend stays clear of them.
   */
  function inlineLegend(
    dark: boolean,
  ): { box: LegendBox; drop: number } | null {
    const corner = cornerFor(layout.shown, sizes().length);
    const end =
      plotW - RIGHT - (corner ? textWidth(corner, fontSizes.label) : 0);
    const box = degreeLegend(
      "top",
      dark,
      end - (corner ? LEGEND_GAP_RIGHT : 0) - layout.left,
      height * LEGEND_ROW_SHARE,
    );
    if (!box) return null;
    const baseline = box.entries[0]?.y ?? 0;
    const oneLine = box.entries.every((e) => e.y === baseline);
    const top = layout.totalY - baseline;
    if (!oneLine || box.more !== 0 || top < 0) return null;
    // The top of the bar panel as the frame has it without the drop.
    const barsTop = layout.top - frameDrop;
    return {
      box,
      drop: Math.max(0, Math.ceil(top + box.height - (barsTop + 5))),
    };
  }

  /**
   * Name in a console warning, once each, the names in `setColors` and in
   * `highlight` that are no set.
   */
  function warnNames(
    names: readonly (string | null)[],
    highlights: readonly UpsetHighlightSpec[],
  ) {
    const known = new Set(names.map((n) => n ?? "NA"));
    const report = (what: string, given: string[]) => {
      const unknown = [...new Set(given)].filter((n) => !known.has(n));
      if (!unknown.length) return;
      const text = `plotomics upset: ${what} names no set: ${unknown.join(", ")}.`;
      if (warned.has(text)) return;
      warned.add(text);
      console.warn(text);
    };
    const own = opts.setColors;
    if (own && typeof own === "object") report("setColors", Object.keys(own));
    report(
      "highlight",
      highlights.flatMap((h) => h.sets),
    );
  }

  /** The universe size the data gives, if any. */
  function totalOf(): number | undefined {
    return data.meta?.total as number | undefined;
  }

  /**
   * The corner note as it fits the width: in full, else without the word
   * "intersections", else cut with an ellipsis.
   */
  function cornerFor(shown: number, n: number): string | null {
    const full = cornerText(shown, n, totalOf());
    const room = plotW - RIGHT;
    if (!full || textWidth(full, fontSizes.label) <= room) return full;
    const short = cornerText(shown, n, totalOf(), true) as string;
    return fit(short, room, fontSizes.label);
  }

  /** The text of the count above the bar of intersection `i`, or "". */
  function countLabel(s: ArrayLike<number>, i: number): string {
    const v = s[i] as number | null;
    return typeof v === "number" && Number.isFinite(v) ? formatValue(v) : "";
  }

  /**
   * Room in px above the bars that the counts take: their letters, 3 px
   * over the bar, clear of the corner note level with the top of the bars,
   * whose letters reach 0.3 of its size below its baseline.
   */
  function countRoom(): number {
    return Math.ceil(ASCENT * fontSizes.small + 0.3 * fontSizes.label) + 2;
  }

  /**
   * Whether the counts go above the bars: with `showCounts`, when the
   * count of every drawn column fits its width.
   */
  function countsFit(s: ArrayLike<number>, l: UpsetLayout): boolean {
    if (!opts.showCounts || l.shown === 0) return false;
    for (let i = 0; i < l.shown; i += 1) {
      const label = countLabel(s, i);
      if (label && textWidth(label, fontSizes.small) > l.colW - 2) return false;
    }
    return true;
  }

  /**
   * Name in a console warning, once for each data set, the sizes below 0,
   * which draw no bar.
   */
  function warnNegative(
    s: ArrayLike<number>,
    ss: ArrayLike<number> | undefined,
  ) {
    if (warnedData === data) return;
    let below = 0;
    for (let i = 0; i < s.length; i += 1) if ((s[i] as number) < 0) below += 1;
    let setBelow = 0;
    for (let k = 0; k < (ss?.length ?? 0); k += 1) {
      if ((ss?.[k] as number) < 0) setBelow += 1;
    }
    if (below + setBelow === 0) return;
    warnedData = data;
    console.warn(
      `plotomics upset: ${below} intersection size(s) and ${setBelow} set ` +
        "size(s) are below 0. Sizes count elements, so these draw no bar.",
    );
  }

  /** y of the bar axis tick at `v`, on an axis that ends at `top`. */
  function tickY(v: number, top: number): number {
    return layout.barBaseline - (v / top) * barSpan;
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

  function drawOverlay(axis: { ticks: number[]; top: number; step: number }) {
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    nameTexts = [];
    sizeTexts = [];
    countTexts = [];
    if (!width || !height) return;
    const names = sets();

    // The bar axis: a thin line left of the bars, a short tick pointing
    // out of the plot at each round step, and its label past the tick,
    // each stating its value; the gridlines are on the canvas, under the
    // bars. The zero label sits on the baseline, which is also the top of
    // the first matrix row. Letters reach 0.8 em above a baseline and 0.2
    // em below it, so when that row is too short to keep the first set name
    // clear of the zero, the zero is left out: the bars start there anyway.
    const ax = axisStyle(theme);
    // On a half pixel, so the 1 px line fills one column of pixels.
    const axisX = Math.round(layout.left) - 0.5;
    svg.appendChild(
      line(
        axisX,
        tickY(axis.top, axis.top),
        axisX,
        layout.barBaseline,
        ax.domainColor,
        ax.domainWidth,
      ),
    );
    const label = fontSizes.label;
    const rowText = layout.rowText;
    const zeroClear =
      names.length === 0 ||
      layout.rowH / 2 + midline(rowText) - 0.8 * rowText >=
        midline(label) + 0.2 * label + 1;
    const tickLabels = formatTicks(axis.ticks, axis.step);
    axis.ticks.forEach((v, i) => {
      const y = tickY(v, axis.top);
      const at = Math.round(y) + 0.5;
      svg.appendChild(
        line(axisX - ax.tickLength, at, axisX, at, ax.tickColor, ax.tickWidth),
      );
      if (v === 0 && !zeroClear) return;
      svg.appendChild(
        text(
          layout.left - 8,
          y + midline(fontSizes.label),
          tickLabels[i] ?? "",
          ax.labelColor,
          "end",
          fontSizes.label,
        ),
      );
    });
    // The y title runs up beside the bars. It stays above the "set size"
    // title, which sits in the same corner: centred on the bars when it
    // fits there, moved up when it does not, and shortened when the panel is
    // too short for it.
    const ss = setSizes();
    const showCounts = opts.showSetSizes && Boolean(ss);
    const lowest = showCounts
      ? layout.barBaseline - 6 - Math.ceil(ASCENT * fontSizes.axisTitle) - 2
      : layout.barBaseline;
    // When the panel is too short for the whole title up the side, the
    // title lies flat on the line of the top tick, ending 12 px left of the
    // widest tick label, if it fits whole there.
    const up = lowest - 2 - frameTop;
    const fullW = textWidth(opts.yLabel, fontSizes.axisTitle);
    const tickW = tickLabels.reduce(
      (m, s) => Math.max(m, textWidth(s, fontSizes.label)),
      0,
    );
    const flatEnd = layout.left - 8 - tickW - 12;
    const topTickY = tickY(axis.top, axis.top);
    const flatTop = topTickY - 0.5 * fontSizes.axisTitle;
    if (
      fullW > up &&
      fullW <= flatEnd - 2 &&
      flatTop >= frameTop + 2 &&
      topTickY + 0.5 * fontSizes.axisTitle <= lowest
    ) {
      svg.appendChild(
        text(
          flatEnd,
          topTickY + midline(fontSizes.axisTitle),
          opts.yLabel,
          theme.muted,
          "end",
          fontSizes.axisTitle,
        ),
      );
    } else {
      const yTitle = fit(opts.yLabel, up, fontSizes.axisTitle);
      const half = textWidth(yTitle, fontSizes.axisTitle) / 2;
      svg.appendChild(
        rotatedText(
          titleX(fontSizes),
          Math.max(
            frameTop + 2 + half,
            Math.min(layout.top + layout.barH / 2, lowest - half),
          ),
          yTitle,
          theme.muted,
          fontSizes.axisTitle,
        ),
      );
    }

    // Set names, between the counts and the matrix, shortened to fit.
    const nameRoom = Math.max(12, layout.nameW - 4);
    const rowMid = midline(layout.rowText);
    for (let k = 0; k < names.length; k += 1) {
      nameTexts[k] = svg.appendChild(
        text(
          layout.left - 10,
          layout.barBaseline + (k + 0.5) * layout.rowH + rowMid,
          fit(names[k] ?? "NA", nameRoom, layout.rowText),
          theme.foreground,
          "end",
          layout.rowText,
        ),
      );
    }

    if (showCounts && ss) {
      svg.appendChild(
        text(
          0,
          layout.barBaseline - 6,
          "set size",
          theme.muted,
          "start",
          fontSizes.axisTitle,
        ),
      );
      const sizeLabels = setSizeLabels(ss);
      for (let k = 0; k < names.length; k += 1) {
        sizeTexts[k] = svg.appendChild(
          text(
            layout.setPanelW + 3,
            layout.barBaseline + (k + 0.5) * layout.rowH + rowMid,
            sizeLabels[k] ?? "",
            theme.muted,
            "start",
            layout.rowText,
          ),
        );
      }
    }

    // The count above each drawn bar, when every one fits its column.
    const s = sizes();
    if (countsShown) {
      for (let i = 0; i < layout.shown; i += 1) {
        const label = countLabel(s, i);
        if (!label) continue;
        const v = s[i] as number;
        const y = tickY(Math.max(0, v), axis.top);
        countTexts[i] = svg.appendChild(
          text(
            layout.left + (i + 0.5) * layout.colW,
            y - 3,
            label,
            theme.foreground,
            "middle",
            fontSizes.small,
          ),
        );
      }
    }

    const corner = cornerFor(layout.shown, s.length);
    if (corner) {
      svg.appendChild(
        text(
          plotW - RIGHT,
          layout.totalY,
          corner,
          theme.muted,
          "end",
          fontSizes.label,
        ),
      );
    }
    if (legend) drawLegend(svg, legend.box, { x: legend.x, y: legend.y });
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

  const instance: PlotomicsInstance<UpsetOptions> = {
    setData(next) {
      data = next;
      render();
    },
    setOptions(next) {
      opts = mergeOptions(opts, next);
      theme = resolveTheme(opts.theme);
      fontSizes = textSizes(theme);
      // A new padding changes the plot box: it is drawn as a resize is,
      // from the data as it is.
      doResize(outerW, outerH);
    },
    resize(w, h) {
      doResize(w, h);
    },
    exportSVG() {
      // The exports show the plot with no hover.
      const out = plainOverlay();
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
        overlay: plainOverlay(),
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
export const createUpset = withTitles(createUntitled);

// ---- small utilities ----
/**
 * The largest power of ten, from 1e15 down to 1e-6, that every finite value
 * is a whole multiple of: 1e4 for 2400000 and 1950000, 0.1 for 2.5. 0 when
 * none is, which prints each value to six significant digits.
 */
function exactStep(values: number[]): number {
  const finite = values.filter((v) => Number.isFinite(v) && v !== 0);
  if (!finite.length) return 1;
  const divides = (s: number) =>
    finite.every((v) => {
      const q = v / s;
      const r = Math.round(q);
      return r !== 0 && Math.abs(q - r) <= 1e-9 * Math.max(1, Math.abs(q));
    });
  for (let k = 15; k >= -6; k -= 1) {
    if (divides(10 ** k)) return 10 ** k;
  }
  return 0;
}

/**
 * The set size labels: each size in full and exact, as the tooltip and the
 * total print it, never in thousands ("k") or millions ("M"), where
 * "33.455k" reads as a thousands separator in many languages. When the
 * largest size has five whole digits or more, every size from 1,000 up
 * takes thousands separators, so the column reads one way: "999",
 * "1,000", "9,999", "33,455", "1,234,567". Below that none does, as the
 * axis prints its ticks: "999", "1000", "9999". A fraction keeps the
 * decimals that print it exactly, on the largest power of ten that every
 * size is a multiple of. A missing size reads "NA".
 */
export function setSizeLabels(sizes: ArrayLike<number>): string[] {
  const values = Array.from(sizes, (v) => (typeof v === "number" ? v : NaN));
  const step = exactStep(values);
  const labels = values.map((v) => formatTick(v, step, { unit: "" }));
  const long = values.some((v) => Number.isFinite(v) && Math.abs(v) >= 1e4);
  return long ? labels.map((label) => groupThousands(label, 4)) : labels;
}

/**
 * A plain number label with `digits` or more whole digits, five by
 * default, with thousands separators: "2520345" reads "2,520,345", as the
 * tooltip and the total print it. A shorter one, such as "5000", stays as
 * the axis prints its ticks, so the two agree. Any other label, "2.5M" or
 * "3e+9", comes back as it is.
 */
export function groupThousands(label: string, digits = 5): string {
  let plain = PLAIN_NUMBER.get(digits);
  if (!plain) {
    plain = new RegExp(`^-?\\d{${digits},}(\\.(\\d+))?$`);
    PLAIN_NUMBER.set(digits, plain);
  }
  const m = plain.exec(label);
  if (!m) return label;
  return grouped(m[2]?.length ?? 0).format(Number(label));
}

/** The pattern of a plain number label, by the whole digits it needs. */
const PLAIN_NUMBER = new Map<number, RegExp>();
/** Number formats with thousands separators, by their decimals. */
const GROUPED = new Map<number, Intl.NumberFormat>();

/**
 * A number format with thousands separators and `decimals` decimals, in
 * the language of the page, made once: making one takes far longer than
 * using it.
 */
function grouped(decimals: number): Intl.NumberFormat {
  let f = GROUPED.get(decimals);
  if (!f) {
    f = new Intl.NumberFormat(undefined, {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
    GROUPED.set(decimals, f);
  }
  return f;
}

/** The first `n` values of `values`. */
function firstOf(values: ArrayLike<number>, n: number): number[] {
  return Array.from({ length: Math.min(n, values.length) }, (_, i) => {
    return values[i] as number;
  });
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
  base: UpsetOptions,
  next?: Partial<UpsetOptions>,
): UpsetOptions {
  if (!next) return { ...base };
  return { ...base, ...next, theme: { ...base.theme, ...(next.theme ?? {}) } };
}
