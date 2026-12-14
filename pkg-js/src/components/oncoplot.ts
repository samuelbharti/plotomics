/**
 * Oncoplot (OncoPrint): the alteration landscape of a cohort.
 *
 * The plot is a gene x sample grid of categorical alteration classes, with a
 * mutation-burden barplot per sample above it, a frequency barplot per gene to
 * its right, and any number of clinical annotation strips below. It is a
 * common figure in cancer genomics, and the one shape the heatmap
 * component cannot cover: a heatmap maps a *continuous* value through a ramp,
 * and an oncoplot paints discrete classes and needs its marginal panels to be
 * read.
 *
 * The whole data layer is one canvas. A 40 x 1000 grid is 40,000 cells, and at
 * cohort scale (hundreds of genes) it is hundreds of thousands, so a DOM node
 * per cell is out of the question. SVG carries only the gene labels, axis text
 * and the legend, by the library's rendering rules.
 *
 * The legend goes where `legendPosition` puts it. Hovering a class in it
 * fades the cells of the other classes, and a click on a class, or on a
 * cell, keeps its class picked out. The fade puts back a copy of the grid
 * as drawn under its altered cells and draws only those cells again, so it
 * stays quick on a grid of tens of thousands of cells.
 *
 * The component renders and does no analysis. It draws `meta.genes` and
 * `meta.samples` in exactly the order given, and uses the `tmb` and `freq`
 * columns as they come, without deriving them again. Ordering an oncoplot (memo
 * sort, burden sort, clinical sort) is the caller's decision, and deriving the
 * order again here would let two renderings of the same data disagree.
 *
 * ## Data
 * - `columns.codes`  `number[]`  row-major gene x sample, 0 = unaltered,
 *                                1..K index into `meta.classes` (required)
 * - `columns.tmb`    `number[]`  per-sample burden for the top barplot
 * - `columns.freq`   `number[]`  per-gene percent altered for the right barplot
 * - `meta.nrows` / `meta.ncols`  grid dimensions (required)
 * - `meta.genes` / `meta.samples`  row / column labels, in display order
 * - `meta.classes`      `string[]`  legend levels; code k maps to classes[k-1];
 *                                   a missing class (null) reads "NA"
 * - `meta.classColors`  `string[]`  one hex per class; without it, see
 *                                   {@link defaultClassColors}
 * - `meta.annotations`  `{ name, levels, codes, colors }[]`  clinical strips
 */
import {
  type PlotomicsData,
  type PlotomicsFactory,
  type PlotomicsInstance,
  type PlotomicsTheme,
  type Column,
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
  PALETTE_20,
  OKABE_ITO,
  fitZeroTicks,
  formatTicks,
  formatValue,
  type LegendBox,
  type LegendItem,
  type LegendHandle,
  type LegendPosition,
  type LegendSpec,
  layoutLegend,
  drawLegend,
  createEmphasis,
  fromLegend,
  FADED_OPACITY,
  addHalo,
  axisStyle,
} from "../core/index.js";
import { type TitleOptions, withTitles } from "../core/titles.js";
import { guardDestroy } from "../core/dom.js";
import {
  canvasColours,
  hideUnreadableColours,
  setCanvasColour,
} from "../core/paint.js";

export interface OncoplotOptions extends TitleOptions {
  /** Fraction of a cell's width left blank between columns, in [0, 0.5). */
  cellGapX: number;
  /** Fraction of a cell's height left blank between rows, in [0, 0.5). */
  cellGapY: number;
  /**
   * Widest a cell gets, in CSS pixels. Without a cap, a few samples would
   * stretch each cell across a large share of the width. The grid then
   * ends short of the right edge, and the frequency bars follow it. `null`
   * or `Infinity` turns the cap off, and any value other than a positive
   * number gives the default, 48.
   */
  maxCellWidth: number | null;
  /**
   * Tallest a cell gets, in CSS pixels. Without a cap, a few genes would
   * make each row a tall block. The strips, the sample count and the
   * legend then move up to sit under the grid. `null` or `Infinity` turns
   * the cap off, and any value other than a positive number gives the
   * default, 32.
   */
  maxCellHeight: number | null;
  /** Draw the per-sample burden barplot above the grid. */
  showBurden: boolean;
  /** Draw the per-gene frequency barplot to the right of the grid. */
  showFrequency: boolean;
  /** Draw the clinical annotation strips below the grid. */
  showAnnotations: boolean;
  /** Draw the alteration-class legend. */
  showLegend: boolean;
  /**
   * Where the legend goes: "bottom" (the default), in rows under the sample
   * count; "top", in rows above the burden bars; "right", in a column right
   * of the frequency bars; or "none". It lists the alteration classes, then
   * the levels of each annotation strip after the strip's name. Above or
   * below the plot it takes at most a fifth of the height, and at the right
   * at most a quarter of the width; entries past the room are counted in a
   * "+N more" entry. Hovering a class fades the cells of the other classes.
   * A click on a class, or on a cell, keeps its class picked out until a
   * second click on it or a click on empty space.
   */
  legendPosition: LegendPosition;
  /** Fill for a gene x sample cell with no alteration. */
  emptyColor: string;
  burdenColor: string;
  frequencyColor: string;
  /**
   * Axis label under the grid, after the number of samples: "20 samples".
   * The default "samples" reads "1 sample" for one; a label set here is
   * written as given.
   */
  xLabel: string;
  /** Label for the burden axis. */
  burdenLabel: string;
  /**
   * Write each sample's name under its column, below the annotation
   * strips. The names are drawn only when the cells are wide enough: every
   * name when a cell is as wide as the label size and 2 px, every second,
   * third or fourth name when the cells are a little narrower, and none past
   * that. Off by default.
   */
  showSampleLabels: boolean;
  theme: Partial<PlotomicsTheme>;
}

/** Default caps on the cell size, in CSS pixels (see `maxCellWidth`). */
const MAX_CELL_W = 48;
const MAX_CELL_H = 32;

export const defaultOncoplotOptions: OncoplotOptions = {
  cellGapX: 0.12,
  cellGapY: 0.16,
  maxCellWidth: MAX_CELL_W,
  maxCellHeight: MAX_CELL_H,
  showBurden: true,
  showFrequency: true,
  showAnnotations: true,
  showLegend: true,
  legendPosition: "bottom",
  emptyColor: "#EFE9DC",
  burdenColor: "#0E7175",
  frequencyColor: "#ED773C",
  xLabel: "samples",
  burdenLabel: "alterations",
  showSampleLabels: false,
  theme: {},
};

export interface OncoplotAnnotation {
  /** The track's name. A missing name, null, reads "NA". */
  name: string | null;
  /** The level names, in code order. A missing level, null, reads "NA". */
  levels: (string | null)[];
  /**
   * 0-based level code per sample. A negative or out-of-range code draws a
   * blank.
   */
  codes: ArrayLike<number>;
  colors?: string[];
}

const SVG_NS = "http://www.w3.org/2000/svg";
/** Smallest height of one clinical annotation strip, in CSS pixels. */
const ANN_ROW_H = 18;
/** Gap between the grid and the annotation strips. */
const ANN_GAP = 6;
/** Smallest width of the gene label column. */
const GENE_LABEL_W = 96;
/** Gap between the bottom of the burden bars and the grid. */
const BURDEN_GAP = 6;
/** Gap between the burden axis title and its tick labels. */
const TITLE_GAP = 6;
/** Gap between the strips, or the grid, and the sample names under them. */
const SAMPLE_GAP = 4;
/** Height of the capital letters of a text, as a share of its size. */
const CAP = 0.72;
/**
 * Room a line of text takes above and below its baseline, as a share of its
 * size. This covers the font box of the common system fonts.
 */
