/**
 * KM: a Kaplan-Meier survival plot with a number-at-risk table.
 *
 * The plot follows the convention of clinical work, which is fixed: a
 * right-continuous step function per stratum, censoring marked with ticks, and
 * a number-at-risk table under the axis on the same time grid. A survival curve
 * without the risk table hides how much of the tail rests on a handful of
 * patients, and the tail is where readers over-interpret it.
 *
 * The component draws and does not estimate. Survival probabilities, confidence
 * bands, censoring times, at-risk counts and the log-rank p all arrive
 * computed. The split is deliberate. Estimation belongs where the data is, and
 * a host that also renders the same figure on the server (with R's `survival`
 * package, say) has to be able to hand both renderers one set of numbers, so
 * the two cannot disagree about where a curve steps.
 *
 * Curves, the confidence band and the gridlines under them are drawn on a
 * canvas. Axes, the risk table and the legend are an SVG overlay.
 *
 * ## Data
 * - `columns.time`   `number[]`  step time (required, ascending within a group)
 * - `columns.surv`   `number[]`  survival probability in [0, 1] (required)
 * - `columns.lower`  `number[]`  lower confidence limit; omit to skip the band
 * - `columns.upper`  `number[]`  upper confidence limit
 * - `columns.group`  `string[]`  stratum per point; omit for a single curve
 * - `columns.risk`   `number[]`  number at risk just before each step time,
 *   for the tooltip; omit to leave it out
 * - `meta.groups`       `string[]`  stratum order; defaults to order of appearance
 * - `meta.groupColors`  `string[]`  one colour per stratum
 * - `meta.censorTime`   `number[]`  censoring tick times
 * - `meta.censorSurv`   `number[]`  survival value at each tick
 * - `meta.censorGroup`  `string[]`  stratum per tick
 * - `meta.riskTimes`    `number[]`  time grid for the at-risk table
 * - `meta.riskCounts`   `number[]`  groups x riskTimes, row-major
 * - `meta.pLabel`       `string`    e.g. "log-rank p = 0.02", drawn in a corner
 *   of the curve panel (see `pLabelPosition`)
 *
 * A row whose time or survival is missing (null or NaN) or infinite is left
 * out, so the step before it runs on to the next row. A stratum whose first
 * row comes after time 0 starts at 100% at time 0, with its band at 100%
 * there, as a Kaplan-Meier curve does. A missing risk count (null or NaN)
 * reads "NA" in the table.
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
  defaultTheme,
  type TextSizes,
  textSizes,
  textWidth,
  fitText,
  categoricalColors,
  type LegendPosition,
  type LegendSpec,
  type LegendHandle,
  layoutLegend,
  drawLegend,
  createEmphasis,
  fromLegend,
  FADED_OPACITY,
  axisStyle,
} from "../core/index.js";
import { type TitleOptions, titleGaps, withTitles } from "../core/titles.js";
import { placeAxisTitle } from "../core/axis.js";
import { guardDestroy } from "../core/dom.js";
import {
  canvasColours,
  hideUnreadableColours,
  setCanvasColour,
} from "../core/paint.js";

export interface KmOptions extends TitleOptions {
  /** Shade the pointwise confidence band when `lower`/`upper` are present. */
  showCI: boolean;
  /** Mark censoring times with a tick on the curve. */
  showCensors: boolean;
  /**
   * Draw the number-at-risk table under the axis. The table has priority over
   * the legend: in a short plot the legend gives up its rows first. A plot too
   * short for a row per stratum under the panel leaves the table out.
   */
  showRiskTable: boolean;
  /**
   * Draw the stratum legend, where `legendPosition` puts it. It takes the
   * room the risk table and the curves leave it: the strata past the rows
   * that fit are counted in a "+N more" entry, and a plot with no room for
   * one entry draws no legend. Hovering an entry, or a curve, fades the
   * other strata; a click pins it, and a second click, or a click on empty
   * space, clears it.
   */
  showLegend: boolean;
  /**
   * Where the legend goes: "top" (the default), a band above the panel;
   * "bottom", under the risk table; "right", a column right of the panel;
   * or "none". A legend above or below takes at most a fifth of the height
   * and leaves the panel two thirds of the height it has without one; one
   * at the right takes at most 30% of the width.
   */
  legendPosition: LegendPosition;
  /**
   * Start the y axis at zero (the honest default), not at the lowest point of
   * the lowest curve. A zoomed y axis exaggerates the separation of the curves,
   * so the plot never makes that choice by itself: set this to false to start
   * at the lowest point.
   */
  yFromZero: boolean;
  /** Curve stroke width in pixels. */
  lineWidth: number;
  /**
   * The time axis title. The tooltip names the time with it, as in
   * "months: 12".
   */
  xLabel: string;
  yLabel: string;
  /**
   * A title for the stratum legend, in semibold, such as the name of the
   * variable the strata come from: before the first entry, with a colon,
   * in a legend above or below the plot, and above the entries in one at
   * the right. Empty, the default, draws none.
   */
  legendTitle: string;
  /**
   * Where the text of `meta.pLabel` goes in the curve panel. "auto" (the
   * default) takes the corner that the curves, their bands and their
   * censoring ticks cross least: the top right
   * when the curves fall to 0%, the bottom left when they stay high.
   * "top-left", "top-right", "bottom-left" or "bottom-right" fix it in
   * that corner. Any other value reads as "auto".
   */
  pLabelPosition: "auto" | KmCorner;
  theme: Partial<PlotomicsTheme>;
}

export const defaultKmOptions: KmOptions = {
  showCI: true,
  showCensors: true,
  showRiskTable: true,
  showLegend: true,
  legendPosition: "top",
  yFromZero: true,
  lineWidth: 2,
  xLabel: "time",
  yLabel: "overall survival",
  legendTitle: "",
  pLabelPosition: "auto",
  theme: {},
};

const SVG_NS = "http://www.w3.org/2000/svg";
/** Smallest left gutter. */
const MIN_LEFT = 58;
/**
 * Widest left gutter, as a share of the element width. It holds the
 * stratum names of the risk table, so a small plot cuts fewer of them.
 */
const MAX_LEFT_SHARE = 0.4;
/** Length of a censoring tick, in pixels either side of the curve. */
const CENSOR_TICK = 4;
/** Least height of the curve panel, in px. */
const MIN_PANEL = 40;
/** Largest share of the height that a legend above or below the panel takes. */
const LEGEND_SHARE = 0.2;
/** Least share of its height with no legend that the panel keeps. */
const LEGEND_KEEP = 2 / 3;
/** Space between a legend above the panel and the "100%" label, in px. */
const LEGEND_TOP_GAP = 4;
/** Space between the risk table or the axis and a legend below, in px. */
const LEGEND_BOTTOM_GAP = 10;
/** Widest a legend at the right gets, as a share of the element width. */
const LEGEND_RIGHT_SHARE = 0.3;
/** Space between the panel's right edge and a legend at the right, in px. */
const LEGEND_SIDE_GAP = 12;
/** How near the pointer has to come to a curve to pick it, in px. */
const CURVE_HIT = 6;
/** Least space between two time labels, or two risk-table counts, in px. */
const COLUMN_GAP = 6;
/** Space between the edges of the curve panel and the p label, in px. */
const P_LABEL_INSET = 10;
/**
 * How much a band in a corner counts against it, for each px of the
 * corner's width that it covers, against 1 for each px of a curve: a pale
 * band under the text still lets it read, and a line through it does not.
 */
const BAND_WEIGHT = 0.25;
/** Steps of the survival ticks, in whole percentages, finest first. */
const SURVIVAL_STEPS = [1, 2, 5, 10, 20, 25, 50];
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
 * Where the text around the curve panel goes for the given text sizes:
 * offsets below the time axis of the tick labels, the x title and the
 * "number at risk" heading, and the size of the risk-table rows. Each line
 * starts under the font box of the line above it.
 */
