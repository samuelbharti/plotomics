import { describe, expect, it } from "vitest";
import {
  type Dendrogram,
  clusterVectors,
} from "../src/components/clustermap-cluster.js";
import {
  clusteredGroups,
  cutDendrogram,
  labelGroups,
  positionAt,
  readAnnotations,
  splitLabels,
  splitPositions,
  stopRamp,
} from "../src/components/clustermap-groups.js";
import { computeLayout, stripsExtent } from "../src/components/clustermap.js";

/**
 * `hclust(dist(c(0, 0.4, 3, 3.5, 9, 9.2, 20, 21.5)), "average")` in R, with
 * leaves from 0 and merge k as node 8 + k.
 */
const tree: Dendrogram = {
  n: 8,
  merges: [
    { left: 4, right: 5, height: 0.2 },
    { left: 0, right: 1, height: 0.4 },
    { left: 2, right: 3, height: 0.5 },
    { left: 6, right: 7, height: 1.5 },
    { left: 9, right: 10, height: 3.05 },
    { left: 8, right: 12, height: 7.375 },
    { left: 11, right: 13, height: 16.5667 },
  ],
  order: [6, 7, 4, 5, 0, 1, 2, 3],
};

/** `cutree(h, k)` in R for k = 2 to 5, one group number per leaf. */
const CUTREE: Record<number, number[]> = {
  2: [1, 1, 1, 1, 1, 1, 2, 2],
  3: [1, 1, 1, 1, 2, 2, 3, 3],
  4: [1, 1, 2, 2, 3, 3, 4, 4],
  5: [1, 1, 2, 2, 3, 3, 4, 5],
};

/** The group of each leaf in a cut, from its groups in drawn order. */
function leafGroups(d: Dendrogram, k: number): number[] {
  const cut = cutDendrogram(d, k);
  if (!cut) throw new Error("no cut");
  const out = new Array<number>(d.n).fill(-1);
  cut.groups.forEach((g, i) => {
    for (let s = g.start; s < g.start + g.count; s += 1) {
      out[d.order[s] as number] = i;
    }
  });
  return out;
}

/** Whether two labellings put the same leaves together. */
function samePartition(a: number[], b: number[]): boolean {
  for (let i = 0; i < a.length; i += 1) {
    for (let j = 0; j < a.length; j += 1) {
      if ((a[i] === a[j]) !== (b[i] === b[j])) return false;
    }
  }
  return true;
}

describe("cutting a dendrogram into k groups", () => {
  it("gives the groups R's cutree gives", () => {
    for (const k of [2, 3, 4, 5]) {
      expect(samePartition(leafGroups(tree, k), CUTREE[k] as number[])).toBe(
        true,
      );
    }
  });

  it("numbers the groups in drawn order, each a run of the leaf order", () => {
    const cut = cutDendrogram(tree, 3);
    expect(cut?.groups).toEqual([
      { start: 0, count: 2, name: "cluster 1" },
      { start: 2, count: 2, name: "cluster 2" },
      { start: 4, count: 4, name: "cluster 3" },
    ]);
  });

  it("puts the k - 1 highest merges above the cut", () => {
    const cut = cutDendrogram(tree, 3);
    // The root (node 14) and the merge of 0 to 5 (node 13) are above it.
    const above = Array.from(cut?.nodeGroup ?? [])
      .map((g, id) => (g < 0 ? id : -1))
      .filter((id) => id >= 0);
    expect(above).toEqual([13, 14]);
    // Leaves and merges below take their group.
    expect(cut?.nodeGroup[12]).toBe(2);
    expect(cut?.nodeGroup[6]).toBe(0);
  });

  it("cuts a tree from the clustering into runs of its leaf order", () => {
    const vectors = [[0], [10], [0.2], [10.3], [20], [20.1], [0.1]];
    const { dendrogram } = clusterVectors(vectors, "euclidean", "average");
    const cut = cutDendrogram(dendrogram as Dendrogram, 3);
    expect(cut?.groups.map((g) => g.count).sort()).toEqual([2, 2, 3]);
    const groupOf = leafGroups(dendrogram as Dendrogram, 3);
    expect(groupOf[0]).toBe(groupOf[2]);
    expect(groupOf[0]).toBe(groupOf[6]);
    expect(groupOf[1]).toBe(groupOf[3]);
    expect(groupOf[4]).toBe(groupOf[5]);
  });

  it("opens the later of two merges at one height first", () => {
    const d: Dendrogram = {
      n: 4,
      merges: [
        { left: 0, right: 1, height: 1 },
        { left: 2, right: 3, height: 1 },
        { left: 4, right: 5, height: 1 },
      ],
      order: [0, 1, 2, 3],
    };
    // The root, then merge 1 (node 5), then merge 0.
    expect(cutDendrogram(d, 2)?.groups.map((g) => g.count)).toEqual([2, 2]);
    expect(cutDendrogram(d, 3)?.groups.map((g) => g.count)).toEqual([2, 1, 1]);
  });

  it("stays a cut of the tree when a merge sits below its child", () => {
    // Centroid linkage can merge lower than an earlier merge.
    const d: Dendrogram = {
      n: 3,
      merges: [
        { left: 0, right: 1, height: 5 },
        { left: 3, right: 2, height: 4 },
      ],
      order: [0, 1, 2],
    };
    expect(cutDendrogram(d, 2)?.groups.map((g) => g.count)).toEqual([2, 1]);
  });

  it("gives one group per leaf for k past the leaves, and none below 2", () => {
    expect(cutDendrogram(tree, 20)?.groups).toHaveLength(8);
    expect(cutDendrogram(tree, 1)).toBeNull();
    expect(cutDendrogram(tree, Number.NaN)).toBeNull();
  });

  it("refuses merges that are no tree, and an order that splits a group", () => {
    expect(
      cutDendrogram({ ...tree, merges: tree.merges.slice(0, 6) }, 2),
    ).toBeNull();
    const twice = tree.merges.map((m, k) =>
      k === 6 ? { left: 11, right: 11, height: m.height } : m,
    );
    expect(cutDendrogram({ ...tree, merges: twice }, 2)).toBeNull();
    // 4 between 6 and 7: cluster {6, 7} is not one run.
    expect(
      cutDendrogram({ ...tree, order: [6, 4, 7, 5, 0, 1, 2, 3] }, 4),
    ).toBeNull();
  });
});

