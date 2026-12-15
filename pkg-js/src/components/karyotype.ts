/**
 * Karyotype: the chromosomes of a genome as ideograms, with their Giemsa
 * bands and centromeres, and marks on them: a tick at each variant, a
 * block over each copy number segment, and a strip of the number of
 * variants along each chromosome.
 *
 * `layout: "side"` (the default) stands the chromosomes upright side by
 * side, the short arm at the top, in as many rows as their names need;
 * `layout: "stacked"` lays them flat one under the other, the short arm at
 * the left. Each chromosome is drawn to scale, and an axis gives positions
 * in Mb.
 *
 * Up to three lanes run along each ideogram: the copy number segments on
 * one side, the variant ticks and the density strip on the other. Ticks
 * take a colour per group, such as the variant class, with a legend;
 * segments a diverging scale around 0, from `lossColor` through
 * `neutralColor` to `gainColor`; the density strip the number of variants
 * in each `densityBin` base pairs, from pale to `densityColor`. The two
 * scales have a colour bar each.
 *
 * The bands of hg19 and hg38 are built in, from the cytoband tables of the
 * R package maftools (MIT licence); another genome comes in as its own
 * bands in `meta`. The bands, ticks, blocks and strip are drawn on a
 * canvas, and the ticks of one pixel in one colour draw once, so 100,000
 * variants draw as fast as the pixels they land on. The names, the axes
 * and the legends are an SVG overlay. The tooltip names the band, the
 * variant, the segment or the stretch of the strip under the pointer.
 *
 * ## Data
 * - `columns.chrom`  `string[]`  the chromosome of each variant, "7" or
 *   "chr7"
 * - `columns.start`  `number[]`  its position, in base pairs
 * - `columns.label`  `string[]`  a name for the tooltip, such as the gene
 *   and the change
 * - `columns.group`  `string[]`  a group per variant, such as its class,
 *   that colours its tick
 * - `meta.groups`, `meta.groupColors`: the group order, and one colour per
 *   group in that order. Left out, the variant classes of a MAF, such as
 *   "Missense_Mutation", take the colours the oncoplot gives them, and
 *   other groups colours of their own.
 * - `meta.segChrom`, `meta.segStart`, `meta.segEnd`, `meta.segValue`: copy
 *   number segments, such as the log2 ratios of one tumour
 * - `meta.bandChrom`, `meta.bandStart`, `meta.bandEnd`, `meta.bandName`,
 *   `meta.bandStain`: the cytobands of another genome, in place of those
 *   of `assembly`. A stain is gneg, gpos25, gpos50, gpos75, gpos100, acen,
 *   gvar or stalk.
 *
 * A variant or segment on a chromosome not drawn, or with a missing
 * position, is left out.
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
  compositePNG,
  createEmphasis,
  createPlotBox,
  createTooltip,
  defaultClassColors,
  dpr,
  drawLegend,
  drawRampLegend,
  fitDomainTicks,
  fitText,
  formatTicks,
  formatValue,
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
import {
  type BandStain,
  type Cytobands,
  cytobands,
} from "../core/cytobands.js";
import { guardDestroy, uniqueId } from "../core/dom.js";
import {
  chromKey,
  divergingSteps,
  fittedLimit,
  formatLocus,
  formatPosition,
  numbers,
  shortChromLabel,
} from "../core/genome.js";
import {
  colourBytes,
  hideUnreadableColours,
  setCanvasColour,
} from "../core/paint.js";
import { type TitleOptions, withTitles } from "../core/titles.js";

export type { BandStain, Cytobands } from "../core/cytobands.js";

export interface KaryotypeOptions extends TitleOptions {
  /**
   * The genome: "hg38" (the default) or "hg19", whose bands are built in.
   * `meta.bandChrom` and the other band columns take its place.
   */
  assembly: "hg19" | "hg38";
  /**
   * The chromosomes drawn, in this order, such as the autosomes only. null
   * (the default) draws every chromosome of the genome.
   */
  chromosomes: string[] | null;
  /**
   * "side" (the default): the chromosomes upright, side by side, in rows;
   * "stacked": the chromosomes flat, one under the other.
   */
  layout: "side" | "stacked";
  /** The colour of the ticks of variants without a group. null takes the foreground. */
  tickColor: string | null;
  /** Draw the strip of the number of variants along each chromosome. */
  density: boolean;
  /** The stretch of a chromosome each step of the strip counts, in base pairs. */
  densityBin: number;
  /** The colour of the most variants on the strip. */
  densityColor: string;
  /** The colour bar title of the strip; empty takes "variants per" the bin. */
  densityLabel: string;
  /** The colour of gains: segment values above 0. */
  gainColor: string;
  /** The colour of losses: segment values below 0. */
  lossColor: string;
  /** The colour of 0. null takes a grey that shows on the background. */
  neutralColor: string | null;
  /**
   * The segment value that takes the full gain colour, and its negative
   * the full loss colour. null fits it to the data: the 98th percentile of
   * the absolute values, rounded up.
   */
  colorLimit: number | null;
  /** What the segment values are, for the colour bar and the tooltip. */
  valueLabel: string;
  /** Where the legends go: "top" (the default), "right", "bottom" or "none". */
  legendPosition: LegendPosition;
  /** The title of the legend of the groups; empty for none. */
  legendTitle: string;
  theme: Partial<PlotomicsTheme>;
}

export const defaultKaryotypeOptions: KaryotypeOptions = {
  assembly: "hg38",
  chromosomes: null,
  layout: "side",
  tickColor: null,
  density: false,
  densityBin: 1_000_000,
  densityColor: "#252525",
  densityLabel: "",
  gainColor: "#B2182B",
  lossColor: "#2166AC",
  neutralColor: null,
  colorLimit: null,
  valueLabel: "segment value",
  legendPosition: "top",
  legendTitle: "",
  theme: {},
};

const SVG_NS = "http://www.w3.org/2000/svg";
/** Steps of each colour scale. */
const BINS = 41;
/** The lines over a gvar band, and the px between them. */
const GVAR_HATCH = "#8C8C8C";
const GVAR_STEP = 3;

/**
 * The fill of each stain: from white for gneg to near black for gpos100.
 * gvar and stalk are greys, with a hatch over gvar, so that no band reads
 * as a blue copy number loss beside it; acen is the red of the centromere.
 */
export const STAIN_COLOURS: Readonly<Record<BandStain, string>> = {
  gneg: "#FFFFFF",
  gpos25: "#C8C8C8",
  gpos50: "#969696",
  gpos75: "#646464",
  gpos100: "#323232",
  acen: "#B5534B",
  gvar: "#E0E0E0",
  stalk: "#A8A8A8",
};
const OUTLINE = "#6B6B6B";
/** Space in px between two rows of upright chromosomes. */
const ROW_GAP = 10;
/** The most rows of upright chromosomes. */
const MAX_ROWS = 4;