const ASCENT = 1.08;
const DESCENT = 0.26;
/** Text sizes of the default theme, for a layout computed without a theme. */
const DEFAULT_SIZES = textSizes(defaultTheme);

/**
 * Room a legend under the plot takes besides its own height: 13 px between
 * it and the sample count, and 3 px under it.
 */
const LEGEND_BOTTOM_ROOM = 16;
const LEGEND_BOTTOM_FOOT = 3;
/** Space between a legend above the plot and the burden bars, in px. */
const LEGEND_TOP_GAP = 6;
/** Space between the frequency bars and a legend at the right, in px. */
const LEGEND_RIGHT_GAP = 12;
/** Widest a legend at the right gets, as a share of the width. */
const LEGEND_RIGHT_SHARE = 0.25;
/** Space between two legends one under the other at the right, in px. */
const LEGEND_STACK_GAP = 8;
/** Largest share of the height a legend above or below the plot takes. */
const LEGEND_ROW_SHARE = 0.2;
/** The class for a gene and sample altered in two or more different ways. */
const MULTI_HIT = "Multi-hit";
const MULTI_HIT_COLOR = "#3A3A3A";
/**
 * Fixed colors for the alteration classes that MAF files, VEP, cBioPortal
 * and copy-number calls name, keyed by {@link classKey}. Such a class keeps
 * its color from plot to plot, whatever the other classes are.
 */
const CLASS_COLOR_NAMES: [string, string[]][] = [
  ["#009E73", ["missense mutation", "missense", "missense variant"]],
  [
    "#D55E00",
    [
      "nonsense mutation",
      "nonsense",
      "stop gained",
      "truncating",
      "truncating mutation",
    ],
  ],
  [
    "#6A3D9A",
    [
      "frame shift del",
      "frameshift del",
      "frame shift deletion",
      "frameshift deletion",
      "frame shift",
      "frameshift",
      "frameshift variant",
    ],
  ],
  [
    "#CAB2D6",
    [
      "frame shift ins",
      "frameshift ins",
      "frame shift insertion",
      "frameshift insertion",
    ],
  ],
  [
    "#E69F00",
    [
      "splice site",
      "splice",
      "splice region",
      "splice site variant",
      "splice region variant",
      "splice acceptor variant",
      "splice donor variant",
    ],
  ],
  [
    "#8C510A",
    [
      "in frame del",
      "inframe del",
      "in frame deletion",
      "inframe deletion",
      "in frame",
      "inframe",
      "in frame indel",
      "inframe indel",
    ],
  ],
  [
    "#BF812D",
    ["in frame ins", "inframe ins", "in frame insertion", "inframe insertion"],
  ],
  ["#CC79A7", ["nonstop mutation", "nonstop", "stop lost"]],
  ["#56B4E9", ["translation start site", "start lost"]],
  [MULTI_HIT_COLOR, ["multi hit"]],
  ["#B2182B", ["amplification", "amp", "amplified"]],
  ["#F4A582", ["gain"]],
  [
    "#2166AC",
    ["deep deletion", "deletion", "del", "homdel", "homozygous deletion"],
  ],
  ["#92C5DE", ["shallow deletion", "loss", "hetloss"]],
  ["#E7298A", ["fusion", "structural variant", "sv"]],
  // The classes of a MAF that change no protein, as an unfiltered MAF has
  // them, and their VEP names.
  ["#7F7F7F", ["silent", "synonymous", "synonymous variant"]],
  [
    "#01665E",
    ["3'utr", "3' utr", "3 prime utr", "3 prime utr variant", "3utr"],
  ],
  [
    "#4FB3A6",
    ["5'utr", "5' utr", "5 prime utr", "5 prime utr variant", "5utr"],
  ],
  ["#B2DF8A", ["intron", "intronic", "intron variant"]],
  ["#FFD92F", ["rna", "non coding transcript exon variant"]],
  ["#7570B3", ["igr", "intergenic", "intergenic region", "intergenic variant"]],
  ["#73731F", ["3'flank", "3' flank", "downstream gene variant"]],
  ["#B5B55A", ["5'flank", "5' flank", "upstream gene variant"]],
];
const CLASS_COLORS = new Map<string, string>(
  CLASS_COLOR_NAMES.flatMap(([color, names]) =>
    names.map((n): [string, string] => [n, color]),
  ),
);
/**
 * Default colors for annotation strips: Tableau 10, then the pale half of
 * PALETTE_20, 19 colors in all. The first ten are strong enough to read on a
 * thin strip.
 */
const ANNOTATION_PALETTE = [
  "#4E79A7",
  "#F28E2B",
  "#E15759",
  "#76B7B2",
  "#59A14F",
  "#EDC948",
  "#B07AA1",
  "#FF9DA7",
  "#9C755F",
  "#BAB0AC",
  ...PALETTE_20.slice(9, 18),
];

/** How far below a line a text's baseline goes to centre the text on it. */
function midline(size: number): number {
  return size * 0.35;
}

/**
 * Where the text around the grid goes for the given text sizes, and the size
 * of the parts that hold text.
 */
function oncoText(s: TextSizes) {
  const countY = Math.ceil(ASCENT * s.axisTitle) + 1;
  return {
    /**
     * Top of the tallest burden bar, from the top of the plot: the top tick
     * label, centred on it, stays inside the plot.
     */
    barTop: Math.ceil(ASCENT * s.label - midline(s.label)),
    /**
     * Smallest burden panel: bars tall enough for two tick labels, and for
     * the axis title beside them.
     */
    minBurdenH:
      Math.ceil(ASCENT * s.label) +
      Math.ceil(DESCENT * s.label + ASCENT * s.axisTitle) +
      9,
    /** Height of one annotation strip, which holds its name. */
    annRowH: Math.max(ANN_ROW_H, Math.ceil(s.label + 2)),
    /** Baseline of the sample count, below the grid and the strips. */
    countY,
    /** Room under the grid and the strips for the sample count. */
    bottomAxis: Math.ceil(countY + DESCENT * s.axisTitle) + 2,
    /** Height of one legend row. */
    legendRowH: Math.round(s.label + 4),
  };
}

// ---------------------------------------------------------------------------
// Pure helpers (unit-tested without a GPU; see test/oncoplot.test.ts)
// ---------------------------------------------------------------------------

export interface OncoplotLayout {
  /** Left edge of the grid (gene labels live to the left of it). */
  left: number;
  /** Top edge of the grid (the burden barplot sits above it). */
  top: number;
  /** Grid width and height in CSS pixels. */
  gridW: number;
  gridH: number;
  /** Width reserved for the right-hand frequency barplot (0 when hidden). */
  freqW: number;
  /** Height reserved for the top burden barplot (0 when hidden). */
  burdenH: number;
  /** Vertical extent of the annotation strips (0 when hidden or absent). */
  annH: number;
  /** Height of one annotation strip. */
  annRowH: number;
  cellW: number;
  cellH: number;
  /**
   * Height the grid leaves unused when its cells stop at `maxCellHeight`.
   * The legend moves up by it, to sit under the sample count.
   */
  slackH: number;
  /** Height of the sample names under the strips (0 when not drawn). */
  sampleLabelH: number;
}

/** The size of the legend {@link layoutOncoplot} keeps room for. */
export interface OncoplotLegendSize {
  /** Where the legend goes; "none" takes no room. */
  position: LegendPosition;
  /** Its width and height in px; a legend of 0 x 0 takes no room. */
  width: number;
  height: number;
}

/**
 * The cap a `maxCellWidth` or `maxCellHeight` option sets, in px: a positive
 * finite number as it is, Infinity for no cap when the option is `null` or
 * `Infinity`, and `fallback` for any other value.
 */
export function cellCap(value: unknown, fallback: number): number {
  if (value === null || value === Number.POSITIVE_INFINITY) {
    return Number.POSITIVE_INFINITY;
  }
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    return value;
  }
  return fallback;
}

