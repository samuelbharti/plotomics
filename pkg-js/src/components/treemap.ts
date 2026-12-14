/**
 * Gene and pathway treemap: the hierarchical composition of gene sets and
 * pathways.
 *
 * d3.stratify turns a flat edge list ({ id, parent, value }) into a hierarchy,
 * and d3.treemap lays it out. Tiles are rasterized onto a canvas, never one DOM
 * node per tile, so thousands of leaves stay smooth. An SVG overlay carries
 * only the vector layer, which has few elements: labels for the tiles above a
 * minimum side, group names, and a breadcrumb. Every group is set off by a
 * gap, and named in a header strip when it has room, on two lines when its
 * name is too long for one. A tile label too long to lie flat in its tile
 * stands upright when the tile is tall enough for it. Colored by parent, a
 * group right under the root has its header strip in its palette colour,
 * and the groups and tiles inside take lighter tints of it, a step lighter
 * each level down, with 1 px borders in the background colour. Every label
 * is dark or white, whichever reads on its tile. A tooltip tracks the
 * pointer and gives a tile's value with its share of its parent and of the
 * total. Click a tile to zoom one level down, and click the breadcrumb to
 * zoom back out. A zoom moves over about 200 ms (see animate): the group
 * grows to fill the plot as its tiles fade in, or shrinks back into its
 * place, and the labels come back when it ends. Under reduced motion the
 * zoom jumps to its end.
 *
 * Rows with no parent are the top of the tree: one such row is the root, and
 * several become the top-level groups under a root named by `rootLabel`. A
 * tree the plot cannot draw (a parent that is not among the ids, a repeated
 * id, a cycle in the parent chain) is named in a console error and in the
 * plot.
 *
 * The file follows the Volcano reference: exported pure helpers (unit-tested
 * without a GPU or DOM) plus a factory that returns a PlotomicsInstance.
 */
import {
  type PlotomicsData,
  type PlotomicsFactory,
  type PlotomicsInstance,
  type PlotomicsTheme,
  resolveTheme,
  textSizes,
  createTooltip,
  createPlotBox,
  type Tooltip,
  measure,
  releaseContainer,
  textWidth,
  dpr,
  serializeSVG,
  padSVG,
  compositePNG,
  categoricalScale,
  ramp,
  type RampName,
  type RGB,
  categoricalColors,
  defaultTheme,
  formatValue,
  rgbToHex,
  animate,
  prefersReducedMotion,
  type Transition,
} from "../core/index.js";
import { type TitleOptions, withTitles } from "../core/titles.js";
import { guardDestroy, uniqueId } from "../core/dom.js";
import {
  bytesToColour,
  colourBytes,
  hideUnreadableColours,
  luminance,
  plainColour,
} from "../core/paint.js";
import {
  stratify,
  treemap,
  treemapSquarify,
  treemapBinary,
  type HierarchyNode,
  type HierarchyRectangularNode,
} from "d3-hierarchy";

export interface TreemapOptions extends TitleOptions {
  /** Tiling algorithm: squarified (golden-ratio rects) or balanced binary. */
  tile: "squarify" | "binary";
  /**
   * Padding between sibling tiles, in CSS pixels. It shows the background,
   * so the default of 1 draws a 1 px border between tiles. In a group whose
   * tiles are so small that these borders would cover more than a third of
   * it, the tiles are drawn edge to edge, so a group of thousands of tiles
   * shows its colour, not the background.
   */
  paddingInner: number;
  /**
   * Color the tiles by their top-level group ("parent") or by value through
   * a ramp ("value"). With "parent", the header strip of a group right under
   * the root takes the group's palette colour, and the groups and tiles
   * inside take tints of it, mixed toward the background a step further
   * each level down, so the levels read as layers.
   */
  colorBy: "parent" | "value";
  /** Sequential or diverging ramp used when `colorBy` is "value". */
  colormap: RampName;
  /**
   * Smallest tile side (px) that gets a label, at the default text size. It
   * grows in step with `theme.fontSize`.
   */
  labelMinSize: number;
  /**
   * Name of the root that holds the rows with no parent when there are
   * several of them. A tree with one such row keeps it as its root, with its
   * own name.
   */
  rootLabel: string;
  theme: Partial<PlotomicsTheme>;
}

export const defaultTreemapOptions: TreemapOptions = {
  tile: "squarify",
  paddingInner: 1,
  colorBy: "parent",
  colormap: "viridis",
  labelMinSize: 32,
  rootLabel: "All",
  theme: {},
};

const SVG_NS = "http://www.w3.org/2000/svg";
/** The border around a group. */
const GROUP_PAD = 2;
/**
 * The largest share of a group that the gaps between its tiles may cover.
 * Past it the tiles are drawn edge to edge (see gapShare).
 */
const MAX_GAP_SHARE = 1 / 3;
/** The id of the root added over several rows with no parent. */
const IMPLICIT_ROOT = "\u0000root";
/** The label size of the default theme, which `labelMinSize` is set for. */
const DEFAULT_LABEL = textSizes(defaultTheme).label;

// ---------------------------------------------------------------------------
// Pure helpers (unit-tested without a GPU; see test/treemap.test.ts)
// ---------------------------------------------------------------------------

/** One row of the flat edge list backing the hierarchy. */
export interface TreeRow {
  id: string;
  parent: string;
  value: number;
  label: string;
  /**
   * The place of the row in the data, from 0; -1 for a root the plot adds.
   * The top-level groups take the palette in this order.
   */
  index?: number;
}

/**
 * Zip the id/parent/value columns (+ optional meta.labels) into rows. Blank,
 * `"NA"` or missing parents mark the root. Values are coerced to non-negative
 * numbers so a stray NaN can never poison the layout's `sum`. With no `value`
 * column, every leaf weighs 1, so the tiles show leaf counts.
 */
export function buildRows(data: PlotomicsData): TreeRow[] {
  const cols = data.columns;
  const id = cols.id as string[] | undefined;
  const parent = cols.parent as string[] | undefined;
  const value = cols.value as ArrayLike<number> | undefined;
  if (!id || !parent) return [];
  const labels = (data.meta?.labels as string[] | undefined) ?? undefined;
  const n = id.length;
  const rows: TreeRow[] = new Array(n);
  for (let i = 0; i < n; i += 1) {
    const rawParent = parent[i];
    const p = rawParent == null || rawParent === "NA" ? "" : String(rawParent);
    const raw = value ? value[i] : 1;
    const v = raw == null ? 0 : Number(raw);
    rows[i] = {
      id: String(id[i]),
      parent: p,
      value: Number.isFinite(v) && v > 0 ? v : 0,
      label: labels?.[i] != null ? String(labels[i]) : String(id[i]),
      index: i,
    };
  }
  return rows;
}

/**
 * The number of leaves (rows that are no row's parent) whose value is below
 * 0. They draw no tile.
 */
