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
 * axes are an SVG overlay. Bars and filled dots take the theme's axis
 * colour, a dark grey, and every other set row lies on a light band. The
 * bar axis has a thin line, short ticks pointing out of the plot and light
 * gridlines (see axisStyle).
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
  tickUnit,
  stepDecimals,
  defaultTheme,
  type TextSizes,
  textSizes,
  textWidth as measureText,
  fitText,
} from "../core/index.js";
import { type TitleOptions, withTitles } from "../core/titles.js";
import { guardDestroy } from "../core/dom.js";
import {
  bytesToColour,
  canvasColour,
  colourBytes,
  hideUnreadableColours,
  setCanvasColour,
} from "../core/paint.js";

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
   * Fill for the intersection bars, the filled dots and the line that joins
   * them, and for the set-size bars, which draw it lighter. Null takes the
   * theme's axis colour, a dark grey in the default theme.
   */
  barColor: string | null;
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
 * The smallest share of the height the intersection bars keep when many
 * sets take the rest for the matrix, or `barFraction` when that is less.
 */
const BAR_FLOOR = 0.25;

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
    /** The axis end of the set-size bars; 0 when they are not drawn. */
    setMax: number;
  }
  let marks: Marks | null = null;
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
    const frame = (countWidth: number, shown: number) => {
      const corner = cornerFor(shown, s.length);
      return layoutUpset(
        width,
        height,
        names.length,
        s.length,
        panelOpts,
        nameWidth,
        countWidth,
        fontSizes,
        corner ? textWidth(corner, fontSizes.label) : 0,
      );
    };

    ctx.clearRect(0, 0, width, height);
    if (setCanvasColour(ctx, "fillStyle", theme.background, el)) {
      ctx.fillRect(0, 0, width, height);
    }
    const bg = colourBytes(theme.background, el);
    veil = bg && bg[3] === 255 ? bytesToColour(bg) : null;
    const empty = !s.length || !names.length;
    warnNegative(s, ssAll);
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
    const countsWidth = (a: { ticks: number[]; step: number }) => {
      let w = 0;
      if (ssAll && panelOpts.showSetSizes) {
        for (const label of setSizeLabels(ssAll, a)) {
          w = Math.max(w, textWidth(label, fontSizes.label));
        }
      }
      return w;
    };
    // The bar height does not depend on the width of the set sizes, so the
    // axis comes first and the set sizes can print in its unit. Counts that
    // widen the left gutter leave room for fewer columns, and the corner
    // note that says so can take a line of its own, which shortens the
    // bars: the axis is fitted again until the frame no longer changes.
    let countWidth = 0;
    let shown = s.length;
    let axis = zeroTicks(1, 4);
    for (let pass = 0; pass < 4; pass += 1) {
      layout = frame(countWidth, shown);
      countsShown = !empty && countsFit(s, layout);
      barSpan = Math.max(1, layout.barH - 6 - (countsShown ? countRoom() : 0));
      axis = fitAxis();
      const next = countsWidth(axis);
      if (next === countWidth && layout.shown === shown) break;
      countWidth = next;
      shown = layout.shown;
    }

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
        ctx.lineTo(width - RIGHT, y);
      }
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    if (empty) {
      renderOverlay(axis);
      return;
    }

    // The colours as the canvas reads them, var() and currentColor
    // included. A bar colour that paints nothing leaves the bars, the
    // filled dots, their spines and the set totals out. An empty-dot colour
    // that paints nothing leaves the empty dots out, so an empty dot never
    // takes the colour of a filled one. A grid colour that paints nothing
    // leaves the bands out.
    const ss = setSizes();
    const bar = canvasColour(barFill(), el);
    const m: Marks = {
      max: axis.top,
      bw: Math.max(1, layout.colW * 0.68),
      r: Math.min(opts.dotRadius, layout.colW / 2 - 1, layout.rowH / 2 - 1),
      bar,
      empty: canvasColour(emptyFill(), el),
      band: canvasColour(theme.grid, el),
      setMax:
        bar && panelOpts.showSetSizes && ss
          ? zeroTicks(finiteMax(ss), 4, { integer: true }).top
          : 0,
    };
    marks = m;
    const mem = membership();
    for (let i = 0; i < layout.shown; i += 1) drawBar(ctx, m, i);
    // Membership matrix: a light band behind every other row, in the grid
    // colour at 60%, then the dots and the spine connecting the filled ones.
    for (let k = 0; k < names.length; k += 2) drawBand(ctx, m, k, BAND_ALPHA);
    for (let i = 0; i < layout.shown; i += 1) drawColumn(ctx, m, i, mem);
    for (let k = 0; k < names.length; k += 1) drawSetBar(ctx, m, k);

    renderOverlay(axis);
  }

  /** The bar of intersection `i`. A size below 0 draws no bar. */
  function drawBar(ctx: CanvasRenderingContext2D, m: Marks, i: number) {
    const v = sizes()[i] as number;
    if (!m.bar || !(v > 0)) return;
    const h = (v / m.max) * barSpan;
    ctx.fillStyle = m.bar;
    ctx.fillRect(
      layout.left + i * layout.colW + (layout.colW - m.bw) / 2,
      layout.barBaseline - h,
      m.bw,
      h,
    );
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
      width - layout.left - RIGHT,
      layout.rowH,
    );
    ctx.globalAlpha = 1;
  }

  /** The dot of column `i` in matrix row `k`, in the current fill. */
  function drawDot(
    ctx: CanvasRenderingContext2D,
    m: Marks,
    i: number,
    k: number,
  ) {
    ctx.beginPath();
    ctx.arc(
      layout.left + (i + 0.5) * layout.colW,
      layout.barBaseline + (k + 0.5) * layout.rowH,
      Math.max(1, m.r),
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }

  /**
   * The dots of column `i`: the empty dots first, then the line that joins
   * the filled dots over them, then the filled dots, as UpSet draws them.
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
    if (!m.bar) return;
    let first = -1;
    let last = -1;
    for (let k = 0; k < nSets; k += 1) {
      if (!row[k]) continue;
      if (first < 0) first = k;
      last = k;
    }
    if (first >= 0 && last > first) {
      const cx = layout.left + (i + 0.5) * layout.colW;
      ctx.strokeStyle = m.bar;
      ctx.lineWidth = Math.max(1.5, m.r * 0.4);
      ctx.beginPath();
      ctx.moveTo(cx, layout.barBaseline + (first + 0.5) * layout.rowH);
      ctx.lineTo(cx, layout.barBaseline + (last + 0.5) * layout.rowH);
      ctx.stroke();
    }
    ctx.fillStyle = m.bar;
    for (let k = 0; k < nSets; k += 1) if (row[k]) drawDot(ctx, m, i, k);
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
    if (!(m.setMax > 0) || !(v > 0)) return null;
    const w = (v / m.setMax) * (layout.setPanelW - 10);
    const y = layout.barBaseline + k * layout.rowH + layout.rowH * 0.2;
    return [layout.setPanelW - w, y, w, layout.rowH * 0.6];
  }

  /** The set-size bar of set `k`, lighter than the intersection bars. */
  function drawSetBar(ctx: CanvasRenderingContext2D, m: Marks, k: number) {
    const rect = setBarRect(m, k);
    if (!m.bar || !rect) return;
    ctx.fillStyle = m.bar;
    ctx.globalAlpha = SET_BAR_ALPHA;
    ctx.fillRect(...rect);
    ctx.globalAlpha = 1;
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
    const room = width - RIGHT;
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
    const yTitle = fit(opts.yLabel, lowest - 2, fontSizes.axisTitle);
    const half = textWidth(yTitle, fontSizes.axisTitle) / 2;
    svg.appendChild(
      rotatedText(
        titleX(fontSizes),
        Math.max(
          2 + half,
          Math.min(layout.top + layout.barH / 2, lowest - half),
        ),
        yTitle,
        theme.muted,
        fontSizes.axisTitle,
      ),
    );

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
      const sizeLabels = setSizeLabels(ss, axis);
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
          width - RIGHT,
          layout.totalY,
          corner,
          theme.muted,
          "end",
          fontSizes.label,
        ),
      );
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
 * The set size labels, printed as the intersection axis prints its ticks
 * (see formatTicks), so one figure never shows a number two ways: in the
 * unit of `axis` when that keeps every size exact with at most three
 * decimals, else in the unit the largest size needs. Each label is exact,
 * fractions included, on the largest power of ten that every size is a
 * multiple of. A missing size reads "NA".
 */
