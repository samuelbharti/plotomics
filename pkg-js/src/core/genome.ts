/**
 * The genome axis: the chromosomes of an assembly laid end to end, so a
 * chromosome and a position on it become one genome coordinate.
 *
 * The human assemblies hg19 (GRCh37) and hg38 (GRCh38) are built in, with
 * chromosomes 1 to 22, X and Y. Their lengths are the ends of the last
 * cytoband of each chromosome in the cytoband tables that the R package
 * maftools ships (`hg19_cytobands.tsv.gz` and `hg38_cytobands.tsv.gz`, MIT
 * licence), which are the UCSC chromosome sizes. Any other genome, such as
 * the mouse, comes in as its own table of names and lengths.
 *
 * A chromosome name may carry the "chr" prefix or not: "chr7", "Chr7" and
 * "7" are the same chromosome. In a genome with an X and no chromosome
 * named 23, as the human ones, 23 and 24 stand for X and Y, as TCGA files
 * number them.
 */
import { tickStep } from "d3-array";
import { stepDecimals } from "./ticks.js";

/** The names and lengths, in base pairs, of the chromosomes of a genome. */
export interface ChromSizes {
  names: string[];
  lengths: number[];
}

/** The built-in assemblies. */
export type AssemblyName = "hg19" | "hg38";

const HUMAN = [
  ...Array.from({ length: 22 }, (_, i) => String(i + 1)),
  "X",
  "Y",
];

/**
 * The chromosomes of the built-in human assemblies, 1 to 22, X and Y, with
 * their lengths in base pairs: the end of the last cytoband of each, from
 * the cytoband tables of maftools.
 */
export const ASSEMBLIES: Readonly<Record<AssemblyName, ChromSizes>> = {
  hg19: {
    names: HUMAN,
    lengths: [
      249250621, 243199373, 198022430, 191154276, 180915260, 171115067,
      159138663, 146364022, 141213431, 135534747, 135006516, 133851895,
      115169878, 107349540, 102531392, 90354753, 81195210, 78077248, 59128983,
      63025520, 48129895, 51304566, 155270560, 59373566,
    ],
  },
  hg38: {
    names: HUMAN,
    lengths: [
      248956422, 242193529, 198295559, 190214555, 181538259, 170805979,
      159345973, 145138636, 138394717, 133797422, 135086622, 133275309,
      114364328, 107043718, 101991189, 90338345, 83257441, 80373285, 58617616,
      64444167, 46709983, 50818468, 156040895, 57227415,
    ],
  },
};

/**
 * The chromosomes of a genome laid end to end. Chromosome `k` takes the
 * genome coordinates from `offsets[k]` to `offsets[k + 1]`.
 */
export interface GenomeLayout {
  /** The names as given, such as "7" or "chr7". */
  names: string[];
  lengths: Float64Array;
  /** The start of each chromosome, and the total length last. */
  offsets: Float64Array;
  /** The length of the whole genome, in base pairs. */
  total: number;
  /** The index of each name, under its key; see {@link chromKey}. */
  index: Map<string, number>;
}

/**
 * The key a chromosome name is looked up by: without a "chr" prefix, in
 * upper case, so "chr7", "Chr7" and "7" share one key, and "chrM" and "MT"
 * share another.
 */
export function chromKey(name: unknown): string {
  if (name == null) return "";
  let s = String(name).trim();
  if (/^chr/i.test(s)) s = s.slice(3);
  s = s.toUpperCase();
  return s === "MT" ? "M" : s;
}

/**
 * The layout of the chromosomes of `sizes`, in the order given. A
 * chromosome with no length, or a length that is not a positive number, is
 * left out, and so is a name given twice after its first time.
 */
export function genomeLayout(sizes: ChromSizes): GenomeLayout {
  const names: string[] = [];
  const lengths: number[] = [];
  const index = new Map<string, number>();
  const n = Math.min(sizes.names?.length ?? 0, sizes.lengths?.length ?? 0);
  for (let i = 0; i < n; i += 1) {
    const name = sizes.names[i];
    const len = Number(sizes.lengths[i]);
    const key = chromKey(name);
    if (!key || !(len > 0) || !Number.isFinite(len) || index.has(key)) {
      continue;
    }
    index.set(key, names.length);
    names.push(String(name));
    lengths.push(len);
  }
  const offsets = new Float64Array(names.length + 1);
  for (let k = 0; k < names.length; k += 1) {
    offsets[k + 1] = (offsets[k] as number) + (lengths[k] as number);
  }
  return {
    names,
    lengths: Float64Array.from(lengths),
    offsets,
    total: offsets[names.length] as number,
    index,
  };
}

