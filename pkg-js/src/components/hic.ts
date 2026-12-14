/**
 * Hi-C contact matrix: a symmetric genomic contact map drawn on the GPU.
 *
 * Chromatin contact matrices are large (thousands of bins per axis, so millions
 * of cells) and heavily skewed, so the intensity is shown on a log10 scale with
 * a perceptually uniform sequential colormap. The log scale starts at the
 * smallest positive value (or `vmin`), so balanced values well below 1 spread
 * over the colours as counts do. The CPU normalizes each level of
 * the matrix into an 8-bit single-channel texture: byte 0 is a missing cell,
 * byte 1 a cell with no signal, and bytes 2-255 span the color scale. `regl`
 * draws it as one textured quad. The colormap lookup runs in the fragment
 * shader, so pan and zoom are only an affine transform in UV space, with no DOM
 * node per cell and no new upload. Unlike float textures, 8-bit textures need
 * no WebGL extension. A precomputed level-of-detail (LOD) pyramid of
 * mean-pooled downsamples keeps very large matrices smooth. At each zoom level
 * the renderer samples the coarsest texture whose resolution still exceeds the
 * viewport, and skips the levels larger than the GPU's maximum texture size.
 *
 * SVG holds only the overlay, which has few elements: genomic coordinate ticks
 * along both axes and a colorbar legend. The renderer reads a dense row-major
 * matrix, or a sparse i/j/v triplet filled symmetrically into a dense buffer,
 * and needs no tile server (no HiGlass). That input leaves room for
 * multi-resolution or binned tiles to feed the same renderer later.
 *
 * The view always stays inside the map, down to a window of a few bins. A
 * double-click or the reset button in the top right corner of the map goes back
 * to the whole map (see core/view.ts). The wheel zooms only over the map, so
 * over the axes and the colour bar it scrolls the page.
 */
import {
  type PlotomicsData,
  type PlotomicsFactory,
  type PlotomicsInstance,
  type PlotomicsTheme,
  type RampName,
  resolveTheme,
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
  RAMPS,
  type RGB,
  colorDomain,
  domainTicks,
  fitDomainTicks,
  formatTick,
  formatTicks,
  formatValue,
  isDivergingRamp,
  createResetButton,
  axisStyle,
  type LegendPosition,
  type RampLegendBox,
  type RampTicks,
  layoutRampLegend,
  drawRampLegend,
  rampLegendWidth,
  type Transition,
  animate,
} from "../core/index.js";
import { type TitleOptions, titleGaps, withTitles } from "../core/titles.js";
import { placeAxisTitle } from "../core/axis.js";
import { releaseRegl } from "../core/gl.js";
import { guardDestroy, uniqueId } from "../core/dom.js";
import createREGL from "regl";
import type { Regl, Texture2D, DrawCommand } from "regl";
import { hideUnreadableColours, resolveColour } from "../core/paint.js";
import {
  type AxisView,
  type PlotArea,
  fitRange,
  isRange,
  onlyDomain,
} from "../core/stack.js";

/** Any colour ramp of the core: "viridis", "rdbu", "ltc" or "ltcdiv". */
export type HicColormap = RampName;
export type HicTransform = "log" | "linear";

export interface HicOptions extends TitleOptions {
  /**
   * Colormap for intensity: sequential `"viridis"` or `"ltc"`, or diverging
   * `"rdbu"` or `"ltcdiv"`. A diverging map puts its middle colour on 0 with
   * the linear transform, and on 1 with the log transform, as for ratios
   * such as observed over expected.
   */
  colormap: HicColormap;
  /**
   * Intensity transform applied before color mapping: `"log"` for log10,
   * or `"linear"`. On the log scale a value of 0 or less has no colour and
   * is drawn as background.
   */
  transform: HicTransform;
  /**
   * Upper clip of the intensity scale. With `null`, a high percentile is picked
   * automatically.
   */
  vmax: number | null;
  /**
   * Lower clip of the intensity scale. With the log transform, or when `vmin`
   * is 0 or more, values at or below it are drawn as background (no
   * contacts). With the linear transform and a negative `vmin` (for example
   * observed/expected log2 ratios), values below it take the lowest color.
   * `null` picks it: 0 on the linear scale, the smallest positive value on
   * the log scale, and for a diverging map the mirror of `vmax` about its
   * middle.
   */
  vmin: number | null;
  /** Percentile (0-1) that sets the vmax when `vmax` is null. */
  vmaxPercentile: number;
  /** Treat the matrix as symmetric (mirror sparse i/j/v across the diagonal). */
  symmetric: boolean;
  /** Axis title or chromosome label. */
  label: string;
  /**
   * Colour bar title. `null` gives "contacts (log)" with the log transform
   * and "contacts" otherwise.
   */
  legendTitle: string | null;
  /**
   * Where the colour bar goes: "right" (the default) beside the map,
   * upright and as tall as the map; "top" or "bottom", flat in a band above
   * the map or under its axis; or "none".
   */
  legendPosition: LegendPosition;
  /**
   * The range in view, in the units of the axes: genome coordinates for a
   * map with a `binSize` or `start`, else bins. The map is square, so the
   * range shows on both axes. `null` (the default) shows the whole map. A
   * zoom, a pan, a reset or new data moves the view again. A stack sets it
   * to line the map up with a track (see `createStack`).
   */
  xDomain: [number, number] | null;
  /** As `xDomain`, which it gives way to when both are set. */
  yDomain: [number, number] | null;
  /**
   * Called with the range in view on each axis, as `xDomain` takes it,
   * after the user zooms, pans or resets the view. JavaScript only.
   */
  onView: ((view: AxisView) => void) | null;
  theme: Partial<PlotomicsTheme>;
}

/** The handle {@link createHic} returns. */
export interface HicInstance extends PlotomicsInstance<HicOptions> {
  /**
   * Go back to the view of the whole map, as a double-click or the reset
   * button does. Does nothing after `destroy()`.
   */
  resetView(): void;
  /**
   * Where the map is drawn in the element, and the range in view on each
   * axis, as `xDomain` takes it.
   */
  plotArea(): PlotArea;
}

export const defaultHicOptions: HicOptions = {
  colormap: "viridis",
  transform: "log",
  vmax: null,
  vmin: null,
  vmaxPercentile: 0.99,
  symmetric: true,
  label: "",
  legendTitle: null,
  legendPosition: "right",
  xDomain: null,
  yDomain: null,
  onView: null,
  theme: {},
};

/** Margins at the least; the text of the axes and colour bar can widen them. */
const MARGIN = { top: 16, right: 96, bottom: 46, left: 60 };
/** The largest share of the widget's width or height that a margin takes. */
const MAX_MARGIN_SHARE = 0.35;
const SVG_NS = "http://www.w3.org/2000/svg";
/** Gap between the map and a colour bar at the right. */
const COLORBAR_GAP = 22;
/** Right margin with no colour bar there, at the least. */
const BARE_RIGHT = 16;
/** Gap between a colour bar band and the map's axis. */
const BAND_GAP = 10;
/** The largest share of the height that a colour bar band takes. */
const MAX_BAND_SHARE = 0.3;
const COLORMAP_SIZE = 256;
/** Smallest zoom window, in bins (or the whole matrix when it is smaller). */
const MIN_VIEW_BINS = 4;

// ---------------------------------------------------------------------------
// Pure helpers (unit-tested without a GPU; see test/hic.test.ts)
// ---------------------------------------------------------------------------

/** Read `n` from meta (or infer from a dense column length). */
export function matrixSize(
  meta: Record<string, unknown> | undefined,
  denseLength?: number,
): number {
  const n = meta?.n;
  if (typeof n === "number" && n > 0) return Math.floor(n);
  if (denseLength && denseLength > 0) {
    const s = Math.round(Math.sqrt(denseLength));
    if (s * s === denseLength) return s;
  }
  return 0;
}

/**
 * Build a dense row-major `Float32Array` of length n*n from a sparse COO
 * triplet. When `symmetric`, each (i,j) also fills (j,i). Out-of-range indices
 * are skipped rather than throwing so a partially-specified upper triangle is
 * accepted.
 */
export function densifySymmetric(
  i: ArrayLike<number>,
  j: ArrayLike<number>,
  v: ArrayLike<number>,
  n: number,
  symmetric = true,
): Float32Array {
  const out = new Float32Array(n * n);
  const m = Math.min(i.length, j.length, v.length);
  for (let k = 0; k < m; k += 1) {
    const r = i[k] as number;
    const c = j[k] as number;
    // A missing value (null, which is how R's JSON sends NA) is NaN, not 0.
    const raw = v[k] as number | null | undefined;
    const val = raw == null ? Number.NaN : raw;
    if (r < 0 || r >= n || c < 0 || c >= n) continue;
    out[r * n + c] = val;
    if (symmetric) out[c * n + r] = val;
  }
  return out;
}

/**
 * Approximate an upper percentile of the strictly positive, finite entries via
 * a fixed log-spaced histogram — O(len) with no allocation of a sorted copy, so
 * it scales to millions of cells. NaN and Infinity are left out. Returns 1 when
 * there are no positive values.
 */