export function negativeLeaves(data: PlotomicsData): number {
  const id = data.columns.id as string[] | undefined;
  const parent = data.columns.parent as string[] | undefined;
  const value = data.columns.value as ArrayLike<number> | undefined;
  if (!id || !parent || !value) return 0;
  const parents = new Set(parent.map((p) => String(p)));
  let n = 0;
  for (let i = 0; i < id.length; i += 1) {
    if ((value[i] as number) < 0 && !parents.has(String(id[i]))) n += 1;
  }
  return n;
}

/**
 * What keeps the rows from forming a tree, in words, or null when they form
 * one: a repeated id, a parent that is not among the ids, or a cycle in the
 * parent chain. Several rows with no parent are a tree: they go under one
 * root (see {@link buildHierarchy}).
 */
export function treeProblem(rows: TreeRow[]): string | null {
  const parentOf = new Map<string, string>();
  for (const r of rows) {
    if (parentOf.has(r.id)) return `the id '${r.id}' is used twice`;
    parentOf.set(r.id, r.parent);
  }
  for (const r of rows) {
    if (r.parent !== "" && !parentOf.has(r.parent)) {
      return `the parent '${r.parent}' of '${r.id}' is not among the ids`;
    }
  }
  // Each chain is walked once: a node that reaches a root is marked done.
  const done = new Set<string>();
  for (const r of rows) {
    const path = new Set<string>();
    let cur = r.id;
    while (cur !== "" && !done.has(cur)) {
      if (path.has(cur)) return `the parent chain has a cycle at '${cur}'`;
      path.add(cur);
      cur = parentOf.get(cur) ?? "";
    }
    for (const p of path) done.add(p);
  }
  return null;
}

/**
 * Stratify rows into a hierarchy and compute node values. A node's value is
 * the sum of its leaves; the value given on an internal node is ignored, so
 * the leaves always fill their parent. Several rows with no parent go under
 * one root named `rootLabel`. Throws on the other stratify errors (missing
 * parent, cycle; see {@link treeProblem}), which is preferable to silently
 * mislaying data.
 */
export function buildHierarchy(
  rows: TreeRow[],
  rootLabel = "All",
): HierarchyNode<TreeRow> {
  const tops = rows.filter((r) => r.parent === "");
  if (tops.length > 1) {
    const ids = new Set(rows.map((r) => r.id));
    let top = IMPLICIT_ROOT;
    while (ids.has(top)) top += "\u0000";
    rows = [
      { id: top, parent: "", value: 0, label: rootLabel, index: -1 },
      ...rows.map((r) => (r.parent === "" ? { ...r, parent: top } : r)),
    ];
  }
  const internal = new Set<string>();
  for (const r of rows) if (r.parent !== "") internal.add(r.parent);
  const root = stratify<TreeRow>()
    .id((d) => d.id)
    .parentId((d) => (d.parent === "" ? undefined : d.parent))(rows);
  // d3's sum() adds each node's own value to its children's, so internal
  // nodes contribute 0.
  root
    .sum((d) => (internal.has(d.id) ? 0 : d.value))
    .sort((a, b) => (b.value ?? 0) - (a.value ?? 0));
  return root;
}

/**
 * The top-level group of every node: the id of its ancestor just below the
 * root (a top-level node maps to itself). Computed once on the full tree, so
 * colors and group names stay the same after drilling in.
 */
export function topLevelIds(root: HierarchyNode<TreeRow>): Map<string, string> {
  const out = new Map<string, string>();
  for (const top of root.children ?? []) {
    top.each((n) => out.set(n.data.id, top.data.id));
  }
  out.set(root.data.id, root.data.id);
  return out;
}

/**
 * The key used to color a leaf: the id of its top-level ancestor (the child of
 * the root), so every gene under the same pathway shares a hue. Falls back to
 * the node's own id when it *is* a top-level node.
 */
export function topAncestorId(node: HierarchyNode<TreeRow>): string {
  const chain = node.ancestors(); // [node, ..., root]
  if (chain.length <= 1) return node.data.id; // node is the root
  // ancestors()[len-1] is root; the entry before it is the top-level ancestor.
  return chain[chain.length - 2]!.data.id;
}

/**
 * A share of a whole as a percentage: one decimal from 0.1% up, two
 * significant digits below, "0%" for none, and "NA" when the whole is not
 * above 0.
 */
export function formatShare(part: number, whole: number): string {
  if (!(whole > 0) || !Number.isFinite(part)) return "NA";
  const p = (100 * part) / whole;
  if (p === 0) return "0%";
  return p >= 0.1 ? `${p.toFixed(1)}%` : `${Number(p.toPrecision(2))}%`;
}

/** Whether a rectangle is at least `min` px on both sides (label eligibility). */
export function tileFitsLabel(
  node: HierarchyRectangularNode<TreeRow>,
  min: number,
): boolean {
  return node.x1 - node.x0 >= min && node.y1 - node.y0 >= min;
}

/**
 * How far a colour moves toward the background, from 0 (the full group
 * colour) to 1 (the background), for a header strip or a leaf at `depth`
 * levels below the root in view. The header strip of a group right under
 * the root keeps the full colour, and each level down is 0.15 lighter, up
 * to 0.45. A leaf is lighter than any group around it: 0.4 right under the
 * root, then 0.1 more for each level, up to 0.7.
 */
export function tintAmount(depth: number, leaf: boolean): number {
  const d = Math.max(1, Number.isFinite(depth) ? depth : 1);
  return leaf ? Math.min(0.7, 0.3 + 0.1 * d) : Math.min(0.45, 0.15 * (d - 1));
}

/**
 * The share of a group's area that gaps of `gap` px between its tiles
 * cover. Each child takes a share of the `area` (px²) in proportion to
 * its value, and a gap takes about `gap` px off the width and the height
 * of a square tile of area a, so 2 · gap · √a of it. 0 when there is
 * no area, no value or no gap; more than 1 when the gaps would take the
 * whole group.
 */
export function gapShare(
  values: ArrayLike<number>,
  total: number,
  area: number,
  gap: number,
): number {
  if (!(area > 0) || !(total > 0) || !(gap > 0)) return 0;
  let sides = 0;
  for (let i = 0; i < values.length; i += 1) {
    const v = values[i] as number;
    if (v > 0) sides += Math.sqrt((v / total) * area);
  }
  return (2 * gap * sides) / area;
}

/** `colour` moved a share `t` of the way to `toward`, both as RGB bytes. */
export function mixBytes(
  colour: readonly number[],
  toward: readonly number[],
  t: number,
): RGB {
  const mix = (k: number) => {
    const c = colour[k] ?? 0;
    return Math.round(c + t * ((toward[k] ?? 0) - c));
  };
  return [mix(0), mix(1), mix(2)];
}

/** The contrast ratio of two colours given as RGB bytes (WCAG 2), 1 to 21. */
export function contrastRatio(
  a: readonly number[],
  b: readonly number[],
): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/**
 * The text that reads on a tile of colour `fill`: "dark", in the colour
 * `dark`, or "light", in white, whichever has more contrast with the tile.
 */