/**
 * Height of the burden panel in an element `height` px tall: 72 px, or 14%
 * of a shorter element, but never less than its text needs.
 */
export function burdenPanelHeight(
  height: number,
  sizes: TextSizes = DEFAULT_SIZES,
): number {
  const t = oncoText(sizes);
  return Math.min(
    Math.max(72, t.minBurdenH),
    Math.max(t.minBurdenH, height * 0.14),
  );
}

/**
 * The burden axis for burdens up to `max` in a panel `panelH` px tall:
 * `length`, the height of a bar at `top`, and round ticks from 0, as many as
 * fit without crowding (see {@link fitZeroTicks}). With `integer`, for
 * burdens that are all whole numbers, the steps are whole numbers too. The
 * bars are scaled against `top`, the round value at the top of the axis.
 */
export function burdenAxis(
  max: number,
  panelH: number,
  integer: boolean,
  sizes: TextSizes = DEFAULT_SIZES,
): { ticks: number[]; top: number; step: number; length: number } {
  const length = Math.max(0, panelH - BURDEN_GAP - oncoText(sizes).barTop);
  const axis = fitZeroTicks(max, length, {
    integer,
    maxCount: 4,
    minGapPx: sizes.label + 5,
    endGapPx: sizes.label + 2,
  });
  return { ...axis, length };
}

/**
 * A class name as {@link fixedClassColor} looks it up: in lower case, with
 * each run of spaces, underscores and hyphens read as one space. So
 * "Missense_Mutation", "missense mutation" and "Missense-Mutation" match.
 */
export function classKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/[\s_-]+/g, " ")
    .trim();
}

/**
 * The fixed color of a common alteration class, such as "Missense_Mutation",
 * "Frame_Shift_Del", "Amplification" or "Multi-hit", and undefined for any
 * other class.
 */
export function fixedClassColor(
  name: string | null | undefined,
): string | undefined {
  return typeof name === "string"
    ? CLASS_COLORS.get(classKey(name))
    : undefined;
}

/** Whether a class is Multi-hit, in any spelling, such as maftools' "Multi_Hit". */
function isMultiHit(name: string | null | undefined): boolean {
  return typeof name === "string" && classKey(name) === "multi hit";
}

/** A hex colour as OKLab, or null for any other value. */
function oklab(hex: string): [number, number, number] | null {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim())?.[1];
  if (!m) return null;
  const [r, g, b] = [0, 2, 4].map((i) => {
    const s = Number.parseInt(m.slice(i, i + 2), 16) / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const mm = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * mm - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * mm + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * mm - 0.808675766 * s,
  ];
}

/**
 * How different two hex colours look: the distance between them in OKLab,
 * where 0.02 is about the least difference people see. Infinity when
 * either is not a six-digit hex colour.
 */
export function colorDistance(a: string, b: string): number {
  const p = oklab(a);
  const q = oklab(b);
  if (!p || !q) return Number.POSITIVE_INFINITY;
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
}

/**
 * Two class colours closer than this read as one colour. The closest two
 * fixed colours, the vermillion of nonsense mutations and the tan of
 * in-frame insertions, differ by this much.
 */
const NEAR_COLOR = 0.08;

let spareColors: string[] | null = null;
/**
 * The colours for classes with no fixed colour, in the order they take
 * them: those of Okabe-Ito and then of PALETTE_20 at least NEAR_COLOR from
 * every fixed colour and from each other first, and then the others but
 * the fixed colours themselves, so a class past the distinct ones takes a
 * colour close to another before any colour repeats.
 */
export function spareClassColors(): string[] {
  if (spareColors) return [...spareColors];
  const fixed = CLASS_COLOR_NAMES.map(([color]) => color);
  const far: string[] = [];
  const near: string[] = [];
  for (const c of [...OKABE_ITO, ...PALETTE_20]) {
    if (fixed.some((f) => f.toLowerCase() === c.toLowerCase())) continue;
    const clear = [...fixed, ...far].every(
      (f) => colorDistance(c, f) >= NEAR_COLOR,
    );
    (clear ? far : near).push(c);
  }
  spareColors = [...far, ...near];
  return [...spareColors];
}

/**
 * Colors for the alteration classes, when the data gives none.
 *
 * With no `palette`, each common class (see {@link fixedClassColor}) takes its
 * fixed color, so it keeps it from plot to plot. Every other class, and a
 * second class with the same fixed color, takes the next spare color (see
 * {@link spareClassColors}), which no fixed color is close to.
 *
 * A `palette`, the theme's `categorical`, goes to the classes in order.
 * "Multi-hit", in any spelling, such as maftools' "Multi_Hit", is then dark
 * grey and takes no color of it.
 */
export function defaultClassColors(
  classes: readonly (string | null)[],
  palette?: readonly string[],
): string[] {
  if (palette?.length) {
    const pal = categoricalColors(
      palette,
      classes.filter((c) => !isMultiHit(c)).length,
    );
    let k = 0;
    return classes.map((c) =>
      isMultiHit(c) ? MULTI_HIT_COLOR : (pal[k++] as string),
    );
  }
  const spare = spareClassColors();
  const used = new Set<string>();
  let k = 0;
  return classes.map((c) => {
    const color = fixedClassColor(c);
    if (color && !used.has(color)) {
      used.add(color);
      return color;
    }
    return spare[k++ % spare.length] as string;
  });
}

/**
 * Split the container into the five oncoplot regions. Pure arithmetic so the
 * geometry can be asserted without a canvas. The cells stop at `maxCellWidth`
 * and `maxCellHeight`, or at the defaults when those are left out, so a small
 * grid ends short of the room it has.
 *
 * With `legend`, the legend takes the room of its size where it goes: under
 * the sample count, above the burden bars, or right of the frequency bars,
 * and `legendRows` is not read. Without it, `legendRows` rows of legend go
 * under the sample count.
 */
export function layoutOncoplot(
  width: number,
  height: number,
  nrows: number,
  ncols: number,
  nAnnotations: number,
  opts: Pick<
    OncoplotOptions,
    "showBurden" | "showFrequency" | "showAnnotations" | "showLegend"
  > &
    Partial<Pick<OncoplotOptions, "maxCellWidth" | "maxCellHeight">>,
  geneLabelW = GENE_LABEL_W,
  /** Rows of legend entries; the legend wraps, so it can need several. */
  legendRows = 1,
  /** Text sizes; those of the default theme when omitted. */
  sizes: TextSizes = DEFAULT_SIZES,
  /** Height of the sample names under the strips; none when omitted. */
  sampleLabelH = 0,
  /** The size of the legend and where it goes; see above. */
  legend?: OncoplotLegendSize,
): OncoplotLayout {
  const t = oncoText(sizes);
  const burdenH = opts.showBurden ? burdenPanelHeight(height, sizes) : 0;
  const freqW = opts.showFrequency ? 96 : 0;
  const annCount = opts.showAnnotations ? nAnnotations : 0;
  const annH = annCount > 0 ? ANN_GAP + annCount * t.annRowH : 0;
  const shown =
    opts.showLegend && legend && legend.width > 0 && legend.height > 0
      ? legend
      : null;
  let legendH = 0;
  if (legend) {
    if (shown?.position === "bottom") {
      legendH = LEGEND_BOTTOM_ROOM + shown.height;
    }
  } else if (opts.showLegend) {
    legendH = 16 + Math.max(1, legendRows) * t.legendRowH;
  }
  const legendTop =
    shown?.position === "top" ? shown.height + LEGEND_TOP_GAP : 0;
  const legendRight =
    shown?.position === "right" ? shown.width + LEGEND_RIGHT_GAP : 0;
  const bottomAxis = t.bottomAxis;

  const left = geneLabelW;
  const top = legendTop + burdenH;
  const fullW = Math.max(1, width - left - freqW - 8 - legendRight);
  const fullH = Math.max(
    1,
    height - top - annH - sampleLabelH - legendH - bottomAxis,
  );
  // A few samples or genes would stretch each cell into a block, so the
  // cells stop at their caps and the grid ends short of the room it has.
  const capW = cellCap(opts.maxCellWidth, MAX_CELL_W);
  const capH = cellCap(opts.maxCellHeight, MAX_CELL_H);
  const gridW = ncols > 0 && fullW / ncols > capW ? capW * ncols : fullW;
  const gridH = nrows > 0 && fullH / nrows > capH ? capH * nrows : fullH;

  return {
    left,
    top,
    gridW,
    gridH,
    freqW,
    burdenH,
    annH,
    annRowH: t.annRowH,
    cellW: gridW / Math.max(1, ncols),
    cellH: gridH / Math.max(1, nrows),
    slackH: fullH - gridH,
    sampleLabelH,
  };
}

