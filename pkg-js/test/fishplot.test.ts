import { describe, expect, it } from "vitest";
import {
  type Clones,
  bandsAt,
  fishDomain,
  fitFractions,
  fractionProblems,
  fractionsAt,
  readClones,
  subtree,
  thinLabels,
  timePositions,
  treeLayout,
} from "../src/components/fishplot.js";
import type { PlotomicsData } from "../src/core/index.js";

// AML1 of clonevol: the cell fraction of each clone in percent, in the
// primary tumour and the relapse.
const AML1: PlotomicsData = {
  columns: {
    clone: ["1", "2", "3", "4", "5"],
    parent: ["", "1", "1", "3", "4"],
    fraction: [100, 100, 51.917, 0, 37.319, 96.725, 7.357, 95.758, 0, 93.004],
  },
  meta: { times: ["primary", "relapse"] },
};

/** Data with null values, which the column type leaves out. */
const data = (x: unknown) => x as PlotomicsData;

function aml1(): Clones {
  const { clones, problems } = readClones(AML1);
  expect(problems).toEqual([]);
  return clones as Clones;
}

describe("fishplot helpers", () => {
  it("readClones reads the tree and the order from the founding clone", () => {
    const c = aml1();
    expect(c.ids).toEqual(["1", "2", "3", "4", "5"]);
    expect(Array.from(c.parent)).toEqual([-1, 0, 0, 2, 3]);
    expect(c.children).toEqual([[1, 2], [], [3], [4], []]);
    expect(c.order).toEqual([0, 1, 2, 3, 4]);
    expect(Array.from(c.depth)).toEqual([0, 1, 1, 2, 3]);
    expect(c.maxDepth).toBe(3);
    expect(c.times).toBe(2);
    // A null parent marks the founding clone too.
    const r = readClones(
      data({
        ...AML1,
        columns: { ...AML1.columns, parent: [null, "1", "1", "3", "4"] },
      }),
    );
    expect(r.clones?.order).toEqual([0, 1, 2, 3, 4]);
  });

  it("readClones names what it cannot draw", () => {
    const bad = (columns: Record<string, unknown>, times = ["a", "b"]) =>
      readClones({
        columns: { ...AML1.columns, ...columns } as PlotomicsData["columns"],
        meta: { times },
      });
    expect(bad({}, []).problems).toEqual(["no time points"]);
    expect(bad({ clone: [] }).problems).toEqual(["no clones"]);
    expect(bad({ fraction: [1, 2] }).problems[0]).toMatch(
      /2 fractions for 5 clones at 2 time points; 10 expected/,
    );
    expect(
      bad({ clone: ["1", "1", "3", "4", "5"] }).problems.join(";"),
    ).toMatch(/clone "1" is listed twice/);
    expect(bad({ parent: ["", "1", "1", "3", "9"] }).problems).toEqual([
      'the parent "9" of clone "5" is not a clone',
    ]);
    expect(bad({ parent: ["", "", "1", "3", "4"] }).problems).toEqual([
      "2 clones have no parent; one founding clone expected",
    ]);
    expect(bad({ parent: ["2", "1", "1", "3", "4"] }).problems).toEqual([
      "no clone is the founding clone, a clone with no parent",
    ]);
    expect(bad({ parent: ["", "1", "1", "5", "4"] }).problems).toEqual([
      'clones "4", "5" do not descend from the founding clone',
    ]);
    expect(bad({ parent: ["", "1", "3", "3", "4"] }).problems).toEqual([
      'clone "3" is its own parent',
    ]);
  });

  it("fractionProblems finds children that do not fit", () => {
    expect(fractionProblems(aml1(), ["primary", "relapse"])).toEqual([]);
    const { clones } = readClones({
      ...AML1,
      columns: {
        ...AML1.columns,
        fraction: [100, 100, 70, 0, 37.319, 96.725, 7.357, 98, 0, 93.004],
      },
    });
    expect(fractionProblems(clones as Clones, ["primary", "relapse"])).toEqual([
      'at primary the children of clone "1" add up to 107.319, more than its 100',
      'at relapse the children of clone "3" add up to 98, more than its 96.725',
    ]);
    const { clones: odd } = readClones(
      data({
        ...AML1,
        columns: {
          ...AML1.columns,
          fraction: [
            100,
            100,
            51.917,
            0,
            37.319,
            96.725,
            7.357,
            95.758,
            -1,
            null,
          ],
        },
      }),
    );
    expect(fractionProblems(odd as Clones)).toEqual([
      'clone "5" at time point 1 is -1; fractions run from 0 to 100',
      'clone "5" at time point 2 is NA; fractions run from 0 to 100',
    ]);
  });

  it("fitFractions scales children down to fit inside their parent", () => {
    const { clones } = readClones({
      columns: {
        clone: ["r", "a", "b", "c"],
        parent: ["", "r", "r", "a"],
        fraction: [80, 60, 60, 50],
      },
      meta: { times: ["t"] },
    });
    const f = fitFractions(clones as Clones);
    // a and b halve to 40 each; c, a child of a, is then cut to a's 40.
    expect(Array.from(f)).toEqual([80, 40, 40, 40]);
    // A value that is not a number counts as 0, and values are clamped.
    const { clones: odd } = readClones(
      data({
        columns: {
          clone: ["r", "a"],
          parent: ["", "r"],
          fraction: [120, null],
        },
        meta: { times: ["t"] },
      }),
    );
    expect(Array.from(fitFractions(odd as Clones))).toEqual([100, 0]);
  });

  it("timePositions takes increasing times, else spaces them evenly", () => {
    expect(timePositions(3, [0, 30, 365])).toEqual([0, 30, 365]);
    expect(timePositions(3, new Float64Array([1, 2, 4]))).toEqual([1, 2, 4]);
    expect(timePositions(3, [0, 30, 30])).toEqual([0, 1, 2]);
    expect(timePositions(3, [0, 30])).toEqual([0, 1, 2]);
    expect(timePositions(2)).toEqual([0, 1]);
  });

  it("fishDomain brings each level of clones in a step later", () => {
    const d = fishDomain(aml1(), [0, 1], 0.25);
    expect(d.start).toBeCloseTo(-0.25);
    expect(d.end).toBe(1);
    expect(Array.from(d.emerge)).toEqual([
      -0.25, -0.1875, -0.1875, -0.125, -0.0625,
    ]);
    // One time point: the room before it, or one step after it with none.
    expect(fishDomain(aml1(), [5], 0.25)).toMatchObject({
      start: 4.75,
      end: 5,
    });
    expect(fishDomain(aml1(), [5], 0)).toMatchObject({ start: 5, end: 6 });
  });

  it("fractionsAt keeps every child inside its parent between time points", () => {
    const c = aml1();
    const d = fishDomain(c, [0, 1], 0.25);
    const out = new Float64Array(5);
    for (const shape of ["spline", "polygon"] as const) {
      for (let x = -0.25; x <= 1; x += 0.01) {
        fractionsAt(c.fraction, 2, d, x, shape, out);
        for (const i of c.order) {
          let sum = 0;
          for (const k of c.children[i] as number[]) sum += out[k] as number;
          expect(sum).toBeLessThanOrEqual((out[i] as number) + 1e-9);
        }
      }
    }
    // At the time points the values are those given.
    expect(Array.from(fractionsAt(c.fraction, 2, d, 0, "spline", out))).toEqual(
      [100, 51.917, 37.319, 7.357, 0],
    );
    expect(Array.from(fractionsAt(c.fraction, 2, d, 1, "spline", out))).toEqual(
      [100, 0, 96.725, 95.758, 93.004],
    );
    // Halfway the spline and the straight line meet.
    fractionsAt(c.fraction, 2, d, 0.5, "spline", out);
    expect(out[4]).toBeCloseTo(46.502);
    // At the left end nothing has come in yet.
    fractionsAt(c.fraction, 2, d, -0.25, "spline", out);
    expect(Array.from(out)).toEqual([0, 0, 0, 0, 0]);
  });

  it("bandsAt centres the founding clone and spaces children inside it", () => {
    const c = aml1();
    const out = new Float64Array(10);
    bandsAt(c, [100, 51.917, 37.319, 7.357, 0], out);
    const band = (i: number) => [out[2 * i], out[2 * i + 1]] as number[];
    expect(band(0)).toEqual([0, 100]);
    // Clone 1 keeps 10.764 of its own, in three gaps around its children.
    const gap = (100 - 51.917 - 37.319) / 3;
    expect(band(1)[0]).toBeCloseTo(gap);
    expect(band(1)[1]).toBeCloseTo(gap + 51.917);
    expect(band(2)[0]).toBeCloseTo(2 * gap + 51.917);
    // Clone 4 sits in the middle of clone 3.
    const mid3 = ((band(2)[0] as number) + (band(2)[1] as number)) / 2;
    const mid4 = ((band(3)[0] as number) + (band(3)[1] as number)) / 2;
    expect(mid4).toBeCloseTo(mid3);
    // Clone 5, at 0, is a point inside clone 4.
    expect(band(4)[0]).toBeCloseTo(band(4)[1] as number);
    // A founding clone below 100 is centred.
    bandsAt(c, [60, 0, 0, 0, 0], out);
    expect(band(0)).toEqual([20, 80]);
  });

  it("treeLayout puts the leaves across and each parent over its children", () => {
    const t = treeLayout(aml1());
    expect(t.leaves).toBe(2);
    expect(t.x).toEqual([0.5, 0.25, 0.75, 0.75, 0.75]);
    expect(t.y).toEqual([0.125, 0.375, 0.375, 0.625, 0.875]);
  });

  it("subtree holds a clone and its descendants", () => {
    const c = aml1();
    expect([...subtree(c, 2)].sort()).toEqual([2, 3, 4]);
    expect([...subtree(c, 1)]).toEqual([1]);
    expect(subtree(c, 0).size).toBe(5);
  });

  it("thinLabels keeps labels clear of each other and inside the axis", () => {
    // Room for all.
    expect(thinLabels([10, 50, 90], [20, 20, 20], 0, 100, 4)).toEqual([
      { index: 0, x: 10 },
      { index: 1, x: 50 },
      { index: 2, x: 90 },
    ]);
    // A label at an end moves inside the axis.
    expect(thinLabels([0, 100], [20, 20], 0, 100, 4)).toEqual([
      { index: 0, x: 10 },
      { index: 1, x: 90 },
    ]);
    // Forty labels in 400 px: every other or fewer, the last one kept.
    const centres = Array.from({ length: 40 }, (_, i) => 5 + i * 10);
    const shown = thinLabels(centres, Array(40).fill(16), 0, 400, 4);
    for (let k = 1; k < shown.length; k += 1) {
      const a = shown[k - 1] as { x: number };
      const b = shown[k] as { x: number };
      expect(b.x - 8 - (a.x + 8)).toBeGreaterThanOrEqual(4);
    }
    expect(shown[0]?.index).toBe(0);
    expect(shown[shown.length - 1]?.index).toBe(39);
  });
});