export function textOnTile(
  fill: readonly number[],
  dark: readonly number[],
): "dark" | "light" {
  return contrastRatio(fill, dark) >= contrastRatio(fill, [255, 255, 255])
    ? "dark"
    : "light";
}

/** min/max of the summed values across the leaves of a node (for the ramp). */
export function valueExtent(
  leaves: HierarchyRectangularNode<TreeRow>[],
): [number, number] {
  let min = Infinity;
  let max = -Infinity;
  for (const l of leaves) {
    const v = l.value ?? 0;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  if (!isFinite(min) || !isFinite(max)) return [0, 1];
  if (min === max) return [min, min + 1];
  return [min, max];
}

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

const createUntitled: PlotomicsFactory<TreemapOptions> = (el, initial) => {
  let opts: TreemapOptions = mergeOptions(
    defaultTreemapOptions,
    initial.options,
  );
  let theme = resolveTheme(opts.theme);
  let sizes = textSizes(theme);
  let data: PlotomicsData = initial.data ?? { columns: {} };

  let width = 0;
  let height = 0;

  // Full hierarchy (root) + the node we are currently zoomed into.
  let root: HierarchyNode<TreeRow> | null = null;
  let focus: HierarchyNode<TreeRow> | null = null;
  // Laid-out leaves of the current focus, in draw order.
  let layoutLeaves: HierarchyRectangularNode<TreeRow>[] = [];
  // Laid-out groups of the current focus: every node under it that has
  // children, each before the groups inside it.
  let layoutGroups: HierarchyRectangularNode<TreeRow>[] = [];
  // Why the data draws no tree, or null.
  let problem: string | null = null;
  // The data whose problem or leaves below 0 were named in the console.
  let warnedData: PlotomicsData | null = null;
  // Top-level group of every node, from the full tree, so colors keep their
  // meaning after drilling in.
  let topOf = new Map<string, string>();
  let paletteFor = categoricalScale(theme.categorical);
  const uid = uniqueId("plotomics-treemap");
  // Groups given a header strip in the last layout. The decision is made on
  // the unrounded rect, so it is recorded then and read when labelling.
  let headerIds = new Set<string>();
  // The lines of the name in each header strip of the last layout.
  let headerRows = new Map<string, string[]>();
  // The colour the tints move toward, and the fills of the last draw by
  // colour and tint. The tiles take a few fills between them, so each is
  // read once a draw, and the labels read the fill of their tile from it
  // to pick a text colour that reads.
  let tintBase: RGB = [255, 255, 255];
  let fills = new Map<string, Fill | null>();
  // The zoom on its way to a new focus, and copies of the tiles of the
  // view it leaves and of the view it opens; null when no zoom moves.
  let zoom: Transition | null = null;
  let fromTiles: HTMLCanvasElement | null = null;
  let toTiles: HTMLCanvasElement | null = null;

  /**
   * Assign palette colors to the top-level groups in the order of their rows
   * in the data, so a group keeps its colour whatever its size, and when
   * new data changes the sizes.
   */
  function assignPalette() {
    const tops = [...(root?.children ?? [])].sort(
      (a, b) => (a.data.index ?? 0) - (b.data.index ?? 0),
    );
    // A tree that is a lone root still colours that root.
    paletteFor = categoricalScale(
      categoricalColors(theme.categorical, Math.max(1, tops.length)),
    );
    for (const top of tops) paletteFor(top.data.id);
  }

  /** Breadcrumb strip reserved at the top of the container: 26 px at the
   * default text size. */
  const breadcrumbH = () => Math.round(sizes.axisTitle + 11);
  /** Header strip for a group's name: 18 px at the default text size. */
  const headerH = () => Math.round(sizes.label + 5);
  /**
   * The step to the second line of a header that takes two. The line box
   * of a text is up to 1.35 times its size, so two lines this far apart do
   * not overlap.
   */
  const headerLineH = () => Math.ceil(1.35 * sizes.label);

  /**
   * The name of group `d` in its header strip: one line when it fits, else
   * two, broken at a space, when the group is tall enough to give up a
   * second line. A line still too long is cut with an ellipsis when drawn.
   */
  function headerLinesOf(d: HierarchyRectangularNode<TreeRow>): string[] {
    const label = d.data.label || d.data.id;
    const room = d.x1 - d.x0 - 2 * GROUP_PAD - 8;
    // Measured as tileText measures the bold names.
    const w = (s: string) => textWidth(s, sizes.label, theme.fontFamily) * 1.1;
    if (w(label) <= room) return [label];
    if (d.y1 - d.y0 < 3 * headerH() + headerLineH()) return [label];
    const words = label.split(" ").filter((x) => x !== "");
    if (words.length < 2) return [label];
    let k = 1;
    while (k < words.length - 1 && w(words.slice(0, k + 1).join(" ")) <= room)
      k += 1;
    const first = words.slice(0, k).join(" ");
    if (w(first) > room) return [label];
    return [first, words.slice(k).join(" ")];
  }

  /** The height of the header strip of a group with `lines` of name. */
  const headerHeight = (lines: number) =>
    headerH() + Math.max(0, lines - 1) * headerLineH();

  /** Whether a group tile has room for its name in a header strip. */
  const hasHeader = (d: HierarchyRectangularNode<TreeRow>) =>
    d.depth >= 1 &&
    !!d.children &&
    d.y1 - d.y0 >= 3 * headerH() &&
    d.x1 - d.x0 >= 4 * sizes.label + 4;

  // DOM: canvas for the tiles, SVG overlay for labels + breadcrumb.
  el.style.position = el.style.position || "relative";
  const canvas = document.createElement("canvas");
  canvas.style.cssText = "position:absolute;display:block;cursor:pointer;";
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

  // SVG text in the current theme font.
  const text = (
    x: number,
    y: number,
    content: string,
    fill: string,
    anchor: string,
    size = sizes.label,
  ) => svgText(x, y, content, fill, anchor, size, theme.fontFamily);

  const plotTop = () => breadcrumbH();
  const plotW = () => Math.max(1, width);
  const plotH = () => Math.max(1, height - breadcrumbH());

  function layoutCanvas() {
    const ratio = dpr();
    canvas.style.left = "0px";
    canvas.style.top = `${plotTop()}px`;
    canvas.style.width = `${plotW()}px`;
    canvas.style.height = `${plotH()}px`;
    canvas.width = Math.round(plotW() * ratio);
    canvas.height = Math.round(plotH() * ratio);
    svg.setAttribute("width", String(width));
    svg.setAttribute("height", String(height));
  }

  function rebuild() {
    const rows = buildRows(data);
    problem = rows.length ? treeProblem(rows) : null;
    const below = negativeLeaves(data);
    if (warnedData !== data) {
      warnedData = data;
      if (problem) {
        console.error(`plotomics treemap: cannot draw the tree: ${problem}.`);
      } else if (below > 0) {
        console.warn(
          `plotomics treemap: ${below} leaf value(s) are below 0. ` +
            "A tile shows a share of its group, so these draw no tile.",
        );
      }
    }
    if (rows.length === 0 || problem) {
      root = null;
      focus = null;
      layoutLeaves = [];
      layoutGroups = [];
      render();
      return;
    }
    try {
      root = buildHierarchy(rows, opts.rootLabel);
    } catch {
      // Malformed hierarchy that treeProblem missed: render nothing, so no
      // error crosses the host boundary.
      root = null;
      focus = null;
      layoutLeaves = [];
      layoutGroups = [];
      render();
      return;
    }
    topOf = topLevelIds(root);
    assignPalette();
    // Preserve the current focus id across data/option updates when possible.
    const prevId = focus?.data.id;
    focus = (prevId && findNode(root, prevId)) || root;
    computeLayout();
    render();
  }

  function computeLayout() {
    if (!focus) {
      layoutLeaves = [];
      layoutGroups = [];
      return;
    }
    const tileFn = opts.tile === "binary" ? treemapBinary : treemapSquarify;
    const inner = Math.max(0, opts.paddingInner);
    // Lay out a *copy* of the focus subtree so drilling in re-fits the tiles to
    // the full plot area without mutating the shared root layout. Groups (the
    // nodes under the focus that have children, at every level) get a wider
    // border than the tiles inside them, and a header strip for their name
    // when there is room.
    const sub = focus.copy();
    const headers = new Set<string>();
    const rows = new Map<string, string[]>();
    const isGroup = (d: HierarchyNode<TreeRow>) => d.depth >= 1 && !!d.children;
    // The tiles of a group so crowded that the gaps would cover more than
    // a third of it go edge to edge (see gapShare). The group's rect is
    // laid out by then.
    const gapFor = (d: HierarchyNode<TreeRow>) => {
      if (inner === 0 || !d.children) return inner;
      const r = d as HierarchyRectangularNode<TreeRow>;
      const share = gapShare(
        d.children.map((c) => c.value ?? 0),
        d.value ?? 0,
        (r.x1 - r.x0) * (r.y1 - r.y0),
        inner,
      );
      return share > MAX_GAP_SHARE ? 0 : inner;
    };
    treemap<TreeRow>()
      .tile(tileFn)
      .size([plotW(), plotH()])
      .paddingInner(gapFor)
      .paddingOuter((d) => (isGroup(d) ? GROUP_PAD : 0))
      .paddingTop((d) => {
        if (!isGroup(d)) return 0;
        if (!hasHeader(d as HierarchyRectangularNode<TreeRow>))
          return GROUP_PAD;
        headers.add(d.data.id);
        const lines = headerLinesOf(d as HierarchyRectangularNode<TreeRow>);
        rows.set(d.data.id, lines);
        return GROUP_PAD + headerHeight(lines.length);
      })
      .round(true)(sub);
    headerIds = headers;
    headerRows = rows;
    const laid = sub as HierarchyRectangularNode<TreeRow>;
    layoutLeaves = laid.leaves();
    // Pre-order, so a group is drawn before the groups inside it.
    layoutGroups = laid.descendants().filter(isGroup);
  }

  function groupColor(id: string): string {
    return paletteFor(topOf.get(id) ?? id);
  }

  /** The ramp colour of a leaf for colorBy "value", as hex. */
  function valueColour(
    leaf: HierarchyRectangularNode<TreeRow>,
    ext: [number, number],
    fn: (t: number) => string,
  ): string {
    const v = leaf.value ?? 0;
    const t = ext[1] > ext[0] ? (v - ext[0]) / (ext[1] - ext[0]) : 0.5;
    return fn(t);
  }

  /** The group in view that holds a leaf: the focus child above it. */
  function viewGroupOf(
    leaf: HierarchyRectangularNode<TreeRow>,
  ): HierarchyRectangularNode<TreeRow> | null {
    const chain = leaf.ancestors(); // [leaf, ..., sub root]
    return chain.length > 2
      ? (chain[chain.length - 2] as HierarchyRectangularNode<TreeRow>)
      : null;
  }

  /**
   * The colour the tints move toward: the theme background, or, when it
   * paints nothing or shows the page through, white under a dark
   * foreground and black under a light one, as on a light or a dark page.
   */
  function readTintBase(): RGB {
    const bg = colourBytes(theme.background, el);
    if (bg && bg[3] === 255) return [bg[0], bg[1], bg[2]];
    const fg = colourBytes(theme.foreground, el);
    return fg && luminance(fg) >= 0.18 ? [0, 0, 0] : [255, 255, 255];
  }

  /**
   * `colour` moved a share `t` of the way to the tint base, as RGB bytes
   * and as the hex to paint it with, read once a draw: var() and
   * currentColor read inside the element, and a translucent colour laid
   * over the tint base. Null for a colour that paints nothing, whose tiles
   * are left out.
   */
  function fillOf(colour: string, t = 0): Fill | null {
    const key = `${t}|${colour}`;
    let fill = fills.get(key);
    if (fill === undefined) {
      const b = colourBytes(colour, el);
      if (b) {
        const full = mixBytes(tintBase, b, b[3] / 255);
        const rgb = t > 0 ? mixBytes(full, tintBase, t) : full;
        fill = { rgb, css: rgbToHex(rgb) };
      } else {
        fill = null;
      }
      fills.set(key, fill);
    }
    return fill;
  }

  /**
   * The fill of the header strip of group `g`. Colored by parent, the
   * group colour, full right under the root and a tint further down;
   * colored by value, the axis and the muted colours by turns, level by
   * level.
   */
  function headerFill(g: HierarchyRectangularNode<TreeRow>): Fill | null {
    if (opts.colorBy === "value") {
      const odd = g.depth % 2 === 1;
      return (
        fillOf(odd ? theme.axis : theme.muted) ??
        (odd ? null : fillOf(theme.axis))
      );
    }
    return fillOf(groupColor(g.data.id), tintAmount(g.depth, false));
  }

  /**
   * The fill of a tile colored by parent: a tint of its group colour, a
   * step lighter than the group around it.
   */
  function leafFill(leaf: HierarchyRectangularNode<TreeRow>): Fill | null {
    return fillOf(groupColor(leaf.data.id), tintAmount(leaf.depth, true));
  }

  // ---- canvas rendering (the data layer) ----
  function drawTiles() {
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const ratio = dpr();
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, plotW(), plotH());
    tintBase = readTintBase();
    fills = new Map();
    // var() and currentColor read inside the element, as a canvas cannot.
    const background = plainColour(theme.background, el);
    if (background) {
      ctx.fillStyle = background;
      ctx.fillRect(0, 0, plotW(), plotH());
    }
    if (layoutLeaves.length === 0) return;
    // The fill is set only when it changes, as runs of tiles share one.
    let current = "";
    const paint = (css: string, x: number, y: number, w: number, h: number) => {
      if (w <= 0 || h <= 0) return;
      if (css !== current) {
        ctx.fillStyle = css;
        current = css;
      }
      ctx.fillRect(x, y, w, h);
    };

    // The header strips, as wide as the tiles of their group. The rest of
    // a group shows the background, which draws the borders between its
    // tiles.
    for (const g of layoutGroups) {
      if (!headerIds.has(g.data.id)) continue;
      const fill = headerFill(g);
      if (!fill) continue;
      paint(
        fill.css,
        g.x0 + GROUP_PAD,
        g.y0 + GROUP_PAD,
        g.x1 - g.x0 - 2 * GROUP_PAD,
        headerHeight(headerRows.get(g.data.id)?.length ?? 1) - 1,
      );
    }

    if (opts.colorBy === "value") {
      const ext = valueExtent(layoutLeaves);
      const fn = ramp(opts.colormap);
      for (const leaf of layoutLeaves) {
        paint(
          valueColour(leaf, ext, fn),
          leaf.x0,
          leaf.y0,
          leaf.x1 - leaf.x0,
          leaf.y1 - leaf.y0,
        );
      }
      return;
    }
    // Siblings share a group colour and a depth, so a fill, which is read
    // once for each parent. Right under the root, each tile is a group of
    // its own colour.
    const top = root?.data;
    let parent: HierarchyNode<TreeRow> | null | undefined;
    let fill: Fill | null = null;
    for (const leaf of layoutLeaves) {
      if (leaf.parent !== parent || !leaf.parent || leaf.parent.data === top) {
        parent = leaf.parent;
        fill = leafFill(leaf);
      }
      if (!fill) continue;
      paint(fill.css, leaf.x0, leaf.y0, leaf.x1 - leaf.x0, leaf.y1 - leaf.y0);
    }
  }

  // ---- SVG overlay (labels + breadcrumb) ----
  function render() {
    // A full draw shows the view as it is: a zoom on its way stops.
    stopZoom();
    layoutCanvas();
    drawTiles();
    renderOverlay();
  }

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
    renderBreadcrumb();
    // While a zoom moves, the tiles move under the labels: they come back
    // when it ends.
    if (!zoom?.running) renderLabels();
    if (problem) {
      // Say in the plot why it is empty, cut to its width.
      svg.appendChild(
        text(
          8,
          plotTop() + Math.round(sizes.label + 8),
          fitLabel(
            `Cannot draw the tree: ${problem}.`,
            width - 16,
            sizes.label,
            1,
          ),
          theme.foreground,
          "start",
        ),
      );
    }
  }

  function renderBreadcrumb() {
    // Background strip so tile labels never bleed into the breadcrumb.
    svg.appendChild(rect(0, 0, width, breadcrumbH(), theme.background));
    const crumbsEnd = renderCrumbs();
    if (opts.colorBy === "value" && layoutLeaves.length) {
      renderValueKey(crumbsEnd);
    }
  }

  /** Draw the breadcrumb; returns the x where it ends. */
  function renderCrumbs(): number {
    if (!focus) return 0;
    const chain = focus.ancestors().reverse(); // root -> focus
    const size = sizes.axisTitle;
    // Baseline that centres the crumbs in the strip.
    const y = Math.round(breadcrumbH() / 2 + size * 0.35);
    const crumbs = fitCrumbs(chain, size);
    let x = 8;
    crumbs.forEach((crumb, i) => {
      if (i > 0) {
        svg.appendChild(text(x, y, "›", theme.muted, "start", size));
        x += size;
      }
      const isLast = i === crumbs.length - 1;
      const t = text(
        x,
        y,
        crumb.label,
        isLast ? theme.foreground : theme.axis,
        "start",
        size,
      );
      // Crumbs are interactive; the overlay is otherwise pointer-transparent.
      t.style.pointerEvents = "auto";
      t.style.cursor = "pointer";
      if (isLast) t.setAttribute("font-weight", "600");
      t.addEventListener("click", () => zoomTo(crumb.node));
      svg.appendChild(t);
      x += crumbWidth(crumb.label, size, isLast) + 6;
    });
    return x;
  }

  /** Width of a crumb. The last crumb is bold, which sets about 10% wider
   * than the regular weight that is measured. */
  function crumbWidth(label: string, size: number, bold: boolean): number {
    return textWidth(label, size, theme.fontFamily) * (bold ? 1.1 : 1);
  }

  /**
   * The crumbs that fit the strip, from the root to the focus. When the
   * whole path is too wide, the ancestors after the root are hidden, oldest
   * first, behind one "…" crumb that opens the nearest hidden one. When
   * that is still too wide, the focus crumb is cut with an ellipsis, and so
   * is the root when it takes more than half the strip.
   */
  function fitCrumbs(
    chain: HierarchyNode<TreeRow>[],
    size: number,
  ): { label: string; node: HierarchyNode<TreeRow> }[] {
    const avail = width - 16;
    // Width from the first crumb's start to the last crumb's end.
    const span = (list: { label: string }[], boldLast: boolean) =>
      list.reduce(
        (sum, c, i) =>
          sum +
          (i > 0 ? size + 6 : 0) +
          crumbWidth(c.label, size, boldLast && i === list.length - 1),
        0,
      );
    const all = chain.map((node) => ({
      label: node.data.label || node.data.id,
      node,
    }));
    let crumbs = all;
    for (
      let hide = 1;
      span(crumbs, true) > avail && hide < all.length - 1;
      hide += 1
    ) {
      const nearest = all[hide] as (typeof all)[number];
      crumbs = [
        all[0] as (typeof all)[number],
        { label: "…", node: nearest.node },
        ...all.slice(hide + 1),
      ];
    }
    if (span(crumbs, true) <= avail) return crumbs;
    const head = crumbs.slice(0, -1).map((c) => ({ ...c }));
    const last = { ...(crumbs[crumbs.length - 1] as (typeof all)[number]) };
    const first = head[0];
    // The space before the focus crumb, with its separator.
    const before = () => (head.length ? span(head, false) + 6 + size : 0);
    if (first && before() > avail / 2) {
      const cut = before() - avail / 2;
      first.label = fitLabel(
        first.label,
        Math.max(0, crumbWidth(first.label, size, false) - cut),
        size,
        1,
      );
    }
    last.label = fitLabel(last.label, Math.max(0, avail - before()), size, 1.1);
    return [...head, last];
  }

  /**
   * Value color key at the right of the breadcrumb strip: min, ramp, max.
   * Left out when the breadcrumb reaches it.
   */
  function renderValueKey(crumbsEnd: number) {
    // The labels state values that tiles have: valueExtent widens an all-
    // equal range for the color scale, which the key does not print.
    let lo = Infinity;
    let hi = -Infinity;
    for (const l of layoutLeaves) {
      const v = l.value ?? 0;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    const fs = sizes.label;
    const barW = 90;
    // The ends of the key are not round values, so each prints as the value
    // it is, and both in one notation (see keyLabels). Where the breadcrumb
    // leaves them too little room, they print to fewer significant digits,
    // down to two, while the two ends still read differently. The key is
    // left out when even those meet the breadcrumb, or when fewer digits
    // would print the same value at both ends.
    const ends = hi > lo ? [lo, hi] : [lo];
    let loText = "";
    let hiText = "";
    let x = 0;
    let fits = false;
    for (const digits of [undefined, 5, 4, 3, 2]) {
      [loText = "", hiText = ""] = keyLabels(ends, digits);
      if (hiText && hiText === loText) break;
      const hiW = textWidth(hiText, fs, theme.fontFamily);
      const loW = textWidth(loText, fs, theme.fontFamily);
      x = Math.floor(width - 8 - hiW - 4 - barW);
      fits = x - 4 - loW - 8 >= crumbsEnd;
      if (fits) break;
    }
    if (!fits) return;
    // The bar and its labels sit on the middle of the strip.
    const midY = breadcrumbH() / 2;
    const baseline = Math.round(midY + fs * 0.35);
    const gid = `${uid}-key`;
    const defs = document.createElementNS(SVG_NS, "defs");
    const grad = document.createElementNS(SVG_NS, "linearGradient");
    grad.setAttribute("id", gid);
    const fn = ramp(opts.colormap);
    for (let i = 0; i <= 8; i += 1) {
      const stop = document.createElementNS(SVG_NS, "stop");
      stop.setAttribute("offset", `${(i / 8) * 100}%`);
      stop.setAttribute("stop-color", fn(i / 8));
      grad.appendChild(stop);
    }
    defs.appendChild(grad);
    svg.appendChild(defs);
    svg.appendChild(rect(x, Math.round(midY - 4), barW, 8, `url(#${gid})`));
    svg.appendChild(text(x - 4, baseline, loText, theme.axis, "end", fs));
    // One value only: every tile has it, and it takes the low end of the ramp.
    if (hiText) {
      svg.appendChild(
        text(x + barW + 4, baseline, hiText, theme.axis, "start", fs),
      );
    }
  }

  /**
   * The label of a tile or a header strip, in dark text or white, whichever
   * reads on the fill drawn under it (see textOnTile), cut to `maxWidth` px
   * with an ellipsis.
   */
  function tileText(
    x: number,
    y: number,
    fill: RGB | null,
    label: string,
    maxWidth: number,
    size: number,
    ink: { dark: string; bytes: RGB },
    weight?: string,
    upright = false,
  ) {
    const colour =
      textOnTile(fill ?? tintBase, ink.bytes) === "dark" ? ink.dark : "#ffffff";
    // Upright, the text reads upward and ends at (x, y), its top.
    const t = text(x, y, "", colour, upright ? "end" : "start", size);
    if (upright) t.setAttribute("transform", `rotate(-90 ${x} ${y})`);
    if (weight) t.setAttribute("font-weight", weight);
    // Bold text sets about 10% wider than the regular weight that is measured.
    t.textContent = fitLabel(label, maxWidth, size, weight ? 1.1 : 1);
    svg.appendChild(t);
  }

  /**
   * `label` as it fits in `maxWidth` px at `size`: whole, or cut with an
   * ellipsis. `widen` scales the measured width.
   */
  function fitLabel(
    label: string,
    maxWidth: number,
    size: number,
    widen: number,
  ): string {
    const fits = (s: string) =>
      textWidth(s, size, theme.fontFamily) * widen <= maxWidth;
    if (fits(label)) return label;
    // The most characters that still fit with the ellipsis after them.
    let lo = 0;
    let hi = label.length - 1;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (fits(`${label.slice(0, mid)}…`)) lo = mid;
      else hi = mid - 1;
    }
    return `${label.slice(0, lo)}…`;
  }

  /**
   * The dark text colour: the theme foreground when it is dark, else that
   * of the default theme, as on a dark theme.
   */
  function darkInk(): { dark: string; bytes: RGB } {
    const fg = colourBytes(theme.foreground, el);
    if (fg && fg[3] === 255 && luminance(fg) < 0.18) {
      return { dark: bytesToColour(fg), bytes: [fg[0], fg[1], fg[2]] };
    }
    const dark = defaultTheme.foreground;
    return { dark, bytes: hexBytes(dark) ?? [26, 26, 26] };
  }

  function renderLabels() {
    const yOff = plotTop();
    const ink = darkInk();
    // The fill under a tile label, as drawTiles painted it.
    const byValue = opts.colorBy === "value";
    const ext = byValue ? valueExtent(layoutLeaves) : null;
    const fn = byValue ? ramp(opts.colormap) : null;
    const tileFill = (leaf: HierarchyRectangularNode<TreeRow>) =>
      ext && fn
        ? hexBytes(valueColour(leaf, ext, fn))
        : (leafFill(leaf)?.rgb ?? null);
    // Group names in their header strips, which start inside the gap
    // around the group, level with its tiles.
    for (const g of layoutGroups) {
      if (!headerIds.has(g.data.id)) continue;
      const lines = headerRows.get(g.data.id) ?? [g.data.label || g.data.id];
      lines.forEach((line, k) => {
        tileText(
          g.x0 + GROUP_PAD + 4,
          yOff + g.y0 + GROUP_PAD + headerH() - 4 + k * headerLineH(),
          headerFill(g)?.rgb ?? null,
          line,
          g.x1 - g.x0 - 2 * GROUP_PAD - 8,
          sizes.label,
          ink,
          "600",
        );
      });
    }
    // labelMinSize is set for the labels of the default theme and scales
    // with them.
    const minSide = (opts.labelMinSize * sizes.label) / DEFAULT_LABEL;
    for (const leaf of layoutLeaves) {
      if (!tileFitsLabel(leaf, minSide)) continue;
      const label = leaf.data.label || leaf.data.id;
      const w = leaf.x1 - leaf.x0;
      const h = leaf.y1 - leaf.y0;
      // A label too long for the width stands upright in a tile tall enough
      // to hold it whole, down its left side.
      const long = textWidth(label, sizes.label, theme.fontFamily);
      const upright = long > w - 8 && long <= h - 8 && h > w;
      tileText(
        upright ? leaf.x0 + Math.round(sizes.label + 3) : leaf.x0 + 4,
        yOff + leaf.y0 + (upright ? 4 : Math.round(sizes.label + 3)),
        tileFill(leaf),
        label,
        (upright ? h : w) - 8,
        sizes.label,
        ink,
        undefined,
        upright,
      );
    }
  }

  // ---- interaction ----
  function leafAt(
    px: number,
    py: number,
  ): HierarchyRectangularNode<TreeRow> | null {
    // px/py are relative to the plot area (canvas), not the container.
    for (const leaf of layoutLeaves) {
      if (px >= leaf.x0 && px <= leaf.x1 && py >= leaf.y0 && py <= leaf.y1) {
        return leaf;
      }
    }
    return null;
  }

  /** The tile at a point, or else the innermost group frame there. */
  function nodeAt(
    px: number,
    py: number,
  ): HierarchyRectangularNode<TreeRow> | null {
    const leaf = leafAt(px, py);
    if (leaf) return leaf;
    let found: HierarchyRectangularNode<TreeRow> | null = null;
    for (const g of layoutGroups) {
      if (px >= g.x0 && px <= g.x1 && py >= g.y0 && py <= g.y1) {
        if (!found || g.depth > found.depth) found = g;
      }
    }
    return found;
  }

  /**
   * The share lines of a tile's tooltip: of its parent, and of the whole
   * tree. A tile right under the root gives the share of the total alone.
   */
  function shareLine(leaf: HierarchyRectangularNode<TreeRow>): string {
    const total = root?.value ?? 0;
    const v = leaf.value ?? 0;
    const parent = leaf.parent;
    if (!root || !parent) return "";
    const ofTotal = `${formatShare(v, total)} of total`;
    if (parent.data.id === root.data.id) return `<br/>share: ${ofTotal}`;
    const name = escapeHTML(parent.data.label || parent.data.id);
    return `<br/>share: ${formatShare(v, parent.value ?? 0)} of ${name}, ${ofTotal}`;
  }

  function localPoint(e: MouseEvent): { px: number; py: number } {
    const r = canvas.getBoundingClientRect();
    return { px: e.clientX - r.left, py: e.clientY - r.top };
  }

  const onMove = (e: MouseEvent) => {
    // The tiles under the pointer are on their way while a zoom moves.
    if (zoom?.running) {
      tooltip.hide();
      return;
    }
    const { px, py } = localPoint(e);
    const leaf = leafAt(px, py);
    if (leaf) {
      const label = leaf.data.label || leaf.data.id;
      const group = viewGroupOf(leaf);
      const groupLine = group
        ? `<br/>group: ${escapeHTML(group.data.label || group.data.id)}`
        : "";
      tooltip.show(
        `<b>${escapeHTML(label)}</b>${groupLine}<br/>value: ${formatValue(leaf.value ?? 0)}${shareLine(leaf)}`,
        e.clientX,
        e.clientY,
      );
    } else {
      tooltip.hide();
    }
  };
  const onLeave = () => tooltip.hide();
  const onClick = (e: MouseEvent) => {
    const { px, py } = localPoint(e);
    const hit = nodeAt(px, py);
    if (!hit || !focus) return;
    // Map the clicked tile or frame back to a node in the live focus tree,
    // then zoom one level down: into the child of the focus that holds it,
    // when that child is a group.
    let step = findNode(focus, hit.data.id);
    while (step?.parent && step.parent !== focus) step = step.parent;
    if (step && step !== focus && step.children?.length) zoomTo(step);
  };
  canvas.addEventListener("mousemove", onMove);
  canvas.addEventListener("mouseleave", onLeave);
  canvas.addEventListener("click", onClick);

  /**
   * Zoom to `node`: one level down into a group, or back up to a group
   * the view is in. The view moves there over about 200 ms, and jumps
   * under reduced motion.
   */
  function zoomTo(node: HierarchyNode<TreeRow>) {
    // A zoom still on its way ends first, so the next starts from its end.
    zoom?.finish();
    const prev = focus;
    focus = node;
    const into = prev ? node.ancestors().includes(prev) : false;
    const out = prev ? prev.ancestors().includes(node) : false;
    // The rect of the inner view (the group zoomed into, or the one left)
    // in the layout of the outer view, from the layout that has it.
    const inner = (into ? node : prev)?.data.id;
    const rectIn = () => {
      const g = layoutGroups.find((d) => d.data.id === inner);
      return g ? ([g.x0, g.y0, g.x1, g.y1] as Rect) : null;
    };
    const before = into ? rectIn() : null;
    if (
      !prev ||
      prev === node ||
      !(into || out) ||
      (into && !before) ||
      !width ||
      !height ||
      prefersReducedMotion()
    ) {
      computeLayout();
      render();
      return;
    }
    const from = snapshot(fromTiles);
    computeLayout();
    const r = into ? before : rectIn();
    if (!r || !(r[2] - r[0] >= 1 && r[3] - r[1] >= 1)) {
      render();
      return;
    }
    drawTiles();
    const to = snapshot(toTiles);
    fromTiles = from;
    toTiles = to;
    const full: Rect = [0, 0, plotW(), plotH()];
    // Zooming in, the old view grows from the full plot to the group's
    // rect and the new one fades in over it; zooming out, the new view
    // grows back from the rect of the group left, and the old one fades.
    const outer = into ? from : to;
    const innerView = into ? to : from;
    zoom = animate(
      into ? full : r,
      into ? r : full,
      (view, t) =>
        drawZoom(outer, innerView, r, view as Rect, into ? t : 1 - t),
      {
        onEnd: () => {
          zoom = null;
          releaseSnapshots();
          renderOverlay();
        },
      },
    );
    // The breadcrumb follows at once; the labels wait for the end.
    if (zoom.running) renderOverlay();
  }

  /** A copy of the tile canvas, in `reuse` when given. */
  function snapshot(reuse: HTMLCanvasElement | null): HTMLCanvasElement {
    const copy = reuse ?? document.createElement("canvas");
    copy.width = canvas.width;
    copy.height = canvas.height;
    const ctx = copy.getContext("2d");
    ctx?.clearRect(0, 0, copy.width, copy.height);
    ctx?.drawImage(canvas, 0, 0);
    return copy;
  }

  /** Free the memory of the copies a zoom drew from. */
  function releaseSnapshots() {
    for (const c of [fromTiles, toTiles]) {
      if (!c) continue;
      c.width = 0;
      c.height = 0;
    }
    fromTiles = null;
    toTiles = null;
  }

  /** Stop a zoom where it is, and free its copies. */
  function stopZoom() {
    zoom?.cancel();
    zoom = null;
    releaseSnapshots();
  }

  /**
   * One frame of a zoom: the part `view` of the outer view fills the
   * canvas, and the inner view sits where the rect `r` of the outer view
   * shows, at opacity `alpha`. All in px of the plot area.
   */
  function drawZoom(
    outer: HTMLCanvasElement,
    inner: HTMLCanvasElement,
    r: Rect,
    view: Rect,
    alpha: number,
  ) {
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const k = canvas.width / plotW();
    const [vx, vy, vx1, vy1] = view;
    const vw = Math.max(1e-6, vx1 - vx);
    const vh = Math.max(1e-6, vy1 - vy);
    const sx = plotW() / vw;
    const sy = plotH() / vh;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(
      outer,
      vx * k,
      vy * k,
      vw * k,
      vh * k,
      0,
      0,
      canvas.width,
      canvas.height,
    );
    if (alpha > 0) {
      ctx.globalAlpha = Math.min(1, alpha);
      ctx.drawImage(
        inner,
        0,
        0,
        inner.width,
        inner.height,
        (r[0] - vx) * sx * k,
        (r[1] - vy) * sy * k,
        (r[2] - r[0]) * sx * k,
        (r[3] - r[1]) * sy * k,
      );
      ctx.globalAlpha = 1;
    }
  }

  function doResize(w: number, h: number) {
    fitBox(w, h);
    computeLayout();
    render();
  }

  // Initial sizing from the container (or sensible defaults when detached).
  {
    const m = measure(el);
    fitBox(m.width, m.height);
    rebuild();
  }

  const instance: PlotomicsInstance<TreemapOptions> = {
    setData(next) {
      data = next;
      focus = null; // reset zoom on a fresh dataset
      rebuild();
    },
    setOptions(next) {
      const label = opts.rootLabel;
      opts = mergeOptions(opts, next);
      theme = resolveTheme(opts.theme);
      sizes = textSizes(theme);
      // A new padding changes the plot box: the tree is laid out again,
      // as on a resize, and built again only for a new root name.
      fitBox();
      // A new name for an added root rebuilds the tree; the focus is kept.
      if (opts.rootLabel !== label) {
        rebuild();
        return;
      }
      assignPalette();
      // Keep the current focus; only re-layout + recolor.
      computeLayout();
      render();
    },
    resize(w, h) {
      doResize(w, h);
    },
    exportSVG() {
      // A zoom on its way jumps to its end, so the export shows the view.
      zoom?.finish();
      // Hybrid figure: rasterized tile layer + vector labels/breadcrumb.
      const out = svg.cloneNode(true) as SVGSVGElement;
      const img = document.createElementNS(SVG_NS, "image");
      img.setAttribute("x", "0");
      img.setAttribute("y", String(plotTop()));
      img.setAttribute("width", String(plotW()));
      img.setAttribute("height", String(plotH()));
      img.setAttribute("href", canvas.toDataURL("image/png"));
      out.insertBefore(img, out.firstChild);
      return serializeSVG(
        padSVG(out, width, height, plot.padding, theme.background, el),
      );
    },
    async exportPNG(scale = 2) {
      zoom?.finish();
      // The tiles below the breadcrumb, with the labels over them.
      return compositePNG({
        width,
        height,
        scale,
        padding: plot.padding,
        background: theme.background,
        element: el,
        layers: [
          { canvas, x: 0, y: plotTop(), width: plotW(), height: plotH() },
        ],
        overlay: svg,
      });
    },
    destroy() {
      stopZoom();
      releaseContainer(el);
      canvas.removeEventListener("mousemove", onMove);
      canvas.removeEventListener("mouseleave", onLeave);
      canvas.removeEventListener("click", onClick);
      tooltip.destroy();
      plot.remove();
    },
  };

  return guardDestroy(instance);
};

