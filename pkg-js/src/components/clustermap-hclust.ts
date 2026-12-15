/**
 * Agglomerative hierarchical clustering in O(n^2) time and memory, with the
 * nearest-neighbour chain method (Murtagh 1983; Mullner 2011, "Modern
 * hierarchical, agglomerative clustering algorithms", arXiv:1109.2378).
 *
 * The distances live in one condensed array: the upper triangle of the
 * n x n matrix, row by row, n(n - 1) / 2 float64 values (100 MB at 5000
 * leaves). The chain follows nearest neighbours from any cluster until two
 * clusters are each other's nearest; for a linkage that is reducible, as
 * average, complete and Ward's are, merging such a pair gives the same tree
 * as always merging the closest pair of all, which costs O(n^3).
 *
 * The result matches R's `hclust()`: the same merge heights, and, when no
 * two merges share a height, the same merges in the same order, the same
 * leaf order and the same groups from `cutree()` at every k. Nothing here
 * draws or reads the DOM, so the unit tests run without a browser (see
 * test/clustermap-hclust.test.ts).
 */
import type { Dendrogram, Linkage, Metric } from "./clustermap-cluster.js";

/** Where the distance of leaves `i` and `j`, `i < j`, sits in a condensed array of `n` leaves. */
export function condensedIndex(n: number, i: number, j: number): number {
  return i * n - (i * (i + 1)) / 2 + j - i - 1;
}

/** Rows per block of the distance loops (see condensedDistances). */
const BLOCK = 64;

/** The length of a condensed array of `n` leaves: n(n - 1) / 2. */
export function condensedLength(n: number): number {
  return n > 1 ? (n * (n - 1)) / 2 : 0;
}

/**
 * The distance between every pair of the `n` rows of `data`, a row-major
 * buffer of `n` x `d` values, as a condensed array. `data` is not changed.
 *
 * Euclidean distances use the positions where both rows are finite, scaled
 * up by the share of positions used, as R's `dist()` does. Correlation
 * distances are 1 minus the Pearson correlation over those positions, and
 * 1 when a row is constant there. A pair with no finite position in common
 * (fewer than two for correlation) gets the largest finite distance of the
 * array, so the clustering never sees a missing value.
 */
export function condensedDistances(
  data: ArrayLike<number>,
  n: number,
  d: number,
  metric: Metric,
): Float64Array {
  const out = new Float64Array(condensedLength(n));
  if (n < 2) return out;
  // A float64 copy, unless the rows come as one: one type keeps the loops fast.
  const x =
    data instanceof Float64Array && data.length === n * d
      ? data
      : Float64Array.from({ length: n * d }, (_, k) => data[k] as number);
  // Rows with a missing value take the slower pairwise path.
  const gaps = new Uint8Array(n);
  for (let i = 0; i < n; i += 1) {
    for (let c = i * d, end = c + d; c < end; c += 1) {
      const v = x[c] as number;
      // v - v is NaN for NaN and the infinities, 0 for any finite value.
      if (v - v !== 0) {
        gaps[i] = 1;
        break;
      }
    }
  }
  // Each whole row centred on its mean, and its norm, for correlation
  // pairs without a missing value.
  const corr = metric === "correlation";
  const centred = corr ? new Float64Array(n * d) : x;
  const norm = new Float64Array(n);
  if (corr) {
    for (let i = 0; i < n; i += 1) {
      if (gaps[i]) continue;
      const base = i * d;
      let mean = 0;
      for (let c = 0; c < d; c += 1) mean += x[base + c] as number;
      mean /= d || 1;
      let ss = 0;
      for (let c = 0; c < d; c += 1) {
        const v = (x[base + c] as number) - mean;
        centred[base + c] = v;
        ss += v * v;
      }
      norm[i] = Math.sqrt(ss);
    }
  }
  // Pairs in blocks of BLOCK rows by BLOCK rows, so the rows of a block
  // stay in the cache while every pair of the two blocks is measured.
  const d4 = d - (d % 4);
  let max = 0;
  for (let i0 = 0; i0 < n; i0 += BLOCK) {
    const i1 = Math.min(n, i0 + BLOCK);
    for (let j0 = i0; j0 < n; j0 += BLOCK) {
      const j1 = Math.min(n, j0 + BLOCK);
      for (let i = i0; i < i1; i += 1) {
        const bi = i * d;
        const row = i * n - (i * (i + 1)) / 2 - i - 1;
        for (let j = Math.max(j0, i + 1); j < j1; j += 1) {
          const bj = j * d;
          let v: number;
          if (gaps[i] || gaps[j]) {
            v = corr
              ? pairCorrelation(x, bi, bj, d)
              : pairEuclidean(x, bi, bj, d);
          } else if (corr) {
            const denom = (norm[i] as number) * (norm[j] as number);
            if (denom === 0) v = 1;
            else {
              let s0 = 0;
              let s1 = 0;
              let s2 = 0;
              let s3 = 0;
              let c = 0;
              for (; c < d4; c += 4) {
                s0 += (centred[bi + c] as number) * (centred[bj + c] as number);
                s1 +=
                  (centred[bi + c + 1] as number) *
                  (centred[bj + c + 1] as number);
                s2 +=
                  (centred[bi + c + 2] as number) *
                  (centred[bj + c + 2] as number);
                s3 +=
                  (centred[bi + c + 3] as number) *
                  (centred[bj + c + 3] as number);
              }
              for (; c < d; c += 1) {
                s0 += (centred[bi + c] as number) * (centred[bj + c] as number);
              }
              v = 1 - (s0 + s1 + s2 + s3) / denom;
            }
          } else {
            let s0 = 0;
            let s1 = 0;
            let s2 = 0;
            let s3 = 0;
            let c = 0;
            for (; c < d4; c += 4) {
              const t0 = (x[bi + c] as number) - (x[bj + c] as number);
              const t1 = (x[bi + c + 1] as number) - (x[bj + c + 1] as number);
              const t2 = (x[bi + c + 2] as number) - (x[bj + c + 2] as number);
              const t3 = (x[bi + c + 3] as number) - (x[bj + c + 3] as number);
              s0 += t0 * t0;
              s1 += t1 * t1;
              s2 += t2 * t2;
              s3 += t3 * t3;
            }
            for (; c < d; c += 1) {
              const t = (x[bi + c] as number) - (x[bj + c] as number);
              s0 += t * t;
            }
            v = Math.sqrt(s0 + s1 + s2 + s3);
          }
          out[row + j] = v;
          if (v > max) max = v;
        }
      }
    }
  }
  // NaN and the infinities fail v > max, so max is the largest finite one.
  const fill = max > 0 ? max : 1;
  for (let k = 0; k < out.length; k += 1) {
    const v = out[k] as number;
    if (v - v !== 0) out[k] = fill;
  }
  return out;
}