/**
 * Which sample names to draw under columns `cellPx` wide: every one when a
 * cell is at least `minPx` wide, every k-th one when the cells are a little
 * narrower, and none past every 4th, where a name would no longer say which
 * column it names. The rule the heatmap labels its columns by. Returns k,
 * or 0 for none.
 */
export function sampleLabelEvery(
  cellPx: number,
  minPx = DEFAULT_SIZES.label + 2,
): number {
  if (!(cellPx > 0)) return 0;
  const k = Math.ceil(minPx / cellPx - 1e-9);
  return k <= 4 ? Math.max(1, k) : 0;
}

/**
 * Whether the "0" of the burden axis, just above the grid, keeps clear of
 * the name of the first gene, centred on rows `cellH` px tall. Below about
 * 13 px rows at the default text size the two touch, and the "0" is left
 * out; its gridline stays.
 */
export function burdenZeroFits(
  cellH: number,
  sizes: TextSizes = DEFAULT_SIZES,
): boolean {
  // The digits sit on their baseline and the capitals of the gene name
  // reach CAP of the size above its own; 3 px stay between them.
  return cellH / 2 + BURDEN_GAP - CAP * sizes.label >= 3;
}

/**
 * The y of the middle of the burden axis title, given the y of each tick
 * label, bottom first, and the middle of the panel: halfway between the two
 * ticks nearest the middle, the upper pair on a tie, so the title never
 * sits level with a tick label and reads as one with it, such as
 * "alterations 5". With fewer than two ticks, the middle of the panel.
 */
export function burdenTitleY(tickYs: readonly number[], mid: number): number {
  let best = mid;
  let bestD = Number.POSITIVE_INFINITY;
  for (let i = 0; i + 1 < tickYs.length; i += 1) {
    const y = ((tickYs[i] as number) + (tickYs[i + 1] as number)) / 2;
    const d = Math.abs(y - mid);
    if (d < bestD - 1e-9 || (Math.abs(d - bestD) <= 1e-9 && y < best)) {
      best = y;
      bestD = d;
    }
  }
  return best;
}

/**
 * Largest value in a numeric column, floored at 1 so bar scales never divide by
 * zero on an all-zero column.
 */
export function columnMax(col: Column | undefined): number {
  if (!col || col.length === 0) return 1;
  let m = 0;
  for (let i = 0; i < col.length; i += 1) {
    const v = (col as ArrayLike<number>)[i] as number;
    if (v > m) m = v;
  }
  return m > 0 ? m : 1;
}

/**
 * Pick which row labels to draw. When rows are at least `minSpacing` px tall
 * every gene is labelled; when they are shorter, every k-th row is, with k
 * chosen so labelled rows keep a `minSpacing` gap. The tooltip names every
 * gene. Returning an explicit set keeps the decision testable.
 */
export function visibleRowLabels(
  nrows: number,
  cellH: number,
  minSpacing = 9,
): Set<number> {
  const out = new Set<number>();
  if (!(cellH > 0)) return out;
  const every = Math.max(1, Math.ceil(minSpacing / cellH));
  for (let r = 0; r < nrows; r += every) out.add(r);
  return out;
}

/** A legend placed by {@link stackLegends}. */
export interface StackedLegend {
  /** The legend, laid out by `layoutLegend`. */
  box: LegendBox;
  /** Its top edge, in px from the top of the block. */
  y: number;
  /** The position of its spec in the list given. */
  index: number;
}

/**
 * Lay out `specs`, each a legend of its own, such as the alteration classes
 * and then the levels of each annotation strip, one under the other in a
 * block `maxWidth` px wide and `maxHeight` px tall, with `gap` px between
 * two of them. Each is laid out by `layoutLegend` in the room the ones
 * before it leave, so the last one placed counts the entries past the
 * room in its "+N more" entry. A legend with no room, or whose labels the
 * width cannot show, is left out, and its entries are counted in that
 * "+N more" entry too, when the last legend has room for it. Returns the
 * legends placed and the size of the block, 0 x 0 for none.
 */
export function stackLegends(
  specs: readonly Omit<LegendSpec, "maxWidth" | "maxHeight">[],
  maxWidth: number,
  maxHeight: number,
  gap: number,
): { legends: StackedLegend[]; width: number; height: number } {
  const legends: StackedLegend[] = [];
  let width = 0;
  let height = 0;
  // The entries of the legends left out, the entry for missing values
  // included.
  const left: LegendItem[] = [];
  const leaveOut = (spec: (typeof specs)[number]) => {
    left.push(...spec.items);
    if (spec.missing) left.push(spec.missing);
  };
  specs.forEach((spec, index) => {
    const y = legends.length ? height + gap : 0;
    const room = maxHeight - y;
    if (!(room > 0) || !(maxWidth > 0)) {
      leaveOut(spec);
      return;
    }
    const box = layoutLegend({ ...spec, maxWidth, maxHeight: room });
    if (!(box.width > 0) || !(box.height > 0)) {
      leaveOut(spec);
      return;
    }
    legends.push({ box, y, index });
    width = Math.max(width, box.width);
    height = y + box.height;
  });
  const last = legends[legends.length - 1];
  const spec = last ? specs[last.index] : undefined;
  if (last && spec && left.length) {
    // The last legend lists its own entries, as many as fit, and counts
    // the rest with those left out.
    const own = spec.items.length;
    const box = layoutLegend({
      ...spec,
      items: [...spec.items, ...left],
      max: Math.min(spec.max ?? own, own),
      maxWidth,
      maxHeight: maxHeight - last.y,
    });
    if (box.width > 0 && box.height > 0) {
      last.box = box;
      width = Math.max(0, ...legends.map((l) => l.box.width));
      height = last.y + box.height;
    }
  }
  return { legends, width, height };
}

/** Map a grid pixel back to a (row, col) cell, or null when outside the grid. */
export function hitTest(
  px: number,
  py: number,
  layout: OncoplotLayout,
  nrows: number,
  ncols: number,
): { row: number; col: number } | null {
  const cx = px - layout.left;
  const cy = py - layout.top;
  if (cx < 0 || cy < 0 || cx >= layout.gridW || cy >= layout.gridH) return null;
  const col = Math.floor(cx / layout.cellW);
  const row = Math.floor(cy / layout.cellH);
  if (row < 0 || row >= nrows || col < 0 || col >= ncols) return null;
  return { row, col };
}

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