// The plot, with the title, the subtitle and the caption of
// TitleOptions drawn around it.
export const createTreemap = withTitles(createUntitled);

// ---- small utilities ----
/** A rectangle as [x0, y0, x1, y1], in px. */
type Rect = [number, number, number, number];

/** A fill of the canvas: its RGB bytes, and the hex to paint it with. */
interface Fill {
  rgb: RGB;
  css: string;
}

/** A colour given as "#rrggbb" as RGB bytes, or null for any other text. */
function hexBytes(hex: string): RGB | null {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex.trim());
  if (!m) return null;
  return [
    Number.parseInt(m[1] as string, 16),
    Number.parseInt(m[2] as string, 16),
    Number.parseInt(m[3] as string, 16),
  ];
}

function findNode(
  root: HierarchyNode<TreeRow>,
  id: string,
): HierarchyNode<TreeRow> | null {
  let found: HierarchyNode<TreeRow> | null = null;
  root.each((n) => {
    if (found === null && n.data.id === id) found = n;
  });
  return found;
}

function rect(
  x: number,
  y: number,
  w: number,
  h: number,
  fill: string,
): SVGRectElement {
  const r = document.createElementNS(SVG_NS, "rect");
  r.setAttribute("x", String(x));
  r.setAttribute("y", String(y));
  r.setAttribute("width", String(w));
  r.setAttribute("height", String(h));
  r.setAttribute("fill", fill);
  return r;
}