describe("grouping by labels", () => {
  it("reads an array, or values with levels, one per row", () => {
    expect(splitLabels(["a", 1, null, Number.NaN], 4)).toEqual({
      values: ["a", "1", null, null],
      levels: null,
    });
    expect(splitLabels({ values: ["x", "y"], levels: ["y", "x"] }, 2)).toEqual({
      values: ["x", "y"],
      levels: ["y", "x"],
    });
    expect(splitLabels(["a", "b"], 3)).toBeNull();
    expect(splitLabels(3, 3)).toBeNull();
    expect(splitLabels(null, 3)).toBeNull();
  });

  it("orders the groups by first appearance, missing labels last", () => {
    const g = labelGroups({ values: ["b", null, "a", "b", "a"], levels: null });
    expect(g.names).toEqual(["b", "a", "NA"]);
    expect(g.members).toEqual([[0, 3], [2, 4], [1]]);
  });

  it("takes the order of the levels, then of other labels, and skips empty levels", () => {
    const g = labelGroups({
      values: ["lo", "hi", "mid", "zz", "hi"],
      levels: ["hi", "none", "mid", "lo"],
    });
    expect(g.names).toEqual(["hi", "mid", "lo", "zz"]);
    expect(g.members).toEqual([[1, 4], [2], [0], [3]]);
  });
});

describe("which groups of a split by labels are clustered", () => {
  it("clusters every group when together they cost little", () => {
    expect(clusteredGroups([100, 100, 100], 1000)).toEqual([true, true, true]);
    expect(clusteredGroups(new Array(20).fill(100), 1000)).toEqual(
      new Array(20).fill(true),
    );
    // Four groups of 500 cost as much as one of 1000.
    expect(clusteredGroups(new Array(4).fill(500), 1000)).toEqual(
      new Array(4).fill(true),
    );
  });

  it("clusters the smallest first while their sizes squared fit the budget", () => {
    // Two groups of 1000 would take twice as long as one: one is clustered.
    expect(clusteredGroups([1000, 1000], 1000)).toEqual([true, false]);
    // Five groups of 500 squared fill 1.25 times 1000 squared.
    expect(clusteredGroups(new Array(8).fill(500), 1000)).toEqual([
      ...new Array(5).fill(true),
      ...new Array(3).fill(false),
    ]);
    // Two of 800 squared are past it; their cubes were not.
    expect(clusteredGroups([800, 800], 1000)).toEqual([true, false]);
    // 600 squared and 800 squared fit 1.25 times 1000 squared; 900 squared
    // more does not.
    expect(clusteredGroups([900, 600, 800], 1000)).toEqual([false, true, true]);
    // A group of the most leaves still clusters beside small ones.
    expect(
      clusteredGroups([1000, ...new Array(20).fill(50)], 1000).every(Boolean),
    ).toBe(true);
  });

  it("never clusters a group of one, or one past the most leaves", () => {
    expect(clusteredGroups([1, 5, 1001, 2], 1000)).toEqual([
      false,
      true,
      false,
      true,
    ]);
    expect(clusteredGroups([], 1000)).toEqual([]);
  });
});