export function autoVmax(values: ArrayLike<number>, percentile = 0.99): number {
  return upperPercentile(values, percentile);
}

/**
 * {@link autoVmax} of the entries as `read` gives them, or as they are.
 * `read` maps an entry to the size to rank it by; one it maps to 0 or less,
 * or to a value that is not finite, is left out.
 */
function upperPercentile(
  values: ArrayLike<number>,
  percentile: number,
  read?: (v: number) => number,
): number {
  const n = values.length;
  let max = 0;
  let positive = 0;
  for (let k = 0; k < n; k += 1) {
    const v = read ? read(values[k] as number) : (values[k] as number);
    if (v > 0 && v < Infinity) {
      positive += 1;
      if (v > max) max = v;
    }
  }
  if (positive === 0 || max <= 0) return 1;
  const BINS = 1024;
  const logMax = Math.log1p(max);
  const hist = new Int32Array(BINS);
  for (let k = 0; k < n; k += 1) {
    const v = read ? read(values[k] as number) : (values[k] as number);
    if (!(v > 0 && v < Infinity)) continue;
    let b = Math.floor((Math.log1p(v) / logMax) * BINS);
    if (b >= BINS) b = BINS - 1;
    if (b < 0) b = 0;
    hist[b] = (hist[b] as number) + 1;
  }
  const target = percentile * positive;
  let cum = 0;
  for (let b = 0; b < BINS; b += 1) {
    cum += hist[b] as number;
    if (cum >= target) {
      const frac = (b + 1) / BINS;
      return Math.max(1e-9, Math.expm1(frac * logMax));
    }
  }
  return max;
}

/** The smallest finite value above 0, or NaN when there is none. */
export function minPositive(values: ArrayLike<number>): number {
  let min = Number.POSITIVE_INFINITY;
  for (let k = 0; k < values.length; k += 1) {
    const v = values[k] as number;
    if (v > 0 && v < min) min = v;
  }
  return Number.isFinite(min) ? min : Number.NaN;
}

/**
 * The colour scale of a Hi-C map: its low and high ends, and the floor at
 * or below which a cell is drawn as background, as no contacts.
 */
export interface HicScale {
  lo: number;
  hi: number;
  floor: number;
}

/**
 * The colour scale for `values`. A sequential map runs from `vmin` to
 * `vmax`. `vmax` is a high percentile of the positive values when not
 * given. `vmin` is 0 on the linear scale when not given, and on the log
 * scale it is the smallest positive value unless a positive `vmin` is
 * given, or a tenth of `vmax` when no positive value lies under `vmax`, so
 * those values take the top colour. Values at or below the given
 * `vmin`, or 0, are background, except
 * below a negative `vmin` on the linear scale, where they take the lowest
 * colour. A diverging map is centred, as {@link colorDomain} centres it: on
 * 0 on the linear scale and on 1 on the log scale, with the high percentile
 * of the distance from the middle for an end not given, and an end given
 * alone mirrored. Only a value of 0 or less on the log scale is background
 * then.
 */
export function hicScale(
  values: ArrayLike<number>,
  opts: {
    vmin: number | null;
    vmax: number | null;
    vmaxPercentile: number;
    transform: HicTransform;
    diverging: boolean;
  },
): HicScale {
  const log = opts.transform === "log";
  const given = (v: number | null | undefined) =>
    typeof v === "number" && Number.isFinite(v) ? v : null;
  const vmin = given(opts.vmin);
  const vmax = given(opts.vmax);
  if (opts.diverging) {
    // In log10 units on the log scale, where the middle, 1, is 0.
    const f = (v: number | null) =>
      v == null ? null : log ? (v > 0 ? Math.log10(v) : null) : v;
    const m = upperPercentile(values, opts.vmaxPercentile, (v) =>
      Math.abs(log ? Math.log10(v) : v),
    );
    const [lo, hi] = colorDomain([-m, m], {
      vmin: f(vmin),
      vmax: f(vmax),
      diverging: true,
    });
    return log
      ? { lo: 10 ** lo, hi: 10 ** hi, floor: 0 }
      : { lo, hi, floor: Number.NEGATIVE_INFINITY };
  }
  const hi = vmax ?? autoVmax(values, opts.vmaxPercentile);
  if (log) {
    const floor = Math.max(0, vmin ?? 0);
    const start = floor > 0 ? floor : minPositive(values);
    // With every positive value at or above vmax (one value repeated, or a
    // vmax under the smallest), the scale starts a decade lower so those
    // values take the top colour. The automatic vmax can sit a rounding
    // step above the one value.
    const lo = start * (1 + 1e-9) < hi ? start : hi / 10;
    return { lo, hi, floor };
  }
  const lo = vmin ?? 0;
  return { lo, hi, floor: lo >= 0 ? lo : Number.NEGATIVE_INFINITY };
}

/**
 * Normalize a value into [0,1] given a transform and clip bounds. The log
 * scale is log10, from `vmin` to `vmax`; it needs a `vmin` above 0, and
 * puts a value of 0 or less, and every value on a scale that does not
 * start above 0, at 0.
 */
export function normalizeIntensity(
  v: number,
  vmin: number,
  vmax: number,
  transform: HicTransform,
): number {
  if (transform === "log") {
    if (!(vmin > 0) || !(v > 0)) return 0;
    const lo = Math.log10(vmin);
    const hi = Math.log10(Math.max(vmin, vmax));
    if (hi <= lo) return 0;
    const t = (Math.log10(v) - lo) / (hi - lo);
    return t < 0 ? 0 : t > 1 ? 1 : t;
  }
  if (vmax <= vmin) return 0;
  const t = (v - vmin) / (vmax - vmin);
  return t < 0 ? 0 : t > 1 ? 1 : t;
}

/**
 * Encode raw intensities as texture bytes for the shader. Byte 0 is a missing
 * cell (NaN), byte 1 a cell at or below `floor`, which has no signal, and
 * bytes 2-255 map linearly onto the color scale. Both 0 and 1 draw the
 * background, but a missing cell is left out when the shader blends
 * neighbouring cells, while a cell with no signal is blended in as the
 * value under the scale. `floor` is, unless given, `vmin` when it is 0 or
 * more and nothing otherwise, and with the log transform `vmin` or 0,
 * whichever is higher; a negative `vmin` on the linear scale clamps low
 * values to the lowest color instead.
 */
export function encodeIntensity(
  values: ArrayLike<number>,
  vmin: number,
  vmax: number,
  transform: HicTransform,
  floor = transform === "log"
    ? Math.max(0, vmin)
    : vmin >= 0
      ? vmin
      : Number.NEGATIVE_INFINITY,
): Uint8Array {
  const out = new Uint8Array(values.length);
  for (let k = 0; k < values.length; k += 1) {
    const v = values[k] as number;
    if (Number.isNaN(v)) continue;
    if (v <= floor) {
      out[k] = 1;
      continue;
    }
    const t = normalizeIntensity(v, vmin, vmax, transform);
    out[k] = 2 + Math.round(t * 253);
  }
  return out;
}

/**
 * Build a mean-pooled level-of-detail pyramid. Level 0 is the full matrix;
 * each subsequent level halves resolution (2x2 average) until it is <=
 * `minSize`. NaN cells (masked bins in a balanced matrix) are left out of the
 * mean, so one masked bin does not blank its block; a block with no numbers
 * stays NaN. Returns `{ size, data }[]` from finest (level 0) to coarsest.
 * Cheap enough to compute once per dataset.
 */
export function buildLODPyramid(
  dense: Float32Array,
  n: number,
  minSize = 64,
): { size: number; data: Float32Array }[] {
  const levels: { size: number; data: Float32Array }[] = [
    { size: n, data: dense },
  ];
  let cur = dense;
  let size = n;
  while (size > minSize && size > 1) {
    const half = Math.ceil(size / 2);
    const next = new Float32Array(half * half);
    for (let r = 0; r < half; r += 1) {
      for (let c = 0; c < half; c += 1) {
        const r0 = r * 2;
        const c0 = c * 2;
        let sum = 0;
        let cnt = 0;
        for (let dr = 0; dr < 2; dr += 1) {
          const rr = r0 + dr;
          if (rr >= size) continue;
          for (let dc = 0; dc < 2; dc += 1) {
            const cc = c0 + dc;
            if (cc >= size) continue;
            const v = cur[rr * size + cc] as number;
            if (Number.isNaN(v)) continue;
            sum += v;
            cnt += 1;
          }
        }
        next[r * half + c] = cnt > 0 ? sum / cnt : Number.NaN;
      }
    }
    levels.push({ size: half, data: next });
    cur = next;
    size = half;
  }
  return levels;
}

/**
 * Pick the LOD level to sample: the coarsest level that still shows at least
 * one texel per device pixel inside the visible window, returned as an index
 * into the pyramid (0 = finest). Each coarser level is the *whole* matrix at
 * half resolution, so the effective texels covering the window scale with the
 * visible fraction `visibleBins / fullSize`. Sampling the coarsest level that
 * still meets the pixel budget minimizes GPU texture reads without visible
 * blur; the shader blends the four texels around each pixel for a smooth look
 * between, leaving out the texels without data.
 */