function kmText(s: TextSizes) {
  const tick = 6 + s.label;
  const title = tick + Math.ceil(DESCENT * s.label + ASCENT * s.axisTitle) + 1;
  const heading = title + Math.ceil((DESCENT + ASCENT) * s.axisTitle) + 1;
  const rowH = Math.round(s.label + 5);
  /** Gap from the axis to the middle of a row under the text line at `y`. */
  const firstRow = (y: number) =>
    y + Math.ceil(DESCENT * s.axisTitle) + 2 + rowH / 2;
  return {
    /** x of the rotated y title, far enough right for its letters. */
    titleX: Math.ceil(1.1 * s.axisTitle),
    tick,
    title,
    heading,
    /** Room under the axis for the tick labels and the x title alone. */
    axisOnly: Math.ceil(title + DESCENT * s.axisTitle) + 1,
    /** Room under the axis for the tick labels alone. */
    ticksOnly: Math.ceil(tick + DESCENT * s.label) + 1,
    /** Room under the axis for the lower half of the label at the floor. */
    floorLabel: Math.ceil((0.35 + DESCENT) * s.label),
    /** Gap from the axis to the middle of the first risk-table row. */
    gap: firstRow(heading),
    /** The same gap for a table without its heading. */
    gapBare: firstRow(title),
    /** Height of one risk-table row. */
    rowH,
    /** Smallest row: one name tall, with a pixel to spare. */
    minRowH: Math.ceil(s.label) + 1,
    /** Space between a stratum name and the column of counts at time 0. */
    labelGap: 2 * s.small,
  };
}

// ---------------------------------------------------------------------------
// Pure helpers (unit-tested without a GPU; see test/km.test.ts)
// ---------------------------------------------------------------------------

/** How {@link layoutKm} fits the stratum legend. */
export interface KmLegendFit {
  /**
   * Where the legend goes: in a band above the panel, under the axis and
   * the risk table, or in a gutter right of them.
   */
  position: "top" | "bottom" | "right";
  /**
   * The size in px of the legend in a room `maxWidth` x `maxHeight` px,
   * such as the size {@link layoutLegend} gives; 0 x 0 when it does not
   * fit.
   */
  fit(maxWidth: number, maxHeight: number): { width: number; height: number };
}

/** Where the stratum legend goes, in {@link KmLayout}. */
export interface KmLegendPlace {
  position: "top" | "bottom" | "right";
  /** Left edge, in px in the plot box. */
  x: number;
  /** Top edge, in px in the plot box. */
  y: number;
  width: number;
  height: number;
  /** The room the legend was fitted in, to lay it out again for drawing. */
  maxWidth: number;
  maxHeight: number;
}

export interface KmLayout {
  left: number;
  right: number;
  top: number;
  /** y of the time axis. */
  axisY: number;
  /** Height of the curve panel. */
  plotH: number;
  /** y of the middle of the first risk-table row. */
  riskTop: number;
  riskRowH: number;
  /**
   * Whether the number-at-risk table is drawn: it is asked for, it has
   * counts, and the element has room under the panel for a row per stratum.
   */
  table: boolean;
  /** Whether the "number at risk" heading is drawn over the table. */
  tableHeading: boolean;
  /** Where the legend goes; null for no legend. */
  legend: KmLegendPlace | null;
  /** Whether the time labels are drawn under the axis. */
  xTicks: boolean;
  /** Whether the x title is drawn under the time labels. */
  xTitle: boolean;
}

/**
 * Frame the curve panel, with the number-at-risk table, one row per
 * stratum, under the axis and the legend where `legend` puts it. Nothing
 * goes past the element. The table comes first: its rows tighten to fit,
 * then it drops its heading, and when even that does not fit under a panel
 * MIN_PANEL px high the table is left out. Without a table the x title
 * goes first, then the time labels, and only then does the panel shrink.
 *
 * The legend comes last. Above the panel or under the table it takes its
 * height from the panel alone: at most LEGEND_SHARE of the element, while
 * the panel keeps MIN_PANEL px and LEGEND_KEEP of the height it has with
 * no legend, so the table keeps its rows. At the right it takes a gutter at
 * most LEGEND_RIGHT_SHARE of the width, beside the panel and the table.
 * The legend gets the room left and gives its size (see
 * {@link KmLegendFit}); one that does not fit takes no room. The left
 * gutter grows with the longest stratum name in the table, up to a share
 * of the width; longer names are shortened when drawn.
 */
export function layoutKm(
  width: number,
  height: number,
  nGroups: number,
  opts: Pick<KmOptions, "showRiskTable">,
  /** Whether risk counts were given; without them no table is drawn. */
  hasCounts = true,
  /** Width in px of the longest stratum name in the table. */
  labelWidth = 0,
  /** Text sizes; those of the default theme when omitted. */
  sizes: TextSizes = DEFAULT_SIZES,
  /** Width in px of the widest y tick label. */
  tickWidth = 0,
  /** Width in px of the widest text centred on the last time tick. */
  endWidth = 0,
  /** Where the legend goes and how big it is; none for no legend. */
  legend?: KmLegendFit,
): KmLayout {
  const t = kmText(sizes);
  const wantTable = opts.showRiskTable && nGroups > 0 && hasCounts;
  // The y tick labels sit between the rotated y title and the panel.
  const minLeft = Math.max(
    MIN_LEFT,
    Math.ceil(t.titleX + DESCENT * sizes.axisTitle + 3 + tickWidth + 8),
  );
  // The stratum names sit left of the counts at time 0, so the gutter grows
  // to fit the longest one.
  const tableLeft = wantTable
    ? Math.max(
        minLeft,
        Math.min(
          Math.ceil(labelWidth) + t.labelGap + 8,
          Math.floor(width * MAX_LEFT_SHARE),
        ),
      )
    : minLeft;
  // The last tick label is centred on the right edge of the panel.
  let right = Math.max(16, Math.ceil(endWidth / 2) + 2);
  // Room above the panel for the top half of the "100%" tick label.
  const topGap = Math.max(14, Math.ceil((ASCENT - 0.35) * sizes.label) + 2);

  let place: KmLegendPlace | null = null;
  // A legend at the right takes a gutter of its own, right of the last
  // time label and the counts under it, and starts level with the panel.
  if (legend?.position === "right") {
    const maxWidth = Math.floor(width * LEGEND_RIGHT_SHARE);
    const maxHeight = height - topGap;
    const size =
      maxWidth > 0 && maxHeight > 0
        ? legend.fit(maxWidth, maxHeight)
        : { width: 0, height: 0 };
    if (size.width > 0 && size.height > 0) {
      right += LEGEND_SIDE_GAP + size.width;
      place = {
        position: "right",
        x: width - size.width,
        y: topGap,
        width: size.width,
        height: size.height,
        maxWidth,
        maxHeight,
      };
    }
  }

  /**
   * The table and the axis labels in an element `h` px high, laid out with
   * no legend. The table takes a row per stratum, at the least row height,
   * under a panel of the least height: with its heading, else without it,
   * else the table is left out. Without a table, the room under that panel
   * holds the time labels and the x title, else the labels alone, else
   * neither.
   */
  const frame = (h: number) => {
    const room = h - topGap - MIN_PANEL;
    const tableHeading = wantTable && room >= t.gap + nGroups * t.minRowH;
    const table =
      tableHeading || (wantTable && room >= t.gapBare + nGroups * t.minRowH);
    const gap = tableHeading ? t.gap : t.gapBare;
    const xTitle = table || room >= t.axisOnly;
    const xTicks = xTitle || room >= t.ticksOnly;
    const riskH = table
      ? gap + nGroups * t.rowH
      : xTitle
        ? t.axisOnly
        : xTicks
          ? t.ticksOnly
          : t.floorLabel;
    // The panel keeps half the element when the tightest rows fit under
    // that, and the rows open up to their full height as the room allows.
    // Without a table the panel takes the height the axis leaves: below the
    // least height only when the axis has no labels left to drop.
    const tightest = table ? gap + nGroups * t.minRowH : riskH;
    const axisY = table
      ? Math.max(topGap + MIN_PANEL, h - riskH, Math.min(h * 0.5, h - tightest))
      : h - riskH;
    const avail = h - axisY - gap;
    const riskRowH = table
      ? Math.min(t.rowH, Math.max(t.minRowH, avail / nGroups))
      : t.rowH;
    return { table, tableHeading, gap, xTitle, xTicks, axisY, riskRowH };
  };
  let f = frame(height);
  let top = topGap;

  // A legend above the panel or under the table takes its height from the
  // panel alone, so the table and the axis keep their rows: the panel
  // keeps its least height and a share of the height it has with no
  // legend, and the legend takes at most a share of the element.
  if (legend && legend.position !== "right") {
    const alone = f.axisY - topGap;
    const most = Math.min(
      alone - Math.max(MIN_PANEL, LEGEND_KEEP * alone),
      LEGEND_SHARE * height,
    );
    const left = f.table ? tableLeft : minLeft;
    const maxWidth = width - left - right;
    const gap = legend.position === "top" ? LEGEND_TOP_GAP : LEGEND_BOTTOM_GAP;
    const maxHeight = most - gap;
    const size =
      maxWidth > 0 && maxHeight > 0
        ? legend.fit(maxWidth, maxHeight)
        : { width: 0, height: 0 };
    if (size.width > 0 && size.height > 0) {
      if (legend.position === "top") {
        // The band ends a few px above the "100%" label.
        top = topGap + size.height + gap;
        place = {
          position: "top",
          x: left,
          y: 0,
          ...size,
          maxWidth,
          maxHeight,
        };
      } else {
        // The panel, the axis and the table move up over the legend.
        f = frame(height - size.height - gap);
        place = {
          position: "bottom",
          x: f.table ? tableLeft : minLeft,
          y: height - size.height,
          ...size,
          maxWidth,
          maxHeight,
        };
      }
    }
  }
  return {
    left: f.table ? tableLeft : minLeft,
    right,
    top,
    axisY: f.axisY,
    plotH: Math.max(1, f.axisY - top),
    riskTop: f.axisY + f.gap,
    riskRowH: f.riskRowH,
    table: f.table,
    tableHeading: f.tableHeading,
    legend: place,
    xTicks: f.xTicks,
    xTitle: f.xTitle,
  };
}