/**
 * The sizes of the genome to draw: `chromSizes` when given, else the
 * built-in assembly `assembly` (hg38 for a name it does not know).
 */
export function genomeSizes(
  assembly: string,
  chromSizes?: ChromSizes | null,
): ChromSizes {
  if (chromSizes && (chromSizes.names?.length ?? 0) > 0) return chromSizes;
  return ASSEMBLIES[assembly as AssemblyName] ?? ASSEMBLIES.hg38;
}

/**
 * The sizes of `sizes` for the chromosomes named in `keep`, in that order.
 * A name `sizes` does not have is left out, and so is a chromosome named
 * twice after its first time. As in {@link chromIndex}, "23" is X and "24"
 * is Y in sizes with an X and no 23. `null` keeps them all.
 */
export function pickChromosomes(
  sizes: ChromSizes,
  keep: readonly unknown[] | null | undefined,
): ChromSizes {
  if (!keep || keep.length === 0) return sizes;
  const at = new Map<string, number>();
  sizes.names.forEach((name, i) => {
    const key = chromKey(name);
    if (!at.has(key)) at.set(key, i);
  });
  const names: string[] = [];
  const lengths: number[] = [];
  const taken = new Set<number>();
  for (const k of keep) {
    const key = chromKey(k);
    let i = at.get(key);
    if (i === undefined && key === "23") i = at.get("X");
    if (i === undefined && key === "24") i = at.get("Y");
    if (i === undefined || taken.has(i)) continue;
    taken.add(i);
    names.push(sizes.names[i] as string);
    lengths.push(sizes.lengths[i] as number);
  }
  return { names, lengths };
}

/**
 * The index of chromosome `name` in `layout`, or -1 when it has none of
 * that name. In a layout with an X and no 23, "23" is X and "24" is Y.
 */
export function chromIndex(layout: GenomeLayout, name: unknown): number {
  const key = chromKey(name);
  const k = layout.index.get(key);
  if (k !== undefined) return k;
  if (key === "23" && layout.index.has("X")) {
    return layout.index.get("X") as number;
  }
  if (key === "24" && layout.index.has("Y")) {
    return layout.index.get("Y") as number;
  }
  return -1;
}

/**
 * The genome coordinate of position `pos` on chromosome `chrom` (an index
 * of `layout`), with the position held inside the chromosome.
 */
export function genomePosition(
  layout: GenomeLayout,
  chrom: number,
  pos: number,
): number {
  const len = layout.lengths[chrom] as number;
  const p = pos < 0 ? 0 : pos > len ? len : pos;
  return (layout.offsets[chrom] as number) + p;
}

/**
 * The chromosome under genome coordinate `g`: the last one that starts at
 * or before it, held to the first and the last chromosome.
 */
