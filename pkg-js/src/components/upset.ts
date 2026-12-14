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
 * axes are an SVG overlay.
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
  canvasColour,
  hideUnreadableColours,
  setCanvasColour,
} from "../core/paint.js";

export interface UpsetOptions extends TitleOptions {
  /**
   * Fraction of the height given to the intersection bars. Values below 0.2
   * or above 0.8 count as 0.2 or 0.8, so neither the bars nor the matrix
   * vanish.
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
  /** Fill for the intersection bars and the filled dots. */
  barColor: string | null;
  /** Fill for dots not in the intersection. */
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
/** The set-name column grows to this many px, or this share of the width. */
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
 */
export function layoutUpset(
  width: number,
  height: number,
  nSets: number,
  nIntersections: number,
  opts: Pick<UpsetOptions, "barFraction" | "showSetSizes">,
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
  // ends 6 px left of the bars. A total wider than the space between them
  // takes a line of its own, and the bars start low enough that the line
  // of the top tick label, centred 6 px under their top, starts 1 px under
  // the line of the total, whose letters reach 0.3 of its size below its
  // baseline.
  if (totalWidth > 0 && width - RIGHT - totalWidth < base.left - 6 + 4) {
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
  opts: Pick<UpsetOptions, "barFraction" | "showSetSizes">,
  nameWidth: number,
  countWidth: number,
  sizes: TextSizes,
  top: number,
): UpsetLayout {
  const bottom = BOTTOM;
  const avail = Math.max(1, height - top - bottom);
  // Clamp the split so neither panel can vanish at extreme aspect ratios.
  const frac = Math.min(0.8, Math.max(0.2, opts.barFraction));
  const barH = avail * frac;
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
  const nameW = Math.min(cap, Math.max(44, Math.ceil(nameWidth * shrink) + 10));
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
  const barFill = () => opts.barColor ?? theme.foreground;
  const emptyFill = () => opts.emptyDotColor ?? theme.grid;

  function textWidth(s: string, size: number): number {
    return measureText(s, size, theme.fontFamily);
  }
  /** `s` cut with an ellipsis to fit `maxW` px at `size`. */
  function fit(s: string, maxW: number, size: number): string {
    return fitText(s, maxW, size, theme.fontFamily);
  }

  // ---- pointer ----
  const lastPointer = { x: 0, y: 0 };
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
      tooltip.hide();
      return;
    }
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
    tooltip.hide();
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
    svg.setAttribute("width", String(width));
    svg.setAttribute("height", String(height));
    const ctx = canvas.getContext("2d");
    if (ctx) ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  }