/** A corner of the curve panel, where the p label can go. */
export type KmCorner =
  | "top-left"
  | "top-right"
  | "bottom-left"
  | "bottom-right";

/**
 * The corners in the order {@link quietCorner} prefers them when two are
 * as clear: the bottom left first, where the label has always gone, then
 * the top right, where curves that fall leave room.
 */
export const KM_CORNERS: readonly KmCorner[] = [
  "bottom-left",
  "top-right",
  "bottom-right",
  "top-left",
];

/** A box in px: left, top, right and bottom edges. */
export interface KmBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/**
 * The length in px of the part of the segment from (`x0`, `y0`) to
 * (`x1`, `y1`) that lies in `box`, clipped as Liang and Barsky do.
 */
export function segmentLengthIn(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  box: KmBox,
): number {
  const dx = x1 - x0;
  const dy = y1 - y0;
  let t0 = 0;
  let t1 = 1;
  const p = [-dx, dx, -dy, dy];
  const q = [x0 - box.x0, box.x1 - x0, y0 - box.y0, box.y1 - y0];
  for (let i = 0; i < 4; i += 1) {
    const pi = p[i] as number;
    const qi = q[i] as number;
    if (pi === 0) {
      if (qi < 0) return 0;
      continue;
    }
    const r = qi / pi;
    if (pi < 0) {
      if (r > t1) return 0;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return 0;
      if (r < t1) t1 = r;
    }
  }
  return (t1 - t0) * Math.hypot(dx, dy);
}

/**
 * The area in px² of the part of a polygon that lies in `box`. The
 * polygon is a flat `[x0, y0, x1, y1, ...]` list of its vertices; it is
 * clipped to each edge of the box in turn (Sutherland and Hodgman).
 */
export function polygonAreaIn(points: readonly number[], box: KmBox): number {
  let poly: [number, number][] = [];
  for (let i = 0; i + 1 < points.length; i += 2) {
    poly.push([points[i] as number, points[i + 1] as number]);
  }
  const edges: [0 | 1, number, boolean][] = [
    [0, box.x0, true],
    [0, box.x1, false],
    [1, box.y0, true],
    [1, box.y1, false],
  ];
  for (const [axis, at, low] of edges) {
    if (poly.length < 3) return 0;
    const inside = (v: [number, number]) =>
      low ? v[axis] >= at : v[axis] <= at;
    const cross = (a: [number, number], b: [number, number]) => {
      const t = (at - a[axis]) / (b[axis] - a[axis]);
      const out: [number, number] = [
        a[0] + t * (b[0] - a[0]),
        a[1] + t * (b[1] - a[1]),
      ];
      out[axis] = at;
      return out;
    };
    const next: [number, number][] = [];
    for (let i = 0; i < poly.length; i += 1) {
      const cur = poly[i] as [number, number];
      const prev = poly[(i + poly.length - 1) % poly.length] as [
        number,
        number,
      ];
      if (inside(cur)) {
        if (!inside(prev)) next.push(cross(prev, cur));
        next.push(cur);
      } else if (inside(prev)) {
        next.push(cross(prev, cur));
      }
    }
    poly = next;
  }
  let twice = 0;
  for (let i = 0; i < poly.length; i += 1) {
    const [ax, ay] = poly[i] as [number, number];
    const [bx, by] = poly[(i + 1) % poly.length] as [number, number];
    twice += ax * by - bx * ay;
  }
  return Math.abs(twice) / 2;
}

/**
 * The corner whose box the drawn marks cross least, for the p label. Each
 * corner costs the length in px of the `lines` in its box, the curves and
 * the censoring ticks as flat `[x0, y0, x1, y1, ...]` polylines, plus a
 * quarter of the width the `bands`, flat polygons, cover in it: their area
 * in the box over its height. A corner takes the place of one before it in
 * {@link KM_CORNERS} only when it costs at least half a px less, so with
 * nothing drawn, or the same in each, the label stays at the bottom left.
 */
export function quietCorner(
  boxes: Readonly<Record<KmCorner, KmBox>>,
  lines: readonly (readonly number[])[],
  bands: readonly (readonly number[])[] = [],
): KmCorner {
  let best: KmCorner = KM_CORNERS[0] as KmCorner;
  let bestCost = Number.POSITIVE_INFINITY;
  for (const corner of KM_CORNERS) {
    const box = boxes[corner];
    let cost = 0;
    for (const line of lines) {
      for (let i = 0; i + 3 < line.length; i += 2) {
        cost += segmentLengthIn(
          line[i] as number,
          line[i + 1] as number,
          line[i + 2] as number,
          line[i + 3] as number,
          box,
        );
      }
    }
    const h = box.y1 - box.y0;
    if (h > 0) {
      for (const band of bands) {
        cost += (BAND_WEIGHT * polygonAreaIn(band, box)) / h;
      }
    }
    if (cost < bestCost - 0.5) {
      best = corner;
      bestCost = cost;
    }
  }
  return best;
}

/**
 * Expand Kaplan-Meier points into the vertices of a right-continuous step.
 *
 * Between two estimates the survival probability holds flat and then drops at
 * the event time, so drawing a straight line between points would claim a
 * gradual decline that the estimator never asserts. Returns a flat
 * `[x0, y0, x1, y0, x1, y1, ...]` polyline.
 */
export function stepPoints(
  times: ArrayLike<number>,
  values: ArrayLike<number>,
): number[] {
  const n = Math.min(times.length, values.length);
  if (n === 0) return [];
  const out: number[] = [times[0] as number, values[0] as number];
  for (let i = 1; i < n; i += 1) {
    const t = times[i] as number;
    const v = values[i] as number;
    out.push(t, values[i - 1] as number);
    out.push(t, v);
  }
  return out;
}

/**
 * The rows of each group, ordered by time (ties keep their row order).
 * Returns them in `groups` order, skipping absent groups. Rows of different
 * groups may be interleaved, as in a table sorted by time overall.
 */
export function groupRows(
  groupCol: ArrayLike<string>,
  groups: readonly string[],
  times: ArrayLike<number>,
): { group: string; rows: number[] }[] {
  const byGroup = new Map<string, number[]>();
  for (const g of groups) byGroup.set(g, []);
  for (let i = 0; i < groupCol.length; i += 1) {
    byGroup.get(groupCol[i] as string)?.push(i);
  }
  const out: { group: string; rows: number[] }[] = [];
  for (const g of groups) {
    const rows = byGroup.get(g) ?? [];
    if (!rows.length) continue;
    // Array.prototype.sort is stable, so equal times keep their row order.
    rows.sort((a, b) => (times[a] as number) - (times[b] as number));
    out.push({ group: g, rows });
  }
  return out;
}

/**
 * Indices at which each group's points start and end, assuming a group's points
 * are contiguous. Returns them in `groups` order, skipping absent groups.
 * The component uses {@link groupRows}, which does not need contiguous rows.
 */
export function groupSlices(
  groupCol: ArrayLike<string>,
  groups: readonly string[],
): { group: string; start: number; end: number }[] {
  const out: { group: string; start: number; end: number }[] = [];
  for (const g of groups) {
    let start = -1;
    let end = -1;
    for (let i = 0; i < groupCol.length; i += 1) {
      if (groupCol[i] !== g) continue;
      if (start < 0) start = i;
      end = i;
    }
    if (start >= 0) out.push({ group: g, start, end });
  }
  return out;
}

