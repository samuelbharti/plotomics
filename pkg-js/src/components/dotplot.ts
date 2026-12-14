/**
 * Dotplot: the marker gene grid. Features run down the rows and groups across
 * the columns. Each cell is a dot whose size is the fraction of the group
 * expressing the gene and whose colour is the expression level.
 *
 * The two channels answer different questions. Colour alone cannot separate
 * "high in a few cells" from "moderate in all of them", and that difference
 * usually decides whether a gene is a marker. It is the standard scanpy and
 * Seurat figure, and readers understand it without explanation.
 *
 * Dot area, not radius, is proportional to the percentage. A radius scaled
 * linearly would put four times the ink on a doubled percentage: the classic
 * way a dot plot overstates its strongest cells.
 *
 * Dots, and the gridlines under them, are drawn on a canvas. Labels and both
 * legends are an SVG overlay. The component does not order anything: the order
 * of rows and columns comes from the caller. Sorting genes by the group they
 * mark best is an analysis decision, and two renderers that broke ties
 * differently would draw two different figures.
 *
 * ## Data
 * - `columns.gene`     `string[]`  row key per dot (required); a missing
 *   name (null) reads "NA"
 * - `columns.cluster`  `string[]`  column key per dot (required); a missing
 *   name (null) reads "NA"
 * - `columns.pct`      `number[]`  percent expressing, 0-100 (dot size)
 * - `columns.value`    `number[]`  expression level (dot colour)
 * - `meta.genes`      `string[]`  row order; defaults to order of appearance
 * - `meta.clusters`   `string[]`  column order; defaults to order of appearance
 * - `meta.valueLabel` `string`    colourbar title; "mean expression" by default
 * - `meta.sizeLabel`  `string`    size-legend title
 */
import {
  type PlotomicsData,
  type PlotomicsFactory,
  type PlotomicsInstance,
  type PlotomicsTheme,
  type RampName,
  type TextSizes,
  ramp,
  colorDomain,
  isDivergingRamp,
  formatValue,
  resolveTheme,
  defaultTheme,
  textSizes,
  textWidth,
  createTooltip,
  createPlotBox,
  type Tooltip,
  measure,
  releaseContainer,
  dpr,
  serializeSVG,
  padSVG,
  compositePNG,
  isFlatRange,
  axisStyle,
  fitText,
  type LegendPosition,
  type RampLegendBox,
  layoutRampLegend,
  drawRampLegend,
  linearRampTicks,
} from "../core/index.js";
import { type TitleOptions, withTitles } from "../core/titles.js";
import { guardDestroy, uniqueId } from "../core/dom.js";
import {
  canvasColour,
  hideUnreadableColours,
  setCanvasColour,
} from "../core/paint.js";

export interface DotplotOptions extends TitleOptions {
  /**
   * Ramp for the expression channel. A diverging ramp, "rdbu" or
   * "ltcdiv", puts its middle colour on 0.
   */
  colormap: RampName;
  /** Radius in pixels of the largest dot, at `sizeMax` percent. */
  maxRadius: number;
  /**
   * The percentage drawn as the largest dot, 100 by default. A higher one
   * draws at the same size. Give several plots the same value to compare
   * their dots by size.
   */
  sizeMax: number;
  /** Draw faint gridlines through the dot centres. */
  showGrid: boolean;
  /** Draw the colourbar and the size legend. */
  showLegend: boolean;
  /**
   * Where the colour bar and the size legend go: "right" (the default), one
   * under the other right of the grid; "top" or "bottom", side by side in a
   * band above the grid or under its column labels; or "none", as
   * `showLegend: false`. A band takes at most 30% of the height.
   */
  legendPosition: LegendPosition;
  /**
   * Explicit `[min, max]` for the colour channel; `null` uses the data range.
   * With a diverging ramp the range taken from the data is symmetric about
   * 0, and an end given alone (the other not finite) is mirrored about 0.
   */
  valueDomain: [number, number] | null;
  theme: Partial<PlotomicsTheme>;
}

export const defaultDotplotOptions: DotplotOptions = {
  colormap: "viridis",
  maxRadius: 9,
  sizeMax: 100,
  showGrid: true,
  showLegend: true,
  legendPosition: "right",
  valueDomain: null,
  theme: {},
};