export function pickLODLevel(
  levels: { size: number }[],
  visibleBins: number,
  pixelSpan: number,
): number {
  if (levels.length <= 1) return 0;
  const fullSize = (levels[0] as { size: number }).size;
  const frac = Math.min(1, visibleBins / fullSize);
  // Walk coarse -> fine; the first level whose in-window texel count meets the
  // pixel budget is the cheapest acceptable one.
  for (let l = levels.length - 1; l >= 0; l -= 1) {
    const windowTexels = (levels[l] as { size: number }).size * frac;
    if (windowTexels >= pixelSpan) return l;
  }
  return 0;
}

/** Nice, human-friendly tick step for a bin/coordinate span. */
export function niceTickStep(span: number, target = 6): number {
  if (span <= 0) return 1;
  const raw = span / target;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const norm = raw / mag;
  const step = norm >= 5 ? 5 : norm >= 2 ? 2 : 1;
  return step * mag;
}

/**
 * Tick step for the window [lo, hi], never below `minStep`. Bin-index axes pass
 * 1 so a narrow window does not get half-bin ticks.
 */
export function tickStep(
  lo: number,
  hi: number,
  target = 6,
  minStep = 0,
): number {
  return Math.max(minStep, niceTickStep(hi - lo, target));
}

/** Tick positions (bin indices) across the current visible window [lo, hi]. */
export function axisTicks(
  lo: number,
  hi: number,
  target = 6,
  minStep = 0,
): number[] {
  const step = tickStep(lo, hi, target, minStep);
  const first = Math.ceil(lo / step - 1e-9);
  const out: number[] = [];
  // Multiply, do not accumulate, so 0.1-sized steps do not drift.
  // `+ 0` turns -0 (from ceil of a tiny negative) into 0.
  for (let k = first; k * step <= hi + 1e-9; k += 1) out.push(k * step + 0);
  return out;
}

/**
 * Format a genomic coordinate (bp) compactly as bp, kb or Mb. `step` is the
 * spacing in bp between the values being labelled (the tick step, or the bin
 * size for a single bin); it sets the number of decimals, so neighbouring
 * labels never print the same text. Without a step, up to three significant
 * digits are kept and trailing zeros after the decimal point are dropped.
 */
export function formatCoord(bp: number, step = 0): string {
  const [div, unit] = coordUnit(Math.abs(bp));
  const v = bp / div;
  if (step > 0) return `${v.toFixed(decimalsFor(step / div))}${unit}`;
  if (div === 1) return `${Math.round(bp)}`;
  const s = v.toPrecision(3);
  return `${s.includes(".") ? s.replace(/\.?0+$/, "") : s}${unit}`;
}

/** The unit for a coordinate of `bp`: Mb from a million, kb from a thousand. */
function coordUnit(bp: number): [number, string] {
  return bp >= 1e6 ? [1e6, "Mb"] : bp >= 1e3 ? [1e3, "kb"] : [1, ""];
}

/**
 * The labels of the ticks of one genomic axis at `bps`, on multiples of
 * `step` bp, all in one unit: the unit of the largest, as
 * {@link formatCoord} picks it, so an axis reads "0.8Mb, 1.0Mb", never
 * "800kb, 1.0Mb". The step sets the decimals, so every label is exact and
 * neighbours never read the same. 0 reads "0".
 */
export function formatCoords(bps: readonly number[], step: number): string[] {
  let max = 0;
  for (const bp of bps) {
    if (Number.isFinite(bp)) max = Math.max(max, Math.abs(bp));
  }
  const [div, unit] = coordUnit(max);
  const decimals = step > 0 ? decimalsFor(step / div) : 0;
  return bps.map((bp) =>
    bp === 0 ? "0" : `${(bp / div).toFixed(decimals)}${unit}`,
  );
}

/** A labelled value of a colour bar and its place along the bar. */
export interface ColorbarTick {
  value: number;
  label: string;
  /** 0 at the bottom of the bar, the low end of the scale, to 1 at the top. */
  at: number;
}

/**
 * The scale of a Hi-C colour bar: its ends and the place of a value along
 * it, as {@link normalizeIntensity} maps the value to a colour. A scale with
 * no width is flat and places every value at the middle. A log scale that
 * does not start above 0 has no ends.
 */
function colorbarScale(
  vmin: number,
  vmax: number,
  transform: HicTransform,
): { lo: number; hi: number; flat: boolean; at: (v: number) => number } {
  if (transform === "log") {
    if (!(vmin > 0)) {
      return { lo: Number.NaN, hi: Number.NaN, flat: true, at: () => 0.5 };
    }
    const lo = vmin;
    const hi = Math.max(lo, vmax);
    const l0 = Math.log10(lo);
    const l1 = Math.log10(hi);
    const flat = !(l1 > l0);
    return {
      lo,
      hi,
      flat,
      at: (v) => (flat ? 0.5 : (Math.log10(v) - l0) / (l1 - l0)),
    };
  }
  const flat = !(vmax > vmin);
  return {
    lo: vmin,
    hi: vmax,
    flat,
    at: (v) => (flat ? 0.5 : (v - vmin) / (vmax - vmin)),
  };
}

/**
 * The candidate values for a log colour bar, densest first. A scale that
 * holds two powers of ten or more is labelled at 1, 2 and 5 times each
 * power of ten, then at every power, every second power and so on. Below
 * that the candidates are round linear ticks, each at its place on the
 * log scale. `exponent` says which notation the powers take (see
 * powerLabel): the exponent form when the scale reaches a billion or goes
 * below a thousandth.
 */
function logColorbarSets(
  lo: number,
  hi: number,
): { sets: number[][]; powers: boolean; exponent: boolean } {
  const kLow = Math.ceil(Math.log10(lo) - 1e-9);
  const kTop = Math.floor(Math.log10(hi) + 1e-9);
  if (kTop <= kLow) {
    const sets: number[][] = [];
    for (let count = 5; count >= 1; count -= 1) {
      sets.push(domainTicks(lo, hi, count).ticks.filter((v) => v > 0));
    }
    return { sets, powers: false, exponent: false };
  }
  const dense: number[] = [];
  for (let k = kLow; k <= kTop; k += 1) {
    for (const m of [1, 2, 5]) {
      const v = Number((m * 10 ** k).toPrecision(12));
      if (v >= lo && v <= hi) dense.push(v);
    }
  }
  const sets = [dense];
  for (let every = 1; every <= kTop - kLow + 1; every += 1) {
    const powers: number[] = [];
    for (let k = kTop; k >= kLow; k -= every) {
      powers.unshift(Number((10 ** k).toPrecision(12)));
    }
    sets.push(powers);
  }
  return { sets, powers: true, exponent: kTop >= 9 || kLow <= -4 };
}

/**
 * A power of ten, or 2 or 5 times one, as a log colour bar labels it,
 * exactly and in at most five characters. Between a thousandth and a
 * billion each takes the unit of its own size, as log scales print them:
 * "0.001", "1", "200", "5k", "100k", "1M", "500M". With `exponent`, for a
 * scale that reaches a billion or goes below a thousandth, every one takes
 * the exponent form: "1e+0", "2e+3", "1e+15", "5e-6". 0 reads "0".
 */
function powerLabel(v: number, exponent: boolean): string {
  if (v === 0) return "0";
  const exact = (x: number) => String(Number(x.toPrecision(12)));
  if (exponent) {
    const k = Math.floor(Math.log10(v) + 1e-9);
    return `${exact(v / 10 ** k)}e${k < 0 ? "-" : "+"}${Math.abs(k)}`;
  }
  if (v < 1e3) return exact(v);
  return v < 1e6 ? `${exact(v / 1e3)}k` : `${exact(v / 1e6)}M`;
}

/**
 * Labels for the round values of a log colour bar, in one notation for the
 * bar: powers of ten as {@link powerLabel} writes them, and round linear
 * ticks, for a scale below two powers of ten above 1, as
 * {@link formatTicks} writes them, in the unit and decimals of their step.
 */
function logColorbarLabels(
  values: number[],
  kind: { powers: boolean; exponent: boolean },
): string[] {
  if (kind.powers) return values.map((v) => powerLabel(v, kind.exponent));
  const step =
    values.length > 1
      ? Math.abs((values[1] as number) - (values[0] as number))
      : 0;
  return formatTicks(values, step > 0 ? step : 1);
}

/**
 * Round values to label on the colour bar of a Hi-C map, for the scale from
 * `vmin` to `vmax` under `transform`, on a bar `lengthPx` long, with their
 * labels in one format and their places along the bar. The labels keep
 * `minGapPx` between them (`endGapPx` for a linear bar left with its two
 * ends). A linear bar takes round ticks as the heatmap and clustermap colour
 * bars do. When their labels are wider than `roomPx`, as `labelPx`
 * measures them, it takes the exponent form, then a coarser step with
 * shorter labels. A log bar takes
 * powers of ten, with 2 and 5 times them when the bar has room, keeping the
 * top power when it thins them; a scale that holds fewer than two powers of
 * ten takes round linear ticks, each at its place on the log scale. A flat
 * scale has one label, at the middle.
 */