/**
 * The text of a count in the number-at-risk table: the number, or "NA" for
 * a missing one (null, as R's JSON sends NA, or NaN).
 */
export function riskCountText(n: number | null | undefined): string {
  return typeof n === "number" && Number.isFinite(n) ? String(n) : "NA";
}

/**
 * Format a time for the tooltip: whole numbers print as they are and other
 * values keep up to two decimals.
 */
export function formatTime(v: number): string {
  return Number.isInteger(v) ? String(v) : String(Number(v.toFixed(2)));
}

/**
 * The label of a time tick, with `decimals` decimals: those every tick
 * of the axis needs (see tickDecimals).
 */
function timeLabel(t: number, decimals: number): string {
  return t.toFixed(decimals);
}

/**
 * Decimals that show every value of `ticks` in full, so uneven risk times such
 * as 1, 2.5 and 5 print as "1.0", "2.5" and "5.0" and not "1", "3", "5".
 */
export function tickDecimals(ticks: readonly number[]): number {
  let d = 0;
  for (const t of ticks) {
    while (d < 6) {
      const s = Math.abs(t) * 10 ** d;
      if (Math.abs(s - Math.round(s)) < 1e-6 * Math.max(1, s)) break;
      d += 1;
    }
  }
  return d;
}

/**
 * The survival ticks from the axis floor `lo` to 1 (100%) on an axis
 * `lengthPx` long, for labels `labelPx` in size. The ticks are the
 * multiples of a round step in whole percentages (1, 2, 5, 10, 20, 25 or
 * 50) from the floor up: the finest step that gives four steps or fewer,
 * as 0, 25, 50, 75 and 100% from a floor of 0 or 20, 40, 60, 80 and 100%
 * from a floor of 15%, and a coarser one when those labels come closer than
 * `labelPx` + 5 px. On an axis too short for two such ticks, the floor and
 * 1 alone when those keep `labelPx` + 2 px; 1 alone on a shorter axis, and
 * none on an axis with no length.
 */
export function survivalTicks(
  lo: number,
  lengthPx: number,
  labelPx: number,
): number[] {
  const span = 1 - lo;
  for (const step of SURVIVAL_STEPS) {
    // The first multiple at or above the floor. The floor may carry float
    // noise, such as 0.15000000000000002, which skips no tick.
    const first = Math.max(0, Math.ceil((lo * 100) / step - 1e-9));
    const last = 100 / step;
    const steps = last - first;
    if (steps > 4 || steps < 1) continue;
    if (((step / 100) * lengthPx) / span < labelPx + 5) continue;
    return Array.from(
      { length: steps + 1 },
      (_, k) => ((first + k) * step) / 100,
    );
  }
  if (lengthPx >= labelPx + 2) return [lo, 1];
  return lengthPx > 0 ? [1] : [];
}

/** A survival tick as a percentage, with the decimals that print it exactly. */
export function survivalLabel(v: number): string {
  const pct = v * 100;
  return `${pct.toFixed(tickDecimals([pct]))}%`;
}

