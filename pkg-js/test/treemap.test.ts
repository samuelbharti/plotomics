import { describe, it, expect } from "vitest";
import {
  buildRows,
  buildHierarchy,
  contrastRatio,
  formatShare,
  gapShare,
  mixBytes,
  textOnTile,
  tintAmount,
  negativeLeaves,
  topAncestorId,
  topLevelIds,
  tileFitsLabel,
  treeProblem,
  valueExtent,
  type TreeRow,
} from "../src/components/treemap.js";
import type { HierarchyRectangularNode } from "d3-hierarchy";
import type { PlotomicsData } from "../src/core/index.js";

// A tiny two-pathway hierarchy:
//   root
//   ├── P1 ── g1 (3), g2 (5)
//   └── P2 ── g3 (2)
function sampleData(): PlotomicsData {
  return {
    columns: {
      id: ["root", "P1", "P2", "g1", "g2", "g3"],
      parent: ["", "root", "root", "P1", "P1", "P2"],
      value: [0, 0, 0, 3, 5, 2],
    },
    meta: {
      labels: ["All", "Pathway 1", "Pathway 2", "Gene 1", "Gene 2", "Gene 3"],
    },
  };
}

describe("treemap helpers", () => {
  it("zips columns into rows and normalizes the root parent", () => {
    const rows = buildRows(sampleData());
    expect(rows).toHaveLength(6);
    expect(rows[0]).toMatchObject({ id: "root", parent: "", label: "All" });
    expect(rows[3]).toMatchObject({
      id: "g1",
      parent: "P1",
      value: 3,
      label: "Gene 1",
    });
  });

  it("treats 'NA' / missing parent as the root marker", () => {
    const rows = buildRows({
      columns: { id: ["a", "b"], parent: ["NA", "a"], value: [0, 1] },
    });
    expect(rows[0]!.parent).toBe("");
    expect(rows[1]!.parent).toBe("a");
  });

  it("coerces non-finite / negative values to 0", () => {
    const rows = buildRows({
      columns: { id: ["a"], parent: [""], value: [Number.NaN] },
    });
    expect(rows[0]!.value).toBe(0);
  });

  it("falls back to id when meta.labels is absent", () => {
    const rows = buildRows({
      columns: { id: ["x"], parent: [""], value: [1] },
    });
    expect(rows[0]!.label).toBe("x");
  });

  it("returns [] when required columns are missing", () => {
    expect(buildRows({ columns: { id: ["a"] } })).toEqual([]);
    expect(buildRows({ columns: {} })).toEqual([]);
  });

  it("stratifies and sums internal-node values from leaves", () => {
    const root = buildHierarchy(buildRows(sampleData()));
    expect(root.data.id).toBe("root");
    expect(root.value).toBe(10); // 3 + 5 + 2
    const p1 = root.children!.find((c) => c.data.id === "P1")!;
    expect(p1.value).toBe(8); // 3 + 5
    // sort() puts the heavier child (P1) first.
    expect(root.children![0]!.data.id).toBe("P1");
  });

  it("resolves the top-level ancestor id for coloring", () => {
    const root = buildHierarchy(buildRows(sampleData()));
    const g1 = root.leaves().find((l) => l.data.id === "g1")!;
    const g3 = root.leaves().find((l) => l.data.id === "g3")!;
    expect(topAncestorId(g1)).toBe("P1");
    expect(topAncestorId(g3)).toBe("P2");
    // The root itself maps to its own id.
    expect(topAncestorId(root)).toBe("root");
  });

  it("gates labels on minimum tile side", () => {
    const big = {
      x0: 0,
      y0: 0,
      x1: 50,
      y1: 40,
    } as HierarchyRectangularNode<TreeRow>;
    const thin = {
      x0: 0,
      y0: 0,
      x1: 50,
      y1: 10,
    } as HierarchyRectangularNode<TreeRow>;
    expect(tileFitsLabel(big, 32)).toBe(true);
    expect(tileFitsLabel(thin, 32)).toBe(false);
  });

  it("computes a value extent, handling degenerate input", () => {
    const leaves = [
      { value: 2 },
      { value: 8 },
      { value: 5 },
    ] as HierarchyRectangularNode<TreeRow>[];
    expect(valueExtent(leaves)).toEqual([2, 8]);
    expect(
      valueExtent([{ value: 4 }] as HierarchyRectangularNode<TreeRow>[]),
    ).toEqual([4, 5]);
    expect(valueExtent([])).toEqual([0, 1]);
  });
});

