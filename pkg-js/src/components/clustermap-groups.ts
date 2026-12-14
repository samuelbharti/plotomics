/**
 * Pure helpers for the groups and annotation strips of a clustermap: a
 * dendrogram cut into k groups, rows or columns grouped by a label, the
 * place of each group along an axis with gaps between groups, and the
 * annotation variables read into strips.
 *
 * Nothing here draws, so the unit tests run without a browser (see
 * test/clustermap.test.ts). The factory in `clustermap.ts` draws the
 * results.
 */
import type { Dendrogram } from "./clustermap-cluster.js";

/** A run of rows (or columns), in drawn order, that forms one group. */
export interface AxisGroup {
  /** Drawn position of the group's first row or column. */
  start: number;
  /** How many rows or columns the group holds. */
  count: number;
  /** The group's name in the tooltip: its label, or "cluster i". */
  name: string;
}

/** A dendrogram cut into groups. */
export interface DendrogramCut {
  /** The groups, in drawn order. */
  groups: AxisGroup[];
  /**
   * The group of every node (leaf i as i, merge k as n + k), or -1 for a
   * merge above the cut.
   */
  nodeGroup: Int32Array;
}

/** A merge height to compare, with a missing one lowest. */
function heightKey(d: Dendrogram, id: number): number {
  if (id < d.n) return Number.NEGATIVE_INFINITY;
  const h = Number(d.merges[id - d.n]?.height);
  return Number.isFinite(h) ? h : Number.NEGATIVE_INFINITY;
}

/**
 * Cut a dendrogram into `k` groups, as R's `cutree(tree, k)` does: the
 * k - 1 highest merges are above the cut. The cut starts at the root and
 * opens the highest merge still closed, the later one of two at the same
 * height, until there are k groups, so it stays a cut of the tree even when
 * a merge sits lower than one below it. A `k` above the number of leaves
 * gives one group per leaf. The groups are numbered in drawn order and
 * named "cluster 1", "cluster 2" and so on.
 *
 * Null when there is nothing to cut: `k` below 2, merges that do not form
 * one binary tree over the leaves, or a leaf order that does not keep each
 * group together.
 */
export function cutDendrogram(d: Dendrogram, k: number): DendrogramCut | null {
  const n = d.n;
  const m = d.merges.length;
  if (!(k >= 2) || n < 2 || m !== n - 1 || d.order.length !== n) return null;
  const total = n + m;
  // Each node but the root is the child of one later merge.
  const used = new Uint8Array(total);
  for (let j = 0; j < m; j += 1) {
    const merge = d.merges[j];
    if (!merge) return null;
    for (const c of [merge.left, merge.right]) {
      if (!Number.isInteger(c) || c < 0 || c >= n + j || used[c]) return null;
      used[c] = 1;
    }
  }
  const slot = new Int32Array(n).fill(-1);
  for (let s = 0; s < n; s += 1) {
    const leaf = d.order[s] as number;
    if (
      !Number.isInteger(leaf) ||
      leaf < 0 ||
      leaf >= n ||
      (slot[leaf] as number) >= 0
    ) {
      return null;
    }
    slot[leaf] = s;
  }
  const want = Math.min(Math.floor(k), n);
  const frontier = [total - 1];
  while (frontier.length < want) {
    let best = -1;
    for (let i = 0; i < frontier.length; i += 1) {
      const id = frontier[i] as number;
      if (id < n) continue;
      if (best < 0) {
        best = i;
        continue;
      }
      const other = frontier[best] as number;
      const h = heightKey(d, id);
      const ho = heightKey(d, other);
      if (h > ho || (h === ho && id > other)) best = i;
    }
    if (best < 0) break;
    const merge = d.merges[(frontier[best] as number) - n];
    if (!merge) return null;
    frontier.splice(best, 1, merge.left, merge.right);
  }
  // Each group's leaves, which have to sit together in the drawn order.
  const nodeGroup = new Int32Array(total).fill(-1);
  const spans: { root: number; first: number; count: number }[] = [];
  for (const root of frontier) {
    let first = n;
    let last = -1;
    let count = 0;
    const stack = [root];
    while (stack.length) {
      const id = stack.pop() as number;
      if (id < n) {
        const s = slot[id] as number;
        first = Math.min(first, s);
        last = Math.max(last, s);
        count += 1;
      } else {
        const merge = d.merges[id - n] as Dendrogram["merges"][number];
        stack.push(merge.left, merge.right);
      }
    }
    if (last - first + 1 !== count) return null;
    spans.push({ root, first, count });
  }
  spans.sort((a, b) => a.first - b.first);
  const groups: AxisGroup[] = spans.map((s, g) => {
    const stack = [s.root];
    while (stack.length) {
      const id = stack.pop() as number;
      nodeGroup[id] = g;
      if (id >= n) {
        const merge = d.merges[id - n] as Dendrogram["merges"][number];
        stack.push(merge.left, merge.right);
      }
    }
    return { start: s.first, count: s.count, name: `cluster ${g + 1}` };
  });
  return { groups, nodeGroup };
}

