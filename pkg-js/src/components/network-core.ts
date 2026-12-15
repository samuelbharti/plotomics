/**
 * Pure helpers for the network component, with no GPU: parsing of the input
 * data, graph construction, mapping of groups to colors and the ForceAtlas2
 * layout call.
 *
 * They live outside `network.ts` so the unit tests can run them in plain Node.
 * Importing `sigma` (WebGL) at module load fails outside a browser, so the
 * factory keeps that import to itself.
 */
import type { PlotomicsData } from "../core/index.js";
import { categoricalScale } from "../core/index.js";
import Graph from "graphology";
// The exported signatures name the graph type `graphology.default`. A
// project that resolves modules the node16 way loads the graphology types as
// CommonJS, and there a default import names the whole module, not the class
// (TS2709 "Cannot use namespace 'Graph' as a type").
import type * as graphology from "graphology";
import forceAtlas2 from "graphology-layout-forceatlas2";

/** `"forceatlas2"` runs a layout when x/y are missing; `"precomputed"` requires
 * x/y in the data and never runs a layout. */
export type NetworkLayout = "forceatlas2" | "precomputed";

/** Normalized edge endpoints extracted from either the columnar form
 * (`source`/`target` string columns, optional numeric `weight`) or the
 * `meta.edges` pair form. Missing endpoints are dropped by {@link buildGraph}. */
export interface EdgeSpec {
  source: string;
  target: string;
  weight?: number;
  color?: string;
}

/** Counts of edges that {@link buildGraph} left out of the graph, so a caller
 * can report them rather than silently showing an incomplete picture. */
export interface EdgeDrops {
  /** An endpoint id that is not in the node table. */
  missingEndpoint: number;
  /** A self-loop (source === target); the WebGL renderer does not draw these. */
  selfLoop: number;
  /** A parallel edge in the simple graph (the pair was already connected). */
  duplicate: number;
  /** Nodes whose given x or y was missing (null or NaN). They are placed at
   * the centre of the other nodes, so the renderer does not reject them. */
  missingCoords?: number;
}

/**
 * Edge width range in px for weighted edges (|weight| is mapped onto it).
 * Sigma draws no edge thinner than its `minEdgeThickness` of 1.7 px, so the
 * range starts there; a lower start would draw the weakest edges alike.
 */
export const EDGE_WIDTH: readonly [number, number] = [1.7, 6];

/**
 * Map each |weight| linearly onto `range`, over the smallest and largest
 * |weight| of the graph. Missing weights (NaN) get the low end; when every
 * weight is the same, every edge gets the middle.
 */
export function edgeWidths(
  weights: readonly number[],
  range: readonly [number, number] = EDGE_WIDTH,
): number[] {
  let lo = Infinity;
  let hi = -Infinity;
  for (const w of weights) {
    const a = Math.abs(w);
    if (!Number.isFinite(a)) continue;
    if (a < lo) lo = a;
    if (a > hi) hi = a;
  }
  const [r0, r1] = range;
  return weights.map((w) => {
    const a = Math.abs(w);
    if (!Number.isFinite(a)) return r0;
    if (hi <= lo) return (r0 + r1) / 2;
    return r0 + ((a - lo) / (hi - lo)) * (r1 - r0);
  });
}

/** Read edges from a {@link PlotomicsData} in whichever form was supplied. */
export function extractEdges(data: PlotomicsData): EdgeSpec[] {
  const cols = data.columns;
  const src = cols.source as string[] | undefined;
  const tgt = cols.target as string[] | undefined;
  if (src && tgt) {
    const w = cols.weight as ArrayLike<number> | undefined;
    const c = cols.color as string[] | undefined;
    const n = Math.min(src.length, tgt.length);
    const out: EdgeSpec[] = new Array(n);
    for (let i = 0; i < n; i += 1) {
      out[i] = {
        source: String(src[i]),
        target: String(tgt[i]),
        // null (R's JSON for NA) is a missing weight, not 0.
        ...(w ? { weight: w[i] == null ? Number.NaN : Number(w[i]) } : {}),
        // A missing colour (null, NaN or "") takes the default edge colour.
        ...(c && !missingGroup(c[i]) ? { color: String(c[i]) } : {}),
      };
    }
    return out;
  }
  const pairs = data.meta?.edges as unknown;
  if (Array.isArray(pairs)) {
    return (pairs as [unknown, unknown][])
      .filter((p) => Array.isArray(p) && p.length >= 2)
      .map((p) => ({ source: String(p[0]), target: String(p[1]) }));
  }
  return [];
}