/** Euclidean distance of two rows over the positions both have, scaled up. */
function pairEuclidean(x: Float64Array, a: number, b: number, d: number) {
  let s = 0;
  let m = 0;
  for (let c = 0; c < d; c += 1) {
    const t = (x[a + c] as number) - (x[b + c] as number);
    if (t - t !== 0) continue;
    s += t * t;
    m += 1;
  }
  return m === 0 ? Number.NaN : Math.sqrt((s * d) / m);
}

/** 1 minus the correlation of two rows over the positions both have. */
function pairCorrelation(x: Float64Array, a: number, b: number, d: number) {
  let m = 0;
  let ma = 0;
  let mb = 0;
  for (let c = 0; c < d; c += 1) {
    const p = x[a + c] as number;
    const q = x[b + c] as number;
    if (p - p + (q - q) !== 0) continue;
    ma += p;
    mb += q;
    m += 1;
  }
  if (m < 2) return Number.NaN;
  ma /= m;
  mb /= m;
  let num = 0;
  let da = 0;
  let db = 0;
  for (let c = 0; c < d; c += 1) {
    const p = x[a + c] as number;
    const q = x[b + c] as number;
    if (p - p + (q - q) !== 0) continue;
    num += (p - ma) * (q - mb);
    da += (p - ma) * (p - ma);
    db += (q - mb) * (q - mb);
  }
  const denom = Math.sqrt(da * db);
  return denom === 0 ? 1 : 1 - num / denom;
}

/**
 * Cluster `n` leaves from their condensed distances, as R's
 * `hclust(d, method)` does for `"average"`, `"complete"` and `"ward.D2"`
 * (`linkage` "ward": Ward's method on squared distances, with the merge
 * heights given back as distances, as in scipy).
 *
 * The merges come in order of height, each joining two earlier nodes
 * (leaves `0..n-1`, merge k as node `n + k`), the smaller node first: a
 * leaf before a merge, the lower leaf of two, the earlier merge of two. The
 * leaf order walks the tree with the first node of each merge on the left,
 * which is R's `order`.
 *
 * `dist` is used as working space: it holds other values afterwards. Its
 * values have to be finite (see {@link condensedDistances}).
 */