export function hicColorbarTicks(
  vmin: number,
  vmax: number,
  transform: HicTransform,
  lengthPx: number,
  opts: {
    minGapPx: number;
    endGapPx: number;
    roomPx?: number;
    labelPx?: (label: string) => number;
  },
): ColorbarTick[] {
  const s = colorbarScale(vmin, vmax, transform);
  if (!Number.isFinite(s.lo) || !Number.isFinite(s.hi)) return [];
  if (s.flat) return [{ value: s.hi, label: formatTick(s.hi, 0), at: 0.5 }];
  const ticksOf = (values: number[], labels: string[]) =>
    values.map((value, k) => ({
      value,
      label: labels[k] ?? "",
      at: s.at(value),
    }));
  if (transform !== "log") {
    const { roomPx, labelPx } = opts;
    let best: ColorbarTick[] = [];
    for (let maxCount = 4; maxCount >= 1; maxCount -= 1) {
      const { ticks, step } = fitDomainTicks(s.lo, s.hi, lengthPx, {
        maxCount,
        minGapPx: opts.minGapPx,
        endGapPx: opts.endGapPx,
      });
      const fit = (labels: string[]) =>
        roomPx === undefined ||
        !labelPx ||
        labels.every((label) => labelPx(label) <= roomPx);
      const labels = formatTicks(ticks, step);
      best = ticksOf(ticks, labels);
      if (fit(labels)) break;
      // Labels in their unit can be wider than the exponent form, such as
      // "10000M" for "1e+10": the exponent form goes before a coarser step.
      const exponent = formatTicks(ticks, step, { exponent: true });
      if (fit(exponent)) return ticksOf(ticks, exponent);
    }
    return best;
  }
  const gapOk = (lower: number, upper: number) =>
    (s.at(upper) - s.at(lower)) * lengthPx >= opts.minGapPx;
  const fits = (values: number[]) =>
    values.every((v, k) => k === 0 || gapOk(values[k - 1] as number, v));
  const kind = logColorbarSets(s.lo, s.hi);
  const sets = kind.sets.filter((set) => set.length > 0);
  const chosen = sets.find(fits);
  if (chosen) return ticksOf(chosen, logColorbarLabels(chosen, kind));
  // The sparsest set, thinned from the top so no two labels touch, each
  // value keeping the label the whole set gives it.
  const last = sets[sets.length - 1] ?? [];
  const labels = logColorbarLabels(last, kind);
  const kept: number[] = [];
  const keptLabels: string[] = [];
  for (let k = last.length - 1; k >= 0; k -= 1) {
    const v = last[k] as number;
    const upper = kept[0];
    if (upper === undefined || gapOk(v, upper)) {
      kept.unshift(v);
      keptLabels.unshift(labels[k] ?? "");
    }
  }
  return ticksOf(kept, keptLabels);
}

/**
 * Every label {@link hicColorbarTicks} can give for a scale, at any length
 * of bar, so the margin for them is known before the bar's length is.
 */
export function hicColorbarLabels(
  vmin: number,
  vmax: number,
  transform: HicTransform,
): string[] {
  const s = colorbarScale(vmin, vmax, transform);
  if (!Number.isFinite(s.lo) || !Number.isFinite(s.hi)) return [];
  if (s.flat) return [formatTick(s.hi, 0)];
  const out: string[] = [];
  if (transform !== "log") {
    for (let count = 1; count <= 10; count += 1) {
      const t = domainTicks(s.lo, s.hi, count);
      out.push(...formatTicks(t.ticks, t.step));
    }
    return out;
  }
  const kind = logColorbarSets(s.lo, s.hi);
  for (const set of kind.sets) out.push(...logColorbarLabels(set, kind));
  return out;
}

/**
 * Decimals needed to write `x` exactly (2.5 needs 1, 0.25 needs 2), at most 6.
 * Tick values are whole multiples of the step, so they need no more.
 */
function decimalsFor(x: number): number {
  for (let d = 0; d < 6; d += 1) {
    const scaled = x * 10 ** d;
    if (Math.abs(scaled - Math.round(scaled)) < 1e-6 * Math.max(1, scaled)) {
      return d;
    }
  }
  return 6;
}

/** Sample the named colormap into a Uint8 RGBA lookup texture (256x1). */
export function colormapLUT(name: HicColormap): Uint8Array {
  const fn = RAMPS[name] ?? RAMPS.viridis;
  const lut = new Uint8Array(COLORMAP_SIZE * 4);
  for (let i = 0; i < COLORMAP_SIZE; i += 1) {
    const [r, g, b]: RGB = fn(i / (COLORMAP_SIZE - 1));
    lut[i * 4 + 0] = Math.round(r);
    lut[i * 4 + 1] = Math.round(g);
    lut[i * 4 + 2] = Math.round(b);
    lut[i * 4 + 3] = 255;
  }
  return lut;
}

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

interface Level {
  size: number;
  data: Float32Array;
  /** Encoded bytes for the current scale; built on first use. */
  bytes: Uint8Array | null;
  texture: Texture2D | null;
}