/** Whether a node group or an edge colour is missing: null, NaN or "". */
export function missingGroup(v: unknown): boolean {
  return v == null || v === "" || (typeof v === "number" && Number.isNaN(v));
}

/**
 * The node groups in the order they take their colours and their legend
 * rows: the given `levels` first, in their order (R sends a factor's
 * levels, Python a Categorical's categories), then the groups outside them
 * in the order the nodes have them. Each group comes once, as text; a
 * missing group (null, NaN or "") is not a group.
 */
export function groupOrder(
  groups: ArrayLike<unknown> | undefined,
  levels?: ArrayLike<unknown> | null,
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const col of [levels, groups]) {
    if (!col) continue;
    for (let i = 0; i < col.length; i += 1) {
      const v = col[i];
      if (missingGroup(v)) continue;
      const key = String(v);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(key);
    }
  }
  return out;
}

/**
 * Build a color-resolver for node groups from a palette. Nodes with no group
 * fall back to `defaultColor`. Colors are stable per group key. The groups
 * in `order` take the palette colours by their place in it; any other group
 * takes the next colour when first asked for.
 */
export function groupColorResolver(
  palette: string[],
  defaultColor: string,
  order: readonly string[] = [],
): (group: string | undefined) => string {
  const scale = categoricalScale(palette);
  for (const group of order) scale(group);
  return (group) =>
    group == null || group === "" ? defaultColor : scale(group);
}

/** A legend entry: a node group and the colour its nodes take. */
export interface GroupLegendEntry {
  label: string;
  color: string;
  /** The entry for nodes with no group. */
  missing?: boolean;
}

/**
 * The node groups of a built graph, in the order they took their colours,
 * each with the colour of its nodes. Given `levels` come first, in their
 * order, also a level no node has, as a factor's unused levels stay in a
 * ggplot2 legend with `drop = FALSE`; such a level takes its colour from
 * `colorFor`, and is left out without it. When some nodes have a group and
 * some do not, an "NA" entry in `defaultColor` comes last. Empty when no
 * node has a group and no level is given.
 */
export function groupLegend(
  graph: graphology.default,
  defaultColor: string,
  levels: readonly string[] = [],
  colorFor?: (group: string) => string,
): GroupLegendEntry[] {
  const seen = new Map<string, string>();
  if (colorFor) {
    for (const level of levels) {
      if (!missingGroup(level) && !seen.has(level)) {
        seen.set(level, colorFor(level));
      }
    }
  }
  let ungrouped = false;
  graph.forEachNode((_, attrs) => {
    const group = attrs.group as string | undefined;
    if (group === undefined || group === "") {
      ungrouped = true;
      return;
    }
    if (!seen.has(group)) seen.set(group, attrs.color as string);
  });
  if (seen.size === 0) return [];
  const out: GroupLegendEntry[] = [...seen].map(([label, color]) => ({
    label,
    color,
  }));
  if (ungrouped) out.push({ label: "NA", color: defaultColor, missing: true });
  return out;
}

/** Whether ForceAtlas2 should run: only in `"forceatlas2"` mode and only when
 * both x and y coordinate columns are absent (partial coords are ignored). */
export function needsLayout(
  data: PlotomicsData,
  layout: NetworkLayout,
): boolean {
  if (layout === "precomputed") return false;
  const { x, y } = data.columns;
  return !(x && y && x.length > 0);
}