/** A label as text, or null when it is missing. */
function labelText(v: unknown): string | null {
  if (v == null) return null;
  if (typeof v === "number" && !Number.isFinite(v)) return null;
  return String(v);
}

/** Labels for a split: one per row or column, with an optional group order. */
export interface SplitLabels {
  /** The label of each row or column, in the order of the matrix. */
  values: (string | null)[];
  /** The group order, or null for the order of first appearance. */
  levels: string[] | null;
}

/**
 * The labels of a split given as an array, or as `{ values, levels }`, for
 * an axis of `n`. Null for a number, for nothing, and for labels that are
 * not one per row or column.
 */
export function splitLabels(split: unknown, n: number): SplitLabels | null {
  let values: unknown = split;
  let levels: unknown = null;
  if (split && typeof split === "object" && !Array.isArray(split)) {
    values = (split as { values?: unknown }).values;
    levels = (split as { levels?: unknown }).levels ?? null;
  }
  if (!Array.isArray(values) || values.length !== n) return null;
  return {
    values: values.map(labelText),
    levels: Array.isArray(levels)
      ? levels.map(labelText).filter((v): v is string => v !== null)
      : null,
  };
}

/**
 * The groups of an axis split by a label per row (or column): the group
 * names, and the matrix positions of each group's members in the order of
 * the matrix. The groups take the order of `levels`, then the order in
 * which the other labels first appear. A missing label (null) makes the
 * group "NA", which comes last. A level that no row has makes no group.
 */
export function labelGroups(labels: SplitLabels): {
  names: string[];
  members: number[][];
} {
  const index = new Map<string, number>();
  const names: string[] = [];
  const members: number[][] = [];
  const add = (name: string) => {
    if (!index.has(name)) {
      index.set(name, names.length);
      names.push(name);
      members.push([]);
    }
  };
  for (const lv of labels.levels ?? []) add(lv);
  for (const v of labels.values) if (v !== null) add(v);
  const missing: number[] = [];
  labels.values.forEach((v, i) => {
    if (v === null) missing.push(i);
    else members[index.get(v) as number]?.push(i);
  });
  const out = { names: [] as string[], members: [] as number[][] };
  names.forEach((name, g) => {
    const m = members[g] as number[];
    if (m.length === 0) return;
    out.names.push(name);
    out.members.push(m);
  });
  if (missing.length) {
    out.names.push("NA");
    out.members.push(missing);
  }
  return out;
}

/**
 * Which groups of a split by labels are clustered, for groups of `sizes`
 * rows (or columns): those of 2 to `max` members, the smallest first,
 * while the sum of their sizes squared stays within 1.25 times `max`
 * squared. The time to cluster grows with the square of the leaves, so the
 * groups together hold the page about as long as one axis of `max` leaves
 * at most: four groups of 500 cost as much as one of 1000. The groups are
 * clustered one at a time, so the memory is that of the largest. The
 * quarter more lets a group of `max` cluster beside small ones. Every
 * other group keeps its order.
 */
export function clusteredGroups(
  sizes: readonly number[],
  max: number,
): boolean[] {
  const out = sizes.map(() => false);
  const budget = 1.25 * max ** 2;
  const order = sizes
    .map((_, i) => i)
    .filter((i) => (sizes[i] as number) >= 2 && (sizes[i] as number) <= max)
    .sort((a, b) => (sizes[a] as number) - (sizes[b] as number) || a - b);
  let used = 0;
  for (const i of order) {
    const cost = (sizes[i] as number) ** 2;
    // Sorted from the smallest, so no later group fits either.
    if (used + cost > budget) break;
    used += cost;
    out[i] = true;
  }
  return out;
}

/** Where the groups of an axis sit along it. */
export interface SplitPositions {
  /** Size of one row or column in px. */
  cell: number;
  /** The gap between two groups in px. */
  gap: number;
  /** Offset in px of each group's start from the start of the axis. */
  starts: number[];
}

/**
 * Place groups of `counts` rows (or columns) along an axis `length` px
 * long, with `gap` px between two groups. The gaps take at most a quarter
 * of the axis, so a small plot keeps its cells. One group has no gap.
 */
export function splitPositions(
  length: number,
  counts: readonly number[],
  gap: number,
): SplitPositions {
  const groups = counts.length;
  let n = 0;
  for (const c of counts) n += c;
  const g =
    groups > 1 && Number.isFinite(gap) && gap > 0
      ? Math.min(gap, (0.25 * Math.max(0, length)) / (groups - 1))
      : 0;
  const cell = n > 0 ? Math.max(0, length - g * (groups - 1)) / n : 0;
  const starts: number[] = [];
  let at = 0;
  for (const c of counts) {
    starts.push(at);
    at += c * cell + g;
  }
  return { cell, gap: g, starts };
}

/**
 * The drawn position of the row (or column) at `offset` px from the start
 * of the axis, or -1 in a gap between groups or off the axis.
 */
