/**
 * Lightweight color utilities — no external dependencies so `plotomics/core`
 * stays tiny and tree-shakeable. Provides perceptually-uniform sequential
 * (viridis) and diverging (RdBu) interpolators plus categorical mapping.
 */

import {
  OKABE_ITO,
  PALETTE_20,
  PALETTE_28,
  PALETTE_100,
  TOL_BRIGHT,
} from "./theme.js";
import { isFlatRange } from "./ticks.js";

export type RGB = [number, number, number];

function clamp01(t: number): number {
  return t < 0 ? 0 : t > 1 ? 1 : t;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpRamp(stops: RGB[], t: number): RGB {
  // A non-finite t indexes the stop array with NaN, which yields undefined and
  // throws on the very next property read, taking the whole view down mid
  // render. clamp01 cannot catch it, because every comparison against NaN is
  // false. Pin it to the low end instead: a wrong colour is recoverable, a
  // blank panel is not.
  t = Number.isFinite(t) ? clamp01(t) : 0;
  const n = stops.length - 1;
  const scaled = t * n;
  const i = Math.min(Math.floor(scaled), n - 1);
  const f = scaled - i;
  const a = stops[i] as RGB;
  const b = stops[i + 1] as RGB;
  return [lerp(a[0], b[0], f), lerp(a[1], b[1], f), lerp(a[2], b[2], f)];
}

export function rgbToHex([r, g, b]: RGB): string {
  const h = (v: number) =>
    Math.round(clamp01(v / 255) * 255)
      .toString(16)
      .padStart(2, "0");
  return `#${h(r)}${h(g)}${h(b)}`;
}

// Coarse viridis control points (sufficient for smooth interpolation).
const VIRIDIS: RGB[] = [
  [68, 1, 84],
  [72, 40, 120],
  [62, 74, 137],
  [49, 104, 142],
  [38, 130, 142],
  [31, 158, 137],
  [53, 183, 121],
  [109, 205, 89],
  [180, 222, 44],
  [253, 231, 37],
];

// RdBu diverging control points (low = blue, mid = white, high = red).
const RDBU: RGB[] = [
  [33, 102, 172],
  [103, 169, 207],
  [209, 229, 240],
  [247, 247, 247],
  [253, 219, 199],
  [239, 138, 98],
  [178, 24, 43],
];

// LTC sequential ("heatmap0" from loukesio/ltc-color-palettes): an earthy,
// perceptual teal -> sand -> rust ramp.
const LTC: RGB[] = [
  [1, 61, 90],
  [10, 147, 150],
  [148, 210, 189],
  [233, 216, 166],
  [238, 155, 0],
  [202, 103, 2],
  [174, 32, 18],
];

// LTC diverging (teal <-> cream <-> red), matching the app's z-score palette.
const LTCDIV: RGB[] = [
  [14, 113, 117],
  [139, 200, 203],
  [244, 238, 224],
  [244, 165, 130],
  [198, 63, 62],
];

/** Sequential viridis color for t in [0,1]. */
export function viridis(t: number): RGB {
  return lerpRamp(VIRIDIS, t);
}

/** Diverging RdBu color for t in [0,1] (0.5 is the neutral midpoint). */
export function rdbu(t: number): RGB {
  return lerpRamp(RDBU, t);
}

/** LTC sequential ("heatmap0") color for t in [0,1]. */
export function ltc(t: number): RGB {
  return lerpRamp(LTC, t);
}

/** LTC diverging color for t in [0,1] (0.5 is the neutral cream midpoint). */
export function ltcdiv(t: number): RGB {
  return lerpRamp(LTCDIV, t);
}

export const RAMPS = { viridis, rdbu, ltc, ltcdiv } as const;
export type RampName = keyof typeof RAMPS;

/**
 * Build a function from [0,1] to hex for a named ramp. An unknown name throws
 * an error that names it. It used to fail later, as "fn is not a function".
 */
export function ramp(name: RampName = "viridis"): (t: number) => string {
  const fn = RAMPS[name];
  if (typeof fn !== "function") {
    throw new Error(
      `plotomics: unknown colormap ${JSON.stringify(name)}; use one of ${Object.keys(RAMPS).join(", ")}.`,
    );
  }
  return (t: number) => rgbToHex(fn(t));
}

/** Whether `name` is a diverging ramp, with a neutral colour at its middle. */
export function isDivergingRamp(name: RampName): boolean {
  return name === "rdbu" || name === "ltcdiv";
}

/**
 * The ramp a matrix plot draws with: `name` when one is given, else the
 * diverging "rdbu" for row z-scores, which centre on 0, and "viridis"
 * otherwise.
 */
export function matrixRamp(
  name: RampName | null | undefined,
  zScore: boolean,
): RampName {
  return name ?? (zScore ? "rdbu" : "viridis");
}

/**
 * Colours for `n` categories, in order. The default palette
 * ({@link TOL_BRIGHT}, also used when `palette` is empty) gives its six
 * hues, leaving its grey to missing values, and gives way past 6
 * categories to {@link PALETTE_20}, past 20 to {@link PALETTE_28} and past
 * 28 to {@link PALETTE_100}, so no two categories share a colour up to
 * 100. {@link OKABE_ITO}, the default before 0.3.0, gives way to the same
 * sets past its 8. Any other palette is used as given. Colours repeat past
 * the palette's end.
 */
export function categoricalColors(
  palette: readonly string[] | undefined,
  n: number,
): string[] {
  const base = palette?.length ? palette : TOL_BRIGHT;
  const same = (pal: readonly string[]) =>
    base.length === pal.length &&
    base.every(
      (c, i) =>
        typeof c === "string" && c.toLowerCase() === pal[i]?.toLowerCase(),
    );
  const tol = same(TOL_BRIGHT);
  // The default palette keeps its last colour, grey, for missing values.
  const own = tol ? TOL_BRIGHT.slice(0, 6) : base;
  const builtIn = tol || same(OKABE_ITO);
  const pal = builtIn && n > own.length ? manyColours(n) : own;
  return Array.from(
    { length: Math.max(0, n) },
    (_, i) => pal[i % pal.length] as string,
  );
}

/** The built-in set for `n` groups past a default palette. */
function manyColours(n: number): readonly string[] {
  return n <= 20 ? PALETTE_20 : n <= 28 ? PALETTE_28 : PALETTE_100;
}

/** Stable categorical color lookup: maps arbitrary keys to palette entries. */
export function categoricalScale(palette: string[]): (key: string) => string {
  const cache = new Map<string, string>();
  let next = 0;
  return (key: string) => {
    let c = cache.get(key);
    if (c === undefined) {
      c = palette[next % palette.length] as string;
      cache.set(key, c);
      next += 1;
    }
    return c;
  };
}

/** Map a numeric domain to N evenly-sampled hex swatches from a ramp. */
export function sampleRamp(name: RampName, n: number): string[] {
  const fn = ramp(name);
  if (n <= 1) return [fn(0.5)];
  return Array.from({ length: n }, (_, i) => fn(i / (n - 1)));
}

/**
 * Resolve the color domain [lo, hi]. Explicit vmin/vmax win; otherwise the
 * data min/max are used. For a diverging ramp the neutral midpoint lands on
 * `center` (0 by default): the auto domain is symmetric around it, and a
 * vmax above it or a vmin below it, given alone, is mirrored to its other
 * side. Given both ends, they are used as they are. NaN/Inf values are
 * skipped.
 */
export function colorDomain(
  values: ArrayLike<number>,
  opts: {
    vmin?: number | null;
    vmax?: number | null;
    diverging?: boolean;
    center?: number | null;
  },
): [number, number] {
  let lo = opts.vmin ?? null;
  let hi = opts.vmax ?? null;
  const c =
    opts.center != null && Number.isFinite(opts.center) ? opts.center : 0;
  if (opts.diverging) {
    if (lo == null && hi != null && hi > c) lo = 2 * c - hi;
    else if (hi == null && lo != null && lo < c) hi = 2 * c - lo;
  }
  if (lo == null || hi == null) {
    let dmin = Infinity;
    let dmax = -Infinity;
    const n = values.length;
    for (let i = 0; i < n; i += 1) {
      const v = values[i] as number;
      if (!Number.isFinite(v)) continue;
      if (v < dmin) dmin = v;
      if (v > dmax) dmax = v;
    }
    if (!Number.isFinite(dmin) || !Number.isFinite(dmax)) {
      dmin = 0;
      dmax = 1;
    }
    if (opts.diverging && lo == null && hi == null) {
      const m = Math.max(Math.abs(dmin - c), Math.abs(dmax - c)) || 1;
      dmin = c - m;
      dmax = c + m;
    }
    if (lo == null) lo = dmin;
    if (hi == null) hi = dmax;
  }
  if (isFlatRange(lo, hi)) {
    // Degenerate domain, or one whose ends differ only in their last digits
    // (0.3 and 0.1 + 0.2): widen around its middle, so the shader division is
    // well-defined and the cells take the middle of the ramp. From 2 ** 52 on,
    // 0.5 is below the spacing of the numbers and the ends would not move, so
    // the widening grows with the middle; at a quarter of the width
    // isFlatRange allows, the domain stays flat and keeps one colour bar
    // label.
    const mid = lo / 2 + hi / 2;
    const w = Math.max(0.5, Math.abs(mid) * 2.5e-13);
    lo = mid - w;
    hi = mid + w;
  }
  return [lo, hi];
}