/** Round `max` up to a readable axis bound and produce evenly spaced ticks. */
export function timeTicks(max: number, target = 6): number[] {
  if (!isFinite(max) || max <= 0) return [0];
  const raw = max / target;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step =
    [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? mag * 10;
  const out: number[] = [];
  for (let t = 0; t <= max + step * 0.001; t += step)
    out.push(Number(t.toFixed(6)));
  return out;
}

/**
 * The columns that keep their labels, by index. A column is a time label
 * and the risk-table counts under it, centred at `xs`, in rising order, and
 * `widths` px wide; a column keeps its label when it keeps `gapPx` from the
 * next one kept.
 *
 * Evenly spaced columns keep every k-th from the first, with k the least of
 * 1, 2, 4 and 5 times a power of ten that keeps them clear, so a round grid
 * stays round: 0, 50, 100, ... thins to 0, 200, 400, ... and never to 0,
 * 150, 300, .... Other columns are kept one by one: the first, and each
 * next one that clears the last one kept. When that pass drops the last
 * column, kept columns before it, other than the first, give way to it
 * where that makes room.
 */
export function thinColumns(
  xs: readonly number[],
  widths: readonly number[],
  gapPx = COLUMN_GAP,
): number[] {
  const n = xs.length;
  if (n === 0) return [];
  const clear = (a: number, b: number) =>
    (xs[b] as number) - (xs[a] as number) >=
    ((widths[a] ?? 0) + (widths[b] ?? 0)) / 2 + gapPx;

  const step = n > 1 ? (xs[1] as number) - (xs[0] as number) : 0;
  let even = true;
  for (let i = 1; i + 1 < n && even; i += 1) {
    const d = (xs[i + 1] as number) - (xs[i] as number);
    even = Math.abs(d - step) <= 1e-6 * Math.max(1, Math.abs(step));
  }
  if (even) {
    for (let power = 1; power < n; power *= 10) {
      for (const f of [1, 2, 4, 5]) {
        const k = f * power;
        if (k >= n) continue;
        let ok = true;
        for (let i = 0; i + k < n && ok; i += k) ok = clear(i, i + k);
        if (ok) {
          return Array.from(
            { length: Math.floor((n - 1) / k) + 1 },
            (_, i) => i * k,
          );
        }
      }
    }
    return [0];
  }

  const kept = [0];
  for (let i = 1; i < n; i += 1) {
    if (clear(kept[kept.length - 1] as number, i)) kept.push(i);
  }
  const last = n - 1;
  if (kept[kept.length - 1] !== last) {
    let k = kept.length;
    while (k > 1 && !clear(kept[k - 1] as number, last)) k -= 1;
    if (clear(kept[k - 1] as number, last)) {
      kept.length = k;
      kept.push(last);
    }
  }
  return kept;
}

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

const createUntitled: PlotomicsFactory<KmOptions> = (el, initial) => {
  let opts: KmOptions = mergeOptions(defaultKmOptions, initial.options);
  let theme = resolveTheme(opts.theme);
  let sizes = textSizes(theme);
  let data: PlotomicsData = initial.data ?? { columns: {} };

  let width = 0;
  let height = 0;
  let layout = layoutKm(0, 0, 0, opts);
  /**
   * The colour each stratum's curve was drawn in, and that of a curve with
   * no stratum, as the canvas read them; null for one that paints nothing,
   * which has no curve, legend key or tooltip row.
   */
  let shownColours: (string | null)[] = [];
  let shownForeground: string | null = null;
  /**
   * The stratum emphasized from the legend or the curves, which keeps its
   * colour while the others fade. A change repaints the canvas and the
   * legend's opacities, and leaves the legend's elements in place, so the
   * one under the pointer stays the same element.
   */
  const emphasis = createEmphasis((active) => {
    paint();
    legendShown?.setActive(active);
  });
  /** The legend drawn last; null with none. */
  let legendShown: LegendHandle | null = null;
  /**
   * What the data, and for the axis floor the options, come to: the
   * strata, their curves and the ends of the axes. A hover reads them on
   * every move, so they are worked out once per setData() and not again
   * for each move; setOptions() drops only the axis floor, the one that
   * reads the options. Each is left out until asked for.
   */
  let known: {
    groups?: string[];
    strata?: { group: string; rows: number[] }[];
    curves?: Curve[];
    maxTime?: number;
    yMin?: number;
  } = {};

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
  const times = () => (data.columns.time as ArrayLike<number>) ?? [];
  const survs = () => (data.columns.surv as ArrayLike<number>) ?? [];
  const lowers = () => data.columns.lower as ArrayLike<number> | undefined;
  const uppers = () => data.columns.upper as ArrayLike<number> | undefined;
  const groupCol = () => (data.columns.group as string[]) ?? [];

  function groups(): string[] {
    known.groups ??= findGroups();
    return known.groups;
  }
  function findGroups(): string[] {
    const given = data.meta?.groups as string[] | undefined;
    if (given && given.length) return given;
    const gc = groupCol();
    if (!gc.length) return ["all"];
    // A row with a missing group (null) is in no stratum and draws no curve.
    const seen = new Set<string>();
    for (const g of gc) if (g != null) seen.add(g);
    return [...seen];
  }
  function groupColors(): string[] {
    const given = data.meta?.groupColors as string[] | undefined;
    if (given && given.length) return given;
    return categoricalColors(theme.categorical, groups().length);
  }
  /**
   * Each stratum's rows, in time order. A row whose time or survival is
   * missing (null, as R's JSON sends NA, or NaN) or infinite is left out:
   * drawn, it would join its neighbours with a slope, or drop the curve to
   * 0, where a step curve holds its value until the next row.
   */
  function strata(): { group: string; rows: number[] }[] {
    known.strata ??= findStrata();
    return known.strata;
  }
  function findStrata(): { group: string; rows: number[] }[] {
    const gc = groupCol();
    const t = times();
    const s = survs();
    const drawn = (i: number) => Number.isFinite(t[i]) && Number.isFinite(s[i]);
    if (!gc.length) {
      const rows: number[] = [];
      for (let i = 0; i < t.length; i += 1) if (drawn(i)) rows.push(i);
      rows.sort((a, b) => (t[a] as number) - (t[b] as number));
      return rows.length ? [{ group: groups()[0] ?? "all", rows }] : [];
    }
    // A row that is not drawn is in no stratum, as a missing group is.
    const kept = Array.from(gc, (g, i) => (drawn(i) ? g : null));
    return groupRows(kept as string[], groups(), t);
  }
  /**
   * Whether censoring tick `i` has a place on the plot: a finite time and
   * survival. A tick with a missing one (null, as R's JSON sends NA, or
   * NaN) or an infinite one is left out, where it would be drawn at 0.
   */
  function censorShown(i: number): boolean {
    const ct = data.meta?.censorTime as (number | null)[] | undefined;
    const cs = data.meta?.censorSurv as (number | null)[] | undefined;
    return Number.isFinite(ct?.[i]) && Number.isFinite(cs?.[i]);
  }
  /**
   * Where a stratum's curve ends: its last given point, or its last
   * censoring tick when that comes later. A table of event times alone stops
   * at the last event, while follow-up runs on to the last censored subject.
   */
  function curveEnd(group: string, lastTime: number): number {
    const ct = data.meta?.censorTime as number[] | undefined;
    const cg = data.meta?.censorGroup as string[] | undefined;
    let end = lastTime;
    // Ticks without a stratum belong to a curve only when there is one.
    if (ct && (cg || strata().length === 1)) {
      for (let i = 0; i < ct.length; i += 1) {
        if (cg && cg[i] !== group) continue;
        if (!censorShown(i)) continue;
        if ((ct[i] as number) > end) end = ct[i] as number;
      }
    }
    return end;
  }
  function maxTime(): number {
    known.maxTime ??= findMaxTime();
    return known.maxTime;
  }
  function findMaxTime(): number {
    const t = times();
    let m = 0;
    // Only the rows that are drawn size the axis: a row left out, for a
    // missing survival or a missing group, does not stretch it.
    for (const sl of strata()) {
      for (const i of sl.rows) {
        const v = t[i] as number;
        if (v > m) m = v;
      }
    }
    const risk = data.meta?.riskTimes as number[] | undefined;
    if (risk) for (const r of risk) if (r > m) m = r;
    const ct = data.meta?.censorTime as number[] | undefined;
    if (ct) {
      for (let i = 0; i < ct.length; i += 1) {
        if (censorShown(i) && (ct[i] as number) > m) m = ct[i] as number;
      }
    }
    return m > 0 ? m : 1;
  }
  function yMin(): number {
    known.yMin ??= findYMin();
    return known.yMin;
  }
  function findYMin(): number {
    if (opts.yFromZero) return 0;
    let m = 1;
    // Only the rows that are drawn set the floor, as they set the time axis.
    const drawn = strata().flatMap((sl) => sl.rows);
    const scan = (col: ArrayLike<number> | undefined) => {
      if (!col) return;
      for (const i of drawn) {
        const v = col[i] as number;
        if (Number.isFinite(v) && v < m) m = v;
      }
    };
    scan(survs());
    // The band is drawn when both edges are given, so its lower edge then
    // has to fit on the axis.
    if (opts.showCI && uppers()) scan(lowers());
    return Math.max(0, Math.floor(m * 10) / 10 - 0.05);
  }
  /** Width of `s` in px at the label size. */
  function labelWidth(s: string): number {
    return textWidth(s, sizes.label, theme.fontFamily);
  }
  /** Width of the widest stratum name in the risk table, in px. */
  function riskLabelWidth(): number {
    let w = 0;
    for (const g of groups()) w = Math.max(w, labelWidth(g));
    return w;
  }
  /** `s` cut with an ellipsis to fit `maxW` px at `size`. */
  function fit(s: string, maxW: number, size = sizes.label): string {
    return fitText(s, maxW, size, theme.fontFamily);
  }
  /**
   * The time ticks inside the axis, in rising order and each once, and the
   * decimals their labels need. Risk times may come in any order and with
   * repeats.
   */
  function timeAxis(tmax: number): { ticks: number[]; decimals: number } {
    const given = data.meta?.riskTimes as ArrayLike<number> | undefined;
    const all = given ? Array.from(given) : timeTicks(tmax);
    const inside = all.filter((t) => Number.isFinite(t) && t <= tmax);
    const ticks = [...new Set(inside)].sort((a, b) => a - b);
    // Every tick gets the decimals the most precise one needs, so 12.5 reads
    // "12.5" and not "13".
    return { ticks, decimals: tickDecimals(ticks) };
  }
  /**
   * Width of the widest text centred on the last time tick: its label, or a
   * count of the risk table under it.
   */
  function endWidth(tmax: number): number {
    const { ticks, decimals } = timeAxis(tmax);
    const last = ticks[ticks.length - 1];
    if (last === undefined) return 0;
    let w = labelWidth(timeLabel(last, decimals));
    const counts = data.meta?.riskCounts as (number | null)[] | undefined;
    const riskTimes = data.meta?.riskTimes as number[] | undefined;
    if (opts.showRiskTable && counts && riskTimes) {
      const n = groups().length;
      for (let j = 0; j < riskTimes.length; j += 1) {
        if (riskTimes[j] !== last) continue;
        for (let g = 0; g < n; g += 1) {
          const c = counts[g * riskTimes.length + j];
          if (c === undefined) continue;
          w = Math.max(
            w,
            textWidth(riskCountText(c), sizes.small, theme.fontFamily),
          );
        }
      }
    }
    return w;
  }
  /**
   * The time ticks that keep their labels (see thinColumns). Each column is
   * a label and the counts of `table` under it, from the first risk time
   * equal to the tick.
   */
  function keptTimes(
    ticks: number[],
    decimals: number,
    tmax: number,
    table: { counts: (number | null)[]; riskTimes: number[] } | null,
  ): number[] {
    const n = groups().length;
    const widths = ticks.map((t) => {
      let w = labelWidth(timeLabel(t, decimals));
      const j = table ? table.riskTimes.indexOf(t) : -1;
      for (let g = 0; table && j >= 0 && g < n; g += 1) {
        const c = table.counts[g * table.riskTimes.length + j];
        if (c === undefined) continue;
        w = Math.max(
          w,
          textWidth(riskCountText(c), sizes.small, theme.fontFamily),
        );
      }
      return w;
    });
    const xs = ticks.map((t) => sx(t, tmax));
    return thinColumns(xs, widths).map((i) => ticks[i] as number);
  }
  function hasRiskCounts(): boolean {
    return Boolean(data.meta?.riskCounts && data.meta?.riskTimes);
  }
  /**
   * Where the legend goes: "none" with one curve or with `showLegend` off,
   * and "top" for a position it does not know.
   */
  function legendPosition(): LegendPosition {
    if (!opts.showLegend || groups().length < 2) return "none";
    const p = opts.legendPosition;
    return p === "right" || p === "bottom" || p === "none" ? p : "top";
  }
  /** The legend of the strata, in a room `maxWidth` x `maxHeight` px. */
  function legendSpec(
    position: LegendPosition,
    maxWidth: number,
    maxHeight: number,
  ): LegendSpec {
    const cols = groupColors();
    return {
      items: groups().map((g, i) => ({
        key: g,
        label: g,
        color: cols[i] ?? theme.foreground,
      })),
      position,
      title: typeof opts.legendTitle === "string" ? opts.legendTitle : "",
      shape: "line",
      lineWidth: opts.lineWidth,
      maxWidth,
      maxHeight,
      theme,
    };
  }
  /**
   * The stratum whose curve runs within CURVE_HIT px of the point `x`,
   * `y` in the plot box, the nearest one; null for none. Only drawn
   * curves count.
   */
  function curveAt(x: number, y: number): string | null {
    if (
      y < layout.top - CURVE_HIT ||
      y > layout.axisY + CURVE_HIT ||
      x < layout.left - CURVE_HIT ||
      x > width - layout.right + CURVE_HIT
    ) {
      return null;
    }
    const tmax = maxTime();
    const lo = yMin();
    const gl = groups();
    let best: string | null = null;
    let bestD = CURVE_HIT;
    for (const c of curves()) {
      const gi = gl.indexOf(c.group);
      if (!(gi >= 0 ? shownColours[gi] : shownForeground)) continue;
      for (let i = 0; i < c.t.length; i += 1) {
        const x0 = sx(c.t[i] as number, tmax);
        const x1 = i + 1 < c.t.length ? sx(c.t[i + 1] as number, tmax) : x0;
        const y0 = sy(c.s[i] as number, lo);
        // The flat step to the next point, then the drop at it.
        const dx = Math.max(x0 - x, 0, x - x1);
        let d = Math.hypot(dx, y0 - y);
        if (i + 1 < c.t.length) {
          const y1 = sy(c.s[i + 1] as number, lo);
          const dy = Math.max(Math.min(y0, y1) - y, 0, y - Math.max(y0, y1));
          d = Math.min(d, Math.hypot(x1 - x, dy));
        }
        if (d < bestD) {
          bestD = d;
          best = c.group;
        }
      }
    }
    return best;
  }
  /**
   * Each stratum's curve: its points in time order, from 100% at time 0
   * when its first row comes later, as a Kaplan-Meier curve starts there,
   * and with a flat step out to the end of follow-up when that runs past
   * its last row. The band is 100% at the added start. The plot and the
   * tooltip both read these points, so they agree.
   */
  function curves(): Curve[] {
    known.curves ??= findCurves();
    return known.curves;
  }
  function findCurves(): Curve[] {
    const tArr = times();
    const sArr = survs();
    const lower = lowers();
    const upper = uppers();
    return strata().map((sl) => {
      const rows = sl.rows;
      const t = pick(tArr, rows);
      const s = pick(sArr, rows);
      const lo = lower ? pick(lower, rows) : null;
      const up = upper ? pick(upper, rows) : null;
      if ((t[0] as number) > 0) {
        t.unshift(0);
        s.unshift(1);
        lo?.unshift(1);
        up?.unshift(1);
      }
      const last = t[t.length - 1] as number;
      const end = curveEnd(sl.group, last);
      if (end > last) {
        t.push(end);
        s.push(s[s.length - 1] as number);
        lo?.push(lo[lo.length - 1] as number);
        up?.push(up[up.length - 1] as number);
      }
      return { group: sl.group, rows, t, s, lo, up };
    });
  }

  // ---- scales ----
  function sx(t: number, tmax: number): number {
    return layout.left + (t / tmax) * (width - layout.left - layout.right);
  }
  function sy(v: number, lo: number): number {
    return layout.axisY - ((v - lo) / (1 - lo)) * layout.plotH;
  }

  // ---- pointer ----
  const lastPointer = { x: 0, y: 0 };
  function onMove(e: MouseEvent) {
    lastPointer.x = e.clientX;
    lastPointer.y = e.clientY;
    // The legend reports the entry under the pointer itself.
    if (fromLegend(e)) {
      tooltip.hide();
      return;
    }
    const { x: mx, y: my } = plot.pointer(e.clientX, e.clientY);
    const hit = curveAt(mx, my);
    canvas.style.cursor = hit === null ? "" : "pointer";
    emphasis.hover(hit);
    if (
      my < layout.top ||
      my > layout.axisY ||
      mx < layout.left ||
      mx > width - layout.right
    ) {
      tooltip.hide();
      return;
    }
    const tmax = maxTime();
    const t =
      ((mx - layout.left) / (width - layout.left - layout.right)) * tmax;
    const tArr = times();
    const risk = data.columns.risk as ArrayLike<number | null> | undefined;
    const pct = (v: number) => (100 * v).toFixed(0);
    // Per stratum, the estimate in force at time t is the last step at or
    // before it. That is what the curve is showing at the cursor.
    const rows: string[] = [];
    const gl = groups();
    for (const c of curves()) {
      let k = -1;
      for (let i = 0; i < c.t.length; i += 1) {
        if ((c.t[i] as number) <= t) k = i;
        else break;
      }
      // Before the start or past the end of the curve there is no estimate
      // to show.
      if (k < 0 || t > (c.t[c.t.length - 1] as number)) continue;
      // A stratum whose colour paints nothing has no curve to describe.
      const gi = gl.indexOf(c.group);
      const col = gi >= 0 ? shownColours[gi] : shownForeground;
      if (!col) continue;
      let row =
        `<span style="color:${col}">&#9632;</span> ${esc(c.group)} ` +
        `<b>${pct(c.s[k] as number)}%</b>`;
      const l = c.lo?.[k];
      const u = c.up?.[k];
      if (Number.isFinite(l) && Number.isFinite(u)) {
        row += `, CI ${pct(l as number)}-${pct(u as number)}%`;
      }
      // The number at risk at t is that of the first row at or after t, as
      // the risk table counts it.
      if (risk) {
        const r = c.rows.find((i) => (tArr[i] as number) >= t);
        const n = r === undefined ? undefined : risk[r];
        if (typeof n === "number" && Number.isFinite(n)) {
          row += `, ${riskCountText(n)} at risk`;
        }
      }
      rows.push(row);
    }
    if (!rows.length) {
      tooltip.hide();
      return;
    }
    tooltip.show(
      `<b>${esc(opts.xLabel)}: ${formatTime(t)}</b><br/>${rows.join("<br/>")}`,
      lastPointer.x,
      lastPointer.y,
    );
  }
  function onLeave() {
    tooltip.hide();
    emphasis.hover(null);
  }
  /** A click on a curve pins its stratum; a click on empty space clears it. */
  function onClick(e: MouseEvent) {
    if (fromLegend(e)) return;
    const { x, y } = plot.pointer(e.clientX, e.clientY);
    emphasis.click(curveAt(x, y));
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
    const gl = groups();
    // The legend names the strata when there is more than one.
    const position = legendPosition();
    layout = layoutKm(
      width,
      height,
      gl.length,
      opts,
      hasRiskCounts(),
      riskLabelWidth(),
      sizes,
      labelWidth("100%"),
      endWidth(maxTime()),
      position === "none"
        ? undefined
        : {
            position,
            fit: (w, h) => layoutLegend(legendSpec(position, w, h)),
          },
    );
    paint();
    renderOverlay();
  }

  /**
   * Draw the canvas: the gridlines, the bands, the curves and the
   * censoring ticks, in the layout of the last render. A stratum the
   * emphasis does not pick fades, and the one it picks is drawn last, over
   * the others.
   */
  function paint() {
    const ctx = canvas.getContext("2d");
    if (!ctx || !width || !height) return;
    const gl = groups();
    ctx.clearRect(0, 0, width, height);
    if (setCanvasColour(ctx, "fillStyle", theme.background, el)) {
      ctx.fillRect(0, 0, width, height);
    }
    const lo = yMin();
    const ax = axisStyle(theme);

    // y gridlines first, so the bands and the curves are drawn over them. A
    // grid colour that paints nothing, such as "none", draws no line.
    if (setCanvasColour(ctx, "strokeStyle", ax.gridColor, el)) {
      ctx.lineWidth = ax.gridWidth;
      ctx.globalAlpha = ax.gridOpacity;
      ctx.beginPath();
      for (const v of gridValues(lo)) {
        // On a half pixel, so the 1 px line fills one row of pixels.
        const y = Math.round(sy(v, lo)) + 0.5;
        ctx.moveTo(layout.left, y);
        ctx.lineTo(width - layout.right, y);
      }
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    const tArr = times();
    if (!tArr.length) return;
    const active = emphasis.active;
    const fade = (group: string | undefined) =>
      active !== null && group !== active ? FADED_OPACITY : 1;
    const tmax = maxTime();
    const cols = groupColors();
    // Each colour as the canvas reads it, var() and currentColor included;
    // null for one that paints nothing, whose band, curve and ticks are
    // left out.
    const read = canvasColours(el);
    const colourOf = (gi: number) =>
      read(gi >= 0 ? (cols[gi] as string) : theme.foreground);
    shownColours = gl.map((_, gi) => colourOf(gi));
    shownForeground = colourOf(-1);
    const lower = lowers();
    const upper = uppers();

    // A band or a curve that reaches below the axis floor stops at the axis.
    // The other edges leave room for a full stroke and censoring tick, since
    // every curve starts on the 100% line and may end on the right edge.
    const pad = Math.max(CENSOR_TICK, opts.lineWidth) + 1;
    const below = lo > 0 ? 0 : pad;
    ctx.save();
    ctx.beginPath();
    ctx.rect(
      layout.left - pad,
      layout.top - pad,
      width - layout.left - layout.right + 2 * pad,
      layout.plotH + pad + below,
    );
    ctx.clip();

    const series = curves();

    // Confidence bands first, so the curves read on top of them. A point
    // with a missing bound (null, as R's JSON sends NA, or NaN) leaves a gap
    // in the band from its time to the next point with both bounds; the
    // bounds before it hold until its time, as a step does. Drawn through,
    // a missing bound pulled the band down to 0 or across the gap.
    if (opts.showCI && lower && upper) {
      for (const sr of series) {
        const col = colourOf(gl.indexOf(sr.group));
        if (!col) continue;
        for (const band of bandOutlines(sr)) {
          ctx.beginPath();
          ctx.moveTo(sx(band[0] as number, tmax), sy(band[1] as number, lo));
          for (let i = 2; i < band.length; i += 2) {
            ctx.lineTo(
              sx(band[i] as number, tmax),
              sy(band[i + 1] as number, lo),
            );
          }
          ctx.closePath();
          ctx.globalAlpha = 0.14 * fade(sr.group);
          ctx.fillStyle = col;
          ctx.fill();
          ctx.globalAlpha = 1;
        }
      }
    }

    // Curves, the emphasized one last.
    ctx.lineWidth = opts.lineWidth;
    ctx.lineJoin = "round";
    const order = [...series].sort(
      (a, b) => Number(a.group === active) - Number(b.group === active),
    );
    for (const sr of order) {
      const col = colourOf(gl.indexOf(sr.group));
      const pts = stepPoints(sr.t, sr.s);
      if (!col || !pts.length) continue;
      ctx.globalAlpha = fade(sr.group);
      ctx.strokeStyle = col;
      ctx.beginPath();
      ctx.moveTo(sx(pts[0] as number, tmax), sy(pts[1] as number, lo));
      for (let i = 2; i < pts.length; i += 2) {
        ctx.lineTo(sx(pts[i] as number, tmax), sy(pts[i + 1] as number, lo));
      }
      ctx.stroke();
    }

    // Censoring ticks.
    const ct = data.meta?.censorTime as number[] | undefined;
    const cs = data.meta?.censorSurv as number[] | undefined;
    const cg = data.meta?.censorGroup as string[] | undefined;
    if (opts.showCensors && ct && cs) {
      ctx.lineWidth = 1;
      for (let i = 0; i < ct.length; i += 1) {
        // A tick with a missing group belongs to no curve, and one with a
        // missing time or survival has no place on the plot.
        if (cg && cg[i] == null) continue;
        if (!censorShown(i)) continue;
        const col = colourOf(cg ? gl.indexOf(cg[i] as string) : 0);
        if (!col) continue;
        ctx.globalAlpha = fade(cg ? cg[i] : series[0]?.group);
        ctx.strokeStyle = col;
        const x = sx(ct[i] as number, tmax);
        const y = sy(cs[i] as number, lo);
        ctx.beginPath();
        ctx.moveTo(x, y - CENSOR_TICK);
        ctx.lineTo(x, y + CENSOR_TICK);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  /**
   * The values of the y ticks and their gridlines, from the axis floor to
   * 100%, as many as the panel keeps clear (see survivalTicks). A label
   * whose font box would leave the plot box, in a plot only a few labels
   * high, is left out with its gridline.
   */
  function gridValues(lo: number): number[] {
    const above = (ASCENT - 0.35) * sizes.label;
    const below = (0.35 + DESCENT) * sizes.label;
    return survivalTicks(lo, layout.plotH, sizes.label).filter((v) => {
      const y = sy(v, lo);
      return y - above >= 0 && y + below <= height;
    });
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
    const gl = groups();
    const cols = groupColors();
    const tmax = maxTime();
    const lo = yMin();
    const tx = kmText(sizes);

    const ax = axisStyle(theme);
    // The y axis: its line, and a tick and a label, as a percentage, at each
    // gridline. The gridlines are on the canvas, under the bands and the
    // curves.
    const yAxisX = Math.round(layout.left) - 0.5;
    svg.appendChild(
      line(
        yAxisX,
        layout.top,
        yAxisX,
        layout.axisY,
        ax.domainColor,
        ax.domainWidth,
      ),
    );
    for (const v of gridValues(lo)) {
      const y = sy(v, lo);
      const tickY = Math.round(y) + 0.5;
      svg.appendChild(
        line(
          yAxisX - ax.tickLength,
          tickY,
          yAxisX,
          tickY,
          ax.tickColor,
          ax.tickWidth,
        ),
      );
      svg.appendChild(
        text(
          layout.left - 8,
          y + midline(sizes.label),
          survivalLabel(v),
          ax.labelColor,
          "end",
          sizes.label,
        ),
      );
    }
    // The time labels and the x title, which the y title keeps clear of.
    const { ticks, decimals } = timeAxis(tmax);
    const counts = data.meta?.riskCounts as (number | null)[] | undefined;
    const riskTimes = data.meta?.riskTimes as number[] | undefined;
    const table =
      layout.table && counts && riskTimes ? { counts, riskTimes } : null;
    // The times whose labels, and columns of counts, stay clear of their
    // neighbours.
    const kept = layout.xTicks ? keptTimes(ticks, decimals, tmax, table) : [];
    const titleCx = (layout.left + width - layout.right) / 2;
    const xTitle = layout.xTitle
      ? fit(
          opts.xLabel,
          2 * Math.min(titleCx, width - titleCx) - 4,
          sizes.axisTitle,
        )
      : "";

    // The y title is centred on the panel. A title longer than the panel
    // runs on into the free column left of the axis labels: up to the top
    // of the plot box, or into the gap under a subtitle, and down to the
    // first thing under the panel that reaches into the column, such as
    // the names of the risk table or a long x title, else to the bottom.
    const column = tx.titleX + DESCENT * sizes.axisTitle + 2;
    const tw = (s: string, size: number) =>
      textWidth(s, size, theme.fontFamily);
    const gaps = titleGaps(el);
    let yLow = height + gaps.below;
    const first = kept[0];
    if (
      first !== undefined &&
      sx(first, tmax) - tw(timeLabel(first, decimals), sizes.label) / 2 < column
    ) {
      yLow = layout.axisY;
    } else if (xTitle && titleCx - tw(xTitle, sizes.axisTitle) / 2 < column) {
      yLow = layout.axisY + tx.title - ASCENT * sizes.axisTitle;
    } else if (layout.table) {
      yLow = layout.riskTop - layout.riskRowH / 2;
    }
    const yTitle = placeAxisTitle(
      opts.yLabel,
      layout.top + layout.plotH / 2,
      -gaps.above,
      yLow,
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

    // x axis.
    svg.appendChild(
      line(
        layout.left,
        layout.axisY,
        width - layout.right,
        layout.axisY,
        ax.domainColor,
        ax.domainWidth,
      ),
    );
    for (const t of kept) {
      const x = sx(t, tmax);
      svg.appendChild(
        line(
          x,
          layout.axisY,
          x,
          layout.axisY + ax.tickLength,
          ax.tickColor,
          ax.tickWidth,
        ),
      );
      svg.appendChild(
        text(
          x,
          layout.axisY + tx.tick,
          timeLabel(t, decimals),
          ax.labelColor,
          "middle",
          sizes.label,
        ),
      );
    }
    if (layout.xTitle) {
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
    }

    // Number at risk, one row per stratum, with a count under each time
    // label kept.
    if (table) {
      if (layout.tableHeading) {
        svg.appendChild(
          text(
            layout.left,
            layout.axisY + tx.heading,
            "number at risk",
            theme.foreground,
            "start",
            sizes.axisTitle,
          ),
        );
      }
      const nTimes = table.riskTimes.length;
      for (let g = 0; g < gl.length; g += 1) {
        const y = layout.riskTop + g * layout.riskRowH;
        // The names end short of the counts at time 0, which are centred on
        // the left edge of the panel.
        svg.appendChild(
          text(
            layout.left - tx.labelGap,
            y + midline(sizes.label),
            fit(gl[g] ?? "", layout.left - tx.labelGap - 4),
            cols[g] ?? theme.foreground,
            "end",
            sizes.label,
          ),
        );
        // A risk time given twice shows the counts of its first column.
        for (const t of kept) {
          const j = table.riskTimes.indexOf(t);
          if (j < 0) continue;
          const n = table.counts[g * nTimes + j];
          if (n === undefined) continue;
          svg.appendChild(
            text(
              sx(t, tmax),
              y + midline(sizes.small),
              riskCountText(n),
              theme.muted,
              "middle",
              sizes.small,
            ),
          );
        }
      }
    }

    // The legend, where layoutKm placed it, clear of the curves. Hovering
    // an entry or clicking it emphasizes its stratum.
    legendShown = null;
    if (layout.legend) {
      const place = layout.legend;
      const box = layoutLegend(
        legendSpec(place.position, place.maxWidth, place.maxHeight),
      );
      legendShown = drawLegend(svg, box, {
        x: place.x,
        y: place.y,
        active: emphasis.active,
        onHover: (key) => emphasis.hover(key),
        onClick: (key) => emphasis.click(key),
      });
    }

    const pLabel = data.meta?.pLabel as string | undefined;

    // The log-rank result, in the corner of the panel that the curves cross
    // least, or the one pLabelPosition names, when the panel is tall enough
    // to hold it.
    if (
      pLabel &&
      layout.axisY - P_LABEL_INSET - Math.ceil(ASCENT * sizes.label) >=
        layout.top
    ) {
      const shown = fit(pLabel, width - layout.right - layout.left - 14);
      const boxes = pLabelBoxes(
        textWidth(shown, sizes.label, theme.fontFamily),
      );
      const corner = pLabelCorner(boxes);
      const box = boxes[corner];
      const right = corner === "top-right" || corner === "bottom-right";
      svg.appendChild(
        text(
          right ? box.x1 : box.x0,
          box.y0 + ASCENT * sizes.label,
          shown,
          theme.foreground,
          right ? "end" : "start",
          sizes.label,
        ),
      );
    }
  }

  /**
   * The box of the p label, `w` px wide, in each corner of the panel:
   * P_LABEL_INSET px in from its sides, and as far from its top as from
   * the axis at the bottom. At the bottom its baseline is P_LABEL_INSET px
   * above the axis.
   */
  function pLabelBoxes(w: number): Record<KmCorner, KmBox> {
    const asc = ASCENT * sizes.label;
    const desc = DESCENT * sizes.label;
    const gap = P_LABEL_INSET - desc;
    const left = layout.left + P_LABEL_INSET;
    const right = width - layout.right - P_LABEL_INSET;
    const top = layout.top + gap;
    const bottom = layout.axisY - gap;
    const at = (x0: number, y0: number): KmBox => ({
      x0,
      y0,
      x1: x0 + w,
      y1: y0 + asc + desc,
    });
    return {
      "top-left": at(left, top),
      "top-right": at(right - w, top),
      "bottom-left": at(left, bottom - asc - desc),
      "bottom-right": at(right - w, bottom - asc - desc),
    };
  }

  /**
   * The corner of the p label: the one pLabelPosition names, or the one
   * that the curves, the bands and the censoring ticks drawn cross least
   * (see quietCorner). The boxes are tested with 2 px to spare around them.
   */
  function pLabelCorner(boxes: Record<KmCorner, KmBox>): KmCorner {
    const fixed = opts.pLabelPosition;
    if (KM_CORNERS.includes(fixed as KmCorner)) return fixed as KmCorner;
    const tmax = maxTime();
    const lo = yMin();
    const gl = groups();
    const toPx = (pts: readonly number[]) => {
      const out = new Array<number>(pts.length);
      for (let i = 0; i + 1 < pts.length; i += 2) {
        out[i] = sx(pts[i] as number, tmax);
        out[i + 1] = sy(pts[i + 1] as number, lo);
      }
      return out;
    };
    const painted = (group: string | null | undefined) => {
      const gi = group == null ? -1 : gl.indexOf(group);
      return Boolean(gi >= 0 ? shownColours[gi] : shownForeground);
    };
    const lines: number[][] = [];
    const bands: number[][] = [];
    const series = curves();
    const withBands = opts.showCI && lowers() && uppers();
    for (const sr of series) {
      if (!painted(sr.group)) continue;
      lines.push(toPx(stepPoints(sr.t, sr.s)));
      if (withBands) for (const b of bandOutlines(sr)) bands.push(toPx(b));
    }
    const ct = data.meta?.censorTime as number[] | undefined;
    const cs = data.meta?.censorSurv as number[] | undefined;
    const cg = data.meta?.censorGroup as string[] | undefined;
    if (opts.showCensors && ct && cs) {
      for (let i = 0; i < ct.length; i += 1) {
        if ((cg && cg[i] == null) || !censorShown(i)) continue;
        if (!painted(cg ? cg[i] : series[0]?.group)) continue;
        const x = sx(ct[i] as number, tmax);
        const y = sy(cs[i] as number, lo);
        lines.push([x, y - CENSOR_TICK, x, y + CENSOR_TICK]);
      }
    }
    const spare = (b: KmBox): KmBox => ({
      x0: b.x0 - 2,
      y0: b.y0 - 2,
      x1: b.x1 + 2,
      y1: b.y1 + 2,
    });
    return quietCorner(
      {
        "top-left": spare(boxes["top-left"]),
        "top-right": spare(boxes["top-right"]),
        "bottom-left": spare(boxes["bottom-left"]),
        "bottom-right": spare(boxes["bottom-right"]),
      },
      lines,
      bands,
    );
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

  const instance: PlotomicsInstance<KmOptions> = {
    setData(next) {
      // New data starts with no stratum emphasized.
      emphasis.clear();
      data = next;
      known = {};
      render();
    },
    setOptions(next) {
      opts = mergeOptions(opts, next);
      // The strata, the curves and the time axis come from the data alone,
      // so new padding or colours do not work them out again.
      known.yMin = undefined;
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
export const createKm = withTitles(createUntitled);

// ---- small utilities ----
/** A stratum's curve, as the plot draws it (see curves in createKm). */
interface Curve {
  group: string;
  /** The stratum's rows in the data, in time order. */
  rows: number[];
  t: number[];
  s: number[];
  lo: number[] | null;
  up: number[] | null;
}
/**
 * The outline of a curve's confidence band, as flat `[t, surv, ...]`
 * polygons: one per stretch of points with both bounds, along the upper
 * step and back along the lower one. A point with a missing bound (null,
 * as R's JSON sends NA, or NaN) ends a stretch at its time, the bounds
 * before it held until then, as a step does; the next stretch starts at
 * the next point with both bounds.
 */
function bandOutlines(sr: Curve): number[][] {
  if (!sr.lo || !sr.up) return [];
  type Stretch = { t: number[]; lo: number[]; up: number[] };
  const stretches: Stretch[] = [];
  let open: Stretch | null = null;
  for (let i = 0; i < sr.t.length; i += 1) {
    const l = sr.lo[i] as number;
    const u = sr.up[i] as number;
    if (Number.isFinite(l) && Number.isFinite(u)) {
      if (!open) {
        open = { t: [], lo: [], up: [] };
        stretches.push(open);
      }
      open.t.push(sr.t[i] as number);
      open.lo.push(l);
      open.up.push(u);
    } else if (open) {
      open.t.push(sr.t[i] as number);
      open.lo.push(open.lo[open.lo.length - 1] as number);
      open.up.push(open.up[open.up.length - 1] as number);
      open = null;
    }
  }
  const out: number[][] = [];
  for (const st of stretches) {
    const up = stepPoints(st.t, st.up);
    const dn = stepPoints(st.t, st.lo);
    if (!up.length || !dn.length) continue;
    const band = up.slice();
    for (let i = dn.length - 2; i >= 0; i -= 2) {
      band.push(dn[i] as number, dn[i + 1] as number);
    }
    out.push(band);
  }
  return out;
}

/** The values of a column at the given rows, as a plain array. */
function pick(col: ArrayLike<number>, rows: readonly number[]): number[] {
  return rows.map((r) => col[r] as number);
}
function esc(s: string | null | undefined): string {
  return String(s ?? "").replace(/[&<>"']/g, (c) =>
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
function mergeOptions(base: KmOptions, next?: Partial<KmOptions>): KmOptions {
  if (!next) return { ...base };
  return { ...base, ...next, theme: { ...base.theme, ...(next.theme ?? {}) } };
}