// ---------------------------------------------------------------------------
// Pure helpers (unit-tested without a DOM; see test/karyotype.test.ts)
// ---------------------------------------------------------------------------

/** A chromosome of the karyotype and the bands on it. */
export interface KaryoChrom {
  /** The name as the bands give it, such as "7" or "chr7". */
  name: string;
  /** Its length in base pairs: the end of its last band. */
  length: number;
  /** The bands on it, as rows of the band table, from its start. */
  bands: number[];
  /** The start and the end of its centromere; NaN without acen bands. */
  cen: [number, number];
}

/**
 * The bands to draw: those of `meta.bandChrom` and the other band columns
 * when they hold any band, else the built-in bands of `assembly`.
 */
export function bandsFor(
  meta: Record<string, unknown> | undefined,
  assembly: string,
): Cytobands {
  const m = meta ?? {};
  const chrom = m.bandChrom as ArrayLike<unknown> | undefined;
  const start = m.bandStart as ArrayLike<unknown> | undefined;
  const end = m.bandEnd as ArrayLike<unknown> | undefined;
  if (!chrom || !start || !end || !chrom.length) return cytobands(assembly);
  const name = m.bandName as ArrayLike<unknown> | undefined;
  const stain = m.bandStain as ArrayLike<unknown> | undefined;
  const out: Cytobands = { chrom: [], start: [], end: [], name: [], stain: [] };
  const n = Math.min(chrom.length, start.length, end.length);
  for (let i = 0; i < n; i += 1) {
    const a = Number(start[i]);
    const b = Number(end[i]);
    if (chrom[i] == null || !Number.isFinite(a) || !(b > a)) continue;
    const s = stain ? String(stain[i] ?? "") : "";
    out.chrom.push(String(chrom[i]));
    out.start.push(a);
    out.end.push(b);
    out.name.push(name && name[i] != null ? String(name[i]) : "");
    out.stain.push(s in STAIN_COLOURS ? (s as BandStain) : "gneg");
  }
  return out.chrom.length ? out : cytobands(assembly);
}

/**
 * The chromosomes of `bands`, in the order they first come, or in the
 * order of `keep` when given; a name of `keep` the bands lack is left out.
 */
export function chromosomesOf(
  bands: Cytobands,
  keep: readonly unknown[] | null | undefined,
): KaryoChrom[] {
  const all: KaryoChrom[] = [];
  const at = new Map<string, number>();
  for (let i = 0; i < bands.chrom.length; i += 1) {
    const name = bands.chrom[i] as string;
    const key = chromKey(name);
    let k = at.get(key);
    if (k === undefined) {
      k = all.length;
      at.set(key, k);
      all.push({ name, length: 0, bands: [], cen: [Number.NaN, Number.NaN] });
    }
    const c = all[k] as KaryoChrom;
    c.bands.push(i);
    c.length = Math.max(c.length, bands.end[i] as number);
  }
  for (const c of all) {
    c.bands.sort(
      (p, q) => (bands.start[p] as number) - (bands.start[q] as number),
    );
    const acen = c.bands.filter((i) => bands.stain[i] === "acen");
    if (acen.length) {
      const a = bands.start[acen[0] as number] as number;
      const b = bands.end[acen[acen.length - 1] as number] as number;
      c.cen = [a, b];
    }
  }
  if (!keep || !keep.length) return all;
  const out: KaryoChrom[] = [];
  for (const k of keep) {
    const i = lookup(at, k);
    if (i >= 0 && !out.includes(all[i] as KaryoChrom))
      out.push(all[i] as KaryoChrom);
  }
  return out;
}

/** The index under `at` of chromosome `name`: 23 and 24 stand for X and Y. */
function lookup(at: Map<string, number>, name: unknown): number {
  const key = chromKey(name);
  const k = at.get(key);
  if (k !== undefined) return k;
  if (key === "23" && at.has("X")) return at.get("X") as number;
  if (key === "24" && at.has("Y")) return at.get("Y") as number;
  return -1;
}

/**
 * The fewest rows, up to `MAX_ROWS`, in which `n` upright chromosomes each
 * get a slot at least `minSlot` px wide in `width` px; the most rows when
 * none does.
 */
export function rowsFor(n: number, width: number, minSlot: number): number {
  const most = Math.max(1, Math.min(MAX_ROWS, n));
  for (let r = 1; r <= most; r += 1) {
    if (width / Math.ceil(n / r) >= minSlot) return r;
  }
  return most;
}

/**
 * The number of variants in each bin of `bin` base pairs along a
 * chromosome of `length` base pairs, from sorted or unsorted positions.
 */
export function densityCounts(
  positions: ArrayLike<number>,
  length: number,
  bin: number,
): Uint32Array {
  const size = bin > 0 && Number.isFinite(bin) ? bin : 1_000_000;
  const n = Math.max(1, Math.ceil(length / size));
  const out = new Uint32Array(n);
  for (let i = 0; i < positions.length; i += 1) {
    const p = positions[i] as number;
    if (!Number.isFinite(p)) continue;
    const k = Math.min(n - 1, Math.max(0, Math.floor(p / size)));
    out[k] = (out[k] as number) + 1;
  }
  return out;
}

/** "variants per Mb" for a bin of 1 Mb, "variants per 500 kb" for 500 kb. */
export function densityTitle(bin: number): string {
  const text = formatPosition(bin);
  return `variants per ${text.startsWith("1 ") ? text.slice(2) : text}`;
}