/**
 * Construct a graphology graph from a dataset. Numeric attributes (x, y, size,
 * weight) come from numeric columns; labels/groups/color from meta. Edges whose
 * endpoints are unknown nodes are skipped rather than throwing, since real
 * interaction tables often reference filtered-out nodes.
 *
 * `colorFor` maps a group key to a hex color. When `x`/`y` are present they are
 * assigned; otherwise nodes are seeded on a ring for a caller-run layout.
 *
 * Returns the graph plus an {@link EdgeDrops} tally of the edges that were left
 * out (unknown endpoint, self-loop, or a parallel edge in the simple graph).
 * When `directed` is true the graph is built directed, so `A -> B` and `B -> A`
 * are kept as distinct edges and drawn with arrowheads by the renderer.
 */
export function buildGraph(
  data: PlotomicsData,
  opts: {
    defaultNodeColor: string;
    defaultEdgeColor: string;
    defaultNodeSize: number;
    colorFor: (group: string | undefined) => string;
    /**
     * The colour of the node in row `row` of the data when its colour does
     * not come from its group: from the `nodeColor` column or the `value`
     * column. Undefined takes the colour of the group.
     */
    nodeColorAt?: (row: number) => string | undefined;
    /** Ids of the nodes whose labels always show. */
    forcedLabels?: ReadonlySet<string>;
    directed?: boolean;
    /**
     * Reads a colour of the `color` column for the renderer. The colour as
     * given is kept on the edge as `rawColor`, to be read again later.
     */
    readEdgeColor?: (color: string) => string;
  },
): { graph: graphology.default; dropped: EdgeDrops } {
  const graph = new Graph({
    multi: false,
    type: opts.directed ? "directed" : "undirected",
  });
  const cols = data.columns;
  const ids = (cols.id as string[] | undefined) ?? [];
  const meta = data.meta ?? {};
  const labels = meta.nodeLabels as string[] | undefined;
  const groups = meta.nodeGroup as string[] | undefined;
  const x = cols.x as ArrayLike<number> | undefined;
  const y = cols.y as ArrayLike<number> | undefined;
  const size = cols.size as ArrayLike<number> | undefined;
  const value = cols.value as ArrayLike<number> | undefined;
  const hasCoords = !!(x && y);

  // A missing value is null (R's JSON for NA) or NaN; it never becomes 0.
  const num = (col: ArrayLike<number>, i: number) => {
    const v = col[i] as number | null | undefined;
    return v == null ? Number.NaN : Number(v);
  };
  const missingText = (v: unknown) =>
    v == null || (typeof v === "number" && Number.isNaN(v));

  const n = ids.length;
  const noCoords: string[] = [];
  let sumX = 0;
  let sumY = 0;
  let placed = 0;
  for (let i = 0; i < n; i += 1) {
    const id = String(ids[i]);
    if (graph.hasNode(id)) continue;
    // A node with no group takes the default color, not a "null" category.
    const rawGroup = groups?.[i];
    const group = missingText(rawGroup) ? undefined : String(rawGroup);
    const rawLabel = labels?.[i];
    let nx = 0;
    let ny = 0;
    if (hasCoords) {
      nx = num(x as ArrayLike<number>, i);
      ny = num(y as ArrayLike<number>, i);
      if (Number.isFinite(nx) && Number.isFinite(ny)) {
        sumX += nx;
        sumY += ny;
        placed += 1;
      } else {
        noCoords.push(id);
      }
    }
    const nodeSize = size ? num(size, i) : Number.NaN;
    graph.addNode(id, {
      x: nx,
      y: ny,
      size: Number.isFinite(nodeSize) ? nodeSize : opts.defaultNodeSize,
      label: missingText(rawLabel) ? id : String(rawLabel),
      color: opts.nodeColorAt?.(i) ?? opts.colorFor(group),
      // The row of the node in the data, for its colour and its link key.
      row: i,
      ...(group !== undefined ? { group } : {}),
      // A missing value stays NaN, which the tooltip shows as NA.
      ...(value ? { value: num(value, i) } : {}),
      // Sigma draws the label of such a node at any zoom and size.
      ...(opts.forcedLabels?.has(id) ? { forceLabel: true } : {}),
    });
  }
  // The renderer rejects a node without numeric coordinates, so put those
  // at the centre of the placed nodes.
  for (const id of noCoords) {
    graph.setNodeAttribute(id, "x", placed ? sumX / placed : 0);
    graph.setNodeAttribute(id, "y", placed ? sumY / placed : 0);
  }

  const dropped: EdgeDrops = {
    missingEndpoint: 0,
    selfLoop: 0,
    duplicate: 0,
    missingCoords: noCoords.length,
  };
  const weighted: { edge: string; weight: number }[] = [];
  for (const e of extractEdges(data)) {
    if (!graph.hasNode(e.source) || !graph.hasNode(e.target)) {
      dropped.missingEndpoint += 1;
      continue;
    }
    if (e.source === e.target) {
      dropped.selfLoop += 1;
      continue;
    }
    if (graph.hasEdge(e.source, e.target)) {
      dropped.duplicate += 1;
      continue;
    }
    const read = opts.readEdgeColor;
    const edge = graph.addEdge(e.source, e.target, {
      color:
        e.color === undefined
          ? opts.defaultEdgeColor
          : read
            ? read(e.color)
            : e.color,
      ...(e.color !== undefined && read ? { rawColor: e.color } : {}),
      // ForceAtlas2 reads `weight` as attraction, and a negative attraction
      // makes it diverge, so the layout gets |weight|. The signed value is kept
      // as `rawWeight`; a missing weight (NaN) falls back to the default of 1.
      ...(e.weight !== undefined && Number.isFinite(e.weight)
        ? { weight: Math.abs(e.weight), rawWeight: e.weight }
        : {}),
    });
    if (e.weight !== undefined) weighted.push({ edge, weight: e.weight });
  }
  // Edge width follows |weight| over the graph's own range, so 0-1 scores and
  // 400-999 STRING scores both give visible, bounded widths.
  const widths = edgeWidths(weighted.map((w) => w.weight));
  weighted.forEach((w, k) => {
    graph.setEdgeAttribute(w.edge, "size", widths[k] as number);
  });

  // Seed a deterministic ring when coordinates are absent so ForceAtlas2 has a
  // non-degenerate starting configuration (it stalls if every node is at 0,0).
  if (!hasCoords && graph.order > 0) {
    let i = 0;
    const step = (2 * Math.PI) / graph.order;
    graph.forEachNode((node) => {
      graph.setNodeAttribute(node, "x", Math.cos(i * step));
      graph.setNodeAttribute(node, "y", Math.sin(i * step));
      i += 1;
    });
  }

  return { graph, dropped };
}