export function positionAt(
  offset: number,
  pos: SplitPositions,
  groups: readonly AxisGroup[],
): number {
  if (!(pos.cell > 0)) return -1;
  for (let i = 0; i < groups.length; i += 1) {
    const group = groups[i] as AxisGroup;
    const start = pos.starts[i] as number;
    const end = start + group.count * pos.cell;
    if (offset >= start && offset <= end) {
      const k = Math.floor((offset - start) / pos.cell);
      return group.start + Math.min(group.count - 1, Math.max(0, k));
    }
  }
  return -1;
}

/**
 * One annotation variable, drawn as a strip of coloured cells beside the
 * heatmap: a strip right of the heatmap for the rows, or above it for the
 * columns.
 */
export interface ClustermapAnnotation {
  /** The name drawn beside the strip and over its legend entries. */
  name: string;
  /**
   * One value per row (or column), in the order of the matrix. Numbers make
   * a strip on a sequential ramp, unless `levels` is given; text makes a
   * strip of categories. A missing value (null) is drawn grey.
   */
  values: (string | number | null)[];
  /**
   * The categories in legend order. Values not in it follow in the order
   * they first appear. Without it, numbers make a ramp and text takes the
   * order of first appearance.
   */
  levels?: string[] | null;
  /**
   * Colours. For categories, one per level, in the order of `levels`; for
   * numbers, two or more, from the low end of the ramp to the high end.
   * Without them, categories take the theme's categorical palette, each
   * strip going on from where the strip before it stopped, and numbers a
   * light to dark purple ramp.
   */
  colors?: string[] | null;
}

/** An annotation variable as the plot draws it. */
export interface AnnotationTrack {
  name: string;
  /** Whether the strip is a ramp of numbers, not categories. */
  numeric: boolean;
  /** The categories, in legend order; empty for numbers. */
  levels: string[];
  /** The category of each row or column, -1 when missing. */
  codes: Int32Array;
  /** The number of each row or column, NaN when missing. */
  values: Float64Array;
  /** Colours given: one per level, or the stops of the ramp. */
  colors: string[];
  /** Whether any row or column has no value. */
  missing: boolean;
}

/**
 * Read annotation variables for an axis of `n` rows (or columns). An entry
 * that is not an object with one value per row or column is left out.
 */
export function readAnnotations(list: unknown, n: number): AnnotationTrack[] {
  if (!Array.isArray(list)) return [];
  const out: AnnotationTrack[] = [];
  for (const entry of list) {
    if (!entry || typeof entry !== "object") continue;
    const a = entry as Partial<ClustermapAnnotation>;
    if (!Array.isArray(a.values) || a.values.length !== n) continue;
    const given = Array.isArray(a.levels) ? a.levels : null;
    const colors = Array.isArray(a.colors)
      ? a.colors.filter((c): c is string => typeof c === "string")
      : [];
    const name = a.name == null ? "" : String(a.name);
    const numeric =
      given === null &&
      a.values.some((v) => typeof v === "number") &&
      a.values.every((v) => v == null || typeof v === "number");
    const codes = new Int32Array(n).fill(-1);
    const values = new Float64Array(n).fill(Number.NaN);
    let missing = false;
    if (numeric) {
      a.values.forEach((v, i) => {
        if (typeof v === "number" && Number.isFinite(v)) values[i] = v;
        else missing = true;
      });
      out.push({ name, numeric, levels: [], codes, values, colors, missing });
      continue;
    }
    const levels: string[] = [];
    const index = new Map<string, number>();
    const add = (lv: string) => {
      if (!index.has(lv)) {
        index.set(lv, levels.length);
        levels.push(lv);
      }
    };
    for (const lv of given ?? []) {
      const t = labelText(lv);
      if (t !== null) add(t);
    }
    a.values.forEach((v, i) => {
      const t = labelText(v);
      if (t === null) {
        missing = true;
        return;
      }
      add(t);
      codes[i] = index.get(t) as number;
    });
    out.push({ name, numeric, levels, codes, values, colors, missing });
  }
  return out;
}

/** Red, green and blue, each 0 to 255. */
export type RGBTriple = [number, number, number];

/**
 * A ramp through `stops`, evenly spaced from 0 to 1, mixed linearly
 * between them. A value off the ramp takes its nearer end.
 */
export function stopRamp(
  stops: readonly RGBTriple[],
): (t: number) => RGBTriple {
  if (stops.length === 0) return () => [204, 204, 204];
  if (stops.length === 1) return () => [...(stops[0] as RGBTriple)];
  const last = stops.length - 1;
  return (t: number) => {
    const x = Math.min(1, Math.max(0, Number.isFinite(t) ? t : 0)) * last;
    const i = Math.min(last - 1, Math.floor(x));
    const f = x - i;
    const a = stops[i] as RGBTriple;
    const b = stops[i + 1] as RGBTriple;
    return [
      Math.round(a[0] + (b[0] - a[0]) * f),
      Math.round(a[1] + (b[1] - a[1]) * f),
      Math.round(a[2] + (b[2] - a[2]) * f),
    ];
  };
}