const createUntitled: PlotomicsFactory<HicOptions, HicInstance> = (
  el,
  initial,
) => {
  let opts: HicOptions = mergeOptions(defaultHicOptions, initial.options);
  let theme = resolveTheme(opts.theme);
  let sizes = textSizes(theme);
  let data: PlotomicsData = initial.data ?? { columns: {} };

  // Matrix state.
  let n = 0; // bins per axis
  let binSize = 1; // bp per bin (from meta.binSize)
  let start = 0; // bp where bin 0 starts (from meta.start)
  let dense: Float32Array | null = null;
  let levels: Level[] = [];
  // The colour scale for the matrix and the options.
  let scale: HicScale = { lo: 0, hi: 1, floor: 0 };

  // View window in bin coordinates: [lo, hi] on both axes (square, symmetric).
  let viewLo = 0;
  let viewHi = 1;

  let width = 0;
  let height = 0;

  el.style.position = el.style.position || "relative";
  const canvas = document.createElement("canvas");
  canvas.style.cssText = "position:absolute;display:block;cursor:grab;";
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
  // Over the map, in its top right corner.
  const resetButton = createResetButton(
    plot.box,
    el,
    () => resetView(),
    () => canvas,
  );

  let regl: Regl | null = null;
  let draw: DrawCommand | null = null;
  let cmapTex: Texture2D | null = null;
  /** The theme background as unit RGB, read at each draw. */
  let background: [number, number, number] = [1, 1, 1];
  let maxTextureSize = Infinity;
  // Set when WebGL is missing or a draw failed; the overlay still renders and
  // no method throws.
  let glBroken = false;
  // One id per instance, distinct across widgets that load the module
  // again each (as anywidget does), so a per-module counter is not enough.
  const uid = uniqueId("plotomics-hic");

  /** Set up WebGL once; on any failure, mark it broken and draw no matrix. */
  function initGL() {
    if (regl || glBroken) return;
    try {
      setupGL();
    } catch (err) {
      // setupGL assigns these, which TypeScript cannot see from here.
      (cmapTex as Texture2D | null)?.destroy?.();
      releaseRegl(regl as Regl | null);
      regl = null;
      draw = null;
      cmapTex = null;
      glBroken = true;
      console.error("plotomics hic: WebGL setup failed", err);
    }
  }

  function setupGL() {
    regl = createREGL({
      canvas,
      attributes: { antialias: false, preserveDrawingBuffer: true },
    });
    maxTextureSize = regl.limits.maxTextureSize;
    cmapTex = regl.texture({
      data: colormapLUT(opts.colormap),
      width: COLORMAP_SIZE,
      height: 1,
      format: "rgba",
      type: "uint8",
      mag: "linear",
      min: "linear",
      wrap: "clamp",
    });
    draw = regl({
      vert: `
        precision highp float;
        attribute vec2 position;
        varying vec2 uv;
        uniform vec2 uvLo, uvHi;
        void main() {
          vec2 t = position * 0.5 + 0.5;      // [0,1] quad space
          uv = mix(uvLo, uvHi, t);            // window into the matrix
          // flip Y so bin 0 is at the top (matrix / image convention)
          gl_Position = vec4(position.x, -position.y, 0.0, 1.0);
        }`,
      frag: `
        precision highp float;
        varying vec2 uv;
        uniform sampler2D matrix;   // byte: 0 = missing, 1 = no signal, 2-255 = scale
        uniform sampler2D cmap;     // 256x1 colormap LUT
        uniform vec3 background;
        uniform float levelSize;    // texels on a side of the matrix texture
        uniform float blend;        // 1 to blend the four nearest texels, 0 for one
        // The byte of the texel in column p.x and row p.y.
        float texel(vec2 p) {
          return texture2D(matrix, (p + 0.5) / levelSize).r * 255.0;
        }
        void main() {
          if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
            gl_FragColor = vec4(background, 1.0);
            return;
          }
          // The four texels around uv, weighted as linear filtering would
          // weight them. The filtering is done here, over the texels that are
          // not missing: blending byte 0 into its neighbours would draw a
          // missing bin as a smaller value, a colour of the scale.
          vec2 p = uv * levelSize - 0.5;
          vec2 i = floor(p);
          vec2 f = p - i;
          if (blend < 0.5) f = step(0.5, f);
          vec4 b = vec4(
            texel(i),
            texel(i + vec2(1.0, 0.0)),
            texel(i + vec2(0.0, 1.0)),
            texel(i + vec2(1.0, 1.0))
          );
          vec4 w = vec4(
            (1.0 - f.x) * (1.0 - f.y),
            f.x * (1.0 - f.y),
            (1.0 - f.x) * f.y,
            f.x * f.y
          );
          vec4 has = step(0.5, b);
          float weight = dot(w, has);
          // Background where most of the pixel falls on missing texels.
          if (weight < 0.5) { gl_FragColor = vec4(background, 1.0); return; }
          // Byte 1 is a cell with no signal. The background shows only where
          // nearly all of the pixel has no contacts.
          float none = dot(w, has * (1.0 - step(1.5, b)));
          if (none > 0.98 * weight) { gl_FragColor = vec4(background, 1.0); return; }
          // No signal blends in as 0 and the scale runs from 1 to 254, so a
          // cell with no contacts dims its neighbours.
          float v = dot(w * has, b - 1.0) / weight;
          float t = clamp((v - 1.0) / 253.0, 0.0, 1.0);
          gl_FragColor = texture2D(cmap, vec2(t, 0.5));
        }`,
      attributes: {
        position: [
          [-1, -1],
          [1, -1],
          [-1, 1],
          [1, 1],
        ],
      },
      uniforms: {
        matrix: regl.prop<{ matrix: Texture2D }, "matrix">("matrix"),
        levelSize: regl.prop<{ levelSize: number }, "levelSize">("levelSize"),
        blend: regl.prop<{ blend: number }, "blend">("blend"),
        cmap: () => cmapTex as Texture2D,
        uvLo: regl.prop<{ uvLo: [number, number] }, "uvLo">("uvLo"),
        uvHi: regl.prop<{ uvHi: [number, number] }, "uvHi">("uvHi"),
        background: () => background,
      },
      count: 4,
      primitive: "triangle strip",
      viewport: regl.prop<
        { viewport: { x: number; y: number; width: number; height: number } },
        "viewport"
      >("viewport"),
    });
  }

  function levelTexture(level: Level): Texture2D | null {
    if (!regl) return null;
    if (level.texture) return level.texture;
    if (!level.bytes) {
      level.bytes = encodeIntensity(
        level.data,
        scale.lo,
        scale.hi,
        opts.transform,
        scale.floor,
      );
    }
    level.texture = regl.texture({
      data: level.bytes,
      width: level.size,
      height: level.size,
      format: "luminance",
      type: "uint8",
      // The shader blends the texels itself, leaving out those without data.
      mag: "nearest",
      min: "nearest",
      wrap: "clamp",
    });
    return level.texture;
  }

  /** Drop the encoded bytes and textures, after the color scale changed. */
  function invalidateLevels() {
    for (const lv of levels) {
      lv.texture?.destroy?.();
      lv.texture = null;
      lv.bytes = null;
    }
  }

  /** The colour scale for the matrix and the options (see hicScale). */
  function resolveScale() {
    scale =
      dense == null
        ? { lo: 0, hi: 1, floor: 0 }
        : hicScale(dense, {
            vmin: opts.vmin,
            vmax: opts.vmax,
            vmaxPercentile: opts.vmaxPercentile,
            transform: opts.transform,
            diverging: isDivergingRamp(opts.colormap),
          });
  }

  /** Read the data into the dense matrix and its LOD pyramid. */
  function buildMatrix() {
    invalidateLevels();
    levels = [];
    dense = null;

    const cols = data.columns;
    const meta = data.meta;
    const values = cols.values as ArrayLike<number> | undefined;
    const iCol = cols.i as ArrayLike<number> | undefined;
    const jCol = cols.j as ArrayLike<number> | undefined;
    const vCol = cols.v as ArrayLike<number> | undefined;

    n = matrixSize(meta, values ? values.length : undefined);
    binSize = typeof meta?.binSize === "number" ? (meta.binSize as number) : 1;
    start =
      typeof meta?.start === "number" && Number.isFinite(meta.start)
        ? (meta.start as number)
        : 0;

    if (values && values.length >= n * n && n > 0) {
      dense = toFloat32(values, n * n);
    } else if (iCol && jCol && vCol && n > 0) {
      dense = densifySymmetric(iCol, jCol, vCol, n, opts.symmetric);
    }
    if (!dense || n === 0) {
      dense = null;
      n = 0;
      return;
    }
    resolveScale();
    levels = buildLODPyramid(dense, n).map((p) => ({
      ...p,
      bytes: null,
      texture: null,
    }));
  }

  const isSparse = () =>
    !data.columns.values &&
    !!data.columns.i &&
    !!data.columns.j &&
    !!data.columns.v;

  function applyData() {
    stopReset();
    buildMatrix();
    viewLo = 0;
    viewHi = n > 0 ? n : 1;
    tickRoom = 0;
    render();
  }

  // ---- text and margins ----
  const tw = (s: string, size: number) => textWidth(s, size, theme.fontFamily);
  const axisTitle = () =>
    opts.label || (data.meta?.chrom ? String(data.meta.chrom) : "");
  const colorbarTitle = () =>
    opts.legendTitle ??
    (opts.transform === "log" ? "contacts (log)" : "contacts");
  /**
   * The colour bar's round values for a bar `lengthPx` long, as many as
   * keep a line and a half of text between their labels, with labels no
   * wider than `roomPx` where a coarser step gives them.
   */
  const colorbarTicks: RampTicks = (lengthPx, room) =>
    hicColorbarTicks(scale.lo, scale.hi, opts.transform, lengthPx, {
      minGapPx: room.gapPx,
      endGapPx: room.endGapPx,
      roomPx: room.roomPx,
      labelPx: room.labelPx,
    })
      // A label wider than its room is left out with its tick, never cut:
      // a cut label states no value, or the wrong one. The tooltip gives
      // the value of a cell.
      .filter((t) => t.label && room.labelPx(t.label) <= room.roomPx)
      .map((t) => ({ at: t.at, label: t.label }));
  /**
   * Where the colour bar goes: "right" for a position it does not know.
   */
  function legendPosition(): LegendPosition {
    const p = opts.legendPosition;
    return p === "top" || p === "bottom" || p === "none" ? p : "right";
  }
  /** The colour bar at `position`, in a room `maxWidth` x `maxHeight`. */
  function colorbar(
    position: LegendPosition,
    maxWidth: number,
    maxHeight: number,
  ): RampLegendBox {
    const rampFn = RAMPS[opts.colormap] ?? RAMPS.viridis;
    return layoutRampLegend({
      position,
      color: (t) => {
        const [r, g, b] = rampFn(t);
        return `rgb(${r | 0},${g | 0},${b | 0})`;
      },
      ticks: colorbarTicks,
      title: colorbarTitle(),
      maxWidth,
      maxHeight,
      // As tall as the map, at the right.
      length: position === "right" ? maxHeight : undefined,
      theme,
    });
  }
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
  /**
   * Whether the axes read genome coordinates, `start` plus the bin times
   * the bin size, or bin numbers.
   */
  const genomic = () => binSize > 1 || start !== 0;
  /** The axis value at `b` bins: its genome coordinate, or `b`. */
  const toAxis = (b: number) => (genomic() ? start + b * binSize : b);
  /**
   * The ticks the axes can take for the view, finest step first: the steps
   * for 6 down to 2 ticks, each with its step and ticks (in bins), their
   * labels and the width of the widest label. A genomic axis ticks round
   * coordinates, in one unit; a bin axis ticks whole bins.
   */
  function tickChoices() {
    // Bin-index axes tick whole bins only; genomic axes may tick inside a bin.
    const minStep = genomic() ? 0 : 1;
    const per = genomic() ? binSize : 1;
    const lo = toAxis(viewLo);
    const hi = toAxis(viewHi);
    const out: {
      step: number;
      ticks: number[];
      labels: string[];
      widest: number;
    }[] = [];
    for (let target = 6; target >= 2; target -= 1) {
      const step = tickStep(lo, hi, target, minStep);
      const values = axisTicks(lo, hi, target, minStep).filter((u) => {
        const t = (u - (genomic() ? start : 0)) / per;
        return t >= viewLo - 1e-6 && t <= viewHi + 1e-6;
      });
      const ticks = values.map((u) => (u - (genomic() ? start : 0)) / per);
      const labels = genomic()
        ? formatCoords(values, step)
        : values.map((u) => String(Math.round(u)));
      let widest = 0;
      for (const s of labels) widest = Math.max(widest, tw(s, sizes.label));
      out.push({ step: step / per, ticks, labels, widest });
    }
    return out;
  }
  /**
   * Width of the widest tick label the axes can draw for the view. A coarser
   * step can need more decimals than a finer one (12.5Mb against 10Mb), so
   * every step the axes can fall back to counts.
   */
  function widestTick(): number {
    if (n === 0) return 0;
    let w = 0;
    for (const c of tickChoices()) w = Math.max(w, c.widest);
    return w;
  }
  // The widest tick label since the data, the options or the size last
  // changed. The left margin follows it and only grows on pan and zoom, so
  // the plot does not shift back and forth as the labels change.
  let tickRoom = 0;
  const margin = { ...MARGIN };
  // Whether each margin has room for its title.
  const titleOn = { left: false, bottom: false };
  // A colour bar band above or below the map, laid out by fitMargins.
  let bandBox: RampLegendBox | null = null;
  const band = { top: 0, bottom: 0 };
  /**
   * Widen the margins for the text: the left one for the tick labels, 8 px
   * from the plot, with the axis title upright left of them; the bottom one
   * for the tick labels and the axis title under them; the right one for the
   * colour bar, its labels and its title over it, or the top or the bottom
   * one for a band with the colour bar, where `legendPosition` puts it. A
   * margin
   * takes at most a share of the widget, so the map keeps the rest. A title
   * that would pass that share is left out, and labels that still do not fit
   * are cut.
   */
  function fitMargins() {
    const { label, axisTitle: titleSize } = sizes;
    const titled = axisTitle() !== "";
    tickRoom = Math.max(tickRoom, widestTick());
    const capW = Math.floor(width * MAX_MARGIN_SHARE);
    const capH = Math.floor(height * MAX_MARGIN_SHARE);
    // A margin for `bare` px of text, and `title` px more when that fits.
    const withTitle = (
      least: number,
      cap: number,
      bare: number,
      title: number,
    ) => {
      const on = title > 0 && bare + title <= cap;
      const px = Math.min(
        cap,
        Math.max(least, Math.ceil(on ? bare + title : bare)),
      );
      return [px, on] as const;
    };
    [margin.left, titleOn.left] = withTitle(
      MARGIN.left,
      capW,
      tickRoom + 10,
      titled ? 1.4 * titleSize + 4 : 0,
    );
    [margin.bottom, titleOn.bottom] = withTitle(
      MARGIN.bottom,
      capH,
      9 + 1.3 * label,
      titled ? 8 + 1.15 * titleSize : 0,
    );
    margin.top = MARGIN.top;
    band.top = 0;
    band.bottom = 0;
    bandBox = null;
    const position = legendPosition();
    if (position === "right") {
      // Every label the colour bar can take, as its length is not known yet.
      const barW = rampLegendWidth(
        hicColorbarLabels(scale.lo, scale.hi, opts.transform),
        colorbarTitle(),
        theme,
      );
      margin.right = Math.min(
        capW,
        Math.max(MARGIN.right, COLORBAR_GAP + barW + 2),
      );
      return;
    }
    // Room for half of the last tick label under the map.
    margin.right = Math.min(
      capW,
      Math.max(BARE_RIGHT, Math.ceil(tickRoom / 2) + 4),
    );
    if (position === "none") return;
    bandBox = colorbar(
      position,
      width - margin.left - margin.right,
      Math.floor(height * MAX_BAND_SHARE) - BAND_GAP,
    );
    if (!bandBox.height) return;
    band[position] = bandBox.height + BAND_GAP;
    if (position === "top") margin.top += band.top;
    else margin.bottom += band.bottom;
  }

  // ---- pixel <-> bin mapping for the plot region ----
  const innerW = () => Math.max(1, width - margin.left - margin.right);
  const innerH = () => Math.max(1, height - margin.top - margin.bottom);
  // Square plot area (Hi-C maps are square); center within the inner box.
  const plotSize = () => Math.max(1, Math.min(innerW(), innerH()));
  const plotLeft = () => margin.left + (innerW() - plotSize()) / 2;
  const plotTop = () => margin.top + (innerH() - plotSize()) / 2;

  function binToPx(b: number): number {
    return plotLeft() + ((b - viewLo) / (viewHi - viewLo)) * plotSize();
  }
  function pxToBin(px: number): number {
    return viewLo + ((px - plotLeft()) / plotSize()) * (viewHi - viewLo);
  }

  function layoutCanvas() {
    const ratio = dpr();
    canvas.style.left = "0px";
    canvas.style.top = "0px";
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    canvas.width = Math.max(1, Math.round(width * ratio));
    canvas.height = Math.max(1, Math.round(height * ratio));
    svg.setAttribute("width", String(width));
    svg.setAttribute("height", String(height));
  }

  function render() {
    initGL();
    fitMargins();
    // The reset button sits in the top right corner of the map, and shows
    // while the view is not the whole map.
    resetButton.place(
      {
        left: plotLeft(),
        top: plotTop(),
        width: plotSize(),
        height: plotSize(),
      },
      theme,
    );
    resetButton.show(n > 0 && (viewLo > 0 || viewHi < n));
    drawMatrix();
    renderOverlay();
  }

  /** Draw the matrix; on any WebGL failure, log once and stop drawing. */
  function drawMatrix() {
    if (!regl || !draw || glBroken) return;
    try {
      drawMatrixUnsafe();
    } catch (err) {
      glBroken = true;
      console.error("plotomics hic: WebGL drawing failed", err);
    }
  }

  function drawMatrixUnsafe() {
    if (!regl || !draw) return;
    // A canvas cannot read var(), so it is read inside the element first.
    background = cssColorToUnitRGB(resolveColour(theme.background, el));
    regl.clear({
      color: [...background, 1],
      depth: 1,
    });
    if (!levels.length || n === 0) return;

    const ratio = dpr();
    const visibleBins = viewHi - viewLo;
    let level = pickLODLevel(levels, visibleBins, plotSize() * ratio);
    // A level wider than the GPU allows cannot be uploaded; use the finest
    // one that fits.
    while (
      level < levels.length - 1 &&
      (levels[level] as Level).size > maxTextureSize
    ) {
      level += 1;
    }
    const lv = levels[level] as Level;
    const tex = levelTexture(lv);
    if (!tex) return;
    // Blend texels when more than one falls on a pixel; when zoomed in past
    // one texel a pixel, each pixel takes its own cell, so cells stay sharp.
    const blend = (lv.size * visibleBins) / n > plotSize() * ratio ? 1 : 0;

    // UV window into the (normalized) full matrix. All levels share [0,1] UV.
    const uvLo: [number, number] = [viewLo / n, viewLo / n];
    const uvHi: [number, number] = [viewHi / n, viewHi / n];

    // Viewport in device pixels; GL origin is bottom-left, so flip Y.
    const px = plotLeft() * ratio;
    const py = plotTop() * ratio;
    const ps = plotSize() * ratio;
    draw({
      matrix: tex,
      levelSize: lv.size,
      blend,
      uvLo,
      uvHi,
      viewport: {
        x: Math.round(px),
        y: Math.round(canvas.height - py - ps),
        width: Math.round(ps),
        height: Math.round(ps),
      },
    });
  }

  // ---- SVG overlay: genomic axis ticks + colorbar ----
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

    const ax = axisStyle(theme);
    const fg = theme.foreground;
    const left = plotLeft();
    const top = plotTop();
    const size = plotSize();
    const { label: labelSize, axisTitle: titleSize } = sizes;
    // Baseline of the bottom tick labels: under the ticks, with a gap.
    const tickY = top + size + ax.tickLength + ax.tickPadding + labelSize;
    // The left end of the bottom tick labels, which the y title keeps
    // clear of.
    let bottomLeft = Number.POSITIVE_INFINITY;

    // Plot frame.
    svg.appendChild(
      rectStroke(left, top, size, size, ax.domainColor, ax.domainWidth),
    );

    if (n > 0) {
      // Fewer ticks when the labels are wider than the gaps between them: a
      // coarser step first, then every k-th tick of the coarsest step.
      let ticks: number[] = [];
      let labels: string[] = [];
      let gap = 0;
      let need = 0;
      for (const c of tickChoices()) {
        ({ ticks, labels } = c);
        gap = (c.step / (viewHi - viewLo)) * size;
        need = c.widest + 8;
        if (gap >= need) break;
      }
      const every = gap >= need ? 1 : Math.ceil(need / Math.max(gap, 1e-9));
      // The tick labels on the left stop 2 px from the edge, or from the
      // axis title when it is drawn.
      const yRoom = left - 10 - (titleOn.left ? 1.4 * titleSize + 4 : 0);
      for (let i = 0; i < ticks.length; i += every) {
        const t = ticks[i] as number;
        const label = labels[i] as string;
        // bottom axis
        const x = binToPx(t);
        svg.appendChild(
          line(
            x,
            top + size,
            x,
            top + size + ax.tickLength,
            ax.tickColor,
            ax.tickWidth,
          ),
        );
        svg.appendChild(
          text(x, tickY, label, ax.labelColor, "middle", labelSize),
        );
        bottomLeft = Math.min(bottomLeft, x - tw(label, labelSize) / 2);
        // left axis
        const y = top + ((t - viewLo) / (viewHi - viewLo)) * size;
        svg.appendChild(
          line(left - ax.tickLength, y, left, y, ax.tickColor, ax.tickWidth),
        );
        svg.appendChild(
          text(
            left - ax.tickLength - ax.tickPadding - 1,
            y + 0.35 * labelSize,
            fit(label, yRoom, labelSize),
            ax.labelColor,
            "end",
            labelSize,
          ),
        );
      }
    }

    // Axis titles, under the bottom tick labels and upright at the left edge,
    // each where its margin made room for it, cut to the widget.
    const title = axisTitle();
    const cx = left + size / 2;
    const bottomY = tickY + 0.3 * labelSize + 8 + 0.85 * titleSize;
    const bottomTitle =
      title && titleOn.bottom
        ? fit(title, 2 * Math.min(cx, width - cx) - 4, titleSize)
        : "";
    if (bottomTitle) {
      svg.appendChild(text(cx, bottomY, bottomTitle, fg, "middle", titleSize));
    }
    if (title && titleOn.left) {
      // The title takes the room fitMargins made for it, just left of the
      // room of the tick labels: the widest label since the last change
      // (tickRoom) and 10 px. A map narrower than the space it has is
      // centred in it, and the title follows the map, as the bottom title
      // does, where it sat at the edge of the widget before.
      const room = 1.4 * titleSize + 4;
      const tx = Math.max(
        2 + 1.1 * titleSize,
        left - 10 - tickRoom - room + 2 + 1.1 * titleSize,
      );
      // Centred on the map. A longer title runs on along its column: up
      // to the top of the plot box, or into the gap under a subtitle, or
      // to a colour bar band over the map that reaches into the column;
      // and down to the first thing under the map that does, the tick
      // labels, the bottom title or a colour bar band, else to the bottom.
      const column = tx + 0.3 * titleSize + 2;
      const gaps = titleGaps(el);
      const band = bandSpot(left, top, size);
      const reaches = band !== null && band.x < column;
      let end = height + gaps.below;
      if (bottomLeft < column) end = top + size;
      else if (bottomTitle && cx - tw(bottomTitle, titleSize) / 2 < column) {
        end = bottomY - 1.1 * titleSize;
      } else if (reaches && band.position === "bottom") end = band.y;
      const place = placeAxisTitle(
        title,
        top + size / 2,
        reaches && band.position === "top" ? band.y + band.height : -gaps.above,
        end,
        titleSize,
        theme.fontFamily,
      );
      const yTitle = text(tx, place.at, place.text, fg, "middle", titleSize);
      yTitle.setAttribute("transform", `rotate(-90 ${tx} ${place.at})`);
      svg.appendChild(yTitle);
    }

    renderColorbar(left, top, size);
  }

  /**
   * The colour bar where `legendPosition` puts it: right of the map, as
   * tall as the map, its title over it; or in the band above the map or
   * under its axis, from the left edge of the map.
   */
  function renderColorbar(left: number, top: number, size: number) {
    // One id per instance: `url(#id)` resolves to the first match in the
    // whole document, so a shared id would paint every bar with the first.
    const id = `${uid}-cbar`;
    const position = legendPosition();
    if (position === "right") {
      const x = left + size + COLORBAR_GAP;
      const box = colorbar(position, width - 2 - x, size);
      drawRampLegend(svg, box, { x, y: top, id });
      return;
    }
    const spot = bandSpot(left, top, size);
    if (spot && bandBox)
      drawRampLegend(svg, bandBox, { x: spot.x, y: spot.y, id });
  }

  /**
   * Where the colour bar band goes, above the map or under its axis, from
   * the left edge of the map; null with no band.
   */
  function bandSpot(left: number, top: number, size: number) {
    const position = legendPosition();
    const box = bandBox;
    if (position === "right" || !box || !box.width || !box.height) return null;
    return {
      position,
      x: Math.max(margin.left, Math.min(left, width - 2 - box.width)),
      y:
        position === "top"
          ? top - margin.top
          : top + size + margin.bottom - box.height,
      height: box.height,
    };
  }

  // ---- interaction: pan (drag) + zoom (wheel) ----
  let dragging = false;
  let dragStart = { x: 0, y: 0, lo: 0, hi: 0 };

  /** Whether a point of the plot box, in px, is over the map. */
  function overMap(x: number, y: number): boolean {
    const mx = x - plotLeft();
    const my = y - plotTop();
    return mx >= 0 && my >= 0 && mx < plotSize() && my < plotSize();
  }

  const onDown = (e: MouseEvent) => {
    if (n === 0) return;
    // A drag pans the map only when it starts on the map.
    const at = plot.pointer(e.clientX, e.clientY);
    if (!overMap(at.x, at.y)) return;
    stopReset();
    dragging = true;
    canvas.style.cursor = "grabbing";
    dragStart = { x: e.clientX, y: e.clientY, lo: viewLo, hi: viewHi };
  };
  const onUp = () => {
    dragging = false;
    canvas.style.cursor = "grab";
  };
  const onMove = (e: MouseEvent) => {
    const at = plot.pointer(e.clientX, e.clientY);
    if (dragging) {
      // The map moves under a still cursor, so the tooltip would name the
      // wrong cell; it comes back on the next move after the drag.
      tooltip.hide();
      const span = dragStart.hi - dragStart.lo;
      const dxBins = ((e.clientX - dragStart.x) / plotSize()) * span;
      // Pan the symmetric window (drag moves the underlying map with the cursor).
      let lo = dragStart.lo - dxBins;
      let hi = dragStart.hi - dxBins;
      if (lo < 0) {
        lo = 0;
        hi = span;
      }
      if (hi > n) {
        hi = n;
        lo = n - span;
      }
      if (lo < 0) lo = 0;
      viewLo = lo;
      viewHi = hi;
      render();
      reportView();
      return;
    }
    // Hover tooltip, only over the plot square: when zoomed, the margins map to
    // bins outside the view that are not on screen. The reset button covers
    // the cell under it. The hand shows only where a drag pans.
    canvas.style.cursor = n > 0 && overMap(at.x, at.y) ? "grab" : "default";
    if (n === 0 || !dense || resetButton.element.contains(e.target as Node)) {
      tooltip.hide();
      return;
    }
    const mx = at.x - plotLeft();
    const my = at.y - plotTop();
    if (!overMap(at.x, at.y)) {
      tooltip.hide();
      return;
    }
    const bx = Math.floor(viewLo + (mx / plotSize()) * (viewHi - viewLo));
    const by = Math.floor(viewLo + (my / plotSize()) * (viewHi - viewLo));
    if (bx < 0 || bx >= n || by < 0 || by >= n) {
      tooltip.hide();
      return;
    }
    const val = dense[by * n + bx] as number;
    const coord = (b: number) =>
      genomic() ? formatCoord(toAxis(b), binSize) : String(b);
    tooltip.show(
      `<b>${coord(bx)} × ${coord(by)}</b><br/>contacts: ${formatValue(val)}`,
      e.clientX,
      e.clientY,
    );
  };

  const onWheel = (e: WheelEvent) => {
    if (n === 0) return;
    // Over the axes and the colour bar the wheel scrolls the page.
    const at = plot.pointer(e.clientX, e.clientY);
    if (!overMap(at.x, at.y)) return;
    e.preventDefault();
    stopReset();
    const anchorX = pxToBin(at.x);
    const factor = e.deltaY > 0 ? 1.15 : 1 / 1.15;
    let span = (viewHi - viewLo) * factor;
    // Stop at a few bins, or at the whole map when it has fewer bins than that.
    span = Math.max(Math.min(MIN_VIEW_BINS, n), Math.min(n, span));
    // Zoom about the cursor, keeping anchorX roughly fixed.
    const rel = (anchorX - viewLo) / (viewHi - viewLo);
    let lo = anchorX - rel * span;
    let hi = lo + span;
    if (lo < 0) {
      lo = 0;
      hi = span;
    }
    if (hi > n) {
      hi = n;
      lo = n - span;
    }
    viewLo = lo;
    viewHi = hi;
    render();
    reportView();
  };

  const onLeave = () => tooltip.hide();
  // A double-click goes back to the whole map.
  const onDblClick = () => resetView();

  /** The animation of a reset of the view, while it runs. */
  let resetMotion: Transition | null = null;
  /** Stop a reset of the view where it is, as a wheel or a drag takes over. */
  function stopReset() {
    resetMotion?.cancel();
    resetMotion = null;
  }
  /**
   * Go back to the whole map over `TRANSITION_MS`, or at once under reduced
   * motion.
   */
  function resetView() {
    stopReset();
    if (n === 0 || (viewLo === 0 && viewHi === n)) return;
    resetMotion = animate([viewLo, viewHi], [0, n], ([lo, hi], progress) => {
      viewLo = lo as number;
      viewHi = hi as number;
      if (progress >= 1) resetMotion = null;
      render();
      reportView();
    });
  }

  /** Show the range of `next.xDomain`, else `next.yDomain`, where given. */
  function takeDomain(next: Partial<HicOptions>): boolean {
    const d = isRange(next.xDomain) ? next.xDomain : next.yDomain;
    if (!isRange(d) || n === 0) return false;
    const bin = (u: number) => (genomic() ? (u - start) / binSize : u);
    [viewLo, viewHi] = fitRange([bin(d[0]), bin(d[1])], 0, n, MIN_VIEW_BINS);
    return true;
  }
  /** The range in view, in the units of the axes. */
  const viewRange = (): [number, number] => [toAxis(viewLo), toAxis(viewHi)];
  const reportView = () => opts.onView?.({ x: viewRange(), y: viewRange() });

  canvas.addEventListener("mousedown", onDown);
  canvas.addEventListener("dblclick", onDblClick);
  window.addEventListener("mouseup", onUp);
  el.addEventListener("mousemove", onMove);
  el.addEventListener("mouseleave", onLeave);
  canvas.addEventListener("wheel", onWheel, { passive: false });

  function doResize(w: number, h: number) {
    fitBox(w, h);
    tickRoom = 0;
    layoutCanvas();
    render();
  }

  // ---- SVG element helpers ----
  function line(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    stroke: string,
    w: number,
  ) {
    const l = document.createElementNS(SVG_NS, "line");
    l.setAttribute("x1", String(x1));
    l.setAttribute("y1", String(y1));
    l.setAttribute("x2", String(x2));
    l.setAttribute("y2", String(y2));
    l.setAttribute("stroke", stroke);
    l.setAttribute("stroke-width", String(w));
    return l;
  }
  function rectStroke(
    x: number,
    y: number,
    w: number,
    h: number,
    stroke: string,
    sw: number,
  ) {
    const r = document.createElementNS(SVG_NS, "rect");
    r.setAttribute("x", String(x));
    r.setAttribute("y", String(y));
    r.setAttribute("width", String(w));
    r.setAttribute("height", String(h));
    r.setAttribute("fill", "none");
    r.setAttribute("stroke", stroke);
    r.setAttribute("stroke-width", String(sw));
    return r;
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

  // Initial sizing from the container (or sensible defaults when detached).
  {
    const m = measure(el);
    doResize(m.width, m.height);
    if (dense == null && (data.columns.values || data.columns.v)) applyData();
    if (takeDomain(opts)) render();
  }

  const instance: HicInstance = {
    setData(next) {
      data = next;
      applyData();
    },
    setOptions(next) {
      // A range from a stack moves the view, and nothing else.
      if (onlyDomain(next)) {
        opts = mergeOptions(opts, next);
        if (takeDomain(next)) render();
        return;
      }
      const prev = opts;
      opts = mergeOptions(opts, next);
      theme = resolveTheme(opts.theme);
      sizes = textSizes(theme);
      tickRoom = 0;
      if (regl && cmapTex && opts.colormap !== prev.colormap) {
        cmapTex.subimage({
          data: colormapLUT(opts.colormap),
          width: COLORMAP_SIZE,
          height: 1,
        });
      }
      if (opts.symmetric !== prev.symmetric && isSparse()) {
        // The mirror is applied when the triplet is densified, so build the
        // matrix again; keep the current view.
        const [lo, hi] = [viewLo, viewHi];
        buildMatrix();
        if (n > 0) [viewLo, viewHi] = [lo, Math.min(hi, n)];
      } else if (
        opts.vmin !== prev.vmin ||
        opts.vmax !== prev.vmax ||
        opts.vmaxPercentile !== prev.vmaxPercentile ||
        opts.transform !== prev.transform ||
        isDivergingRamp(opts.colormap) !== isDivergingRamp(prev.colormap)
      ) {
        // The color scale is baked into the texture bytes.
        resolveScale();
        invalidateLevels();
      }
      takeDomain(next);
      // A new padding changes the plot box.
      doResize(outerW, outerH);
    },
    resize(w, h) {
      doResize(w, h);
    },
    resetView() {
      resetView();
    },
    plotArea() {
      const size = plotSize();
      const area: PlotArea = {
        left: plot.padding.left + plotLeft(),
        top: plot.padding.top + plotTop(),
        width: size,
        height: size,
      };
      if (n > 0) {
        area.x = viewRange();
        area.y = viewRange();
      }
      return area;
    },
    exportSVG() {
      // Hybrid figure: rasterized GPU matrix + vector axes/colorbar.
      const out = svg.cloneNode(true) as SVGSVGElement;
      const img = document.createElementNS(SVG_NS, "image");
      const size = plotSize();
      img.setAttribute("x", String(plotLeft()));
      img.setAttribute("y", String(plotTop()));
      img.setAttribute("width", String(size));
      img.setAttribute("height", String(size));
      // Ensure the current frame is present in the drawing buffer.
      drawMatrix();
      img.setAttribute("href", cropCanvas(canvas, plotLeft(), plotTop(), size));
      out.insertBefore(img, out.firstChild);
      return serializeSVG(
        padSVG(out, width, height, plot.padding, theme.background, el),
      );
    },
    async exportPNG(scale = 2) {
      drawMatrix();
      // The plot square of the canvas, as in the SVG export, with the axes
      // and colour bar over it.
      const size = plotSize();
      const r = canvas.width / Math.max(1, width);
      return compositePNG({
        width,
        height,
        scale,
        padding: plot.padding,
        background: theme.background,
        element: el,
        layers: [
          {
            canvas,
            x: plotLeft(),
            y: plotTop(),
            width: size,
            height: size,
            source: {
              x: plotLeft() * r,
              y: plotTop() * r,
              width: size * r,
              height: size * r,
            },
          },
        ],
        overlay: svg,
      });
    },
    destroy() {
      stopReset();
      releaseContainer(el);
      canvas.removeEventListener("mousedown", onDown);
      canvas.removeEventListener("dblclick", onDblClick);
      window.removeEventListener("mouseup", onUp);
      el.removeEventListener("mousemove", onMove);
      el.removeEventListener("mouseleave", onLeave);
      canvas.removeEventListener("wheel", onWheel);
      tooltip.destroy();
      invalidateLevels();
      cmapTex?.destroy?.();
      releaseRegl(regl);
      plot.remove();
    },
  };

  return guardDestroy(instance);
};