const SVG_NS = "http://www.w3.org/2000/svg";
/** Gap between the grid and the legends. */
const LEGEND_GAP = 18;
/**
 * Right gutter for the legends: it may always grow to this width, and has it
 * when the legends were not measured.
 */
const LEGEND_RIGHT = 104;
/** Gap between the colour bar and the size legend. */
const KEY_GAP = 14;
/** Gap between the colour bar and the size legend in a band. */
const BAND_GAP = 20;
/** Gap between a band and the grid or its labels. */
const BAND_EDGE = 8;
/** The largest share of the height that a legend band takes. */
const MAX_BAND_SHARE = 0.3;
/** Bounds of the left gutter; the upper one is for the default text size. */
const MIN_LEFT = 52;
const MAX_LEFT = 177;
/** The largest share of the widget's width or height that a gutter takes. */
const MAX_GUTTER_SHARE = 0.35;
/**
 * The largest share of the width a legend at the right takes, a little
 * more than a gutter, so a small plot keeps the legend titles whole.
 */
const MAX_LEGEND_SHARE = 0.4;
const DEFAULT_SIZES = textSizes(defaultTheme);

/** A text of the size legend, at its baseline, in px from the legend's corner. */
interface KeyText {
  text: string;
  x: number;
  y: number;
}

/** The size legend laid out: its title and its dots. */
interface SizeKey {
  width: number;
  height: number;
  title: KeyText | null;
  /** Each dot, `r` null for the open ring of a dot with no value. */
  dots: { cx: number; cy: number; r: number | null; label: KeyText }[];
}

/** The legends as fitLayout placed them, each at its top left corner. */
interface LegendPlan {
  bar: RampLegendBox;
  barAt: [number, number];
  key: SizeKey;
  keyAt: [number, number];
}

// ---------------------------------------------------------------------------
// Pure helpers (unit-tested without a GPU; see test/dotplot.test.ts)
// ---------------------------------------------------------------------------

export interface DotplotLayout {
  left: number;
  top: number;
  cellW: number;
  cellH: number;
  plotW: number;
  plotH: number;
  /** Room reserved for the rotated column labels under the grid. */
  bottom: number;
}

/** Widths in px of the text that sets the gutters of {@link layoutDotplot}. */
export interface DotplotText {
  /** Text sizes of the plot; the default theme's when absent. */
  sizes?: TextSizes;
  /** The longest row label. */
  rowLabel?: number;
  /** The longest column label. */
  colLabel?: number;
  /** The widest line of the two legends. */
  legend?: number;
  /** Height of a legend band above the grid, and below its labels. */
  band?: { top: number; bottom: number };
}

/**
 * Frame the grid. The left gutter takes the longest row label, the bottom
 * gutter the longest column label turned 45 degrees, and the right gutter
 * the legends, all measured at the theme's text size, so the labels are not
 * clipped. A gutter takes at most a share of the widget; the plot cuts a
 * longer label to fit.
 */