/**
 * The numbers of the `value` column of the nodes, a missing value (null,
 * as R sends NA) as NaN; null when the data has no such column.
 */
export function nodeValues(data: PlotomicsData): Float64Array | null {
  const v = data.columns.value as ArrayLike<unknown> | undefined;
  if (!v) return null;
  const out = new Float64Array(v.length);
  for (let i = 0; i < v.length; i += 1) {
    const x = v[i];
    out[i] = x == null || x === "" ? Number.NaN : Number(x);
  }
  return out;
}

/**
 * The colour of each value on a colour scale: `color` takes a share from
 * 0 (the low end of `domain`) to 1 (the high end); a value outside the
 * domain takes the colour of its end, and a missing value (NaN) takes
 * `missing`.
 */
export function valueColours(
  values: ArrayLike<number>,
  domain: readonly [number, number],
  color: (t: number) => string,
  missing: string,
): string[] {
  const [lo, hi] = domain;
  const span = hi - lo;
  const out: string[] = new Array(values.length);
  for (let i = 0; i < values.length; i += 1) {
    const v = values[i] as number;
    if (!Number.isFinite(v)) {
      out[i] = missing;
      continue;
    }
    const t = span > 0 ? (v - lo) / span : 0.5;
    out[i] = color(Math.min(1, Math.max(0, t)));
  }
  return out;
}

