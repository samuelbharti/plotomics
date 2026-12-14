import { describe, expect, it } from "vitest";
import {
  type Linkage,
  type Metric,
  correlationDistance,
  euclidean,
} from "../src/components/clustermap-cluster.js";
import { cutDendrogram } from "../src/components/clustermap-groups.js";
import {
  condensedDistances,
  condensedIndex,
  condensedLength,
  linkageTree,
} from "../src/components/clustermap-hclust.js";
import reference from "./fixtures/hclust-r.json";

/*
 * fixtures/hclust-r.json holds what R 4.6.1 gives for the matrices below.
 * It was made with this script (`Rscript hclust-r.R hclust-r.json`):
 *
 * pm <- function(n, seed) {
 *   s <- seed
 *   out <- numeric(n)
 *   for (i in seq_len(n)) {
 *     s <- (s * 16807) %% 2147483647
 *     out[i] <- s / 2147483647
 *   }
 *   out
 * }
 * mk <- function(nr, nc, seed) matrix(pm(nr * nc, seed), nr, nc, byrow = TRUE)
 * one <- function(x, metric, method, ks) {
 *   d <- if (metric == "euclidean") dist(x) else as.dist(1 - cor(t(x)))
 *   h <- hclust(d, method = method)
 *   list(
 *     metric = metric,
 *     linkage = if (method == "ward.D2") "ward" else method,
 *     height = h$height,
 *     order = h$order - 1L,
 *     cutree = lapply(ks, function(k) list(k = k, groups = unname(cutree(h, k))))
 *   )
 * }
 * small <- mk(30, 5, 1)
 * medium <- mk(200, 8, 7)
 * ks <- c(2, 3, 5, 8, 13, 21, 34, 55, 89, 144)
 * ref <- list(
 *   list(rows = 30, cols = 5, seed = 1, fits = list(
 *     one(small, "euclidean", "average", 2:29),
 *     one(small, "euclidean", "complete", 2:29),
 *     one(small, "euclidean", "ward.D2", 2:29),
 *     one(small, "correlation", "average", 2:29)
 *   )),
 *   list(rows = 200, cols = 8, seed = 7, fits = list(
 *     one(medium, "euclidean", "average", ks),
 *     one(medium, "euclidean", "complete", ks),
 *     one(medium, "euclidean", "ward.D2", ks)
 *   ))
 * )
 * args <- commandArgs(trailingOnly = TRUE)
 * writeLines(jsonlite::toJSON(ref, auto_unbox = TRUE, digits = I(17)), args[[1]])
 */

interface Fit {
  metric: Metric;
  linkage: Linkage;
  height: number[];
  order: number[];
  cutree: { k: number; groups: number[] }[];
}
interface Case {
  rows: number;
  cols: number;
  seed: number;
  fits: Fit[];
}

/** The matrix `mk(rows, cols, seed)` of the R script, row by row. */
function parkMiller(rows: number, cols: number, seed: number): Float64Array {
  const out = new Float64Array(rows * cols);
  let s = seed;
  for (let i = 0; i < out.length; i += 1) {
    s = (s * 16807) % 2147483647;
    out[i] = s / 2147483647;
  }
  return out;
}

/** Group numbers as R's cutree() gives them: by first leaf, from 1. */
function cutreeGroups(tree: ReturnType<typeof linkageTree>, k: number) {
  const cut = cutDendrogram(tree, k);
  if (!cut) return null;
  const seen = new Map<number, number>();
  return Array.from({ length: tree.n }, (_, leaf) => {
    const g = cut.nodeGroup[leaf] as number;
    if (!seen.has(g)) seen.set(g, seen.size + 1);
    return seen.get(g) as number;
  });
}

describe("hierarchical clustering matches R's hclust()", () => {
  for (const c of reference as Case[]) {
    for (const fit of c.fits) {
      const name = `${c.rows} rows, ${fit.metric}, ${fit.linkage}`;
      const x = parkMiller(c.rows, c.cols, c.seed);
      const tree = linkageTree(
        condensedDistances(x, c.rows, c.cols, fit.metric),
        c.rows,
        fit.linkage,
      );

      it(`gives the merge heights of hclust: ${name}`, () => {
        const heights = tree.merges.map((m) => m.height);
        expect(heights).toHaveLength(fit.height.length);
        fit.height.forEach((h, i) => {
          expect(Math.abs((heights[i] as number) - h)).toBeLessThanOrEqual(
            1e-9 * Math.abs(h),
          );
        });
      });

      it(`gives the leaf order of hclust: ${name}`, () => {
        expect(tree.order).toEqual(fit.order);
      });

      it(`cuts into the groups of cutree at every k: ${name}`, () => {
        for (const { k, groups } of fit.cutree) {
          expect(cutreeGroups(tree, k)).toEqual(groups);
        }
      });
    }
  }
});