describe("placing groups along an axis", () => {
  it("leaves a gap between groups and shares the rest among the cells", () => {
    const pos = splitPositions(100, [3, 2], 4);
    expect(pos.gap).toBe(4);
    expect(pos.cell).toBeCloseTo(96 / 5, 10);
    expect(pos.starts[0]).toBe(0);
    expect(pos.starts[1]).toBeCloseTo(3 * (96 / 5) + 4, 10);
  });

  it("gives the gaps at most a quarter of the axis, and one group none", () => {
    const pos = splitPositions(40, [1, 1, 1], 20);
    expect(pos.gap).toBe(5);
    expect(pos.cell).toBe(10);
    expect(splitPositions(100, [5], 4)).toEqual({
      cell: 20,
      gap: 0,
      starts: [0],
    });
  });

  it("finds the row under a point, and none in a gap", () => {
    const groups = [
      { start: 0, count: 2, name: "a" },
      { start: 2, count: 2, name: "b" },
    ];
    const pos = splitPositions(44, [2, 2], 4);
    expect(positionAt(5, pos, groups)).toBe(0);
    expect(positionAt(15, pos, groups)).toBe(1);
    expect(positionAt(22, pos, groups)).toBe(-1);
    expect(positionAt(25, pos, groups)).toBe(2);
    expect(positionAt(43, pos, groups)).toBe(3);
    expect(positionAt(50, pos, groups)).toBe(-1);
  });
});

describe("annotation variables", () => {
  it("reads numbers as a ramp and text as categories", () => {
    const [num, cat] = readAnnotations(
      [
        { name: "age", values: [30, null, 50] },
        { name: "tissue", values: ["lung", "skin", null] },
      ],
      3,
    );
    expect(num?.numeric).toBe(true);
    expect(Array.from(num?.values ?? [])).toEqual([30, Number.NaN, 50]);
    expect(num?.missing).toBe(true);
    expect(cat?.numeric).toBe(false);
    expect(cat?.levels).toEqual(["lung", "skin"]);
    expect(Array.from(cat?.codes ?? [])).toEqual([0, 1, -1]);
  });

  it("reads numbers with levels as categories, in the order of the levels", () => {
    const [grade] = readAnnotations(
      [{ name: "grade", values: [3, 1, 2], levels: ["1", "2", "3"] }],
      3,
    );
    expect(grade?.numeric).toBe(false);
    expect(grade?.levels).toEqual(["1", "2", "3"]);
    expect(Array.from(grade?.codes ?? [])).toEqual([2, 0, 1]);
  });

  it("leaves out an entry that is not one value per row", () => {
    const tracks = readAnnotations(
      [
        { name: "short", values: [1, 2] },
        { name: "none" },
        "text",
        { name: "ok", values: ["a", "b", "c"], colors: ["#111111", 3] },
      ],
      3,
    );
    expect(tracks.map((t) => t.name)).toEqual(["ok"]);
    expect(tracks[0]?.colors).toEqual(["#111111"]);
    expect(readAnnotations(null, 3)).toEqual([]);
  });

  it("mixes a ramp evenly between its stops", () => {
    const fn = stopRamp([
      [0, 0, 0],
      [100, 200, 0],
      [200, 200, 200],
    ]);
    expect(fn(0)).toEqual([0, 0, 0]);
    expect(fn(0.25)).toEqual([50, 100, 0]);
    expect(fn(0.5)).toEqual([100, 200, 0]);
    expect(fn(1)).toEqual([200, 200, 200]);
    expect(fn(2)).toEqual([200, 200, 200]);
    expect(fn(Number.NaN)).toEqual([0, 0, 0]);
  });
});

describe("clustermap layout with annotation strips", () => {
  const flags = {
    showRowDendrogram: true,
    showColDendrogram: true,
    hasRowDendro: true,
    hasColDendro: true,
    showLabels: true,
  };

  it("puts column strips above the heatmap and row strips right of it", () => {
    const base = computeLayout(800, 560, flags, 60, 50);
    const strips = { rowW: stripsExtent(2, 12), colH: stripsExtent(1, 12) };
    const l = computeLayout(800, 560, flags, 60, 50, 78, undefined, strips);
    // 4 px from the heatmap, 12 px a strip, 2 px between two.
    expect(strips).toEqual({ rowW: 30, colH: 16 });
    expect(l.heat.y).toBe(base.heat.y + 16);
    expect(l.heat.h).toBe(base.heat.h - 16);
    expect(l.heat.w).toBe(base.heat.w - 30);
    expect(l.colorbarX).toBe(base.colorbarX);
    expect(stripsExtent(0, 12)).toBe(0);
  });
});