/** Whether two columns hold the same values, NaN matching NaN. */
function sameValues(p: unknown, q: unknown): boolean {
  if (p === q) return true;
  const a = p as ArrayLike<unknown> | undefined;
  const b = q as ArrayLike<unknown> | undefined;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    const x = a[i];
    const y = b[i];
    if (x !== y && !(Number.isNaN(x) && Number.isNaN(y))) return false;
  }
  return true;
}

/**
 * Whether two datasets place the nodes alike: the same node ids, given
 * coordinates and edges, weights included, so a graph built from one can
 * keep the layout of the other. Labels, groups, sizes and colours may
 * differ.
 */
export function sameLayoutData(a: PlotomicsData, b: PlotomicsData): boolean {
  for (const name of ["id", "x", "y", "source", "target", "weight"]) {
    if (!sameValues(a.columns[name], b.columns[name])) return false;
  }
  return (
    JSON.stringify(a.meta?.edges ?? null) ===
    JSON.stringify(b.meta?.edges ?? null)
  );
}

/** The options that decide where the nodes of a network go. */
export interface LayoutOptions {
  layout: NetworkLayout;
  iterations: number;
  directed: boolean;
}

/**
 * Whether going from options `prev` to `next` moves the nodes of `data`,
 * so the graph has to be laid out again: a new `directed`, which changes
 * the edges, a `layout` that turns ForceAtlas2 on or off for the data, or
 * new `iterations` while it runs.
 */
export function layoutChanged(
  data: PlotomicsData,
  prev: LayoutOptions,
  next: LayoutOptions,
): boolean {
  if (!!prev.directed !== !!next.directed) return true;
  const ran = needsLayout(data, prev.layout);
  const runs = needsLayout(data, next.layout);
  if (ran !== runs) return true;
  return runs && prev.iterations !== next.iterations;
}

/** Give each node of `to` the x and y of the node of `from` with its id. */
export function copyPositions(
  from: graphology.default,
  to: graphology.default,
): void {
  to.forEachNode((node) => {
    if (!from.hasNode(node)) return;
    to.setNodeAttribute(node, "x", from.getNodeAttribute(node, "x"));
    to.setNodeAttribute(node, "y", from.getNodeAttribute(node, "y"));
  });
}

/** Run a bounded ForceAtlas2 layout in place. No-op for empty/edgeless graphs.
 * Iterations are clamped to a sane range. Mutates node x/y. */
export function runForceAtlas2(
  graph: graphology.default,
  iterations: number,
): void {
  if (graph.order < 2 || graph.size === 0) return;
  const iters = Math.max(1, Math.min(Math.round(iterations), 2000));
  const settings = forceAtlas2.inferSettings(graph);
  forceAtlas2.assign(graph, { iterations: iters, settings });
}