// The plot, with the title, the subtitle and the caption of
// TitleOptions drawn around it.
export const createHic = withTitles(createUntitled);

// ---- small utilities ----
/**
 * Copy a column into a Float32Array. A missing cell (null, which is how R's
 * JSON sends NA) becomes NaN, so it is drawn as background, not as 0.
 */
function toFloat32(col: ArrayLike<number>, len: number): Float32Array {
  if (col instanceof Float32Array && col.length === len) return col;
  const out = new Float32Array(len);
  for (let i = 0; i < len; i += 1) {
    const v = col[i] as number | null | undefined;
    out[i] = v == null ? Number.NaN : v;
  }
  return out;
}

const colorCache = new Map<string, [number, number, number]>();

/**
 * Any CSS color as unit RGB. Hex is parsed directly; other forms ("white",
 * "rgb(...)") go through a 2D context, which normalizes them. Unparseable or
 * fully transparent input falls back to white.
 */
export function cssColorToUnitRGB(color: string): [number, number, number] {
  const cached = colorCache.get(color);
  if (cached) return cached;
  let rgb: [number, number, number] = [1, 1, 1];
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color.trim());
  if (hex) {
    const h = hex[1] as string;
    const full = h.length === 3 ? [...h].map((c) => c + c).join("") : h;
    rgb = [0, 2, 4].map((k) => parseInt(full.slice(k, k + 2), 16) / 255) as [
      number,
      number,
      number,
    ];
  } else if (typeof document !== "undefined") {
    const ctx = document.createElement("canvas").getContext("2d");
    if (ctx) {
      ctx.fillStyle = "#ffffff";
      ctx.fillStyle = color;
      const norm = String(ctx.fillStyle);
      if (norm.startsWith("#")) {
        rgb = cssColorToUnitRGB(norm);
      } else {
        // "rgba(r, g, b, a)". A fully transparent color has no RGB of its
        // own, so it keeps the white fallback; partial alpha keeps the RGB.
        const m = norm.match(/[\d.]+/g);
        if (m && m.length >= 3 && !(m.length >= 4 && Number(m[3]) === 0)) {
          rgb = [Number(m[0]) / 255, Number(m[1]) / 255, Number(m[2]) / 255];
        }
      }
    }
  }
  colorCache.set(color, rgb);
  return rgb;
}

/** Crop a square region of the (device-pixel) canvas to a PNG data URL. */
function cropCanvas(
  canvas: HTMLCanvasElement,
  left: number,
  top: number,
  size: number,
): string {
  const ratio = canvas.width / (parseFloat(canvas.style.width) || canvas.width);
  const off = document.createElement("canvas");
  off.width = Math.round(size * ratio);
  off.height = Math.round(size * ratio);
  const ctx = off.getContext("2d");
  if (!ctx) return canvas.toDataURL("image/png");
  ctx.drawImage(
    canvas,
    Math.round(left * ratio),
    Math.round(top * ratio),
    off.width,
    off.height,
    0,
    0,
    off.width,
    off.height,
  );
  return off.toDataURL("image/png");
}

function mergeOptions(
  base: HicOptions,
  next?: Partial<HicOptions>,
): HicOptions {
  if (!next) return { ...base };
  return {
    ...base,
    ...next,
    theme: { ...base.theme, ...(next.theme ?? {}) },
  };
}