export function layoutDotplot(
  width: number,
  height: number,
  nGenes: number,
  nClusters: number,
  opts: Pick<DotplotOptions, "showLegend">,
  text: DotplotText = {},
): DotplotLayout {
  const size = (text.sizes ?? DEFAULT_SIZES).label;
  // Eight characters of a label, for a width that was not measured.
  const guess = 8 * 0.58 * size;
  const right = opts.showLegend
    ? Math.min(
        LEGEND_GAP + (text.legend ?? LEGEND_RIGHT - LEGEND_GAP - 8) + 8,
        Math.max(LEGEND_RIGHT, Math.floor(width * MAX_LEGEND_SHARE)),
      )
    : 20;
  // Room above the first row for the top of its label when rows are tight,
  // under a legend band.
  const band = text.band ?? { top: 0, bottom: 0 };
  const top = Math.max(12, Math.ceil(0.8 * size)) + Math.max(0, band.top);
  const colLabel = text.colLabel ?? guess;
  const bottom = Math.min(
    Math.ceil((colLabel + 0.3 * size) * Math.SQRT1_2) + 12,
    Math.floor(height * MAX_GUTTER_SHARE),
  );
  const maxLeft = Math.min(
    (MAX_LEFT * size) / DEFAULT_SIZES.label,
    Math.floor(width * MAX_GUTTER_SHARE),
  );
  let left = Math.min(
    Math.max(MIN_LEFT, (text.rowLabel ?? guess) + 12),
    Math.max(MIN_LEFT, maxLeft),
  );
  // The first column label runs down and to the left of its column; widen
  // the gutter until that label stays inside the widget.
  if (nClusters > 0) {
    const reach =
      (Math.min(colLabel, colLabelRoom(bottom, size)) + 1.1 * size) *
        Math.SQRT1_2 +
      2;
    const half = 1 / (2 * nClusters);
    left = Math.max(left, (reach - (width - right) * half) / (1 - half));
  }
  const plotW = Math.max(1, width - left - right);
  const plotH = Math.max(1, height - top - bottom - Math.max(0, band.bottom));
  return {
    left,
    top,
    cellW: nClusters > 0 ? plotW / nClusters : plotW,
    cellH: nGenes > 0 ? plotH / nGenes : plotH,
    plotW,
    plotH,
    bottom,
  };
}

/**
 * Length in px a column label may take, turned 45 degrees under the grid in
 * a gutter `bottom` px tall, at `size` px.
 */
function colLabelRoom(bottom: number, size: number): number {
  return Math.max(0, (bottom - 12) * Math.SQRT2 - 0.3 * size);
}

/** The smallest radius in px of a dot at 100%, however small its cell. */
const MIN_DOT_RADIUS = 1;

/**
 * The radius in px of a dot at 100%: `maxRadius`, made smaller so that dots
 * in neighbouring cells do not overlap, but never below
 * `MIN_DOT_RADIUS`, so a plot with many genes or groups still draws
 * its dots. Never below 0.
 */
export function dotMaxRadius(
  maxRadius: number,
  cellW: number,
  cellH: number,
): number {
  const room = Math.min(cellW / 2 - 1, cellH / 2 - 1);
  return Math.max(0, Math.min(maxRadius, Math.max(MIN_DOT_RADIUS, room)));
}

/**
 * Radius for a percentage, area-proportional, with `sizeMax` percent (100
 * unless given) and more at `maxRadius`.
 *
 * `sqrt` is not cosmetic: readers compare dots by the ink they see, which is
 * area. A linear radius would make a 50 percent dot look a quarter of a 100
 * percent one, not half.
 */
export function dotRadius(
  pct: number,
  maxRadius: number,
  sizeMax = 100,
): number {
  // Number.isFinite, since R sends NA as null and isFinite(null) is true.
  if (!Number.isFinite(pct) || pct <= 0) return 0;
  const top = Number.isFinite(sizeMax) && sizeMax > 0 ? sizeMax : 100;
  return maxRadius * Math.sqrt(Math.min(top, pct) / top);
}

/** A row or column name as the plot writes it: "NA" when it is missing. */
export function nameText(name: unknown): string {
  return name == null ? "NA" : String(name);
}

/**
 * Min/max of the finite values of a column, falling back to `[0, 1]` for
 * empty input. Flat input, including values that differ only in their last
 * digits (0.3 and 0.1 + 0.2), widens to `[min, min + 1]`. A missing value
 * (null from R, NaN from Python) is skipped.
 */
export function valueExtent(col: ArrayLike<number>): [number, number] {
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < col.length; i += 1) {
    const v = col[i] as number;
    if (!Number.isFinite(v)) continue;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  if (!isFinite(min) || !isFinite(max)) return [0, 1];
  if (isFlatRange(min, max)) return [min, min + 1];
  return [min, max];
}