  function render() {
    const ctx = canvas.getContext("2d");
    if (!ctx || !width || !height) return;
    const s = sizes();
    const names = sets();
    const ssAll = setSizes();
    // The set-size panel takes room only when there are set sizes to show.
    const panelOpts = {
      barFraction: opts.barFraction,
      showSetSizes: opts.showSetSizes && Boolean(ssAll),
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

    // Gridlines first, so the bars are drawn over them. A grid colour that
    // paints nothing, such as "none", draws no line.
    if (setCanvasColour(ctx, "strokeStyle", theme.grid, el)) {
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (const v of axis.ticks) {
        // On a half pixel, so the 1 px line fills one row of pixels.
        const y = Math.round(tickY(v, axis.top)) + 0.5;
        ctx.moveTo(layout.left, y);
        ctx.lineTo(width - RIGHT, y);
      }
      ctx.stroke();
    }
    if (empty) {
      renderOverlay(axis);
      return;
    }

    const max = axis.top;
    const n = layout.shown;
    const bw = Math.max(1, layout.colW * 0.68);
    const mem = membership();
    // The bar colour as the canvas reads it, var() and currentColor
    // included; null when it paints nothing, which leaves the bars, the
    // filled dots, their spines and the set totals out.
    const bar = canvasColour(barFill(), el);

    // Intersection bars. A size below 0 draws no bar.
    if (bar) {
      ctx.fillStyle = bar;
      for (let i = 0; i < n; i += 1) {
        const v = s[i] as number;
        if (!(v > 0)) continue;
        const h = (v / max) * barSpan;
        const x = layout.left + i * layout.colW + (layout.colW - bw) / 2;
        ctx.fillRect(x, layout.barBaseline - h, bw, h);
      }
    }

    // Membership matrix: alternating row bands, then the dots and the spine
    // connecting the filled ones. A grid colour that paints nothing leaves
    // the bands out.
    if (setCanvasColour(ctx, "fillStyle", theme.grid, el)) {
      ctx.globalAlpha = 0.25;
      for (let r = 0; r < names.length; r += 2) {
        ctx.fillRect(
          layout.left,
          layout.barBaseline + r * layout.rowH,
          width - layout.left - RIGHT,
          layout.rowH,
        );
      }
      ctx.globalAlpha = 1;
    }
    const r = Math.min(
      opts.dotRadius,
      layout.colW / 2 - 1,
      layout.rowH / 2 - 1,
    );
    // The colour of the empty dots, read once; null when it paints nothing,
    // so an empty dot is left out and never takes the colour of a filled one.
    const emptyColour = setCanvasColour(ctx, "fillStyle", emptyFill(), el)
      ? ctx.fillStyle
      : null;
    const dot = (cx: number, k: number) => {
      ctx.beginPath();
      ctx.arc(
        cx,
        layout.barBaseline + (k + 0.5) * layout.rowH,
        Math.max(1, r),
        0,
        Math.PI * 2,
      );
      ctx.fill();
    };
    // The empty dots first, then the line that joins the filled dots of a
    // column over them, then the filled dots, as UpSet draws them.
    for (let i = 0; i < n; i += 1) {
      const cx = layout.left + (i + 0.5) * layout.colW;
      const row = membershipRow(mem, i, names.length);
      if (emptyColour !== null) {
        ctx.fillStyle = emptyColour;
        for (let k = 0; k < names.length; k += 1) if (!row[k]) dot(cx, k);
      }
      if (!bar) continue;
      let first = -1;
      let last = -1;
      for (let k = 0; k < names.length; k += 1) {
        if (!row[k]) continue;
        if (first < 0) first = k;
        last = k;
      }
      if (first >= 0 && last > first) {
        ctx.strokeStyle = bar;
        ctx.lineWidth = Math.max(1.5, r * 0.4);
        ctx.beginPath();
        ctx.moveTo(cx, layout.barBaseline + (first + 0.5) * layout.rowH);
        ctx.lineTo(cx, layout.barBaseline + (last + 0.5) * layout.rowH);
        ctx.stroke();
      }
      ctx.fillStyle = bar;
      for (let k = 0; k < names.length; k += 1) if (row[k]) dot(cx, k);
    }

    // Set totals, drawn leftwards from the matrix so they read against it.
    // A size below 0 draws no bar.
    const ss = setSizes();
    if (bar && panelOpts.showSetSizes && ss) {
      const smax = zeroTicks(finiteMax(ss), 4, { integer: true }).top;
      ctx.fillStyle = bar;
      ctx.globalAlpha = 0.55;
      for (let k = 0; k < names.length; k += 1) {
        const v = ss[k] as number;
        if (!(v > 0)) continue;
        const w = (v / smax) * (layout.setPanelW - 10);
        const y = layout.barBaseline + k * layout.rowH + layout.rowH * 0.2;
        ctx.fillRect(layout.setPanelW - w, y, w, layout.rowH * 0.6);
      }
      ctx.globalAlpha = 1;
    }

    renderOverlay(axis);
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
    if (!width || !height) return;
    const names = sets();

    // Bar axis labels, on round steps, each stating its value; the
    // gridlines are on the canvas, under the bars. The zero label sits on
    // the baseline, which is also the top of the first matrix row. Letters
    // reach 0.8 em above a baseline and 0.2 em below it, so when that row is
    // too short to keep the first set name clear of the zero, the zero is
    // left out: the bars start there anyway.
    const label = fontSizes.label;
    const rowText = layout.rowText;
    const zeroClear =
      names.length === 0 ||
      layout.rowH / 2 + midline(rowText) - 0.8 * rowText >=
        midline(label) + 0.2 * label + 1;
    const tickLabels = formatTicks(axis.ticks, axis.step);
    axis.ticks.forEach((v, i) => {
      const y = tickY(v, axis.top);
      if (v === 0 && !zeroClear) return;
      svg.appendChild(
        text(
          layout.left - 6,
          y + midline(fontSizes.label),
          tickLabels[i] ?? "",
          theme.muted,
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
      svg.appendChild(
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
        svg.appendChild(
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
        svg.appendChild(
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
      // A new padding changes the plot box.
      doResize(outerW, outerH);
    },
    resize(w, h) {
      doResize(w, h);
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