describe("the dendrogram of the chain", () => {
  it("joins each node once, from earlier nodes, at heights that never fall", () => {
    // Ties everywhere: rows repeat, and many pairs share a distance.
    const rows = 40;
    const x = Float64Array.from({ length: rows * 2 }, (_, i) => (i * 7) % 5);
    for (const linkage of ["average", "complete", "ward"] as const) {
      const tree = linkageTree(
        condensedDistances(x, rows, 2, "euclidean"),
        rows,
        linkage,
      );
      expect(tree.merges).toHaveLength(rows - 1);
      const used = new Set<number>();
      tree.merges.forEach((m, k) => {
        expect(m.left).toBeLessThan(m.right);
        expect(m.right).toBeLessThan(rows + k);
        expect(used.has(m.left) || used.has(m.right)).toBe(false);
        used.add(m.left);
        used.add(m.right);
        if (k > 0) {
          expect(m.height).toBeGreaterThanOrEqual(
            tree.merges[k - 1]?.height as number,
          );
        }
      });
      expect([...tree.order].sort((a, b) => a - b)).toEqual(
        Array.from({ length: rows }, (_, i) => i),
      );
    }
  });

  it("gives one leaf an order and no merge", () => {
    expect(linkageTree(new Float64Array(0), 1, "average")).toEqual({
      n: 1,
      merges: [],
      order: [0],
    });
    expect(linkageTree(new Float64Array(0), 0, "ward").order).toEqual([]);
  });

  it("merges two leaves at their distance", () => {
    const tree = linkageTree(Float64Array.of(2.5), 2, "ward");
    expect(tree.merges).toEqual([{ left: 0, right: 1, height: 2.5 }]);
    expect(tree.order).toEqual([0, 1]);
  });
});

describe("condensed distances", () => {
  it("places the pair (i, j) row by row in the upper triangle", () => {
    const n = 6;
    let k = 0;
    for (let i = 0; i < n; i += 1) {
      for (let j = i + 1; j < n; j += 1) {
        expect(condensedIndex(n, i, j)).toBe(k);
        k += 1;
      }
    }
    expect(condensedLength(n)).toBe(k);
    expect(condensedLength(1)).toBe(0);
  });

  it("measures each pair as the pairwise metrics do, missing cells included", () => {
    const rows = [
      [1, Number.NaN, 3, 7, 2],
      [1, 2, 5, 0, 4],
      [0, 0, 0, 0, 0],
      [3, 1, Number.NaN, 2, 9],
      [2, 4, 6, 8, 10],
      [5, 5, 5, 5, 5],
    ];
    const x = Float64Array.from(rows.flat());
    for (const metric of ["euclidean", "correlation"] as const) {
      const fn = metric === "euclidean" ? euclidean : correlationDistance;
      const d = condensedDistances(x, rows.length, 5, metric);
      for (let i = 0; i < rows.length; i += 1) {
        for (let j = i + 1; j < rows.length; j += 1) {
          expect(d[condensedIndex(rows.length, i, j)]).toBeCloseTo(
            fn(rows[i] as number[], rows[j] as number[]),
            12,
          );
        }
      }
    }
  });

  it("gives a pair with no shared cell the largest distance", () => {
    const x = Float64Array.of(0, Number.NaN, Number.NaN, 1, 3, 4);
    const d = condensedDistances(x, 3, 2, "euclidean");
    expect(Array.from(d).every((v) => Number.isFinite(v))).toBe(true);
    expect(d[condensedIndex(3, 0, 1)]).toBe(
      Math.max(
        d[condensedIndex(3, 0, 2)] as number,
        d[condensedIndex(3, 1, 2)] as number,
      ),
    );
  });

  it("reads float32 rows as the same numbers", () => {
    const x = Float32Array.of(0.1, 0.7, 0.3, 0.9, 0.5, 0.2);
    const d32 = condensedDistances(x, 3, 2, "euclidean");
    const d64 = condensedDistances(Float64Array.from(x), 3, 2, "euclidean");
    expect(Array.from(d32)).toEqual(Array.from(d64));
  });
});