/** Distinct values in first-appearance order; used when meta omits an order. */
export function uniqueInOrder(col: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const v of col) {
    if (seen.has(v)) continue;
    seen.add(v);
    out.push(v);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

const createUntitled: PlotomicsFactory<DotplotOptions> = (el, initial) => {
  let opts: DotplotOptions = mergeOptions(
    defaultDotplotOptions,
    initial.options,
  );
  let theme = resolveTheme(opts.theme);
  let sizes = textSizes(theme);
  let data: PlotomicsData = initial.data ?? { columns: {} };

  let width = 0;
  let height = 0;
  let layout = layoutDotplot(0, 0, 0, 0, opts, { sizes });
  // The legends as fitLayout placed them; null when there are none.
  let legend: LegendPlan | null = null;
  const gradId = uniqueId("plotomics-dotplot-cb");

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
  const geneCol = () => (data.columns.gene as string[]) ?? [];
  const clusterCol = () => (data.columns.cluster as string[]) ?? [];
  const pctCol = () => (data.columns.pct as ArrayLike<number>) ?? [];
  const valueCol = () => (data.columns.value as ArrayLike<number>) ?? [];
  function genes(): string[] {
    const given = data.meta?.genes as string[] | undefined;
    return given && given.length ? given : uniqueInOrder(geneCol());
  }
  function clusters(): string[] {
    const given = data.meta?.clusters as string[] | undefined;
    return given && given.length ? given : uniqueInOrder(clusterCol());
  }
  function domain(): [number, number] {
    const given = opts.valueDomain;
    // A diverging ramp puts its middle colour on 0: the range taken from
    // the data is symmetric about it, and a lone end is mirrored.
    if (isDivergingRamp(opts.colormap)) {
      const end = (v: number | undefined) =>
        typeof v === "number" && Number.isFinite(v) ? v : null;
      return colorDomain(valueCol(), {
        vmin: end(given?.[0]),
        vmax: end(given?.[1]),
        diverging: true,
      });
    }
    // A non-finite end of a given domain (null from R's NA or Inf) falls
    // back to the data's own end, so the colour bar always has numbers.
    const auto = valueExtent(valueCol());
    if (!given) return auto;
    const lo = Number.isFinite(given[0]) ? given[0] : auto[0];
    const hi = Number.isFinite(given[1]) ? given[1] : auto[1];
    return [lo, hi];
  }
  // The same default as the R and Python wrappers send.
  const valueTitle = () =>
    (data.meta?.valueLabel as string) ?? "mean expression";
  const sizeTitle = () => (data.meta?.sizeLabel as string) ?? "% expressing";
  /** Whether a drawn dot has no value, so the legend keys the open ring. */
  function anyMissing(): boolean {
    const val = valueCol();
    const pct = pctCol();
    for (let i = 0; i < val.length; i += 1) {
      if (
        !Number.isFinite(val[i] as number) &&
        dotRadius(pct[i] as number, 1) > 0
      ) {
        return true;
      }
    }
    return false;
  }

  // ---- text ----
  const tw = (s: string, size: number) => textWidth(s, size, theme.fontFamily);
  /** `s` cut with an ellipsis to fit `maxW` px at `size` px. */
  function fit(s: string, maxW: number, size: number): string {
    if (tw(s, size) <= maxW) return s;
    let lo = 0;
    let hi = s.length;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (tw(`${s.slice(0, mid)}\u2026`, size) <= maxW) lo = mid;
      else hi = mid - 1;
    }
    return lo > 0 ? `${s.slice(0, lo)}\u2026` : "";
  }
  /** The percentage drawn as the largest dot. */
  const sizeTop = () =>
    Number.isFinite(opts.sizeMax) && opts.sizeMax > 0 ? opts.sizeMax : 100;
  /** The size legend's percentages: the largest dot, a half and a quarter. */
  const sizeSteps = () => [1, 0.5, 0.25].map((f) => sizeTop() * f);
  /**
   * Where the legends go: "none" with `showLegend` off, and "right" for a
   * position it does not know.
   */
  function legendPosition(): LegendPosition {
    if (!opts.showLegend) return "none";
    const p = opts.legendPosition;
    return p === "top" || p === "bottom" || p === "none" ? p : "right";
  }
  /** The colour bar, in a room `maxWidth` x `maxHeight` px. */
  function colorbar(
    position: LegendPosition,
    maxWidth: number,
    maxHeight: number,
    length?: number,
  ): RampLegendBox {
    const [lo, hi] = domain();
    return layoutRampLegend({
      position,
      color: ramp(opts.colormap),
      ticks: linearRampTicks(lo, hi),
      title: valueTitle(),
      maxWidth,
      maxHeight,
      length,
      theme,
    });
  }
  /**
   * The size legend: its title, a dot for each of `sizeSteps` and an open
   * ring for a dot with no value, when there is one. Upright, one entry
   * under the other below the title; flat, the title and its colon, then
   * the entries on its line. An entry with no room is left out, and a
   * legend with no room for one entry is empty: 0 x 0.
   */
  function sizeKey(
    flat: boolean,
    maxWidth: number,
    maxHeight: number,
    maxR: number,
  ): SizeKey {
    const size = sizes.label;
    const asc = Math.ceil(1.08 * size);
    const desc = Math.ceil(0.26 * size);
    const swatchR = Math.max(4, maxR);
    const entries: { p: number | null; text: string }[] = sizeSteps().map(
      (p) => ({ p, text: `${formatValue(p)}%` }),
    );
    if (anyMissing()) entries.push({ p: null, text: "no value" });
    const empty: SizeKey = { width: 0, height: 0, title: null, dots: [] };
    const out: SizeKey = { width: 0, height: 0, title: null, dots: [] };
    if (flat) {
      const rowH = Math.max(2 * swatchR, asc + desc);
      if (rowH > maxHeight) return empty;
      const cy = rowH / 2;
      const titleText = fitText(
        `${sizeTitle()}:`,
        maxWidth,
        size,
        theme.fontFamily,
        "600",
      );
      let x = 0;
      if (titleText) {
        out.title = { text: titleText, x: 0, y: cy + 0.35 * size };
        x = tw600(titleText) + 10;
      }
      for (const e of entries) {
        const w = 2 * swatchR + 4 + tw(e.text, size);
        if (x + w > maxWidth) break;
        out.dots.push({
          cx: x + swatchR,
          cy,
          r: e.p === null ? null : dotRadius(e.p, maxR, sizeTop()),
          label: { text: e.text, x: x + 2 * swatchR + 4, y: cy + 0.35 * size },
        });
        out.width = x + w;
        x += w + 12;
      }
      out.height = rowH;
      return out.dots.length ? out : empty;
    }
    const titleText = fitText(
      sizeTitle(),
      maxWidth,
      size,
      theme.fontFamily,
      "600",
    );
    let y = 0;
    if (titleText) {
      out.title = { text: titleText, x: 0, y: asc };
      out.width = tw600(titleText);
      y = asc + desc + 4;
    }
    const step = Math.max(2 * swatchR + 6, 1.5 * size);
    let cy = y + Math.max(swatchR, 0.6 * size);
    const labelX = 2 * swatchR + 8;
    for (const e of entries) {
      const bottom = cy + Math.max(swatchR, 0.65 * size);
      if (bottom > maxHeight) break;
      const text = fit(e.text, maxWidth - labelX, size);
      out.dots.push({
        cx: swatchR,
        cy,
        r: e.p === null ? null : dotRadius(e.p, maxR, sizeTop()),
        label: { text, x: labelX, y: cy + 0.35 * size },
      });
      out.width = Math.max(out.width, labelX + tw(text, size));
      out.height = bottom;
      cy += step;
    }
    return out.dots.length ? out : empty;
  }
  /** Width of semibold text at the label size. */
  const tw600 = (s: string) =>
    textWidth(s, sizes.label, theme.fontFamily, "600");
  // ---- pointer ----
  const lastPointer = { x: 0, y: 0 };
  function cellAt(mx: number, my: number): number {
    const g = genes();
    const c = clusters();
    const col = Math.floor((mx - layout.left) / layout.cellW);
    const row = Math.floor((my - layout.top) / layout.cellH);
    if (col < 0 || col >= c.length || row < 0 || row >= g.length) return -1;
    // The data is long-form, so find the dot; the rows are not a dense grid
    // in a known order.
    const gc = geneCol();
    const cc = clusterCol();
    const wantG = g[row];
    const wantC = c[col];
    for (let i = 0; i < gc.length; i += 1) {
      if (gc[i] === wantG && cc[i] === wantC) return i;
    }
    return -1;
  }
  function onMove(e: MouseEvent) {
    lastPointer.x = e.clientX;
    lastPointer.y = e.clientY;
    const p = plot.pointer(e.clientX, e.clientY);
    const i = cellAt(p.x, p.y);
    if (i < 0) {
      tooltip.hide();
      return;
    }
    const valueLabel = valueTitle();
    const pct = pctCol()[i] as number;
    const value = valueCol()[i] as number;
    // A missing gene or group name (null from R and Python) reads "NA", as
    // the axes do.
    tooltip.show(
      `<b>${esc(nameText(geneCol()[i]))}</b> in ${esc(nameText(clusterCol()[i]))}<br/>` +
        `${Number.isFinite(pct) ? `${pct.toFixed(1)}%` : "NA"} expressing<br/>` +
        `${esc(valueLabel)} ${formatValue(value)}`,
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
    fitLayout();
    paintMarks(ctx);
    renderOverlay();
  }

  /**
   * Lay out the grid for the labels and the legends at the widget's size,
   * with the legends where `legendPosition` puts them.
   */
  function fitLayout() {
    const g = genes();
    const c = clusters();
    const longest = (labels: string[]) =>
      labels.reduce((m, s) => Math.max(m, tw(nameText(s), sizes.label)), 0);
    const labels = { sizes, rowLabel: longest(g), colLabel: longest(c) };
    const position = legendPosition();
    const grid = (right: boolean, more: DotplotText = {}) =>
      layoutDotplot(
        width,
        height,
        g.length,
        c.length,
        { showLegend: right },
        {
          ...labels,
          ...more,
        },
      );
    const maxR = () => dotMaxRadius(opts.maxRadius, layout.cellW, layout.cellH);
    legend = null;
    if (position === "none") {
      layout = grid(false);
      return;
    }
    if (position === "right") {
      // The bar's length and the room under it do not depend on the right
      // gutter, so they are read off a layout made without it.
      layout = grid(true);
      const room =
        Math.max(LEGEND_RIGHT, Math.floor(width * MAX_LEGEND_SHARE)) -
        LEGEND_GAP -
        8;
      const maxH = height - 2 - layout.top;
      const bar = colorbar(
        "right",
        room,
        maxH,
        Math.min(120, Math.max(24, 0.4 * layout.plotH)),
      );
      const keyY = bar.height ? bar.height + KEY_GAP : 0;
      let key = sizeKey(false, room, maxH - keyY, maxR());
      layout = grid(true, { legend: Math.max(bar.width, key.width) });
      // The dots of the key take the radius of the grid's dots.
      key = sizeKey(false, room, maxH - keyY, maxR());
      const lx = layout.left + layout.plotW + LEGEND_GAP;
      legend = {
        bar,
        barAt: [lx, layout.top],
        key,
        keyAt: [lx, layout.top + keyY],
      };
      return;
    }
    // A band: the colour bar, and the size legend after it on its line, or
    // on a line of its own when the first has no room left for all of it.
    layout = grid(false);
    const maxW = Math.max(0, width - layout.left - 20);
    const maxH = Math.floor(height * MAX_BAND_SHARE) - BAND_EDGE;
    const bar = colorbar(position, maxW, maxH);
    const plan = (r: number) => {
      const after = bar.width ? bar.width + BAND_GAP : 0;
      const whole = sizeKey(true, Number.POSITIVE_INFINITY, maxH, r).width;
      let key = sizeKey(
        true,
        after + whole <= maxW ? maxW - after : 0,
        maxH,
        r,
      );
      // The key's line through the middle of the bar.
      const mid = bar.height ? bar.bar.y + bar.bar.height / 2 : key.height / 2;
      let barY = Math.max(0, key.height / 2 - mid);
      let keyAt: [number, number] = [after, Math.max(0, mid - key.height / 2)];
      if (!key.width && bar.width) {
        barY = 0;
        key = sizeKey(true, maxW, maxH - bar.height - 6, r);
        keyAt = [0, bar.height + 6];
      }
      const h = Math.max(
        bar.height ? barY + bar.height : 0,
        key.height ? keyAt[1] + key.height : 0,
      );
      return { key, keyAt, barY, h };
    };
    let band = plan(maxR());
    if (!band.h) return;
    layout = grid(false, {
      band: {
        top: position === "top" ? band.h + BAND_EDGE : 0,
        bottom: position === "bottom" ? band.h + BAND_EDGE : 0,
      },
    });
    band = plan(maxR());
    const y0 = position === "top" ? 0 : height - band.h;
    legend = {
      bar,
      barAt: [layout.left, y0 + band.barY],
      key: band.key,
      keyAt: [layout.left + band.keyAt[0], y0 + band.keyAt[1]],
    };
  }

  /**
   * Paint the background, the gridlines and the dots on `ctx`, in CSS px of
   * the plot box; the context's transform sets the pixels per px, so the
   * PNG export draws the dots at its own scale.
   */
  function paintMarks(ctx: CanvasRenderingContext2D) {
    const g = genes();
    const c = clusters();
    ctx.clearRect(0, 0, width, height);
    if (setCanvasColour(ctx, "fillStyle", theme.background, el)) {
      ctx.fillRect(0, 0, width, height);
    }
    if (!g.length || !c.length) return;

    // Gridlines first, so the dots are drawn over them, in the axis look's
    // grid colour, width and opacity. A grid colour that paints nothing,
    // such as "none", draws no line.
    const ax = axisStyle(theme);
    if (
      opts.showGrid &&
      setCanvasColour(ctx, "strokeStyle", ax.gridColor, el)
    ) {
      ctx.lineWidth = ax.gridWidth;
      ctx.globalAlpha = ax.gridOpacity;
      ctx.beginPath();
      for (let r = 0; r < g.length; r += 1) {
        // On a half pixel, so the 1 px line fills one row of pixels.
        const y = Math.round(layout.top + (r + 0.5) * layout.cellH) + 0.5;
        ctx.moveTo(layout.left, y);
        ctx.lineTo(layout.left + layout.plotW, y);
      }
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    const [lo, hi] = domain();
    const paint = ramp(opts.colormap);
    const gc = geneCol();
    const cc = clusterCol();
    const pct = pctCol();
    const val = valueCol();
    const gIndex = new Map(g.map((v, i) => [v, i]));
    const cIndex = new Map(c.map((v, i) => [v, i]));
    // Cap the radius so dots do not overlap, down to a 1 px floor.
    const maxR = dotMaxRadius(opts.maxRadius, layout.cellW, layout.cellH);
    const top = sizeTop();
    // The ring of a dot with no value, as the canvas reads the colour;
    // null when it paints nothing, which leaves the ring out.
    const ring = canvasColour(theme.muted, el);

    for (let i = 0; i < gc.length; i += 1) {
      const row = gIndex.get(gc[i] as string);
      const col = cIndex.get(cc[i] as string);
      if (row === undefined || col === undefined) continue;
      const r = dotRadius(pct[i] as number, maxR, top);
      if (r <= 0) continue;
      const v = val[i] as number;
      ctx.beginPath();
      ctx.arc(
        layout.left + (col + 0.5) * layout.cellW,
        layout.top + (row + 0.5) * layout.cellH,
        r,
        0,
        Math.PI * 2,
      );
      if (!Number.isFinite(v)) {
        // No value to colour by: an open ring keeps the size readable
        // without claiming the lowest colour.
        if (ring) {
          ctx.strokeStyle = ring;
          ctx.lineWidth = 1;
          ctx.stroke();
        }
        continue;
      }
      // A reversed domain (hi below lo) runs the ramp the other way, and a
      // flat one gives the middle of the ramp.
      const t = isFlatRange(lo, hi) ? 0.5 : (v - lo) / (hi - lo);
      ctx.fillStyle = paint(Math.max(0, Math.min(1, t)));
      ctx.fill();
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
    if (!width || !height) return;
    const g = genes();
    const c = clusters();

    // Row labels, thinned when the rows are tighter than the type, and cut
    // to the gutter. A missing name reads "NA".
    const { label } = sizes;
    const rowStep = Math.max(1, Math.ceil(label / layout.cellH));
    for (let r = 0; r < g.length; r += rowStep) {
      svg.appendChild(
        text(
          layout.left - 7,
          layout.top + (r + 0.5) * layout.cellH + 0.35 * label,
          fit(nameText(g[r]), layout.left - 9, label),
          theme.foreground,
          "end",
          label,
        ),
      );
    }

    // Column labels, rotated: group names are long and would collide flat.
    // Turned 45 degrees, the lines of two neighbours are cellW / sqrt(2)
    // from each other; when that is less than the label size, only every
    // k-th label is drawn.
    const colRoom = colLabelRoom(layout.bottom, label);
    const colStep = Math.max(
      1,
      Math.ceil(label / (layout.cellW * Math.SQRT1_2) - 1e-9),
    );
    for (let k = 0; k < c.length; k += colStep) {
      const x = layout.left + (k + 0.5) * layout.cellW;
      const y = layout.top + layout.plotH + 8;
      const t = text(
        x,
        y,
        fit(nameText(c[k]), colRoom, label),
        theme.foreground,
        "end",
        label,
      );
      t.setAttribute("transform", `rotate(-45 ${x} ${y})`);
      svg.appendChild(t);
    }

    if (!legend) return;
    const { bar, key } = legend;
    if (bar.width && bar.height) {
      drawRampLegend(svg, bar, {
        x: legend.barAt[0],
        y: legend.barAt[1],
        id: gradId,
      });
    }
    if (key.width && key.height) drawSizeKey(key, ...legend.keyAt);
  }

  /**
   * Draw the size legend with its top left corner at `x`, `y`: the title in
   * semibold muted text, as the colour bar's, and the dots and their labels
   * in the muted colour. Its radii come from dotRadius, so the dots are on
   * the scale the grid's dots use.
   */
  function drawSizeKey(key: SizeKey, x: number, y: number) {
    const g = document.createElementNS(SVG_NS, "g");
    g.setAttribute("transform", `translate(${x} ${y})`);
    const size = sizes.label;
    if (key.title) {
      const t = text(
        key.title.x,
        key.title.y,
        key.title.text,
        theme.muted,
        "start",
        size,
      );
      t.setAttribute("font-weight", "600");
      g.appendChild(t);
    }
    for (const d of key.dots) {
      const circ = document.createElementNS(SVG_NS, "circle");
      circ.setAttribute("cx", String(d.cx));
      circ.setAttribute("cy", String(d.cy));
      if (d.r === null) {
        // An open ring marks a dot with no value.
        circ.setAttribute("r", "4");
        circ.setAttribute("fill", "none");
        circ.setAttribute("stroke", theme.muted);
      } else {
        circ.setAttribute("r", String(Math.max(0, d.r)));
        circ.setAttribute("fill", theme.muted);
      }
      g.appendChild(circ);
      g.appendChild(
        text(d.label.x, d.label.y, d.label.text, theme.muted, "start", size),
      );
    }
    svg.appendChild(g);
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

  function doResize(w: number, h: number) {
    fitBox(w, h);
    layoutCanvas();
    render();
  }

  {
    const m = measure(el);
    doResize(m.width, m.height);
  }

  const instance: PlotomicsInstance<DotplotOptions> = {
    setData(next) {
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
      // The dots painted again at the image's own pixels, so their edges
      // stay smooth at any scale, with the axes, labels and legend over
      // them.
      const k = dpr() * scale;
      const marks = document.createElement("canvas");
      marks.width = Math.max(1, Math.round(width * k));
      marks.height = Math.max(1, Math.round(height * k));
      const mctx = marks.getContext("2d");
      if (mctx && width && height) {
        mctx.setTransform(k, 0, 0, k, 0, 0);
        paintMarks(mctx);
      }
      return compositePNG({
        width,
        height,
        scale,
        padding: plot.padding,
        background: theme.background,
        element: el,
        layers: [
          { canvas: mctx && width ? marks : canvas, x: 0, y: 0, width, height },
        ],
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
export const createDotplot = withTitles(createUntitled);

// ---- small utilities ----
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
  base: DotplotOptions,
  next?: Partial<DotplotOptions>,
): DotplotOptions {
  if (!next) return { ...base };
  return { ...base, ...next, theme: { ...base.theme, ...(next.theme ?? {}) } };
}