describe("treemap sizes and groups", () => {
  it("weighs every leaf as 1 when there is no value column", () => {
    const data = sampleData();
    delete (data.columns as Record<string, unknown>).value;
    const root = buildHierarchy(buildRows(data));
    expect(root.value).toBe(3); // three leaves
    expect(root.children?.find((c) => c.data.id === "P1")?.value).toBe(2);
  });

  it("ignores values given on internal nodes", () => {
    const data = sampleData();
    (data.columns as Record<string, unknown>).value = [10, 8, 2, 3, 5, 2];
    const root = buildHierarchy(buildRows(data));
    // Leaves only: 3 + 5 + 2. Before, the root and pathway values were added.
    expect(root.value).toBe(10);
    expect(root.children?.find((c) => c.data.id === "P1")?.value).toBe(8);
  });

  it("puts several rows with no parent under one root", () => {
    // Before the fix two roots made stratify throw, and the plot was blank.
    const rows = buildRows({
      columns: {
        id: ["P1", "P2", "g1", "g2"],
        parent: ["", "", "P1", "P2"],
        value: [0, 0, 3, 4],
      },
    });
    const root = buildHierarchy(rows, "Pathways");
    expect(root.data.label).toBe("Pathways");
    expect(root.data.index).toBe(-1);
    expect(root.value).toBe(7);
    expect(root.children?.map((c) => c.data.id).sort()).toEqual(["P1", "P2"]);
    // The added root never takes an id of the data.
    const clash = buildRows({
      columns: { id: ["\u0000root", "b"], parent: ["", ""], value: [1, 2] },
    });
    const top = buildHierarchy(clash);
    expect(top.data.label).toBe("All");
    expect(top.children).toHaveLength(2);
    // One row with no parent stays the root, with its own name.
    expect(buildHierarchy(buildRows(sampleData()), "Pathways").data.label).toBe(
      "All",
    );
  });

  it("names what keeps rows from forming a tree", () => {
    const rows = (id: string[], parent: string[]) =>
      buildRows({ columns: { id, parent } });
    expect(treeProblem(rows(["r", "a", "b"], ["", "b", "a"]))).toBe(
      "the parent chain has a cycle at 'a'",
    );
    expect(treeProblem(rows(["a", "b"], ["b", "a"]))).toMatch(/cycle/);
    expect(treeProblem(rows(["r", "a"], ["", "x"]))).toBe(
      "the parent 'x' of 'a' is not among the ids",
    );
    expect(treeProblem(rows(["r", "r"], ["", "r"]))).toBe(
      "the id 'r' is used twice",
    );
    expect(treeProblem(rows(["p", "q", "a"], ["", "", "p"]))).toBeNull();
    expect(treeProblem(buildRows(sampleData()))).toBeNull();
  });

  it("counts the leaves below 0, and keeps the row order", () => {
    const data = sampleData();
    (data.columns as Record<string, unknown>).value = [-1, 0, -2, 3, -5, 2];
    // The root and P2 are internal; only g2 is a leaf below 0.
    expect(negativeLeaves(data)).toBe(1);
    expect(negativeLeaves(sampleData())).toBe(0);
    expect(buildRows(sampleData()).map((r) => r.index)).toEqual([
      0, 1, 2, 3, 4, 5,
    ]);
  });

  it("prints a share as a percentage", () => {
    expect(formatShare(1, 4)).toBe("25.0%");
    expect(formatShare(3, 3)).toBe("100.0%");
    expect(formatShare(1, 3000)).toBe("0.033%");
    expect(formatShare(0, 5)).toBe("0%");
    expect(formatShare(1, 0)).toBe("NA");
  });

  it("maps every node to its top-level group on the full tree", () => {
    const root = buildHierarchy(buildRows(sampleData()));
    const top = topLevelIds(root);
    expect(top.get("g1")).toBe("P1");
    expect(top.get("g2")).toBe("P1");
    expect(top.get("g3")).toBe("P2");
    expect(top.get("P2")).toBe("P2");
  });
});