function setSizeLabels(
  sizes: ArrayLike<number>,
  axis: { ticks: number[]; step: number },
): string[] {
  const values = Array.from(sizes, (v) => (typeof v === "number" ? v : NaN));
  const step = exactStep(values);
  let maxAbs = 0;
  for (const v of axis.ticks) maxAbs = Math.max(maxAbs, Math.abs(v));
  const unit = tickUnit(maxAbs, axis.step);
  const scale = unit === "M" ? 1e6 : unit === "k" ? 1e3 : 1;
  if (step > 0 && stepDecimals(step / scale) <= 3) {
    return values.map((v) => groupThousands(formatTick(v, step, { unit })));
  }
  return formatTicks(values, step).map(groupThousands);
}

/**
 * A plain number label with five or more whole digits, with thousands
 * separators: "2520345" reads "2,520,345", as the tooltip and the total
 * print it. A shorter one, such as "5000", stays as the axis prints its
 * ticks, so the two agree. Any other label, "2.5M" or "3e+9", comes back
 * as it is.
 */
export function groupThousands(label: string): string {
  const m = /^-?\d{5,}(\.(\d+))?$/.exec(label);
  if (!m) return label;
  const decimals = m[2]?.length ?? 0;
  return Number(label).toLocaleString(undefined, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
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