function svgText(
  x: number,
  y: number,
  content: string,
  fill: string,
  anchor: string,
  size: number,
  fontFamily: string,
): SVGTextElement {
  const t = document.createElementNS(SVG_NS, "text");
  t.setAttribute("x", String(x));
  t.setAttribute("y", String(y));
  t.setAttribute("fill", fill);
  t.setAttribute("text-anchor", anchor);
  t.setAttribute("font-family", fontFamily);
  t.setAttribute("font-size", String(size));
  t.textContent = content;
  return t;
}

/**
 * The ends of the value key, each the value it is, to six significant
 * digits and every digit of its whole part (as formatTick prints the one
 * tick of a flat range), or to `digits` significant digits when given, all
 * in one notation: never "4.0e-3" next to "15.75", nor "5e-7" next to "3".
 * They print in fixed point, unless that runs past six characters and the
 * exponent form is shorter, as for values below a thousandth: then all of
 * them take the exponent form. 0 reads "0" in either.
 */
function keyLabels(values: readonly number[], digits?: number): string[] {
  const rounded = values.map((v) => {
    if (!Number.isFinite(v)) return v;
    const whole =
      Math.abs(v) < 1e21 ? Math.trunc(Math.abs(v)).toFixed(0).length : 21;
    return Number(v.toPrecision(Math.min(21, digits ?? Math.max(6, whole))));
  });
  const fixed = rounded.map((n) => {
    if (!Number.isFinite(n)) return "NA";
    const text = String(n);
    const e = text.indexOf("e-");
    if (e < 0) return text;
    // A value below a millionth, which String prints as "5e-7".
    const mantissa = text.slice(0, e);
    const dot = mantissa.indexOf(".");
    const decimals = dot < 0 ? 0 : mantissa.length - dot - 1;
    return n.toFixed(Math.min(100, decimals + Number(text.slice(e + 2))));
  });
  const exponent = rounded.map((n) =>
    !Number.isFinite(n) ? "NA" : n === 0 ? "0" : n.toExponential(),
  );
  const longest = (labels: string[]) =>
    labels.reduce((k, s) => Math.max(k, s.length), 0);
  return longest(fixed) > 6 && longest(exponent) < longest(fixed)
    ? exponent
    : fixed;
}

function escapeHTML(s: string): string {
  return s.replace(/[&<>"]/g, (c) =>
    c === "&" ? "&amp;" : c === "<" ? "&lt;" : c === ">" ? "&gt;" : "&quot;",
  );
}

function mergeOptions(
  base: TreemapOptions,
  next?: Partial<TreemapOptions>,
): TreemapOptions {
  if (!next) return { ...base };
  return {
    ...base,
    ...next,
    theme: { ...base.theme, ...(next.theme ?? {}) },
  };
}