describe("treemap tints and text", () => {
  it("keeps the full colour for a top-level header and tints each level below", () => {
    expect(tintAmount(1, false)).toBe(0);
    expect(tintAmount(2, false)).toBeCloseTo(0.15, 10);
    expect(tintAmount(3, false)).toBeCloseTo(0.3, 10);
    expect(tintAmount(9, false)).toBeCloseTo(0.45, 10);
  });

  it("makes a leaf lighter than the group around it, and lighter the deeper it is", () => {
    for (let d = 1; d < 9; d += 1) {
      expect(tintAmount(d, true)).toBeGreaterThan(tintAmount(d - 1, false));
      expect(tintAmount(d + 1, true)).toBeGreaterThanOrEqual(
        tintAmount(d, true),
      );
    }
    expect(tintAmount(2, true)).toBeCloseTo(0.5, 10);
    expect(tintAmount(9, true)).toBeCloseTo(0.7, 10);
    // A lone root is a leaf at depth 0, tinted as one right under the root.
    expect(tintAmount(0, true)).toBe(tintAmount(1, true));
  });

  it("mixes a colour toward another", () => {
    expect(mixBytes([0, 114, 178], [255, 255, 255], 0)).toEqual([0, 114, 178]);
    expect(mixBytes([0, 114, 178], [255, 255, 255], 0.5)).toEqual([
      128, 185, 217,
    ]);
    expect(mixBytes([200, 100, 0], [0, 0, 0], 1)).toEqual([0, 0, 0]);
  });

  it("picks the text colour with more contrast", () => {
    expect(contrastRatio([0, 0, 0], [255, 255, 255])).toBeCloseTo(21, 5);
    const dark = [26, 26, 26];
    expect(textOnTile([255, 255, 255], dark)).toBe("dark");
    expect(textOnTile([240, 228, 66], dark)).toBe("dark");
    expect(textOnTile([0, 0, 0], dark)).toBe("light");
    expect(textOnTile([0, 114, 178], dark)).toBe("light");
  });
});

describe("treemap gaps between tiles", () => {
  it("gives the share of a group that the gaps between its tiles cover", () => {
    // Four equal tiles of 50 x 50 px: a 1 px gap takes 2 x 50 px of each.
    expect(gapShare([1, 1, 1, 1], 4, 10000, 1)).toBeCloseTo(0.04, 10);
    // A hundred tiles of 4 x 4 px: the gaps would take half the group.
    expect(gapShare(new Array(100).fill(1), 100, 1600, 1)).toBeCloseTo(0.5, 10);
    // Twice the gap, twice the share.
    expect(gapShare([1, 1, 1, 1], 4, 10000, 2)).toBeCloseTo(0.08, 10);
  });

  it("weighs each tile by its value, and leaves out tiles of no value", () => {
    // One tile of 3600 px² and one of 400 px²: sides of 60 and 20 px.
    expect(gapShare([9, 1], 10, 4000, 1)).toBeCloseTo((2 * 80) / 4000, 10);
    expect(gapShare([9, 1, 0, 0], 10, 4000, 1)).toBeCloseTo(
      (2 * 80) / 4000,
      10,
    );
  });

  it("is 0 with no area, no value or no gap", () => {
    expect(gapShare([1, 2], 3, 0, 1)).toBe(0);
    expect(gapShare([0, 0], 0, 100, 1)).toBe(0);
    expect(gapShare([1, 2], 3, 100, 0)).toBe(0);
    expect(gapShare([], 0, 100, 1)).toBe(0);
  });
});