const createUntitled: PlotomicsFactory<OncoplotOptions> = (el, initial) => {
  let opts: OncoplotOptions = mergeOptions(
    defaultOncoplotOptions,
    initial.options,
  );
  let theme = resolveTheme(opts.theme);
  let sizes = textSizes(theme);
  let data: PlotomicsData = initial.data ?? { columns: {} };

  let width = 0;
  let height = 0;
  let layout = layoutOncoplot(0, 0, 1, 1, 0, opts);
  /** The legends of the last render and the corner of their block. */
  let legend: {
    position: LegendPosition;
    legends: StackedLegend[];
    x: number;
    y: number;
  } | null = null;
  /** The class legend drawn last; null with none. */
  let legendShown: LegendHandle | null = null;
  /**
   * The class picked out from the legend or by a click on a cell, by its
   * code as text, whose cells keep their colour while the others fade. A
   * change draws the altered cells again over the copy of the grid under
   * them and sets the legend's opacities, leaving the legend's elements in
   * place, so the one under the pointer stays the same element. While
   * `quiet`, as when new data clears it, nothing is drawn.
   */
  let quiet = false;
  const emphasis = createEmphasis((active) => {
    if (quiet) return;
    paintCells();
    legendShown?.setActive(active);
  });
  /**
   * The grid as the last render drew it under its altered cells: the
   * background and the empty cells, in device px, with the corner it goes
   * back to on the canvas. Null before a render that drew a grid.
   */
  let gridBase: { canvas: HTMLCanvasElement; x: number; y: number } | null =
    null;
  const baseCanvas = document.createElement("canvas");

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

  // ---- data accessors ----
  const nrows = () => (data.meta?.nrows as number) ?? 0;
  const ncols = () => (data.meta?.ncols as number) ?? 0;
  const genes = () => (data.meta?.genes as string[]) ?? [];
  const samples = () => (data.meta?.samples as string[]) ?? [];
  const classes = () => (data.meta?.classes as (string | null)[]) ?? [];
  const annotations = () =>
    (data.meta?.annotations as OncoplotAnnotation[]) ?? [];
  function classColors(): string[] {
    const given = data.meta?.classColors as string[] | undefined;
    if (given?.length) return given;
    // A palette set in the theme goes to the classes in order; without
    // one, common classes take their fixed colours. The resolved theme
    // has the colours of a palette set by name.
    return defaultClassColors(
      classes(),
      opts.theme.categorical?.length ? theme.categorical : undefined,
    );
  }
  /**
   * Colors for each annotation strip. Without given colors, the strips use a
   * palette of their own, and each strip continues it after the strips
   * before. Strips with 19 levels or fewer in total therefore share no color;
   * past 19, the palette starts again.
   */
  function annPalettes(): string[][] {
    let next = 0;
    return annotations().map((a) => {
      if (a.colors?.length) return a.colors;
      const cols = a.levels.map(
        (_, i) =>
          ANNOTATION_PALETTE[(next + i) % ANNOTATION_PALETTE.length] as string,
      );
      next += a.levels.length;
      return cols;
    });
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
   * The legends, in square swatches: the classes, keyed by their codes,
   * then each shown annotation strip, titled with its name.
   */
  function legendSpecs(
    position: LegendPosition,
  ): Omit<LegendSpec, "maxWidth" | "maxHeight">[] {
    const cols = classColors();
    const specs: Omit<LegendSpec, "maxWidth" | "maxHeight">[] = [
      {
        // A missing class (null) reads "NA", as a missing level does.
        items: classes().map((c, i) => ({
          key: String(i + 1),
          label: c ?? "NA",
          color: cols[i] ?? theme.foreground,
        })),
        position,
        shape: "square",
        theme,
      },
    ];
    if (opts.showAnnotations) {
      const palettes = annPalettes();
      annotations().forEach((a, k) => {
        const pal = palettes[k] as string[];
        // A missing name or level (null) reads "NA".
        specs.push({
          items: a.levels.map((lv, i) => ({
            key: `${k}:${i}`,
            label: lv ?? "NA",
            color: pal[i % pal.length] as string,
          })),
          position,
          title: a.name ?? "NA",
          shape: "square",
          theme,
        });
      });
    }
    return specs;
  }

  function labelWidth(s: string): number {
    return textWidth(s, sizes.label, theme.fontFamily);
  }
  /** `s` cut with an ellipsis to fit `maxW` px at `size`. */
  function fit(
    s: string,
    maxW: number,
    size = sizes.label,
    style = "",
  ): string {
    return fitText(s, maxW, size, theme.fontFamily, style);
  }
  /**
   * Width of the gene label column: wide enough for the gene names, the
   * strip names and the burden axis text, and at least 96 px.
   */
  function geneLabelWidth(): number {
    let w = 0;
    for (const g of genes()) {
      w = Math.max(
        w,
        textWidth(g ?? "", sizes.label, theme.fontFamily, "italic"),
      );
    }
    if (opts.showAnnotations) {
      for (const a of annotations()) {
        w = Math.max(w, labelWidth(a.name ?? "NA"));
      }
    }
    const burden = burdenScale();
    if (burden) {
      // The axis title sits left of the tick labels.
      w = Math.max(
        w,
        textWidth(opts.burdenLabel, sizes.axisTitle, theme.fontFamily) +
          TITLE_GAP +
          burden.labelW,
      );
    }
    return Math.max(
      GENE_LABEL_W,
      Math.min(Math.ceil(w) + 12, Math.floor(width * 0.4)),
    );
  }
  /**
   * The burden axis at the current size, with its tick labels and the width
   * of the widest; null with no burden panel or no burden.
   */
  function burdenScale() {
    const tmb = data.columns.tmb as ArrayLike<number> | undefined;
    if (!opts.showBurden || !tmb) return null;
    let integer = true;
    for (let i = 0; i < tmb.length; i += 1) {
      if (!Number.isInteger(tmb[i])) {
        integer = false;
        break;
      }
    }
    const axis = burdenAxis(
      columnMax(tmb),
      burdenPanelHeight(height, sizes),
      integer,
      sizes,
    );
    const labels = formatTicks(axis.ticks, axis.step);
    const labelW = labels.reduce((m, s) => Math.max(m, labelWidth(s)), 0);
    return { ...axis, labels, labelW };
  }
  /**
   * Height of the sample names under the strips for cells `cellW` px wide:
   * the longest name and the gaps around it, at most a fifth of the height;
   * 0 when the names are not drawn.
   */
  function sampleBand(cellW: number): number {
    if (!opts.showSampleLabels || ncols() === 0) return 0;
    if (!sampleLabelEvery(cellW, sizes.label + 2)) return 0;
    let w = 0;
    for (const s of samples()) w = Math.max(w, labelWidth(s ?? ""));
    if (!(w > 0)) return 0;
    return Math.min(Math.ceil(w) + SAMPLE_GAP + 2, Math.floor(height * 0.2));
  }
  /**
   * Length of the longest frequency bar, leaving room after it for its
   * value.
   */
  function freqUsable(freq: ArrayLike<number>): number {
    const room = labelWidth(`${fmtPct(columnMax(freq))}%`) + 10;
    return layout.freqW - Math.max(44, Math.ceil(room));
  }
  /**
   * The legends laid out for `position`, one under the other. Above or
   * below the plot they take rows as wide as the room right of the gene
   * names, at most a fifth of the height or the room a grid at its cell caps
   * leaves; at the right, a column at most a quarter of the width, as tall
   * as the room beside the grid.
   */
  function layoutLegends(position: LegendPosition) {
    const specs = legendSpecs(position);
    if (position === "right") {
      const above = opts.showBurden ? burdenPanelHeight(height, sizes) : 0;
      return stackLegends(
        specs,
        Math.floor(width * LEGEND_RIGHT_SHARE),
        height - above,
        LEGEND_STACK_GAP,
      );
    }
    const rowH = oncoText(sizes).legendRowH;
    return stackLegends(
      specs,
      Math.max(1, width - geneLabelWidth() - 8),
      Math.max(rowH, height * LEGEND_ROW_SHARE, spareHeight(position)),
      0,
    );
  }
  /**
   * The height that a grid at its cell caps leaves free with no legend, less
   * the gap a legend above or below the plot keeps. A legend that fills it
   * leaves the grid its size.
   */
  function spareHeight(position: LegendPosition): number {
    const none = { position: "none", width: 0, height: 0 } as const;
    const frame = (sampleH: number) =>
      layoutOncoplot(
        width,
        height,
        nrows(),
        ncols(),
        annotations().length,
        opts,
        geneLabelWidth(),
        1,
        sizes,
        sampleH,
        none,
      );
    let bare = frame(0);
    const sampleH = sampleBand(bare.cellW);
    if (sampleH > 0) bare = frame(sampleH);
    const gap = position === "top" ? LEGEND_TOP_GAP : LEGEND_BOTTOM_ROOM;
    return Math.floor(bare.slackH - gap);
  }

  // ---- pointer ----
  const lastPointer = { x: 0, y: 0 };
  /** The code of the class of the cell under a point; 0 for none. */
  function codeAt(px: number, py: number): number {
    const hit = hitTest(px, py, layout, nrows(), ncols());
    const codes = data.columns.codes as ArrayLike<number> | undefined;
    if (!hit || !codes) return 0;
    const code = codes[hit.row * ncols() + hit.col] as number;
    return code > 0 && code <= classes().length ? code : 0;
  }
  function onMove(e: MouseEvent) {
    lastPointer.x = e.clientX;
    lastPointer.y = e.clientY;
    // The legend reports the entry under the pointer itself.
    if (fromLegend(e)) {
      tooltip.hide();
      return;
    }
    const { x: px, y: py } = plot.pointer(e.clientX, e.clientY);
    const hit = hitTest(px, py, layout, nrows(), ncols());
    // A cell of a class can be clicked to pick its class out.
    canvas.style.cursor = codeAt(px, py) > 0 ? "pointer" : "";
    if (!hit) {
      // An annotation strip: name the sample and its value there. A burden
      // or frequency bar: what the bar counts.
      const ann = annotationAt(px, py);
      const bar = ann ? null : barTip(px, py);
      if (ann) {
        tooltip.show(
          `<b>${esc(ann.sample)}</b><br/>${esc(ann.name)}: ${esc(ann.value)}`,
          lastPointer.x,
          lastPointer.y,
        );
      } else if (bar) {
        tooltip.show(bar, lastPointer.x, lastPointer.y);
      } else {
        tooltip.hide();
      }
      return;
    }
    const codes = data.columns.codes as ArrayLike<number> | undefined;
    const code = codes ? (codes[hit.row * ncols() + hit.col] as number) : 0;
    // A missing class (null) reads "NA", as in the legend.
    const named = code > 0 ? classes()[code - 1] : undefined;
    const cls =
      code > 0
        ? named === null
          ? "NA"
          : (named ?? "altered")
        : "no alteration";
    const g = genes()[hit.row] ?? `row ${hit.row}`;
    const s = samples()[hit.col] ?? `col ${hit.col}`;
    tooltip.show(
      `<b>${esc(g)}</b><br/>${esc(s)}<br/>${esc(cls)}`,
      lastPointer.x,
      lastPointer.y,
    );
  }
  /** The unit of a count of samples: "samples", or "sample" for one. */
  function sampleUnit(n: number): string {
    return n === 1 && opts.xLabel === defaultOncoplotOptions.xLabel
      ? "sample"
      : opts.xLabel;
  }
  /**
   * The tooltip of the burden bar or the frequency bar under a point, as
   * HTML, or null. Over the burden panel, the sample, its burden and the
   * altered cells of its column by class; over the frequency bars, the
   * gene and the samples altered in it.
   */
  function barTip(px: number, py: number): string | null {
    const R = nrows();
    const C = ncols();
    const codes = data.columns.codes as ArrayLike<number> | undefined;
    const cx = px - layout.left;
    if (
      layout.burdenH > 0 &&
      py >= layout.top - layout.burdenH &&
      py < layout.top &&
      cx >= 0 &&
      cx < layout.gridW
    ) {
      const tmb = data.columns.tmb as ArrayLike<number> | undefined;
      const col = Math.floor(cx / layout.cellW);
      if (!tmb || col < 0 || col >= C) return null;
      const lines = [
        `<b>${esc(samples()[col] ?? `col ${col}`)}</b>`,
        `${esc(opts.burdenLabel)}: ${esc(formatValue(tmb[col] as number))}`,
      ];
      if (codes) {
        const byClass = new Map<number, number>();
        for (let r = 0; r < R; r += 1) {
          const code = codes[r * C + col] as number;
          if (code > 0) byClass.set(code, (byClass.get(code) ?? 0) + 1);
        }
        const cls = classes();
        for (const [code, n] of [...byClass].sort((a, b) => a[0] - b[0])) {
          const name = cls[code - 1];
          const label = name === null ? "NA" : (name ?? "altered");
          lines.push(`${esc(label)}: ${n}`);
        }
      }
      return lines.join("<br/>");
    }
    const fx = px - (layout.left + layout.gridW);
    const cy = py - layout.top;
    if (
      layout.freqW > 0 &&
      fx >= 0 &&
      fx <= layout.freqW &&
      cy >= 0 &&
      cy < layout.gridH
    ) {
      const row = Math.floor(cy / layout.cellH);
      if (row < 0 || row >= R || !codes) return null;
      let n = 0;
      for (let c = 0; c < C; c += 1)
        if ((codes[row * C + c] as number) > 0) n += 1;
      const freq = data.columns.freq as ArrayLike<number> | undefined;
      const pct = freq ? (freq[row] as number) : (100 * n) / Math.max(1, C);
      return (
        `<b>${esc(genes()[row] ?? `row ${row}`)}</b><br/>` +
        `${n} of ${C.toLocaleString()} ${esc(sampleUnit(C))} altered ` +
        `(${esc(formatValue(pct))}%)`
      );
    }
    return null;
  }
  /** The annotation cell under a point, if any. */
  function annotationAt(
    px: number,
    py: number,
  ): { name: string; sample: string; value: string } | null {
    if (!opts.showAnnotations || layout.annH === 0) return null;
    const cx = px - layout.left;
    const cy = py - (layout.top + layout.gridH + ANN_GAP);
    if (cx < 0 || cx >= layout.gridW || cy < 0) return null;
    const k = Math.floor(cy / layout.annRowH);
    const a = annotations()[k];
    const col = Math.floor(cx / layout.cellW);
    if (!a || col < 0 || col >= ncols()) return null;
    const code = a.codes[col] as number;
    // A missing name or level (null) reads "NA"; it threw here before.
    const value =
      code == null || code < 0 || code >= a.levels.length
        ? "NA"
        : (a.levels[code] ?? "NA");
    return {
      name: a.name ?? "NA",
      sample: samples()[col] ?? `col ${col}`,
      value,
    };
  }
  function onLeave() {
    tooltip.hide();
  }
  /**
   * A click on a cell of a class picks its class out, as a click on the
   * class in the legend does; a click on any other place clears it.
   */
  function onClick(e: MouseEvent) {
    if (fromLegend(e)) return;
    const { x, y } = plot.pointer(e.clientX, e.clientY);
    const code = codeAt(x, y);
    emphasis.click(code > 0 ? String(code) : null);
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
    ctx.clearRect(0, 0, width, height);
    if (setCanvasColour(ctx, "fillStyle", theme.background, el)) {
      ctx.fillRect(0, 0, width, height);
    }
    gridBase = null;

    const R = nrows();
    const C = ncols();
    const position = legendPosition();
    const stacked = position === "none" ? null : layoutLegends(position);
    const size: OncoplotLegendSize = stacked?.legends.length
      ? { position, width: stacked.width, height: stacked.height }
      : { position: "none", width: 0, height: 0 };
    const frame = (sampleH = 0) =>
      layoutOncoplot(
        width,
        height,
        R,
        C,
        annotations().length,
        opts,
        geneLabelWidth(),
        1,
        sizes,
        sampleH,
        size,
      );
    layout = frame();
    // Room for the sample names, when they are asked for and the cells are
    // wide enough. The cell width does not depend on it.
    const sampleH = sampleBand(layout.cellW);
    if (sampleH > 0) layout = frame(sampleH);
    // The legend under the sample count moves up by the height a short grid
    // leaves; one at the right starts level with the grid, right of the
    // frequency bars.
    legend =
      stacked && size.position !== "none"
        ? {
            position,
            legends: stacked.legends,
            x:
              position === "right"
                ? layout.left + layout.gridW + layout.freqW + LEGEND_RIGHT_GAP
                : layout.left,
            y:
              position === "top"
                ? 0
                : position === "right"
                  ? layout.top
                  : height - layout.slackH - LEGEND_BOTTOM_FOOT - size.height,
          }
        : null;
    if (R === 0 || C === 0) {
      renderOverlay();
      return;
    }

    const { left, top, cellW, cellH } = layout;
    const gapX = cellW * opts.cellGapX;
    const gapY = cellH * opts.cellGapY;
    // Sub-pixel cells still need to be visible, so never draw thinner than 1px.
    const w = Math.max(1, cellW - gapX);
    const h = Math.max(1, cellH - gapY);

    // Each colour as the canvas reads it, var() and currentColor included;
    // null for one that paints nothing, whose cells and bars are left out.
    const read = canvasColours(el);
    const empty = read(opts.emptyColor);

    // Grid. Painting every cell's background first and overpainting the altered
    // ones keeps the common case (a mostly-empty matrix) to one fill style.
    if (empty) {
      ctx.fillStyle = empty;
      for (let r = 0; r < R; r += 1) {
        const y = top + r * cellH + gapY / 2;
        for (let c = 0; c < C; c += 1) {
          ctx.fillRect(left + c * cellW + gapX / 2, y, w, h);
        }
      }
    }

    // Top burden barplot, one bar per sample column, over a gridline at
    // each tick of its axis.
    const burden = burdenScale();
    if (burden && layout.burdenH > 0) {
      const tmb = data.columns.tmb as ArrayLike<number>;
      const base = top - BURDEN_GAP;
      const scale = burden.length / burden.top;
      const ax = axisStyle(theme);
      // A grid colour that paints nothing, such as "none", draws no line.
      if (setCanvasColour(ctx, "strokeStyle", ax.gridColor, el)) {
        ctx.lineWidth = ax.gridWidth;
        ctx.globalAlpha = ax.gridOpacity;
        ctx.beginPath();
        for (const v of burden.ticks) {
          // On a half pixel, so the 1 px line fills one row of pixels.
          const y = Math.round(base - v * scale) + 0.5;
          ctx.moveTo(left, y);
          ctx.lineTo(left + layout.gridW, y);
        }
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
      const fill = read(opts.burdenColor);
      if (fill) {
        ctx.fillStyle = fill;
        for (let c = 0; c < C; c += 1) {
          const v = (tmb[c] as number) ?? 0;
          const bh = Math.max(0, v) * scale;
          ctx.fillRect(left + c * cellW + gapX / 2, base - bh, w, bh);
        }
      }
    }

    // Right frequency barplot, one bar per gene row.
    if (opts.showFrequency && layout.freqW > 0) {
      const freq = data.columns.freq as ArrayLike<number> | undefined;
      const frequency = read(opts.frequencyColor);
      if (freq && frequency) {
        const max = columnMax(freq);
        const x0 = left + layout.gridW + 6;
        const usable = freqUsable(freq);
        ctx.fillStyle = frequency;
        for (let r = 0; r < R; r += 1) {
          const v = (freq[r] as number) ?? 0;
          ctx.fillRect(x0, top + r * cellH + gapY / 2, (v / max) * usable, h);
        }
      }
    }

    // Clinical annotation strips.
    if (opts.showAnnotations && layout.annH > 0) {
      const anns = annotations();
      const palettes = annPalettes();
      let y = top + layout.gridH + ANN_GAP;
      for (const [k, a] of anns.entries()) {
        const palette = palettes[k] as string[];
        for (let c = 0; c < C; c += 1) {
          const code = (a.codes[c] as number) ?? -1;
          const fill =
            code < 0 || code >= a.levels.length
              ? empty
              : read(palette[code % palette.length] as string);
          if (!fill) continue;
          ctx.fillStyle = fill;
          ctx.fillRect(left + c * cellW + gapX / 2, y, w, layout.annRowH - 2);
        }
        y += layout.annRowH;
      }
    }

    // A copy of the grid as drawn so far, so a fade puts it back and draws
    // only the altered cells again; then those cells.
    saveGridBase();
    drawAltered(ctx);

    renderOverlay();
  }

  /**
   * Copy the grid area of the canvas, as drawn so far, with 2 px around it
   * for cells that reach past its edges, into `gridBase`.
   */
  function saveGridBase() {
    const ratio = width > 0 ? canvas.width / width : 1;
    const x0 = Math.max(0, Math.floor((layout.left - 2) * ratio));
    const y0 = Math.max(0, Math.floor((layout.top - 2) * ratio));
    const x1 = Math.min(
      canvas.width,
      Math.ceil((layout.left + layout.gridW + 2) * ratio),
    );
    const y1 = Math.min(
      canvas.height,
      Math.ceil((layout.top + layout.gridH + 2) * ratio),
    );
    const bctx = baseCanvas.getContext("2d");
    if (!bctx || x1 <= x0 || y1 <= y0) return;
    baseCanvas.width = x1 - x0;
    baseCanvas.height = y1 - y0;
    bctx.drawImage(canvas, x0, y0, x1 - x0, y1 - y0, 0, 0, x1 - x0, y1 - y0);
    gridBase = { canvas: baseCanvas, x: x0, y: y0 };
  }

  /**
   * Draw the altered cells over the grid. With no class picked out they go
   * down in grid order. With one, the cells of the other classes go down
   * first at {@link FADED_OPACITY}, over the empty cells under them, and
   * the cells of that class last, over them.
   */
  function drawAltered(ctx: CanvasRenderingContext2D) {
    const codes = data.columns.codes as ArrayLike<number> | undefined;
    const R = nrows();
    const C = ncols();
    if (!codes || R === 0 || C === 0) return;
    const read = canvasColours(el);
    const cols = classColors();
    const fills: (string | null)[] = [];
    const fillOf = (code: number) => {
      let f = fills[code];
      if (f === undefined) {
        f = read(cols[code - 1] ?? theme.foreground);
        fills[code] = f;
      }
      return f;
    };
    const { left, top, cellW, cellH } = layout;
    const gapX = cellW * opts.cellGapX;
    const gapY = cellH * opts.cellGapY;
    const w = Math.max(1, cellW - gapX);
    const h = Math.max(1, cellH - gapY);
    // The cells whose code `pick` takes, one fill style per run of a code.
    const pass = (pick: (code: number) => boolean) => {
      let last = -1;
      let fill: string | null = null;
      for (let r = 0; r < R; r += 1) {
        const y = top + r * cellH + gapY / 2;
        const row = r * C;
        for (let c = 0; c < C; c += 1) {
          const code = codes[row + c] as number;
          if (!code || !pick(code)) continue;
          if (code !== last) {
            last = code;
            fill = fillOf(code);
            if (fill) ctx.fillStyle = fill;
          }
          if (!fill) continue;
          ctx.fillRect(left + c * cellW + gapX / 2, y, w, h);
        }
      }
    };
    const active = emphasis.active === null ? 0 : Number(emphasis.active);
    if (!(active > 0)) {
      pass(() => true);
      return;
    }
    ctx.globalAlpha = FADED_OPACITY;
    pass((code) => code !== active);
    ctx.globalAlpha = 1;
    pass((code) => code === active);
  }

  /**
   * Draw the altered cells again for the emphasis of now: put back the
   * copy of the grid under them, then draw them over it.
   */
  function paintCells() {
    const ctx = canvas.getContext("2d");
    if (!ctx || !gridBase) return;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(
      gridBase.x,
      gridBase.y,
      gridBase.canvas.width,
      gridBase.canvas.height,
    );
    ctx.drawImage(gridBase.canvas, gridBase.x, gridBase.y);
    ctx.restore();
    drawAltered(ctx);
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
    const R = nrows();
    const C = ncols();
    const { left, top, cellH } = layout;
    const tx = oncoText(sizes);
    const mid = midline(sizes.label);

    // Gene labels, right-aligned against the grid. The column stops at a
    // share of the width, and longer names are shortened.
    const room = left - 10;
    const showRow = visibleRowLabels(R, cellH, sizes.label);
    const g = genes();
    for (let r = 0; r < R; r += 1) {
      if (!showRow.has(r)) continue;
      const y = top + r * cellH + cellH / 2 + mid;
      svg.appendChild(
        text(
          left - 8,
          y,
          fit(g[r] ?? "", room, sizes.label, "italic"),
          theme.foreground,
          "end",
          sizes.label,
          "italic",
        ),
      );
    }

    // Frequency values, printed past the end of each bar. On short rows a
    // value reaches over the bars of the rows next to it, so each has a
    // halo in the background colour.
    if (opts.showFrequency && layout.freqW > 0) {
      const freq = data.columns.freq as ArrayLike<number> | undefined;
      if (freq) {
        const max = columnMax(freq);
        const x0 = left + layout.gridW + 6;
        const usable = freqUsable(freq);
        for (let r = 0; r < R; r += 1) {
          if (!showRow.has(r)) continue;
          const v = (freq[r] as number) ?? 0;
          const y = top + r * cellH + cellH / 2 + mid;
          svg.appendChild(
            addHalo(
              text(
                x0 + (v / max) * usable + 4,
                y,
                `${fmtPct(v)}%`,
                theme.muted,
                "start",
                sizes.label,
              ),
              theme.background,
            ),
          );
        }
      }
    }

    // Burden axis: a line left of the bars, with a short tick out of it
    // and a label at each round value from 0, and the title left of them,
    // between the two ticks nearest the middle of the bars. The "0" is left
    // out where it would touch the name of the first gene, on short rows;
    // its tick stays. The gridlines are on the canvas, under the bars.
    const burden = burdenScale();
    if (burden && layout.burdenH > 0) {
      const base = top - BURDEN_GAP;
      const scale = burden.length / burden.top;
      const zero = R === 0 || burdenZeroFits(cellH, sizes);
      const ax = axisStyle(theme);
      // In the column of pixels left of the grid, so it never touches the
      // first bar.
      const axisX = Math.round(left) - 1.5;
      svg.appendChild(
        line(
          axisX,
          Math.round(base - burden.length),
          axisX,
          Math.round(base) + 1,
          ax.domainColor,
          ax.domainWidth,
        ),
      );
      burden.ticks.forEach((v, i) => {
        const y = Math.round(base - v * scale) + 0.5;
        svg.appendChild(
          line(axisX - ax.tickLength, y, axisX, y, ax.tickColor, ax.tickWidth),
        );
        if (v === 0 && !zero) return;
        svg.appendChild(
          text(
            left - 8,
            base - v * scale + mid,
            fit(burden.labels[i] ?? "", room),
            ax.labelColor,
            "end",
            sizes.label,
          ),
        );
      });
      const titleRight = left - 8 - burden.labelW - TITLE_GAP;
      if (titleRight > 2) {
        const titleY = burdenTitleY(
          burden.ticks.map((v) => base - v * scale),
          base - burden.length / 2,
        );
        svg.appendChild(
          text(
            titleRight,
            titleY + midline(sizes.axisTitle),
            fit(opts.burdenLabel, titleRight - 2, sizes.axisTitle),
            theme.muted,
            "end",
            sizes.axisTitle,
          ),
        );
      }
    }

    // Annotation strip names.
    if (opts.showAnnotations && layout.annH > 0) {
      let y = top + layout.gridH + ANN_GAP;
      // Each name is centred on its strip, which is 2 px short of the row.
      const nameY = (layout.annRowH - 2) / 2 + mid;
      for (const a of annotations()) {
        svg.appendChild(
          text(
            left - 8,
            y + nameY,
            fit(a.name ?? "NA", room),
            theme.muted,
            "end",
            sizes.label,
          ),
        );
        y += layout.annRowH;
      }
    }

    // Sample names under the strips, each centred on its column and read
    // from the bottom up, as the heatmap writes its column names.
    if (layout.sampleLabelH > 0) {
      const every = sampleLabelEvery(layout.cellW, sizes.label + 2);
      const y = top + layout.gridH + layout.annH + SAMPLE_GAP;
      const room = layout.sampleLabelH - SAMPLE_GAP - 2;
      const names = samples();
      for (let c = 0; every > 0 && c < C; c += every) {
        // The letters of a name turned on its side lie left of its
        // baseline, so the baseline sits right of the middle of the column.
        const x = left + (c + 0.5) * layout.cellW + midline(sizes.label);
        const t = text(
          x,
          y,
          fit(names[c] ?? "", room),
          theme.foreground,
          "end",
          sizes.label,
        );
        t.setAttribute("transform", `rotate(-90 ${x} ${y})`);
        svg.appendChild(t);
      }
    }

    // Sample count under the grid. The default label is plural, so one
    // sample reads "1 sample"; a label the caller set is written as given.
    const countCx = left + layout.gridW / 2;
    const unit = sampleUnit(C);
    svg.appendChild(
      text(
        countCx,
        top + layout.gridH + layout.annH + layout.sampleLabelH + tx.countY,
        fit(
          `${C.toLocaleString()} ${unit}`,
          2 * Math.min(countCx, width - countCx) - 4,
          sizes.axisTitle,
        ),
        theme.muted,
        "middle",
        sizes.axisTitle,
      ),
    );

    renderLegend();
  }

  /**
   * Draw the legends where the last render placed them. Hovering a class,
   * or clicking it, picks it out; the levels of the strips only name
   * their colours.
   */
  function renderLegend() {
    legendShown = null;
    if (!legend) return;
    for (const { box, y, index } of legend.legends) {
      const at = { x: legend.x, y: legend.y + y };
      if (index > 0) {
        drawLegend(svg, box, at);
        continue;
      }
      legendShown = drawLegend(svg, box, {
        ...at,
        active: emphasis.active,
        onHover: (key) => emphasis.hover(key),
        onClick: (key) => emphasis.click(key),
      });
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
    style?: string,
  ) {
    const t = document.createElementNS(SVG_NS, "text");
    t.setAttribute("x", String(x));
    t.setAttribute("y", String(y));
    t.setAttribute("fill", fill);
    t.setAttribute("text-anchor", anchor);
    t.setAttribute("font-family", theme.fontFamily);
    t.setAttribute("font-size", String(size));
    if (style) t.setAttribute("font-style", style);
    t.textContent = content;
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

  const instance: PlotomicsInstance<OncoplotOptions> = {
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
    exportSVG() {
      // Hybrid figure: the rasterized grid plus vector labels and legend.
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
export const createOncoplot = withTitles(createUntitled);

// ---- small utilities ----
function fmtPct(v: number): string {
  return v >= 10 ? String(Math.round(v)) : v.toFixed(1);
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
  base: OncoplotOptions,
  next?: Partial<OncoplotOptions>,
): OncoplotOptions {
  if (!next) return { ...base };
  return {
    ...base,
    ...next,
    theme: { ...base.theme, ...(next.theme ?? {}) },
  };
}