/** The index of the last of `sorted` at or before `v`, -1 for none. */
function lastAtOrBefore(
  sorted: ArrayLike<number>,
  lo: number,
  hi: number,
  v: number,
): number {
  let a = lo;
  let b = hi - 1;
  let out = lo - 1;
  while (a <= b) {
    const m = (a + b) >>> 1;
    if ((sorted[m] as number) <= v) {
      out = m;
      a = m + 1;
    } else b = m - 1;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Model
// ---------------------------------------------------------------------------

interface KaryoModel {
  bands: Cytobands;
  chroms: KaryoChrom[];
  maxLen: number;
  /** The variants, ordered by chromosome and position. */
  n: number;
  row: Uint32Array;
  pos: Float64Array;
  /** The first variant of each chromosome, and the count last. */
  first: Int32Array;
  group: Int32Array | null;
  groups: string[];
  /** The segments, ordered by chromosome and start. */
  seg: { chrom: number; start: number; end: number; value: number }[];
  segFirst: Int32Array;
  segStarts: Float64Array;
  /** The variants in each bin of each chromosome. */
  counts: Uint32Array[];
  maxCount: number;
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

function buildModel(data: PlotomicsData, opts: KaryotypeOptions): KaryoModel {
  const meta = data.meta ?? {};
  const bands = bandsFor(meta, opts.assembly);
  const chroms = chromosomesOf(bands, opts.chromosomes);
  const at = new Map<string, number>();
  chroms.forEach((c, k) => {
    at.set(chromKey(c.name), k);
  });
  const maxLen = Math.max(1, ...chroms.map((c) => c.length));
  const find = (cache: Map<unknown, number>, name: unknown) => {
    let k = cache.get(name);
    if (k === undefined) {
      k = lookup(at, name);
      cache.set(name, k);
    }
    return k;
  };

  // Variants: kept, then ordered by chromosome and position.
  const chromCol = (data.columns.chrom ?? []) as ArrayLike<unknown>;
  const start = numbers(data.columns.start as ArrayLike<unknown>);
  const total = Math.min(chromCol.length, start.length);
  const cache = new Map<unknown, number>();
  const keep: number[] = [];
  const cOf = new Int32Array(total);
  for (let i = 0; i < total; i += 1) {
    const p = start[i] as number;
    if (!Number.isFinite(p)) continue;
    const c = find(cache, chromCol[i]);
    cOf[i] = c;
    if (c >= 0) keep.push(i);
  }
  keep.sort(
    (p, q) =>
      (cOf[p] as number) - (cOf[q] as number) ||
      (start[p] as number) - (start[q] as number),
  );
  const n = keep.length;
  const row = Uint32Array.from(keep);
  const pos = new Float64Array(n);
  const first = new Int32Array(chroms.length + 1);
  const groupCol = data.columns.group as ArrayLike<unknown> | undefined;
  const groups = groupsOf(groupCol, meta.groups);
  const gIndex = new Map(groups.map((g, k) => [g, k]));
  const group =
    groupCol && groupCol.length >= total && groups.length
      ? new Int32Array(n)
      : null;
  for (let s = 0; s < n; s += 1) {
    const i = row[s] as number;
    const c = cOf[i] as number;
    const len = (chroms[c] as KaryoChrom).length;
    const p = start[i] as number;
    pos[s] = p < 0 ? 0 : p > len ? len : p;
    first[c + 1] = (first[c + 1] as number) + 1;
    if (group && groupCol) {
      const g = groupCol[i];
      group[s] = g == null ? -1 : (gIndex.get(String(g)) ?? -1);
    }
  }
  for (let c = 0; c < chroms.length; c += 1) {
    first[c + 1] = (first[c + 1] as number) + (first[c] as number);
  }

  // Segments.
  const sc = meta.segChrom as ArrayLike<unknown> | undefined;
  const ss = numbers(meta.segStart as ArrayLike<unknown> | undefined);
  const se = numbers(meta.segEnd as ArrayLike<unknown> | undefined);
  const sv = numbers(meta.segValue as ArrayLike<unknown> | undefined);
  const seg: KaryoModel["seg"] = [];
  if (sc) {
    const m = Math.min(sc.length, ss.length, se.length, sv.length);
    const segCache = new Map<unknown, number>();
    for (let i = 0; i < m; i += 1) {
      const a = ss[i] as number;
      const b = se[i] as number;
      const v = sv[i] as number;
      if (!Number.isFinite(a) || !Number.isFinite(b) || !Number.isFinite(v)) {
        continue;
      }
      const c = find(segCache, sc[i]);
      if (c < 0) continue;
      const len = (chroms[c] as KaryoChrom).length;
      const lo = Math.max(0, Math.min(a, b));
      const hi = Math.min(len, Math.max(a, b));
      if (hi < lo) continue;
      seg.push({ chrom: c, start: lo, end: hi, value: v });
    }
    seg.sort((p, q) => p.chrom - q.chrom || p.start - q.start);
  }
  const segFirst = new Int32Array(chroms.length + 1);
  for (const s of seg)
    segFirst[s.chrom + 1] = (segFirst[s.chrom + 1] as number) + 1;
  for (let c = 0; c < chroms.length; c += 1) {
    segFirst[c + 1] = (segFirst[c + 1] as number) + (segFirst[c] as number);
  }
  const segStarts = Float64Array.from(seg, (s) => s.start);

  // Density.
  const counts: Uint32Array[] = [];
  let maxCount = 0;
  chroms.forEach((c, k) => {
    const part = pos.subarray(first[k] as number, first[k + 1] as number);
    const cnt = densityCounts(part, c.length, opts.densityBin);
    for (let b = 0; b < cnt.length; b += 1) {
      if ((cnt[b] as number) > maxCount) maxCount = cnt[b] as number;
    }
    counts.push(cnt);
  });
  return {
    bands,
    chroms,
    maxLen,
    n,
    row,
    pos,
    first,
    group,
    groups,
    seg,
    segFirst,
    segStarts,
    counts,
    maxCount,
  };
}

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

/** Where a chromosome and its lanes are drawn. */
interface Frame {
  /** The chromosome, an index of the model. */
  c: number;
  /** The px of position 0 along the chromosome, and px per base pair. */
  along0: number;
  per: number;
  /** The px across of the ideogram and of each lane, from-to; null for none. */
  ideo: [number, number];
  seg: [number, number] | null;
  tick: [number, number] | null;
  dens: [number, number] | null;
}

/** What the pointer is on. */
type Target =
  | { kind: "band"; frame: Frame; band: number }
  | { kind: "tick"; frame: Frame; s: number }
  | { kind: "seg"; frame: Frame; k: number }
  | { kind: "dens"; frame: Frame; bin: number };

function mergeOptions(
  base: KaryotypeOptions,
  next?: Partial<KaryotypeOptions>,
): KaryotypeOptions {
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

/** A rectangle with rounded ends added to `p`. */
function roundRect(
  p: Path2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const q = Math.max(0, Math.min(r, w / 2, h / 2));
  p.moveTo(x + q, y);
  p.arcTo(x + w, y, x + w, y + h, q);
  p.arcTo(x + w, y + h, x, y + h, q);
  p.arcTo(x, y + h, x, y, q);
  p.arcTo(x, y, x + w, y, q);
  p.closePath();
}

const createUntitled: PlotomicsFactory<KaryotypeOptions> = (el, initial) => {
  let opts = mergeOptions(defaultKaryotypeOptions, initial.options);
  let theme = resolveTheme(opts.theme);
  let sizes = textSizes(theme);
  let data: PlotomicsData = initial.data ?? { columns: {} };
  let model = buildModel(data, opts);

  let width = 0;
  let height = 0;
  const margin = { top: 6, right: 8, bottom: 6, left: 8 };
  let frames: Frame[] = [];
  /** The top px and the length in px of each row of upright chromosomes. */
  let rowsAt: { top: number; length: number }[] = [];
  let legends: {
    box: LegendBox | RampLegendBox;
    ramp: "seg" | "dens" | null;
    x: number;
    y: number;
  }[] = [];
  let hover: Target | null = null;
  const segGrad = uniqueId("plotomics-karyotype-seg");
  const densGrad = uniqueId("plotomics-karyotype-dens");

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
  plot.box.append(canvas, svg, hoverLayer);
  const tooltip: Tooltip = createTooltip(el, theme);
  const emphasis = createEmphasis(() => draw());

  const vertical = () => opts.layout !== "stacked";
  const hasTicks = () => model.n > 0;
  const hasSeg = () => model.seg.length > 0;
  const hasDens = () => opts.density && model.n > 0;
  const tw = (s: string, size = sizes.label) =>
    textWidth(s, size, theme.fontFamily);
  const nameOf = (c: number) =>
    shortChromLabel((model.chroms[c] as KaryoChrom).name);

  // ---- colours ----
  let segSteps: string[] = [];
  let densSteps: string[] = [];
  let limit = 1;
  function fitColours() {
    const rgb = (c: string | null, fallback: number[]) => {
      const b = c ? colourBytes(c, el) : null;
      return b ? [b[0], b[1], b[2]] : fallback;
    };
    segSteps = divergingSteps(
      rgb(opts.lossColor, [33, 102, 172]),
      rgb(opts.neutralColor ?? MISSING_GREY, [187, 187, 187]),
      rgb(opts.gainColor, [178, 24, 43]),
      BINS,
    );
    const hi = rgb(opts.densityColor, [37, 37, 37]);
    const bg = rgb(theme.background, [255, 255, 255]);
    // From a tint of the colour, so one variant shows on the background.
    const lo = bg.map((v, k) => Math.round(v + ((hi[k] as number) - v) * 0.15));
    const mid = lo.map((v, k) => Math.round((v + (hi[k] as number)) / 2));
    densSteps = divergingSteps(lo, mid, hi, BINS);
    limit =
      opts.colorLimit != null && opts.colorLimit > 0
        ? opts.colorLimit
        : fittedLimit(Float64Array.from(model.seg, (s) => s.value));
  }
  const step = (steps: string[], t: number) =>
    steps[Math.max(0, Math.min(BINS - 1, Math.round(t * (BINS - 1))))] ??
    MISSING_GREY;
  const segColour = (t: number) => step(segSteps, t);
  const densColour = (t: number) => step(densSteps, t);
  const segT = (v: number) => 0.5 + v / (2 * limit);
  const densT = (n: number) => (model.maxCount > 0 ? n / model.maxCount : 0);
  function groupColors(): string[] {
    const given = data.meta?.groupColors;
    if (Array.isArray(given) && given.length >= model.groups.length) {
      return given.map((c) => String(c));
    }
    // As the oncoplot and the lollipop colour variant classes: a palette
    // set in the theme goes to the groups in order; without one, the
    // classes of a MAF take their fixed colours.
    return defaultClassColors(
      model.groups,
      opts.theme.categorical?.length ? theme.categorical : undefined,
    );
  }
  const tickColour = () => opts.tickColor ?? theme.foreground;

  // ---- legends ----
  function legendItems(): LegendItem[] {
    if (!model.group) return [];
    const colors = groupColors();
    return model.groups.map((g, k) => ({
      key: g,
      label: g,
      color: colors[k] ?? theme.muted,
    }));
  }
  /** Lay out the legends in the room `where` leaves; returns their block size. */
  function fitLegends(): { width: number; height: number } {
    legends = [];
    const where = opts.legendPosition;
    if (where === "none") return { width: 0, height: 0 };
    const right = where === "right";
    const maxWidth = right ? 0.35 * width : width - 16;
    // Up to three legends: over or under the plot they may take 45% of it.
    const maxHeight = right ? height - 8 : 0.45 * height;
    const parts: {
      box: LegendBox | RampLegendBox;
      ramp: "seg" | "dens" | null;
    }[] = [];
    const items = legendItems();
    if (items.length && hasTicks()) {
      const box = layoutLegend({
        items,
        title: opts.legendTitle,
        position: where,
        shape: "square",
        maxWidth,
        maxHeight,
        theme,
      });
      if (box.width > 0 && box.height > 0) parts.push({ box, ramp: null });
    }
    if (hasSeg()) {
      const box = layoutRampLegend({
        position: where,
        color: segColour,
        ticks: linearRampTicks(-limit, limit),
        title: opts.valueLabel,
        maxWidth,
        maxHeight,
        theme,
      });
      if (box.width > 0 && box.height > 0) parts.push({ box, ramp: "seg" });
    }
    if (hasDens() && model.maxCount > 0) {
      const box = layoutRampLegend({
        position: where,
        color: densColour,
        ticks: linearRampTicks(0, model.maxCount),
        title: opts.densityLabel || densityTitle(opts.densityBin),
        maxWidth,
        maxHeight,
        theme,
      });
      if (box.width > 0 && box.height > 0) parts.push({ box, ramp: "dens" });
    }
    if (!parts.length) return { width: 0, height: 0 };
    // Right of the plot, one legend under the other. Over or under it, in
    // rows that wrap: the colour bars share a row when the class legend
    // takes the first. A legend with no room left in the height is left out.
    const gap = right ? 10 : 20;
    const rowGap = 10;
    let w = 0;
    let h = 0;
    let x = 0;
    let y = 0;
    let rowH = 0;
    for (const p of parts) {
      if (right || (x > 0 && x + p.box.width > maxWidth)) {
        if (x > 0) y += rowH + (right ? gap : rowGap);
        x = 0;
        rowH = 0;
      }
      if (y + p.box.height > maxHeight) break;
      legends.push({ ...p, x, y });
      w = Math.max(w, x + p.box.width);
      h = Math.max(h, y + p.box.height);
      x += p.box.width + gap;
      rowH = Math.max(rowH, p.box.height);
    }
    return { width: w, height: h };
  }

  // ---- layout ----
  /** The px across of the lanes and the ideogram, for `room` px across. */
  function lanesFor(
    room: number,
    from: number,
  ): Omit<Frame, "c" | "along0" | "per"> {
    const lanes =
      (hasSeg() ? 1 : 0) + (hasTicks() ? 1 : 0) + (hasDens() ? 1 : 0);
    let ideoW = Math.max(4, Math.min(18, room * (lanes ? 0.34 : 0.5)));
    let laneW = Math.max(3, Math.min(12, room * 0.18));
    let gap = Math.max(1, Math.min(3, Math.round(room * 0.04)));
    const content = ideoW + lanes * (laneW + gap);
    const fit = Math.max(1, room - 2);
    if (content > fit) {
      const k = fit / content;
      ideoW *= k;
      laneW *= k;
      gap *= k;
    }
    const total = ideoW + lanes * (laneW + gap);
    // The ideogram's lanes in order across: segments, ideogram, ticks, strip.
    let at = from + (room - total) / 2;
    const take = (w: number): [number, number] => {
      const out: [number, number] = [at, at + w];
      at += w;
      return out;
    };
    const seg = hasSeg() ? take(laneW) : null;
    if (seg) at += gap;
    const ideo = take(ideoW);
    let tick: [number, number] | null = null;
    let dens: [number, number] | null = null;
    if (hasTicks()) {
      at += gap;
      tick = take(laneW);
    }
    if (hasDens()) {
      at += gap;
      dens = take(laneW);
    }
    if (!vertical()) {
      // Flat chromosomes: the ticks and the strip above, the segments under.
      const flip = (r: [number, number] | null): [number, number] | null =>
        r ? [2 * from + room - r[1], 2 * from + room - r[0]] : null;
      return {
        ideo: flip(ideo) as [number, number],
        seg: flip(seg),
        tick: flip(tick),
        dens: flip(dens),
      };
    }
    return { ideo, seg, tick, dens };
  }
  const nameH = () => Math.ceil(1.3 * sizes.label) + 2;
  function minSlot(): number {
    let widest = 0;
    model.chroms.forEach((_, c) => {
      widest = Math.max(widest, tw(nameOf(c)));
    });
    const lanes =
      (hasSeg() ? 1 : 0) + (hasTicks() ? 1 : 0) + (hasDens() ? 1 : 0);
    return Math.max(widest + 6, 8 + lanes * 5);
  }
  /** The Mb ticks of an axis `length` px long for the longest chromosome. */
  function mbTicks(length: number) {
    const t = fitDomainTicks(0, model.maxLen / 1e6, length, {
      maxCount: 6,
      minGapPx: vertical() ? 1.8 * sizes.label : 0,
      endGapPx: sizes.label,
    });
    let labels = formatTicks(t.ticks, t.step).map((s) => `${s} Mb`);
    if (!vertical()) {
      // Flat: the labels side by side, each clear of the one before it.
      const keep = t.ticks.map(() => true);
      let end = Number.NEGATIVE_INFINITY;
      t.ticks.forEach((v, k) => {
        const w = tw(labels[k] as string);
        const x = (v / (model.maxLen / 1e6)) * length;
        if (x - w / 2 < end + 8) keep[k] = false;
        else end = x + w / 2;
      });
      const ticks = t.ticks.filter((_, k) => keep[k]);
      labels = labels.filter((_, k) => keep[k]);
      return { ticks, labels };
    }
    return { ticks: t.ticks, labels };
  }

  function fitLayout() {
    const ax = axisStyle(theme);
    const tick = ax.tickLength + ax.tickPadding;
    const where = opts.legendPosition;
    const lb = fitLegends();
    margin.top =
      4 +
      Math.ceil(0.6 * sizes.label) +
      (where === "top" && lb.height ? lb.height + 8 : 0);
    margin.bottom = 4 + (where === "bottom" && lb.height ? lb.height + 8 : 0);
    margin.right = 8 + (where === "right" && lb.width ? lb.width + 12 : 0);
    frames = [];
    rowsAt = [];
    const N = model.chroms.length;
    if (!N) return;
    if (vertical()) {
      let widest = 0;
      for (const s of mbTicks(200).labels) widest = Math.max(widest, tw(s));
      margin.left = Math.ceil(tick + widest + 4);
      const W = Math.max(1, width - margin.left - margin.right);
      const H = Math.max(1, height - margin.top - margin.bottom);
      const rows = rowsFor(N, W, minSlot());
      const per = Math.ceil(N / rows);
      const slot = W / per;
      const length = Math.max(
        4,
        (H - rows * nameH() - (rows - 1) * ROW_GAP) / rows,
      );
      for (let r = 0; r < rows; r += 1) {
        const top = margin.top + r * (length + nameH() + ROW_GAP);
        rowsAt.push({ top, length });
        for (let j = 0; j < per; j += 1) {
          const c = r * per + j;
          if (c >= N) break;
          frames.push({
            c,
            along0: top,
            per: length / model.maxLen,
            ...lanesFor(slot, margin.left + j * slot),
          });
        }
      }
    } else {
      let widest = 0;
      model.chroms.forEach((_, c) => {
        widest = Math.max(widest, tw(nameOf(c)));
      });
      margin.left = Math.ceil(widest + 10);
      margin.bottom += tick + Math.ceil(1.3 * sizes.label);
      const W = Math.max(1, width - margin.left - margin.right - 4);
      const H = Math.max(1, height - margin.top - margin.bottom);
      const rowH = H / N;
      model.chroms.forEach((_, c) => {
        frames.push({
          c,
          along0: margin.left,
          per: W / model.maxLen,
          ...lanesFor(rowH, margin.top + c * rowH),
        });
      });
      rowsAt.push({ top: margin.top, length: W });
    }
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
  }

  // ---- drawing ----
  /** The rect of positions `p0` to `p1` across `a` to `b` of frame `f`. */
  function rectOf(f: Frame, a: number, b: number, p0: number, p1: number) {
    const s = f.along0 + p0 * f.per;
    const e = f.along0 + p1 * f.per;
    return vertical()
      ? { x: a, y: s, w: b - a, h: e - s }
      : { x: s, y: a, w: e - s, h: b - a };
  }
  /** A point at position `p`, `across` px across, of frame `f`. */
  function pointOf(f: Frame, p: number, across: number): [number, number] {
    const along = f.along0 + p * f.per;
    return vertical() ? [across, along] : [along, across];
  }

  function draw() {
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const k = canvas.width / Math.max(1, width);
    ctx.setTransform(k, 0, 0, k, 0, 0);
    ctx.clearRect(0, 0, width, height);
    for (const f of frames) {
      if (f.dens) drawDensity(ctx, f);
      if (f.seg) drawSegments(ctx, f);
      drawIdeogram(ctx, f);
    }
    drawTicks(ctx);
    drawOverlay();
    drawHover();
  }

  /** Fine diagonal lines over a gvar band, `GVAR_STEP` px from each other. */
  function hatch(
    ctx: CanvasRenderingContext2D,
    rc: { x: number; y: number; w: number; h: number },
  ) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(rc.x, rc.y, rc.w, rc.h);
    ctx.clip();
    ctx.strokeStyle = GVAR_HATCH;
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    for (let d = -rc.h; d < rc.w; d += GVAR_STEP) {
      ctx.moveTo(rc.x + d, rc.y + rc.h);
      ctx.lineTo(rc.x + d + rc.h, rc.y);
    }
    ctx.stroke();
    ctx.restore();
  }

  function drawIdeogram(ctx: CanvasRenderingContext2D, f: Frame) {
    const c = model.chroms[f.c] as KaryoChrom;
    const b = model.bands;
    const [a0, a1] = f.ideo;
    const r = (a1 - a0) / 2;
    const mid = (a0 + a1) / 2;
    const [c0, c1] = c.cen;
    const arms: [number, number][] = Number.isFinite(c0)
      ? [
          [0, c0],
          [c1, c.length],
        ]
      : [[0, c.length]];
    for (const [p0, p1] of arms) {
      if (!(p1 > p0)) continue;
      const box = rectOf(f, a0, a1, p0, p1);
      const path = new Path2D();
      roundRect(path, box.x, box.y, box.w, box.h, r);
      ctx.save();
      ctx.clip(path);
      for (const i of c.bands) {
        const s = b.start[i] as number;
        const e = b.end[i] as number;
        const stain = b.stain[i] as BandStain;
        if (stain === "acen" || e <= p0 || s >= p1) continue;
        ctx.fillStyle = STAIN_COLOURS[stain];
        if (stain === "stalk") {
          const q = (a1 - a0) / 4;
          const rc = rectOf(
            f,
            a0 + q,
            a1 - q,
            Math.max(s, p0),
            Math.min(e, p1),
          );
          ctx.fillRect(rc.x, rc.y, rc.w, rc.h);
        } else {
          const rc = rectOf(f, a0, a1, Math.max(s, p0), Math.min(e, p1));
          ctx.fillRect(rc.x, rc.y, rc.w, rc.h);
          if (stain === "gvar") hatch(ctx, rc);
        }
      }
      ctx.restore();
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 1;
      ctx.stroke(path);
    }
    if (Number.isFinite(c0)) {
      // The centromere: two triangles that meet at its middle.
      const m = (c0 + c1) / 2;
      const tri = new Path2D();
      const add = (pa: number, pb: number) => {
        const [x0, y0] = pointOf(f, pa, a0);
        const [x1, y1] = pointOf(f, pa, a1);
        const [x2, y2] = pointOf(f, pb, mid);
        tri.moveTo(x0, y0);
        tri.lineTo(x1, y1);
        tri.lineTo(x2, y2);
        tri.closePath();
      };
      add(c0, m);
      add(c1, m);
      ctx.fillStyle = STAIN_COLOURS.acen;
      ctx.fill(tri);
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 1;
      ctx.stroke(tri);
    }
  }

  function drawSegments(ctx: CanvasRenderingContext2D, f: Frame) {
    const lane = f.seg as [number, number];
    const from = model.segFirst[f.c] as number;
    const to = model.segFirst[f.c + 1] as number;
    for (let k = from; k < to; k += 1) {
      const s = model.seg[k] as KaryoModel["seg"][number];
      if (!setCanvasColour(ctx, "fillStyle", segColour(segT(s.value)), el))
        continue;
      const rc = rectOf(f, lane[0], lane[1], s.start, s.end);
      // At least a px along, so a short segment shows.
      if (vertical() && rc.h < 1) rc.h = 1;
      if (!vertical() && rc.w < 1) rc.w = 1;
      ctx.fillRect(rc.x, rc.y, rc.w, rc.h);
    }
  }

  function drawDensity(ctx: CanvasRenderingContext2D, f: Frame) {
    const lane = f.dens as [number, number];
    const c = model.chroms[f.c] as KaryoChrom;
    const back = rectOf(f, lane[0], lane[1], 0, c.length);
    if (setCanvasColour(ctx, "fillStyle", theme.grid, el)) {
      ctx.globalAlpha = 0.5;
      ctx.fillRect(back.x, back.y, back.w, back.h);
      ctx.globalAlpha = 1;
    }
    const counts = model.counts[f.c] as Uint32Array;
    const bin = opts.densityBin > 0 ? opts.densityBin : 1_000_000;
    for (let k = 0; k < counts.length; k += 1) {
      const n = counts[k] as number;
      if (!n) continue;
      if (!setCanvasColour(ctx, "fillStyle", densColour(densT(n)), el))
        continue;
      const rc = rectOf(
        f,
        lane[0],
        lane[1],
        k * bin,
        Math.min(c.length, (k + 1) * bin),
      );
      ctx.fillRect(
        rc.x,
        rc.y,
        Math.max(rc.w, vertical() ? 0 : 1),
        Math.max(rc.h, vertical() ? 1 : 0),
      );
    }
  }

  /** The colour key of variant `s`: its group, or the last key for none. */
  function tickPalette(): string[] {
    return model.group ? [...groupColors(), theme.muted] : [tickColour()];
  }
  function drawTicks(ctx: CanvasRenderingContext2D) {
    if (!hasTicks()) return;
    const colours = tickPalette();
    const m = colours.length;
    const on = model.group ? emphasis.active : null;
    const paths: (Path2D | null)[] = new Array(2 * m).fill(null);
    for (const f of frames) {
      if (!f.tick) continue;
      const [a, b] = f.tick;
      const from = model.first[f.c] as number;
      const to = model.first[f.c + 1] as number;
      // The key last drawn at each px along, plus one.
      const along = Math.ceil(model.maxLen * f.per) + 2;
      const stamp = new Uint16Array(along);
      for (let s = from; s < to; s += 1) {
        const g = model.group ? (model.group[s] as number) : 0;
        let key = g >= 0 ? g : m - 1;
        const faded = on !== null && (g >= 0 ? model.groups[g] : null) !== on;
        if (faded) key += m;
        const px = Math.round((model.pos[s] as number) * f.per);
        const at = Math.max(0, Math.min(along - 1, px));
        if (stamp[at] === key + 1) continue;
        stamp[at] = key + 1;
        let path = paths[key];
        if (!path) {
          path = new Path2D();
          paths[key] = path;
        }
        // Two px thick, so one variant shows.
        const p = f.along0 + px;
        if (vertical()) path.rect(a, p - 1, b - a, 2);
        else path.rect(p - 1, a, 2, b - a);
      }
    }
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

  // ---- overlay: names, axes, legends ----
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

  function drawOverlay() {
    svg.replaceChildren();
    if (!width || !height || !frames.length) {
      drawLegends();
      return;
    }
    const ax = axisStyle(theme);
    const mid = 0.35 * sizes.label;
    if (vertical()) {
      // An axis in Mb left of each row, a name under each chromosome.
      for (const row of rowsAt) {
        const x = margin.left - 0.5;
        svg.appendChild(
          line(x, row.top, x, row.top + row.length, ax.domainColor),
        );
        const t = mbTicks(row.length);
        t.ticks.forEach((v, k) => {
          const y = row.top + (v / (model.maxLen / 1e6)) * row.length;
          svg.appendChild(line(x - ax.tickLength, y, x, y, ax.tickColor));
          svg.appendChild(
            text(
              x - ax.tickLength - ax.tickPadding,
              y + mid,
              t.labels[k] ?? "",
              ax.labelColor,
              "end",
              sizes.label,
            ),
          );
        });
      }
      for (const f of frames) {
        const row = rowsAt.find((r) => r.top === f.along0);
        if (!row) continue;
        const name = nameOf(f.c);
        const x = (f.ideo[0] + f.ideo[1]) / 2;
        // Centred under the ideogram, held inside the plot.
        const w = tw(name);
        const cx = Math.max(
          margin.left + w / 2,
          Math.min(width - margin.right - w / 2, x),
        );
        const label = text(
          cx,
          row.top + row.length + 2 + sizes.label,
          name,
          ax.labelColor,
          "middle",
          sizes.label,
        );
        label.setAttribute("data-karyotype-chrom", name);
        svg.appendChild(label);
      }
    } else {
      // A name left of each chromosome that has room, an axis in Mb under them.
      let end = Number.NEGATIVE_INFINITY;
      const lh = 1.15 * sizes.label;
      for (const f of frames) {
        const y = (f.ideo[0] + f.ideo[1]) / 2;
        if (y - lh / 2 < end) continue;
        end = y + lh / 2;
        const name = nameOf(f.c);
        const label = text(
          margin.left - 8,
          y + mid,
          name,
          ax.labelColor,
          "end",
          sizes.label,
        );
        label.setAttribute("data-karyotype-chrom", name);
        svg.appendChild(label);
      }
      const row = rowsAt[0];
      if (row) {
        const last = frames[frames.length - 1] as Frame;
        const yAxis =
          Math.max(
            ...[last.ideo, last.seg, last.tick, last.dens]
              .filter((r): r is [number, number] => !!r)
              .map((r) => r[1]),
          ) + 4.5;
        svg.appendChild(
          line(
            margin.left,
            yAxis,
            margin.left + row.length,
            yAxis,
            ax.domainColor,
          ),
        );
        const t = mbTicks(row.length);
        t.ticks.forEach((v, k) => {
          const x = margin.left + (v / (model.maxLen / 1e6)) * row.length;
          svg.appendChild(
            line(x, yAxis, x, yAxis + ax.tickLength, ax.tickColor),
          );
          svg.appendChild(
            text(
              x,
              yAxis + ax.tickLength + ax.tickPadding + sizes.label,
              t.labels[k] ?? "",
              ax.labelColor,
              "middle",
              sizes.label,
            ),
          );
        });
      }
    }
    drawLegends();
    hideUnreadableColours(el, theme, svg);
  }

  function drawLegends() {
    const where = opts.legendPosition;
    if (!legends.length) return;
    const blockW = Math.max(...legends.map((l) => l.x + l.box.width));
    const blockH = Math.max(...legends.map((l) => l.y + l.box.height));
    // Over or under the plot, the legends keep inside its right margin.
    const x0 =
      where === "right"
        ? width - blockW
        : Math.max(0, Math.min(margin.left, width - margin.right - blockW));
    const y0 =
      where === "bottom" ? height - blockH : where === "top" ? 0 : margin.top;
    for (const l of legends) {
      if (l.ramp === null) {
        drawLegend(svg, l.box as LegendBox, {
          x: x0 + l.x,
          y: y0 + l.y,
          active: model.group ? emphasis.active : null,
          onHover: (key) => emphasis.hover(key),
          onClick: (key) => emphasis.click(key),
        });
      } else {
        drawRampLegend(svg, l.box as RampLegendBox, {
          x: x0 + l.x,
          y: y0 + l.y,
          id: l.ramp === "seg" ? segGrad : densGrad,
        });
      }
    }
  }

  // ---- hover ----
  /** The frame and the position under px (x, y), with the lane it is in. */
  function targetAt(x: number, y: number): Target | null {
    for (const f of frames) {
      const along = vertical() ? y : x;
      const across = vertical() ? x : y;
      const c = model.chroms[f.c] as KaryoChrom;
      const p = (along - f.along0) / f.per;
      const reach = 3 / f.per;
      if (p < -reach || p > c.length + reach) continue;
      const pos = Math.max(0, Math.min(c.length, p));
      const inLane = (r: [number, number] | null) =>
        !!r && across >= r[0] - 1 && across <= r[1] + 1;
      if (inLane(f.tick)) {
        const s = nearestTick(f, pos, reach);
        if (s >= 0) return { kind: "tick", frame: f, s };
      }
      if (inLane(f.dens)) {
        const bin = opts.densityBin > 0 ? opts.densityBin : 1_000_000;
        const k = Math.min(
          (model.counts[f.c] as Uint32Array).length - 1,
          Math.floor(pos / bin),
        );
        return { kind: "dens", frame: f, bin: k };
      }
      if (inLane(f.seg)) {
        const k = segmentAt(f.c, pos, reach);
        if (k >= 0) return { kind: "seg", frame: f, k };
      }
      if (inLane(f.ideo)) {
        for (const i of c.bands) {
          if (
            (model.bands.start[i] as number) <= pos &&
            pos <= (model.bands.end[i] as number)
          ) {
            return { kind: "band", frame: f, band: i };
          }
        }
      }
    }
    return null;
  }
  function nearestTick(f: Frame, pos: number, reach: number): number {
    const from = model.first[f.c] as number;
    const to = model.first[f.c + 1] as number;
    if (to <= from) return -1;
    const k = lastAtOrBefore(model.pos, from, to, pos);
    let best = -1;
    let gap = reach;
    for (const s of [k, k + 1]) {
      if (s < from || s >= to) continue;
      const d = Math.abs((model.pos[s] as number) - pos);
      if (d <= gap) {
        gap = d;
        best = s;
      }
    }
    return best;
  }
  function segmentAt(c: number, pos: number, reach: number): number {
    const from = model.segFirst[c] as number;
    const to = model.segFirst[c + 1] as number;
    if (to <= from) return -1;
    const k = lastAtOrBefore(model.segStarts, from, to, pos + reach);
    // Segments may overlap: the last that starts before the pointer and
    // reaches it, looking back over a few.
    for (let j = k; j >= from && j > k - 64; j -= 1) {
      const s = model.seg[j] as KaryoModel["seg"][number];
      if (s.end >= pos - reach) return j;
    }
    return -1;
  }

  function hoverBox(t: Target): { x: number; y: number; w: number; h: number } {
    const f = t.frame;
    const c = model.chroms[f.c] as KaryoChrom;
    switch (t.kind) {
      case "band":
        return rectOf(
          f,
          f.ideo[0],
          f.ideo[1],
          model.bands.start[t.band] as number,
          model.bands.end[t.band] as number,
        );
      case "seg": {
        const s = model.seg[t.k] as KaryoModel["seg"][number];
        return rectOf(
          f,
          (f.seg as [number, number])[0],
          (f.seg as [number, number])[1],
          s.start,
          s.end,
        );
      }
      case "dens": {
        const bin = opts.densityBin > 0 ? opts.densityBin : 1_000_000;
        return rectOf(
          f,
          (f.dens as [number, number])[0],
          (f.dens as [number, number])[1],
          t.bin * bin,
          Math.min(c.length, (t.bin + 1) * bin),
        );
      }
      default: {
        const p = model.pos[t.s] as number;
        const r = rectOf(
          f,
          (f.tick as [number, number])[0],
          (f.tick as [number, number])[1],
          p,
          p,
        );
        return vertical()
          ? { ...r, y: r.y - 1.5, h: 3 }
          : { ...r, x: r.x - 1.5, w: 3 };
      }
    }
  }
  function drawHover() {
    hoverLayer.replaceChildren();
    if (!hover) return;
    const b = hoverBox(hover);
    const r = document.createElementNS(SVG_NS, "rect");
    r.setAttribute("x", String(b.x - 1));
    r.setAttribute("y", String(b.y - 1));
    r.setAttribute("width", String(Math.max(1, b.w) + 2));
    r.setAttribute("height", String(Math.max(1, b.h) + 2));
    r.setAttribute("fill", "none");
    r.setAttribute("stroke", theme.foreground);
    r.setAttribute("stroke-width", "1.5");
    hoverLayer.appendChild(r);
  }

  function tipFor(t: Target): string {
    const c = model.chroms[t.frame.c] as KaryoChrom;
    const short = shortChromLabel(c.name);
    switch (t.kind) {
      case "band": {
        const b = model.bands;
        const name = b.name[t.band] ?? "";
        return [
          `<b>${escapeHTML(name ? `${short}${name}` : short)}</b>`,
          escapeHTML(
            formatLocus(
              c.name,
              b.start[t.band] as number,
              b.end[t.band] as number,
            ),
          ),
          `Giemsa stain: ${escapeHTML(b.stain[t.band] as string)}`,
        ].join("<br>");
      }
      case "seg": {
        const s = model.seg[t.k] as KaryoModel["seg"][number];
        return [
          `<b>${escapeHTML(formatLocus(c.name, s.start, s.end))}</b>`,
          `${escapeHTML(opts.valueLabel)}: ${escapeHTML(formatValue(s.value))}`,
        ].join("<br>");
      }
      case "dens": {
        const bin = opts.densityBin > 0 ? opts.densityBin : 1_000_000;
        const n = (model.counts[t.frame.c] as Uint32Array)[t.bin] as number;
        return [
          `<b>${n.toLocaleString("en-US")} variant${n === 1 ? "" : "s"}</b>`,
          escapeHTML(
            formatLocus(
              c.name,
              t.bin * bin,
              Math.min(c.length, (t.bin + 1) * bin),
            ),
          ),
        ].join("<br>");
      }
      default: {
        const i = model.row[t.s] as number;
        const lab = data.columns.label as ArrayLike<unknown> | undefined;
        const text = lab && lab[i] != null ? String(lab[i]) : "";
        const locus = formatLocus(c.name, model.pos[t.s] as number);
        const out = [`<b>${escapeHTML(text || locus)}</b>`];
        if (text) out.push(escapeHTML(locus));
        const g = model.group ? (model.group[t.s] as number) : -1;
        if (g >= 0) out.push(escapeHTML(model.groups[g] as string));
        return out.join("<br>");
      }
    }
  }

  const same = (a: Target | null, b: Target | null) => {
    if (!a || !b) return a === b;
    if (a.kind !== b.kind || a.frame !== b.frame) return false;
    switch (a.kind) {
      case "band":
        return a.band === (b as typeof a).band;
      case "seg":
        return a.k === (b as typeof a).k;
      case "dens":
        return a.bin === (b as typeof a).bin;
      default:
        return a.s === (b as typeof a).s;
    }
  };
  const onMove = (e: MouseEvent) => {
    const at = plot.pointer(e.clientX, e.clientY);
    const t = targetAt(at.x, at.y);
    if (!same(t, hover)) {
      hover = t;
      drawHover();
    }
    if (!t) tooltip.hide();
    else tooltip.show(tipFor(t), e.clientX, e.clientY);
  };
  const onLeave = () => {
    tooltip.hide();
    hover = null;
    drawHover();
  };
  el.addEventListener("mousemove", onMove);
  el.addEventListener("mouseleave", onLeave);

  function relayout() {
    ({ width, height } = plot.fit(outerW, outerH, theme));
    fitColours();
    fitLayout();
    layoutCanvas();
    hover = null;
    draw();
  }

  {
    const m = measure(el);
    outerW = m.width;
    outerH = m.height;
    relayout();
  }

  const instance: PlotomicsInstance<KaryotypeOptions> = {
    setData(next) {
      data = next;
      model = buildModel(data, opts);
      emphasis.clear();
      tooltip.hide();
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
        opts.chromosomes !== prev.chromosomes ||
        opts.densityBin !== prev.densityBin
      ) {
        model = buildModel(data, opts);
      }
      relayout();
    },
    resize(w, h) {
      outerW = w;
      outerH = h;
      relayout();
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

/**
 * The chromosomes of a genome as ideograms, with ticks at variants, blocks
 * over copy number segments and a strip of the number of variants. See the
 * module documentation for the data it reads.
 *
 * ```ts
 * const plot = createKaryotype(el, {
 *   data: { columns: { chrom, start, group } },
 *   options: { assembly: "hg19", density: true },
 * });
 * ```
 */
export const createKaryotype = withTitles(createUntitled);