export function linkageTree(
  dist: Float64Array,
  n: number,
  linkage: Linkage,
): Dendrogram {
  if (n < 2) return { n, merges: [], order: n === 1 ? [0] : [] };
  const ward = linkage === "ward";
  const average = linkage === "average";
  if (ward) {
    for (let k = 0; k < dist.length; k += 1) {
      const v = dist[k] as number;
      dist[k] = v * v;
    }
  }
  // rowAt[i] + j is the place of the pair (i, j), i < j.
  const rowAt = new Float64Array(n);
  for (let i = 0; i < n; i += 1) rowAt[i] = i * n - (i * (i + 1)) / 2 - i - 1;
  const at = (i: number, j: number) =>
    i < j ? (rowAt[i] as number) + j : (rowAt[j] as number) + i;
  const size = new Float64Array(n).fill(1);
  // The clusters still open, in increasing order; a cluster takes the
  // place of the larger of the two it was made from.
  const open = new Int32Array(n);
  for (let i = 0; i < n; i += 1) open[i] = i;
  let count = n;
  // The height each place's cluster was made at, so that a merge is never
  // lower than one under it, also when rounding would make it so.
  const madeAt = new Float64Array(n);
  const chain = new Int32Array(n);
  let len = 0;
  const steps = n - 1;
  const lo = new Int32Array(steps);
  const hi = new Int32Array(steps);
  const height = new Float64Array(steps);
  for (let step = 0; step < steps; step += 1) {
    if (len === 0) {
      chain[0] = open[0] as number;
      len = 1;
    }
    let a: number;
    let b: number;
    let best: number;
    for (;;) {
      a = chain[len - 1] as number;
      // The cluster before it on the chain wins a tie, so the chain never
      // runs in a circle.
      b = len > 1 ? (chain[len - 2] as number) : -1;
      best = b >= 0 ? (dist[at(a, b)] as number) : Number.POSITIVE_INFINITY;
      const row = rowAt[a] as number;
      for (let p = 0; p < count; p += 1) {
        const i = open[p] as number;
        if (i === a) continue;
        const v = dist[i < a ? (rowAt[i] as number) + a : row + i] as number;
        if (v < best) {
          best = v;
          b = i;
        }
      }
      if (len > 1 && b === chain[len - 2]) break;
      chain[len] = b;
      len += 1;
    }
    len -= 2;
    const x = Math.min(a, b);
    const y = Math.max(a, b);
    const nx = size[x] as number;
    const ny = size[y] as number;
    const h = Math.max(best, madeAt[x] as number, madeAt[y] as number);
    lo[step] = x;
    hi[step] = y;
    height[step] = h;
    // The new cluster takes place y; place x closes.
    for (let p = 0; p < count; p += 1) {
      const i = open[p] as number;
      if (i === x || i === y) continue;
      const ix = at(i, x);
      const iy = at(i, y);
      const dx = dist[ix] as number;
      const dy = dist[iy] as number;
      let v: number;
      if (average) v = (nx * dx + ny * dy) / (nx + ny);
      else if (ward) {
        const ni = size[i] as number;
        v = ((nx + ni) * dx + (ny + ni) * dy - ni * best) / (nx + ny + ni);
      } else v = dx > dy ? dx : dy;
      dist[iy] = v;
    }
    size[y] = nx + ny;
    madeAt[y] = h;
    // Take x out of the open places, keeping their order.
    let lo2 = 0;
    let hi2 = count - 1;
    while (lo2 < hi2) {
      const mid = (lo2 + hi2) >> 1;
      if ((open[mid] as number) < x) lo2 = mid + 1;
      else hi2 = mid;
    }
    open.copyWithin(lo2, lo2 + 1, count);
    count -= 1;
  }
  return sortedTree(n, lo, hi, height, ward);
}

/**
 * The merges of the chain, which come in the order they were found, sorted
 * by height (keeping that order for equal heights) and written as a
 * {@link Dendrogram}.
 */
function sortedTree(
  n: number,
  lo: Int32Array,
  hi: Int32Array,
  height: Float64Array,
  squared: boolean,
): Dendrogram {
  const steps = n - 1;
  const by = Array.from({ length: steps }, (_, k) => k);
  by.sort((p, q) => (height[p] as number) - (height[q] as number) || p - q);
  // The node that stands for each leaf's cluster so far: a leaf stands for
  // itself until its first merge.
  const parent = new Int32Array(2 * n - 1).fill(-1);
  const find = (leaf: number) => {
    let r = leaf;
    while ((parent[r] as number) >= 0) r = parent[r] as number;
    // Point the path straight at the top, so the next find is short.
    let s = leaf;
    while ((parent[s] as number) >= 0) {
      const next = parent[s] as number;
      parent[s] = r;
      s = next;
    }
    return r;
  };
  const merges: Dendrogram["merges"] = new Array(steps);
  for (let k = 0; k < steps; k += 1) {
    const step = by[k] as number;
    const p = find(lo[step] as number);
    const q = find(hi[step] as number);
    const node = n + k;
    parent[p] = node;
    parent[q] = node;
    const h = height[step] as number;
    merges[k] = {
      left: Math.min(p, q),
      right: Math.max(p, q),
      height: squared ? Math.sqrt(h) : h,
    };
  }
  // Walk the tree from the root, left first.
  const order: number[] = [];
  const stack = [2 * n - 2];
  while (stack.length) {
    const id = stack.pop() as number;
    if (id < n) {
      order.push(id);
      continue;
    }
    const m = merges[id - n] as Dendrogram["merges"][number];
    stack.push(m.right, m.left);
  }
  return { n, merges, order };
}