export function chromAt(layout: GenomeLayout, g: number): number {
  const n = layout.names.length;
  if (n === 0) return -1;
  let lo = 0;
  let hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >>> 1;
    if ((layout.offsets[mid] as number) <= g) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** The chromosome and the position on it of genome coordinate `g`. */
export function locate(
  layout: GenomeLayout,
  g: number,
): { chrom: number; pos: number } {
  const chrom = chromAt(layout, g);
  if (chrom < 0) return { chrom, pos: 0 };
  return { chrom, pos: g - (layout.offsets[chrom] as number) };
}

/**
 * A chromosome name as the axis prints it: with the "chr" prefix, so "7"
 * prints "chr7" and "chr7" stays "chr7".
 */
export function chromLabel(name: string): string {
  return /^chr/i.test(name) ? name : `chr${name}`;
}

/**
 * A chromosome name as the axis prints it under the whole genome: without
 * the "chr" prefix, so "chr7" prints "7".
 */
export function shortChromLabel(name: string): string {
  return /^chr/i.test(name) ? name.slice(3) : name;
}

/**
 * A position in base pairs as text, in the unit that suits it: "12.3 Mb",
 * "540 kb" or "870 bp", to `digits` significant digits at most.
 */
export function formatPosition(pos: number, digits = 4): string {
  if (!Number.isFinite(pos)) return "NA";
  const a = Math.abs(pos);
  const round = (v: number) => String(Number(v.toPrecision(digits)));
  if (a >= 1e6) return `${round(pos / 1e6)} Mb`;
  if (a >= 1e3) return `${round(pos / 1e3)} kb`;
  return `${Math.round(pos)} bp`;
}

/**
 * A locus for a tooltip, as a genome browser writes it: "chr7:55,019,017",
 * or "chr7:55,019,017-55,211,628" for a stretch.
 */
export function formatLocus(name: string, start: number, end = start): string {
  const bp = (v: number) => Math.round(v).toLocaleString("en-US");
  const head = `${chromLabel(name)}:${bp(start)}`;
  return Math.round(end) > Math.round(start) ? `${head}-${bp(end)}` : head;
}

/** A tick of the genome axis. */
export interface GenomeTick {
  /** The genome coordinate of the tick. */
  at: number;
  /** The chromosome it is on. */
  chrom: number;
  /** Its label: a position in Mb, after the chromosome name on the first. */
  label: string;
  /** Whether it is the first tick of its chromosome in view. */
  first: boolean;
}

/**
 * The step in base pairs between the position ticks of a view `span` base
 * pairs wide drawn over `lengthPx` px, with about `gapPx` px between
 * ticks: a 1, 2 or 5 times a power of ten, of at least 1 kb.
 */
export function positionStep(
  span: number,
  lengthPx: number,
  gapPx: number,
): number {
  const count = Math.max(1, Math.floor(lengthPx / Math.max(1, gapPx)));
  const step = tickStep(0, Math.max(1, span), count);
  return Math.max(1000, Number.isFinite(step) && step > 0 ? step : 1000);
}

/**
 * The position ticks of the chromosomes in `view`, a range of genome
 * coordinates: the multiples of `step` on each chromosome, from its start,
 * labelled in Mb. The first tick of each chromosome in view carries its
 * name, as "chr7 120 Mb"; the others read "125 Mb".
 */
export function positionTicks(
  layout: GenomeLayout,
  view: readonly [number, number],
  step: number,
): GenomeTick[] {
  const out: GenomeTick[] = [];
  if (!(step > 0) || layout.names.length === 0) return out;
  const decimals = stepDecimals(step / 1e6);
  const c0 = chromAt(layout, view[0]);
  const c1 = chromAt(layout, view[1]);
  for (let c = Math.max(0, c0); c <= c1; c += 1) {
    const start = layout.offsets[c] as number;
    // A view that ends where this chromosome starts shows none of it.
    if (c > c0 && start >= view[1]) break;
    const len = layout.lengths[c] as number;
    const lo = Math.max(0, view[0] - start);
    const hi = Math.min(len, view[1] - start);
    if (hi < lo) continue;
    let first = true;
    const k0 = Math.ceil(lo / step - 1e-9);
    const k1 = Math.floor(hi / step + 1e-9);
    // At most a few hundred ticks: the step suits the width of the view.
    for (let k = k0; k <= k1 && k - k0 < 2000; k += 1) {
      const pos = k * step;
      const mb = `${(pos / 1e6).toFixed(decimals)} Mb`;
      out.push({
        at: start + pos,
        chrom: c,
        label: first ? `${chromLabel(layout.names[c] as string)} ${mb}` : mb,
        first,
      });
      first = false;
    }
  }
  return out;
}

/**
 * The chromosomes whose names fit under the axis, left to right: the name
 * of each chromosome in `view` is centred under the part of it in view,
 * held inside the axis, and kept when it clears the name kept before it by
 * `gapPx`. `x` gives the px of a genome coordinate and `width` the width
 * of a name. Returns the kept chromosomes with the px of the middle of
 * their names.
 */
export function chromNamesThatFit(
  layout: GenomeLayout,
  view: readonly [number, number],
  x: (g: number) => number,
  lengthPx: number,
  width: (name: string) => number,
  gapPx = 4,
): { chrom: number; at: number }[] {
  const out: { chrom: number; at: number }[] = [];
  let end = Number.NEGATIVE_INFINITY;
  const n = layout.names.length;
  for (let c = 0; c < n; c += 1) {
    const a = Math.max(view[0], layout.offsets[c] as number);
    const b = Math.min(view[1], layout.offsets[c + 1] as number);
    if (!(b > a)) continue;
    const w = width(shortChromLabel(layout.names[c] as string));
    if (w > lengthPx) continue;
    let mid = (x(a) + x(b)) / 2;
    mid = Math.min(Math.max(mid, w / 2), lengthPx - w / 2);
    if (mid - w / 2 < end + gapPx) continue;
    out.push({ chrom: c, at: mid });
    end = mid + w / 2;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Colour scales of values along the genome
// ---------------------------------------------------------------------------

/** A column as numbers: null and undefined become NaN. */
export function numbers(
  col: ArrayLike<unknown> | undefined,
): ArrayLike<number> {
  if (!col) return new Float64Array(0);
  if (ArrayBuffer.isView(col)) return col as unknown as ArrayLike<number>;
  const out = new Float64Array(col.length);
  for (let i = 0; i < col.length; i += 1) {
    const v = col[i];
    out[i] = typeof v === "number" ? v : Number.NaN;
  }
  return out;
}

/**
 * The value that takes the full colour of a diverging scale fitted to
 * `values`: the `q` quantile of their absolute values, rounded up to one
 * or two significant digits of 1, 1.5, 2, 2.5, 3, 4, 5, 6, 8 or 10 times a
 * power of ten. 1 with no value above 0.
 */
export function fittedLimit(values: ArrayLike<number>, q = 0.98): number {
  const a = new Float64Array(values.length);
  let m = 0;
  let top = 0;
  for (let i = 0; i < values.length; i += 1) {
    const v = Math.abs(values[i] as number);
    if (!Number.isFinite(v)) continue;
    a[m] = v;
    m += 1;
    if (v > top) top = v;
  }
  if (!m) return 1;
  const at = kthSmallest(a, m, Math.min(m - 1, Math.floor(q * (m - 1) + 0.5)));
  if (!(at > 0)) return top > 0 ? niceCeil(top) : 1;
  return niceCeil(at);
}

/**
 * The `k`-th smallest of the first `m` values of `a`, counted from 0, by
 * quickselect: in linear time, where a sort of millions of values takes
 * seconds. The values of `a` change order.
 */
function kthSmallest(a: Float64Array, m: number, k: number): number {
  let lo = 0;
  let hi = m - 1;
  while (hi > lo) {
    // The median of the first, middle and last value as the pivot.
    const x = a[lo] as number;
    const y = a[(lo + hi) >> 1] as number;
    const z = a[hi] as number;
    const pivot =
      x < y ? (y < z ? y : x < z ? z : x) : x < z ? x : y < z ? z : y;
    let i = lo;
    let j = hi;
    while (i <= j) {
      while ((a[i] as number) < pivot) i += 1;
      while ((a[j] as number) > pivot) j -= 1;
      if (i <= j) {
        const s = a[i] as number;
        a[i] = a[j] as number;
        a[j] = s;
        i += 1;
        j -= 1;
      }
    }
    if (k <= j) hi = j;
    else if (k >= i) lo = i;
    else return a[k] as number;
  }
  return a[k] as number;
}

/** `v` rounded up to 1, 1.5, 2, 2.5, 3, 4, 5, 6, 8 or 10 times a power of ten. */
export function niceCeil(v: number): number {
  if (!(v > 0) || !Number.isFinite(v)) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) {
    if (m * p >= v * (1 - 1e-9)) return Number((m * p).toPrecision(3));
  }
  return 10 * p;
}

/**
 * Colours of a diverging scale through three RGB stops, `n` steps from the
 * low end to the high end, as CSS colours.
 */
export function divergingSteps(
  low: readonly number[],
  mid: readonly number[],
  high: readonly number[],
  n: number,
): string[] {
  const out: string[] = [];
  for (let i = 0; i < n; i += 1) {
    const t = n > 1 ? i / (n - 1) : 0.5;
    const [a, b, u] = t < 0.5 ? [low, mid, t * 2] : [mid, high, t * 2 - 1];
    const c = [0, 1, 2].map((k) =>
      Math.round((a[k] as number) + ((b[k] as number) - (a[k] as number)) * u),
    );
    out.push(`rgb(${c[0]}, ${c[1]}, ${c[2]})`);
  }
  return out;
}