/** A box on the canvas, in CSS pixels. */
export interface LabelBox {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** A node label that {@link clearLabels} may draw. */
export interface LabelCandidate {
  /** The box the letters of the label fill. */
  box: LabelBox;
  /** The size of the node on screen. */
  size: number;
  /** Whether the frame before drew the label. */
  shown?: boolean;
  /** The place of the node in its cell of sigma's label grid, 0 first. */
  rank?: number;
}

/** Least room between the letters of two node labels, in px. */
export const LABEL_GAP = 2;
/**
 * How far, in px, the letters of two labels that were both on screen may
 * run into each other before one goes: less than a pixel, which does not
 * show as an overlap.
 */
const SHOWN_OVERLAP = 1;
/** Side of the cells that file label boxes for the overlap check, in px. */
const LABEL_CELL = 64;

/**
 * The node labels to draw in a frame, as indices into `labels`, so that
 * their letters do not run into each other. Each box holds the letters of
 * its label. A label is left out when its letters come within `gap` px of
 * the letters of a label already taken, so every label left out has a
 * drawn one next to it.
 *
 * The labels `shown` in the frame before go first, so a label on screen
 * keeps its place while it still fits, and does not blink out for a frame
 * as a zoom brings new labels in. Two of them go only when their letters
 * overlap by {@link SHOWN_OVERLAP} px or more, so a zoom that brings them a
 * hair closer for a frame does not make one blink. Of two such labels the
 * one with the lower `rank` stays: the place of its node in its cell of
 * sigma's label grid. As a zoom out thins the grid it keeps that label
 * longest, so the other one does not come back for a frame when the grid
 * drops the label that took its room. Then larger nodes go first, as
 * sigma ranks the labels of one grid cell, and labels of nodes of one size
 * go in the order given.
 *
 * The boxes in `taken`, such as the labels that always show, are there
 * before any label: a label whose letters come within `gap` px of one is
 * left out.
 */
export function clearLabels(
  labels: readonly LabelCandidate[],
  gap = LABEL_GAP,
  taken: readonly LabelBox[] = [],
): number[] {
  const at = (i: number) => labels[i] as LabelCandidate;
  const rank = (i: number) =>
    at(i).shown ? (at(i).rank ?? Number.POSITIVE_INFINITY) : 0;
  const order = labels
    .map((_, i) => i)
    .sort(
      (a, b) =>
        Number(!!at(b).shown) - Number(!!at(a).shown) ||
        rank(a) - rank(b) ||
        at(b).size - at(a).size ||
        a - b,
    );
  // The boxes taken so far, filed by cell, so a box is checked only
  // against the boxes near it.
  const cells = new Map<string, { box: LabelBox; shown: boolean }[]>();
  const cellKeys = (box: LabelBox) => {
    const x0 = Math.floor((box.left - gap) / LABEL_CELL);
    const x1 = Math.floor((box.right + gap) / LABEL_CELL);
    const y0 = Math.floor((box.top - gap) / LABEL_CELL);
    const y1 = Math.floor((box.bottom + gap) / LABEL_CELL);
    const keys: string[] = [];
    for (let cx = x0; cx <= x1; cx += 1) {
      for (let cy = y0; cy <= y1; cy += 1) keys.push(`${cx},${cy}`);
    }
    return keys;
  };
  for (const box of taken) {
    for (const key of cellKeys(box)) {
      const cell = cells.get(key);
      if (cell) cell.push({ box, shown: false });
      else cells.set(key, [{ box, shown: false }]);
    }
  }
  const kept: number[] = [];
  for (const i of order) {
    const { box } = at(i);
    const shown = !!at(i).shown;
    const keys = cellKeys(box);
    const near = keys.some((key) =>
      (cells.get(key) ?? []).some((o) => {
        const g = shown && o.shown ? -SHOWN_OVERLAP : gap;
        return (
          box.left < o.box.right + g &&
          o.box.left < box.right + g &&
          box.top < o.box.bottom + g &&
          o.box.top < box.bottom + g
        );
      }),
    );
    if (near) continue;
    for (const key of keys) {
      const cell = cells.get(key);
      if (cell) cell.push({ box, shown });
      else cells.set(key, [{ box, shown }]);
    }
    kept.push(i);
  }
  return kept;
}

// ---------------------------------------------------------------------------
// The size of the nodes, and its key
// ---------------------------------------------------------------------------

/**
 * The key of the node sizes: the values it names, the radius of each in px
 * at the view of the whole graph, and its title. The R and Python wrappers
 * make it with the radii of the nodes (see {@link nodeSizeScale}).
 */
export interface NetworkSizeKey {
  title: string | null;
  values: number[];
  radii: number[];
}

/**
 * Round values for a key: `count` or so values of a step of 1, 2 or 5
 * times a power of ten, from `lo` to `hi`, as R and Python find them. One
 * value, `lo`, when `hi` is not above it.
 */
export function sizeBreaks(lo: number, hi: number, count = 4): number[] {
  if (!(hi > lo)) return [lo];
  const raw = (hi - lo) / count;
  const power = 10 ** Math.floor(Math.log10(raw));
  const e = raw / power;
  const step =
    power *
    (e >= Math.sqrt(50)
      ? 10
      : e >= Math.sqrt(10)
        ? 5
        : e >= Math.sqrt(2)
          ? 2
          : 1);
  const first = Math.ceil(lo / step - 1e-9);
  const last = Math.floor(hi / step + 1e-9);
  const out: number[] = [];
  for (let k = first; k <= last; k += 1) {
    out.push(Number((k * step).toPrecision(12)));
  }
  return out;
}

/**
 * A radius for each value, on an area scale: the area of a node grows
 * linearly with its value, from a radius of `range[0]` px at the lowest
 * value to `range[1]` at the highest. All values alike take the radius of
 * the middle area, and a missing or infinite value takes NaN, which the
 * network draws at `defaultNodeSize`. With the radii comes the key: about
 * four round values between the lowest and the highest, at a step of 1, 2
 * or 5 times a power of ten, and their radii. R and Python map a `size_by`
 * column the same way.
 */
export function nodeSizeScale(
  values: ArrayLike<number>,
  range: readonly [number, number],
  title: string | null = null,
): { radii: Float64Array; key: NetworkSizeKey } {
  const [r0, r1] = range;
  let lo = Number.POSITIVE_INFINITY;
  let hi = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < values.length; i += 1) {
    const v = values[i] as number;
    if (!Number.isFinite(v)) continue;
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  const radii = new Float64Array(values.length).fill(Number.NaN);
  if (!(lo <= hi)) return { radii, key: { title, values: [], radii: [] } };
  const radius = (v: number) =>
    hi > lo
      ? Math.sqrt(r0 * r0 + ((r1 * r1 - r0 * r0) * (v - lo)) / (hi - lo))
      : Math.sqrt((r0 * r0 + r1 * r1) / 2);
  for (let i = 0; i < values.length; i += 1) {
    const v = values[i] as number;
    if (Number.isFinite(v)) radii[i] = radius(v);
  }
  const breaks = sizeBreaks(lo, hi);
  return { radii, key: { title, values: breaks, radii: breaks.map(radius) } };
}

/**
 * The entries of a size key that can be drawn, each a finite value with a
 * radius above 0, and its title; null for none.
 */
export function sizeKeyEntries(
  key: unknown,
): { title: string | null; entries: { value: number; r: number }[] } | null {
  if (!key || typeof key !== "object") return null;
  const k = key as Partial<NetworkSizeKey>;
  const values = Array.isArray(k.values) ? k.values : [];
  const radii = Array.isArray(k.radii) ? k.radii : [];
  const entries: { value: number; r: number }[] = [];
  for (let i = 0; i < Math.min(values.length, radii.length); i += 1) {
    const value = values[i];
    const r = radii[i];
    if (
      typeof value === "number" &&
      Number.isFinite(value) &&
      typeof r === "number" &&
      Number.isFinite(r) &&
      r > 0
    ) {
      entries.push({ value, r });
    }
  }
  if (!entries.length) return null;
  const title = typeof k.title === "string" && k.title ? k.title : null;
  return { title, entries };
}

/** A text of the size key, at its baseline, in px from the key's corner. */
export interface SizeKeyText {
  text: string;
  x: number;
  y: number;
  /** The width of the text, in px. */
  width: number;
}

/** The size key laid out: its title and a circle with a label per value. */
export interface SizeKeyBox {
  width: number;
  height: number;
  title: SizeKeyText | null;
  dots: { cx: number; cy: number; r: number; label: SizeKeyText }[];
}

/** How the size key measures and fits its text. */
export interface SizeKeyMeasure {
  /** Text size, in px. */
  size: number;
  /** The width of `text`, in px, at `weight` ("" or "600"). */
  width(text: string, weight: string): number;
  /** `text` cut with an ellipsis to fit `maxWidth` px, or "" for no room. */
  fit(text: string, maxWidth: number, weight: string): string;
  /** A value as the key writes it. */
  format(value: number): string;
}

/** Height of a line of text, for a text size, in px. */
const lineHeight = (size: number) =>
  Math.ceil(1.08 * size) + Math.ceil(0.26 * size);
/** Gap between a circle and its label, in px. */
const KEY_LABEL_GAP = 6;
/** Gap between two rows of the key, or two entries on a line, in px. */
const KEY_ROW_GAP = 4;
const KEY_ENTRY_GAP = 12;

/**
 * Lay the size key out in `maxWidth` x `maxHeight` px. Upright, the title
 * goes on its own line and each value under it on a row as tall as its
 * circle, the circles centred on one line; flat, for a legend above or
 * under the graph, the title and a colon go first on one line and the
 * values after it. A value with no room is left out, and a key with no
 * room for one value is empty: 0 x 0.
 */
export function layoutSizeKey(
  key: { title: string | null; entries: { value: number; r: number }[] },
  flat: boolean,
  maxWidth: number,
  maxHeight: number,
  text: SizeKeyMeasure,
): SizeKeyBox {
  const empty: SizeKeyBox = { width: 0, height: 0, title: null, dots: [] };
  const size = text.size;
  const line = lineHeight(size);
  const maxR = Math.max(...key.entries.map((e) => e.r));
  // The baseline of a line of text centred on y.
  const baseline = (y: number) => y + 0.35 * size;
  const out: SizeKeyBox = { width: 0, height: 0, title: null, dots: [] };
  if (flat) {
    const rowH = Math.max(2 * maxR, line);
    if (rowH > maxHeight) return empty;
    const cy = rowH / 2;
    let x = 0;
    if (key.title) {
      const t = text.fit(`${key.title}:`, maxWidth, "600");
      if (t) {
        const w = text.width(t, "600");
        out.title = { text: t, x: 0, y: baseline(cy), width: w };
        x = w + KEY_LABEL_GAP + 4;
      }
    }
    for (const e of key.entries) {
      const label = text.format(e.value);
      const lw = text.width(label, "");
      const w = 2 * e.r + KEY_LABEL_GAP + lw;
      if (x + w > maxWidth) break;
      out.dots.push({
        cx: x + e.r,
        cy,
        r: e.r,
        label: {
          text: label,
          x: x + 2 * e.r + KEY_LABEL_GAP,
          y: baseline(cy),
          width: lw,
        },
      });
      out.width = x + w;
      x += w + KEY_ENTRY_GAP;
    }
    out.height = rowH;
    return out.dots.length ? out : empty;
  }
  let y = 0;
  if (key.title) {
    const t = text.fit(key.title, maxWidth, "600");
    if (t && line <= maxHeight) {
      const w = text.width(t, "600");
      out.title = { text: t, x: 0, y: Math.ceil(1.08 * size), width: w };
      out.width = w;
      y = line + KEY_ROW_GAP;
    }
  }
  const labelX = 2 * maxR + KEY_LABEL_GAP;
  for (const e of key.entries) {
    const rowH = Math.max(2 * e.r, line);
    if (y + rowH > maxHeight) break;
    const label = text.fit(text.format(e.value), maxWidth - labelX, "");
    if (!label) break;
    const cy = y + rowH / 2;
    const lw = text.width(label, "");
    out.dots.push({
      cx: maxR,
      cy,
      r: e.r,
      label: { text: label, x: labelX, y: baseline(cy), width: lw },
    });
    out.width = Math.max(out.width, labelX + lw);
    out.height = y + rowH;
    y += rowH + KEY_ROW_GAP;
  }
  return out.dots.length ? out : empty;
}
